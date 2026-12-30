// Delivery rules (F13, F14, F76) driven by a scripted device.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Journal } from '../executor/state.mjs'
import { createDatabase, Service, until } from './helpers.mjs'

let service, credential, deviceId, taskId

async function connect (commandsThrough = 0) {
  const { body } = await service.call('/api/executor/token', {
    method: 'POST', headers: { authorization: `Bearer ${credential}` }
  })
  const socket = new WebSocket(service.url.replace('http', 'ws') + '/api/executor/ws',
    { headers: { authorization: `Bearer ${body.token}` } })
  const frames = []
  socket.addEventListener('message', event => frames.push(JSON.parse(event.data)))
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve)
    socket.addEventListener('error', reject)
  })
  const send = frame => socket.send(JSON.stringify(frame))
  const next = (type, match = () => true) => until(async () => {
    const at = frames.findIndex(f => f.type === type && match(f))
    return at >= 0 && frames.splice(at, 1)[0]
  }, `a ${type} frame`)
  send({ type: 'hello', version: 1, commandsThrough })
  await next('welcome')
  return { socket, frames, send, next, close: () => socket.close() }
}

before(async () => {
  service = new Service(await createDatabase('ns_protocol'))
  await service.start()
  await service.signIn()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const paired = await service.call('/api/executor/pair', { method: 'POST', body: { code, name: 'scripted' } })
  ;({ credential, deviceId } = paired.body)
  await service.call('/api/executor/repositories', {
    method: 'POST',
    headers: { authorization: `Bearer ${credential}` },
    body: { id: 'repo_1', name: 'r', path: '/r', defaultBranch: 'main' }
  })
  await service.call('/api/executor/agents', {
    method: 'PUT',
    headers: { authorization: `Bearer ${credential}` },
    body: { agents: [{ id: 'codex', name: 'Codex', available: true, destination: 'openai' }] }
  })
  taskId = (await service.submit('protocol-key-01', { repositoryId: 'repo_1', instruction: 'x', testCommand: 'true' })).body.id
})

after(() => service.stop())

const exchange = (path, body, token = credential) => service.call(`/api/executor/${path}`, {
  method: 'POST', headers: { authorization: `Bearer ${token}` }, body: { version: 1, commandsThrough: 0, ...body }
})

test('the HTTPS exchange delivers the same commands under the same checks', async () => {
  const hello = await exchange('events', { hello: true })
  assert.deepEqual(hello.body.frames.map(f => f.type), ['welcome'])
  assert.equal(hello.body.frames[0].eventsAckedThrough, 0)

  const polled = (await exchange('poll', {})).body.frames.filter(f => f.type === 'command')
  assert.equal(polled.length, 1)
  assert.equal(polled[0].op, 'start')
  // Nothing was acknowledged, so the next request and a socket both see the identical command.
  const again = (await exchange('poll', {})).body.frames.find(f => f.type === 'command')
  const socket = await connect()
  const overSocket = await socket.next('command')
  socket.close()
  assert.deepEqual(again, polled[0])
  assert.deepEqual({ id: overSocket.id, seq: overSocket.seq, attempt: overSocket.attempt, ttlSeconds: overSocket.ttlSeconds },
    { id: again.id, seq: again.seq, attempt: again.attempt, ttlSeconds: again.ttlSeconds })
  assert.equal((await exchange('events', {})).body.frames.length, 0)

  const renewal = { type: 'renew', attempt: again.attempt, generation: 9, request: 7 }
  const refused = (await exchange('events', { frames: [renewal] })).body.frames
  assert.deepEqual(refused.map(f => [f.type, f.request, f.ok]), [['lease', 7, false]])

  assert.equal((await exchange('poll', { version: 2 })).status, 400)
  // An oversized request is refused whole. Shortening it would lose events the sender counts as delivered.
  const flood = Array.from({ length: 501 }, (_, request) => ({ ...renewal, request }))
  assert.equal((await exchange('events', { frames: flood })).status, 400)
  assert.equal((await exchange('events', { frames: flood.slice(0, 500) })).body.frames.length, 500)
  assert.equal((await exchange('poll', {}, 'not-a-credential')).status, 401)
  assert.equal((await service.call('/api/executor/poll', { method: 'POST', body: { version: 1 } })).status, 401)
})

test('an unacknowledged command is delivered again and journals one invocation', async () => {
  const first = await connect()
  const command = await first.next('command')
  first.close()
  const second = await connect()
  const again = await second.next('command')
  assert.equal(again.id, command.id)

  const home = mkdtempSync(join(tmpdir(), 'ns-journal-'))
  assert.equal(new Journal(home, deviceId).acceptCommand(command), true)
  const restarted = new Journal(home, deviceId)
  assert.equal(restarted.acceptCommand(again), false)
  assert.equal(restarted.invocations().length, 1)
  assert.equal(restarted.commandsThrough, command.seq)
  rmSync(home, { recursive: true })

  second.send({ type: 'ack', stream: 'commands', through: again.seq })
  second.close()
  const third = await connect(again.seq)
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(third.frames.filter(f => f.type === 'command').length, 0)
  third.close()
})

test('events apply in sequence across a gap, a duplicate and a restart', async () => {
  const [attempt] = (await service.task(taskId)).attempts
  const event = (seq, kind, data) => ({ id: `e${seq}`, seq, attempt: attempt.id, generation: 1, kind, data })
  const one = event(1, 'started', { invocation: 'inv', branch: 'b', baseCommit: 'c', worktree: '/w' })
  const two = event(2, 'approval_requested', { question: 'q', revision: 1, kind: 'command', detail: {} })
  const three = event(3, 'progress', { type: 'message', text: 'three' })

  let link = await connect(1)
  link.send({ type: 'events', events: [one, three, three] })
  assert.equal((await link.next('ack')).through, 1)
  assert.equal((await link.next('replay')).from, 2)
  assert.deepEqual((await service.task(taskId)).events.map(e => Number(e.seq)), [1])

  await service.stop()
  await service.start()
  link = await connect(1)
  link.send({ type: 'events', events: [two] })
  assert.equal((await link.next('ack')).through, 3)
  link.send({ type: 'events', events: [two] })
  assert.equal((await link.next('ack')).through, 3)

  const task = await service.task(taskId)
  assert.equal(task.status, 'running')
  assert.deepEqual(task.events.map(e => Number(e.seq)), [1, 2, 3])
  assert.equal(task.approvals.length, 1)

  link.send({ type: 'events', events: [{ ...two, data: { question: 'changed' } }] })
  assert.equal((await link.next('conflict')).id, 'e2')
  link.close()
})

test('only the current generation with a live lease may renew or finish', async () => {
  const [attempt] = (await service.task(taskId)).attempts
  const link = await connect(1)
  link.send({ type: 'renew', attempt: attempt.id, generation: 9, request: 1 })
  assert.equal((await link.next('lease')).ok, false)
  link.send({ type: 'renew', attempt: attempt.id, generation: 1, request: 2 })
  assert.equal((await link.next('lease')).ok, true)

  link.send({ type: 'events', events: [{ id: 'e4', seq: 4, attempt: attempt.id, generation: 9, kind: 'finished', data: { status: 'succeeded' } }] })
  await link.next('ack', f => f.through === 4)
  assert.equal((await service.task(taskId)).status, 'running')

  await service.app.pool.query("UPDATE attempt SET lease_expires_at = now() - interval '1 second'")
  await until(async () => (await service.task(taskId)).status === 'interrupted', 'expiry')
  link.send({ type: 'renew', attempt: attempt.id, generation: 1, request: 3 })
  assert.equal((await link.next('lease')).ok, false)
  link.send({ type: 'events', events: [{ id: 'e5', seq: 5, attempt: attempt.id, generation: 1, kind: 'finished', data: { status: 'succeeded' } }] })
  await link.next('ack', f => f.through === 5)
  assert.equal((await service.task(taskId)).status, 'interrupted')
  link.close()
})

test('a computer is told when the last voice session is gone, so that it can forget the sound', async () => {
  const link = await connect(0)
  const opened = await service.call(`/api/computers/${deviceId}/voice`, { method: 'POST', body: { mime: 'audio/webm' } })
  assert.equal(opened.status, 201, JSON.stringify(opened.body))
  const { id } = opened.body
  const sound = await fetch(`${service.url}/api/voice/${id}/chunks/0`,
    { method: 'PUT', headers: { cookie: service.cookie, 'content-type': 'audio/webm' }, body: Buffer.from('sound') })
  assert.equal(sound.status, 200)
  await link.next('voice')
  // Nothing is pending any more. Over a socket this is the only way the computer learns it: it does not ask again by itself.
  assert.equal((await service.call(`/api/voice/${id}`, { method: 'DELETE' })).status, 200)
  await link.next('voice')
  // A connection with nothing pending is not nudged for nothing.
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(link.frames.filter(f => f.type === 'voice').length, 0)
  link.close()
})
