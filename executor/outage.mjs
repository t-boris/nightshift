// Why the site could not be reached, in a few words that name the part that failed. Node reports every network
// failure as "fetch failed": the code of its cause says whether the site refused, was not found, or did not answer.

const WORDS = {
  refused: 'The site refused the connection: it is down, or the address is wrong',
  dns: 'The address of the site was not found: no network, or a wrong address',
  timeout: 'The site did not answer in time',
  tls: 'The certificate of the site was not accepted',
  network: 'The connection to the site was cut',
  gateway: 'The gateway in front of the site failed (HTTP 502)',
  server_timeout: 'The site gave up waiting for its own work (HTTP 504)',
  not_ready: 'The site is starting and not ready yet',
  schema: 'The site’s database schema is not at its build’s version: a migration is pending',
  database: 'The site cannot reach its database',
  database_timeout: 'The site’s database took too long to answer',
  database_quota: 'The site’s database has used up the allowance of its plan and was stopped by its provider',
  internal: 'The site failed while handling the request'
}

const CODES = [
  [/^ECONNREFUSED$/, 'refused'],
  [/^(ENOTFOUND|EAI_AGAIN|EAI_NODATA|EAI_NONAME)$/, 'dns'],
  [/^(ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|EHOSTUNREACH|ENETUNREACH)$/, 'timeout'],
  [/^(CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|ERR_TLS|ERR_SSL|HOSTNAME_MISMATCH)/, 'tls'],
  [/^(ECONNRESET|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)$/, 'network']
]

/** The cause and the words for any error met while talking to the site. */
export function describeFailure (error) {
  // An answer of the site: it names its own cause when it knows it, and the status says the rest.
  if (typeof error?.status === 'number' && error.status >= 500) {
    const cause = Object.hasOwn(WORDS, error.reason) ? error.reason
      : error.status === 502 ? 'gateway' : error.status === 504 ? 'server_timeout' : 'internal'
    return { cause, text: WORDS[cause], status: error.status }
  }
  if (typeof error?.status === 'number') return { cause: 'refused_request', text: error.message, status: error.status }
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return { cause: 'timeout', text: WORDS.timeout }
  const code = String(error?.cause?.code ?? error?.code ?? '')
  const found = CODES.find(([pattern]) => pattern.test(code))
  if (found) return { cause: found[1], text: WORDS[found[1]] }
  // Not a failure to reach the site at all: a mistake of the program, told as it is.
  if (error?.message === 'fetch failed') return { cause: 'network', text: WORDS.network }
  return { cause: 'other', text: error?.message ?? String(error) }
}
