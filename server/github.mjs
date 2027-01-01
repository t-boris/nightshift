import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { newSecret, sha256 } from '../shared/protocol.mjs'
import { githubCloneAddress } from '../shared/address.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const endpoints = { authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', api: 'https://api.github.com' }
const callback = origin => `${origin}/api/account/github/callback`
const copyTime = value => Number.isSafeInteger(value) && value > 0 && value <= 31_622_400

export function configuration (env = process.env) {
  const { NIGHTSHIFT_GITHUB_APP_ID: id, NIGHTSHIFT_GITHUB_APP_SECRET: secret, NIGHTSHIFT_GITHUB_APP_SLUG: slug, NIGHTSHIFT_GITHUB_TOKEN_KEY: encoded } = env
  const key = Buffer.from(encoded ?? '', 'base64')
  if (id && secret && /^[\w-]+$/.test(slug ?? '') && key.length === 32) return { ...endpoints, id, secret, slug, key }
  return null
}

const header = token => ({ 'user-agent': 'NightShift', accept: 'application/vnd.github+json', authorization: `Bearer ${token}` })
const configured = config => { if (!config) throw new HttpError(503, 'GitHub repository access is not configured on this NightShift site') }

function seal (config, account, token) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', config.key, nonce)
  cipher.setAAD(Buffer.from(account))
  const value = Buffer.concat([cipher.update(JSON.stringify({ access: token.access_token, refresh: token.refresh_token })), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), value]).toString('base64')
}

function unseal (config, row) {
  const value = Buffer.from(row.credentials, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', config.key, value.subarray(0, 12))
  cipher.setAAD(Buffer.from(row.account_id))
  cipher.setAuthTag(value.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]))
}

async function fetchObject (url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!response || response.status >= 500) throw new HttpError(502, 'GitHub did not respond. Try again.')
  return response.ok ? await response.json().catch(() => null) : null
}

async function exchange (config, fields) {
  const token = await fetchObject(config.token, {
    method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.id, client_secret: config.secret, ...fields })
  })
  if (!/^ghu_[\w]+$/.test(token?.access_token ?? '') || !/^ghr_[\w]+$/.test(token?.refresh_token ?? '') ||
      !copyTime(token.expires_in) || !copyTime(token.refresh_token_expires_in)) {
    throw new HttpError(409, 'GitHub could not issue an expiring authorization. Reconnect in your NightShift profile.')
  }
  return token
}

export async function status (pool, config, account) {
  const { rows: [connection] } = await pool.query(
    `SELECT login, github_id AS id, refresh_expires_at <= now() AS expired FROM github_connection WHERE account_id = $1`, [account])
  return { configured: Boolean(config), connection: connection ?? null, install: config ? `https://github.com/apps/${config.slug}/installations/new` : null }
}

export async function start (pool, config, origin, session) {
  configured(config)
  const state = newSecret()
  const verifier = randomBytes(32).toString('base64url')
  await pool.query('DELETE FROM github_authorization WHERE expires_at <= now()')
  await pool.query(`INSERT INTO github_authorization (state_hash, session_id, verifier, expires_at)
    VALUES ($1,$2,$3,now() + interval '10 minutes')`, [sha256(state), session.id, verifier])
  const url = new URL(config.authorize)
  url.search = new URLSearchParams({ client_id: config.id, redirect_uri: callback(origin), prompt: 'select_account', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
  return { url: url.href }
}

export async function finish (pool, config, origin, session, query) {
  configured(config)
  const state = query.get('state')
  if (!state || !session) throw new HttpError(401, 'Start GitHub authorization in your NightShift profile.')
  const { rows: [attempt] } = await pool.query(`DELETE FROM github_authorization
    WHERE state_hash = $1 AND session_id = $2 AND expires_at > now() RETURNING verifier`, [sha256(state), session.id])
  const code = query.get('code')
  if (!attempt || !code) throw new HttpError(400, 'GitHub authorization expired or was cancelled. Start again in your profile.')
  const token = await exchange(config, { code, redirect_uri: callback(origin), code_verifier: attempt.verifier })
  const user = await fetchObject(`${config.api}/user`, { headers: header(token.access_token) })
  if (!Number.isSafeInteger(user?.id) || !/^[\w-]{1,100}$/.test(user.login ?? '')) throw new HttpError(401, 'GitHub did not identify this account')
  await pool.query(`INSERT INTO github_connection (account_id, github_id, login, credentials, expires_at, refresh_expires_at)
    VALUES ($1,$2,$3,$4,now() + make_interval(secs => $5),now() + make_interval(secs => $6))
    ON CONFLICT (account_id) DO UPDATE SET github_id = excluded.github_id, login = excluded.login, credentials = excluded.credentials,
      expires_at = excluded.expires_at, refresh_expires_at = excluded.refresh_expires_at`,
    [session.accountId, String(user.id), user.login, seal(config, session.accountId, token), token.expires_in, token.refresh_token_expires_in])
    .catch(error => { if (error.code === '23505') throw new HttpError(409, 'This GitHub account is connected to another NightShift profile'); throw error })
}

export async function disconnect (pool, session) {
  await transaction(pool, async db => {
    await db.query('DELETE FROM github_authorization WHERE session_id IN (SELECT id FROM session WHERE account_id = $1)', [session.accountId])
    await db.query('DELETE FROM github_connection WHERE account_id = $1', [session.accountId])
  })
}

async function access (db, config, account) {
  const { rows: [row] } = await db.query('SELECT * FROM github_connection WHERE account_id = $1 FOR UPDATE', [account])
  if (!row) return null
  configured(config)
  if (row.refresh_expires_at <= new Date()) throw new HttpError(409, 'Reconnect GitHub in your NightShift profile.')
  const credentials = unseal(config, row)
  if (row.expires_at.getTime() > Date.now() + 120_000) return credentials.access
  const token = await exchange(config, { grant_type: 'refresh_token', refresh_token: credentials.refresh })
  await db.query(`UPDATE github_connection SET credentials = $2, expires_at = now() + make_interval(secs => $3),
    refresh_expires_at = now() + make_interval(secs => $4) WHERE account_id = $1`,
  [account, seal(config, account, token), token.expires_in, token.refresh_token_expires_in])
  return token.access_token
}

export async function check (pool, config, account) {
  const token = await transaction(pool, db => access(db, config, account))
  if (!token) throw new HttpError(409, 'Connect GitHub in your NightShift profile first.')
  const user = await fetchObject(`${config.api}/user`, { headers: header(token) })
  if (!user?.id) throw new HttpError(409, 'GitHub no longer accepts this authorization. Reconnect your account.')
  const { rowCount } = await pool.query('UPDATE github_connection SET login = $3 WHERE account_id = $1 AND github_id = $2',
    [account, String(user.id), String(user.login).slice(0, 100)])
  if (!rowCount) throw new HttpError(409, 'The GitHub connection changed. Check it again.')
}

export async function pullRequest (db, config, account, repository, number) {
  const url = `${config?.api ?? endpoints.api}/repos/${repository}/pulls/${number}`
  const publicRequest = await fetchObject(url, { headers: { 'user-agent': 'NightShift', accept: 'application/vnd.github+json' } })
  if (publicRequest || !config) return publicRequest
  const token = await access(db, config, account)
  return token ? fetchObject(url, { headers: header(token) }) : null
}

/** Only the requester's own paired computer may retrieve access, for its pending clone request. */
export async function cloneAccess (pool, config, device, request) {
  return transaction(pool, async db => {
    const { rows: [job] } = await db.query(`SELECT q.url, q.account_id FROM repository_request q
      JOIN device d ON d.id = q.device_id AND d.account_id = q.account_id
      WHERE q.id = $1 AND d.id = $2 AND d.revoked_at IS NULL AND q.kind = 'clone' AND q.status = 'pending'
      AND (q.project_id IS NULL OR EXISTS (SELECT 1 FROM project p WHERE p.id = q.project_id AND (p.account_id = q.account_id
        OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = q.account_id))))
      FOR SHARE OF q, d`, [request, device])
    const url = githubCloneAddress(job?.url)
    if (!url) throw new HttpError(404, 'Unknown GitHub clone request')
    const token = await access(db, config, job.account_id)
    return { url, token }
  })
}
