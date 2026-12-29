// The local web and API service, loopback only. Several instances may share one database.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import health from '../api/health.js'
import { isLoopbackHost, CHANNEL_PATH } from '../shared/protocol.mjs'
import { rejectUpgrade } from '../shared/websocket.mjs'
import * as auth from './auth.mjs'
import { createChannel } from './channel.mjs'
import { createPool, loadMigrations, migrate, schemaIsCurrent } from './db.mjs'
import { HttpError } from './errors.mjs'
import * as tasks from './tasks.mjs'

const ROOT = new URL('../', import.meta.url)
const BODY_LIMIT = 64 * 1024
// An event batch is bounded by the executor at 1 MiB, the same as over the socket.
const EXCHANGE_BODY_LIMIT = 2 * 1024 * 1024
const COCKPIT = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['web/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8']
}

export async function createApp ({ databaseUrl, leaseSeconds = 60, tickMs = 1000, log = console.log, webSocket = true }) {
  const pool = createPool(databaseUrl)
  const migrations = await loadMigrations()
  let ready = false
  let closed = false
  let retry

  async function prepare () {
    try {
      await migrate(pool, migrations)
      ready = true
      if (!(await auth.hasSession(pool))) await printSetupSecret()
    } catch (error) {
      log(`Service is not ready: ${error.message}`)
      if (!closed) retry = setTimeout(prepare, 2000)
    }
  }

  async function printSetupSecret () {
    log(`One-time owner setup secret (valid for one hour):\n\n    ${await auth.createSetupSecret(pool)}\n`)
  }

  const channel = createChannel({ pool, leaseSeconds, tickMs, isReady: () => ready, webSocket })
  const server = createServer(handle)
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {})
    if (!isLocalRequest(request) || request.url !== CHANNEL_PATH) return rejectUpgrade(socket, 403, 'Forbidden')
    channel.upgrade(request, socket, head)
  })

  async function handle (request, response) {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    try {
      if (!isLocalRequest(request)) throw new HttpError(403, 'Remote plaintext access is refused')
      const { pathname } = new URL(request.url, 'http://localhost')
      if (pathname === '/api/health') return await readiness(request, response)
      if (pathname.startsWith('/api/')) {
        if (!ready) {
          response.setHeader('Retry-After', '2')
          throw new HttpError(503, 'The service is not ready. Try again')
        }
        return await api(request, response, pathname)
      }
      await serveFile(request, response, pathname)
    } catch (error) {
      if (error instanceof HttpError) return json(response, error.status, { error: error.message })
      console.warn('Request failed:', error.message)
      response.setHeader('Retry-After', '2')
      json(response, 503, { error: 'The service could not complete the request. Try again' })
    }
  }

  async function readiness (request, response) {
    const current = ready && await schemaIsCurrent(pool, migrations).catch(() => false)
    if (!current) return json(response, 503, { ready: false })
    await health(request, response)
  }

  async function api (request, response, path) {
    const method = request.method
    if (method !== 'GET') requireSameOrigin(request)
    let match

    // Executor endpoints authenticate with pairing codes and device credentials.
    if (path.startsWith('/api/executor/')) {
      const exchange = method === 'POST' && (path === '/api/executor/poll' || path === '/api/executor/events')
      if (path === '/api/executor/pair' && method === 'POST') {
        return json(response, 201, await auth.pairDevice(pool, await readBody(request, BODY_LIMIT)))
      }
      // The credential is checked before the larger exchange body is read.
      const deviceId = await auth.requireDevice(pool, request)
      const body = await readBody(request, exchange ? EXCHANGE_BODY_LIMIT : BODY_LIMIT)
      if (path === '/api/executor/token' && method === 'POST') {
        return json(response, 200, { token: await auth.issueAccessToken(pool, deviceId) })
      }
      if (exchange) {
        // HTTPS fallback for a device whose network blocks the WebSocket upgrade. Same credential, frames and checks.
        const abort = new AbortController()
        response.on('close', () => abort.abort())
        const result = await channel.exchange(deviceId, body, { deliver: path.endsWith('/poll'), signal: abort.signal })
        if (!result) throw new HttpError(403, 'This device has been revoked')
        if (result.unsupported) throw new HttpError(400, 'Unsupported protocol version')
        if (result.tooLarge) throw new HttpError(400, 'Too many frames in one request')
        return json(response, 200, result)
      }
      if (path === '/api/executor/repositories' && method === 'POST') {
        await tasks.addRepository(pool, deviceId, body)
        return json(response, 200, {})
      }
      if ((match = path.match(/^\/api\/executor\/repositories\/([\w-]+)$/)) && method === 'DELETE') {
        await tasks.removeRepository(pool, deviceId, match[1])
        return json(response, 200, {})
      }
      throw new HttpError(404, 'Not found')
    }

    if (path === '/api/session' && method === 'POST') {
      const token = await auth.openSession(pool, (await readBody(request)).secret)
      response.setHeader('Set-Cookie', sessionCookie(token, auth.SESSION_SECONDS))
      return json(response, 201, {})
    }

    const session = await auth.requireOwner(pool, request)
    if (path === '/api/session' && method === 'DELETE') {
      await auth.closeSession(pool, session)
      response.setHeader('Set-Cookie', sessionCookie('', 0))
      return json(response, 200, {})
    }
    if (path === '/api/overview' && method === 'GET') return json(response, 200, await tasks.overview(pool))
    if (path === '/api/pairing-codes' && method === 'POST') return json(response, 201, await auth.createPairingCode(pool))
    if ((match = path.match(/^\/api\/devices\/([\w-]+)\/revoke$/)) && method === 'POST') {
      await tasks.revokeDevice(pool, match[1])
      channel.disconnect(match[1])
      return json(response, 200, {})
    }
    if (path === '/api/tasks' && method === 'POST') {
      const result = await tasks.submitTask(pool, request.headers['idempotency-key'], await readBody(request))
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)$/)) && method === 'GET') {
      return json(response, 200, await tasks.taskDetail(pool, match[1]))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/cancel$/)) && method === 'POST') {
      const result = await tasks.cancelTask(pool, match[1])
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/approvals\/([\w-]+)$/)) && method === 'POST') {
      const result = await tasks.answerApproval(pool, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    throw new HttpError(404, 'Not found')
  }

  await prepare()

  return {
    server,
    pool,
    createSetupSecret: () => auth.createSetupSecret(pool),
    listen: (port, host) => new Promise(resolve => server.listen(port, host, () => resolve(server.address().port))),
    async close () {
      closed = true
      clearTimeout(retry)
      channel.close()
      server.closeAllConnections()
      await new Promise(resolve => server.close(() => resolve()))
      await pool.end()
    }
  }
}

/** Only requests addressed to this computer by a loopback name. Also blocks DNS rebinding. */
function isLocalRequest (request) {
  try {
    return isLoopbackHost(new URL(`http://${request.headers.host}`).hostname)
  } catch {
    return false
  }
}

/** A browser sends Origin on state-changing requests. It must be this site. */
function requireSameOrigin (request) {
  const origin = request.headers.origin
  if (origin && origin !== `http://${request.headers.host}`) throw new HttpError(403, 'Cross-origin request refused')
}

const sessionCookie = (value, maxAge) =>
  `${auth.SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`

async function readBody (request, limit = BODY_LIMIT) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'Request body is too large')
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    if (!request.headers['content-type']?.startsWith('application/json')) throw new Error()
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) ?? {}
  } catch {
    throw new HttpError(400, 'A JSON body is required')
  }
}

function json (response, status, body) {
  if (response.headersSent) return response.end()
  response.setHeader('Content-Type', 'application/json')
  response.setHeader('Cache-Control', 'no-store')
  response.writeHead(status).end(JSON.stringify(body))
}

/** Explicit allowlist: the Cockpit and the design gallery. */
async function serveFile (request, response, path) {
  let file, type
  if (COCKPIT[path]) {
    [file, type] = COCKPIT[path]
    response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    response.setHeader('Cache-Control', 'no-store')
  } else if (/^\/(?:gallery\.html|features\/f\d+-[a-z0-9-]+\/preview\/index\.html|atlas\/figures\/\d\d\.en\.svg)$/.test(path)) {
    file = `docs${path}`
    type = path.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8'
  }
  if (!file || request.method !== 'GET') throw new HttpError(404, 'Not found')
  const contents = await readFile(new URL(file, ROOT)).catch(() => { throw new HttpError(404, 'Not found') })
  response.setHeader('Content-Type', type)
  response.end(contents)
}
