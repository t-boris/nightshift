// Sign-in with GitHub or Google (F04). Authorization code flow with state and PKCE, asking for identity only.
// A provider account reaches a NightShift account only through an explicit link made while signed in,
// or through the one-time grant that creates a new account. A matching email address grants nothing.
import { createHash, randomBytes } from 'node:crypto'
import { newSecret, sha256 } from '../shared/protocol.mjs'
import { createAccount, hasAccount } from './accounts.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { acceptProjectGrant } from './project-members.mjs'

export const STATE_COOKIE = 'ns_oauth'
export const STATE_SECONDS = 600

const PROVIDERS = {
  github: {
    name: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    user: 'https://api.github.com/user',
    scope: 'read:user',
    identity: user => ({ subject: user.id, label: user.login, name: user.name || user.login, email: user.email })
  },
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    user: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    identity: user => ({
      subject: user.sub, label: user.email ?? user.name, name: user.name || user.email,
      email: user.email_verified ? user.email : null
    })
  }
}

/** Providers that have a client id and secret. `overrides` replaces endpoints, for tests. */
export function providersFromEnvironment (env = process.env, overrides = {}) {
  const configured = {}
  for (const [id, provider] of Object.entries(PROVIDERS)) {
    const clientId = env[`${id.toUpperCase()}_CLIENT_ID`]
    const clientSecret = env[`${id.toUpperCase()}_CLIENT_SECRET`]
    if (clientId && clientSecret) configured[id] = { ...provider, id, clientId, clientSecret, ...overrides[id] }
  }
  return configured
}

const redirectUri = (origin, provider) => `${origin}/api/auth/${provider.id}/callback`

/** Record one attempt and return where to send the browser. */
export async function start (pool, provider, origin, { purpose, accountId = null, grant = null }) {
  if (purpose === 'setup' && await hasAccount(pool)) {
    throw new HttpError(409, 'This installation already has an account. Sign in or ask for an invitation')
  }
  const state = newSecret()
  const verifier = randomBytes(32).toString('base64url')
  await pool.query('DELETE FROM oauth_state WHERE expires_at < now()')
  await pool.query(
    `INSERT INTO oauth_state (state_hash, provider, verifier, purpose, account_id, grant_hash, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(secs => $7))`,
    [sha256(state), provider.id, verifier, purpose, accountId, grant && sha256(grant.trim()), STATE_SECONDS])
  const url = new URL(provider.authorize)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: provider.clientId,
    redirect_uri: redirectUri(origin, provider),
    scope: provider.scope,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  })
  return { url: url.href, state }
}

async function fetchJson (url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) })
    .catch(() => null)
  const body = response?.ok ? await response.json().catch(() => null) : null
  if (!body) throw new HttpError(502, 'The provider did not answer. Try again')
  return body
}

async function identify (provider, origin, code, verifier) {
  const token = await fetchJson(provider.token, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: provider.clientId, client_secret: provider.clientSecret,
      code, redirect_uri: redirectUri(origin, provider), code_verifier: verifier
    })
  })
  if (!token.access_token) throw new HttpError(401, `${provider.name} did not confirm the sign-in`)
  // The access token is used for this one request and never stored.
  const user = await fetchJson(provider.user, {
    headers: { accept: 'application/json', authorization: `Bearer ${token.access_token}`, 'user-agent': 'NightShift' }
  })
  const identity = provider.identity(user)
  if (!identity.subject) throw new HttpError(401, `${provider.name} did not identify the account`)
  return { ...identity, subject: String(identity.subject), label: String(identity.label).slice(0, 200) }
}

/**
 * Finish an attempt: the state must be the one this browser started, unused and unexpired.
 * Returns the account to open a session for, or null after linking.
 */
export async function finish (pool, provider, origin, { state, code, cookieState, session }) {
  if (!state || state !== cookieState) throw new HttpError(401, 'This sign-in was not started in this browser')
  const { rows: [attempt] } = await pool.query(
    'DELETE FROM oauth_state WHERE state_hash = $1 AND provider = $2 AND expires_at > now() RETURNING *',
    [sha256(state), provider.id])
  if (!attempt) throw new HttpError(401, 'This sign-in expired or was already used. Start again')
  if (!code) throw new HttpError(401, `${provider.name} sign-in was not completed`)
  const identity = await identify(provider, origin, code, attempt.verifier)

  return transaction(pool, async db => {
    const { rows: [known] } = await db.query(
      'SELECT account_id FROM identity WHERE provider = $1 AND subject = $2', [provider.id, identity.subject])
    if (attempt.purpose === 'link') {
      // The person who asked for the link must still be the one signed in.
      if (session?.accountId !== attempt.account_id) throw new HttpError(401, 'Sign in again, then link')
      if (known && known.account_id !== attempt.account_id) {
        throw new HttpError(409, `This ${provider.name} account is linked to another NightShift account`)
      }
      const mine = await db.query('SELECT subject FROM identity WHERE account_id = $1 AND provider = $2',
        [attempt.account_id, provider.id])
      if (mine.rowCount && mine.rows[0].subject !== identity.subject) {
        throw new HttpError(409, `Another ${provider.name} account is already linked. Unlink it first`)
      }
      if (!known) await link(db, provider, identity, attempt.account_id)
      return null
    }
    if (attempt.purpose === 'signin') {
      if (!known) {
        throw new HttpError(403, `No NightShift account uses this ${provider.name} login. ` +
          'Sign in another way and link it in your profile')
      }
      return known.account_id
    }
    if (known && attempt.purpose === 'invitation' && await acceptProjectGrant(db, attempt.grant_hash, known.account_id)) {
      return known.account_id
    }
    if (known) throw new HttpError(409, `This ${provider.name} account already has a NightShift account. Sign in`)
    const accountId = await createAccount(db, {
      purpose: attempt.purpose, grantHash: attempt.grant_hash,
      name: String(identity.name).slice(0, 100), email: identity.email ?? null, passwordHash: null
    })
    await link(db, provider, identity, accountId)
    return accountId
  })
}

const link = (db, provider, identity, accountId) =>
  db.query('INSERT INTO identity (provider, subject, account_id, label) VALUES ($1,$2,$3,$4)',
    [provider.id, identity.subject, accountId, identity.label])
