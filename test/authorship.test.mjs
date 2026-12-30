// Who did it (F86). An answer, a review, a gate, a note, a move of a work item, a limit and a setting keep the account
// of the person who made it, taken from the session and never from the request. A project manager and a rule of "Always
// allow" have no account, and a change made on a computer names the computer. A change and its history are one.
// The agent is a stand-in; Git, the executor, the service and PostgreSQL are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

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

test('nothing secret is kept in the history', async () => {
  const { rows } = await pool.query('SELECT detail::text AS detail FROM activity')
  assert.ok(rows.length >= 8)
  for (const { detail } of rows) assert.doesNotMatch(detail, /password|secret|credential|token|cookie|spoofed/i)
})
