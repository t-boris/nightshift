// Required CI checks block a merge, are read with the owner's own grant and are only restarted when allowed (F64).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, remote, gh, taskId
let keys = 0
const post = (path, body) => service.call(`/api/${path}`,
  { method: 'POST', body, headers: { 'idempotency-key': `ci-key-${++keys}` } })
const finish = attempts => until(async () => {
  const task = await service.task(taskId)
  const question = task.approvals.find(a => a.status === 'pending')
  if (question) await post(`approvals/${question.id}`, { decision: 'accept', revision: question.revision })
  return task.attempts.length === attempts && task.attempts.at(-1).result &&
    ['succeeded', 'failed'].includes(task.status) && task
}, `attempt ${attempts}`, 40000)
const github = state => writeFileSync(gh, JSON.stringify(state))
const unit = conclusion => ({ name: 'unit', status: conclusion ? 'completed' : 'in_progress', conclusion })
const calls = () => readFileSync(`${gh}.log`, 'utf8')

before(async () => {
  service = new Service(await createDatabase('ns_ci'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  gh = join(executor.home, 'github.json')
  executor.env.NIGHTSHIFT_GH_BIN = join(root, 'test/fake-gh.mjs')
  executor.env.NIGHTSHIFT_FAKE_GH = gh
  repository = fixtureRepository()
  remote = mkdtempSync(join(tmpdir(), 'ns-remote-'))
  execFileSync('git', ['init', '-q', '--bare', remote])
  repository.git('remote', 'add', 'origin', remote)
  repository.git('config', 'user.name', 'Owner')
  repository.git('config', 'user.email', 'owner@example.test')
  repository.git('config', 'commit.gpgsign', 'false')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  await executor.cli('repo', 'push', repository.directory, 'origin')
  const set = await executor.cli('repo', 'ci', repository.directory, 'unit', '--repo', 'owner/fixture')
  assert.equal(set.code, 0, set.output)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
  github({ runs: [] })
  taskId = (await post('tasks', { repositoryId, instruction: 'make sum add', testCommand: 'node --test' })).body.id
  const task = await finish(1)
  assert.equal(task.status, 'succeeded', task.status_reason)
  await post(`tasks/${taskId}/review`, { verdict: 'approved', headCommit: task.change.head, note: 'read it' })
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
  rmSync(remote, { recursive: true, force: true })
})

/** Ask for a reading and return what the computer reported. */
async function read (attempts, body = {}) {
  assert.equal((await post(`tasks/${taskId}/ci`, body)).status, 200)
  return (await finish(attempts)).change.ci
}

test('a missing, running, failed or unreadable required check keeps the merge blocked', async () => {
  assert.match((await post(`tasks/${taskId}/merge`, {})).body.error, /CI checks have not passed/)
  for (const [attempt, state, expected] of [
    [2, { runs: [] }, 'missing'],
    [3, { runs: [unit(null)] }, 'pending'],
    [4, { runs: [unit('failure')] }, 'failed'],
    [5, { down: true }, 'unavailable']
  ]) {
    github(state)
    const ci = await read(attempt)
    assert.deepEqual(ci.checks, [{ name: 'unit', state: expected }])
    assert.equal(ci.ok, false)
    assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 409)
  }
})

test('a read grant cannot start runs, and changes nothing on GitHub', async () => {
  assert.equal((await post(`tasks/${taskId}/ci`, { rerun: true })).status, 403)
  assert.doesNotMatch(calls(), /run rerun|-X|--method/)
  const set = await executor.cli('repo', 'ci', repository.directory, 'unit', '--repo', 'owner/fixture', '--allow-rerun')
  assert.equal(set.code, 0, set.output)
  github({ runs: [unit('failure')] })
  assert.equal((await read(6, { rerun: true })).restarted, 1)
  assert.match(calls(), /run rerun 7 --repo owner\/fixture --failed/)
  assert.doesNotMatch(calls(), /run rerun 8/)
})

test('the computer asks CI again before it writes, and merges once every check passed', async () => {
  github({ runs: [unit('success')] })
  assert.equal((await read(7)).ok, true)
  const before = repository.git('rev-parse', 'main')
  github({ runs: [unit('failure')] })
  assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 200)
  const refused = await finish(8)
  assert.match(refused.status_reason, /unit is failed/)
  assert.equal(repository.git('rev-parse', 'main'), before)

  github({ runs: [unit('success')] })
  assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 200)
  const merged = await finish(9)
  assert.equal(merged.integrated_commit, repository.git('rev-parse', 'main'), merged.status_reason)
})
