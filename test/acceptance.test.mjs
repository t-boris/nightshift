// The local MVP exercise (docs/backlog.md#mvp-acceptance) with a stand-in for Codex.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId

const pending = task => task.approvals.find(a => a.status === 'pending')
const waitFor = (id, check, what) => until(async () => {
  const task = await service.task(id)
  return check(task) && task
}, what)
const partialWork = id => waitFor(id, task => {
  const attempt = task.attempts[0]
  // A turn is registered before the stand-in writes any work to recover.
  return attempt?.turn_id && existsSync(join(executor.home, 'worktrees', attempt.id, 'partial.txt'))
}, 'the stand-in to save partial work')
const launch = async (key, instruction, extra = {}) => {
  const { body } = await service.submit(key, { repositoryId, instruction, testCommand: 'node --test', ...extra })
  return body.id
}

before(async () => {
  service = new Service(await createDatabase('ns_acceptance'), { leaseSeconds: 8 })
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  writeFileSync(join(repository.directory, 'notes.txt'), 'uncommitted owner work\n')
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

test('a setup secret works once and a browser without the session can do nothing', async () => {
  const secret = await service.signIn()
  assert.equal((await service.call('/api/session', { method: 'POST', body: { secret } })).status, 401)
  assert.equal((await service.call('/api/overview', { cookie: '' })).status, 401)
  const stranger = await service.call('/api/tasks', {
    method: 'POST', cookie: '', body: {}, headers: { 'idempotency-key': 'stranger-key-1' }
  })
  assert.equal(stranger.status, 401)
})

test('pairing uses an expiring single-use code and one computer pairs with one site', async () => {
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const paired = await executor.cli('pair', service.url, code, '--name', 'Test computer')
  assert.equal(paired.code, 0, paired.output)
  const replay = await service.call('/api/executor/pair', { method: 'POST', cookie: '', body: { code, name: 'x' } })
  assert.equal(replay.status, 401)
  const { body: second } = await service.call('/api/pairing-codes', { method: 'POST' })
  const elsewhere = await executor.cli('pair', 'http://localhost:1', second.code)
  assert.match(elsewhere.output, /paired with/)
  const plaintext = await new Executor().cli('pair', 'http://example.com', 'ABCD2345')
  assert.match(plaintext.output, /Refusing plaintext/)
  const added = await executor.cli('repo', 'add', repository.directory)
  assert.equal(added.code, 0, added.output)
  repositoryId = (await service.overview()).repositories[0].id
})

let first

test('with the executor stopped one request yields one waiting task and no model turn', async () => {
  const body = { repositoryId, instruction: 'fix the sum', testCommand: 'node --test' }
  const one = await service.submit('request-key-0001', body)
  const two = await service.submit('request-key-0001', body)
  assert.equal(one.status, 201)
  assert.equal(two.status, 200)
  assert.equal(two.body.id, one.body.id)
  assert.equal((await service.submit('request-key-0001', { ...body, instruction: 'other' })).status, 409)
  assert.equal((await service.task(one.body.id)).number, '1')
  await service.stop()
  await service.start()
  const view = await service.overview()
  assert.equal(view.tasks.length, 1)
  assert.equal(view.tasks[0].status, 'waiting')
  assert.equal(executor.turns(), 0)
  first = one.body.id
})

test('the run survives a service restart, asks once and returns a verified change', async () => {
  executor.start()
  const asked = await waitFor(first, pending, 'an approval')
  const approval = pending(asked)

  await service.stop()
  await service.start()
  await until(async () => (await service.overview()).devices[0].online, 'reconnect')

  const answer = (decision, revision = approval.revision) =>
    service.call(`/api/approvals/${approval.id}`, { method: 'POST', body: { decision, revision } })
  assert.equal((await answer('accept', 99)).status, 409)
  assert.equal((await answer('accept')).status, 200)
  assert.equal((await answer('accept')).body.repeated, true)
  assert.equal((await answer('decline')).status, 409)

  const done = await waitFor(first, t => t.status === 'succeeded', 'success')
  const { result } = done.attempts[0]
  assert.equal(done.attempts.length, 1)
  assert.equal(executor.turns(), 1)
  assert.equal(result.test.command, 'node --test')
  assert.equal(result.test.exitCode, 0)
  assert.deepEqual(result.files, [{ status: 'M', path: 'sum.mjs' }])
  assert.match(result.diff, /\+export const sum = \(a, b\) => a \+ b/)
  assert.equal(repository.git('rev-parse', result.branch), result.headCommit)
  assert.equal(done.approvals[0].applied, true)

  // The owner's checkout, branch and uncommitted file are untouched.
  assert.equal(repository.git('rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.equal(repository.git('rev-parse', 'HEAD'), result.baseCommit)
  assert.equal(repository.git('status', '--porcelain'), '?? notes.txt')
  assert.match(readFileSync(join(repository.directory, 'sum.mjs'), 'utf8'), /a - b/)
  assert(!done.events.some(e => e.disposition === 'stale'))
})

test('a declined command leaves a failed test as the outcome', async () => {
  const id = await launch('request-key-0002', 'fix but declined')
  assert.equal((await service.task(id)).number, '2')
  const approval = pending(await waitFor(id, pending, 'an approval'))
  await service.call(`/api/approvals/${approval.id}`, { method: 'POST', body: { decision: 'decline', revision: 1 } })
  const done = await waitFor(id, t => t.status === 'failed', 'failure')
  assert.equal(done.attempts[0].result.test.exitCode, 1)
  assert.match(done.status_reason, /exited with code 1/)
})

test('cancel stops the run and keeps the changes on its branch', async () => {
  const id = await launch('request-key-0003', 'slow work')
  await partialWork(id)
  assert.equal((await service.call(`/api/tasks/${id}/cancel`, { method: 'POST' })).body.status, 'cancelling')
  const done = await waitFor(id, t => t.status === 'cancelled', 'cancellation')
  const { result } = done.attempts[0]
  assert.deepEqual(result.files, [{ status: 'A', path: 'partial.txt' }])
  assert(existsSync(join(result.worktree, 'partial.txt')))
})

test('a waiting task is cancelled immediately', async () => {
  await executor.stop()
  const turns = executor.turns()
  const id = await launch('request-key-0004', 'fix later')
  assert.equal((await service.call(`/api/tasks/${id}/cancel`, { method: 'POST' })).body.status, 'cancelled')
  executor.start()
  await until(async () => (await service.overview()).devices[0].online, 'reconnect')
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(executor.turns(), turns)
})

test('a killed executor does not launch the same invocation again', async () => {
  const turns = executor.turns()
  const id = await launch('request-key-0005', 'slow and killed')
  await partialWork(id)
  await executor.stop('SIGKILL')
  executor.start()
  const done = await waitFor(id, t => t.status === 'interrupted' && t.attempts[0].result, 'recovery')
  assert.match(done.status_reason, /restarted/)
  assert.equal(executor.turns(), turns + 1)
  assert.deepEqual(done.attempts[0].result.files, [{ status: 'A', path: 'partial.txt' }])
})

test('an expired lease stops the run and the old attempt cannot advance the task', async () => {
  const turns = executor.turns()
  const id = await launch('request-key-0006', 'slow outage')
  await partialWork(id)
  await service.stop()
  await new Promise(resolve => setTimeout(resolve, 10000))
  const restart = Date.now()
  await service.start()
  // A reconnect may sleep for 15 s × 1.5. Wait for a fresh heartbeat before timing the report.
  await until(async () => {
    const { computer } = await service.task(id)
    return computer.online && Date.parse(computer.last_seen_at) >= restart
  }, 'the executor to reconnect after lease expiry', 30000)
  const done = await waitFor(id, t => t.status === 'interrupted' && t.attempts[0].result, 'the late report')
  assert.equal(done.attempts.length, 1)
  const late = await service.app.pool.query("SELECT disposition FROM event WHERE attempt_id = $1 AND kind = 'finished'", [done.attempts[0].id])
  assert.deepEqual(late.rows, [{ disposition: 'stale' }])
  assert.equal(done.attempts[0].state, 'expired')
  assert.equal(done.attempts[0].result.status, 'interrupted')
  assert.equal(executor.turns(), turns + 1)
})

test('revocation stops the executor and refuses further work', async () => {
  const id = await launch('request-key-0007', 'slow revoked')
  await waitFor(id, t => t.attempts[0]?.turn_id, 'the turn')
  const device = (await service.overview()).devices[0]
  assert.equal((await service.call(`/api/devices/${device.id}/revoke`, { method: 'POST' })).status, 200)
  assert.equal(await executor.exited, 0)
  executor.child = null
  assert.match(executor.output, /revoked/)
  assert.equal((await service.task(id)).status, 'interrupted')
  assert.equal((await service.submit('request-key-0008', { repositoryId, instruction: 'x', testCommand: 'true' })).status, 400)
  const restart = await executor.cli('start')
  assert.match(restart.output, /revoked/)
})

test('remote names, foreign origins and anonymous sockets are refused', async () => {
  const { request } = await import('node:http')
  const status = (path, headers) => new Promise((resolve, reject) => {
    const call = request({ host: '127.0.0.1', port: service.port, path, headers }, r => { r.resume(); resolve(r.statusCode) })
    call.on('upgrade', (r, socket) => { socket.destroy(); resolve(101) })
    call.on('error', reject)
    call.end()
  })
  assert.equal(await status('/', { host: 'evil.example' }), 403)
  const foreign = await service.call('/api/pairing-codes', { method: 'POST', headers: { origin: 'http://evil.example' } })
  assert.equal(foreign.status, 403)
  const upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' }
  assert.equal(await status('/api/executor/ws', upgrade), 401)
})
