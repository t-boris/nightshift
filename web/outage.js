// Why the site could not be shown, in a few words that name the part that failed: the network, a time limit, the
// database. Pure functions: the page asks, nothing here touches the document.

export const TIMEOUT_MS = 30000

const WORDS = {
  offline: 'This device is offline',
  network: 'The site did not answer: it is down, or the network to it is blocked',
  timeout: `The site timed out: no answer in ${TIMEOUT_MS / 1000} seconds`,
  gateway: 'The gateway in front of the site failed (HTTP 502)',
  server_timeout: 'The site gave up waiting for its own work (HTTP 504)',
  not_ready: 'The site is starting and not ready yet',
  schema: 'The site’s database schema is not at its build’s version: a migration is pending',
  database: 'The site cannot reach its database',
  database_timeout: 'The site’s database took too long to answer',
  database_quota: 'The site’s database has used up the allowance of its plan and was stopped by its provider: the owner of the site has to change the plan or wait until the allowance renews',
  unavailable: 'The site is unavailable (HTTP 503)',
  internal: 'The site failed while handling the request'
}

/** The cause of an answer that is not a success, from what the site said and from its status. */
export function causeOfAnswer (status, cause) {
  if (Object.hasOwn(WORDS, cause)) return cause
  if (status === 502) return 'gateway'
  if (status === 504) return 'server_timeout'
  if (status === 503) return 'unavailable'
  return 'internal'
}

/** The cause of a request that got no answer at all. */
export function causeOfSilence (error, online = true) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout'
  return online ? 'network' : 'offline'
}

/** One clear sentence explaining why a load failed, without claiming a stale screen is still shown. */
export function reason (error) {
  if (!error?.outage) return `The page could not draw the data (${error?.message ?? 'unknown error'}).`
  if (error.status && error.status < 500) return `${error.message}.`
  const reference = error.correlationId ? ` (reference ${String(error.correlationId).slice(0, 8)})` : ''
  return `${WORDS[error.cause] ?? WORDS.internal}${reference}.`
}

/**
 * The line shown while the last saved view is kept. An error of the page itself is told as it is, never as a
 * failure of the site; a refusal of the site (a 4xx) says what the site said.
 */
export function banner (error) {
  const kept = 'Showing the last saved view'
  return `${reason(error)} ${kept}`
}
