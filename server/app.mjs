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
import * as activity from './activity.mjs'
import * as delivery from './delivery.mjs'
import * as discovery from './discovery.mjs'
import { diagnostics } from './diagnostics.mjs'
import * as expenses from './expenses.mjs'
import * as budgets from './budget.mjs'
import { addRate, listRates } from './pricing.mjs'
import { applyPrices, checkPrices } from './price-sources.mjs'
import * as subscriptions from './subscriptions.mjs'
import { clearLimit, configureBilling, projectPlans } from './plan-limits.mjs'
import { reportAgents, reportStats } from './agents.mjs'
import * as auth from './auth.mjs'
import { createChannel } from './channel.mjs'
import { createPool, loadMigrations, migrate, schemaIsCurrent, transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { COMPUTER_KINDS } from './access.mjs'
import { checkBody, checkPath, describe, find, pickBody, pickSearch, route, table } from './router.mjs'
import * as oauth from './oauth.mjs'
import * as github from './github.mjs'
import * as outage from './outage.mjs'
import { scopeLabels } from './rules.mjs'
import { changeOutputPolicy, eraseOutput } from './output-privacy.mjs'
import * as projects from './projects.mjs'
import * as projectMembers from './project-members.mjs'
import * as callassistant from './callassistant.mjs'
import * as callnotice from './callnotice.mjs'
import * as push from './push.mjs'
import * as questions from './questions.mjs'
import * as tasks from './tasks.mjs'
import { usage } from './usage.mjs'
import * as work from './work.mjs'
import * as workbench from './workbench.mjs'
import * as xray from './xray.mjs'
import * as cockpit from './cockpit.mjs'
import * as discussions from './discussions.mjs'
import * as qa from './qa.mjs'
import * as files from './files.mjs'
import * as deployments from './deployments.mjs'
import { roleRoutes } from './roles.mjs'
import * as workflows from './workflow.mjs'

const ROOT = new URL('../', import.meta.url)
const BODY_LIMIT = 64 * 1024
// An event batch is bounded by the executor at 1 MiB, the same as over the socket.
const EXCHANGE_BODY_LIMIT = 2 * 1024 * 1024
const COCKPIT = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/navigation.js': ['web/navigation.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['web/app.js', 'text/javascript; charset=utf-8'],
  '/work.js': ['web/work.js', 'text/javascript; charset=utf-8'],
  '/usage.js': ['web/usage.js', 'text/javascript; charset=utf-8'],
  '/flow.js': ['web/flow.js', 'text/javascript; charset=utf-8'],
  '/spend.js': ['web/spend.js', 'text/javascript; charset=utf-8'],
  '/health.js': ['web/health.js', 'text/javascript; charset=utf-8'],
  '/discovery.js': ['web/discovery.js', 'text/javascript; charset=utf-8'],
  '/calendar.js': ['web/calendar.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8'],
  '/projects.js': ['web/projects.js', 'text/javascript; charset=utf-8'],
  '/project-scope.js': ['web/project-scope.js', 'text/javascript; charset=utf-8'],
  '/xray-projections.js': ['web/xray-projections.js', 'text/javascript; charset=utf-8'],
  '/xray.js': ['web/xray.js', 'text/javascript; charset=utf-8'],
  '/cockpit.js': ['web/cockpit.js', 'text/javascript; charset=utf-8'],
  '/qa.js': ['web/qa.js', 'text/javascript; charset=utf-8'],
  '/discussions.js': ['web/discussions.js', 'text/javascript; charset=utf-8'],
  '/files.js': ['web/files.js', 'text/javascript; charset=utf-8'],
  '/deployments.js': ['web/deployments.js', 'text/javascript; charset=utf-8'],
  '/workspace.js': ['web/workspace.js', 'text/javascript; charset=utf-8'],
  '/inbox.js': ['web/inbox.js', 'text/javascript; charset=utf-8'],
  '/computers.js': ['web/computers.js', 'text/javascript; charset=utf-8'],
  '/markdown.js': ['web/markdown.js', 'text/javascript; charset=utf-8'],
  '/node_modules/marked/lib/marked.esm.js': ['node_modules/marked/lib/marked.esm.js', 'text/javascript; charset=utf-8'],
  '/voice.js': ['web/voice.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['web/sw.js', 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['appearance', 'themes', 'icons', 'backdrops/host', 'backdrops/signal', 'backdrops/dev',
    'backdrops/nature', 'backdrops/science', 'layout', 'outage', 'pace', 'worker-settings', 'roles'].map(name => [`/${name}.js`, [`web/${name}.js`, 'text/javascript; charset=utf-8']])),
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
  publicUrl = defaultPublicUrl(), providers = oauth.providersFromEnvironment(), githubApp = github.configuration(),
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

  const OAUTH_RETURN_COOKIE = 'ns_oauth_return'
  // Only allow safe NightShift hash addresses (no host, scheme, query or control chars).
  const safeFragment = value => {
    if (typeof value !== 'string' || value.length > 512) return ''
    return /^#(?:\/[\w-]{1,160}(?:\/[\w-]{1,160})*|task_[\w-]{1,160})$/.test(value) ? value : ''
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
    const returnTo = safeFragment(body.returnTo)
    setCookie(response, request, OAUTH_RETURN_COOKIE, returnTo ? encodeURIComponent(returnTo) : '', returnTo ? oauth.STATE_SECONDS : 0)
    return json(response, 200, { url })
  }

  /** The browser arrives here from the provider, so the answer is a page to return to, never JSON. */
  async function providerCallback (request, response, provider) {
    const query = new URL(request.url, 'http://localhost').searchParams
    const cookieState = accounts.cookieValue(request, oauth.STATE_COOKIE)
    const stateMatches = Boolean(query.get('state') && query.get('state') === cookieState)
    let returnTo = ''
    try {
      const raw = accounts.cookieValue(request, OAUTH_RETURN_COOKIE)
      if (raw) returnTo = safeFragment(decodeURIComponent(raw))
    } catch { returnTo = '' }
    let location = '/'
    try {
      const accountId = await oauth.finish(pool, provider, originOf(request), {
        state: query.get('state'),
        code: query.get('code'),
        cookieState,
        session: await accounts.findSession(pool, request)
      })
      if (accountId) {
        const token = await accounts.openSession(pool, accountId, request.headers['user-agent'])
        setCookie(response, request, accounts.SESSION_COOKIE, token, accounts.SESSION_SECONDS)
      }
      if (returnTo) location = `/${returnTo}`
    } catch (error) {
      if (!(error instanceof HttpError)) throw error
      location = `/?error=${encodeURIComponent(error.message)}${stateMatches ? returnTo : ''}`
    }
    setCookie(response, request, oauth.STATE_COOKIE, '', 0)
    setCookie(response, request, OAUTH_RETURN_COOKIE, '', 0)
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

  // Operations of a paired computer for its owner, used by its local MCP server (F16). They reach only this computer's
  // active Git folders and non-concierge tasks in them. Every operation runs inside a transaction that locks the device
  // row and verifies it is not revoked, so a revocation in flight cannot race past authentication.
  const computerRoutes = table([
    route('GET', '/api/executor/workspace', { own: "lists this computer's own folders" }, async ({ db, device }) => {
      const { rows } = await db.query(
        'SELECT id, name, path, destinations FROM repository WHERE device_id = $1 AND removed_at IS NULL AND kind = \'git\' ORDER BY name',
        [device.id])
      const { rows: [{ agents }] } = await db.query('SELECT agents FROM device WHERE id = $1', [device.id])
      return { status: 200, body: { device: device.name, repositories: rows, agents: agents ?? [] } }
    }),
    route('POST', '/api/executor/tasks', {
      json: true, body: { repositoryId: 'repository' },
      fields: ['instruction', 'testCommand', 'baseRef', 'agent', 'mode', 'priority', 'fallbackAgents']
    }, async ({ db, request, device, body }) => {
      const result = await tasks.submitTaskIn(db, device.account_id, request.headers['idempotency-key'], body, activity.computer(device.id))
      return { status: result.existing ? 200 : 201, body: result, tick: true }
    }),
    route('GET', '/api/executor/tasks/:task', {}, async ({ db, device, params }) =>
      ({ status: 200, body: await tasks.taskDetailOn(db, device.account_id, params.task) })),
    route('POST', '/api/executor/tasks/:task/cancel', {}, async ({ db, device, params }) => {
      const result = await tasks.cancelTaskIn(db, device.account_id, params.task, activity.computer(device.id), { lockedDevice: device.id })
      return { status: 200, body: result, tick: true }
    })
  ], COMPUTER_KINDS)

  /** A computer acting for its owner: device lock + active check + access check + handler run in one transaction. */
  async function computerRequest (request, response, path, deviceId, body) {
    const found = find(computerRoutes, request.method, path)
    if (!found) throw new HttpError(404, 'Not found')
    const search = new URL(request.url, 'http://localhost').searchParams
    const lock = request.method === 'GET' ? 'FOR SHARE' : 'FOR UPDATE'
    const outcome = await transaction(pool, async db => {
      const device = await auth.requireActiveDevice(db, deviceId, lock)
      const who = { account: device.account_id, device: device.id }
      await checkPath(db, who, found, search)
      const filteredBody = found.route.access.json ? pickBody(body, found.route.access) : undefined
      if (found.route.access.json) await checkBody(db, who, found, filteredBody)
      const filteredSearch = pickSearch(search, found.route.access)
      return found.route.handler({
        db, request, response, device, params: found.params, search: filteredSearch, body: filteredBody
      })
    })
    if (outcome.tick) channel.tick()
    return json(response, outcome.status, outcome.body)
  }

  // Every route of a person who signed in. Each names the things it reaches and every plain input field it reads
  // (see router.mjs); access.mjs answers for every resource id before the route runs, undeclared fields are stripped,
  // and a thing of another account is "not found", as one that does not exist.
  const signedInRoutes = table([
    ...roleRoutes(route, pool, json),
    route('DELETE', '/api/session', { own: 'ends the sign-in it is sent with' }, async ({ request, response, session }) => {
      await accounts.revokeSession(pool, session.accountId, session.id)
      setCookie(response, request, accounts.SESSION_COOKIE, '', 0)
      return json(response, 200, {})
    }),
    route('GET', '/api/account', { own: "the caller's own profile" }, async ({ response, session }) =>
      json(response, 200, await accounts.profile(pool, session))),
    route('GET', '/api/account/github', { own: "the caller's GitHub repository authorization" }, async ({ response, account }) =>
      json(response, 200, await github.status(pool, githubApp, account))),
    route('POST', '/api/account/github/start', { own: "starts GitHub authorization for this session" }, async ({ request, response, session }) =>
      json(response, 200, await github.start(pool, githubApp, originOf(request), session))),
    route('GET', '/api/account/github/callback', { own: "finishes GitHub authorization for this session", queryFields: ['state', 'code'] },
      async ({ request, response, session, search }) => {
        let location = '/#/account'
        try { await github.finish(pool, githubApp, originOf(request), session, search) } catch (error) {
          if (!(error instanceof HttpError)) throw error
          location = `/?error=${encodeURIComponent(error.message)}#/account`
        }
        response.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end()
      }),
    route('POST', '/api/account/github/check', { own: "checks the caller's GitHub repository authorization" }, async ({ response, account }) => {
      await github.check(pool, githubApp, account)
      return json(response, 200, {})
    }),
    route('DELETE', '/api/account/github', { own: "disconnects the caller's GitHub repository authorization" }, async ({ response, session }) => {
      await github.disconnect(pool, session)
      return json(response, 200, {})
    }),
    route('PATCH', '/api/account', {
      own: "the caller's own profile", json: true, fields: ['name', 'email', 'password', 'currentPassword']
    }, async ({ response, session, body }) => {
      await accounts.updateProfile(pool, session, body)
      return json(response, 200, {})
    }),
    route('POST', '/api/account/sessions/:session/revoke', {}, async ({ response, account, params }) => {
      await accounts.revokeSession(pool, account, params.session)
      return json(response, 200, {})
    }),
    route('DELETE', '/api/account/identities/:provider', { values: { provider: /^\w+$/ }, own: "a sign-in method of the caller's own account" },
      async ({ response, account, params }) => {
        await accounts.unlinkProvider(pool, account, params.provider)
        return json(response, 200, {})
      }),
    route('POST', '/api/invitations', { own: 'an invitation made by the caller' }, async ({ response, account }) =>
      json(response, 201, await accounts.createInvitation(pool, account))),
    route('GET', '/api/overview', { own: "the caller's computers, tasks and projects" }, async ({ response, account }) =>
      json(response, 200, { accountId: account, ...await tasks.overview(pool, account), ...await projects.list(pool, account) })),
    route('GET', '/api/questions', { own: "the questions waiting for the caller" }, async ({ response, account }) =>
      json(response, 200, await questions.open(pool, account))),
    route('GET', '/api/call-notices/:callNotice', {}, async ({ response, account, params }) =>
      json(response, 200, await callnotice.detail(pool, account, params.callNotice))),
    route('POST', '/api/call-notices/:callNotice/answer', { json: true, body: { projectId: 'project' }, fields: ['action'] },
      async ({ response, account, params, body }) =>
        json(response, 200, await callnotice.answer(pool, account, params.callNotice, body))),
    route('GET', '/api/push', { own: 'the public key of this service' }, async ({ response }) =>
      json(response, 200, await push.publicKey(pool))),
    route('PUT', '/api/push', { json: true, action: 'claim', body: { endpoint: 'pushSubscription' } }, async ({ response, account, body }) =>
      json(response, 200, await push.subscribe(pool, account, body))),
    route('DELETE', '/api/push', { json: true, body: { endpoint: 'pushSubscription' } }, async ({ response, account, body }) =>
      json(response, 200, await push.unsubscribe(pool, account, body))),
    route('POST', '/api/project-invitations/accept', {
      own: 'a share granted by the one-time invitation supplied by the caller', json: true, fields: ['code']
    }, async ({ response, account, body }) =>
      json(response, 200, await projectMembers.acceptInvitation(pool, account, body))),
    route('GET', '/api/projects/:project/member-usage', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await projectMembers.memberUsage(pool, account, params.project))),
    route('PATCH', '/api/projects/:project/default-workflow', {
      action: 'member', json: true, body: { defaultWorkflowId: 'workflow' }
    }, async ({ response, account, params, body }) =>
      json(response, 200, await projects.changeDefaults(pool, account, params.project, body))),
    route('GET', '/api/projects/:project/history', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await projects.projectActivity(pool, account, params.project))),
    route('GET', '/api/projects/:project/xray', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await xray.getWorkspace(pool, githubApp, account, params.project))),
    route('PUT', '/api/projects/:project/xray/preferences', {
      action: 'analyze', json: true, body: { projectRepositoryId: 'repository', deviceId: 'device' },
      fields: ['defaultView', 'revisionByRepo', 'filters']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.savePreferences(pool, account, params.project, body))),
    route('GET', '/api/projects/:project/xray/grants', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await xray.listGrants(pool, account, params.project))),
    route('POST', '/api/projects/:project/xray/grants', {
      action: 'member', json: true,
      body: { deviceId: 'device', projectRepositoryId: 'repository', repositoryId: 'repository' },
      fields: ['grantee', 'expiresAt']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await xray.createGrant(pool, account, params.project, body))),
    route('POST', '/api/xray/grants/:xrayGrant/revoke', { json: true, fields: ['reason'] }, async ({ response, account, params, body }) => {
      const result = await xray.revokeGrant(pool, account, params.xrayGrant, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/projects/:project/xray/prepare-requests', {
      action: 'analyze', json: true, body: { projectRepositoryId: 'repository', deviceId: 'device' },
      fields: ['selectorKind', 'selectorValue', 'resolvedSha', 'mode']
    }, async ({ response, account, params, body }) => {
      const result = await xray.requestPrepare(pool, account, params.project, body)
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('POST', '/api/xray/prepare-requests/:xrayPrepare/answer', { json: true, fields: ['approve', 'reason'] }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.answerPrepareRequest(pool, account, params.xrayPrepare, body))),
    route('POST', '/api/projects/:project/xray/resolve', {
      action: 'analyze', json: true,
      body: { projectRepositoryId: 'repository', deviceId: 'device', taskId: 'task', workItemId: 'item' },
      fields: ['selectorKind', 'selectorValue', 'baseSha', 'headSha']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.resolveSelection(pool, githubApp, account, params.project, body))),
    route('POST', '/api/projects/:project/xray/runs', {
      action: 'analyze', json: EXCHANGE_BODY_LIMIT,
      body: { projectRepositoryId: 'repository', deviceId: 'device', taskId: 'task', workItemId: 'item' },
      fields: ['selection', 'kind', 'selectorKind', 'selectorValue', 'resolvedSha', 'baseSha', 'headSha', 'prNumber', 'prUrl', 'workflows', 'qaLinks', 'qaScenarios']
    }, async ({ response, account, params, key, body }) => {
      const result = await xray.createRun(pool, account, params.project, key, body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/xray/runs/:xrayRun', { action: 'analyze' }, async ({ response, account, params }) =>
      json(response, 200, await xray.getRun(pool, account, params.xrayRun))),
    route('POST', '/api/xray/runs/:xrayRun/share', { json: true, fields: ['shared'] }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.shareRun(pool, account, params.xrayRun, body))),
    route('POST', '/api/xray/runs/:xrayRun/cancel', { action: 'cancel' }, async ({ response, account, params }) => {
      const result = await xray.cancelRun(pool, account, params.xrayRun)
      channel.tick()
      return json(response, 200, result)
    }),
    route('GET', '/api/xray/runs/:xrayRun/evidence', { action: 'analyze', queryFields: ['path', 'line', 'endLine'] }, async ({ response, account, params, search }) =>
      json(response, 200, await xray.readEvidence(pool, account, params.xrayRun, {
        path: search.get('path'), line: search.get('line'), endLine: search.get('endLine')
      }))),
    route('POST', '/api/projects/:project/xray/findings', {
      action: 'analyze', json: true,
      body: { projectRepositoryId: 'repository', xrayRunId: 'xrayRun', workItemId: 'item', taskId: 'task' },
      fields: ['headSha', 'kind', 'severity', 'rule', 'title', 'detail', 'filePath', 'blob', 'startLine', 'endLine', 'symbol', 'prNumber']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await xray.createFinding(pool, account, params.project, body))),
    route('PATCH', '/api/xray/findings/:xrayFinding', { action: 'member', json: true, fields: ['status'] }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.updateFinding(pool, account, params.xrayFinding, body))),
    route('POST', '/api/projects/:project/xray/review-marks', {
      action: 'analyze', json: true, body: { projectRepositoryId: 'repository', taskId: 'task', workItemId: 'item' },
      fields: ['headSha', 'filePath', 'verdict', 'note']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await xray.saveReviewMark(pool, account, params.project, body))),
    route('GET', '/api/tasks/:task/xray-evidence', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await xray.listTaskEvidence(pool, account, params.task))),
    // Wave 1 Step 5: Copilot Cockpit sequential plans, Launch Preview, pilot queue (concurrency = 1), selective retry.
    route('GET', '/api/projects/:project/cockpit', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await cockpit.getWorkspace(pool, account, params.project))),
    route('POST', '/api/projects/:project/cockpit/plans', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { 'steps[].workItemId': 'item', 'steps[].workflowId': 'workflow' },
      fields: ['name', 'description', 'budgetUsd', 'steps']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await cockpit.savePlan(pool, account, params.project, null, body))),
    route('PUT', '/api/projects/:project/cockpit/plans/:cockpitPlan', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { 'steps[].workItemId': 'item', 'steps[].workflowId': 'workflow' },
      fields: ['name', 'description', 'budgetUsd', 'steps']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await cockpit.savePlan(pool, account, params.project, params.cockpitPlan, body))),
    route('POST', '/api/projects/:project/cockpit/preview', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { planId: 'cockpitPlan', deviceId: 'device', workflowId: 'workflow', 'workItemIds[]': 'item', 'steps[].workItemId': 'item', 'steps[].workflowId': 'workflow' },
      fields: ['agent', 'budgetUsd', 'stepType', 'instruction', 'testCommand', 'steps']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await cockpit.previewLaunch(pool, account, params.project, body))),
    route('POST', '/api/projects/:project/cockpit/batches', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { planId: 'cockpitPlan', deviceId: 'device', workflowId: 'workflow', 'workItemIds[]': 'item', 'steps[].workItemId': 'item', 'steps[].workflowId': 'workflow' },
      fields: ['agent', 'budgetUsd', 'stepType', 'instruction', 'testCommand', 'steps']
    }, async ({ response, account, params, key, body }) => {
      const result = await cockpit.startBatch(pool, account, params.project, key, body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/cockpit/batches/:cockpitBatch', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await cockpit.getBatch(pool, account, params.cockpitBatch))),
    route('POST', '/api/cockpit/batches/:cockpitBatch/pause', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await cockpit.pauseBatch(pool, account, params.cockpitBatch))),
    route('POST', '/api/cockpit/batches/:cockpitBatch/resume', { action: 'member' }, async ({ response, account, params }) => {
      const result = await cockpit.resumeBatch(pool, account, params.cockpitBatch)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/cockpit/batches/:cockpitBatch/stop', { action: 'member' }, async ({ response, account, params }) => {
      const result = await cockpit.stopBatch(pool, account, params.cockpitBatch)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/cockpit/batches/:cockpitBatch/retry', {
      json: true, fields: ['stepKey', 'confirmReconciled']
    }, async ({ response, account, params, body }) => {
      const result = await cockpit.retryBatchStep(pool, account, params.cockpitBatch, body)
      channel.tick()
      return json(response, 200, result)
    }),
    // Wave 1 Step 5: Project & Task Discussions (decisions, open questions, idempotent message -> work item).
    route('GET', '/api/projects/:project/discussions', {
      action: 'member', query: { workItemId: 'item' }
    }, async ({ response, account, params, search }) =>
      json(response, 200, await discussions.listThreads(pool, account, params.project, { workItemId: search.get('workItemId') }))),
    route('POST', '/api/projects/:project/discussions', {
      action: 'member', json: true, body: { workItemId: 'item' }, fields: ['title', 'scope', 'body']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await discussions.createThread(pool, account, params.project, body))),
    route('GET', '/api/discussions/:discussionThread', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await discussions.getThread(pool, account, params.discussionThread))),
    route('POST', '/api/discussions/:discussionThread/messages', {
      action: 'member', json: true, fields: ['body']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await discussions.postMessage(pool, account, params.discussionThread, body))),
    route('POST', '/api/discussions/:discussionThread/items', {
      action: 'member', json: true, body: { messageId: 'discussionMessage' }, fields: ['kind', 'body', 'resolution', 'status', 'resolved']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await discussions.addItem(pool, account, params.discussionThread, body))),
    route('PATCH', '/api/discussion-items/:discussionItem', {
      action: 'member', json: true, fields: ['status', 'resolution']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await discussions.updateItem(pool, account, params.discussionItem, body))),
    route('POST', '/api/discussion-messages/:discussionMessage/convert', {
      action: 'member', json: true, body: { repositoryId: 'repository' }, fields: ['kind', 'title']
    }, async ({ response, account, params, body }) => {
      const result = await discussions.convertMessageToWorkItem(pool, account, params.discussionMessage, body)
      return json(response, result.existing ? 200 : 201, result)
    }),
    // Wave 1 Step 5: End-to-End QA (F111 — web & API scenarios, replay, bug creation, Playwright regression export).
    route('GET', '/api/projects/:project/qa', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await qa.getWorkspace(pool, account, params.project))),
    route('POST', '/api/projects/:project/qa/scenarios', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { workItemId: 'item', projectRepositoryId: 'repository' },
      fields: ['name', 'kind', 'targetUrl', 'allowlistOrigins', 'steps', 'browserEnabled']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await qa.saveScenario(pool, account, params.project, null, body))),
    route('PUT', '/api/projects/:project/qa/scenarios/:qaScenario', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { workItemId: 'item', projectRepositoryId: 'repository' },
      fields: ['name', 'kind', 'targetUrl', 'allowlistOrigins', 'steps', 'browserEnabled']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await qa.saveScenario(pool, account, params.project, params.qaScenario, body))),
    route('POST', '/api/projects/:project/qa/runs', {
      action: 'member', json: true,
      body: { scenarioId: 'qaScenario', deviceId: 'device', environmentId: 'projectEnvironment', workItemId: 'item' },
      fields: ['targetUrl', 'expectedSha', 'browserEnabled']
    }, async ({ response, account, params, key, body }) => {
      const result = await qa.startRun(pool, account, params.project, key, body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/qa/runs/:qaRun', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await qa.getRun(pool, account, params.qaRun))),
    route('POST', '/api/qa/runs/:qaRun/bug', {
      action: 'member', json: true, body: { expectedProjectId: 'project' }
    }, async ({ response, account, params, body }) => {
      const result = await qa.createBugFromRun(pool, account, params.qaRun, body)
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/qa/runs/:qaRun/export-playwright', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await qa.exportRegression(pool, account, params.qaRun))),
    // Wave 1 Step 5: Files & Docs by SHA, safe HTML Prototypes, and UI Preview with visual diff (F111).
    route('GET', '/api/projects/:project/files', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await files.getWorkspace(pool, account, params.project))),
    route('POST', '/api/projects/:project/files/read', {
      action: 'member', json: true,
      body: { projectRepositoryId: 'repository', deviceId: 'device', workItemId: 'item', prototypeId: 'prototype' },
      fields: ['kind', 'resolvedSha', 'path', 'query', 'targetUrl', 'allowlistOrigins', 'route', 'label', 'seedKey', 'viewportWidth', 'viewportHeight', 'waitMs']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await files.requestRepoRead(pool, account, params.project, body, {
        waitMs: body.waitMs !== undefined ? Number(body.waitMs) : (body.kind === 'preview_capture' ? 15000 : 6000),
        onQueued: () => channel.tick()
      }))),
    route('GET', '/api/repo-reads/:repoReadJob', {}, async ({ response, account, params }) =>
      json(response, 200, await files.getReadJob(pool, account, params.repoReadJob))),
    route('POST', '/api/projects/:project/prototypes', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { workItemId: 'item' },
      fields: ['title', 'revisionSha', 'htmlBundle', 'seedData', 'routes', 'roles']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await files.createPrototype(pool, account, params.project, body))),
    route('GET', '/api/prototypes/:prototype', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await files.getPrototype(pool, account, params.prototype))),
    route('GET', '/api/prototypes/:prototype/frame', { action: 'member' }, async ({ response, account, params }) => {
      const proto = await files.getPrototype(pool, account, params.prototype)
      return sendFile(response, { name: `${proto.id}.html`, mime: 'text/html', body: Buffer.from(proto.sandboxedHtml, 'utf8') }, { shared: false })
    }),
    route('POST', '/api/projects/:project/previews/snapshots', {
      action: 'member', json: EXCHANGE_BODY_LIMIT,
      body: { workItemId: 'item', prototypeId: 'prototype' },
      fields: ['label', 'route', 'viewportWidth', 'viewportHeight', 'revisionSha', 'seedKey', 'pngBase64', 'consoleErrors']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await files.saveSnapshot(pool, account, params.project, body))),
    route('POST', '/api/projects/:project/previews/compare', {
      action: 'member', json: true,
      body: { beforeId: 'uiSnapshot', afterId: 'uiSnapshot' },
      fields: ['threshold', 'maxDiffPixelRatio']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await files.compareSnapshots(pool, account, params.project, body))),
    // Wave 1 Step 5: Deployments, Environments, Revision Verification & Health/Logs (F110).
    route('GET', '/api/projects/:project/deployments', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await deployments.getWorkspace(pool, account, params.project))),
    route('POST', '/api/projects/:project/environments', {
      action: 'member', json: true,
      body: { readerDeviceId: 'device', projectRepositoryId: 'repository' },
      fields: ['name', 'kind', 'baseUrl', 'versionPath', 'healthPath', 'expectedSha', 'requiredChecks', 'logAllowed']
    }, async ({ response, account, params, body }) =>
      json(response, 201, await deployments.saveEnvironment(pool, account, params.project, null, body))),
    route('PUT', '/api/projects/:project/environments/:projectEnvironment', {
      action: 'member', json: true,
      body: { readerDeviceId: 'device', projectRepositoryId: 'repository' },
      fields: ['name', 'kind', 'baseUrl', 'versionPath', 'healthPath', 'expectedSha', 'requiredChecks', 'logAllowed']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await deployments.saveEnvironment(pool, account, params.project, params.projectEnvironment, body))),
    route('POST', '/api/environments/:projectEnvironment/observe', {
      action: 'member', json: true,
      body: { workItemId: 'item', taskId: 'task' },
      fields: ['expectedSha', 'includeLogs', 'waitMs']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await deployments.requestObservation(pool, account, params.projectEnvironment, body, {
        waitMs: body.waitMs !== undefined ? Number(body.waitMs) : 6000,
        onQueued: () => channel.tick()
      }))),
    route('GET', '/api/environment-observations/:environmentObservation', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await deployments.getObservation(pool, account, params.environmentObservation))),
    // Desktop Mac workspace browser sign-in approval (separate user session, never device pairing).
    route('GET', '/api/desktop-auth/:desktopAuth', {}, async ({ response, account, params }) =>
      json(response, 200, await auth.pendingDesktopAuth(pool, account, params.desktopAuth))),
    route('POST', '/api/desktop-auth/:desktopAuth/approve', {}, async ({ response, account, params }) => {
      await auth.approveDesktopAuth(pool, account, params.desktopAuth)
      return json(response, 200, {})
    }),
    route('GET', '/api/projects/:project/shared-tasks', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await projectMembers.sharedTasks(pool, account, params.project))),
    route('GET', '/api/projects/:project/members', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await projectMembers.listMembers(pool, account, params.project))),
    route('POST', '/api/projects/:project/invitations', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 201, await projectMembers.createInvitation(pool, account, params.project))),
    route('DELETE', '/api/projects/:project/membership', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await projectMembers.leaveProject(pool, account, params.project))),
    route('POST', '/api/projects', { own: 'a new project of the caller', json: true, fields: ['name', 'color'] }, async ({ response, account, body }) =>
      json(response, 201, await projects.create(pool, account, body))),
    route('PATCH', '/api/projects/:project', {
      json: true, body: { 'settings.deviceId': 'device', 'settings.roleId': 'role' },
      fields: ['name', 'color', 'settings.agent', 'settings.model', 'settings.permission', 'settings.skills', 'settings.projectOnly', 'settings.worker.model', 'settings.worker.permission', 'settings.worker.skills', 'settings.worker.agents']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await projects.change(pool, account, params.project, body))),
    route('PATCH', '/api/projects/:project/output-policy', { json: true, fields: ['days', 'secretFiles'] }, async ({ response, account, params, body }) =>
      json(response, 200, await changeOutputPolicy(pool, account, params.project, body))),
    route('DELETE', '/api/projects/:project', {}, async ({ response, account, params }) =>
      json(response, 200, await projects.remove(pool, account, params.project))),
    route('PUT', '/api/repositories/:repository/project', { action: 'member', json: true, body: { projectId: 'project' } }, async ({ response, account, params, body }) =>
      json(response, 200, await projects.assign(pool, account, params.repository, body))),
    route('POST', '/api/repository-requests', {
      action: 'member', json: true, body: { deviceId: 'device', projectId: 'project' }, fields: ['kind', 'url', 'name']
    }, async ({ response, account, body }) =>
      json(response, 201, await projects.request(pool, account, body))),
    route('POST', '/api/projects/:project/prepare', { action: 'member', json: true, body: { deviceId: 'device' } },
      async ({ response, account, params, body }) =>
        json(response, 200, await projects.prepare(pool, account, params.project, body.deviceId))),
    route('GET', '/api/projects/:project/workbench', { action: 'member' },
      async ({ response, account, params }) =>
        json(response, 200, await workbench.projectWorkbench(pool, githubApp, account, params.project))),
    route('GET', '/api/projects/:project/github-issues', {
      action: 'member', query: { repositoryId: 'repository' }, queryFields: ['state', 'q']
    }, async ({ response, account, params, search }) =>
      json(response, 200, await work.listGitHubIssues(pool, githubApp, account, params.project, {
        repositoryId: search.get('repositoryId'), state: search.get('state') ?? 'open', q: search.get('q') ?? ''
      }))),
    route('POST', '/api/projects/:project/github-issues/preview', {
      action: 'member', json: true, body: { repositoryId: 'repository' }, fields: ['url', 'number']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await work.previewGitHubIssue(pool, githubApp, account, params.project, body))),
    route('POST', '/api/projects/:project/github-issues/import', {
      action: 'member', json: true, body: { repositoryId: 'repository' }, fields: ['url', 'number', 'kind']
    }, async ({ response, account, params, body }) => {
      const result = await work.importGitHubIssue(pool, githubApp, account, params.project, body)
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('POST', '/api/pairing-codes', { own: 'a pairing code for a computer of the caller' }, async ({ response, account }) =>
      json(response, 201, await auth.createPairingCode(pool, account))),
    route('GET', '/api/pair-requests/:pairRequest', {}, async ({ response, account, params }) =>
      json(response, 200, await auth.pendingPairing(pool, account, params.pairRequest))),
    route('POST', '/api/pair-requests/:pairRequest/approve', {}, async ({ response, account, params }) => {
      await auth.approvePairing(pool, account, params.pairRequest)
      return json(response, 200, {})
    }),
    route('POST', '/api/devices/:device/revoke', {}, async ({ response, account, params }) => {
      await tasks.revokeDevice(pool, account, params.device)
      channel.disconnect(params.device)
      return json(response, 200, {})
    }),
    route('POST', '/api/tasks', {
      action: 'member', json: true, body: { repositoryId: 'repository', roleId: 'role', 'routing.device': 'device' },
      fields: ['instruction', 'testCommand', 'baseRef', 'agent', 'mode', 'priority', 'fallbackAgents', 'routing.computer', 'routing.labels', 'settings.model', 'settings.permission', 'settings.skills', 'settings.agents']
    }, async ({ response, account, key, body }) => {
      const result = await tasks.submitTask(pool, account, key, body, activity.person(account))
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/tasks', { own: "the caller's own tasks", queryFields: ['before', 'q'] }, async ({ response, account, search }) =>
      json(response, 200, await tasks.searchTasks(pool, account, { before: search.get('before'), query: search.get('q') }))),
    // Work items, their evidence and the steps from a reviewed change to the base branch.
    route('GET', '/api/items', {
      action: 'member', query: { project: 'project' }
    }, async ({ response, account, search }) => json(response, 200, await work.listItems(pool, account, search.get('project')))),
    route('POST', '/api/items', {
      action: 'member', json: true, body: { repositoryId: 'repository' }, fields: ['kind', 'title', 'description', 'criteria']
    }, async ({ response, account, body }) =>
      json(response, 201, await work.createItem(pool, account, body))),
    route('GET', '/api/discoveries', {
      action: 'member', query: { project: 'project' }
    }, async ({ response, account, search }) => json(response, 200, await discovery.listSpaces(pool, account, search.get('project')))),
    route('POST', '/api/discoveries', {
      action: 'member', json: true, body: { projectId: 'project' }, fields: ['title', 'retentionHours', 'startsAt', 'minutes', 'venue']
    }, async ({ response, account, body }) =>
      json(response, 201, await discovery.createSpace(pool, account, body))),
    route('GET', '/api/discoveries/:discovery', { action: 'member' }, async ({ response, account, params }) => {
      const found = await discovery.detail(pool, account, params.discovery)
      const tools = found.account_id === account
        ? await callassistant.overview(pool, account, found.id) : { assistant: null, files: [] }
      return json(response, 200, { ...found, ...tools })
    }),
    route('POST', '/api/discoveries/:discovery/assistant', {
      json: true, body: { computerId: 'device' }, fields: ['text', 'agent', 'model', 'permission']
    }, async ({ response, account, params, key, body }) => {
      const made = await callassistant.say(pool, account, params.discovery, key, body)
      channel.tick()
      return json(response, 201, made)
    }),
    route('POST', '/api/discoveries/:discovery/assistant/listening', { json: true, fields: ['on'] }, async ({ response, account, params, body }) =>
      json(response, 200, await callassistant.listen(pool, account, params.discovery, body.on !== false))),
    route('GET', '/api/discoveries/:discovery/files/:file', {}, async ({ response, account, params }) =>
      sendFile(response, await callassistant.readFile(pool, account, params.discovery, params.file), { shared: false })),
    route('DELETE', '/api/discoveries/:discovery/files/:file', {}, async ({ response, account, params }) =>
      json(response, 200, await callassistant.removeFile(pool, account, params.discovery, params.file))),
    route('POST', '/api/discoveries/:discovery/files/:file/share', { json: true, fields: ['days'] }, async ({ response, account, params, body }) =>
      json(response, 201, await callassistant.share(pool, account, params.discovery, params.file, body))),
    route('DELETE', '/api/discoveries/:discovery/files/:file/share/:share', {}, async ({ response, account, params }) =>
      json(response, 200, await callassistant.revokeShare(pool, account, params.discovery, params.file, params.share))),
    route('PATCH', '/api/discoveries/:discovery', {
      json: true, body: { projectId: 'project' }, fields: ['title', 'startsAt', 'minutes', 'venue']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await discovery.updateSpace(pool, account, params.discovery, body))),
    route('DELETE', '/api/discoveries/:discovery', {}, async ({ response, account, params }) =>
      json(response, 200, await discovery.removeSpace(pool, account, params.discovery))),
    route('POST', '/api/discoveries/:discovery/project', { json: true, fields: ['name'] }, async ({ response, account, params, body }) =>
      json(response, 201, await discovery.startProject(pool, account, params.discovery, body))),
    route('POST', '/api/discoveries/:discovery/notes', { json: EXCHANGE_BODY_LIMIT, fields: ['title', 'body'] }, async ({ response, account, params, body }) =>
      json(response, 201, await discovery.addNote(pool, account, params.discovery, body))),
    route('POST', '/api/discoveries/:discovery/candidates', {
      json: EXCHANGE_BODY_LIMIT, body: { 'passages[]': 'passage' }, fields: ['kind', 'body']
    }, async ({ response, account, params, body }) => json(response, 201, await discovery.addCandidate(pool, account, params.discovery, body))),
    route('POST', '/api/discoveries/:discovery/promote', {
      json: EXCHANGE_BODY_LIMIT, body: { 'candidates[]': 'candidate', repositoryId: 'repository' }, fields: ['title', 'kind']
    }, async ({ response, account, params, body }) => json(response, 201, await discovery.promote(pool, account, params.discovery, body))),
    route('GET', '/api/proposals', { query: { project: 'project' } }, async ({ response, account, search }) =>
      json(response, 200, await discovery.listProposals(pool, account, search.get('project')))),
    route('PATCH', '/api/candidates/:candidate', { json: true, fields: ['status', 'body'] }, async ({ response, account, params, body }) =>
      json(response, 200, await discovery.decide(pool, account, params.candidate, body))),
    route('PATCH', '/api/passages/:passage', { json: true, fields: ['body', 'speaker'] }, async ({ response, account, params, body }) =>
      json(response, 200, await discovery.correct(pool, account, params.passage, body))),
    route('POST', '/api/sources/:source/analyses', { json: true, body: { deviceId: 'device' }, fields: ['agent'] }, async ({ response, account, params, body }) =>
      json(response, 200, await discovery.requestAnalysis(pool, account, params.source, body))),
    route('POST', '/api/sources/:source/revoke', {}, async ({ response, account, params }) =>
      json(response, 200, await discovery.revoke(pool, account, params.source))),
    route('GET', '/api/items/:item', { action: 'member' }, async ({ response, account, params }) => {
      const item = await work.itemDetail(pool, account, params.item)
      return json(response, 200, { ...item, origin: await discovery.originOf(pool, item.id, account) })
    }),
    route('PATCH', '/api/items/:item', {
      json: true, body: { removeCriterion: 'criterion' }, fields: ['title', 'description', 'addCriterion']
    }, async ({ response, account, params, body }) =>
      json(response, 200, await work.editItem(pool, account, params.item, body))),
    ...[
      ['state', {}, ['state'], ({ account, params, body }) => work.transition(pool, account, params.item, body.state)],
      ['implement', { 'routing.device': 'device' }, ['instruction', 'testCommand', 'baseRef', 'agent', 'routing.computer', 'routing.labels', 'settings.model', 'settings.permission', 'settings.skills'],
        ({ account, params, key, body }) => work.implement(pool, account, params.item, key, body)],
      ['checks', { criterionId: 'criterion' }, ['revision'], ({ account, params, key, body }) => work.runCheck(pool, account, params.item, key, body)],
      ['notes', {}, ['kind', 'body'], ({ account, params, body }) => work.addNote(pool, account, params.item, body)],
      ['tasks', { taskId: 'task' }, [], ({ account, params, body }) => work.linkTask(pool, account, params.item, body.taskId)]
    ].map(([action, refs, fields, act]) => route('POST', `/api/items/:item/${action}`, { json: true, body: refs, fields }, async context => {
      const result = await act(context)
      channel.tick()
      return json(context.response, 200, result)
    })),
    route('POST', '/api/notes/:note/accept', { json: true, fields: ['answer'] }, async ({ response, account, params, body }) => {
      const result = await work.acceptNote(pool, account, params.note, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/evidence/:evidence/bug', {}, async ({ response, account, params }) =>
      json(response, 200, await work.bugFromEvidence(pool, account, params.evidence))),
    route('POST', '/api/tasks/:task/pull-request', { json: true, fields: ['url'] }, async ({ response, account, params, body }) =>
      json(response, 200, await delivery.attachPullRequest(pool, githubApp, account, params.task, body))),
    route('POST', '/api/tasks/:task/pull-request/sync', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await delivery.syncPullRequest(pool, githubApp, account, params.task))),
    route('POST', '/api/tasks/:task/confirm-merge', { action: 'member', json: true, fields: ['headCommit', 'note'] }, async ({ response, account, params, body }) =>
      json(response, 200, await delivery.confirmMerge(pool, account, params.task, body))),
    ...[
      ['review', ['verdict', 'headCommit', 'note']],
      ['refresh', []],
      ['merge', []],
      ['ci', ['rerun']]
    ].map(([step, fields]) => route('POST', `/api/tasks/:task/${step}`, { json: true, fields },
      async ({ response, account, params, body }) => {
        const result = await delivery[step](pool, account, params.task, body)
        channel.tick()
        return json(response, 200, result)
      })),
    // What the computers may do, what it costs and what stops it.
    route('PATCH', '/api/devices/:device/rules', {
      json: true, fields: ['index', 'revision', 'action'], body: { projectId: 'project' }
    }, async ({ response, account, params, body }) =>
      json(response, 200, await tasks.changeRule(pool, account, params.device, body))),
    route('PATCH', '/api/devices/:device/workspace', { json: true, fields: ['path'] }, async ({ response, account, params, body }) =>
      json(response, 200, await projects.requestWorkingFolder(pool, account, params.device, body.path))),
    route('PATCH', '/api/devices/:device/limits', {
      json: true, fields: ['slots', 'hours', 'allowedAgents', 'paused', 'name', 'concierge', 'allowRules']
    }, async ({ response, account, params, body }) => {
      const result = await tasks.setLimits(pool, account, params.device, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/tasks/:task/move', { json: true, body: { device: 'device' } }, async ({ response, account, params, body }) => {
      if (!body.device) throw new HttpError(400, 'Choose a computer')
      const result = await tasks.moveTask(pool, account, params.task, body.device)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/tasks/:task/priority', { json: true, fields: ['priority'] }, async ({ response, account, params, body }) => {
      const result = await tasks.setPriority(pool, account, params.task, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('GET', '/api/rates', { own: 'the published prices and those the caller added' }, async ({ response, account }) =>
      json(response, 200, await listRates(pool, account))),
    route('POST', '/api/rates', {
      own: 'a price of the caller', json: true,
      fields: ['provider', 'model', 'source', 'effectiveFrom', 'input', 'cacheRead', 'cacheWrite', 'output']
    }, async ({ response, account, body }) =>
      json(response, 201, await addRate(pool, account, body))),
    route('POST', '/api/rates/check', { own: "the published prices against the caller's" }, async ({ response, account }) =>
      json(response, 200, await checkPrices(pool, account))),
    route('POST', '/api/rates/apply', { own: 'prices of the caller', json: true, fields: ['revision'] }, async ({ response, account, body }) =>
      json(response, 200, await applyPrices(pool, account, body))),
    route('GET', '/api/budgets', { own: "the caller's own limits" }, async ({ response, account }) =>
      json(response, 200, await budgets.listBudgets(pool, account))),
    route('POST', '/api/budgets', {
      json: true,
      body: { scopeKey: body => Object.hasOwn(budgets.SCOPE_KINDS, body?.scope) ? budgets.SCOPE_KINDS[body.scope] : null },
      fields: ['scope', 'metric', 'amount', 'perStep']
    }, async ({ response, account, body }) =>
      json(response, 201, await budgets.createBudget(pool, account, body))),
    route('PATCH', '/api/budgets/:budget', { json: true, fields: ['amount', 'remove'] }, async ({ response, account, params, body }) => {
      const result = await budgets.changeBudget(pool, account, params.budget, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('GET', '/api/statement', { own: "the caller's own costs of a month", queryFields: ['period'] }, async ({ response, account, search }) => {
      const statement = await subscriptions.statement(pool, account, search.get('period'))
      return json(response, 200, { ...statement, ...await expenses.projectCosts(pool, account, statement) })
    }),
    route('GET', '/api/projects/:project/subscription-limits', {}, async ({ response, account, params }) =>
      json(response, 200, await projectPlans(pool, account, params.project))),
    route('POST', '/api/expenses', {
      own: 'an expense of the caller', json: true, fields: ['period', 'name', 'usd', 'shares']
    }, async ({ response, account, key, body }) =>
      json(response, 201, await expenses.addExpense(pool, account, key, body))),
    route('PATCH', '/api/expenses/:expense', { json: true, fields: ['remove', 'shares'] }, async ({ response, account, params, body }) =>
      json(response, 200, await expenses.changeExpense(pool, account, params.expense, body))),
    route('POST', '/api/subscriptions', {
      own: 'a subscription of the caller', json: true, fields: ['name', 'provider', 'monthlyUsd']
    }, async ({ response, account, body }) =>
      json(response, 201, await subscriptions.addSubscription(pool, account, body))),
    route('PATCH', '/api/devices/:device/agent-billing', {
      json: true, body: { subscriptionId: 'subscription' }, fields: ['agent', 'method']
    }, async ({ response, account, params, body }) => {
      const result = await configureBilling(pool, account, params.device, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('DELETE', '/api/subscriptions/:subscription/limit', {}, async ({ response, account, params }) => {
      const result = await clearLimit(pool, account, params.subscription)
      channel.tick()
      return json(response, 200, result)
    }),
    route('DELETE', '/api/subscriptions/:subscription', {}, async ({ response, account, params }) =>
      json(response, 200, await subscriptions.removeSubscription(pool, account, params.subscription))),
    route('POST', '/api/subscriptions/:subscription/corrections', {
      json: true, fields: ['period', 'outsidePercent', 'source']
    }, async ({ response, account, params, key, body }) =>
      json(response, 200, await subscriptions.correct(pool, account, params.subscription, key, body))),
    // Workflows and their runs.
    route('GET', '/api/workflows', { action: 'member', query: { project: 'project' } }, async ({ response, account, search }) =>
      json(response, 200, await workflows.listWorkflows(pool, account, search.get('project')))),
    route('POST', '/api/workflows', { body: { 'definition.steps[].roleId': 'role' }, json: true, fields: ['name', 'definition'] }, async ({ response, account, body }) =>
      json(response, 201, await workflows.saveWorkflow(pool, account, null, body))),
    route('POST', '/api/workflows/import', { json: EXCHANGE_BODY_LIMIT, body: { projectId: 'project' }, fields: ['document', 'confirmRoles'] }, async ({ response, account, body }) =>
      json(response, 201, await workflows.importWorkflow(pool, account, body.document, { projectId: body.projectId, confirmRoles: body.confirmRoles }))),
    route('GET', '/api/workflows/:workflow', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await workflows.workflowDetail(pool, account, params.workflow))),
    route('PUT', '/api/workflows/:workflow', { body: { 'definition.steps[].roleId': 'role' }, json: true, fields: ['name', 'definition'] }, async ({ response, account, params, body }) =>
      json(response, 200, await workflows.saveWorkflow(pool, account, params.workflow, body))),
    route('DELETE', '/api/workflows/:workflow', {}, async ({ response, account, params }) =>
      json(response, 200, await workflows.removeWorkflow(pool, account, params.workflow))),
    route('GET', '/api/workflows/:workflow/export', {}, async ({ response, account, params }) => {
      const file = await workflows.exportWorkflow(pool, account, params.workflow)
      response.setHeader('Content-Disposition', `attachment; filename="${file.name.replace(/[^\w.-]+/g, '-').slice(0, 60) || 'workflow'}.nightshift-workflow.json"`)
      return json(response, 200, file)
    }),
    ...[
      ['unpublish', workflows.unpublish, {}],
      ['copy', workflows.addToProject, { projectId: 'project' }],
      ['library', workflows.takeLibraryVersion, {}]
    ].map(([action, act, refs]) => route('POST', `/api/workflows/:workflow/${action}`, {
      ...(action === 'copy' && { action: 'member' }), json: true, body: refs
    },
      async ({ response, account, params, body }) => json(response, 200, await act(pool, account, params.workflow, body)))),
    route('POST', '/api/workflows/:workflow/publish', {}, async ({ response, account, params }) =>
      json(response, 200, await workflows.publish(pool, account, params.workflow))),
    route('POST', '/api/runs', { json: true, body: { workflowId: 'workflow', workItemId: 'item' }, fields: ['priority'] }, async ({ response, account, key, body }) => {
      const result = await workflows.startRun(pool, account, key, body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/runs/:run', { action: 'member' }, async ({ response, account, params }) =>
      json(response, 200, await workflows.runDetail(pool, account, params.run))),
    route('POST', '/api/runs/:run/stop', { action: 'member' }, async ({ response, account, params }) => {
      const result = await workflows.stopRun(pool, account, params.run)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/runs/:run/steps/:step', { action: 'member', json: true, values: { step: /^[\w-]+$/ }, fields: ['approve'] }, async ({ response, account, params, body }) => {
      const result = await workflows.decide(pool, account, params.run, params.step, body)
      channel.tick()
      return json(response, 200, result)
    }),
    route('GET', '/api/diagnostics', { own: "the caller's own computers and limits" }, async ({ response, account }) =>
      json(response, 200, await diagnostics(pool, account))),
    route('GET', '/api/usage', { action: 'member', query: { project: 'project' }, queryFields: ['group', 'key', 'from', 'to', 'bucket', 'metric', 'detail', 'offset'] }, async ({ response, account, search }) =>
      json(response, 200, await usage(pool, account, {
        group: search.get('group'), key: search.get('key'), project: search.get('project'), from: search.get('from'), to: search.get('to'),
        bucket: search.get('bucket') ?? undefined, metric: search.get('metric') ?? undefined, detail: search.get('detail'), offset: search.get('offset')
      }))),
    route('GET', '/api/export', { own: "everything the caller's own tasks recorded" }, async ({ response, account }) => {
      response.setHeader('Content-Disposition', 'attachment; filename="nightshift-history.json"')
      return json(response, 200, await tasks.exportHistory(pool, account))
    }),
    // What was changed on one thing, and by whom. The thing is checked like every other before its history is read;
    // action 'history' also lets an owner read the history of a project or voice session they later deleted.
    route('GET', '/api/activity', {
      action: 'history',
      query: { id: query => activity.SUBJECTS.includes(query.subject) ? query.subject : null },
      queryFields: ['subject']
    }, async ({ response, account, search }) => json(response, 200, await activity.history(pool, account, search.get('subject'), search.get('id')))),
    route('DELETE', '/api/tasks/:task/output', {}, async ({ response, account, params }) =>
      json(response, 200, await eraseOutput(pool, account, params.task))),
    route('GET', '/api/tasks/:task/output', { queryFields: ['after'] }, async ({ response, account, params, search }) =>
      json(response, 200, await tasks.taskOutput(pool, account, params.task, Number(search.get('after'))))),
    route('POST', '/api/tasks/:task/say', { json: true, fields: ['text'] }, async ({ response, account, params, body }) =>
      json(response, 200, await computers.say(pool, account, params.task, body))),
    route('POST', '/api/computers/:device/concierge', {
      json: true, body: { roleId: 'role', task: 'task', 'manager.project': 'project', 'call.id': 'discovery' },
      fields: ['text', 'fresh', 'agent', 'model', 'permission', 'skills', 'note']
    }, async ({ response, account, params, key, body }) => json(response, 201, await computers.talk(pool, account, params.device, key, body))),
    route('DELETE', '/api/computers/:device/agents', {}, async ({ response, account, params }) =>
      json(response, 200, await computers.dismiss(pool, account, params.device))),
    route('DELETE', '/api/computers/:device/agents/:task', {}, async ({ response, account, params }) =>
      json(response, 200, await computers.dismiss(pool, account, params.device, params.task))),
    route('GET', '/api/computers/:device/skills', {}, async ({ response, account, params }) =>
      json(response, 200, await computers.skills(pool, account, params.device))),
    route('POST', '/api/computers/:device/voice', { json: true, fields: ['mime'] }, async ({ response, account, params, body }) =>
      json(response, 201, await voice.open(pool, account, params.device, body))),
    route('PUT', '/api/voice/:voice/chunks/:n', { bytes: voice.CHUNK_LIMIT, values: { n: /^\d+$/ } }, async ({ response, account, params, body }) => {
      await voice.addChunk(pool, account, params.voice, Number(params.n), body)
      return json(response, 200, {})
    }),
    route('POST', '/api/voice/:voice/end', { json: true, fields: ['total'] }, async ({ response, account, params, body }) =>
      json(response, 200, await voice.end(pool, account, params.voice, body))),
    route('GET', '/api/voice/:voice', {}, async ({ response, account, params }) =>
      json(response, 200, await voice.status(pool, account, params.voice))),
    route('DELETE', '/api/voice/:voice', {}, async ({ response, account, params }) =>
      json(response, 200, await voice.discard(pool, account, params.voice))),
    route('POST', '/api/computers/:device/report', {}, async ({ response, account, params, key }) =>
      json(response, 201, await computers.report(pool, account, params.device, key))),
    route('POST', '/api/tasks/:task/follow-ups', {
      json: true, fields: ['instruction', 'agent', 'settings.model', 'settings.permission', 'settings.skills']
    }, async ({ response, account, params, key, body }) => {
      const result = await tasks.followUp(pool, account, params.task, key, body)
      channel.tick()
      return json(response, result.existing ? 200 : 201, result)
    }),
    route('GET', '/api/tasks/:task', {}, async ({ response, account, params }) =>
      json(response, 200, await tasks.taskDetail(pool, account, params.task))),
    route('POST', '/api/tasks/:task/cancel', { action: 'cancel' }, async ({ response, account, params }) => {
      const result = await tasks.cancelVisibleTask(pool, account, params.task)
      channel.tick()
      return json(response, 200, result)
    }),
    route('POST', '/api/approvals/:approval', { json: true, body: { projectId: 'project' }, fields: ['decision', 'revision', 'answers', 'always'] }, async ({ response, account, params, body }) => {
      const result = await tasks.answerApproval(pool, account, params.approval, body)
      channel.tick()
      return json(response, 200, result)
    })
  ])

  /** A person who signed in: the session first, then every thing the route names, then the route itself with only declared fields. */
  async function signedInRequest (request, response, path) {
    const session = await accounts.requireSession(pool, request)
    const found = find(signedInRoutes, request.method, path)
    if (!found) throw new HttpError(404, 'Not found')
    const who = { account: session.accountId }
    const search = new URL(request.url, 'http://localhost').searchParams
    await checkPath(pool, who, found, search)
    const { access } = found.route
    const rawBody = access.bytes ? await readBytes(request, access.bytes)
      : access.json ? await readBody(request, access.json === true ? BODY_LIMIT : access.json) : undefined
    const body = access.json ? pickBody(rawBody, access) : rawBody
    if (access.json) await checkBody(pool, who, found, body)
    return found.route.handler({
      request, response, session, account: session.accountId, params: found.params,
      search: pickSearch(search, access), body,
      key: request.headers['idempotency-key']
    })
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
      // The credential is checked before the larger exchange body is read, and verified again after body read so a
      // revocation during streaming never reaches a device handler (MCP and call-notice handlers also lock the device row).
      const deviceId = await auth.requireDevice(pool, request)
      const transcript = path.match(/^\/api\/executor\/recordings\/([\w-]+)\/transcript$/)
      const xrayFinish = path.match(/^\/api\/executor\/xray\/([\w-]+)\/finish$/)
      const qaFinish = path.match(/^\/api\/executor\/qa\/([\w-]+)\/finish$/)
      const repoReadFinish = path.match(/^\/api\/executor\/repo-reads\/([\w-]+)\/finish$/)
      const deployFinish = path.match(/^\/api\/executor\/deployments\/([\w-]+)\/finish$/)
      const body = await readBody(request, exchange || transcript || xrayFinish || qaFinish || repoReadFinish || deployFinish || path === '/api/executor/agents' || /^\/api\/executor\/calls\/[\w-]+\/files$/.test(path) ? EXCHANGE_BODY_LIMIT : BODY_LIMIT)
      if (path.startsWith('/api/executor/tasks') || path === '/api/executor/workspace') {
        return computerRequest(request, response, path, deviceId, body)
      }
      await auth.requireActiveDevice(pool, deviceId)
      if (path === '/api/executor/repository-requests' && method === 'GET') {
        return json(response, 200, await projects.pending(pool, deviceId))
      }
      const workingFolder = path.match(/^\/api\/executor\/working-folder\/([\w-]+)$/)
      if (workingFolder && method === 'POST') {
        return json(response, 200, await projects.finishWorkingFolder(pool, deviceId, workingFolder[1], body))
      }
      const asked = path.match(/^\/api\/executor\/repository-requests\/([\w-]+)(\/github)?$/)
      if (asked && method === 'POST') return json(response, 200, asked[2]
        ? await github.cloneAccess(pool, githubApp, deviceId, asked[1]) : await projects.finish(pool, deviceId, asked[1], body))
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
      if (path === '/api/executor/xray/claim' && method === 'POST') {
        return json(response, 200, await xray.claimRun(pool, deviceId, leaseSeconds))
      }
      const xrayRenew = path.match(/^\/api\/executor\/xray\/([\w-]+)\/renew$/)
      if (xrayRenew && method === 'POST') {
        return json(response, 200, await xray.renewRun(pool, deviceId, xrayRenew[1], body, leaseSeconds))
      }
      if (xrayFinish && method === 'POST') {
        return json(response, 200, await xray.finishRun(pool, deviceId, xrayFinish[1], body))
      }
      if (path === '/api/executor/qa/claim' && method === 'POST') {
        return json(response, 200, await qa.claimRun(pool, deviceId, leaseSeconds))
      }
      if (qaFinish && method === 'POST') {
        return json(response, 200, await qa.finishRun(pool, deviceId, qaFinish[1], body))
      }
      if (path === '/api/executor/repo-reads/claim' && method === 'POST') {
        return json(response, 200, await files.claimReadJob(pool, deviceId, leaseSeconds))
      }
      if (repoReadFinish && method === 'POST') {
        return json(response, 200, await files.finishReadJob(pool, deviceId, repoReadFinish[1], body))
      }
      if (path === '/api/executor/deployments/claim' && method === 'POST') {
        return json(response, 200, await deployments.claimObservation(pool, deviceId, leaseSeconds))
      }
      if (deployFinish && method === 'POST') {
        return json(response, 200, await deployments.finishObservation(pool, deviceId, deployFinish[1], body))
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
          // Changed at the computer, by whoever sits at it: the history names the computer.
          await tasks.setLimits(pool, device.account_id, deviceId, body, activity.computer(deviceId))
          channel.tick()
        }
        const { devices } = await tasks.overview(pool, device.account_id)
        const found = devices.find(d => d.id === deviceId)
        const scopedIds = [...new Set((found?.allow_rules ?? []).map(r => r.projectId).filter(Boolean))]
        // Only the projects its rules name are told to a computer, each under the label that tells it apart.
        const all = scopedIds.length
          ? (await pool.query('SELECT id, name FROM project WHERE account_id = $1 ORDER BY name, created_at', [device.account_id])).rows
          : []
        const labels = scopeLabels(all)
        const projects = all.filter(p => scopedIds.includes(p.id)).map(p => ({ ...p, label: labels.get(p.id) }))
        return json(response, 200, found ? { ...found, projects } : found)
      }
      if (path === '/api/executor/agents' && method === 'PUT') {
        await reportAgents(pool, deviceId, body)
        channel.tick()
        return json(response, 200, {})
      }
      if (path === '/api/executor/stats' && method === 'PUT') {
        await reportStats(pool, deviceId, body)
        channel.tick()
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
      if (path === '/api/executor/repositories' && method === 'POST') {
        await tasks.addRepository(pool, deviceId, body)
        channel.tick()
        return json(response, 200, {})
      }
      if ((match = path.match(/^\/api\/executor\/repositories\/([\w-]+)$/)) && method === 'DELETE') {
        await tasks.removeRepository(pool, deviceId, match[1])
        return json(response, 200, {})
      }
      throw new HttpError(404, 'Not found')
    }

    // Signing in and creating an account.
    if (path === '/api/desktop-auth/requests' && method === 'POST') {
      const req = await auth.requestDesktopAuth(pool)
      return json(response, 201, { ...req, approveUrl: `${origin}/?desktop_auth=${req.requestId}` })
    }
    if (path === '/api/desktop-auth/claim' && method === 'POST') {
      const claimed = await auth.claimDesktopAuth(pool, { ...await readBody(request, BODY_LIMIT), userAgent: request.headers['user-agent'] })
      return json(response, 200, claimed)
    }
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

    return signedInRequest(request, response, path)
  }

  // Started only after both route tables were accepted: the channel's timers keep the process alive,
  // so a table refused above must find nothing running, and the start ends with its reason.
  const channel = createChannel({ pool, leaseSeconds, tickMs, isReady: () => ready, webSocket })
  const server = createServer(handle)
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {})
    if (!originOf(request) || request.url !== CHANNEL_PATH) return rejectUpgrade(socket, 403, 'Forbidden')
    channel.upgrade(request, socket, head)
  })

  await prepare()

  return {
    server,
    pool,
    // What each route declares about access, so that a test can walk every one of them.
    routes: { signedIn: describe(signedInRoutes), computer: describe(computerRoutes) },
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
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'")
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
