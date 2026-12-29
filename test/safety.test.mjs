// Failure cases found in review: hostile worktrees, unstorable output and stuck states.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkpoint, createWorktree, git, inspectRepository } from '../executor/git.mjs'
import { acquireLock, Journal, runningPid } from '../executor/state.mjs'
import { ingestEvents } from '../server/channel.mjs'
import { createDatabase, fixtureRepository, Service, until } from './helpers.mjs'

let service, deviceId, auth

before(async () => {
  service = new Service(await createDatabase('ns_safety'), { leaseSeconds: 2 })
  await service.start()
  await service.signIn()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const paired = await service.call('/api/executor/pair', { method: 'POST', body: { code, name: 'scripted' } })
  deviceId = paired.body.deviceId
  auth = { authorization: `Bearer ${paired.body.credential}` }
  await service.call('/api/executor/repositories', {
    method: 'POST', headers: auth, body: { id: 'repo_1', name: 'r', path: '/r', defaultBranch: 'main' }
  })
  await service.call('/api/executor/agents', {
    method: 'PUT', headers: auth, body: { agents: [{ id: 'codex', name: 'Codex', available: true, destination: 'openai' }] }
  })
})

after(() => service.stop())

/** A device that connects, says hello and then stays silent, like a computer that fell asleep. */
async function silentDevice () {
  const { body } = await service.call('/api/executor/token', { method: 'POST', headers: auth })
  const socket = new WebSocket(service.url.replace('http', 'ws') + '/api/executor/ws',
    { headers: { authorization: `Bearer ${body.token}` } })
  const frames = []
  socket.addEventListener('message', event => frames.push(JSON.parse(event.data)))
  await new Promise(resolve => socket.addEventListener('open', resolve))
  socket.send(JSON.stringify({ type: 'hello', version: 1, commandsThrough: 0 }))
  return { socket, frames, send: frame => socket.send(JSON.stringify(frame)) }
}

const submit = async key =>
  (await service.submit(key, { repositoryId: 'repo_1', instruction: 'x', testCommand: 'true' })).body.id

let cancelled

test('an attempt that was never allowed to launch returns to the queue', async () => {
  const id = await submit('safety-key-0001')
  const device = await silentDevice()
  await until(async () => (await service.task(id)).status === 'assigned', 'dispatch')
  device.socket.close()
  const task = await until(async () => {
    const view = await service.task(id)
    return view.attempts[0].state === 'expired' && view
  }, 'expiry')
  assert.equal(task.status, 'waiting')
  await service.call(`/api/tasks/${id}/cancel`, { method: 'POST' })
})

test('output the database cannot hold neither stalls the stream nor reaches it unchanged', async () => {
  const id = await submit('safety-key-0002')
  const device = await silentDevice()
  const attempt = await until(async () => (await service.task(id)).attempts[0], 'dispatch')
  device.send({ type: 'renew', attempt: attempt.id, generation: 1, request: 1 })
  await until(async () => device.frames.some(f => f.type === 'lease' && f.ok), 'a lease')

  const home = mkdtempSync(join(tmpdir(), 'ns-journal-'))
  const journal = new Journal(home, deviceId)
  const clean = journal.append(attempt.id, 1, 'progress', { type: 'message', text: 'a\0b\ud800' })
  assert.equal(clean.data.text, 'a\ufffdb\ufffd')
  rmSync(home, { recursive: true })

  // A device that sends raw values anyway must not be able to block its own stream.
  const raw = [
    { id: 'raw-1', seq: 1, attempt: attempt.id, generation: 1, kind: 'progress', data: { text: '\0' } },
    { id: 'raw-2', seq: 2, attempt: attempt.id, generation: 1, kind: 'approval_requested', data: { question: 'q', revision: 'x', kind: 'command' } },
    { id: 'raw-3', seq: 3, attempt: attempt.id, generation: 1, kind: 'progress', data: { text: 'later' } }
  ]
  assert.deepEqual(await ingestEvents(service.app.pool, deviceId, raw), { through: 3, missingFrom: null, conflicts: [] })

  // Cancel, let the lease run out, then revoke: the task must still reach an end.
  await service.call(`/api/tasks/${id}/cancel`, { method: 'POST' })
  await until(async () => (await service.task(id)).attempts[0].state === 'expired', 'expiry')
  assert.equal((await service.task(id)).status, 'cancelling')
  device.socket.close()
  cancelled = id
})

test('revocation resolves a stop that can no longer be confirmed', async () => {
  await service.call(`/api/devices/${deviceId}/revoke`, { method: 'POST' })
  assert.equal((await service.task(cancelled)).status, 'interrupted')
})

test('a repository created inside the worktree stops the checkpoint before Git reads it', async () => {
  const repository = fixtureRepository()
  const directory = join(mkdtempSync(join(tmpdir(), 'ns-tree-')), 'work')
  const worktree = await createWorktree({ repository: repository.directory, directory, branch: 'task' })
  const nested = join(worktree.directory, 'sub')
  const marker = join(worktree.directory, '..', 'executed')
  mkdirSync(nested)
  const git = (...args) => execFileSync('git', ['-C', nested, ...args])
  git('init', '-q')
  writeFileSync(join(nested, 'file'), 'a')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'x')
  git('config', 'filter.x.clean', `touch '${marker}'; cat`)
  writeFileSync(join(nested, '.gitattributes'), '* filter=x\n')
  writeFileSync(join(nested, 'file'), 'b')
  await assert.rejects(checkpoint(worktree, 'x'), /inside the worktree/)
  assert.equal(existsSync(marker), false)
  repository.remove()
  rmSync(join(worktree.directory, '..'), { recursive: true, force: true })
})

test('a lock left by another process with the same PID does not count as running', () => {
  const home = mkdtempSync(join(tmpdir(), 'ns-lock-'))
  const release = acquireLock(home)
  assert.equal(runningPid(home), process.pid)
  assert.throws(() => acquireLock(home), /already running/)
  release()
  writeFileSync(join(home, 'executor.pid'), JSON.stringify({ pid: process.pid, started: 'long ago' }))
  assert.equal(runningPid(home), null)
  acquireLock(home)()
  rmSync(home, { recursive: true })
})

test('a folder that cannot be permitted is refused in plain words', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ns-plain-'))
  try {
    await assert.rejects(inspectRepository(directory), /is not a folder with a Git repository/)
    await git(directory, ['init', '-q'])
    await assert.rejects(inspectRepository(directory), /has no commits yet/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
