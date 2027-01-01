// Native-side user session and typed API proxy for the Mac Tauri Project Workspace.
// Security boundaries:
// - Separate user session file (`desktop-session.json`, 0600) obtained only via explicit browser approval.
// - Never reads member workspace data using `pairing.credential`; pairing alone fails closed with 401.
// - Never returns raw session tokens or pending auth secrets to the WebView.
// - Only allows explicit HTTP methods and strict `/api/...` member paths (never `/api/executor/...`).
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertSafeSite } from '../shared/protocol.mjs'
import { ensureHome, readJson } from './state.mjs'

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const SESSION_COOKIE = 'ns_session'
const REQUEST_TIMEOUT_MS = 30_000

function sessionPath (home) { return join(home, 'desktop-session.json') }
function pendingPath (home) { return join(home, 'desktop-auth-pending.json') }
function pairingPath (home) { return join(home, 'pairing.json') }

function writeSecretJson (path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  try { chmodSync(path, 0o600) } catch {}
}

function readPairingSite (home) {
  const pairing = readJson(pairingPath(home), null)
  return pairing?.site ? String(pairing.site).replace(/\/$/, '') : null
}

function resolveSite (home, explicitSite) {
  const candidate = explicitSite ? String(explicitSite).trim().replace(/\/$/, '') : readPairingSite(home)
  if (!candidate) throw new Error('No NightShift site configured. Pair this computer or enter the site address first.')
  assertSafeSite(candidate)
  return candidate
}

/** Validate a member API path so the native proxy cannot be redirected to arbitrary URLs or executor endpoints. */
export function validateMemberApiPath (rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length < 5 || rawPath.length > 2048) {
    throw new Error('Invalid API path')
  }
  if (/[\r\n\0]/.test(rawPath)) throw new Error('Invalid characters in API path')
  if (!rawPath.startsWith('/api/') || rawPath.startsWith('/api/executor/') || rawPath.startsWith('//')) {
    throw new Error('Only NightShift member /api/ paths are allowed')
  }
  const parsed = new URL(rawPath, 'http://nightshift.local')
  if (parsed.origin !== 'http://nightshift.local') throw new Error('Cross-origin API path refused')
  if (!parsed.pathname.startsWith('/api/') || parsed.pathname.startsWith('/api/executor/')) {
    throw new Error('Path escapes member /api/ namespace')
  }
  const segments = parsed.pathname.split('/')
  if (segments.some(s => s === '..' || s === '.')) throw new Error('Path traversal in API path is refused')
  return `${parsed.pathname}${parsed.search}`
}

/** Current desktop workspace sign-in state without leaking any token or secret. */
export function siteStatus (home) {
  ensureHome(home)
  const session = readJson(sessionPath(home), null)
  const pending = readJson(pendingPath(home), null)
  const pairedSite = readPairingSite(home)
  const site = session?.site || pending?.site || pairedSite || null
  return {
    site,
    pairedSite,
    signedIn: Boolean(session?.sessionToken && session?.site),
    account: session?.account ?? null,
    signedInAt: session?.signedInAt ?? null,
    pending: pending?.requestId ? {
      site: pending.site,
      userCode: pending.userCode,
      approveUrl: pending.approveUrl,
      createdAt: pending.createdAt
    } : null
  }
}

/** Start explicit browser sign-in for the Mac workspace (separate from device pairing). */
export async function siteAuthStart (home, explicitSite) {
  ensureHome(home)
  const site = resolveSite(home, explicitSite)
  const response = await fetch(`${site}/api/desktop-auth/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'NightShift-Mac-Workspace/1.0 (Mac OS X)' },
    body: '{}',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Could not start desktop sign-in (${response.status})`)
  writeSecretJson(pendingPath(home), {
    site,
    requestId: data.requestId,
    secret: data.secret,
    userCode: data.userCode,
    approveUrl: data.approveUrl,
    createdAt: new Date().toISOString()
  })
  return {
    site,
    userCode: data.userCode,
    approveUrl: data.approveUrl,
    expiresSeconds: data.expiresSeconds
  }
}

/** Poll browser sign-in approval and claim the separate user session strictly on the native side. */
export async function siteAuthPoll (home) {
  ensureHome(home)
  const pending = readJson(pendingPath(home), null)
  if (!pending?.requestId || !pending?.secret || !pending?.site) {
    return { signedIn: false, pending: false, error: 'No pending sign-in request.' }
  }
  const response = await fetch(`${pending.site}/api/desktop-auth/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'NightShift-Mac-Workspace/1.0 (Mac OS X)' },
    body: JSON.stringify({ requestId: pending.requestId, secret: pending.secret }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 || response.status === 404) rmSync(pendingPath(home), { force: true })
    return { signedIn: false, pending: false, error: data.error || `Sign-in failed (${response.status})` }
  }
  if (data.pending) {
    return {
      signedIn: false,
      pending: true,
      site: pending.site,
      userCode: pending.userCode,
      approveUrl: pending.approveUrl
    }
  }
  if (!data.sessionToken) throw new Error('Site did not return a user session token.')
  writeSecretJson(sessionPath(home), {
    site: pending.site,
    sessionToken: data.sessionToken,
    account: data.account ?? null,
    signedInAt: new Date().toISOString()
  })
  rmSync(pendingPath(home), { force: true })
  return {
    signedIn: true,
    pending: false,
    site: pending.site,
    account: data.account ?? null
  }
}

/** End the desktop workspace session on the site and remove local session files. */
export async function siteSignOut (home) {
  ensureHome(home)
  const session = readJson(sessionPath(home), null)
  if (session?.site && session?.sessionToken) {
    await fetch(`${session.site}/api/session`, {
      method: 'DELETE',
      headers: {
        cookie: `${SESSION_COOKIE}=${session.sessionToken}`,
        'user-agent': 'NightShift-Mac-Workspace/1.0 (Mac OS X)'
      },
      signal: AbortSignal.timeout(10_000)
    }).catch(() => {})
  }
  rmSync(sessionPath(home), { force: true })
  rmSync(pendingPath(home), { force: true })
  return { signedIn: false }
}

/**
 * Call a NightShift member API endpoint using the separate native desktop user session.
 * Never falls back to pairing credentials; returns 401 when not signed in.
 */
export async function siteApi (home, { method = 'GET', path, body, idempotencyKey } = {}) {
  ensureHome(home)
  const verb = String(method || 'GET').toUpperCase()
  if (!ALLOWED_METHODS.has(verb)) {
    return { ok: false, status: 400, body: { error: `HTTP method ${verb} is not allowed` } }
  }
  let safePath
  try {
    safePath = validateMemberApiPath(path)
  } catch (error) {
    return { ok: false, status: 400, body: { error: error.message } }
  }
  const session = readJson(sessionPath(home), null)
  if (!session?.sessionToken || !session?.site) {
    return {
      ok: false,
      status: 401,
      body: { error: 'Sign in to NightShift in the browser to open the project workspace.' }
    }
  }
  const headers = {
    cookie: `${SESSION_COOKIE}=${session.sessionToken}`,
    accept: 'application/json',
    'user-agent': 'NightShift-Mac-Workspace/1.0 (Mac OS X)'
  }
  if (typeof idempotencyKey === 'string' && idempotencyKey.trim() && idempotencyKey.length <= 128 && !/[\r\n]/.test(idempotencyKey)) {
    headers['idempotency-key'] = idempotencyKey.trim()
  }
  const hasBody = body !== undefined && verb !== 'GET'
  if (hasBody) headers['content-type'] = 'application/json'

  let response
  try {
    response = await fetch(`${session.site}${safePath}`, {
      method: verb,
      headers,
      body: hasBody ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  } catch (error) {
    return { ok: false, status: 503, body: { error: error.message || 'Could not reach the NightShift site.' } }
  }

  const contentType = response.headers.get('content-type') || ''
  let parsed
  if (contentType.includes('application/json')) {
    parsed = await response.json().catch(() => ({}))
  } else {
    const text = await response.text().catch(() => '')
    parsed = response.ok ? { text } : { error: text || `Request failed (${response.status})` }
  }
  if (response.status === 401 && existsSync(sessionPath(home))) {
    rmSync(sessionPath(home), { force: true })
  }
  return { ok: response.ok, status: response.status, body: parsed }
}
