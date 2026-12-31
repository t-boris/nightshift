// F94 security review S1–S6: which project an attempt's standing permissions and its manager belong to,
// through real HTTP, a paired executor and the stand-in Claude Code.
import test, { before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'

const REMOTE = 'https://github.com/nightshift-fixtures/scope.git'
let service, executor, device, workspace, pool, alpha, beta, serial = 0
// Alpha has one folder. Beta has two clones of one repository.
const folders = {}
const repos = []
const call = (path, body, method = 'POST') => service.call('/api/' + path, { method, body })
const computer = async () => (await service.overview()).devices.find(d => d.id === device)
const assign = (repository, projectId) => call('repositories/' + repository + '/project', { projectId }, 'PUT')
const limits = body => call('devices/' + device + '/limits', body, 'PATCH')
const one = async (text, values) => (await pool.query(text, values)).rows[0]

before(async () => {
  const database = await createDatabase('ns_rule_scope')
  service = new Service(database)
  await service.start()
  await service.signIn()
  pool = new pg.Pool({ connectionString: database, max: 2 })
  executor = new Executor()
  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-scope-work-')))
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  const cli = async (...args) => {
    const result = await executor.cli(...args)
    assert.equal(result.code, 0, result.output)
  }
  await cli('pair', service.url, (await call('pairing-codes')).body.code)
  await cli('workspace', 'set', workspace)
  alpha = (await call('projects', { name: 'Alpha' })).body.id
  beta = (await call('projects', { name: 'Beta' })).body.id
  for (const [name, project, remote] of [['a', alpha], ['b1', beta, REMOTE], ['b2', beta, REMOTE]]) {
    const repo = fixtureRepository()
    repos.push(repo)
    if (remote) repo.git('remote', 'add', 'origin', remote)
    await cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic,github')
    folders[name] = (await service.overview()).repositories.find(r => !Object.values(folders).includes(r.id)).id
  }
  await cli('agent', 'check', 'claude')
  device = (await service.overview()).devices[0].id
  executor.start()
  await until(async () => (await computer()).online && (await computer()).concierge, 'the computer')
  // Clones are placed once the computer has reported their Git address.
  await until(async () => (await one('SELECT count(*)::int AS n FROM repository WHERE git_address = $1', [REMOTE])).n === 2, 'both clones')
  for (const [name, project] of [['a', alpha], ['b1', beta], ['b2', beta]]) assert.equal((await assign(folders[name], project)).status, 200)
  const logical = await pool.query('SELECT DISTINCT project_repository_id FROM repository WHERE id = ANY($1)', [[folders.b1, folders.b2]])
  assert.equal(logical.rowCount, 1, 'the two clones are one repository of Beta')
})
after(async () => {
  await executor?.stop()
  await service?.stop()
  await pool?.end()
  executor?.remove()
  if (workspace) rmSync(workspace, { recursive: true, force: true })
  for (const repo of repos) repo.remove()
})

const FINAL = ['succeeded', 'failed', 'cancelled', 'interrupted']
const answer = (q, extra = {}) => call('approvals/' + q.id, { decision: 'accept', revision: q.revision, ...extra })
const done = id => until(async () => {
  const task = await service.task(id)
  return FINAL.includes(task.status) && task
}, 'task ' + id)
const running = new Set()
const desks = new Set()
beforeEach(async () => { await limits({ allowRules: [], paused: false }) })
afterEach(async () => {
  for (const id of running) {
    if (!FINAL.includes((await service.task(id)).status)) {
      await call('tasks/' + id + '/cancel')
      await done(id)
    }
  }
  running.clear()
  // A manager left behind would answer the workers of the next test.
  for (const id of desks) await call('computers/' + device + '/agents/' + id, undefined, 'DELETE')
  desks.clear()
})
const asked = (id, what) => until(async () => (await service.task(id)).approvals.at(-1), what)
async function submit (folder, instruction = 'run: npm test') {
  const { body, status } = await service.submit('rule-scope-' + ++serial, {
    agent: 'claude', repositoryId: folders[folder], instruction, testCommand: 'node --test', settings: { permission: 'ask' }
  })
  assert.ok(body.id, JSON.stringify({ status, body }))
  running.add(body.id)
  return body.id
}
async function request (folder, instruction) {
  const task = await submit(folder, instruction)
  return { ...await asked(task, 'approval in ' + folder), task }
}
async function finish (q, extra) {
  const result = await answer(q, extra)
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal((await done(q.task)).status, 'succeeded')
  return result.body
}
const only = project => ({ always: 'project', projectId: project })
/** Launch a conversation at the computer's desk. */
async function desk (body) {
  const launched = await service.call('/api/computers/' + device + '/concierge', {
    method: 'POST', body: { fresh: true, agent: 'claude', permission: 'ask', ...body }, headers: { 'idempotency-key': 'rule-scope-desk-' + ++serial }
  })
  if (launched.body?.id) { running.add(launched.body.id); desks.add(launched.body.id) }
  return launched
}
const deskFolder = async () => (await one(`SELECT id FROM repository WHERE device_id = $1 AND kind = 'concierge' AND removed_at IS NULL`, [device])).id
const scopeOf = async task => (await one('SELECT rule_project_id FROM attempt WHERE task_id = $1 ORDER BY generation DESC LIMIT 1', [task])).rule_project_id

test('S1: the desk of a computer cannot join a project, and a desk that already has one lends its rules to nobody', async () => {
  await finish(await request('a'), only(alpha))
  const folder = await deskFolder()
  assert.equal((await assign(folder, alpha)).status, 404)
  assert.equal((await assign('repo_missing', alpha)).status, 404)
  assert.equal((await one('SELECT project_id FROM repository WHERE id = $1', [folder])).project_id, null)
  // A desk bound before this was refused.
  await pool.query('UPDATE repository SET project_id = $2 WHERE id = $1', [folder, alpha])
  try {
    const managerB = (await desk({ manager: { project: beta }, text: 'run: npm test' })).body
    const qB = await asked(managerB.id, 'the request of the manager of Beta')
    assert.equal(qB.status, 'pending', 'a rule of Alpha never answers the manager of Beta')
    assert.equal(qB.detail.ruleProject?.id, beta)
    assert.equal(await scopeOf(managerB.id), beta)
    await finish({ ...qB, task: managerB.id })

    const own = (await desk({ text: 'run: npm test' })).body
    const qOwn = await asked(own.id, 'the request of the concierge')
    assert.equal(qOwn.status, 'pending', 'a rule of Alpha never answers the computer\'s own concierge')
    assert.equal(qOwn.detail.ruleProject, undefined)
    assert.equal(await scopeOf(own.id), null)
    await finish({ ...qOwn, task: own.id })

    const managerA = (await desk({ manager: { project: alpha }, text: 'run: npm test' })).body
    const qA = await asked(managerA.id, 'the request of the manager of Alpha')
    assert.equal(qA.status, 'answered')
    assert.equal(qA.answered_by, 'rule')
    assert.equal((await done(managerA.id)).status, 'succeeded')
  } finally {
    await pool.query('UPDATE repository SET project_id = NULL WHERE id = $1', [folder])
  }
})

test('S2: one conversation is a manager or the assistant of a call, never both', async () => {
  await finish(await request('a'), only(alpha))
  await finish(await request('b2'), only(beta))
  const inAlpha = (await call('discoveries', { title: 'Call in Alpha', projectId: alpha })).body.id
  const inBeta = (await call('discoveries', { title: 'Call in Beta', projectId: beta })).body.id
  const count = async () => (await one('SELECT count(*)::int AS n FROM task')).n
  const tasks = await count()
  for (const discovery of [inAlpha, inBeta]) {
    const refused = await desk({ manager: { project: alpha }, call: { id: discovery }, text: 'run: npm test' })
    assert.equal(refused.status, 400, JSON.stringify(refused.body))
  }
  assert.equal(await count(), tasks, 'nothing was launched')
  // A conversation recorded with both before this was refused has no project at all.
  await limits({ paused: true })
  const old = (await desk({ manager: { project: alpha }, text: 'run: npm test' })).body
  await pool.query(`UPDATE task SET data = data || jsonb_build_object('call', jsonb_build_object('id', $2::text)) WHERE id = $1`, [old.id, inBeta])
  await limits({ paused: false })
  const q = await asked(old.id, 'the request of the conversation with two purposes')
  assert.equal(q.status, 'pending', 'neither project\'s rule answers it')
  assert.equal(q.detail.ruleProject, undefined)
  assert.equal(await scopeOf(old.id), null)
  await finish({ ...q, task: old.id })
  // Each alone keeps its own project.
  const another = (await call('discoveries', { title: 'Another call in Beta', projectId: beta })).body.id
  const launched = await desk({ call: { id: another }, text: 'run: npm test' })
  assert.equal(launched.status, 201, JSON.stringify(launched.body))
  const assistant = launched.body
  const qCall = await asked(assistant.id, 'the request of the assistant')
  assert.equal(qCall.answered_by, 'rule')
  assert.equal(await scopeOf(assistant.id), beta)
})

test('S3: a task shown in Beta whose clone moved to Alpha gets no rule of either project, at its start and when it continues', async () => {
  await finish(await request('a'), only(alpha))
  await limits({ paused: true })
  const task = await submit('b1')
  assert.equal((await one('SELECT routing FROM task WHERE id = $1', [task])).routing, null)
  assert.equal((await assign(folders.b1, alpha)).status, 200)
  try {
    await limits({ paused: false })
    const q = await asked(task, 'the request after the clone moved')
    assert.equal((await service.task(task)).project_id, beta, 'the card still shows Beta')
    assert.equal((await service.overview()).tasks.find(t => t.id === task).project_id, beta)
    assert.equal(q.status, 'pending', 'a rule of Alpha does not answer a task shown in Beta')
    assert.equal(q.detail.ruleProject, undefined, 'no project is offered while the two disagree')
    assert.deepEqual(q.detail.always, { command: 'npm test' })
    assert.equal(await scopeOf(task), null)
    assert.equal((await answer(q, only(alpha))).status, 404)
    assert.equal((await answer(q, only(beta))).status, 404)
    await finish({ ...q, task })
    const again = await service.call('/api/tasks/' + task + '/follow-ups', {
      method: 'POST', body: { instruction: 'run: npm test' }, headers: { 'idempotency-key': 'rule-scope-follow-' + ++serial }
    })
    assert.ok([200, 201].includes(again.status), JSON.stringify(again.body))
    const second = await until(async () => {
      const approvals = (await service.task(task)).approvals
      return approvals.length > 1 && approvals.at(-1)
    }, 'the request of the continuation')
    assert.equal(second.status, 'pending')
    assert.equal(second.detail.ruleProject, undefined)
    await finish({ ...second, task })
  } finally { assert.equal((await assign(folders.b1, beta)).status, 200) }
})

test('S4: a request of work started in Alpha never reaches the manager of Beta after its folder moved', async () => {
  const manager = (await desk({ manager: { project: beta } })).body
  await until(async () => (await service.task(manager.id)).status === 'succeeded', 'the manager of Beta')
  const gate = join(workspace, 'gate-' + ++serial)
  const task = await submit('a', `[after:${gate}]\nrun: npm test`)
  await until(async () => (await service.task(task)).status === 'running', 'the worker to start')
  assert.equal(await scopeOf(task), alpha)
  assert.equal((await assign(folders.a, beta)).status, 200)
  try {
    writeFileSync(gate, '')
    const q = await asked(task, 'the request of the worker')
    // Long enough for a manager to have been told and to have answered.
    await new Promise(resolve => setTimeout(resolve, 1500))
    const now = (await service.task(task)).approvals[0]
    assert.equal(now.status, 'pending', 'the manager of another project decided: ' + JSON.stringify(now))
    assert.equal(now.routed_to, null)
    const heard = await one(`SELECT count(*)::int AS n FROM task_message WHERE task_id = $1 AND body LIKE '%' || $2 || '%'`, [manager.id, q.id])
    assert.equal(heard.n, 0, 'the manager of Beta was told nothing')

    // Routed to a manager before the move, not yet told: it goes back to the owner.
    await pool.query(`UPDATE approval SET routed_to = 'manager', routed_task = $2, routed_at = now(), manager_note = NULL WHERE id = $1`, [q.id, manager.id])
    const back = await until(async () => {
      const a = (await service.task(task)).approvals[0]
      return a.routed_to === null && a.manager_note && a
    }, 'the request to return to the owner')
    assert.equal(back.status, 'pending')
    assert.equal((await one('SELECT routed_sent_at FROM approval WHERE id = $1', [q.id])).routed_sent_at, null)

    // A verdict of a manager of another project is never applied.
    await pool.query(`UPDATE approval SET routed_to = 'manager', routed_task = $2, routed_at = now(), routed_sent_at = now(),
      manager_note = NULL, manager_verdict = '{"decision":"accept"}' WHERE id = $1`, [q.id, manager.id])
    const kept = await until(async () => {
      const a = await one('SELECT status, routed_to, manager_verdict, manager_note FROM approval WHERE id = $1', [q.id])
      return a.routed_to === null && a
    }, 'the verdict to be dropped')
    assert.equal(kept.status, 'pending')
    assert.equal(kept.manager_verdict, null)
    assert.ok(kept.manager_note)
    const mine = await finish({ ...q, task })
    assert.equal((await service.task(task)).approvals[0].answered_by, 'owner')
    assert.deepEqual(mine.granted, { scope: 'once' })
  } finally { assert.equal((await assign(folders.a, alpha)).status, 200) }
})

test('S4: the manager of the project still decides for work that stayed in it', async () => {
  const manager = (await desk({ manager: { project: alpha } })).body
  await until(async () => (await service.task(manager.id)).status === 'succeeded', 'the manager of Alpha')
  const task = await done(await submit('a'))
  assert.equal(task.status, 'succeeded')
  assert.equal(task.approvals[0].answered_by, 'manager')
})

test('S5: a repeated answer succeeds only when it asks for the scope that was really saved', async () => {
  const rules = async () => (await computer()).allow_rules
  const added = async () => (await one(`SELECT count(*)::int AS n FROM activity WHERE action = 'allow_rule_add'`)).n
  const commands = async q => (await one(
    `SELECT count(*)::int AS n FROM command c JOIN approval a ON a.attempt_id = c.attempt_id WHERE a.id = $1 AND c.body->>'op' = 'answer'`, [q.id])).n
  const refused = async (q, extra, words) => {
    const result = await answer(q, extra)
    assert.equal(result.status, 409, JSON.stringify(result.body))
    assert.match(result.body.error, words)
  }
  // The whole computer first, then "only in Alpha" from another window.
  let q = await request('a')
  let before = await added()
  assert.deepEqual((await answer(q, { always: true })).body.granted, { scope: 'computer' })
  await refused(q, only(alpha), /everything on this computer/i)
  await refused(q, {}, /everything on this computer/i)
  const same = await answer(q, { always: true })
  assert.equal(same.status, 200)
  assert.equal(same.body.repeated, true)
  assert.deepEqual(same.body.granted, { scope: 'computer' })
  assert.deepEqual(await rules(), [{ command: 'npm test' }])
  assert.equal(await added() - before, 1)
  assert.equal(await commands(q), 1)
  assert.deepEqual((await service.task(q.task)).approvals[0].detail.granted, { scope: 'computer' })
  await done(q.task)
  await limits({ allowRules: [] })

  // Only Alpha first, then the whole computer.
  q = await request('a')
  before = await added()
  assert.deepEqual((await answer(q, only(alpha))).body.granted, { scope: 'project', projectId: alpha })
  await refused(q, { always: true }, /only in Alpha/i)
  await refused(q, {}, /only in Alpha/i)
  assert.equal((await answer(q, only(alpha))).body.repeated, true)
  assert.deepEqual((await rules()).map(r => r.projectId), [alpha])
  assert.equal(await added() - before, 1)
  await done(q.task)
  await limits({ allowRules: [] })

  // Once, then a standing rule: nothing is saved and the answer says so.
  q = await request('a')
  assert.deepEqual((await answer(q)).body.granted, { scope: 'once' })
  await refused(q, { always: true }, /once/i)
  await refused(q, only(alpha), /once/i)
  assert.equal((await answer(q)).body.repeated, true)
  assert.deepEqual(await rules(), [])
  await done(q.task)

  // Two windows at the same moment: one answer is kept, the other is told which.
  q = await request('a')
  before = await added()
  const both = await Promise.all([answer(q, { always: true }), answer(q, only(alpha))])
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409], JSON.stringify(both.map(r => r.body)))
  assert.equal((await rules()).length, 1)
  assert.equal(await added() - before, 1)
  assert.equal(await commands(q), 1)
  await done(q.task)
  await limits({ allowRules: [] })

  // An answer recorded before scopes were kept is given no scope it cannot prove.
  q = await request('a')
  await answer(q, { always: true })
  await pool.query(`UPDATE approval SET detail = detail - 'granted' WHERE id = $1`, [q.id])
  const old = await answer(q)
  assert.equal(old.status, 200)
  assert.equal(old.body.repeated, true)
  assert.equal(old.body.granted, undefined)
  await refused(q, { always: true }, /not recorded/i)
  await refused(q, only(alpha), /not recorded/i)
  await done(q.task)
  await limits({ allowRules: [] })

  // What a manager allowed was allowed once.
  const manager = (await desk({ manager: { project: alpha } })).body
  await until(async () => (await service.task(manager.id)).status === 'succeeded', 'the manager of Alpha')
  const task = await done(await submit('a'))
  const decided = task.approvals[0]
  assert.equal(decided.answered_by, 'manager')
  assert.deepEqual(decided.detail.granted, { scope: 'once' })
  await refused({ ...decided, task: task.id }, { always: true }, /once/i)
  assert.deepEqual(await rules(), [])
})

test('S5: a computer cannot claim which scope was granted', async () => {
  const q = await request('a', 'run: npm test')
  assert.equal(q.detail.granted, undefined)
  // The executor's own fields are dropped on receipt; a granted scope appears only with an answer.
  await finish(q)
  assert.deepEqual((await service.task(q.task)).approvals[0].detail.granted, { scope: 'once' })
})

test('S6: projects of one name, and one named like the whole computer, stay apart wherever a rule names its scope', async () => {
  const twins = []
  for (const name of ['Twin', 'Twin', 'Everything on this computer']) twins.push((await call('projects', { name })).body.id)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    // One rule in each twin, one in the project named like the whole computer, one for the whole computer.
    for (const [index, command] of ['git status', 'git log', 'git diff'].entries()) {
      await finish(await request('a', 'run: ' + command), { always: true })
      const current = await computer()
      const at = current.allow_rules.findIndex(r => r.command === command)
      assert.equal((await call('devices/' + device + '/rules', { action: 'narrow', index: at, revision: current.rules_revision, projectId: twins[index] }, 'PATCH')).status, 200)
    }
    await finish(await request('a', 'run: git fetch'), { always: true })
    const win = await browser.openWindow({ url: '/#/computers/' + device, cookie: service.cookie })
    const toggle = `Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('title') === 'Defaults and permissions')`
    await win.waitFor('return !!' + toggle, 'settings button')
    await win.eval(toggle + '.click()')
    await win.waitFor('return document.querySelectorAll(".rule-entry").length === 4', 'four rules', 8000)
    const texts = selector => win.eval('return Array.from(document.querySelectorAll(arg)).map(n => (n.getAttribute("aria-label") && n.tagName === "BUTTON" ? n.getAttribute("aria-label") : n.textContent).trim())', selector)
    const distinct = (list, what) => assert.equal(new Set(list).size, list.length, what + ': ' + JSON.stringify(list))
    const filter = await texts('.rule-filter option')
    distinct(filter, 'the filter')
    assert.equal(filter.filter(t => t === 'Everything on this computer').length, 1)
    assert.equal(filter.filter(t => t.startsWith('Twin')).length, 2)
    distinct(await texts('.rule-entry:last-child .rule-target option'), 'the projects to limit a rule to')
    const scopes = await texts('.rule-title span')
    distinct(scopes, 'the scope of each rule')
    distinct(await texts('.rule-remove'), 'the names of the remove buttons')
    // The same label everywhere for the same project.
    const twinLabels = filter.filter(t => t.startsWith('Twin'))
    for (const label of twinLabels) assert.ok(scopes.includes(label), label + ' in ' + JSON.stringify(scopes))
    // Choosing by label filters by the project behind it.
    const values = await win.eval('return Array.from(document.querySelectorAll(".rule-filter option")).map(o => [o.value, o.textContent.trim()])')
    for (const [index, id] of twins.entries()) {
      const label = values.find(([value]) => value === id)[1]
      await win.eval('const node=document.querySelector(".rule-filter"); node.value=arg; node.dispatchEvent(new Event("change"))', id)
      assert.deepEqual(await texts('.rule-title span'), [label])
      assert.match(await win.eval('return document.querySelector(".rule-title code").textContent'), new RegExp(['git status', 'git log', 'git diff'][index]))
    }
    // The settings window of the computer's own app names the same scopes.
    const settings = JSON.parse((await executor.cli('concierge', 'settings')).output)
    const { describeRule } = await import('../desktop/ui/rules.js')
    const shown = settings.rules.map(entry => describeRule(entry, settings.projects).scope)
    distinct(shown, 'the scopes in the app of the computer')
    assert.deepEqual([...shown].sort(), [...scopes].sort())

    // The button of a request names the project the rule would really be saved for.
    assert.equal((await assign(folders.a, twins[0])).status, 200)
    const q = await request('a', 'run: npm test')
    assert.equal(q.detail.ruleProject.id, twins[0])
    const page = await browser.openWindow({ url: '/#/tasks/' + q.task, cookie: service.cookie })
    const label = values.find(([value]) => value === twins[0])[1]
    await page.waitFor('return document.querySelector("#detail .always-project")?.textContent.trim() === arg', 'the distinct name on the button', 8000, 'Only in ' + label)
    assert.notEqual(label, 'Twin')
    // Renamed, and its old name taken by another project: the button follows the project, not the name.
    assert.equal((await call('projects/' + twins[0], { name: 'Solo' }, 'PATCH')).status, 200)
    await page.waitFor('return document.querySelector("#detail .always-project")?.textContent.trim() === "Only in Solo"', 'the new name', 8000)
    await page.eval('document.querySelector("#detail .always-project").click()')
    assert.equal((await done(q.task)).status, 'succeeded')
    assert.ok((await computer()).allow_rules.some(r => r.projectId === twins[0] && r.rule.command === 'npm test'))
    // A project deleted and another made under its name: the rule of the first is nobody's.
    assert.equal((await call('projects/' + twins[0], undefined, 'DELETE')).status, 200)
    const namesake = (await call('projects', { name: 'Solo' })).body.id
    twins.push(namesake)
    assert.equal((await assign(folders.a, namesake)).status, 200)
    const fresh = await request('a', 'run: npm test')
    assert.equal(fresh.status, 'pending', 'a rule of a deleted project never answers its namesake')
    assert.equal(fresh.detail.ruleProject.id, namesake)
    await finish(fresh)
  } finally {
    await browser.close()
    await assign(folders.a, alpha)
    for (const id of twins) await call('projects/' + id, undefined, 'DELETE')
  }
})
