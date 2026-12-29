// Back up, lose everything written afterwards, restore into an empty database and carry on (F10).
// The unfinished task is not run again by itself, and the computer, which is ahead of the backup, keeps working.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, directory, database
let keys = 0
const post = (path, body) => service.call(`/api/${path}`,
  { method: 'POST', body, headers: { 'idempotency-key': `recovery-key-${++keys}` } })
const submit = async instruction =>
  (await post('tasks', { repositoryId, instruction, testCommand: 'node --test' })).body.id
const asks = id => until(async () => (await service.task(id)).approvals.find(a => a.status === 'pending'), 'a question')
const finish = id => until(async () => {
  const task = await service.task(id)
  const question = task.approvals.find(a => a.status === 'pending')
  if (question) await post(`approvals/${question.id}`, { decision: 'accept', revision: question.revision })
  return ['succeeded', 'failed'].includes(task.status) && task
}, 'the end', 40000)
const launches = () => readFileSync(executor.log, 'utf8').trim().split('\n').length
const backup = (url, ...args) => spawnSync(process.execPath, ['scripts/backup.mjs', ...args],
  { cwd: root, encoding: 'utf8', env: { ...process.env, DATABASE_URL: url } })

before(async () => {
  database = await createDatabase('ns_recovery')
  service = new Service(database)
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  directory = mkdtempSync(join(tmpdir(), 'ns-backup-'))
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
  rmSync(directory, { recursive: true, force: true })
})

test('a restored copy keeps the unfinished task, pauses the computer and runs nothing twice', async () => {
  const done = await submit('make sum add')
  await finish(done)
  const open = await submit('change the sum again')
  await asks(open)
  const file = join(directory, 'records.dump')
  const saved = backup(database, 'save', file)
  assert.equal(saved.status, 0, saved.stderr)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.notEqual(backup(database, 'restore', file).status, 0, 'records are never overwritten')

  // Work the backup does not know about moves the computer's cursors past it.
  await finish(open)
  await finish(await submit('one more change'))
  const launched = launches()

  await service.stop()
  const empty = await createDatabase('ns_recovery_copy')
  const restored = backup(empty, 'restore', file)
  assert.equal(restored.status, 0, restored.stderr)
  assert.match(restored.stdout, /1 unfinished attempt/)
  service.databaseUrl = empty
  await service.start()
  assert.equal((await service.call('/api/overview')).status, 401, 'sessions do not come back')
  await service.signIn()

  const task = await service.task(open)
  assert.equal(task.status, 'interrupted')
  assert.match(task.status_reason, /Restored from a backup/)
  assert.equal(task.attempts.length, 1)
  assert.equal(task.approvals.filter(a => a.status === 'pending').length, 0)
  assert.equal((await service.task(done)).status, 'succeeded')
  const [computer] = (await service.overview()).devices
  assert.equal(computer.paused, true)

  await until(async () => (await service.overview()).devices[0].online, 'the computer')
  const waiting = await submit('after the restore')
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal((await service.task(waiting)).status, 'waiting', 'nothing starts while paused')
  assert.equal(launches(), launched, 'nothing was launched again')

  assert.equal((await service.call(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body: { paused: false } })).status, 200)
  const after = await finish(waiting)
  assert.equal(after.status, 'succeeded', after.status_reason)
  assert.equal(launches(), launched + 1)
})
