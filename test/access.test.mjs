// One place decides access (F86). Every route of a person who signed in and every operation of a computer's MCP server
// is called with the ids of another account. Each answers "not found", exactly as for an id that does not exist, and
// nothing changes anywhere. A route that does not say what it reaches cannot be added, and a revoked computer still
// stops on the signal its transport gives it.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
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
  await q(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail) VALUES ($1,$2,'q1',1,'command','{}')`,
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
  // A computer this account approved: it is no longer anybody's to look at.
  await q(`INSERT INTO pairing_request (id, secret_hash, user_code, name, platform, account_id, expires_at)
    VALUES ($1,$2,$3,'Laptop','darwin',$4, now() + interval '1 hour')`, [id('preq'), `secret-f86${t}`, `F86${t}`.toUpperCase(), owner])
  const { rows: [session] } = await q('SELECT id FROM session WHERE account_id = $1 ORDER BY created_at LIMIT 1', [owner])
  return {
    approval: id('appr'), budget: id('bud'), callNotice: id('cn'), candidate: id('cand'), criterion: id('crit'), device: id('dev'),
    discovery: id('disc'), evidence: id('evi'), expense: id('exp'), file: id('file'), item: id('item'), note: id('note'),
    pairRequest: id('preq'), passage: id('pas'), project: id('prj'), repository: id('repo'), run: id('run'), session: session.id,
    share: id('shr'), source: id('src'), subscription: id('sub'), task: id('task'), voice: id('vox'), workflow: id('wf')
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
    else if (list) target = (target[key] = [{}])[0]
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
        const missing = await send(r, { ...chosen, [`${target.where}:${target.field}`]: `missing_${kind}_f86` }, options)
        probes++
        const expected = JSON.stringify({ error: refusal(kind) })
        if (foreign.status !== 404 || foreign.text !== expected) {
          wrong.push(`${foreign.label} as Bob with Alice's ${kind} in ${target.where} ${target.field}: ${foreign.status} ${foreign.text.slice(0, 160)}`)
        }
        if (missing.status !== foreign.status || missing.text !== foreign.text) {
          wrong.push(`${missing.label}: an id that does not exist answers ${missing.status} ${missing.text.slice(0, 120)}, another account's ${foreign.status} ${foreign.text.slice(0, 120)}`)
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
