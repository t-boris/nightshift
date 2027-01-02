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

export function githubSlug (address) {
  const clone = githubCloneAddress(address)
  if (!clone) return null
  return new URL(clone).pathname.slice(1, -4).toLowerCase()
}

export function parseIssueUrl (value) {
  const raw = String(value ?? '').trim()
  const match = /^https:\/\/github\.com\/([a-z0-9-]+)\/([a-z0-9_.-]+)\/(issues|pull)\/([1-9]\d{0,9})(?:[/?#].*)?$/i.exec(raw)
  if (!match) return null
  if (match[3].toLowerCase() === 'pull') {
    throw new HttpError(400, 'That link is a pull request, not a GitHub issue. Paste an issue URL.')
  }
  const slug = `${match[1]}/${match[2]}`.toLowerCase()
  const number = Number(match[4])
  return { slug, number, url: `https://github.com/${slug}/issues/${number}` }
}

export function parseClosingIssues (body, slug = null) {
  const found = new Set()
  const pattern = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+(?:([a-z0-9-]+\/[a-z0-9_.-]+))?#([1-9]\d{0,9})\b/gi
  for (const match of String(body ?? '').matchAll(pattern)) {
    const repo = match[1]?.toLowerCase()
    if (repo && slug && repo !== slug.toLowerCase()) continue
    found.add(Number(match[2]))
  }
  return [...found]
}

async function fetchStatus (url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!response) return { ok: false, status: 0, data: null, error: 'GitHub did not respond.' }
  const data = await response.json().catch(() => null)
  if (response.status >= 500) return { ok: false, status: response.status, data, error: `GitHub returned HTTP ${response.status}.` }
  return {
    ok: response.ok,
    status: response.status,
    data,
    error: response.ok ? null : (typeof data?.message === 'string' ? data.message : `GitHub returned HTTP ${response.status}.`)
  }
}

async function readEndpoint (db, config, account, path) {
  const url = `${config?.api ?? endpoints.api}${path}`
  const publicResult = await fetchStatus(url, { headers: { 'user-agent': 'NightShift', accept: 'application/vnd.github+json' } })
  if (publicResult.ok || !config?.key) return publicResult
  const token = db && account ? await access(db, config, account).catch(() => null) : null
  if (!token) return publicResult
  return fetchStatus(url, { headers: header(token) })
}

export async function pullRequest (db, config, account, repository, number) {
  const url = `${config?.api ?? endpoints.api}/repos/${repository}/pulls/${number}`
  const publicRequest = await fetchObject(url, { headers: { 'user-agent': 'NightShift', accept: 'application/vnd.github+json' } })
  if (publicRequest || !config?.key) return publicRequest
  const token = await access(db, config, account)
  return token ? fetchObject(url, { headers: header(token) }) : null
}

/** List repository issues (adapted from MarkView GitHubClient+Issues.swift @1f99a29). */
export async function listIssues (db, config, account, repository, { state = 'open', search = '' } = {}) {
  const wanted = ['open', 'closed', 'all'].includes(state) ? state : 'open'
  const result = await readEndpoint(db, config, account, `/repos/${repository}/issues?state=${wanted}&per_page=50`)
  if (result.status === 0 || result.status >= 500) throw new HttpError(502, 'GitHub did not respond. Try again.')
  if (!result.ok || !Array.isArray(result.data)) {
    throw new HttpError(result.status === 404 ? 404 : 502, result.error || 'Could not read GitHub issues for this repository.')
  }
  const needle = String(search ?? '').trim().toLowerCase()
  return result.data
    .filter(item => item && !item.pull_request && Number.isSafeInteger(item.number))
    .map(item => ({
      number: item.number,
      title: String(item.title ?? ''),
      body: String(item.body ?? ''),
      state: String(item.state ?? 'open').toLowerCase(),
      url: String(item.html_url || `https://github.com/${repository}/issues/${item.number}`),
      author: typeof item.user?.login === 'string' ? item.user.login : null,
      labels: Array.isArray(item.labels) ? item.labels.map(l => typeof l === 'string' ? l : String(l?.name ?? '')).filter(Boolean) : [],
      updatedAt: item.updated_at ?? null,
      closedAt: item.closed_at ?? null
    }))
    .filter(item => !needle || `#${item.number}`.includes(needle) || item.title.toLowerCase().includes(needle) ||
      item.labels.some(l => l.toLowerCase().includes(needle)))
}

/** Read one GitHub issue by number (adapted from MarkView GitHubClient+Issues.swift @1f99a29). */
export async function issue (db, config, account, repository, number) {
  const result = await readEndpoint(db, config, account, `/repos/${repository}/issues/${number}`)
  if (result.status === 0 || result.status >= 500) throw new HttpError(502, 'GitHub did not respond. Try again.')
  if (result.status === 404) return null
  if (!result.ok || !result.data) throw new HttpError(502, result.error || 'Could not read GitHub issue.')
  return result.data
}

/** Read PR reviews from GitHub (adapted from MarkView GitHubClient+PullRequests.swift @1f99a29). */
export async function pullRequestReviews (db, config, account, repository, number) {
  const result = await readEndpoint(db, config, account, `/repos/${repository}/pulls/${number}/reviews?per_page=100`)
  if (!result.ok || !Array.isArray(result.data)) return { ok: false, status: result.status, reviews: [], error: result.error }
  return { ok: true, status: result.status, reviews: result.data, error: null }
}

/** Resolve a GitHub branch head commit SHA (adapted from MarkView GitHubClient+PullRequests.swift @1f99a29). */
export async function branchHead (db, config, account, repository, branch) {
  const encoded = encodeURIComponent(String(branch ?? '')).replace(/%2F/g, '/')
  const result = await readEndpoint(db, config, account, `/repos/${repository}/commits/${encoded}`)
  if (!result.ok || typeof result.data?.sha !== 'string' || !/^[0-9a-f]{40}$/i.test(result.data.sha)) return null
  return result.data.sha.toLowerCase()
}

/** List open pull requests for a bound repository. */
export async function listPullRequests (db, config, account, repository, { state = 'open' } = {}) {
  const wanted = ['open', 'closed', 'all'].includes(state) ? state : 'open'
  const result = await readEndpoint(db, config, account, `/repos/${repository}/pulls?state=${wanted}&per_page=30`)
  if (!result.ok || !Array.isArray(result.data)) return []
  return result.data.filter(pr => pr && Number.isSafeInteger(pr.number)).map(pr => ({
    number: pr.number,
    title: String(pr.title ?? ''),
    state: pr.merged_at ? 'merged' : String(pr.state ?? 'open').toLowerCase(),
    draft: Boolean(pr.draft),
    url: String(pr.html_url || `https://github.com/${repository}/pull/${pr.number}`),
    author: typeof pr.user?.login === 'string' ? pr.user.login : null,
    headBranch: pr.head?.ref ?? null,
    headSha: pr.head?.sha ?? null,
    baseBranch: pr.base?.ref ?? null,
    baseSha: pr.base?.sha ?? null
  }))
}

/** Read commit check-runs and commit statuses from GitHub (adapted from MarkView GitHubClient+Actions.swift @1f99a29). */
export async function commitChecks (db, config, account, repository, sha) {
  const [runs, status] = await Promise.all([
    readEndpoint(db, config, account, `/repos/${repository}/commits/${sha}/check-runs?per_page=100`),
    readEndpoint(db, config, account, `/repos/${repository}/commits/${sha}/status?per_page=100`)
  ])
  const checkRuns = runs.ok && Array.isArray(runs.data?.check_runs) ? runs.data.check_runs : []
  const statuses = status.ok && Array.isArray(status.data?.statuses) ? status.data.statuses : []
  if (!runs.ok && !status.ok) {
    return { ok: false, status: runs.status || status.status, checkRuns: [], statuses: [], error: runs.error || status.error }
  }
  return { ok: true, status: 200, checkRuns, statuses, error: null }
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
