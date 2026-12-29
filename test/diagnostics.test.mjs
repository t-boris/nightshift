// A stalled computer and a database outage are told apart, named and recovered without running work twice (F77).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, databaseUrl
let keys = 0
const logged = []
const post = (path, body) => service.call(`/api/${path}`,
  { method: 'POST', body, headers: { 'idempotency-key': `health-key-${++keys}` } })
const health = async () => (await service.call('/api/diagnostics')).body
const stalled = kind => until(async () => (await health()).stalled.find(s => s.kind === kind), kind, 40000)
const launches = () => readFileSync(executor.log, 'utf8').trim().split('\n').length

before(async () => {
  databaseUrl = await createDatabase('ns_health')
  service = new Service(databaseUrl, { leaseSeconds: 3, log: line => logged.push(line) })
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

test('a stalled computer is named with what waits on it, and recovers without a second launch', async () => {
  assert.deepEqual((await health()).stalled, [])
  const id = (await post('tasks', { repositoryId, instruction: 'make sum add', testCommand: 'node --test' })).body.id
  await until(async () => (await service.task(id)).approvals.some(a => a.status === 'pending'), 'a question')
  const launched = launches()
  executor.child.kill('SIGSTOP')
  try {
    const missed = await stalled('lease_missed')
    assert.match(missed.id, /^att_/)
    assert.match(missed.step, /Start NightShift/)
    const offline = await stalled('computer_offline')
    assert.ok(offline.summary && offline.step)
    assert.doesNotMatch(JSON.stringify(await health()), /make sum add/, 'no instructions in diagnostics')
  } finally {
    executor.child.kill('SIGCONT')
  }
  await until(async () => (await health()).computers[0].online, 'the computer', 40000)
  await until(async () => (await service.task(id)).attempts[0].result, 'its late report', 40000)
  assert.equal(launches(), launched)
  assert.equal((await service.task(id)).attempts.length, 1)
})

test('during a database outage nothing is assigned, the error has a reference and cursors resume', async () => {
  const before = (await health()).computers[0]
  const admin = new pg.Client({ connectionString: process.env.NIGHTSHIFT_TEST_DATABASE_URL })
  await admin.connect()
  try {
    await admin.query('ALTER DATABASE ns_health ALLOW_CONNECTIONS false')
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'ns_health'")
    const refused = await service.call('/api/diagnostics')
    assert.equal(refused.status, 503)
    assert.match(refused.body.correlationId, /^[0-9a-f-]{36}$/)
    assert.ok(logged.some(line => line.includes(refused.body.correlationId)))
    assert.ok(!logged.some(line => /ns_session|password|make sum add/.test(line)))
    assert.equal((await service.call('/api/health')).status, 503)
  } finally {
    await admin.query('ALTER DATABASE ns_health ALLOW_CONNECTIONS true')
    await admin.end()
  }
  await until(async () => (await service.call('/api/health')).status === 200, 'the database')
  const after = (await health()).computers[0]
  assert.equal(after.commandsSent, before.commandsSent, 'no command was added during the outage')
  assert.ok(after.eventsApplied >= before.eventsApplied)
})

test('another account sees none of it', async () => {
  const invitation = (await post('invitations', {})).body
  const other = await service.call('/api/register', {
    method: 'POST',
    cookie: '',
    body: { email: 'other@example.test', password: 'other-password-1', name: 'Other', invitation: invitation.code }
  })
  assert.equal(other.status, 201, JSON.stringify(other.body))
  const cookie = other.headers.get('set-cookie').split(';')[0]
  const seen = (await service.call('/api/diagnostics', { cookie })).body
  assert.deepEqual([seen.stalled, seen.computers, seen.queue.waiting], [[], [], 0])
})
