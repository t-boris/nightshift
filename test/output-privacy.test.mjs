import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { before, after } from 'node:test'
import { ingestEvents } from '../server/channel.mjs'
import { expireOutput } from '../server/output-privacy.mjs'
import { Executor, Service, createDatabase, fixtureRepository, until } from './helpers.mjs'

const envSecret = 'fixture-env-token-9541'
const fileSecret = 'fixture-marked-file-1856'
let service, executor, repo, device, repository, project
const secretFile = '.synthetic-private'

before(async () => {
  service = new Service(await createDatabase('ns_output_privacy'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_FIXTURE_TOKEN = envSecret
  repo = fixtureRepository()
  writeFileSync(join(repo.directory, secretFile), 'PASSWORD=' + fileSecret + '\n')
  repo.git('add', secretFile)
  repo.git('-c', 'user.name=T', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', 'commit', '-m', 'synthetic fixture')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repo.directory)).code, 0)
  const overview = await service.overview()
  device = overview.devices[0].id
  repository = overview.repositories[0].id
  const created = await service.call('/api/projects', { method: 'POST', body: { name: 'Private project' } })
  project = created.body.id
  assert.equal((await service.call('/api/repositories/' + repository + '/project',
    { method: 'PUT', body: { projectId: project } })).status, 200)
  assert.equal((await service.call('/api/projects/' + project + '/output-policy',
    { method: 'PATCH', body: { days: 1, secretFiles: [secretFile] } })).status, 200)
  executor.start()
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

const poll = (id, select, what) => until(async () => select(await service.task(id)), what, 30000)

async function runTask (key) {
  const command = 'node -e \'console.log(process.env.NIGHTSHIFT_FIXTURE_TOKEN); ' +
    'console.log(require("node:fs").readFileSync(".synthetic-private","utf8")); console.log("public fixture output")\''
  const answer = await service.submit(key, { repositoryId: repository, instruction: 'privacy fixture change [usage 1000000]', testCommand: command })
  assert.equal(answer.status, 201)
  const id = answer.body.id
  const approval = await poll(id, task => task.approvals.find(row => row.status === 'pending'), 'the fixture approval')
  assert.equal((await service.call('/api/approvals/' + approval.id, {
    method: 'POST', body: { decision: 'accept', revision: approval.revision }
  })).status, 200)
  return poll(id, task => task.status === 'succeeded' && task, 'the completed task')
}

test('marked output is redacted before the service stores it, then expired or erased without recreating it on replay', async () => {
  const old = await runTask('privacy-task-old')
  const fresh = await runTask('privacy-task-fresh')
  const result = fresh.attempts[0].result
  assert.match(result.test.output, /\[removed on the computer\]/)
  assert.match(result.test.output, /public fixture output/)
  assert.match(result.diff, /a \+ b/)
  assert.ok(fresh.attempts[0].cost.usd > 0)
  for (const secret of [envSecret, fileSecret]) assert.ok(!JSON.stringify(fresh).includes(secret))
  const output = id => service.call('/api/tasks/' + id + '/output')
  assert.match(JSON.stringify((await output(fresh.id)).body), /removed on the computer/)
  const before = await service.app.pool.query(
    'SELECT body FROM event WHERE attempt_id = $1 AND kind = $2', [fresh.attempts[0].id, 'test_finished'])
  for (const secret of [envSecret, fileSecret]) assert.ok(!JSON.stringify(before.rows).includes(secret))

  await service.app.pool.query("UPDATE event SET received_at = now() - interval '2 days' WHERE attempt_id = $1", [old.attempts[0].id])
  await service.app.pool.query("UPDATE attempt SET finished_at = now() - interval '2 days' WHERE id = $1", [old.attempts[0].id])
  await expireOutput(service.app.pool)
  const expired = await service.task(old.id)
  assert.equal(expired.attempts[0].result.test.output, undefined)
  assert.equal(expired.attempts[0].result.diff, old.attempts[0].result.diff)
  assert.deepEqual(expired.attempts[0].cost, old.attempts[0].cost)
  assert.equal((await output(old.id)).body.outputs.length, 0)
  assert.ok((await output(fresh.id)).body.outputs.length > 0)

  assert.equal((await service.call('/api/tasks/' + fresh.id + '/output', { method: 'DELETE', cookie: '' })).status, 401)
  assert.equal((await service.call('/api/tasks/' + fresh.id + '/output', { method: 'DELETE' })).status, 200)
  const replay = await ingestEvents(service.app.pool, device, [before.rows[0].body])
  assert.deepEqual(replay.conflicts, [])
  const altered = structuredClone(before.rows[0].body)
  altered.data.output = 'altered retransmission of cleared output'
  assert.deepEqual((await ingestEvents(service.app.pool, device, [altered])).conflicts, [altered.id])
  const diagnostics = await service.app.pool.query('SELECT body FROM event_conflict WHERE event_id = $1', [altered.id])
  assert.equal(diagnostics.rows[0].body.data.output, undefined)
  const erased = await service.task(fresh.id)
  assert.equal((await output(fresh.id)).body.outputs.length, 0)
  assert.equal(erased.attempts[0].result.test.output, undefined)
  assert.equal(erased.attempts[0].result.test.exitCode, result.test.exitCode)
  assert.equal(erased.attempts[0].result.diff, result.diff)
})
