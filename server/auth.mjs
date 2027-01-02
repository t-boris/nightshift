// Device access (F12): an expiring pairing code or an approval in the browser is exchanged for a revocable
// device credential. A device belongs to the account that let it in.
import { randomInt } from 'node:crypto'
import { newId, newSecret, sha256 } from '../shared/protocol.mjs'
import * as accounts from './accounts.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const PAIRING_SECONDS = 600
const ACCESS_TOKEN_SECONDS = 60
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const PENDING_REQUEST_LIMIT = 20

const shortCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

function deviceName (name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new HttpError(400, 'Device name required')
  return name.trim()
}

export async function createPairingCode (pool, accountId) {
  const code = shortCode()
  const { rows } = await pool.query(
    `INSERT INTO pairing_code (code_hash, account_id, expires_at) VALUES ($1,$2, now() + make_interval(secs => $3))
     RETURNING expires_at`, [sha256(code), accountId, PAIRING_SECONDS])
  return { code, expiresAt: rows[0].expires_at }
}

async function addDevice (db, accountId, name, platform) {
  const id = newId('dev')
  const credential = newSecret()
  await db.query('INSERT INTO device (id, account_id, name, platform, credential_hash) VALUES ($1,$2,$3,$4,$5)',
    [id, accountId, name, String(platform ?? 'unknown').slice(0, 100), sha256(credential)])
  return { deviceId: id, credential }
}

export async function pairDevice (pool, { code, name, platform }) {
  const label = deviceName(name)
  return transaction(pool, async db => {
    const { rows: [used] } = await db.query(
      `UPDATE pairing_code SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
         AND account_id IS NOT NULL RETURNING account_id`,
      [sha256(String(code ?? '').trim().toUpperCase())])
    if (!used) throw new HttpError(401, 'The pairing code is invalid, expired or already used')
    return addDevice(db, used.account_id, label, platform)
  })
}

/** A computer asks to be let in. It keeps the secret; the person compares the code and approves in the browser. */
export async function requestPairing (pool, { name, platform }) {
  const label = deviceName(name)
  const id = newId('pair')
  const secret = newSecret()
  const userCode = shortCode()
  await pool.query('DELETE FROM pairing_request WHERE expires_at < now()')
  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM pairing_request')
  if (n >= PENDING_REQUEST_LIMIT) throw new HttpError(429, 'Too many computers are waiting. Try again later')
  await pool.query(
    `INSERT INTO pairing_request (id, secret_hash, user_code, name, platform, expires_at)
     VALUES ($1,$2,$3,$4,$5, now() + make_interval(secs => $6))`,
    [id, sha256(secret), userCode, label, String(platform ?? 'unknown').slice(0, 100), PAIRING_SECONDS])
  return { requestId: id, secret, userCode, expiresSeconds: PAIRING_SECONDS }
}

export async function pendingPairing (pool, accountId, requestId) {
  const { rows: [request] } = await pool.query(
    `SELECT id, user_code AS "userCode", name, platform, account_id IS NOT NULL AS approved
     FROM pairing_request WHERE id = $1 AND expires_at > now() AND (account_id IS NULL OR account_id = $2)`,
    [requestId, accountId])
  if (!request) throw new HttpError(404, 'This pairing request expired. Start again on the computer')
  return request
}

export async function approvePairing (pool, accountId, requestId) {
  const approved = await pool.query(
    'UPDATE pairing_request SET account_id = $2 WHERE id = $1 AND account_id IS NULL AND expires_at > now()',
    [requestId, accountId])
  if (!approved.rowCount) throw new HttpError(404, 'This pairing request expired or was already answered')
}

/** The computer collects its credential once, after the approval. */
export async function claimPairing (pool, { requestId, secret }) {
  return transaction(pool, async db => {
    const { rows: [request] } = await db.query(
      `SELECT * FROM pairing_request WHERE id = $1 AND secret_hash = $2 AND expires_at > now() FOR UPDATE`,
      [String(requestId ?? ''), sha256(String(secret ?? ''))])
    if (!request) throw new HttpError(401, 'The pairing request is invalid or expired')
    if (!request.account_id) return { pending: true }
    await db.query('DELETE FROM pairing_request WHERE id = $1', [request.id])
    return addDevice(db, request.account_id, request.name, request.platform)
  })
}

function bearer (request) {
  const [scheme, value] = (request.headers.authorization ?? '').split(' ')
  return scheme === 'Bearer' && value ? value : null
}

/** Long-lived device credential. Used for short-lived channel tokens and repository registration. */
export async function requireDevice (pool, request) {
  const credential = bearer(request)
  if (credential) {
    const { rows } = await pool.query('SELECT id, revoked_at FROM device WHERE credential_hash = $1', [sha256(credential)])
    if (rows[0]?.revoked_at) throw new HttpError(403, 'This device has been revoked')
    if (rows[0]) return rows[0].id
  }
  throw new HttpError(401, 'Unknown device')
}

/**
 * Verify a device is still active after async body reading, or inside a transaction with a row lock.
 * It runs on every request of every computer, so it reads only who the device is.
 */
export async function requireActiveDevice (db, deviceId, lock = '') {
  const { rows: [device] } = await db.query(
    `SELECT id, account_id, name, revoked_at FROM device WHERE id = $1 ${lock}`, [deviceId])
  if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
  return device
}

export async function issueAccessToken (pool, deviceId) {
  return transaction(pool, async db => {
    await requireActiveDevice(db, deviceId, 'FOR SHARE')
    const token = newSecret()
    await db.query('DELETE FROM access_token WHERE expires_at < now()')
    await db.query(
      `INSERT INTO access_token (token_hash, device_id, expires_at) VALUES ($1,$2, now() + make_interval(secs => $3))`,
      [sha256(token), deviceId, ACCESS_TOKEN_SECONDS])
    return token
  })
}

/** Consume a channel token at the upgrade boundary. */
export async function redeemAccessToken (pool, request) {
  const token = bearer(request)
  if (!token) return null
  const { rows } = await pool.query(
    `DELETE FROM access_token t USING device d
     WHERE t.token_hash = $1 AND t.device_id = d.id AND t.expires_at > now() AND d.revoked_at IS NULL
     RETURNING d.id`, [sha256(token)])
  return rows[0]?.id ?? null
}

// Explicit browser sign-in & one-time session exchange for the Mac Tauri project workspace.
// Completely separate from device pairing: a paired device credential can never read member workspace data.
export async function requestDesktopAuth (pool) {
  const id = newId('dauth')
  const secret = newSecret()
  const userCode = shortCode()
  await pool.query('DELETE FROM desktop_auth_request WHERE expires_at < now()')
  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM desktop_auth_request')
  if (n >= PENDING_REQUEST_LIMIT) throw new HttpError(429, 'Too many desktop sign-in requests are pending. Try again later')
  await pool.query(
    `INSERT INTO desktop_auth_request (id, secret_hash, user_code, expires_at)
     VALUES ($1,$2,$3, now() + make_interval(secs => $4))`,
    [id, sha256(secret), userCode, PAIRING_SECONDS])
  return { requestId: id, secret, userCode, expiresSeconds: PAIRING_SECONDS }
}

export async function pendingDesktopAuth (pool, accountId, requestId) {
  const { rows: [req] } = await pool.query(
    `SELECT id, user_code AS "userCode", account_id IS NOT NULL AS approved
     FROM desktop_auth_request WHERE id = $1 AND expires_at > now() AND (account_id IS NULL OR account_id = $2)`,
    [requestId, accountId])
  if (!req) throw new HttpError(404, 'This desktop sign-in request expired. Start again in the Mac app')
  return req
}

export async function approveDesktopAuth (pool, accountId, requestId) {
  const approved = await pool.query(
    `UPDATE desktop_auth_request SET account_id = $2, approved_at = now()
     WHERE id = $1 AND account_id IS NULL AND expires_at > now()`,
    [requestId, accountId])
  if (!approved.rowCount) throw new HttpError(404, 'This desktop sign-in request expired or was already answered')
}

/** One-time claim of a separate user session token on the native Mac side after browser approval. */
export async function claimDesktopAuth (pool, { requestId, secret, userAgent }) {
  return transaction(pool, async db => {
    const { rows: [req] } = await db.query(
      `SELECT * FROM desktop_auth_request
       WHERE id = $1 AND secret_hash = $2 AND expires_at > now() AND claimed_at IS NULL FOR UPDATE`,
      [String(requestId ?? ''), sha256(String(secret ?? ''))])
    if (!req) throw new HttpError(401, 'The desktop sign-in request is invalid, expired or already claimed')
    if (!req.account_id) return { pending: true }
    await db.query('UPDATE desktop_auth_request SET claimed_at = now() WHERE id = $1', [req.id])
    const sessionToken = await accounts.openSession(db, req.account_id, userAgent || 'NightShift Mac Workspace')
    const { rows: [acct] } = await db.query('SELECT id, name, email FROM account WHERE id = $1', [req.account_id])
    return { pending: false, sessionToken, account: acct }
  })
}
