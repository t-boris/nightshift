// F33. Load the navigation code the HTTP service actually delivers. Each window has its
// own session storage. Rendering, real history traversal and keyboard input run in MarkView.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { Service, createDatabase, Executor, fixtureRepository, until } from './helpers.mjs'

let service, executor, repo, a, b, device, item, call, task, outsider, repositoryId
const read = cookie => async path => {
  const { status, body } = await service.call(path, { cookie })
  if (status !== 200) throw Object.assign(new Error(body?.error), { status })
  return body
}
const get = read()
async function post (path, body = {}, method = 'POST') {
  const result = await service.call('/api/' + path, { method, body, headers: { 'idempotency-key': crypto.randomUUID() } })
  assert.ok(result.status < 300, path + ': ' + JSON.stringify(result.body))
  return result.body
}
before(async () => {
  service = new Service(await createDatabase('ns_navigation'))
  await service.start()
  await service.signIn()
  const { code: invitation } = await post('invitations')
  const registered = await service.call('/api/register', { method: 'POST', cookie: '',
    body: { invitation, name: 'Other', email: 'other@example.test', password: 'another-password-1' } })
  assert.equal(registered.status, 201)
  outsider = registered.headers.get('set-cookie').split(';')[0]
  executor = new Executor()
  repo = fixtureRepository()
  await executor.cli('pair', service.url, (await post('pairing-codes')).code)
  await executor.cli('repo', 'add', repo.directory, '--allow', 'openai')
  executor.start()
  const overview = await until(async () => {
    const data = await service.overview()
    return data.devices[0]?.online && data.repositories.length && data
  }, 'the executor')
  device = overview.devices[0].id
  repositoryId = overview.repositories[0].id
  a = (await post('projects', { name: 'Alpha' })).id
  b = (await post('projects', { name: 'Beta' })).id
  await post('repositories/' + repositoryId + '/project', { projectId: a }, 'PUT')
  item = (await post('items', { repositoryId, title: 'Check addition', criteria: [{ body: 'adds' }] })).id
  call = (await post('discoveries', { title: 'Design meeting', projectId: a })).id
  task = (await post('tasks', { repositoryId, instruction: 'amend test note', testCommand: 'true' })).id
  await until(async () => (await service.task(task)).status === 'succeeded', 'a verified task')
})
after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

async function client () {
  const js = await fetch(service.url + '/navigation.js')
  assert.equal(js.status, 200, 'navigation module must ship with the site')
  return import('data:text/javascript;base64,' + Buffer.from(await js.text()).toString('base64'))
}
const storage = () => {
  const data = new Map()
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) }
}
const load = async (nav, hash, api = get) => nav.resolve(nav.parse(hash), await api('/api/overview'), api)

test('F33 REQ-001/003: independent costs, task filters and drafts after reload and history traversal', async () => {
  const nav = await client()
  const left = storage(), right = storage()
  const owner = (await service.overview()).accountId
  assert.ok(owner)
  const panel = (store, id) => nav.session(store, owner, id)
  panel(left, a).put('draft', { instruction: 'first', key: 'retry' })
  panel(right, a).put('draft', { instruction: 'other' })
  panel(right, b).put('draft', { instruction: 'second' })
  panel(left, a).put('filter', 'test note')
  panel(right, a).put('filter', 'absent')
  const costs = id => '#/projects/' + id + '/settings/costs'
  const tasks = id => '#/projects/' + id + '/tasks'
  for (const path of [costs(a), tasks(b), costs(b), tasks(a), costs(b), tasks(a)]) {
    const page = await load(nav, path)
    assert.equal(nav.address(page), path)
    const project = path.split('/')[2]
    assert.equal(page.project, project)
    if (path.endsWith('/costs')) {
      assert.equal(page.section, 'costs')
      assert.ok((await get('/api/usage?group=project&project=' + project)).totals)
    } else assert.equal(page.facet, 'tasks')
  }
  assert.deepEqual(panel(left, a).get('draft'), { instruction: 'first', key: 'retry' })
  assert.equal(panel(right, b).get('draft').instruction, 'second')
  assert.equal(panel(right, a).get('draft').instruction, 'other')
  assert.equal(nav.session(left, (await read(outsider)('/api/overview')).accountId, a).get('draft'), null)
  for (const store of [left, right]) {
    const results = await get('/api/tasks?q=' + encodeURIComponent(panel(store, a).get('filter')))
    assert.equal(results.tasks.some(t => t.id === task), store === left)
  }
})

test('F33 Pass/REQ-004: exact links, mismatched, empty and outsider scope fail closed', async () => {
  const nav = await client()
  for (const [path, id] of [['tasks/', task], ['items/', item], ['discovery/', call]]) {
    const url = '#/projects/' + a + '/' + path + id
    assert.equal((await load(nav, url)).detail.id, id)
    assert.equal((await load(nav, url)).detail.id, id)
    for (const bad of [url.replace(a, b), url.replace(a, ''), url.replace(id, 'missing'), url + '/extra']) {
      await assert.rejects(load(nav, bad), { status: 404 })
    }
    await assert.rejects(load(nav, url, read(outsider)), { status: 404 })
  }
  for (const path of ['#/projects//tasks', '#/projects/', '#/projects/unknown/settings/costs', '#/projects/../tasks', '#/tasks/%2F']) {
    await assert.rejects(load(nav, path), { status: 404 })
  }
  assert.equal((await load(nav, '#' + task)).detail.id, task)
  assert.equal((await service.task(task)).attempts.length, 1)
})

test('F33 REQ-001: close the active run tab, follow its notification and finish on the executor', async () => {
  const steps = [{ id: 'gate', kind: 'approval' },
    { id: 'build', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend build', command: 'true', after: ['gate'] }]
  const workflow = await post('workflows', { name: 'Build', definition: { steps } })
  await post('workflows/' + workflow.id + '/publish')
  await post('items/' + item + '/state', { state: 'ready' })
  const run = await post('runs', { workflowId: workflow.id, workItemId: item })
  const questions = await until(async () => {
    const q = await get('/api/questions')
    return q.gates.length && q
  }, 'gate')
  const url = '#/projects/' + a + '/flows/run/' + run.id
  assert.equal(questions.gates[0].address, url)
  const nav = await client()
  const store = storage()
  const owner = (await service.overview()).accountId
  const tabs = () => nav.tabs(store, owner)
  const links = ['tasks/' + task, 'items/' + item, 'discovery/' + call, 'flows/run/' + run.id].map(path => '#/projects/' + a + '/' + path)
  for (const link of links) tabs().open(await load(nav, link))
  assert.deepEqual(tabs().list().map(t => t.href), links)
  tabs().close(url)
  assert.deepEqual(tabs().list().map(t => t.href), links.slice(0, -1))
  assert.equal((await get('/api/runs/' + run.id)).status, 'running')
  await assert.rejects(load(nav, url, read(outsider)), { status: 404 })
  assert.equal((await load(nav, questions.gates[0].address)).detail.id, run.id)
  await post('runs/' + run.id + '/steps/gate', { approve: true })
  const done = await until(async () => {
    const r = await get('/api/runs/' + run.id)
    return r.status !== 'running' && r
  }, 'the run')
  assert.equal(done.status, 'succeeded', done.reason)
  assert.equal((await service.task(done.steps.find(s => s.step_id === 'build').task_id)).attempts.length, 1)
})

test('F33: conversation addresses bind the device and cannot be replayed by another account', async () => {
  const nav = await client()
  const url = '#/computers/' + device + '/' + task
  assert.equal((await load(nav, url)).detail.id, task)
  await assert.rejects(load(nav, url.replace(device, 'unknown')), { status: 404 })
  await assert.rejects(load(nav, url, read(outsider)), { status: 404 })
})

test('F33: worker notification click opens its own address even if another window is open', async () => {
  const handlers = {}, opened = [], shown = []
  const self = {
    addEventListener: (name, cb) => { handlers[name] = cb },
    clients: { openWindow: url => opened.push(url), matchAll: async () => [{ focus () {}, postMessage () {} }] },
    registration: { showNotification: (_, options) => shown.push(options) }
  }
  const asking = await post('tasks', { repositoryId, instruction: 'question on checkout', testCommand: 'true' })
  const questions = await until(async () => {
    const pending = await get('/api/questions')
    return pending.questions.some(q => q.task_id === asking.id) && pending
  }, 'a question from the executor')
  const q = questions.questions.find(q => q.task_id === asking.id)
  const address = '#/projects/' + a + '/tasks/' + asking.id
  assert.equal(q.address, address)
  assert.deepEqual((await read(outsider)('/api/questions')).questions, [])
  await post('approvals/' + q.id, { revision: q.revision, decision: 'accept', answers: { [q.detail.questions[0].id]: 'Blue' } })
  await until(async () => (await service.task(asking.id)).status === 'succeeded', 'the executor to receive the answer')
  runInNewContext(await (await fetch(service.url + '/sw.js')).text(), { self, fetch: async () => Response.json(questions) })
  const fire = async name => {
    let pending
    handlers[name]({ waitUntil: promise => { pending = promise }, notification: { ...shown[0], close () {} } })
    await pending
  }
  await fire('push')
  await fire('notificationclick')
  assert.deepEqual(opened, ['/' + address])
  const nav = await client()
  assert.equal((await load(nav, address)).detail.status, 'succeeded')
  await assert.rejects(load(nav, address, read(outsider)), { status: 404 })
})
