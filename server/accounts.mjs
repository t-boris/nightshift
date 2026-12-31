// Accounts, sign-in methods and browser sessions (F04). Open registration is not part of this stage:
// the one-time setup secret creates the first account and a signed-in account invites the next.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { newId, newSecret, sha256 } from '../shared/protocol.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { joinProject, projectGrant } from './project-members.mjs'

export const SESSION_COOKIE = 'ns_session'
export const SESSION_SECONDS = 30 * 24 * 3600
const SETUP_SECONDS = 3600
const INVITATION_SECONDS = 24 * 3600
const FAILURE_WINDOW_SECONDS = 900
const FAILURE_LIMIT = 10
const PASSWORD_MIN = 10

const derive = promisify(scrypt)
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export async function hashPassword (password) {
  const salt = randomBytes(16)
  const key = await derive(password, salt, 32, COST)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}

async function passwordMatches (password, stored) {
  const [, salt, key] = String(stored).split('$')
  const actual = await derive(password, Buffer.from(salt, 'base64url'), 32, COST)
  return timingSafeEqual(actual, Buffer.from(key, 'base64url'))
}

// Spent on unknown addresses so that the answer takes as long as for a known one.
let decoy

function password (value) {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN || value.length > 200) {
    throw new HttpError(400, `A password of at least ${PASSWORD_MIN} characters is required`)
  }
  return value
}

export function emailAddress (value) {
  const email = typeof value === 'string' ? value.trim() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, 'An email address is required')
  return email
}

export function displayName (value) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 100) throw new HttpError(400, 'A name of up to 100 characters is required')
  return name
}

export async function hasAccount (db) {
  return (await db.query('SELECT 1 FROM account LIMIT 1')).rowCount > 0
}

export async function createSetupSecret (pool) {
  const secret = newSecret()
  await pool.query(
    `INSERT INTO owner_setup_secret (secret_hash, expires_at) VALUES ($1, now() + make_interval(secs => $2))`,
    [sha256(secret), SETUP_SECONDS])
  return secret
}

export async function createInvitation (pool, accountId) {
  const code = newSecret()
  const { rows: [row] } = await pool.query(
    `INSERT INTO invitation (code_hash, created_by, expires_at) VALUES ($1,$2, now() + make_interval(secs => $3))
     RETURNING expires_at`, [sha256(code), accountId, INVITATION_SECONDS])
  return { code, expiresAt: row.expires_at }
}

/**
 * Create an account on the strength of a one-time grant, inside one transaction.
 * The first account takes the setup secret and adopts anything written before accounts existed.
 */
export async function createAccount (db, { purpose, grantHash, name, email, passwordHash }) {
  // Serialized so that two holders of setup secrets cannot both become the first account.
  await db.query('SELECT pg_advisory_xact_lock($1)', [0x61636374])
  const first = !(await hasAccount(db))
  let project = null
  if (purpose === 'setup') {
    if (!first) throw new HttpError(409, 'This installation already has an account. Sign in or ask for an invitation')
    const used = await db.query(
      `UPDATE owner_setup_secret SET used_at = now()
       WHERE secret_hash = $1 AND used_at IS NULL AND expires_at > now()`, [grantHash])
    if (!used.rowCount) throw new HttpError(401, 'The setup secret is invalid, expired or already used')
  } else {
    project = await projectGrant(db, grantHash)
    const table = project ? 'project_invitation' : 'invitation'
    const used = await db.query(
      `UPDATE ${table} SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [grantHash])
    if (!used.rowCount) throw new HttpError(401, 'The invitation is invalid, expired or already used')
  }
  if (email && (await db.query('SELECT 1 FROM account WHERE lower(email) = lower($1)', [email])).rowCount) {
    throw new HttpError(409, 'An account with this email already exists. Sign in to it')
  }
  const id = newId('acc')
  await db.query('INSERT INTO account (id, name, email, password_hash) VALUES ($1,$2,$3,$4)',
    [id, name, email, passwordHash])
  if (project) await joinProject(db, project, id)
  if (first) {
    for (const table of ['device', 'task', 'pairing_code']) {
      await db.query(`UPDATE ${table} SET account_id = $1 WHERE account_id IS NULL`, [id])
    }
  }
  return id
}

/** Register with email and password. */
export async function register (pool, input) {
  const purpose = input?.setupSecret ? 'setup' : 'invitation'
  const account = {
    purpose,
    grantHash: sha256(String((purpose === 'setup' ? input.setupSecret : input?.invitation) ?? '').trim()),
    name: displayName(input?.name),
    email: emailAddress(input?.email),
    passwordHash: await hashPassword(password(input?.password))
  }
  return transaction(pool, db => createAccount(db, account))
}

export async function signIn (pool, input) {
  const email = String(input?.email ?? '').trim().toLowerCase()
  const key = sha256(email)
  await pool.query('DELETE FROM login_failure WHERE at < now() - make_interval(secs => $1)', [FAILURE_WINDOW_SECONDS])
  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM login_failure WHERE key = $1', [key])
  if (n >= FAILURE_LIMIT) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes')
  const { rows: [account] } = await pool.query(
    'SELECT id, password_hash FROM account WHERE lower(email) = $1', [email])
  const given = String(input?.password ?? '').slice(0, 200)
  decoy ??= await hashPassword(newSecret())
  const matches = await passwordMatches(given, account?.password_hash ?? decoy)
  if (!account?.password_hash || !matches) {
    await pool.query('INSERT INTO login_failure (key) VALUES ($1)', [key])
    throw new HttpError(401, 'The email or password is wrong')
  }
  return account.id
}

/** A short description of the browser, so that a person can tell their sessions apart. */
export function browserLabel (userAgent = '') {
  const browser = [['Edg/', 'Edge'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']]
    .find(([mark]) => userAgent.includes(mark))?.[1] ?? 'Unknown browser'
  const system = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Mac OS X', 'macOS'],
    ['Windows', 'Windows'], ['Linux', 'Linux']].find(([mark]) => userAgent.includes(mark))?.[1]
  return system ? `${browser} on ${system}` : browser
}

export async function openSession (db, accountId, userAgent) {
  const token = newSecret()
  await db.query('DELETE FROM session WHERE expires_at < now()')
  await db.query(
    `INSERT INTO session (id, token_hash, account_id, label, expires_at)
     VALUES ($1,$2,$3,$4, now() + make_interval(secs => $5))`,
    [newId('ses'), sha256(token), accountId, browserLabel(userAgent), SESSION_SECONDS])
  return token
}

export function cookieValue (request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return null
}

export async function findSession (db, request) {
  const token = cookieValue(request, SESSION_COOKIE)
  if (!token) return null
  const { rows: [session] } = await db.query(
    `UPDATE session SET last_seen_at = now() WHERE token_hash = $1 AND expires_at > now()
     RETURNING id, account_id AS "accountId"`, [sha256(token)])
  return session ?? null
}

export async function requireSession (db, request) {
  const session = await findSession(db, request)
  if (!session) throw new HttpError(401, 'Sign in required')
  return session
}

export async function profile (pool, session) {
  const [account, identities, sessions] = await Promise.all([
    pool.query('SELECT id, name, email, password_hash IS NOT NULL AS "hasPassword" FROM account WHERE id = $1',
      [session.accountId]),
    pool.query('SELECT provider, label, created_at FROM identity WHERE account_id = $1 ORDER BY provider',
      [session.accountId]),
    pool.query(`SELECT id, label, created_at, last_seen_at, id = $2 AS current FROM session
                WHERE account_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC`,
    [session.accountId, session.id])
  ])
  return { ...account.rows[0], identities: identities.rows, sessions: sessions.rows }
}

/** End one of the account's own sessions. Its next request is refused. */
export async function revokeSession (pool, accountId, sessionId) {
  const ended = await pool.query('DELETE FROM session WHERE id = $1 AND account_id = $2', [sessionId, accountId])
  if (!ended.rowCount) throw new HttpError(404, 'Unknown session')
}

/** Change name, email or password. Changing how one signs in asks for the current password and ends other sessions. */
export async function updateProfile (pool, session, input) {
  const { rows: [account] } = await pool.query('SELECT email, password_hash FROM account WHERE id = $1',
    [session.accountId])
  const name = input?.name === undefined ? null : displayName(input.name)
  const email = input?.email === undefined ? account.email : emailAddress(input.email)
  const passwordHash = input?.password ? await hashPassword(password(input.password)) : null
  const credentialsChange = passwordHash !== null || email !== account.email
  if (credentialsChange && account.password_hash &&
      !(await passwordMatches(String(input?.currentPassword ?? ''), account.password_hash))) {
    throw new HttpError(403, 'The current password is wrong')
  }
  if (passwordHash && !email) throw new HttpError(400, 'A password needs an email address to sign in with')
  await transaction(pool, async db => {
    const taken = email && await db.query('SELECT 1 FROM account WHERE lower(email) = lower($1) AND id <> $2',
      [email, session.accountId])
    if (taken?.rowCount) throw new HttpError(409, 'Another account uses this email')
    await db.query(
      `UPDATE account SET name = coalesce($2, name), email = $3, password_hash = coalesce($4, password_hash)
       WHERE id = $1`, [session.accountId, name, email, passwordHash])
    if (credentialsChange) {
      await db.query('DELETE FROM session WHERE account_id = $1 AND id <> $2', [session.accountId, session.id])
    }
  })
}

export async function unlinkProvider (pool, accountId, provider) {
  await transaction(pool, async db => {
    const { rows: [account] } = await db.query(
      'SELECT password_hash IS NOT NULL AS has_password FROM account WHERE id = $1 FOR UPDATE', [accountId])
    const { rows } = await db.query('SELECT provider FROM identity WHERE account_id = $1', [accountId])
    if (!rows.some(r => r.provider === provider)) throw new HttpError(404, 'That sign-in method is not linked')
    if (!account.has_password && rows.length === 1) {
      throw new HttpError(409, 'This is the only way into the account. Set a password or link another one first')
    }
    await db.query('DELETE FROM identity WHERE account_id = $1 AND provider = $2', [accountId, provider])
  })
}

/** Operator recovery: whoever controls the database may set a new password. All sessions end. */
export async function resetPassword (pool, email) {
  const secret = randomBytes(18).toString('base64url')
  const hash = await hashPassword(secret)
  return transaction(pool, async db => {
    const { rows: [account] } = await db.query(
      'UPDATE account SET password_hash = $2 WHERE lower(email) = lower($1) RETURNING id', [email, hash])
    if (!account) throw new Error('No account uses that email')
    await db.query('DELETE FROM session WHERE account_id = $1', [account.id])
    return secret
  })
}
