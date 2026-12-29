// Owner access (F01): a one-time local setup secret is exchanged for a private browser session.
// Device access (F12): an expiring pairing code is exchanged for a revocable device credential.
import { randomInt } from 'node:crypto'
import { newId, newSecret, sha256 } from '../shared/protocol.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

export const SESSION_COOKIE = 'ns_session'
export const SESSION_SECONDS = 30 * 24 * 3600
const SETUP_SECONDS = 3600
const PAIRING_SECONDS = 600
const ACCESS_TOKEN_SECONDS = 60
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export async function createSetupSecret (pool) {
  const secret = newSecret()
  await pool.query(
    `INSERT INTO owner_setup_secret (secret_hash, expires_at) VALUES ($1, now() + make_interval(secs => $2))`,
    [sha256(secret), SETUP_SECONDS])
  return secret
}

export async function hasSession (pool) {
  const { rowCount } = await pool.query('SELECT 1 FROM owner_session WHERE expires_at > now() LIMIT 1')
  return rowCount > 0
}

export async function openSession (pool, secret) {
  return transaction(pool, async db => {
    const used = await db.query(
      `UPDATE owner_setup_secret SET used_at = now()
       WHERE secret_hash = $1 AND used_at IS NULL AND expires_at > now()`, [sha256(String(secret))])
    if (!used.rowCount) throw new HttpError(401, 'The setup secret is invalid, expired or already used')
    const token = newSecret()
    await db.query(
      `INSERT INTO owner_session (token_hash, expires_at) VALUES ($1, now() + make_interval(secs => $2))`,
      [sha256(token), SESSION_SECONDS])
    return token
  })
}

export async function closeSession (pool, token) {
  await pool.query('DELETE FROM owner_session WHERE token_hash = $1', [sha256(token)])
}

export function cookieValue (request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return null
}

export async function requireOwner (pool, request) {
  const token = cookieValue(request, SESSION_COOKIE)
  if (token) {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM owner_session WHERE token_hash = $1 AND expires_at > now()', [sha256(token)])
    if (rowCount) return token
  }
  throw new HttpError(401, 'Owner session required')
}

export async function createPairingCode (pool) {
  const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
  const { rows } = await pool.query(
    `INSERT INTO pairing_code (code_hash, expires_at) VALUES ($1, now() + make_interval(secs => $2))
     RETURNING expires_at`, [sha256(code), PAIRING_SECONDS])
  return { code, expiresAt: rows[0].expires_at }
}

export async function pairDevice (pool, { code, name, platform }) {
  if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new HttpError(400, 'Device name required')
  return transaction(pool, async db => {
    const used = await db.query(
      `UPDATE pairing_code SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [sha256(String(code ?? '').trim().toUpperCase())])
    if (!used.rowCount) throw new HttpError(401, 'The pairing code is invalid, expired or already used')
    const active = await db.query('SELECT name FROM device WHERE revoked_at IS NULL')
    if (active.rowCount) {
      throw new HttpError(409, `"${active.rows[0].name}" is already paired. Revoke it before pairing another computer`)
    }
    const id = newId('dev')
    const credential = newSecret()
    await db.query('INSERT INTO device (id, name, platform, credential_hash) VALUES ($1,$2,$3,$4)',
      [id, name.trim(), String(platform ?? 'unknown').slice(0, 100), sha256(credential)])
    return { deviceId: id, credential }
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

export async function issueAccessToken (pool, deviceId) {
  const token = newSecret()
  await pool.query('DELETE FROM access_token WHERE expires_at < now()')
  await pool.query(
    `INSERT INTO access_token (token_hash, device_id, expires_at) VALUES ($1,$2, now() + make_interval(secs => $3))`,
    [sha256(token), deviceId, ACCESS_TOKEN_SECONDS])
  return token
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
