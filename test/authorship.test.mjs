// Who did it (F86). An answer, a review, a gate, a note, a move of a work item, a limit and a setting keep the account
// of the person who made it, taken from the session and never from the request. A project manager and a rule of "Always
// allow" have no account, and a change made on a computer names the computer. A change and its history are one.
// The agent is a stand-in; Git, the executor, the service and PostgreSQL are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createPool, loadMigrations, migrate } from '../server/db.mjs'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, deviceId, pool
const account = {}
let bob

before(async () => {
  // An agent asks here before it runs a command, so that a person and a rule can each answer.
  process.env.NIGHTSHIFT_DEFAULT_PERMISSION = 'ask'
  service = new Service(await createDatabase('ns_authorship'))
  await service.start()
  pool = service.app.pool
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  repositoryId = (await service.overview()).repositories[0].id
  deviceId = JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8')).deviceId
  executor.start()
  const { body: invitation } = await service.call('/api/invitations', { method: 'POST' })
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Bob', email: 'bob-authorship@example.test', password: 'bob-password-1', invitation: invitation.code }
  })
  bob = registered.headers.get('set-cookie').split(';')[0]
  const { rows } = await pool.query('SELECT id FROM account ORDER BY created_at')
  account.owner = rows[0].id
  account.bob = rows[1].id
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
  delete process.env.NIGHTSHIFT_DEFAULT_PERMISSION
})

let keys = 0
const post = (path, body = {}, cookie) => service.call(`/api/${path}`,
  { method: 'POST', body, cookie, headers: { 'idempotency-key': `authorship-${++keys}` } })
const patch = (path, body, cookie) => service.call(`/api/${path}`, { method: 'PATCH', body, cookie })
const history = async (subject, id, cookie) => service.call(`/api/activity?subject=${subject}&id=${id}`, { cookie })
// Fields a browser might send to claim another author. The service must not read any of them.
const SPOOF = { account: 'acc_spoofed', accountId: 'acc_spoofed', answeredBy: 'manager', author: 'acc_spoofed', actor: 'computer' }

const pending = id => until(async () => (await service.task(id)).approvals.find(a => a.status === 'pending'), 'a question', 30000)
const ended = id => until(async () => {
  const task = await service.task(id)
  return ['succeeded', 'failed', 'interrupted', 'cancelled'].includes(task.status) && task
}, 'the task to end', 40000)

let reviewed

test('an answer to an agent names the person who gave it; a rule of "Always allow" names nobody', async () => {
  const asked = await service.submit('authorship-question', { repositoryId, instruction: 'question about the colour', testCommand: 'true' })
  const question = await pending(asked.body.id)
  assert.equal(question.kind, 'question')
  const given = { [question.detail.questions[0].id]: 'Blue' }
  assert.equal((await post(`approvals/${question.id}`, { ...SPOOF, decision: 'accept', revision: question.revision, answers: given })).status, 200)
  const answered = (await ended(asked.body.id)).approvals[0]
  assert.deepEqual([answered.answered_by, answered.answered_account], ['owner', account.owner])

  // A command, allowed for good: the person answers this one, the rule the next one.
  const first = await service.submit('authorship-command-1', { repositoryId, instruction: 'fix the sum', testCommand: 'node --test' })
  const command = await pending(first.body.id)
  assert.equal(command.kind, 'command')
  assert.equal((await post(`approvals/${command.id}`, { decision: 'accept', revision: command.revision, always: true })).status, 200)
  reviewed = await ended(first.body.id)
  assert.equal(reviewed.status, 'succeeded', reviewed.status_reason)
  assert.deepEqual([reviewed.approvals[0].answered_by, reviewed.approvals[0].answered_account], ['owner', account.owner])
  const second = await ended((await service.submit('authorship-command-2', { repositoryId, instruction: 'fix the sum again', testCommand: 'node --test' })).body.id)
  assert.deepEqual([second.approvals[0].answered_by, second.approvals[0].answered_account], ['rule', null])
  const { rows } = await pool.query('SELECT answered_by, answered_account FROM approval ORDER BY answered_at')
  assert.deepEqual(rows, [
    { answered_by: 'owner', answered_account: account.owner },
    { answered_by: 'owner', answered_account: account.owner },
    { answered_by: 'rule', answered_account: null }
  ])
})

test('an approved review names its reviewer', async () => {
  const done = await post(`tasks/${reviewed.id}/review`, { ...SPOOF, verdict: 'approved', headCommit: reviewed.change.head, note: 'read it' })
  assert.equal(done.status, 200, JSON.stringify(done.body))
  const [review] = (await service.task(reviewed.id)).reviews
  assert.deepEqual([review.verdict, review.reviewer_account], ['approved', account.owner])
})

test('a note, an answer to it, a move of the work item and a passed gate name the person', async () => {
  const { body: item } = await post('items', { repositoryId, title: 'Who did it', criteria: [{ body: 'it shows' }] })
  const { body: note } = await post(`items/${item.id}/notes`, { ...SPOOF, kind: 'question', body: 'Which colour?' })
  assert.equal((await post(`notes/${note.id}/accept`, { ...SPOOF, answer: 'Blue' })).status, 200)
  assert.equal((await post(`items/${item.id}/state`, { ...SPOOF, state: 'ready' })).status, 200)

  const { body: workflow } = await post('workflows', { name: 'Gate', definition: { steps: [{ id: 'ship', kind: 'approval' }] } })
  assert.equal((await post(`workflows/${workflow.id}/publish`)).status, 200)
  const { body: run } = await post('runs', { workflowId: workflow.id, workItemId: item.id })
  await until(async () => (await service.call(`/api/runs/${run.id}`)).body.steps.some(s => s.step_id === 'ship' && s.status === 'waiting'), 'the gate', 30000)
  assert.equal((await post(`runs/${run.id}/steps/ship`, { ...SPOOF, approve: true })).status, 200)

  const detail = (await service.call(`/api/items/${item.id}`)).body
  assert.deepEqual(detail.notes.map(n => [n.author_account, n.decided_account]), [[account.owner, account.owner]])
  // Ready by the person; implementing because the person started the run.
  assert.deepEqual(detail.events.map(e => [e.to_state, e.actor_account]), [['ready', account.owner], ['implementing', account.owner]])
  const gate = (await service.call(`/api/runs/${run.id}`)).body.steps.find(s => s.step_id === 'ship')
  assert.deepEqual([gate.status, gate.decided_account], ['passed', account.owner])
})

test('a limit of a computer shows who changed it on the site and that it was changed on the computer', async () => {
  assert.equal((await patch(`devices/${deviceId}/limits`, { ...SPOOF, slots: 2, paused: false })).status, 200)
  const local = await executor.cli('limits', '--slots', '3')
  assert.equal(local.code, 0, local.output)
  const { body } = await history('device', deviceId)
  assert.deepEqual(body.changes.map(c => [c.action, c.actor, c.actor_account, c.actor_device, c.detail.slots]), [
    ['allow_rule_add', 'person', account.owner, null, undefined],
    ['limits', 'person', account.owner, null, 2],
    ['limits', 'computer', null, deviceId, 3]
  ])
  assert.equal(body.changes[0].actor_name, 'Owner')
})

test('a spending limit and a project setting show the account that made each change', async () => {
  const { body: budget } = await post('budgets', { ...SPOOF, scope: 'day', metric: 'usd', amount: 5, perStep: 1 })
  assert.equal((await patch(`budgets/${budget.id}`, { ...SPOOF, amount: 7 })).status, 200)
  const limits = (await history('budget', budget.id)).body.changes
  assert.deepEqual(limits.map(c => [c.action, c.actor_account, c.detail.amount]), [['create', account.owner, 5], ['change', account.owner, 7]])
  // Remove the test spending limit so later authorship tests are not blocked by it.
  assert.equal((await patch(`budgets/${budget.id}`, { remove: true })).status, 200)

  const { body: project } = await post('projects', { name: 'Shared work', color: '#E5484D' })
  assert.equal((await patch(`projects/${project.id}`, { ...SPOOF, settings: { deviceId, agent: 'codex', permission: 'ask' } })).status, 200)
  const settings = (await history('project', project.id)).body.changes
  assert.deepEqual(settings.map(c => [c.action, c.actor_account]), [['create', account.owner], ['change', account.owner]])
  assert.deepEqual(settings[1].detail.settings, { deviceId, agent: 'codex', permission: 'ask' })

  // Another person is the author of their own changes, and does not see the history of this project at all.
  const { body: theirs } = await post('projects', { name: 'Their work', color: '#E5484D' }, bob)
  assert.equal((await patch(`projects/${theirs.id}`, { name: 'Their own work' }, bob)).status, 200)
  assert.deepEqual((await history('project', theirs.id, bob)).body.changes.map(c => c.actor_account), [account.bob, account.bob])
  const refused = await history('project', project.id, bob)
  assert.deepEqual([refused.status, refused.body], [404, { error: 'Unknown project' }])
  assert.equal((await history('nothing', project.id)).status, 400)
})

test('a change whose history cannot be written is not made', async () => {
  const before = (await pool.query('SELECT slots FROM device WHERE id = $1', [deviceId])).rows[0].slots
  await pool.query('ALTER TABLE activity ADD CONSTRAINT refuse_for_test CHECK (false) NOT VALID')
  try {
    // The service answers an unexpected failure with 503 and "try again".
    assert.equal((await patch(`devices/${deviceId}/limits`, { slots: 5 })).status, 503)
    assert.equal((await patch(`projects/${(await pool.query('SELECT id FROM project LIMIT 1')).rows[0].id}`, { name: 'Renamed' })).status, 503)
    assert.equal((await post('budgets', { scope: 'day', metric: 'tokens', amount: 9, perStep: 1 })).status, 503)
  } finally {
    await pool.query('ALTER TABLE activity DROP CONSTRAINT refuse_for_test')
  }
  assert.equal((await pool.query('SELECT slots FROM device WHERE id = $1', [deviceId])).rows[0].slots, before)
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM project WHERE name = 'Renamed'`)).rows[0].n, 0)
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM budget WHERE metric = 'tokens'`)).rows[0].n, 0)
})

test('Sec 6: history distinguishes one-time approval from Always allow, repeat, auto-apply, removal and rollback', async () => {
  // Start with no allow_rules on the computer.
  assert.equal((await patch(`devices/${deviceId}/limits`, { allowRules: [] })).status, 200)
  const beforeHistory = (await history('device', deviceId)).body.changes.length

  // 1. One-time accept: answered_by=owner, answered_account=owner, NO allow_rule_add on device.
  const oneTime = await service.submit('sec6-onetime', { repositoryId, instruction: 'install tool once', testCommand: 'node --test' })
  const q1 = await pending(oneTime.body.id)
  assert.equal((await post(`approvals/${q1.id}`, { decision: 'accept', revision: q1.revision })).status, 200)
  await ended(oneTime.body.id)
  assert.equal((await history('device', deviceId)).body.changes.length, beforeHistory, 'one-time accept adds no rule history')

  // 2. Always allow: records allow_rule_add on device with person author and NO command text.
  const addRule = await service.submit('sec6-always-add', { repositoryId, instruction: 'install tool always', testCommand: 'node --test' })
  const q2 = await pending(addRule.body.id)
  assert.equal((await post(`approvals/${q2.id}`, { decision: 'accept', revision: q2.revision, always: true })).status, 200)
  await ended(addRule.body.id)
  const afterAdd = (await history('device', deviceId)).body.changes.slice(beforeHistory)
  assert.equal(afterAdd.length, 1)
  assert.deepEqual([afterAdd[0].action, afterAdd[0].actor, afterAdd[0].actor_account, afterAdd[0].detail],
    ['allow_rule_add', 'person', account.owner, { kind: 'command', total: 1 }])
  assert.doesNotMatch(JSON.stringify(afterAdd[0].detail), /brew|install|node/i)

  // 3. Auto-applied next run: answered_by=rule, answered_account=null, NO extra device history row.
  const autoRun = await ended((await service.submit('sec6-auto', { repositoryId, instruction: 'install tool auto', testCommand: 'node --test' })).body.id)
  assert.deepEqual([autoRun.approvals[0].answered_by, autoRun.approvals[0].answered_account], ['rule', null])
  assert.equal((await history('device', deviceId)).body.changes.length, beforeHistory + 1)

  // 4. Repeat always:true for an already-present rule (simulated pending approval with same rule): no duplicate change.
  const fakeTask = await service.submit('sec6-repeat-always', { repositoryId, instruction: 'question about colour', testCommand: 'true' })
  const qRepeat = await pending(fakeTask.body.id)
  await pool.query(`UPDATE approval SET kind = 'command', detail = $2 WHERE id = $1`,
    [qRepeat.id, JSON.stringify({ command: 'brew install gh', always: { command: 'brew install' } })])
  assert.equal((await post(`approvals/${qRepeat.id}`, { decision: 'accept', revision: qRepeat.revision, always: true })).status, 200)
  await post(`tasks/${fakeTask.body.id}/cancel`)
  await ended(fakeTask.body.id)
  assert.equal((await history('device', deviceId)).body.changes.length, beforeHistory + 1, 'repeat always must not duplicate allow_rule_add')

  // 5. Removing rules with extra bogus entries in allowRules records actual DB counts (before/after/removed), not input length.
  assert.equal((await patch(`devices/${deviceId}/limits`, {
    allowRules: [{ command: 'bogus1' }, { command: 'bogus2' }, { command: 'bogus3' }]
  })).status, 200)
  const afterRemove = (await history('device', deviceId)).body.changes.at(-1)
  assert.deepEqual(afterRemove.detail.allowRules, { before: 1, after: 0, removed: 1 })
  assert.doesNotMatch(JSON.stringify(afterRemove.detail), /bogus|brew|install/i)

  // 6. Rollback on history write failure: rule is NOT added, approval stays pending, no command appended.
  const rollbackTask = await service.submit('sec6-rollback', { repositoryId, instruction: 'install rollback', testCommand: 'node --test' })
  const qRollback = await pending(rollbackTask.body.id)
  const cmdsBefore = (await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n
  await pool.query('ALTER TABLE activity ADD CONSTRAINT refuse_always_test CHECK (false) NOT VALID')
  try {
    assert.equal((await post(`approvals/${qRollback.id}`, { decision: 'accept', revision: qRollback.revision, always: true })).status, 503)
  } finally {
    await pool.query('ALTER TABLE activity DROP CONSTRAINT refuse_always_test')
  }
  assert.deepEqual((await service.overview()).devices[0].allow_rules, [])
  assert.equal((await pool.query('SELECT status FROM approval WHERE id = $1', [qRollback.id])).rows[0].status, 'pending')
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM command')).rows[0].n, cmdsBefore)
  // Finish the pending task cleanly.
  assert.equal((await post(`approvals/${qRollback.id}`, { decision: 'decline', revision: qRollback.revision })).status, 200)
  await ended(rollbackTask.body.id)
})

test('З3: history of a deleted project is readable by its owner and 404 to everyone else', async () => {
  const { body: proj } = await post('projects', { name: 'Temporary Project' })
  assert.equal((await patch(`projects/${proj.id}`, { name: 'Renamed Project' })).status, 200)
  assert.equal((await service.call(`/api/projects/${proj.id}`, { method: 'DELETE' })).status, 200)

  const ownHist = await history('project', proj.id)
  assert.equal(ownHist.status, 200)
  assert.deepEqual(ownHist.body.changes.map(c => [c.action, c.actor_account]),
    [['create', account.owner], ['change', account.owner], ['remove', account.owner]])
  // Bob gets identical 404 for the deleted project and for a missing project.
  const bobDel = await history('project', proj.id, bob)
  const bobMiss = await history('project', 'prj_missing_z3', bob)
  assert.deepEqual([bobDel.status, bobDel.body], [404, { error: 'Unknown project' }])
  assert.deepEqual(bobDel.body, bobMiss.body)
  // Mutating the deleted project is still 404 even for the owner.
  assert.equal((await patch(`projects/${proj.id}`, { name: 'Zombie' })).status, 404)
})

test('З2, З5 & М2: every person and computer change records its author and history without leaking secrets', async () => {
  // 1. Task creation via site (person) vs MCP (computer), priority, follow-up, say, merge/refresh/ci, cancel (site & MCP).
  const siteTask = await service.submit('z2-site-task', { repositoryId, instruction: 'fix the sum', testCommand: 'node --test' })
  assert.equal(siteTask.status, 201)
  const qSite = await pending(siteTask.body.id)
  assert.equal((await post(`approvals/${qSite.id}`, { decision: 'accept', revision: qSite.revision })).status, 200)
  const siteDone = await ended(siteTask.body.id)
  const siteTaskRow = (await pool.query('SELECT author_account, author_device FROM task WHERE id = $1', [siteTask.body.id])).rows[0]
  assert.deepEqual(siteTaskRow, { author_account: account.owner, author_device: null })
  assert.equal((await post(`tasks/${siteTask.body.id}/priority`, { priority: 'high' })).status, 200)
  assert.equal((await post(`tasks/${siteTask.body.id}/review`, { verdict: 'approved', headCommit: siteDone.change.head, note: 'ok' })).status, 200)
  assert.equal((await post(`tasks/${siteTask.body.id}/merge`, {})).status, 200)
  await ended(siteTask.body.id)
  const mergeMsg = (await pool.query(`SELECT author_account FROM task_message WHERE task_id = $1 AND mode = 'merge'`, [siteTask.body.id])).rows[0]
  assert.equal(mergeMsg.author_account, account.owner)

  const fuTask = await service.submit('z2-fu-task', { repositoryId, instruction: 'amend first', testCommand: 'true' })
  await ended(fuTask.body.id)
  assert.equal((await post(`tasks/${fuTask.body.id}/follow-ups`, { instruction: 'amend second' })).status, 201)
  await ended(fuTask.body.id)
  const fuMsg = (await pool.query(`SELECT author_account FROM task_message WHERE task_id = $1`, [fuTask.body.id])).rows[0]
  assert.equal(fuMsg.author_account, account.owner)

  const sayTask = await service.submit('z2-say-task', { repositoryId, instruction: 'slow say test', testCommand: 'true' })
  await until(async () => (await service.task(sayTask.body.id)).status === 'running', 'say task running', 30000)
  assert.equal((await post(`tasks/${sayTask.body.id}/say`, { text: 'secret-token-should-not-leak' })).status, 200)
  assert.equal((await post(`tasks/${sayTask.body.id}/cancel`)).status, 200)
  await ended(sayTask.body.id)
  const sayHist = (await history('task', sayTask.body.id)).body.changes.map(c => [c.action, c.actor, c.actor_account])
  assert.deepEqual(sayHist, [
    ['create', 'person', account.owner],
    ['say', 'person', account.owner],
    ['cancel', 'person', account.owner]
  ])
  assert.deepEqual((await history('task', siteTask.body.id)).body.changes.map(c => c.action),
    ['create', 'priority', 'review', 'merge'])
  assert.deepEqual((await history('task', fuTask.body.id)).body.changes.map(c => c.action),
    ['create', 'follow_up'])

  // MCP task creation & cancellation record actor=computer with deviceId.
  const mcpChild = spawn(process.execPath, ['executor/cli.mjs', 'mcp'], { cwd: root, env: executor.env })
  const replies = new Map()
  createInterface({ input: mcpChild.stdout }).on('line', l => { const m = JSON.parse(l); replies.set(m.id, m) })
  let mid = 0
  const mcpCall = async (name, args) => {
    const id = ++mid
    mcpChild.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n')
    const { result } = await until(async () => replies.get(id), name)
    return JSON.parse(result.content[0].text)
  }
  try {
    const mcpSub = await mcpCall('nightshift_submit_task',
      { requestId: 'z2-mcp-task-1', repositoryId, instruction: 'slow mcp cancel', testCommand: 'true' })
    const mcpRow = (await pool.query('SELECT author_account, author_device FROM task WHERE id = $1', [mcpSub.id])).rows[0]
    assert.deepEqual(mcpRow, { author_account: null, author_device: deviceId })
    await mcpCall('nightshift_cancel_task', { taskId: mcpSub.id })
    await ended(mcpSub.id)
    assert.deepEqual((await history('task', mcpSub.id)).body.changes.map(c => [c.action, c.actor, c.actor_device]), [
      ['create', 'computer', deviceId],
      ['cancel', 'computer', deviceId]
    ])
  } finally {
    mcpChild.kill()
  }

  // 2. Work item create, PATCH edit, linkTask.
  const { body: wItem } = await post('items', { repositoryId, title: 'Z2 Item', criteria: [{ body: 'old' }] })
  const wCrit = (await service.call(`/api/items/${wItem.id}`)).body.criteria[0].id
  assert.equal((await patch(`items/${wItem.id}`, { title: 'Z2 Item 2', addCriterion: { body: 'new' }, removeCriterion: wCrit })).status, 200)
  assert.equal((await post(`items/${wItem.id}/tasks`, { taskId: fuTask.body.id })).status, 200)
  assert.deepEqual((await history('item', wItem.id)).body.changes.map(c => [c.action, c.actor_account]), [
    ['create', account.owner], ['change', account.owner], ['link_task', account.owner]
  ])

  // 3. Workflow create, PUT draft, publish, unpublish, copy, take library, import, remove.
  const { body: proj } = await post('projects', { name: 'Z2 Project' })
  assert.equal((await service.call(`/api/repositories/${repositoryId}/project`, { method: 'PUT', body: { projectId: proj.id } })).status, 200)
  assert.deepEqual((await history('repository', repositoryId)).body.changes.map(c => [c.action, c.actor]),
    [['add', 'computer'], ['project', 'person']])

  const { body: wf } = await post('workflows', { name: 'Z2 Flow', definition: { steps: [{ id: 'g', kind: 'approval' }] } })
  assert.equal((await service.call(`/api/workflows/${wf.id}`, {
    method: 'PUT', body: { name: 'Z2 Flow v2', definition: { steps: [{ id: 'g', kind: 'approval' }] } }
  })).status, 200)
  assert.equal((await post(`workflows/${wf.id}/publish`)).status, 200)
  const { body: wfCopy } = await post(`workflows/${wf.id}/copy`, { projectId: proj.id })
  assert.equal((await post(`workflows/${wfCopy.id}/library`, {})).status, 200)
  assert.equal((await post(`workflows/${wf.id}/unpublish`, {})).status, 200)
  assert.equal((await service.call(`/api/workflows/${wf.id}`, { method: 'DELETE' })).status, 200)
  assert.deepEqual((await history('workflow', wf.id)).body.changes.map(c => [c.action, c.actor_account]), [
    ['create', account.owner], ['change', account.owner], ['publish', account.owner], ['unpublish', account.owner], ['remove', account.owner]
  ])
  assert.deepEqual((await history('workflow', wfCopy.id)).body.changes.map(c => [c.action, c.actor_account]), [
    ['copy', account.owner], ['take_library', account.owner]
  ])
  const { body: imported } = await post('workflows/import', {
    projectId: proj.id, document: { format: 'nightshift-workflow', version: 1, name: 'Imported', definition: { steps: [{ id: 'g', kind: 'approval' }] } }
  })
  assert.deepEqual((await history('workflow', imported.id)).body.changes.map(c => [c.action, c.actor_account]), [['import', account.owner]])

  // 4. Discovery create, edit (with venue -> venue NOT in detail), notes, passage edit, analysis, revoke, candidates, promote (М2!), file share/revoke/remove, remove.
  const { body: disc } = await post('discoveries', { title: 'Z2 Call', venue: 'zoom' })
  assert.equal((await patch(`discoveries/${disc.id}`, { title: 'Z2 Call 2', venue: 'meet' })).status, 200)
  const { body: src } = await post(`discoveries/${disc.id}/notes`, { title: 'Notes', body: 'Line one' })
  assert.equal((await pool.query('SELECT author_account FROM source WHERE id = $1', [src.id])).rows[0].author_account, account.owner)
  const passId = (await service.call(`/api/discoveries/${disc.id}`)).body.sources[0].passages[0].id
  assert.equal((await patch(`passages/${passId}`, { body: 'Line one corrected', speaker: 'Alice' })).status, 200)
  assert.equal((await pool.query('SELECT edited_account FROM passage WHERE id = $1', [passId])).rows[0].edited_account, account.owner)
  assert.equal((await post(`sources/${src.id}/analyses`, { agent: 'codex', deviceId })).status, 200)

  const { body: ownCand } = await post(`discoveries/${disc.id}/candidates`, { kind: 'decision', body: 'Owner decision', passages: [passId] })
  assert.equal((await pool.query('SELECT author_account FROM candidate WHERE id = $1', [ownCand.id])).rows[0].author_account, account.owner)
  assert.equal((await patch(`candidates/${ownCand.id}`, { status: 'approved' })).status, 200)
  // М2: an agent-proposed decision promoted by the owner must keep work_note.author_account = null!
  const agentCandId = 'cand_agent_m2'
  await pool.query(`INSERT INTO candidate (id, discovery_id, kind, body, status, origin)
    VALUES ($1,$2,'decision','Agent proposed decision','approved','agent')`, [agentCandId, disc.id])
  const { body: promoted } = await post(`discoveries/${disc.id}/promote`, {
    title: 'From Call', repositoryId, candidates: [ownCand.id, agentCandId]
  })
  const promotedNotes = (await pool.query('SELECT body, author_account FROM work_note WHERE work_item_id = $1 ORDER BY created_at', [promoted.id])).rows
  assert.deepEqual(promotedNotes, [
    { body: 'Owner decision', author_account: account.owner },
    { body: 'Agent proposed decision', author_account: null }
  ])
  assert.equal((await post(`sources/${src.id}/revoke`)).status, 200)
  assert.deepEqual((await history('source', src.id)).body.changes.map(c => c.action),
    ['create', 'passage_edit', 'analysis_request', 'revoke'])
  assert.deepEqual((await history('candidate', ownCand.id)).body.changes.map(c => c.action), ['create', 'decide', 'promote'])

  // Public file share: call_share.author_account set, activity recorded WITHOUT secret!
  const fileId = 'file_z2_1'
  await pool.query(`INSERT INTO call_file (id, discovery_id, name, mime, size, body)
    VALUES ($1,$2,'summary.txt','text/plain',2,$3)`, [fileId, disc.id, Buffer.from('hi')])
  const { body: shared } = await post(`discoveries/${disc.id}/files/${fileId}/share`, { days: 3 })
  assert.equal((await pool.query('SELECT author_account FROM call_share WHERE id = $1', [shared.id])).rows[0].author_account, account.owner)
  assert.equal((await service.call(`/api/discoveries/${disc.id}/files/${fileId}/share/${shared.id}`, { method: 'DELETE' })).status, 200)
  assert.equal((await service.call(`/api/discoveries/${disc.id}/files/${fileId}`, { method: 'DELETE' })).status, 200)
  assert.equal((await service.call(`/api/discoveries/${disc.id}`, { method: 'DELETE' })).status, 200)
  const discHist = (await history('discovery', disc.id)).body.changes
  assert.deepEqual(discHist.map(c => c.action), ['create', 'change', 'share_create', 'share_revoke', 'file_remove', 'remove'])
  assert.doesNotMatch(JSON.stringify(discHist), new RegExp(shared.path.slice(3)))
  assert.doesNotMatch(JSON.stringify(discHist.find(c => c.action === 'change').detail), /meet|zoom/i)

  // 5. call_notice answered on site vs on computer (one open notice per device at a time).
  await pool.query(`INSERT INTO call_notice (id, account_id, device_id, apps, state)
    VALUES ('cn_site_1',$1,$2,ARRAY['Zoom'],'asking')`, [account.owner, deviceId])
  const cnSite = await post('call-notices/cn_site_1/answer', { action: 'record' })
  assert.equal(cnSite.status, 200)
  const cnSiteRow = (await pool.query('SELECT answered_on, answered_account FROM call_notice WHERE id = $1', ['cn_site_1'])).rows[0]
  assert.deepEqual(cnSiteRow, { answered_on: 'site', answered_account: account.owner })
  assert.equal((await history('discovery', cnSite.body.discoveryId)).body.changes[0].actor_account, account.owner)
  await pool.query(`UPDATE call_notice SET state = 'ended' WHERE id = 'cn_site_1'`)

  await pool.query(`INSERT INTO call_notice (id, account_id, device_id, apps, state)
    VALUES ('cn_comp_1',$1,$2,ARRAY['Meet'],'asking')`, [account.owner, deviceId])
  const pairing = JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8'))
  const cnComp = await service.call('/api/executor/call-notices/cn_comp_1/answer', {
    method: 'POST', cookie: '', headers: { authorization: `Bearer ${pairing.credential}` }, body: { action: 'record' }
  })
  assert.equal(cnComp.status, 200)
  const cnCompRow = (await pool.query('SELECT answered_on, answered_account FROM call_notice WHERE id = $1', ['cn_comp_1'])).rows[0]
  assert.deepEqual(cnCompRow, { answered_on: 'computer', answered_account: null })
  assert.equal((await history('discovery', cnComp.body.discoveryId)).body.changes[0].actor_device, deviceId)
  await pool.query(`UPDATE call_notice SET state = 'ended' WHERE id = 'cn_comp_1'`)

  // 6. Budget remove, expense create/change/remove, subscription create/correct/remove, rate create.
  const { body: bRem } = await post('budgets', { scope: 'day', metric: 'requests', amount: 10, perStep: 1 })
  assert.equal((await patch(`budgets/${bRem.id}`, { remove: true })).status, 200)
  assert.deepEqual((await history('budget', bRem.id)).body.changes.map(c => c.action), ['create', 'remove'])

  assert.equal((await post('expenses', { period: '2026-12', name: 'Server', usd: 15 })).status, 201)
  const expId = (await pool.query(`SELECT id FROM expense WHERE name = 'Server'`)).rows[0].id
  assert.equal((await patch(`expenses/${expId}`, { shares: [{ project: 'sum', usd: 10 }] })).status, 200)
  assert.equal((await patch(`expenses/${expId}`, { remove: true })).status, 200)
  assert.deepEqual((await history('expense', expId)).body.changes.map(c => [c.action, c.actor_account]), [
    ['create', account.owner], ['change', account.owner], ['remove', account.owner]
  ])

  const { body: sub } = await post('subscriptions', { name: 'Max', provider: 'anthropic', monthlyUsd: 100 })
  assert.equal((await post(`subscriptions/${sub.id}/corrections`, { period: '2026-12', outsidePercent: 25 })).status, 200)
  assert.equal((await service.call(`/api/subscriptions/${sub.id}`, { method: 'DELETE' })).status, 200)
  assert.deepEqual((await history('subscription', sub.id)).body.changes.map(c => [c.action, c.actor_account]), [
    ['create', account.owner], ['correction', account.owner], ['remove', account.owner]
  ])

  const { body: rate } = await post('rates', { provider: 'OpenAI', model: 'gpt-z2', input: 1, output: 2, effectiveFrom: '2026-12-01', source: 'manual' })
  assert.deepEqual((await history('rate', rate.id)).body.changes.map(c => [c.action, c.actor_account]), [['create', account.owner]])

  // 7. Voice open, end, discard (and reading discarded voice history).
  await pool.query(`UPDATE device SET connected_until = now() + interval '1 hour', stats = '{"voice":{"ready":true}}' WHERE id = $1`, [deviceId])
  const { body: vox } = await post(`computers/${deviceId}/voice`, { mime: 'audio/webm' })
  await fetch(`${service.url}/api/voice/${vox.id}/chunks/0`, {
    method: 'PUT', headers: { cookie: service.cookie, 'content-type': 'application/octet-stream' }, body: Buffer.from('abc')
  })
  assert.equal((await post(`voice/${vox.id}/end`, { total: 1 })).status, 200)
  assert.equal((await service.call(`/api/voice/${vox.id}`, { method: 'DELETE' })).status, 200)
  assert.deepEqual((await history('voice', vox.id)).body.changes.map(c => [c.action, c.actor_account]), [
    ['open', account.owner], ['end', account.owner], ['discard', account.owner]
  ])

  // 8. Refresh, CI, repository-request, dismiss agents, executor repo remove, device revoke & additional atomicity rollbacks.
  const rfTask = await service.submit('z2-refresh-task', { repositoryId, instruction: 'amend refresh', testCommand: 'true' })
  await ended(rfTask.body.id)
  // Inspect who queued each operation before any executor can dispatch it or replace the simulated branch head.
  await executor.stop()
  try {
    await until(async () => !(await service.overview()).devices.find(d => d.id === deviceId).online, 'the executor to disconnect')
    await pool.query(`UPDATE repository SET head_commit = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      ci = '{"repository":"o/r","required":["test"],"rerun":true}'::jsonb WHERE id = $1`, [repositoryId])
    const ci = await post(`tasks/${rfTask.body.id}/ci`, { rerun: true })
    assert.equal(ci.status, 200, JSON.stringify(ci.body))
    await pool.query(`UPDATE task SET status = 'succeeded' WHERE id = $1`, [rfTask.body.id])
    const refreshed = await post(`tasks/${rfTask.body.id}/refresh`, {})
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body))
    await pool.query(`UPDATE task SET status = 'cancelled' WHERE id = $1`, [rfTask.body.id])
    await pool.query(`UPDATE repository SET ci = NULL WHERE id = $1`, [repositoryId])
  } finally {
    executor.start()
  }
  assert.deepEqual((await history('task', rfTask.body.id)).body.changes.map(c => c.action), ['create', 'ci', 'refresh'])
  const ciRefreshMsgs = (await pool.query(`SELECT mode, author_account FROM task_message WHERE task_id = $1 ORDER BY created_at`, [rfTask.body.id])).rows
  assert.deepEqual(ciRefreshMsgs, [{ mode: 'ci', author_account: account.owner }, { mode: 'refresh', author_account: account.owner }])

  assert.equal((await post('repository-requests', { deviceId, kind: 'create', name: 'z2-new-repo', projectId: proj.id })).status, 201)
  assert.ok((await history('device', deviceId)).body.changes.some(c => c.action === 'repository_request' && c.actor_account === account.owner))

  // Concierge dismiss (single & all) + spare device revoke & executor repo remove.
  const spare = new Executor()
  const spareRepo = fixtureRepository()
  try {
    const { body: { code } } = await post('pairing-codes')
    await spare.cli('pair', service.url, code)
    await spare.cli('repo', 'add', spareRepo.directory)
    const sparePair = JSON.parse(readFileSync(join(spare.home, 'pairing.json'), 'utf8'))
    const { rows: [sRepo] } = await pool.query(`SELECT id FROM repository WHERE device_id = $1 AND kind = 'git'`, [sparePair.deviceId])
    await spare.cli('repo', 'remove', spareRepo.directory)
    assert.deepEqual((await history('repository', sRepo.id)).body.changes.map(c => [c.action, c.actor, c.actor_device]), [
      ['add', 'computer', sparePair.deviceId], ['remove', 'computer', sparePair.deviceId]
    ])
    assert.equal((await post(`devices/${sparePair.deviceId}/revoke`)).status, 200)
    assert.ok((await history('device', sparePair.deviceId)).body.changes.some(c => c.action === 'revoke' && c.actor_account === account.owner))
  } finally {
    spare.remove()
    spareRepo.remove()
  }

  // Atomicity rollbacks on newly covered mutations (item edit, workflow edit, share, expense change).
  const { body: atomicItem } = await post('items', { repositoryId, title: 'Atomic Keep' })
  const { body: atomicWf } = await post('workflows', { name: 'Atomic WF', definition: { steps: [{ id: 'g', kind: 'approval' }] } })
  const { body: atomicDisc } = await post('discoveries', { title: 'Atomic Call' })
  await pool.query(`INSERT INTO call_file (id, discovery_id, name, mime, size, body)
    VALUES ('file_atomic_1', $1, 'a.txt', 'text/plain', 1, $2)`, [atomicDisc.id, Buffer.from('a')])
  assert.equal((await post('expenses', { period: '2026-12', name: 'Atomic Exp', usd: 12 })).status, 201)
  const atomicExpId = (await pool.query(`SELECT id FROM expense WHERE name = 'Atomic Exp'`)).rows[0].id

  await pool.query('ALTER TABLE activity ADD CONSTRAINT refuse_z2_atomic CHECK (false) NOT VALID')
  try {
    assert.equal((await patch(`items/${atomicItem.id}`, { title: 'Should Rollback' })).status, 503)
    assert.equal((await service.call(`/api/workflows/${atomicWf.id}`, {
      method: 'PUT', body: { name: 'Should Rollback', definition: { steps: [{ id: 'g', kind: 'approval' }] } }
    })).status, 503)
    assert.equal((await post(`discoveries/${atomicDisc.id}/files/file_atomic_1/share`, { days: 2 })).status, 503)
    assert.equal((await patch(`expenses/${atomicExpId}`, { remove: true })).status, 503)
  } finally {
    await pool.query('ALTER TABLE activity DROP CONSTRAINT refuse_z2_atomic')
  }
  assert.equal((await service.call(`/api/items/${atomicItem.id}`)).body.title, 'Atomic Keep')
  assert.equal((await service.call(`/api/workflows/${atomicWf.id}`)).body.name, 'Atomic WF')
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM call_share WHERE file_id = 'file_atomic_1'`)).rows[0].n, 0)
  assert.equal((await pool.query('SELECT removed_at FROM expense WHERE id = $1', [atomicExpId])).rows[0].removed_at, null)
})

test('upgrading a populated 027 database to 028 preserves pre-028 rows with NULL authors and enables new authorship', async () => {
  const url = await createDatabase('ns_upgrade_027_028')
  const upPool = createPool(url)
  const all = await loadMigrations()
  const through27 = all.filter(m => m.version <= 27)
  let upService
  try {
    await migrate(upPool, through27)
    // Populate representative pre-028 records with no author columns.
    await upPool.query(`INSERT INTO account (id, name, email, password_hash) VALUES ('acc_old_a', 'Alice Old', 'old-a@example.test', 'x'), ('acc_old_b', 'Bob Old', 'old-b@example.test', 'x')`)
    await upPool.query(`INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES ('dev_old', 'Old Mac', 'darwin', 'h_old', 'acc_old_a')`)
    await upPool.query(`INSERT INTO repository (id, device_id, name, path, default_branch) VALUES ('repo_old', 'dev_old', 'sum', '/old', 'main')`)
    await upPool.query(`INSERT INTO project (id, account_id, name, color) VALUES ('prj_old', 'acc_old_a', 'Old Project', '#E5484D')`)
    await upPool.query(`INSERT INTO task (id, account_id, request_key, request_hash, repository_id, instruction, status, generation)
      VALUES ('task_old', 'acc_old_a', 'k_old', 'h', 'repo_old', 'old task', 'succeeded', 1)`)
    await upPool.query(`INSERT INTO attempt (id, task_id, device_id, generation, lease_expires_at) VALUES ('att_old', 'task_old', 'dev_old', 1, now() + interval '1 day')`)
    await upPool.query(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail, status, decision, answered_by)
      VALUES ('appr_old', 'att_old', 'q1', 1, 'command', '{}', 'answered', 'accept', 'owner')`)
    await upPool.query(`INSERT INTO review (id, task_id, attempt_id, head_commit, base_commit, verdict, note, risk)
      VALUES ('rev_old', 'task_old', 'att_old', 'aaa', 'bbb', 'approved', 'ok', '{}')`)
    await upPool.query(`INSERT INTO work_item (id, account_id, repository_id, kind, title) VALUES ('item_old', 'acc_old_a', 'repo_old', 'feature', 'Old Item')`)
    await upPool.query(`INSERT INTO work_note (id, work_item_id, kind, body, status) VALUES ('note_old', 'item_old', 'note', 'old note', 'open')`)
    await upPool.query(`INSERT INTO work_event (work_item_id, from_state, to_state) VALUES ('item_old', 'draft', 'ready')`)
    await upPool.query(`INSERT INTO workflow (id, account_id, name, draft) VALUES ('wf_old', 'acc_old_a', 'Old Flow', '{"steps":[]}')`)
    await upPool.query(`INSERT INTO workflow_version (id, workflow_id, number, definition) VALUES ('wfv_old', 'wf_old', 1, '{"steps":[]}')`)
    await upPool.query(`INSERT INTO run (id, account_id, request_key, version_id, work_item_id, repository_id, status)
      VALUES ('run_old', 'acc_old_a', 'rk_old', 'wfv_old', 'item_old', 'repo_old', 'succeeded')`)
    await upPool.query(`INSERT INTO run_step (run_id, step_id, iteration, status) VALUES ('run_old', 'gate', 1, 'passed')`)

    // Upgrade to 028.
    await migrate(upPool, all)
    assert.equal((await upPool.query('SELECT answered_account FROM approval WHERE id = $1', ['appr_old'])).rows[0].answered_account, null)
    assert.equal((await upPool.query('SELECT reviewer_account FROM review WHERE id = $1', ['rev_old'])).rows[0].reviewer_account, null)
    assert.deepEqual((await upPool.query('SELECT author_account, decided_account FROM work_note WHERE id = $1', ['note_old'])).rows[0],
      { author_account: null, decided_account: null })
    assert.equal((await upPool.query('SELECT actor_account FROM work_event WHERE work_item_id = $1', ['item_old'])).rows[0].actor_account, null)
    assert.equal((await upPool.query('SELECT decided_account FROM run_step WHERE run_id = $1', ['run_old'])).rows[0].decided_account, null)
    assert.equal((await upPool.query('SELECT count(*)::int AS n FROM activity')).rows[0].n, 0)

    // Boot Service on the upgraded DB, make new changes, verify owner reads and foreign gets 404.
    upService = new Service(url)
    await upService.start()
    const { openSession } = await import('../server/accounts.mjs')
    const tokA = await openSession(upPool, 'acc_old_a', 'Test')
    const tokB = await openSession(upPool, 'acc_old_b', 'Test')
    const cA = `ns_session=${tokA}`
    const cB = `ns_session=${tokB}`
    assert.equal((await upService.call('/api/projects/prj_old', { method: 'PATCH', cookie: cA, body: { name: 'Upgraded Project' } })).status, 200)
    const ownHist = await upService.call('/api/activity?subject=project&id=prj_old', { cookie: cA })
    assert.equal(ownHist.status, 200)
    assert.deepEqual(ownHist.body.changes.map(c => [c.action, c.actor_account]), [['change', 'acc_old_a']])
    const foreignHist = await upService.call('/api/activity?subject=project&id=prj_old', { cookie: cB })
    const missingHist = await upService.call('/api/activity?subject=project&id=prj_missing', { cookie: cB })
    assert.deepEqual([foreignHist.status, foreignHist.body], [404, { error: 'Unknown project' }])
    assert.deepEqual(foreignHist.body, missingHist.body)
  } finally {
    await upService?.stop()
    await upPool.end()
  }
})

test('nothing secret is kept in the history', async () => {
  const { rows } = await pool.query('SELECT detail::text AS detail FROM activity')
  assert.ok(rows.length >= 20)
  for (const { detail } of rows) assert.doesNotMatch(detail, /password|secret|credential|token|cookie|spoofed|brew|install/i)
})
