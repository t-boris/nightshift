// The web and API service. It answers on loopback, or at the one public HTTPS address it is configured with.
// Several instances may share one database.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isLoopbackHost, CHANNEL_PATH } from '../shared/protocol.mjs'
import { rejectUpgrade } from '../shared/websocket.mjs'
import * as computers from './computers.mjs'
import * as voice from './voice.mjs'
import * as accounts from './accounts.mjs'
import * as delivery from './delivery.mjs'
import * as discovery from './discovery.mjs'
import { diagnostics } from './diagnostics.mjs'
import * as expenses from './expenses.mjs'
import * as budgets from './budget.mjs'
import { addRate, listRates } from './pricing.mjs'
import { applyPrices, checkPrices } from './price-sources.mjs'
import * as subscriptions from './subscriptions.mjs'
import { reportAgents, reportStats } from './agents.mjs'
import * as auth from './auth.mjs'
import { createChannel } from './channel.mjs'
import { createPool, loadMigrations, migrate, schemaIsCurrent } from './db.mjs'
import { HttpError } from './errors.mjs'
import * as oauth from './oauth.mjs'
import * as outage from './outage.mjs'
import * as projects from './projects.mjs'
import * as callassistant from './callassistant.mjs'
import * as callnotice from './callnotice.mjs'
import * as push from './push.mjs'
import * as questions from './questions.mjs'
import * as tasks from './tasks.mjs'
import { usage } from './usage.mjs'
import * as work from './work.mjs'
import * as workflows from './workflow.mjs'

const ROOT = new URL('../', import.meta.url)
const BODY_LIMIT = 64 * 1024
// An event batch is bounded by the executor at 1 MiB, the same as over the socket.
const EXCHANGE_BODY_LIMIT = 2 * 1024 * 1024
const COCKPIT = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['web/app.js', 'text/javascript; charset=utf-8'],
  '/work.js': ['web/work.js', 'text/javascript; charset=utf-8'],
  '/flow.js': ['web/flow.js', 'text/javascript; charset=utf-8'],
  '/spend.js': ['web/spend.js', 'text/javascript; charset=utf-8'],
  '/health.js': ['web/health.js', 'text/javascript; charset=utf-8'],
  '/discovery.js': ['web/discovery.js', 'text/javascript; charset=utf-8'],
  '/calendar.js': ['web/calendar.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8'],
  '/projects.js': ['web/projects.js', 'text/javascript; charset=utf-8'],
  '/workspace.js': ['web/workspace.js', 'text/javascript; charset=utf-8'],
  '/inbox.js': ['web/inbox.js', 'text/javascript; charset=utf-8'],
  '/computers.js': ['web/computers.js', 'text/javascript; charset=utf-8'],
  '/voice.js': ['web/voice.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['web/sw.js', 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['appearance', 'themes', 'icons', 'backdrops/host', 'backdrops/signal', 'backdrops/dev',
    'backdrops/nature', 'backdrops/science', 'outage'].map(name => [`/${name}.js`, [`web/${name}.js`, 'text/javascript; charset=utf-8']])),
  '/manifest.webmanifest': ['web/manifest.webmanifest', 'application/manifest+json'],
  '/icons/app-192.png': ['web/icons/app-192.png', 'image/png'],
  '/icons/app-512.png': ['web/icons/app-512.png', 'image/png'],
  '/NOTICES.txt': ['web/NOTICES.txt', 'text/plain; charset=utf-8']
}

/** On Vercel the address is the project's own in production and the deployment's in a preview. */
function defaultPublicUrl () {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL
  const host = process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_URL
  return host ? `https://${host}` : undefined
}

export async function createApp ({
  databaseUrl, leaseSeconds = 60, tickMs = 1000, log = console.log, webSocket = true,
  publicUrl = defaultPublicUrl(), providers = oauth.providersFromEnvironment(),
  // Where an instance lives only as long as its requests, it cannot migrate, print secrets or rely on its timer.
  serverless = Boolean(process.env.VERCEL), revision = process.env.NIGHTSHIFT_REVISION || null,
  // The full Git commit being served: a computer installs exactly this one, and Git's own hashes prove that it did.
  commit = /^[0-9a-f]{40}$/.test(process.env.NIGHTSHIFT_COMMIT ?? '') ? process.env.NIGHTSHIFT_COMMIT : null,
  allowNewerSchema = serverless || process.env.NIGHTSHIFT_ALLOW_NEWER_SCHEMA === '1'
}) {
  const publicOrigin = publicUrl ? new URL(publicUrl).origin : null
  const pool = createPool(databaseUrl)
  const migrations = await loadMigrations()
  let ready = false
  // Why it is not ready, while it is not: the caller is told which part is missing.
  let unready = 'not_ready'
  let closed = false
  let retry

  async function prepare () {
    try {
      if (!serverless) await migrate(pool, migrations, { allowNewer: allowNewerSchema })
      else if (!(await schemaIsCurrent(pool, migrations, { allowNewer: true }))) {
        throw Object.assign(new Error('The database is behind this build. Run the migration job'), { reason: 'schema' })
      }
      ready = true
      // Function logs are kept by the host, so a secret never goes there.
      if (!serverless && !(await accounts.hasAccount(pool))) await printSetupSecret()
    } catch (error) {
      unready = outage.causeOf(error)
      log(`Service is not ready (${unready}): ${error.message}`)
      if (!closed) retry = setTimeout(prepare, 2000)
    }
  }

  async function printSetupSecret () {
    log(`One-time setup secret for the first account (valid for one hour):\n\n    ${await accounts.createSetupSecret(pool)}\n`)
  }

  const channel = createChannel({ pool, leaseSeconds, tickMs, isReady: () => ready, webSocket })
  const server = createServer(handle)
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {})
    if (!originOf(request) || request.url !== CHANNEL_PATH) return rejectUpgrade(socket, 403, 'Forbidden')
    channel.upgrade(request, socket, head)
  })

  async function handle (request, response) {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    try {
      if (!originOf(request)) throw new HttpError(403, 'Remote plaintext access is refused')
      if (originOf(request) === publicOrigin) response.setHeader('Strict-Transport-Security', 'max-age=31536000')
      const { pathname } = new URL(request.url, 'http://localhost')
      if (pathname === '/api/health') return await readiness(request, response)
      // What is being served, so a release can be compared with what was meant to be released.
      if (pathname === '/api/version') return json(response, 200, { revision, commit })
      if (pathname.startsWith('/api/')) {
        if (!ready) {
          response.setHeader('Retry-After', '2')
          throw new HttpError(503, `${outage.WORDS[unready]}. Try again`, unready)
        }
        return await api(request, response, pathname)
      }
      // The script that sets a computer up. It is plain text to read before it is run, and holds no secret.
      if (pathname === '/install.sh' && request.method === 'GET') {
        const script = await readFile(new URL('web/install.sh', ROOT)).catch(() => { throw new HttpError(404, 'Not found') })
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('X-Content-Type-Options', 'nosniff')
        return response.end(script)
      }
      // A file the owner chose to share. Whoever has the link reads it, until it ends or is revoked.
      if (pathname.startsWith('/s/') && request.method === 'GET') {
        if (!ready) throw new HttpError(503, `${outage.WORDS[unready]}. Try again`, unready)
        return sendFile(response, await callassistant.readShared(pool, pathname.slice(3)), { shared: true })
      }
      await serveFile(request, response, pathname)
    } catch (error) {
      if (error instanceof HttpError) return json(response, error.status, { error: error.message, ...(error.reason ? { cause: error.reason } : {}) })
      // The identifier ties what the caller saw to this line. The message alone is logged: never a body or a header.
      const correlationId = randomUUID()
      const cause = outage.causeOf(error)
      log(`Request ${correlationId} failed (${cause}): ${error.message}`)
      response.setHeader('Retry-After', '2')
      json(response, 503, { error: `${outage.WORDS[cause]}. Try again`, cause, correlationId })
    }
  }

  /** The address this request was made to, or null when the service must not answer it. */
  function originOf (request) {
    try {
      const { hostname, host } = new URL(`http://${request.headers.host}`)
      if (isLoopbackHost(hostname)) return `http://${request.headers.host}`
      return publicOrigin && new URL(publicOrigin).host === host ? publicOrigin : null
    } catch {
      return null
    }
  }

  // Lax, so that the browser keeps the cookie on the way back from a provider. Other sites cannot post with it.
  function setCookie (response, request, name, value, maxAge) {
    const secure = originOf(request).startsWith('https:') ? '; Secure' : ''
    response.appendHeader('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`)
  }

  async function signedIn (request, response, accountId) {
    const token = await accounts.openSession(pool, accountId, request.headers['user-agent'])
    setCookie(response, request, accounts.SESSION_COOKIE, token, accounts.SESSION_SECONDS)
    return json(response, 201, {})
  }

  async function providerStart (request, response, provider) {
    const body = await readBody(request)
    const session = await accounts.findSession(pool, request)
    let attempt
    if (body.purpose === 'link') {
      if (!session) throw new HttpError(401, 'Sign in required')
      attempt = { purpose: 'link', accountId: session.accountId }
    } else if (body.setupSecret) attempt = { purpose: 'setup', grant: String(body.setupSecret) }
    else if (body.invitation) attempt = { purpose: 'invitation', grant: String(body.invitation) }
    else attempt = { purpose: 'signin' }
    const { url, state } = await oauth.start(pool, provider, originOf(request), attempt)
    setCookie(response, request, oauth.STATE_COOKIE, state, oauth.STATE_SECONDS)
    return json(response, 200, { url })
  }

  /** The browser arrives here from the provider, so the answer is a page to return to, never JSON. */
  async function providerCallback (request, response, provider) {
    const query = new URL(request.url, 'http://localhost').searchParams
    let location = '/'
    try {
      const accountId = await oauth.finish(pool, provider, originOf(request), {
        state: query.get('state'),
        code: query.get('code'),
        cookieState: accounts.cookieValue(request, oauth.STATE_COOKIE),
        session: await accounts.findSession(pool, request)
      })
      if (accountId) {
        const token = await accounts.openSession(pool, accountId, request.headers['user-agent'])
        setCookie(response, request, accounts.SESSION_COOKIE, token, accounts.SESSION_SECONDS)
      }
    } catch (error) {
      if (!(error instanceof HttpError)) throw error
      location = `/?error=${encodeURIComponent(error.message)}`
    }
    setCookie(response, request, oauth.STATE_COOKIE, '', 0)
    response.writeHead(303, { Location: location, 'Cache-Control': 'no-store' }).end()
  }

  /** Ready means the database answers and has this build's schema. No host, name or error is told. */
  async function readiness (request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      return json(response, 405, {})
    }
    let cause = ready ? null : unready
    const current = ready && await schemaIsCurrent(pool, migrations, { allowNewer: allowNewerSchema }).catch(error => {
      cause = outage.causeOf(error)
      return false
    })
    if (ready && !current && !cause) cause = 'schema'
    json(response, current ? 200 : 503, current ? { ready: true } : { ready: false, cause })
  }

  /**
   * Task operations for a paired computer, used by its local MCP server. They act as the owner,
   * but reach only tasks in folders this computer permits. Approvals are not offered: an IDE agent
   * must not approve its own work.
   */
  async function deviceTasks (request, response, { path, method, deviceId, body }) {
    const { rows: [device] } = await pool.query('SELECT account_id, name, agents FROM device WHERE id = $1', [deviceId])
    const account = device.account_id
    const own = async taskId => {
      const { rowCount } = await pool.query(
        `SELECT 1 FROM task t JOIN repository r ON r.id = t.repository_id
         WHERE t.id = $1 AND t.account_id = $2 AND r.device_id = $3`, [taskId, account, deviceId])
      if (!rowCount) throw new HttpError(404, 'Unknown task')
      return taskId
    }
    let match
    if (path === '/api/executor/workspace' && method === 'GET') {
      const { rows } = await pool.query(
        'SELECT id, name, path, destinations FROM repository WHERE device_id = $1 AND removed_at IS NULL AND kind = \'git\' ORDER BY name',
        [deviceId])
      return json(response, 200, { device: device.name, repositories: rows, agents: device.agents ?? [] })
    }
    if (path === '/api/executor/tasks' && method === 'POST') {
      const { rowCount } = await pool.query(
        'SELECT 1 FROM repository WHERE id = $1 AND device_id = $2 AND removed_at IS NULL AND kind = \'git\'', [body?.repositoryId, deviceId])
      if (!rowCount) throw new HttpError(400, 'This computer does not permit that repository')
      const result = await tasks.submitTask(pool, account, request.headers['idempotency-key'], body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }
    if ((match = path.match(/^\/api\/executor\/tasks\/([\w-]+)$/)) && method === 'GET') {
      return json(response, 200, await tasks.taskDetail(pool, account, await own(match[1])))
    }
    if ((match = path.match(/^\/api\/executor\/tasks\/([\w-]+)\/cancel$/)) && method === 'POST') {
      const result = await tasks.cancelTask(pool, account, await own(match[1]))
      channel.tick()
      return json(response, 200, result)
    }
    throw new HttpError(404, 'Not found')
  }

  async function api (request, response, path) {
    const method = request.method
    const origin = originOf(request)
    // A browser sends Origin on state-changing requests. It must be this site.
    if (method !== 'GET' && request.headers.origin && request.headers.origin !== origin) {
      throw new HttpError(403, 'Cross-origin request refused')
    }
    let match

    // Executor endpoints authenticate with pairing codes and device credentials.
    if (path.startsWith('/api/executor/')) {
      const exchange = method === 'POST' && (path === '/api/executor/poll' || path === '/api/executor/events')
      if (path === '/api/executor/pair' && method === 'POST') {
        return json(response, 201, await auth.pairDevice(pool, await readBody(request, BODY_LIMIT)))
      }
      if (path === '/api/executor/pair-requests' && method === 'POST') {
        const request_ = await auth.requestPairing(pool, await readBody(request, BODY_LIMIT))
        return json(response, 201, { ...request_, approveUrl: `${origin}/?pair=${request_.requestId}` })
      }
      if (path === '/api/executor/pair-claim' && method === 'POST') {
        return json(response, 200, await auth.claimPairing(pool, await readBody(request, BODY_LIMIT)))
      }
      // The credential is checked before the larger exchange body is read.
      const deviceId = await auth.requireDevice(pool, request)
      const transcript = path.match(/^\/api\/executor\/recordings\/([\w-]+)\/transcript$/)
      const body = await readBody(request, exchange || transcript || path === '/api/executor/agents' || /^\/api\/executor\/calls\/[\w-]+\/files$/.test(path) ? EXCHANGE_BODY_LIMIT : BODY_LIMIT)
      if (path === '/api/executor/repository-requests' && method === 'GET') {
        return json(response, 200, await projects.pending(pool, deviceId))
      }
      const asked = path.match(/^\/api\/executor\/repository-requests\/([\w-]+)$/)
      if (asked && method === 'POST') return json(response, 200, await projects.finish(pool, deviceId, asked[1], body))
      if (path === '/api/executor/discoveries' && method === 'GET') {
        return json(response, 200, await discovery.deviceSpaces(pool, deviceId))
      }
      if (path === '/api/executor/recordings' && method === 'PUT') {
        return json(response, 200, await discovery.reportRecording(pool, deviceId, body))
      }
      if (path === '/api/executor/call-notices' && method === 'POST') {
        const made = await callnotice.notice(pool, deviceId, body)
        await push.announce(pool).catch(error => console.error(error.message))
        return json(response, 200, made)
      }
      if (path === '/api/executor/call-notices' && method === 'GET') return json(response, 200, await callnotice.accepted(pool, deviceId))
      const noticed = path.match(/^\/api\/executor\/call-notices\/([\w-]+)$/)
      if (noticed && method === 'PUT') return json(response, 200, await callnotice.report(pool, deviceId, noticed[1], body))
      const answered = path.match(/^\/api\/executor\/call-notices\/([\w-]+)\/answer$/)
      if (answered && method === 'POST') return json(response, 200, await callnotice.answerFromComputer(pool, deviceId, answered[1], body))
      const uploaded = path.match(/^\/api\/executor\/calls\/([\w-]+)\/files$/)
      if (uploaded && method === 'POST') return json(response, 200, await callassistant.storeFile(pool, deviceId, uploaded[1], body))
      const heard = path.match(/^\/api\/executor\/recordings\/([\w-]+)\/live$/)
      if (heard && method === 'POST') {
        return json(response, 200, await discovery.storeLive(pool, deviceId, heard[1], body))
      }
      if (transcript && method === 'POST') {
        return json(response, 200, await discovery.storeTranscript(pool, deviceId, transcript[1], body))
      }
      if (path === '/api/executor/analyses/claim' && method === 'POST') {
        return json(response, 200, await discovery.claimAnalysis(pool, deviceId))
      }
      const reading = path.match(/^\/api\/executor\/analyses\/([\w-]+)$/)
      if (reading && method === 'POST') {
        return json(response, 200, await discovery.finishAnalysis(pool, deviceId, reading[1], body))
      }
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
      if (path === '/api/executor/limits' && (method === 'PUT' || method === 'GET')) {
        const { rows: [device] } = await pool.query('SELECT account_id FROM device WHERE id = $1', [deviceId])
        if (method === 'PUT') {
          await tasks.setLimits(pool, device.account_id, deviceId, body)
          channel.tick()
        }
        const { devices } = await tasks.overview(pool, device.account_id)
        return json(response, 200, devices.find(d => d.id === deviceId))
      }
      if (path === '/api/executor/agents' && method === 'PUT') {
        await reportAgents(pool, deviceId, body)
        channel.tick()
        return json(response, 200, {})
      }
      if (path === '/api/executor/stats' && method === 'PUT') {
        await reportStats(pool, deviceId, body)
        return json(response, 200, {})
      }
      if (path === '/api/executor/voice' && method === 'GET') return json(response, 200, await voice.pending(pool, deviceId))
      const spoken = path.match(/^\/api\/executor\/voice\/([\w-]+)(\/chunks|\/taken)?$/)
      if (spoken && !spoken[2] && method === 'PUT') return json(response, 200, await voice.finish(pool, deviceId, spoken[1], body))
      if (spoken?.[2] === '/chunks' && method === 'GET') {
        return json(response, 200, await voice.chunks(pool, deviceId, spoken[1],
          new URL(request.url, 'http://localhost').searchParams.get('from')))
      }
      if (spoken?.[2] === '/taken' && method === 'POST') return json(response, 200, await voice.acknowledge(pool, deviceId, spoken[1], body))
      // The local MCP server of an IDE acts for the owner of this computer, on its own folders only (F16).
      if (path.startsWith('/api/executor/tasks') || path === '/api/executor/workspace') {
        return deviceTasks(request, response, { path, method, deviceId, body })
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

    // Signing in and creating an account.
    if (path === '/api/auth/config' && method === 'GET') {
      return json(response, 200, {
        needsSetup: !(await accounts.hasAccount(pool)),
        providers: Object.values(providers).map(p => ({ id: p.id, name: p.name }))
      })
    }
    if (path === '/api/register' && method === 'POST') {
      const accountId = await accounts.register(pool, await readBody(request))
      return signedIn(request, response, accountId)
    }
    if (path === '/api/session' && method === 'POST') {
      return signedIn(request, response, await accounts.signIn(pool, await readBody(request)))
    }
    if ((match = path.match(/^\/api\/auth\/(\w+)\/(start|callback)$/))) {
      const provider = providers[match[1]]
      if (!provider) throw new HttpError(404, 'That sign-in method is not configured')
      if (match[2] === 'start' && method === 'POST') return providerStart(request, response, provider)
      if (match[2] === 'callback' && method === 'GET') return providerCallback(request, response, provider)
      throw new HttpError(404, 'Not found')
    }

    const session = await accounts.requireSession(pool, request)
    const account = session.accountId
    if (path === '/api/session' && method === 'DELETE') {
      await accounts.revokeSession(pool, account, session.id)
      setCookie(response, request, accounts.SESSION_COOKIE, '', 0)
      return json(response, 200, {})
    }
    if (path === '/api/account' && method === 'GET') return json(response, 200, await accounts.profile(pool, session))
    if (path === '/api/account' && method === 'PATCH') {
      await accounts.updateProfile(pool, session, await readBody(request))
      return json(response, 200, {})
    }
    if ((match = path.match(/^\/api\/account\/sessions\/([\w-]+)\/revoke$/)) && method === 'POST') {
      await accounts.revokeSession(pool, account, match[1])
      return json(response, 200, {})
    }
    if ((match = path.match(/^\/api\/account\/identities\/(\w+)$/)) && method === 'DELETE') {
      await accounts.unlinkProvider(pool, account, match[1])
      return json(response, 200, {})
    }
    if (path === '/api/invitations' && method === 'POST') {
      return json(response, 201, await accounts.createInvitation(pool, account))
    }
    if (path === '/api/overview' && method === 'GET') {
      return json(response, 200, { ...await tasks.overview(pool, account), ...await projects.list(pool, account) })
    }
    if (path === '/api/questions' && method === 'GET') return json(response, 200, await questions.open(pool, account))
    const callAnswer = path.match(/^\/api\/call-notices\/([\w-]+)\/answer$/)
    if (callAnswer && method === 'POST') return json(response, 200, await callnotice.answer(pool, account, callAnswer[1], await readBody(request)))
    if (path === '/api/push' && method === 'GET') return json(response, 200, await push.publicKey(pool))
    if (path === '/api/push' && method === 'PUT') {
      return json(response, 200, await push.subscribe(pool, account, await readBody(request)))
    }
    if (path === '/api/push' && method === 'DELETE') {
      return json(response, 200, await push.unsubscribe(pool, account, await readBody(request)))
    }
    if (path === '/api/projects' && method === 'POST') {
      return json(response, 201, await projects.create(pool, account, await readBody(request)))
    }
    if ((match = path.match(/^\/api\/projects\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(response, 200, await projects.change(pool, account, match[1], await readBody(request)))
      if (method === 'DELETE') return json(response, 200, await projects.remove(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/repositories\/([\w-]+)\/project$/)) && method === 'PUT') {
      return json(response, 200, await projects.assign(pool, account, match[1], await readBody(request)))
    }
    if (path === '/api/repository-requests' && method === 'POST') {
      return json(response, 201, await projects.request(pool, account, await readBody(request)))
    }
    if (path === '/api/pairing-codes' && method === 'POST') {
      return json(response, 201, await auth.createPairingCode(pool, account))
    }
    if ((match = path.match(/^\/api\/pair-requests\/([\w-]+)$/)) && method === 'GET') {
      return json(response, 200, await auth.pendingPairing(pool, match[1]))
    }
    if ((match = path.match(/^\/api\/pair-requests\/([\w-]+)\/approve$/)) && method === 'POST') {
      await auth.approvePairing(pool, account, match[1])
      return json(response, 200, {})
    }
    if ((match = path.match(/^\/api\/devices\/([\w-]+)\/revoke$/)) && method === 'POST') {
      await tasks.revokeDevice(pool, account, match[1])
      channel.disconnect(match[1])
      return json(response, 200, {})
    }
    if (path === '/api/tasks' && method === 'POST') {
      const result = await tasks.submitTask(pool, account, request.headers['idempotency-key'], await readBody(request))
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }
    if (path === '/api/tasks' && method === 'GET') {
      const search = new URL(request.url, 'http://localhost').searchParams
      return json(response, 200, await tasks.searchTasks(pool, account,
        { before: search.get('before'), query: search.get('q') }))
    }
    // Work items, their evidence and the steps from a reviewed change to the base branch.
    if (path === '/api/items' && method === 'GET') return json(response, 200, await work.listItems(pool, account))
    if (path === '/api/items' && method === 'POST') {
      return json(response, 201, await work.createItem(pool, account, await readBody(request)))
    }
    if (path === '/api/discoveries' && method === 'GET') return json(response, 200, await discovery.listSpaces(pool, account))
    if (path === '/api/discoveries' && method === 'POST') {
      return json(response, 201, await discovery.createSpace(pool, account, await readBody(request)))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)$/)) && method === 'GET') {
      const found = await discovery.detail(pool, account, match[1])
      return json(response, 200, { ...found, ...await callassistant.overview(pool, account, found.id) })
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/assistant$/)) && method === 'POST') {
      const made = await callassistant.say(pool, account, match[1], request.headers['idempotency-key'], await readBody(request))
      channel.tick()
      return json(response, 201, made)
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/assistant\/listening$/)) && method === 'POST') {
      return json(response, 200, await callassistant.listen(pool, account, match[1], (await readBody(request)).on !== false))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/files\/([\w-]+)$/)) && method === 'GET') {
      return sendFile(response, await callassistant.readFile(pool, account, match[1], match[2]), { shared: false })
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/files\/([\w-]+)$/)) && method === 'DELETE') {
      return json(response, 200, await callassistant.removeFile(pool, account, match[1], match[2]))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/files\/([\w-]+)\/share$/)) && method === 'POST') {
      return json(response, 201, await callassistant.share(pool, account, match[1], match[2], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/files\/([\w-]+)\/share\/([\w-]+)$/)) && method === 'DELETE') {
      return json(response, 200, await callassistant.revokeShare(pool, account, match[1], match[2], match[3]))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)$/)) && method === 'PATCH') {
      return json(response, 200, await discovery.updateSpace(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)$/)) && method === 'DELETE') {
      return json(response, 200, await discovery.removeSpace(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/project$/)) && method === 'POST') {
      return json(response, 201, await discovery.startProject(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/discoveries\/([\w-]+)\/(notes|candidates|promote)$/)) && method === 'POST') {
      const action = { notes: discovery.addNote, candidates: discovery.addCandidate, promote: discovery.promote }[match[2]]
      return json(response, 201, await action(pool, account, match[1], await readBody(request, EXCHANGE_BODY_LIMIT)))
    }
    if (path === '/api/proposals' && method === 'GET') {
      return json(response, 200, await discovery.listProposals(pool, account, new URL(request.url, 'http://localhost').searchParams.get('project')))
    }
    if ((match = path.match(/^\/api\/candidates\/([\w-]+)$/)) && method === 'PATCH') {
      return json(response, 200, await discovery.decide(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/passages\/([\w-]+)$/)) && method === 'PATCH') {
      return json(response, 200, await discovery.correct(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/sources\/([\w-]+)\/(analyses|revoke)$/)) && method === 'POST') {
      return json(response, 200, match[2] === 'revoke'
        ? await discovery.revoke(pool, account, match[1])
        : await discovery.requestAnalysis(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/items\/([\w-]+)$/))) {
      if (method === 'GET') {
        const item = await work.itemDetail(pool, account, match[1])
        return json(response, 200, { ...item, origin: await discovery.originOf(pool, item.id) })
      }
      if (method === 'PATCH') return json(response, 200, await work.editItem(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/items\/([\w-]+)\/(state|implement|checks|notes|tasks)$/)) && method === 'POST') {
      const [, itemId, action] = match
      const body = await readBody(request)
      const key = request.headers['idempotency-key']
      const result = action === 'state' ? await work.transition(pool, account, itemId, body.state)
        : action === 'implement' ? await work.implement(pool, account, itemId, key, body)
          : action === 'checks' ? await work.runCheck(pool, account, itemId, key, body)
            : action === 'notes' ? await work.addNote(pool, account, itemId, body)
              : await work.linkTask(pool, account, itemId, body.taskId)
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/notes\/([\w-]+)\/accept$/)) && method === 'POST') {
      const result = await work.acceptNote(pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/evidence\/([\w-]+)\/bug$/)) && method === 'POST') {
      return json(response, 200, await work.bugFromEvidence(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/(review|refresh|merge|ci)$/)) && method === 'POST') {
      const result = await delivery[match[2]](pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    // What the computers may do, what it costs and what stops it.
    if ((match = path.match(/^\/api\/devices\/([\w-]+)\/limits$/)) && method === 'PATCH') {
      const result = await tasks.setLimits(pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/priority$/)) && method === 'POST') {
      const result = await tasks.setPriority(pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    if (path === '/api/rates' && method === 'GET') return json(response, 200, await listRates(pool, account))
    if (path === '/api/rates' && method === 'POST') return json(response, 201, await addRate(pool, account, await readBody(request)))
    if (path === '/api/rates/check' && method === 'POST') return json(response, 200, await checkPrices(pool, account))
    if (path === '/api/rates/apply' && method === 'POST') {
      return json(response, 200, await applyPrices(pool, account, await readBody(request)))
    }
    if (path === '/api/budgets' && method === 'GET') return json(response, 200, await budgets.listBudgets(pool, account))
    if (path === '/api/budgets' && method === 'POST') {
      return json(response, 201, await budgets.createBudget(pool, account, await readBody(request)))
    }
    if ((match = path.match(/^\/api\/budgets\/([\w-]+)$/)) && method === 'PATCH') {
      const result = await budgets.changeBudget(pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    if (path === '/api/statement' && method === 'GET') {
      const search = new URL(request.url, 'http://localhost').searchParams
      const statement = await subscriptions.statement(pool, account, search.get('period'))
      return json(response, 200, { ...statement, ...await expenses.projectCosts(pool, account, statement) })
    }
    if (path === '/api/expenses' && method === 'POST') {
      return json(response, 201, await expenses.addExpense(pool, account,
        request.headers['idempotency-key'], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/expenses\/([\w-]+)$/)) && method === 'PATCH') {
      return json(response, 200, await expenses.changeExpense(pool, account, match[1], await readBody(request)))
    }
    if (path === '/api/subscriptions' && method === 'POST') {
      return json(response, 201, await subscriptions.addSubscription(pool, account, await readBody(request)))
    }
    if ((match = path.match(/^\/api\/subscriptions\/([\w-]+)$/)) && method === 'DELETE') {
      return json(response, 200, await subscriptions.removeSubscription(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/subscriptions\/([\w-]+)\/corrections$/)) && method === 'POST') {
      return json(response, 200, await subscriptions.correct(pool, account, match[1],
        request.headers['idempotency-key'], await readBody(request)))
    }
    // Workflows and their runs.
    if (path === '/api/workflows' && method === 'GET') {
      return json(response, 200, await workflows.listWorkflows(pool, account, new URL(request.url, 'http://localhost').searchParams.get('project')))
    }
    if (path === '/api/workflows' && method === 'POST') {
      return json(response, 201, await workflows.saveWorkflow(pool, account, null, await readBody(request)))
    }
    if (path === '/api/workflows/import' && method === 'POST') {
      const body = await readBody(request, EXCHANGE_BODY_LIMIT)
      return json(response, 201, await workflows.importWorkflow(pool, account, body.document, { projectId: body.projectId }))
    }
    if ((match = path.match(/^\/api\/workflows\/([\w-]+)$/))) {
      if (method === 'GET') return json(response, 200, await workflows.workflowDetail(pool, account, match[1]))
      if (method === 'PUT') {
        return json(response, 200, await workflows.saveWorkflow(pool, account, match[1], await readBody(request)))
      }
      if (method === 'DELETE') return json(response, 200, await workflows.removeWorkflow(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/workflows\/([\w-]+)\/export$/)) && method === 'GET') {
      const file = await workflows.exportWorkflow(pool, account, match[1])
      response.setHeader('Content-Disposition', `attachment; filename="${file.name.replace(/[^\w.-]+/g, '-').slice(0, 60) || 'workflow'}.nightshift-workflow.json"`)
      return json(response, 200, file)
    }
    if ((match = path.match(/^\/api\/workflows\/([\w-]+)\/(unpublish|copy|library)$/)) && method === 'POST') {
      const work = { unpublish: workflows.unpublish, copy: workflows.addToProject, library: workflows.takeLibraryVersion }[match[2]]
      return json(response, 200, await work(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/workflows\/([\w-]+)\/publish$/)) && method === 'POST') {
      return json(response, 200, await workflows.publish(pool, account, match[1]))
    }
    if (path === '/api/runs' && method === 'POST') {
      const result = await workflows.startRun(pool, account, request.headers['idempotency-key'], await readBody(request))
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }
    if ((match = path.match(/^\/api\/runs\/([\w-]+)$/)) && method === 'GET') {
      return json(response, 200, await workflows.runDetail(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/runs\/([\w-]+)\/stop$/)) && method === 'POST') {
      const result = await workflows.stopRun(pool, account, match[1])
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/runs\/([\w-]+)\/steps\/([\w-]+)$/)) && method === 'POST') {
      const result = await workflows.decide(pool, account, match[1], match[2], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    if (path === '/api/diagnostics' && method === 'GET') return json(response, 200, await diagnostics(pool, account))
    if (path === '/api/usage' && method === 'GET') {
      const search = new URL(request.url, 'http://localhost').searchParams
      return json(response, 200, await usage(pool, account, { group: search.get('group'), key: search.get('key'), project: search.get('project') }))
    }
    if (path === '/api/export' && method === 'GET') {
      response.setHeader('Content-Disposition', 'attachment; filename="nightshift-history.json"')
      return json(response, 200, await tasks.exportHistory(pool, account))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/output$/)) && method === 'GET') {
      const after = Number(new URL(request.url, 'http://localhost').searchParams.get('after'))
      return json(response, 200, await tasks.taskOutput(pool, account, match[1], after))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/say$/)) && method === 'POST') {
      return json(response, 200, await computers.say(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/computers\/([\w-]+)\/concierge$/)) && method === 'POST') {
      return json(response, 201, await computers.talk(pool, account, match[1],
        request.headers['idempotency-key'], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/computers\/([\w-]+)\/agents(?:\/([\w-]+))?$/)) && method === 'DELETE') {
      return json(response, 200, await computers.dismiss(pool, account, match[1], match[2]))
    }
    if ((match = path.match(/^\/api\/computers\/([\w-]+)\/skills$/)) && method === 'GET') {
      return json(response, 200, await computers.skills(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/computers\/([\w-]+)\/voice$/)) && method === 'POST') {
      return json(response, 201, await voice.open(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/voice\/([\w-]+)\/chunks\/(\d+)$/)) && method === 'PUT') {
      await voice.addChunk(pool, account, match[1], Number(match[2]), await readBytes(request, voice.CHUNK_LIMIT))
      return json(response, 200, {})
    }
    if ((match = path.match(/^\/api\/voice\/([\w-]+)\/end$/)) && method === 'POST') {
      return json(response, 200, await voice.end(pool, account, match[1], await readBody(request)))
    }
    if ((match = path.match(/^\/api\/voice\/([\w-]+)$/)) && method === 'GET') return json(response, 200, await voice.status(pool, account, match[1]))
    if ((match = path.match(/^\/api\/voice\/([\w-]+)$/)) && method === 'DELETE') return json(response, 200, await voice.discard(pool, account, match[1]))
    if ((match = path.match(/^\/api\/computers\/([\w-]+)\/report$/)) && method === 'POST') {
      return json(response, 201, await computers.report(pool, account, match[1], request.headers['idempotency-key']))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/follow-ups$/)) && method === 'POST') {
      const result = await tasks.followUp(pool, account, match[1], request.headers['idempotency-key'],
        await readBody(request))
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)$/)) && method === 'GET') {
      return json(response, 200, await tasks.taskDetail(pool, account, match[1]))
    }
    if ((match = path.match(/^\/api\/tasks\/([\w-]+)\/cancel$/)) && method === 'POST') {
      const result = await tasks.cancelTask(pool, account, match[1])
      channel.tick()
      return json(response, 200, result)
    }
    if ((match = path.match(/^\/api\/approvals\/([\w-]+)$/)) && method === 'POST') {
      const result = await tasks.answerApproval(pool, account, match[1], await readBody(request))
      channel.tick()
      return json(response, 200, result)
    }
    throw new HttpError(404, 'Not found')
  }

  await prepare()

  return {
    server,
    pool,
    createSetupSecret: () => accounts.createSetupSecret(pool),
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

/** Raw bytes, for a piece of recorded sound. */
async function readBytes (request, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'Request body is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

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

/**
 * A file of a call, shown without any power: it runs in a sandbox that has no origin, reads no cookies, and reaches no network.
 * A page may use its own script and style, and pictures and fonts it carries inside itself.
 */
function sendFile (response, file, { shared }) {
  const html = file.mime === 'text/html'
  const picture = file.mime.startsWith('image/')
  const text = file.mime.startsWith('text/') || file.mime === 'application/json'
  response.setHeader('Content-Type', html ? 'text/html; charset=utf-8' : text ? 'text/plain; charset=utf-8' : file.mime)
  response.setHeader('Content-Security-Policy', html
    ? `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-ancestors ${shared ? "'none'" : "'self'"}`
    : `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors ${shared ? "'none'" : "'self'"}`)
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Robots-Tag', 'noindex')
  response.setHeader('Cache-Control', 'no-store')
  const name = encodeURIComponent(file.name)
  response.setHeader('Content-Disposition', `${html || picture || text ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`)
  response.writeHead(200).end(file.body)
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
