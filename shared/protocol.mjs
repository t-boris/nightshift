// Constants and helpers shared by the service and the executor. See docs/executor-protocol.md.
import { createHash, randomBytes } from 'node:crypto'

export const PROTOCOL_VERSION = 1
export const CHANNEL_PATH = '/api/executor/ws'
export const CLOSE_REVOKED = 4001
export const CLOSE_REPLACED = 4002
/** Most frames one HTTPS exchange may carry. The sender splits at it and the service refuses more. */
export const EXCHANGE_FRAMES_MAX = 500

export const newId = prefix => `${prefix}_${randomBytes(9).toString('base64url')}`
export const newSecret = () => randomBytes(32).toString('base64url')
export const sha256 = value => createHash('sha256').update(value).digest('hex')

/** Stable JSON so that equal payloads hash equally regardless of key order. */
export function canonical (value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(k => value[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

export const isLoopbackHost = hostname => LOOPBACK.has(hostname)

/** Cleartext is accepted on the same computer only. Remote sites require TLS. */
export function assertSafeSite (site) {
  const url = new URL(site)
  if (url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))) return url.origin
  throw new Error(`Refusing plaintext access to a remote site: ${url.origin}`)
}
