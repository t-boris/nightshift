// What the four remaining P0 cards add: the HTTPS fallback and several service instances (F76),
// pausing new work (F11), the live activity view (F55) and worktree cleanup (F58). Codex is a stand-in.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, other, executor, repository, repositoryId, databaseUrl
let key = 0

const pending = task => task.approvals.find(a => a.status === 'pending')
const waitFor = (id, check, what, from = service) => until(async () => {
  const task = await from.task(id)
  return check(task) && task
}, what)
const launch = async (instruction, from = service) =>
  (await from.submit(`transport-key-${++key}`, { repositoryId, instruction, testCommand: 'node --test' })).body.id
const answer = (approval, decision, from = service) =>
  from.call(`/api/approvals/${approval.id}`, { method: 'POST', body: { decision, revision: approval.revision } })
const device = async (from = service) => (await from.overview()).devices[0]
const status = async () => JSON.parse((await executor.cli('status', '--json')).output)

/** Launch a task, approve its one question and return the finished task. */
async function complete (instruction, from = service) {
  const id = await launch(instruction, from)
  await answer(pending(await waitFor(id, pending, 'an approval')), 'accept')
  return waitFor(id, t => t.status === 'succeeded', 'success')
}

before(async () => {
  databaseUrl = await createDatabase('ns_transport')
  service = new Service(databaseUrl, { leaseSeconds: 8 })
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repository.directory)).code, 0)
  repositoryId = (await service.overview()).repositories[0].id
})

after(async () => {
  await executor.stop()
  await other?.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

test('a run over HTTPS requests asks, finishes once and can be stopped', async () => {
  executor.env.NIGHTSHIFT_TRANSPORT = 'https'
  executor.start()
  await until(async () => (await device()).online, 'the device')
  assert.equal((await device()).transport, 'https')
  assert.equal((await status()).transport, 'https')

  const turns = executor.turns()
  const id = await launch('fix the sum')
  const asked = await waitFor(id, pending, 'an approval')
  // The live view names the step and carries the open question.
  const [now] = (await service.overview()).active
  assert.equal(now.id, id)
  assert.equal(now.step, 'approval_requested')
  assert.equal(now.approvals[0].id, pending(asked).id)
  assert.equal(now.approvals[0].detail.command, 'node --test')

  assert.equal((await answer(pending(asked), 'accept')).status, 200)
  const done = await waitFor(id, t => t.status === 'succeeded', 'success')
  assert.equal(done.attempts.length, 1)
  assert.equal(executor.turns(), turns + 1)
  assert.equal(done.attempts[0].result.test.exitCode, 0)
  assert.equal(done.approvals[0].applied, true)
  assert(!done.events.some(e => e.disposition === 'stale'))
  assert.deepEqual((await service.overview()).active, [])

  const slow = await launch('slow work')
  await waitFor(slow, t => t.attempts[0]?.turn_id, 'the turn')
  assert.equal((await service.overview()).active[0].step, 'turn_started')
  await service.call(`/api/tasks/${slow}/cancel`, { method: 'POST' })
  const stopped = await waitFor(slow, t => t.status === 'cancelled', 'cancellation')
  assert.deepEqual(stopped.attempts[0].result.files, [{ status: 'A', path: 'partial.txt' }])
  await executor.stop()
  await until(async () => !(await device()).online, 'the device to go offline')
})

test('a refused upgrade switches to HTTPS requests without a second pairing', async () => {
  delete executor.env.NIGHTSHIFT_TRANSPORT
  await service.stop()
  service.options.webSocket = false
  await service.start()
  executor.start()
  await until(async () => /upgrade is blocked/.test(executor.output) && (await device()).online, 'the fallback', 30000)
  assert.equal((await device()).transport, 'https')
  const done = await complete('fix behind a proxy')
  assert.equal(done.attempts.length, 1)

  await executor.stop()
  await service.stop()
  service.options.webSocket = true
  await service.start()
  executor.start()
  await until(async () => (await device()).transport === 'websocket' && (await device()).online, 'the socket')
})

test('a paused executor advertises no slot and resumes on request', async () => {
  const turns = executor.turns()
  assert.equal((await executor.cli('pause')).code, 0)
  await until(async () => (await device()).accepting === false, 'the pause to reach the service')
  const id = await launch('fix after the pause')
  await new Promise(resolve => setTimeout(resolve, 1500))
  const waiting = await service.task(id)
  assert.equal(waiting.status, 'waiting')
  assert.equal(waiting.attempts.length, 0)
  assert.equal(executor.turns(), turns)
  assert.equal((await status()).paused, true)

  assert.equal((await executor.cli('resume')).code, 0)
  await answer(pending(await waitFor(id, pending, 'an approval')), 'accept')
  await waitFor(id, t => t.status === 'succeeded', 'success')
  assert.equal((await device()).accepting, true)
})

test('a task written through one instance runs on the device held by another', async () => {
  other = new Service(databaseUrl, { leaseSeconds: 8 })
  await other.start()
  other.cookie = service.cookie
  // Presence is the same from both, although only the first holds the connection.
  assert.equal((await device(other)).online, true)

  const id = await launch('fix from the other instance', other)
  await other.stop()
  const asked = await waitFor(id, pending, 'the command to arrive through the first instance')
  await other.start()
  // The answer is written by the instance without the connection, too.
  assert.equal((await answer(pending(asked), 'accept', other)).status, 200)
  const done = await waitFor(id, t => t.status === 'succeeded', 'success')
  assert.equal(done.attempts.length, 1)
})

test('finished worktrees are removed, unsaved work is kept and the site is told', async () => {
  const { worktrees } = await status()
  const finished = worktrees.filter(w => w.exists && w.state === 'finished')
  assert(finished.length >= 4)
  const [dirty, ...clean] = finished
  writeFileSync(join(dirty.directory, 'unsaved.txt'), 'exists nowhere else\n')

  const active = await launch('slow and still running')
  const running = await waitFor(active, t => t.attempts[0]?.worktree, 'the worktree')
  const refused = await executor.cli('worktree', 'remove', running.attempts[0].id)
  assert.equal(refused.code, 1)
  assert.match(refused.output, /has not finished/)

  // An owner's own worktree whose directory is missing for now, as on an unmounted disk.
  const aside = `${repository.directory}-aside`
  repository.git('worktree', 'add', '-q', '-b', 'owner-side', aside)
  renameSync(aside, `${aside}-away`)

  const removed = await executor.cli('worktree', 'remove', '--finished')
  assert.equal(removed.code, 1, removed.output)
  assert.match(removed.output, new RegExp(`Kept the worktree of task ${dirty.task} .*not on the task branch`))
  assert(existsSync(join(dirty.directory, 'unsaved.txt')))
  for (const w of clean) {
    assert(!existsSync(w.directory), w.directory)
    // The change itself is still in the owner's repository, on the task branch.
    assert.match(repository.git('rev-parse', '--verify', w.branch), /^[0-9a-f]{40}$/)
  }
  assert(!repository.git('worktree', 'list').includes(clean[0].directory))
  assert(existsSync(running.attempts[0].worktree))
  assert.equal(repository.git('status', '--porcelain'), '')
  renameSync(`${aside}-away`, aside)
  assert.equal(execFileSync('git', ['-C', aside, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim(), 'owner-side')

  const view = await until(async () => {
    const tasks = (await service.overview()).tasks.filter(t => clean.some(w => String(w.task) === t.number))
    const details = await Promise.all(tasks.map(t => service.task(t.id)))
    return details.every(d => d.attempts.at(-1).result.worktreeRemoved) && details
  }, 'the site to learn of the removal')
  assert.equal(view.length, clean.length)
  await service.call(`/api/tasks/${active}/cancel`, { method: 'POST' })
  await waitFor(active, t => t.status === 'cancelled', 'cancellation')
})

test('revocation through another instance stops the connected device', async () => {
  const { id } = await device(other)
  assert.equal((await other.call(`/api/devices/${id}/revoke`, { method: 'POST' })).status, 200)
  assert.equal(await executor.exited, 0)
  executor.child = null
  assert.match(executor.output, /revoked/)
  assert.equal(JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8')).revoked, true)
  assert.equal((await device()).online, false)
})
