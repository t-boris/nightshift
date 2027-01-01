// One place decides access (F86). Every route of a person who signed in and every operation of a computer's MCP server
// is called with the ids of another account. Each answers "not found", exactly as for an id that does not exist, and
// nothing changes anywhere. A route that does not say what it reaches cannot be added, and a revoked computer still
// stops on the signal its transport gives it.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { KINDS, refusal } from '../server/access.mjs'
import { problems, route, table, valuesAt } from '../server/router.mjs'
import { SUBJECTS } from '../server/activity.mjs'

let service, pool
const cookie = {}
const account = {}
const ids = {}

before(async () => {
  service = new Service(await createDatabase('ns_access'))
  await service.start()
  pool = service.app.pool
  await service.signIn()
  cookie.a = service.cookie
  const { body: { code } } = await service.call('/api/invitations', { method: 'POST' })
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Bob', email: 'bob-access@example.test', password: 'bob-password-1', invitation: code }
  })
  assert.equal(registered.status, 201)
  cookie.b = registered.headers.get('set-cookie').split(';')[0]
  const { rows } = await pool.query('SELECT id FROM account ORDER BY created_at')
  account.a = rows[0].id
  account.b = rows[1].id
  ids.a = await seed('a')
  ids.b = await seed('b')
})

after(() => service.stop())

/** One thing of every kind for an account, each with a name that cannot appear by chance anywhere else. */
async function seed (t) {
  const owner = account[t]
  const id = kind => `${kind}_f86${t}`
  const q = (sql, values) => pool.query(sql, values)
  await q(`INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES ($1,$2,'darwin',$3,$4)`,
    [id('dev'), `Computer f86${t}`, `hash-f86-${t}`, owner])
  await q(`INSERT INTO repository (id, device_id, name, path, default_branch) VALUES ($1,$2,$3,$4,'main')`,
    [id('repo'), id('dev'), `folder-f86${t}`, `/nowhere/f86${t}`])
  await q(`INSERT INTO project (id, account_id, name, color) VALUES ($1,$2,$3,'#E5484D')`, [id('prj'), owner, `Project f86${t}`])
  await q(`INSERT INTO task (id, account_id, request_key, request_hash, repository_id, instruction, test_command, status, generation)
    VALUES ($1,$2,$3,'hash',$4,$5,'true','running',1)`, [id('task'), owner, `key-f86${t}`, id('repo'), `instruction f86${t}`])
  // An attempt that holds its lease for a day, so that nothing of the service touches it while the test runs.
  await q(`INSERT INTO attempt (id, task_id, device_id, generation, lease_expires_at) VALUES ($1,$2,$3,1, now() + interval '1 day')`,
    [id('att'), id('task'), id('dev')])
  await q(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail, announced_at) VALUES ($1,$2,'q1',1,'command','{}', now())`,
    [id('appr'), id('att')])
  await q(`INSERT INTO work_item (id, account_id, repository_id, kind, title) VALUES ($1,$2,$3,'feature',$4)`,
    [id('item'), owner, id('repo'), `Item f86${t}`])
  await q(`INSERT INTO criterion (id, work_item_id, position, body) VALUES ($1,$2,1,'adds')`, [id('crit'), id('item')])
  await q(`INSERT INTO work_note (id, work_item_id, kind, body) VALUES ($1,$2,'question','why?')`, [id('note'), id('item')])
  await q(`INSERT INTO evidence (id, work_item_id, criterion_id, attempt_id, command, exit_code, outcome)
    VALUES ($1,$2,$3,$4,'node --test',1,'failed')`, [id('evi'), id('item'), id('crit'), id('att')])
  await q(`INSERT INTO discovery (id, account_id, title) VALUES ($1,$2,$3)`, [id('disc'), owner, `Call f86${t}`])
  await q(`INSERT INTO source (id, discovery_id, kind, title) VALUES ($1,$2,'note','Note')`, [id('src'), id('disc')])
  await q(`INSERT INTO passage (id, source_id, position, body) VALUES ($1,$2,1,'words')`, [id('pas'), id('src')])
  await q(`INSERT INTO candidate (id, discovery_id, kind, body, origin) VALUES ($1,$2,'requirement','keep it','owner')`,
    [id('cand'), id('disc')])
  await q(`INSERT INTO call_file (id, discovery_id, name, mime, size, body) VALUES ($1,$2,'notes.txt','text/plain',5,$3)`,
    [id('file'), id('disc'), Buffer.from('hello')])
  await q(`INSERT INTO call_share (id, file_id, token_hash, expires_at) VALUES ($1,$2,$3, now() + interval '1 day')`,
    [id('shr'), id('file'), `token-f86${t}`])
  await q(`INSERT INTO voice_session (id, account_id, device_id, mime) VALUES ($1,$2,$3,'audio/webm')`, [id('vox'), owner, id('dev')])
  await q(`INSERT INTO call_notice (id, account_id, device_id, apps, state) VALUES ($1,$2,$3, ARRAY['Zoom'], 'ended')`,
    [id('cn'), owner, id('dev')])
  await q(`INSERT INTO workflow (id, account_id, name, draft) VALUES ($1,$2,$3,'{"steps":[]}')`, [id('wf'), owner, `Workflow f86${t}`])
  await q(`INSERT INTO workflow_version (id, workflow_id, number, definition) VALUES ($1,$2,1,'{"steps":[]}')`, [id('wfv'), id('wf')])
  await q(`INSERT INTO run (id, account_id, request_key, version_id, work_item_id, repository_id, status)
    VALUES ($1,$2,$3,$4,$5,$6,'succeeded')`, [id('run'), owner, `run-f86${t}`, id('wfv'), id('item'), id('repo')])
  await q(`INSERT INTO budget (id, account_id, scope, metric, amount, per_step) VALUES ($1,$2,'day','usd',10,1)`, [id('bud'), owner])
  await q(`INSERT INTO expense (id, account_id, period, name, usd, request_key) VALUES ($1,$2,'2026-12',$3,5,$4)`,
    [id('exp'), owner, `Hosting f86${t}`, `expense-f86${t}`])
  await q(`INSERT INTO subscription (id, account_id, name, provider, monthly_usd) VALUES ($1,$2,$3,'openai',20)`,
    [id('sub'), owner, `Plan f86${t}`])
  await q(`INSERT INTO rate (id, account_id, provider, model, input, output, effective_from, source)
    VALUES ($1,$2,'OpenAI',$3,1,2,'2026-12-01','test')`, [id('rate'), owner, `model-f86${t}`])
  const pushEndpoint = `https://fcm.googleapis.com/fcm/send/f86${t}`
  await q(`INSERT INTO push_subscription (endpoint, account_id) VALUES ($1,$2)`, [pushEndpoint, owner])
  // A computer this account approved: it is no longer anybody's to look at.
  await q(`INSERT INTO pairing_request (id, secret_hash, user_code, name, platform, account_id, expires_at)
    VALUES ($1,$2,$3,'Laptop','darwin',$4, now() + interval '1 hour')`, [id('preq'), `secret-f86${t}`, `F86${t}`.toUpperCase(), owner])
  const { rows: [session] } = await q('SELECT id FROM session WHERE account_id = $1 ORDER BY created_at LIMIT 1', [owner])
  await q('INSERT INTO agent_role (id, account_id) VALUES ($1,$2)', [id('role'), owner])
  const { rows: [prrepo] } = await q('SELECT project_repository_id AS id FROM repository WHERE id = $1', [id('repo')])
  // Seed F06/F23/F49 X-Ray resources owned by this account (with a separate neutral peer account so
  // Alice and Bob have zero grant/prepare links to each other during foreign-ID access walking).
  const peer = id('peer')
  await q(`INSERT INTO account (id, name, email, password_hash) VALUES ($1,$2,$3,NULL)`,
    [peer, `Peer f86${t}`, `peer-f86-${t}@example.test`])
  await q(`INSERT INTO code_analyzer_grant (id, project_id, project_repository_id, device_id, repository_id, owner_account_id, grantee_account_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id('xgr'), id('prj'), prrepo.id, id('dev'), id('repo'), owner, peer])
  await q(`INSERT INTO code_analyzer_prepare_request (id, project_id, project_repository_id, device_id, grant_id, requester_account_id, owner_account_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id('xprep'), id('prj'), prrepo.id, id('dev'), id('xgr'), peer, owner])
  await q(`INSERT INTO xray_run (id, project_id, project_repository_id, device_id, device_owner_id, repository_id, initiator_account_id, request_key, request_hash, selector_kind, selector_value, resolved_sha)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'h','commit','sha',$9)`, [id('xrun'), id('prj'), prrepo.id, id('dev'), owner, id('repo'), owner, `xkey-f86${t}`, 'a'.repeat(40)])
  await q(`INSERT INTO xray_finding (id, project_id, project_repository_id, xray_run_id, author_account_id, head_sha, kind, severity, title, file_path, start_line, end_line)
    VALUES ($1,$2,$3,$4,$5,$6,'audit','warning',$7,'src/app.mjs',1,2)`, [id('xfnd'), id('prj'), prrepo.id, id('xrun'), owner, 'a'.repeat(40), `Finding f86${t}`])
  // Seed Wave 1 Step 5 engineering tool resources owned by this account.
  await q(`INSERT INTO desktop_auth_request (id, secret_hash, user_code, account_id, approved_at, expires_at)
    VALUES ($1,$2,$3,$4, now(), now() + interval '1 hour')`, [id('dauth'), `dsecret-f86${t}`, `D86${t}`.toUpperCase(), owner])
  await q(`INSERT INTO cockpit_plan (id, project_id, account_id, name, steps)
    VALUES ($1,$2,$3,$4,'[]')`, [id('cplan'), id('prj'), owner, `Plan f86${t}`])
  await q(`INSERT INTO cockpit_batch (id, project_id, plan_id, account_id, execution_account_id, device_id, request_key, request_hash, frozen_plan, status)
    VALUES ($1,$2,$3,$4,$4,$5,$6,'h','{"steps":[]}','succeeded')`, [id('cbatch'), id('prj'), id('cplan'), owner, id('dev'), `cbkey-f86${t}`])
  await q(`INSERT INTO discussion_thread (id, project_id, work_item_id, title, scope, created_by)
    VALUES ($1,$2,$3,$4,'item',$5)`, [id('dthr'), id('prj'), id('item'), `Thread f86${t}`, owner])
  await q(`INSERT INTO discussion_message (id, thread_id, project_id, author_account_id, body)
    VALUES ($1,$2,$3,$4,$5)`, [id('dmsg'), id('dthr'), id('prj'), owner, `Message f86${t}`])
  await q(`INSERT INTO discussion_item (id, thread_id, project_id, message_id, kind, body, author_account_id)
    VALUES ($1,$2,$3,$4,'decision',$5,$6)`, [id('ditm'), id('dthr'), id('prj'), id('dmsg'), `Decision f86${t}`, owner])
  await q(`INSERT INTO project_environment (id, project_id, project_repository_id, account_id, name, kind, base_url, reader_device_id)
    VALUES ($1,$2,$3,$4,$5,'preview','http://127.0.0.1:4317',$6)`, [id('env'), id('prj'), prrepo.id, owner, `env-f86${t}`, id('dev')])
  await q(`INSERT INTO environment_observation (id, project_id, environment_id, device_id, initiator_account_id, status)
    VALUES ($1,$2,$3,$4,$5,'succeeded')`, [id('eobs'), id('prj'), id('env'), id('dev'), owner])
  await q(`INSERT INTO qa_scenario (id, project_id, work_item_id, project_repository_id, account_id, name, kind, target_url)
    VALUES ($1,$2,$3,$4,$5,$6,'api','http://127.0.0.1:4317')`, [id('qasc'), id('prj'), id('item'), prrepo.id, owner, `Scenario f86${t}`])
  await q(`INSERT INTO qa_run (id, project_id, scenario_id, scenario_version, work_item_id, device_id, initiator_account_id, target_url, request_key, request_hash, status)
    VALUES ($1,$2,$3,1,$4,$5,$6,'http://127.0.0.1:4317',$7,'h','passed')`, [id('qarun'), id('prj'), id('qasc'), id('item'), id('dev'), owner, `qakey-f86${t}`])
  await q(`INSERT INTO repo_read_job (id, project_id, project_repository_id, device_id, repository_id, initiator_account_id, kind, resolved_sha, status)
    VALUES ($1,$2,$3,$4,$5,$6,'tree',$7,'succeeded')`, [id('rjob'), id('prj'), prrepo.id, id('dev'), id('repo'), owner, 'a'.repeat(40)])
  await q(`INSERT INTO project_prototype (id, project_id, work_item_id, project_repository_id, author_account_id, title, html_bundle)
    VALUES ($1,$2,$3,$4,$5,$6,'<p>ok</p>')`, [id('proto'), id('prj'), id('item'), prrepo.id, owner, `Proto f86${t}`])
  await q(`INSERT INTO ui_preview_snapshot (id, project_id, work_item_id, prototype_id, author_account_id, label, revision_sha, png_base64)
    VALUES ($1,$2,$3,$4,$5,'before',$6,'iVBORw0KGgo=')`, [id('snap'), id('prj'), id('item'), id('proto'), owner, 'a'.repeat(40)])
  return {
    approval: id('appr'), budget: id('bud'), callNotice: id('cn'), candidate: id('cand'), criterion: id('crit'), device: id('dev'),
    discovery: id('disc'), evidence: id('evi'), expense: id('exp'), file: id('file'), item: id('item'), note: id('note'),
    pairRequest: id('preq'), passage: id('pas'), project: id('prj'), projectRepository: prrepo.id, pushSubscription: pushEndpoint, rate: id('rate'),
    role: id('role'), repository: id('repo'), run: id('run'), session: session.id, share: id('shr'), source: id('src'),
    subscription: id('sub'), task: id('task'), voice: id('vox'), workflow: id('wf'),
    xrayFinding: id('xfnd'), xrayGrant: id('xgr'), xrayPrepare: id('xprep'), xrayRun: id('xrun'),
    desktopAuth: id('dauth'), cockpitPlan: id('cplan'), cockpitBatch: id('cbatch'),
    discussionThread: id('dthr'), discussionMessage: id('dmsg'), discussionItem: id('ditm'),
    projectEnvironment: id('env'), environmentObservation: id('eobs'),
    qaScenario: id('qasc'), qaRun: id('qarun'), repoReadJob: id('rjob'), prototype: id('proto'), uiSnapshot: id('snap')
  }
}

/** Every table of the database, row by row. A session counts without the moment it was last used. */
async function fingerprint () {
  const { rows } = await pool.query(
    `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)
  const prints = {}
  for (const { name } of rows) {
    const columns = name === 'session' ? "id || account_id || token_hash || expires_at::text" : 't::text'
    prints[name] = (await pool.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(${columns}, ',' ORDER BY ${columns}), '')) AS h FROM "${name}" t`)).rows[0]
  }
  return prints
}

const VALUES = { provider: 'github', n: '0', step: 'approve' }
// A field whose kind depends on another one is walked once for each meaning it can have.
const CONTEXTS = {
  'POST /api/budgets body scopeKey': ['task', 'run', 'project', 'project_total'].map(scope => ({ scope })),
  'GET /api/activity query id': SUBJECTS.map(subject => ({ subject }))
}

const kindOf = (declared, context) => typeof declared === 'function' ? declared(context) : declared

/** The things a route reaches, each as one place in the request. */
function refsOf (r) {
  return [
    ...r.path.split('/').filter(s => s.startsWith(':') && !r.values.includes(s.slice(1))).map(s => ({ where: 'path', field: s.slice(1), declared: s.slice(1) })),
    ...Object.entries(r.query).map(([field, declared]) => ({ where: 'query', field, declared })),
    ...Object.entries(r.body).map(([field, declared]) => ({ where: 'body', field, declared }))
  ]
}

function setAt (target, field, value) {
  const parts = field.split('.')
  parts.forEach((part, i) => {
    const list = part.endsWith('[]')
    const key = list ? part.slice(0, -2) : part
    const last = i === parts.length - 1
    if (last) target[key] = list ? [value] : value
    else if (list) target = (target[key] ??= [{}])[0]
    else target = (target[key] ??= {})
  })
}

/** Send one request to a route: `chosen` maps each ref to an id, `context` adds the fields that give a ref its meaning. */
async function send (r, chosen, { as, context = {}, bytes = false }) {
  const query = new URLSearchParams()
  const body = { ...context }
  let path = r.path.replace(/:(\w+)/g, (_, name) => encodeURIComponent(r.values.includes(name) ? VALUES[name] : chosen[`path:${name}`]))
  for (const [field] of Object.entries(r.query)) if (chosen[`query:${field}`]) query.set(field, chosen[`query:${field}`])
  for (const key of Object.keys(context)) if (r.method === 'GET') query.set(key, context[key])
  for (const [field] of Object.entries(r.body)) if (chosen[`body:${field}`]) setAt(body, field, chosen[`body:${field}`])
  if ([...query].length) path += `?${query}`
  const headers = { cookie: as, 'idempotency-key': `access-probe-${Math.random().toString(36).slice(2, 12)}` }
  let payload
  if (r.method !== 'GET') {
    if (bytes) {
      headers['content-type'] = 'application/octet-stream'
      payload = Buffer.from('sound')
    } else {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
  }
  const response = await fetch(service.url + path, { method: r.method, headers, body: payload })
  const text = await response.text()
  return { status: response.status, text, label: `${r.method} ${path}` }
}

test('every route declares what it reaches, and a route that does not is refused', () => {
  const declared = [...service.app.routes.signedIn, ...service.app.routes.computer]
  assert.ok(declared.length > 90, `only ${declared.length} routes are declared`)
  const noop = () => {}
  const found = problems([
    route('GET', '/api/things/:id', {}, noop),
    route('GET', '/api/plain', {}, noop),
    route('POST', '/api/tasks/:task/x', { own: 'reason' }, noop),
    route('POST', '/api/y', { body: { taskId: 'task' } }, noop),
    route('GET', '/api/z/:n', { values: { n: '\\d+' }, own: 'reason' }, noop),
    route('GET', '/api/w', { query: { id: 'nothing' } }, noop),
    route('GET', '/api/v', null, noop)
  ])
  assert.deepEqual(found, [
    'GET /api/things/:id: :id is neither a kind of thing that access.mjs knows nor a declared value',
    "GET /api/plain: reaches no thing and does not say why it is the caller's own",
    'POST /api/tasks/:task/x: a route that reaches things is not "own"',
    'POST /api/y: ids in the body need a JSON body',
    'GET /api/z/:n: the value :n needs a pattern',
    'GET /api/w: query id names no known kind',
    'GET /api/v: no access declaration'
  ])
  // The service builds its table this way, so such a route stops it from starting at all.
  assert.throws(() => table([route('GET', '/api/things/:id', {}, noop)]), /without an access declaration/)
  // A computer reaches its folders and their tasks, and no other kind of thing.
  assert.throws(() => table([route('GET', '/api/executor/x/:project', {}, noop)], ['task', 'repository']), /neither a kind/)
  assert.deepEqual(valuesAt({ a: { b: 'x' }, c: ['y', '', null, { d: 1 }], e: [{ f: 'z' }, { f: 2 }] }, 'a.b'), ['x'])
  assert.deepEqual(valuesAt({ c: ['y', '', null, { d: 1 }] }, 'c[]'), ['y', '{"d":1}'])
  assert.deepEqual(valuesAt({ e: [{ f: 'z' }, { f: 2 }] }, 'e[].f'), ['z', '2'])
})

// Loads the real server/app.mjs with one route added to its table that declares nothing, as a careless change would.
const UNDECLARED = `
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
register('data:text/javascript,' + encodeURIComponent(\`
  export async function load (url, context, next) {
    const loaded = await next(url, context)
    if (!url.endsWith('/server/app.mjs')) return loaded
    const source = String(loaded.source).replace('const signedInRoutes = table([',
      "const signedInRoutes = table([ route('GET', '/api/undeclared', {}, ({ response }) => response.end()),")
    return { format: loaded.format, source, shortCircuit: true }
  }\`))
const { createApp } = await import(pathToFileURL(process.argv[1]).href)
await createApp({ databaseUrl: 'postgres://127.0.0.1:1/never-reached', log: () => {} })
  .then(() => console.log('started'), error => console.log(error.message))
`

test('a route added to the service without a declaration stops it from starting, and the start ends', async () => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', UNDECLARED, join(root, 'server/app.mjs')],
    { stdio: ['ignore', 'pipe', 'inherit'] })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  const timer = setTimeout(() => child.kill(), 15000)
  const code = await new Promise(resolve => child.on('exit', (exitCode, signal) => resolve(signal ?? exitCode)))
  clearTimeout(timer)
  assert.match(output, /Routes without an access declaration:\nGET \/api\/undeclared: reaches no thing/)
  // Nothing was left running by the refused start: the process ended by itself.
  assert.equal(code, 0, `the refused start kept the process alive (${code}); it said: ${output}`)
})

test('a session is turned into an account in one place only: the router of the routes that check access', () => {
  const calls = name => readdirSync(join(root, 'server')).filter(f => f.endsWith('.mjs'))
    .flatMap(file => [...readFileSync(join(root, 'server', file), 'utf8').matchAll(new RegExp(`\\b${name}\\(`, 'g'))].map(() => file))
  assert.deepEqual(calls('requireSession'), ['app.mjs'])
  const app = readFileSync(join(root, 'server/app.mjs'), 'utf8')
  const at = app.indexOf('requireSession(')
  assert.ok(app.lastIndexOf('async function signedInRequest', at) > app.lastIndexOf('\n  async function ', at) - 1)
  // Signing in with a provider links it to the account that is signed in; nothing else reads a session.
  assert.deepEqual(calls('findSession').sort(), ['accounts.mjs', 'app.mjs', 'app.mjs'])
})

test('every route of a person refuses without a session', async () => {
  const refused = []
  for (const r of service.app.routes.signedIn) {
    const chosen = Object.fromEntries(refsOf(r).map(ref => [`${ref.where}:${ref.field}`, 'x']))
    const { status, label } = await send(r, chosen, { as: '', bytes: r.path.includes('/chunks/') })
    if (status !== 401) refused.push(`${label} answered ${status}`)
  }
  assert.deepEqual(refused, [])
})

test('every route of a person answers "not found" for a thing of another account, as for one that does not exist, and changes nothing', async () => {
  const before = await fingerprint()
  const wrong = []
  let probes = 0
  const covered = new Set()
  for (const r of service.app.routes.signedIn) {
    const refs = refsOf(r)
    for (const target of refs) {
      const key = `${r.method} ${r.path} ${target.where} ${target.field}`
      const contexts = typeof target.declared === 'function' ? CONTEXTS[key] : [{}]
      if (!contexts) {
        wrong.push(`${key}: no way to walk a field whose kind depends on others`)
        continue
      }
      for (const context of contexts) {
        const kind = kindOf(target.declared, context)
        // Every other thing the request names is Bob's own, so only the one under test belongs to someone else.
        const chosen = {}
        for (const ref of refs) {
          const k = kindOf(ref.declared, context)
          if (k) chosen[`${ref.where}:${ref.field}`] = ids.b[k]
        }
        if (!ids.a[kind]) {
          wrong.push(`${key}: no thing of kind ${kind} to walk with`)
          continue
        }
        covered.add(kind)
        const options = { as: cookie.b, context: r.method === 'GET' ? context : context, bytes: r.path.includes('/chunks/') }
        const foreign = await send(r, { ...chosen, [`${target.where}:${target.field}`]: ids.a[kind] }, options)
        probes++
        const expected = JSON.stringify({ error: refusal(kind) })
        if (foreign.status !== 404 || foreign.text !== expected) {
          wrong.push(`${foreign.label} as Bob with Alice's ${kind} in ${target.where} ${target.field}: ${foreign.status} ${foreign.text.slice(0, 160)}`)
        }
        // A "claim" route creates an unclaimed resource, so only an existing foreign resource is refused with 404.
        if (r.action !== 'claim') {
          const missing = await send(r, { ...chosen, [`${target.where}:${target.field}`]: `missing_${kind}_f86` }, options)
          if (missing.status !== foreign.status || missing.text !== foreign.text) {
            wrong.push(`${missing.label}: an id that does not exist answers ${missing.status} ${missing.text.slice(0, 120)}, another account's ${foreign.status} ${foreign.text.slice(0, 120)}`)
          }
        }
      }
    }
  }
  const after = await fingerprint()
  const changed = Object.keys(before).filter(name => JSON.stringify(before[name]) !== JSON.stringify(after[name]))
  assert.deepEqual(wrong, [], `${wrong.length} of ${probes} probes were wrong`)
  assert.deepEqual(changed, [], 'the probes changed these tables')
  // Each kind that a route can name was walked at least once.
  assert.deepEqual(KINDS.filter(kind => !covered.has(kind)), [])
})

test('the lists of a person show nothing of another account', async () => {
  const leaks = []
  const lists = service.app.routes.signedIn.filter(r => r.method === 'GET' && !r.path.includes(':'))
  assert.ok(lists.length >= 14)
  for (const r of lists) {
    const { status, text, label } = await send(r, {}, { as: cookie.b })
    if (status >= 500) leaks.push(`${label} answered ${status}`)
    for (const id of Object.values(ids.a)) if (text.includes(id)) leaks.push(`${label} shows ${id}`)
    for (const words of ['instruction f86a', 'Project f86a', 'Call f86a', 'Computer f86a', 'Item f86a', 'Hosting f86a', 'Plan f86a', 'Workflow f86a']) {
      if (text.includes(words)) leaks.push(`${label} shows "${words}"`)
    }
  }
  assert.deepEqual(leaks, [])
})

/** A paired computer of Alice's with one folder, as `nightshift pair` and `nightshift repo add` make it. */
async function computerOfAlice () {
  const executor = new Executor()
  const repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST', cookie: cookie.a })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  const pairing = JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8'))
  const { rows: [folder] } = await pool.query(`SELECT id FROM repository WHERE device_id = $1 AND kind = 'git'`, [pairing.deviceId])
  return { executor, repository, deviceId: pairing.deviceId, credential: pairing.credential, repositoryId: folder.id }
}

/** The local MCP server of a computer, as an IDE starts it. */
function mcpOf (executor) {
  const child = spawn(process.execPath, ['executor/cli.mjs', 'mcp'], { cwd: root, env: executor.env })
  const replies = new Map()
  createInterface({ input: child.stdout }).on('line', line => { const m = JSON.parse(line); replies.set(m.id, m) })
  let next = 0
  const tool = async (name, args) => {
    const id = ++next
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n')
    const { result } = await until(async () => replies.get(id), name)
    return { error: result.isError ? result.content[0].text : null, data: result.isError ? null : JSON.parse(result.content[0].text) }
  }
  return { tool, close: () => child.kill() }
}

const counts = async () => (await pool.query(
  `SELECT (SELECT count(*) FROM task)::int AS tasks, (SELECT count(*) FROM command)::int AS commands,
          (SELECT count(*) FROM task WHERE status IN ('cancelling','cancelled'))::int AS cancelled`)).rows[0]

test('a computer reaches only its own folders and the tasks in them through MCP, and is told "not found" for the rest', async () => {
  const one = await computerOfAlice()
  const two = await computerOfAlice()
  const mcp = mcpOf(one.executor)
  try {
    // A task of Alice's in the folder of her other computer: hers, but not this computer's.
    const { body: elsewhere } = await service.submit('access-elsewhere-1', { repositoryId: two.repositoryId, instruction: 'work', testCommand: 'true' })
    const before = await counts()
    const workspace = await mcp.tool('nightshift_workspace', {})
    assert.deepEqual(workspace.data.repositories.map(r => r.id), [one.repositoryId])
    const submit = repositoryId => mcp.tool('nightshift_submit_task',
      { requestId: `mcp-access-${repositoryId}`.slice(0, 60), repositoryId, instruction: 'fix the sum', testCommand: 'node --test' })
    for (const repositoryId of [ids.b.repository, two.repositoryId, ids.a.repository, 'missing_repository_f86']) {
      assert.equal((await submit(repositoryId)).error, 'Unknown repository', repositoryId)
    }
    for (const taskId of [ids.b.task, elsewhere.id, ids.a.task, 'task_missing_f86']) {
      assert.equal((await mcp.tool('nightshift_task', { taskId })).error, 'Unknown task', taskId)
      assert.equal((await mcp.tool('nightshift_cancel_task', { taskId })).error, 'Unknown task', taskId)
    }
    assert.deepEqual(await counts(), before)
    // Its own folder still takes a task, and the task is read and cancelled through the same tools.
    const own = await submit(one.repositoryId)
    assert.equal(own.error, null)
    assert.equal((await mcp.tool('nightshift_task', { taskId: own.data.id })).data.id, own.data.id)
    assert.equal((await mcp.tool('nightshift_cancel_task', { taskId: own.data.id })).data.status, 'cancelled')
  } finally {
    mcp.close()
    for (const c of [one, two]) { c.executor.remove(); c.repository.remove() }
  }
})

test('a revoked computer stops on the refusal of its transport, and another account cannot revoke it', async () => {
  const one = await computerOfAlice()
  const two = await computerOfAlice()
  one.executor.start()
  try {
    const online = async () => (await service.call('/api/overview', { cookie: cookie.a })).body.devices.find(d => d.id === one.deviceId)?.online
    await until(online, 'the computer to connect')
    // Bob does not find Alice's computer, and it keeps working.
    for (const device of [one.deviceId, two.deviceId]) {
      const refused = await service.call(`/api/devices/${device}/revoke`, { method: 'POST', cookie: cookie.b })
      assert.deepEqual([refused.status, refused.body], [404, { error: 'Unknown computer' }])
    }
    assert.equal(await online(), true)
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM device WHERE id = ANY($1) AND revoked_at IS NOT NULL',
      [[one.deviceId, two.deviceId]])).rows[0].n, 0)

    const before = await counts()
    // A running computer is told on its own connection, stops and remembers it.
    assert.equal((await service.call(`/api/devices/${one.deviceId}/revoke`, { method: 'POST', cookie: cookie.a })).status, 200)
    await Promise.race([one.executor.exited, new Promise((resolve, reject) => setTimeout(() => reject(new Error(`still running:\n${one.executor.output}`)), 20000))])
    assert.match(one.executor.output, /This device has been revoked\. Stopping/)
    assert.equal(JSON.parse(readFileSync(join(one.executor.home, 'pairing.json'), 'utf8')).revoked, true)
    const local = await one.executor.cli('mcp')
    assert.notEqual(local.code, 0)
    assert.match(local.output, /This device was revoked/)
    // Its credential is refused with 403, which is what tells a computer that it was revoked.
    const token = await fetch(`${service.url}/api/executor/token`, { method: 'POST', headers: { authorization: `Bearer ${one.credential}` } })
    assert.equal(token.status, 403)

    // A computer that was not running learns it on the first call of its MCP server, which does nothing.
    assert.equal((await service.call(`/api/devices/${two.deviceId}/revoke`, { method: 'POST', cookie: cookie.a })).status, 200)
    const mcp = mcpOf(two.executor)
    try {
      for (const [name, args] of [
        ['nightshift_workspace', {}],
        ['nightshift_submit_task', { requestId: 'mcp-revoked-0001', repositoryId: two.repositoryId, instruction: 'x', testCommand: 'true' }],
        ['nightshift_task', { taskId: ids.a.task }]
      ]) assert.equal((await mcp.tool(name, args)).error, 'This device has been revoked', name)
    } finally {
      mcp.close()
    }
    assert.deepEqual(await counts(), before)
  } finally {
    await one.executor.stop()
    for (const c of [one, two]) { c.executor.remove(); c.repository.remove() }
  }
})

// --- Review and security regressions (F86: З1, З4, М1, Sec 1–4, Sec 7) ---

test('Sec 1: PUT and DELETE /api/push protect an existing subscription atomically and allow a shared-browser switch', async () => {
  const pushes = []
  const pushServer = createServer((req, res) => { pushes.push(req.url); res.writeHead(201).end() })
  await new Promise(resolve => pushServer.listen(0, '127.0.0.1', resolve))
  const prevOrigin = process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN
  process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN = `http://127.0.0.1:${pushServer.address().port}`
  const endpoint = `${process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN}/sub/alice-1`
  try {
    // Alice subscribes.
    assert.equal((await service.call('/api/push', { method: 'PUT', cookie: cookie.a, body: { endpoint } })).status, 200)
    // Bob tries to hijack Alice's endpoint: 404, owner and subscription stay Alice's.
    const hijack = await service.call('/api/push', { method: 'PUT', cookie: cookie.b, body: { endpoint } })
    assert.deepEqual([hijack.status, hijack.body], [404, { error: 'Unknown subscription' }])
    assert.equal((await pool.query('SELECT account_id FROM push_subscription WHERE endpoint = $1', [endpoint])).rows[0]?.account_id, account.a)
    // Bob cannot delete Alice's subscription either.
    const delForeign = await service.call('/api/push', { method: 'DELETE', cookie: cookie.b, body: { endpoint } })
    assert.deepEqual([delForeign.status, delForeign.body], [404, { error: 'Unknown subscription' }])
    assert.equal((await pool.query('SELECT account_id FROM push_subscription WHERE endpoint = $1', [endpoint])).rows[0]?.account_id, account.a)
    // Alice repeats PUT idempotently.
    assert.equal((await service.call('/api/push', { method: 'PUT', cookie: cookie.a, body: { endpoint } })).status, 200)
    // Delivery still goes to Alice (and not when Bob has an open gate).
    const { announce } = await import('../server/push.mjs')
    // Keep these synthetic approvals invisible to the background dispatcher's announce().
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail, status, announced_at)
        VALUES ('appr_push_a', $1, 'qp_a', 1, 'question', '{}', 'pending', NULL)`, ['att_f86a'])
      await announce(client)
      assert.equal(pushes.filter(p => p === '/sub/alice-1').length, 1)
      await client.query(`DELETE FROM approval WHERE id = 'appr_push_a'`)
      await client.query(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail, status, announced_at)
        VALUES ('appr_push_b', $1, 'qp_b', 1, 'question', '{}', 'pending', NULL)`, ['att_f86b'])
      await announce(client)
      assert.equal(pushes.filter(p => p === '/sub/alice-1').length, 1, 'Bob opening a question must not push to Alice')
      await client.query(`DELETE FROM approval WHERE id = 'appr_push_b'`)
    } finally {
      try { await client.query('ROLLBACK') } finally { client.release() }
    }
    // Normal shared-browser switch: Alice unsubscribes on sign-out, then Bob subscribes the same endpoint.
    assert.equal((await service.call('/api/push', { method: 'DELETE', cookie: cookie.a, body: { endpoint } })).status, 200)
    assert.equal((await service.call('/api/push', { method: 'PUT', cookie: cookie.b, body: { endpoint } })).status, 200)
    assert.equal((await pool.query('SELECT account_id FROM push_subscription WHERE endpoint = $1', [endpoint])).rows[0]?.account_id, account.b)
    await pool.query('DELETE FROM push_subscription WHERE endpoint = $1', [endpoint])
  } finally {
    if (prevOrigin === undefined) delete process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN
    else process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN = prevOrigin
    await new Promise(resolve => pushServer.close(resolve))
  }
})

test('З1 & Sec 2: PATCH /api/items/:item checks removeCriterion and rolls back the whole edit on refusal', async () => {
  const { body: item1 } = await service.call('/api/items', {
    method: 'POST', cookie: cookie.b, body: { repositoryId: ids.b.repository, title: 'Bob Item 1', criteria: [{ body: 'c1' }] }
  })
  const { body: item2 } = await service.call('/api/items', {
    method: 'POST', cookie: cookie.b, body: { repositoryId: ids.b.repository, title: 'Bob Item 2', criteria: [{ body: 'c2' }] }
  })
  const crit1 = (await service.call(`/api/items/${item1.id}`, { cookie: cookie.b })).body.criteria[0].id
  const crit2 = (await service.call(`/api/items/${item2.id}`, { cookie: cookie.b })).body.criteria[0].id

  for (const [label, badCrit] of [['foreign', ids.a.criterion], ['missing', 'crit_missing_sec2'], ['other own item', crit2]]) {
    const res = await service.call(`/api/items/${item1.id}`, {
      method: 'PATCH', cookie: cookie.b,
      body: { title: 'Partial Tamper', addCriterion: { body: 'Should roll back' }, removeCriterion: badCrit }
    })
    assert.deepEqual([res.status, res.body], [404, { error: 'Unknown criterion' }], label)
    const after1 = (await service.call(`/api/items/${item1.id}`, { cookie: cookie.b })).body
    const after2 = (await service.call(`/api/items/${item2.id}`, { cookie: cookie.b })).body
    assert.equal(after1.title, 'Bob Item 1', `${label}: title must not change`)
    assert.equal(after1.criteria.length, 1, `${label}: added criterion must roll back`)
    assert.equal(after2.criteria.length, 1, `${label}: other item criterion must stay`)
  }
  assert.equal((await pool.query('SELECT removed_at FROM criterion WHERE id = $1', [ids.a.criterion])).rows[0].removed_at, null)

  // Positive control: removing a criterion of this exact item commits atomically with the other edits.
  const ok = await service.call(`/api/items/${item1.id}`, {
    method: 'PATCH', cookie: cookie.b,
    body: { title: 'Bob Item 1 Edited', addCriterion: { body: 'c1-new' }, removeCriterion: crit1 }
  })
  assert.equal(ok.status, 200)
  const final1 = (await service.call(`/api/items/${item1.id}`, { cookie: cookie.b })).body
  assert.equal(final1.title, 'Bob Item 1 Edited')
  assert.deepEqual(final1.criteria.map(c => c.body), ['c1-new'])
})

test('Sec 3: MCP refuses withdrawn folders and concierge conversations on the same computer as not found', async () => {
  const one = await computerOfAlice()
  const extraRepo = fixtureRepository()
  const mcp = mcpOf(one.executor)
  try {
    await one.executor.cli('repo', 'add', extraRepo.directory)
    const { rows: [withdrawn] } = await pool.query(
      `SELECT id FROM repository WHERE device_id = $1 AND kind = 'git' AND id <> $2`, [one.deviceId, one.repositoryId])
    const { body: withdrawnTask } = await service.submit('sec3-withdrawn-1',
      { repositoryId: withdrawn.id, instruction: 'before withdrawal', testCommand: 'true' })
    await one.executor.cli('repo', 'remove', extraRepo.directory)

    // Seed a concierge folder and an active concierge conversation on this very computer.
    const deskId = `repo_desk_sec3`
    await pool.query(`INSERT INTO repository (id, device_id, name, path, default_branch, kind)
      VALUES ($1,$2,'concierge','/desk','main','concierge')`, [deskId, one.deviceId])
    const conciergeTaskId = 'task_concierge_sec3'
    await pool.query(`INSERT INTO task (id, account_id, request_key, request_hash, repository_id, instruction, mode, status)
      VALUES ($1,$2,'concierge-sec3','h',$3,'hello concierge','concierge','running')`, [conciergeTaskId, account.a, deskId])
    await pool.query(`INSERT INTO attempt (id, task_id, device_id, generation, mode, lease_expires_at)
      VALUES ('att_concierge_sec3', $1, $2, 1, 'concierge', now() + interval '1 day')`, [conciergeTaskId, one.deviceId])

    const actBefore = (await pool.query('SELECT count(*)::int AS n FROM activity')).rows[0].n
    const cmdBefore = (await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n
    for (const repoId of [withdrawn.id, deskId, 'repo_missing_sec3']) {
      const sub = await mcp.tool('nightshift_submit_task',
        { requestId: `sec3-sub-${repoId}`.slice(0, 60), repositoryId: repoId, instruction: 'x', testCommand: 'true' })
      assert.equal(sub.error, 'Unknown repository', repoId)
    }
    for (const taskId of [withdrawnTask.id, conciergeTaskId, 'task_missing_sec3']) {
      assert.equal((await mcp.tool('nightshift_task', { taskId })).error, 'Unknown task', `read ${taskId}`)
      assert.equal((await mcp.tool('nightshift_cancel_task', { taskId })).error, 'Unknown task', `cancel ${taskId}`)
    }
    assert.equal((await pool.query('SELECT status FROM task WHERE id = $1', [conciergeTaskId])).rows[0].status, 'running')
    assert.equal((await pool.query('SELECT status FROM task WHERE id = $1', [withdrawnTask.id])).rows[0].status, 'cancelled')
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n, cmdBefore)
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM activity')).rows[0].n, actBefore)

    // Positive control: the active Git folder on the same computer still works.
    const own = await mcp.tool('nightshift_submit_task',
      { requestId: 'sec3-own-ok-1', repositoryId: one.repositoryId, instruction: 'ok', testCommand: 'true' })
    assert.equal(own.error, null)
    assert.equal((await mcp.tool('nightshift_task', { taskId: own.data.id })).data.id, own.data.id)
    assert.equal((await mcp.tool('nightshift_cancel_task', { taskId: own.data.id })).data.status, 'cancelled')
  } finally {
    mcp.close()
    one.executor.remove()
    one.repository.remove()
    extraRepo.remove()
  }
})

/** Send an HTTP request whose body arrives only after `release` resolves, so a revocation can run strictly between auth and handler. */
function chunkedRequest (url, { method = 'POST', headers = {}, body = '{}' }, onAuthReady) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const req = httpRequest({
      hostname: target.hostname, port: target.port, path: target.pathname + target.search, method,
      headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked', ...headers }
    }, res => {
      let text = ''
      res.on('data', d => { text += d })
      res.on('end', () => resolve({ status: res.statusCode, text }))
    })
    req.on('error', reject)
    req.flushHeaders()
    onAuthReady.then(() => {
      req.write(body)
      req.end()
    }, err => { req.destroy(err); reject(err) })
  })
}

test('Sec 4: revoking a computer between authentication and handler stops MCP and call-notice operations with 403', async () => {
  const cases = ['workspace', 'submit', 'read', 'cancel', 'call-notice']
  const origQuery = pool.query.bind(pool)
  for (const kind of cases) {
    const c = await computerOfAlice()
    try {
      const { body: existing } = await service.submit(`sec4-existing-${kind}`,
        { repositoryId: c.repositoryId, instruction: 'running', testCommand: 'true' })
      const noticeId = `call_sec4_${kind.replace('-', '_')}`
      await pool.query(`INSERT INTO call_notice (id, account_id, device_id, apps, state)
        VALUES ($1,$2,$3, ARRAY['Zoom'], 'asking')`, [noticeId, account.a, c.deviceId])

      const beforeTasks = (await pool.query('SELECT count(*)::int AS n FROM task')).rows[0].n
      const beforeDisc = (await pool.query('SELECT count(*)::int AS n FROM discovery')).rows[0].n
      const beforeCmds = (await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n
      const beforeDevAct = (await pool.query('SELECT count(*)::int AS n FROM activity WHERE actor_device = $1', [c.deviceId])).rows[0].n

      // Barrier: once requireDevice verifies the credential, revoke the device BEFORE body finishes / handler runs.
      let authPassed
      const waitAuth = new Promise(resolve => { authPassed = resolve })
      let revokedDone
      const waitRevoke = new Promise(resolve => { revokedDone = resolve })
      let tripped = false
      pool.query = async function (sql, params) {
        const result = await origQuery(sql, params)
        if (!tripped && typeof sql === 'string' && sql.includes('credential_hash = $1')) {
          tripped = true
          authPassed()
          await waitRevoke
        }
        return result
      }

      const headers = { authorization: `Bearer ${c.credential}`, 'idempotency-key': `sec4-race-${kind}` }
      const reqPromise = kind === 'workspace'
        ? fetch(`${service.url}/api/executor/workspace`, { headers }).then(async r => ({ status: r.status, text: await r.text() }))
        : kind === 'read'
          ? fetch(`${service.url}/api/executor/tasks/${existing.id}`, { headers }).then(async r => ({ status: r.status, text: await r.text() }))
          : kind === 'submit'
            ? chunkedRequest(`${service.url}/api/executor/tasks`, {
                method: 'POST', headers, body: JSON.stringify({ repositoryId: c.repositoryId, instruction: 'late', testCommand: 'true' })
              }, waitRevoke)
            : kind === 'cancel'
              ? chunkedRequest(`${service.url}/api/executor/tasks/${existing.id}/cancel`, { method: 'POST', headers, body: '{}' }, waitRevoke)
              : chunkedRequest(`${service.url}/api/executor/call-notices/${noticeId}/answer`,
                  { method: 'POST', headers, body: JSON.stringify({ action: 'record' }) }, waitRevoke)

      await waitAuth
      pool.query = origQuery
      const rev = await service.call(`/api/devices/${c.deviceId}/revoke`, { method: 'POST', cookie: cookie.a })
      assert.equal(rev.status, 200)
      revokedDone()

      const answer = await reqPromise
      assert.equal(answer.status, 403, `${kind}: got ${answer.status} ${answer.text}`)
      assert.match(answer.text, /revoked/i, kind)
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM task')).rows[0].n, beforeTasks, `${kind}: no task created`)
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM discovery')).rows[0].n, beforeDisc, `${kind}: no discovery created`)
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n, beforeCmds, `${kind}: no command appended`)
      assert.equal((await pool.query('SELECT state FROM call_notice WHERE id = $1', [noticeId])).rows[0].state, 'expired',
        `${kind}: revoke must expire pending call notice`)
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM activity WHERE actor_device = $1', [c.deviceId])).rows[0].n, beforeDevAct,
        `${kind}: revoked device wrote no activity`)
    } finally {
      pool.query = origQuery
      c.executor.remove()
      c.repository.remove()
    }
  }
})

test('Sec 7: incomplete body/query declarations, ID-like plain fields, false own and MCP routes are all caught', async () => {
  const noop = () => {}
  // Putting an ID-like field into plain fields (with valid path param OR with own) is refused by table().
  const badFields = problems([
    route('PATCH', '/api/items/:item', { json: true, fields: ['removeCriterion'] }, noop),
    route('PUT', '/api/push-bad', { own: 'claims own', json: true, fields: ['endpoint'] }, noop),
    route('POST', '/api/own-bad', { own: 'claims own', json: true, fields: ['taskId'] }, noop),
    route('GET', '/api/own-query-bad', { own: 'claims own', queryFields: ['project'] }, noop)
  ])
  assert.equal(badFields.length, 4, JSON.stringify(badFields))

  // Independent inventory check: routes that touch protected resources must declare them (never false own).
  const byKey = new Map(service.app.routes.signedIn.map(r => [`${r.method} ${r.path}`, r]))
  assert.equal(byKey.get('PATCH /api/items/:item')?.body?.removeCriterion, 'criterion')
  assert.equal(byKey.get('PUT /api/push')?.body?.endpoint, 'pushSubscription')
  assert.equal(byKey.get('PUT /api/push')?.own, null)
  assert.equal(byKey.get('DELETE /api/push')?.body?.endpoint, 'pushSubscription')
  assert.equal(byKey.get('DELETE /api/push')?.own, null)

  // Stripping guard: if a route omits removeCriterion from its declaration, the handler cannot receive it at all.
  const OMITTED = `
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
register('data:text/javascript,' + encodeURIComponent(\`
  export async function load (url, context, next) {
    const loaded = await next(url, context)
    if (!url.endsWith('/server/app.mjs')) return loaded
    const source = String(loaded.source).replace("removeCriterion: 'criterion'", '')
    return { format: loaded.format, source, shortCircuit: true }
  }\`))
const { createApp } = await import(pathToFileURL(process.argv[1]).href)
const app = await createApp({ databaseUrl: process.argv[2], log: () => {}, tickMs: 60000 })
const port = await app.listen(0, '127.0.0.1')
const res = await fetch('http://127.0.0.1:' + port + '/api/items/' + process.argv[3], {
  method: 'PATCH', headers: { cookie: process.argv[4], 'content-type': 'application/json' },
  body: JSON.stringify({ removeCriterion: process.argv[5] })
})
console.log(JSON.stringify({ status: res.status, text: await res.text() }))
await app.close()
`
  const { body: checkItem } = await service.call('/api/items', {
    method: 'POST', cookie: cookie.b, body: { repositoryId: ids.b.repository, title: 'Strip test', criteria: [{ body: 'must stay' }] }
  })
  const checkCrit = (await service.call(`/api/items/${checkItem.id}`, { cookie: cookie.b })).body.criteria[0].id
  const child = spawn(process.execPath, ['--input-type=module', '-e', OMITTED,
    join(root, 'server/app.mjs'), service.databaseUrl, checkItem.id, cookie.b, checkCrit], { stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  child.stdout.on('data', d => { out += d })
  await new Promise(resolve => child.on('exit', resolve))
  // Because the undeclared field was stripped, the criterion was NOT removed!
  assert.equal((await pool.query('SELECT removed_at FROM criterion WHERE id = $1', [checkCrit])).rows[0].removed_at, null,
    `undeclared removeCriterion reached handler: ${out}`)

  // Generic walker over EVERY MCP computer route: every declared ref refuses foreign and missing ids identically.
  const one = await computerOfAlice()
  try {
    const before = await fingerprint()
    let walked = 0
    for (const r of service.app.routes.computer) {
      for (const target of refsOf(r)) {
        const kind = target.declared
        const sendMcp = async id => {
          const path = r.path.replace(/:(\w+)/g, (_, name) => encodeURIComponent(name === target.field ? id : ids.a[name]))
          const body = target.where === 'body' ? JSON.stringify({ [target.field]: id }) : undefined
          const res = await fetch(service.url + path, {
            method: r.method,
            headers: {
              authorization: `Bearer ${one.credential}`, 'idempotency-key': `mcp-walk-${walked}-${Math.random().toString(36).slice(2, 8)}`,
              ...(body ? { 'content-type': 'application/json' } : {})
            },
            body
          })
          return { status: res.status, text: await res.text() }
        }
        const foreign = await sendMcp(ids.b[kind])
        const missing = await sendMcp(`missing_${kind}_mcp`)
        walked++
        assert.equal(foreign.status, 404, `${r.method} ${r.path}`)
        assert.equal(foreign.text, JSON.stringify({ error: refusal(kind) }), `${r.method} ${r.path}`)
        assert.deepEqual(missing, foreign, `${r.method} ${r.path}`)
      }
    }
    assert.ok(walked >= 3)
    const after = await fingerprint()
    const changed = Object.keys(before).filter(name => JSON.stringify(before[name]) !== JSON.stringify(after[name]))
    assert.deepEqual(changed, [], 'MCP walker changed database tables')
  } finally {
    one.executor.remove()
    one.repository.remove()
  }
})

test('З4: /api/executor/* routes outside MCP do not reveal foreign ids and keep 409 for own conflicts', async () => {
  const alice1 = await computerOfAlice()
  const alice2 = await computerOfAlice()
  const bobExec = new Executor()
  try {
    const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST', cookie: cookie.b })
    await bobExec.cli('pair', service.url, code)
    const bobPair = JSON.parse(readFileSync(join(bobExec.home, 'pairing.json'), 'utf8'))
    const callDev = (cred, path, method = 'POST', body) => fetch(service.url + path, {
      method,
      headers: { authorization: `Bearer ${cred}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }).then(async r => ({ status: r.status, text: await r.text() }))

    // Alice records a recording on alice1.
    const recId = 'rec_z4_alice001'
    const recPayload = spaceId => ({
      id: recId, spaceId, title: 'Alice call', origin: 'call', state: 'recording', erasure: 'pending',
      deadline: new Date(Date.now() + 3600_000).toISOString()
    })
    assert.equal((await callDev(alice1.credential, '/api/executor/recordings', 'PUT', recPayload(ids.a.discovery))).status, 200)
    // Bob's computer trying Alice's recording id with Bob's own discovery space: 404 (not 403), Alice's row untouched.
    const bobRec = await callDev(bobPair.credential, '/api/executor/recordings', 'PUT', recPayload(ids.b.discovery))
    assert.deepEqual([bobRec.status, JSON.parse(bobRec.text)], [404, { error: 'Unknown recording' }])
    // Alice's OTHER computer trying Alice's own recording id: 409 (own conflict preserved).
    const ownRecConflict = await callDev(alice2.credential, '/api/executor/recordings', 'PUT', recPayload(ids.a.discovery))
    assert.equal(ownRecConflict.status, 409)

    // Bob's computer trying Alice's repository id: 404 (not 409), Alice's repository untouched.
    const bobRepo = await callDev(bobPair.credential, '/api/executor/repositories', 'POST',
      { id: alice1.repositoryId, name: 'steal', path: '/tmp/steal', defaultBranch: 'main' })
    assert.deepEqual([bobRepo.status, JSON.parse(bobRepo.text)], [404, { error: 'Unknown repository' }])
    // Alice's own computer trying the same repo id with a DIFFERENT path: 409 (own conflict preserved).
    const ownRepoConflict = await callDev(alice1.credential, '/api/executor/repositories', 'POST',
      { id: alice1.repositoryId, name: 'dup', path: '/tmp/different-path', defaultBranch: 'main' })
    assert.equal(ownRepoConflict.status, 409)

    // Other executor endpoints: foreign id vs missing id produce identical responses with no side effects.
    const anaId = 'ana_z4_alice001'
    await pool.query(`INSERT INTO analysis (id, source_id, revision, agent, device_id, state)
      VALUES ($1,$2,1,'codex',$3,'running')`, [anaId, ids.a.source, alice1.deviceId])
    const noticeId = 'call_z4_alice001'
    await pool.query(`INSERT INTO call_notice (id, account_id, device_id, apps, state)
      VALUES ($1,$2,$3, ARRAY['Zoom'], 'asking')`, [noticeId, account.a, alice1.deviceId])
    const pairs = [
      ['PUT', `/api/executor/call-notices/${noticeId}`, `/api/executor/call-notices/call_missing_z4`, { state: 'ended' }],
      ['POST', `/api/executor/call-notices/${noticeId}/answer`, `/api/executor/call-notices/call_missing_z4/answer`, { action: 'record' }],
      ['POST', `/api/executor/calls/${ids.a.discovery}/files`, `/api/executor/calls/disc_missing_z4/files`, { name: 'a.txt', base64: Buffer.from('x').toString('base64') }],
      ['POST', `/api/executor/recordings/${recId}/live`, `/api/executor/recordings/rec_missing_z4/live`, { segments: [{ text: 'hi' }] }],
      ['POST', `/api/executor/recordings/${recId}/transcript`, `/api/executor/recordings/rec_missing_z4/transcript`, { segments: [{ text: 'hi' }] }],
      ['POST', `/api/executor/analyses/${anaId}`, `/api/executor/analyses/ana_missing_z4`, { state: 'done', findings: [] }],
      ['PUT', `/api/executor/voice/${ids.a.voice}`, `/api/executor/voice/vox_missing_z4`, { text: 'hi' }],
      ['GET', `/api/executor/voice/${ids.a.voice}/chunks`, `/api/executor/voice/vox_missing_z4/chunks`, undefined],
      ['POST', `/api/executor/voice/${ids.a.voice}/taken`, `/api/executor/voice/vox_missing_z4/taken`, { through: 1 }],
      ['DELETE', `/api/executor/repositories/${alice1.repositoryId}`, `/api/executor/repositories/repo_missing_z4`, undefined]
    ]
    for (const [method, foreignPath, missingPath, body] of pairs) {
      const f = await callDev(bobPair.credential, foreignPath, method, body)
      const m = await callDev(bobPair.credential, missingPath, method, body)
      assert.deepEqual(f, m, `${method} ${foreignPath} differed from missing`)
    }
    assert.equal((await pool.query('SELECT state FROM call_notice WHERE id = $1', [noticeId])).rows[0].state, 'asking')
    assert.equal((await pool.query('SELECT removed_at FROM repository WHERE id = $1', [alice1.repositoryId])).rows[0].removed_at, null)
  } finally {
    bobExec.remove()
    for (const c of [alice1, alice2]) { c.executor.remove(); c.repository.remove() }
  }
})

test('М1, repeated query params, mixed id arrays and concurrent pairing confirmation', async () => {
  // М1: Object.prototype property name as budget scope must return 400, not 404 Unknown thing.
  const protoScope = await service.call('/api/budgets', {
    method: 'POST', cookie: cookie.b,
    body: { scope: 'constructor', scopeKey: 'x', metric: 'usd', amount: 5, perStep: 1 }
  })
  assert.deepEqual([protoScope.status, protoScope.body], [400, { error: 'Unknown scope or metric' }])

  // Repeated query parameters in both orders: own+foreign and foreign+own both answer 404.
  for (const base of ['/api/proposals?project=', '/api/workflows?project=', '/api/usage?project=']) {
    for (const pair of [[ids.b.project, ids.a.project], [ids.a.project, ids.b.project]]) {
      const res = await service.call(`${base}${pair[0]}&project=${pair[1]}`, { cookie: cookie.b })
      assert.deepEqual([res.status, res.body], [404, { error: 'Unknown project' }], `${base} ${pair}`)
    }
  }
  for (const pair of [[ids.b.project, ids.a.project], [ids.a.project, ids.b.project]]) {
    const res = await service.call(`/api/activity?subject=project&id=${pair[0]}&id=${pair[1]}`, { cookie: cookie.b })
    assert.deepEqual([res.status, res.body], [404, { error: 'Unknown project' }], `activity ${pair}`)
  }

  // Mixed body arrays [own, foreign] and [foreign, own]: 404 and nothing created.
  const candBefore = (await pool.query('SELECT count(*)::int AS n FROM candidate')).rows[0].n
  for (const passages of [[ids.b.passage, ids.a.passage], [ids.a.passage, ids.b.passage]]) {
    const res = await service.call(`/api/discoveries/${ids.b.discovery}/candidates`, {
      method: 'POST', cookie: cookie.b, body: { kind: 'requirement', body: 'mixed', passages }
    })
    assert.deepEqual([res.status, res.body], [404, { error: 'Unknown passage' }])
  }
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM candidate')).rows[0].n, candBefore)
  const itemBefore = (await pool.query('SELECT count(*)::int AS n FROM work_item')).rows[0].n
  for (const candidates of [[ids.b.candidate, ids.a.candidate], [ids.a.candidate, ids.b.candidate]]) {
    const res = await service.call(`/api/discoveries/${ids.b.discovery}/promote`, {
      method: 'POST', cookie: cookie.b, body: { title: 'Mixed', repositoryId: ids.b.repository, candidates }
    })
    assert.deepEqual([res.status, res.body], [404, { error: 'Unknown proposal' }])
  }
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM work_item')).rows[0].n, itemBefore)

  // Concurrent pairing approval: exactly one succeeds, the loser gets 404 on approve AND on read.
  const asked = await service.call('/api/executor/pair-requests', {
    method: 'POST', cookie: '', body: { name: 'Shared Laptop', platform: 'darwin' }
  })
  assert.equal(asked.status, 201)
  const reqId = asked.body.requestId
  const [rA, rB] = await Promise.all([
    service.call(`/api/pair-requests/${reqId}/approve`, { method: 'POST', cookie: cookie.a }),
    service.call(`/api/pair-requests/${reqId}/approve`, { method: 'POST', cookie: cookie.b })
  ])
  assert.deepEqual([rA.status, rB.status].sort(), [200, 404])
  const winner = rA.status === 200 ? cookie.a : cookie.b
  const loser = rA.status === 200 ? cookie.b : cookie.a
  assert.equal((await service.call(`/api/pair-requests/${reqId}`, { cookie: winner })).status, 200)
  assert.equal((await service.call(`/api/pair-requests/${reqId}`, { cookie: loser })).status, 404)

  // Direct read race: even if pendingPairing is called after Alice approves, Bob still gets 404.
  const asked2 = await service.call('/api/executor/pair-requests', {
    method: 'POST', cookie: '', body: { name: 'Race Laptop', platform: 'darwin' }
  })
  const origQuery = pool.query.bind(pool)
  let raced = false
  pool.query = async function (sql, params) {
    const res = await origQuery(sql, params)
    if (!raced && typeof sql === 'string' && sql.includes('FROM pairing_request WHERE id = ANY($1)')) {
      raced = true
      await origQuery('UPDATE pairing_request SET account_id = $2 WHERE id = $1', [asked2.body.requestId, account.a])
    }
    return res
  }
  try {
    const readAfterRace = await service.call(`/api/pair-requests/${asked2.body.requestId}`, { cookie: cookie.b })
    assert.equal(readAfterRace.status, 404)
  } finally {
    pool.query = origQuery
  }
})

test('Gap 10 (F89): every route taking kind repository refuses foreign project_repository ids identically to missing ones', async () => {
  assert.match(ids.a.projectRepository, /^prrepo_/)
  assert.match(ids.b.projectRepository, /^prrepo_/)
  const before = await fingerprint()
  const wrong = []
  let probes = 0
  for (const r of service.app.routes.signedIn) {
    const refs = refsOf(r)
    for (const target of refs) {
      const key = `${r.method} ${r.path} ${target.where} ${target.field}`
      const contexts = typeof target.declared === 'function' ? CONTEXTS[key] : [{}]
      for (const context of contexts ?? []) {
        if (kindOf(target.declared, context) !== 'repository') continue
        const chosen = {}
        for (const ref of refs) {
          const k = kindOf(ref.declared, context)
          if (k) chosen[`${ref.where}:${ref.field}`] = ids.b[k]
        }
        const options = { as: cookie.b, context, bytes: r.path.includes('/chunks/') }
        const foreign = await send(r, { ...chosen, [`${target.where}:${target.field}`]: ids.a.projectRepository }, options)
        const missing = await send(r, { ...chosen, [`${target.where}:${target.field}`]: 'prrepo_missing_f89' }, options)
        probes++
        const expected = JSON.stringify({ error: refusal('repository') })
        if (foreign.status !== 404 || foreign.text !== expected || missing.status !== foreign.status || missing.text !== foreign.text) {
          wrong.push(`${foreign.label}: foreign=${foreign.status} ${foreign.text} missing=${missing.status} ${missing.text}`)
        }
      }
    }
  }
  const after = await fingerprint()
  const changed = Object.keys(before).filter(name => JSON.stringify(before[name]) !== JSON.stringify(after[name]))
  assert.ok(probes >= 5, `expected >= 5 repository routes probed with prrepo_, got ${probes}`)
  assert.deepEqual(wrong, [])
  assert.deepEqual(changed, [])
})
