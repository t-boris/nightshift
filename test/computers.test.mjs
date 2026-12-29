// The owner speaks to the agents on a computer: the concierge of the computer and whoever is working.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, deviceId

before(async () => {
  service = new Service(await createDatabase('ns_computers'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory, '--allow', 'openai,anthropic')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  const overview = await service.overview()
  repositoryId = overview.repositories[0].id
  deviceId = overview.devices[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

const talk = (key, body) => service.call(`/api/computers/${deviceId}/concierge`,
  { method: 'POST', body, headers: { 'idempotency-key': key } })

const ended = id => until(async () => {
  const task = await service.task(id)
  return ['succeeded', 'failed', 'interrupted', 'cancelled'].includes(task.status) && task
}, 'the task to end', 30000)

const listening = id => until(async () => {
  const task = await service.task(id)
  return JSON.stringify(task.events).includes('Listening') && task
}, 'the agent to listen', 30000)

const live = async () => JSON.parse((await executor.cli('live', 'list')).output)

test('the concierge is refused until it is allowed on the computer', async () => {
  assert.equal((await talk('concierge-off', { text: 'hello' })).status, 409)
  assert.equal((await service.overview()).devices[0].concierge, false)
  const on = await executor.cli('concierge', 'on')
  assert.equal(on.code, 0, on.output)
  const overview = await service.overview()
  assert.equal(overview.devices[0].concierge, true)
  // Its directory is not a repository of the owner.
  assert.deepEqual(overview.repositories.map(r => r.id), [repositoryId])
})

for (const agent of ['claude', 'codex']) {
  test(`a working ${agent} concierge hears the owner and the conversation continues`, async () => {
    const first = await talk(`concierge-${agent}`, { text: 'chat about the disk', agent, fresh: true })
    assert.equal(first.status, 201, JSON.stringify(first.body))
    const { id } = first.body
    await listening(id)
    assert.equal((await talk(`concierge-${agent}-more`, { text: 'and the memory', agent })).body.id, id)
    let task = await ended(id)
    assert.equal(task.status, 'succeeded', task.status_reason)
    assert.match(JSON.stringify(task.events), /Heard: and the memory/)
    assert.equal(task.attempts[0].branch, null)

    assert.equal((await talk(`concierge-${agent}-again`, { text: 'chat again' })).body.id, id)
    await until(async () => (await service.task(id)).status === 'running', 'it to run again', 30000)
    await until(async () => (await live()).length, 'the agent to be listed', 30000)
    const [working] = await live()
    assert.equal(working.concierge, true)
    // Spoken to from the computer itself.
    await until(async () => (await executor.cli('live', 'log', working.attempt)).output.includes('Listening'), 'its words', 30000)
    assert.equal((await executor.cli('live', 'say', working.attempt, 'from the desk')).code, 0)
    task = await ended(id)
    assert.equal(task.status, 'succeeded', task.status_reason)
    assert.match(JSON.stringify(task.events), /Heard: from the desk/)
    assert.deepEqual(task.attempts.map(a => a.agent), [agent, agent])
    assert.equal((await service.overview()).tasks.length, 0)
  })
}

test('a task agent can be spoken to while it works, and not after', async () => {
  const { body: { id } } = await service.submit('spoken-task',
    { repositoryId, instruction: 'chat while working', testCommand: 'true', agent: 'codex' })
  await listening(id)
  assert.equal((await service.call(`/api/tasks/${id}/say`, { method: 'POST', body: { text: '' } })).status, 400)
  assert.equal((await service.call(`/api/tasks/${id}/say`, { method: 'POST', body: { text: 'use tabs' } })).status, 200)
  const task = await ended(id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.match(JSON.stringify(task.events), /Heard: use tabs/)
  assert.equal((await service.call(`/api/tasks/${id}/say`, { method: 'POST', body: { text: 'late' } })).status, 409)
})

test('turning the concierge off withdraws it', async () => {
  assert.equal((await executor.cli('concierge', 'off')).code, 0)
  assert.equal((await service.overview()).devices[0].concierge, false)
  assert.equal((await talk('concierge-gone', { text: 'still there?' })).status, 409)
})
