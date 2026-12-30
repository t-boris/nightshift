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
  executor.env.NIGHTSHIFT_STATS_MS = '300'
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

test('a paired computer offers its concierge without being asked to', async () => {
  const overview = await until(async () => {
    const overview = await service.overview()
    return overview.devices[0].concierge && overview
  }, 'the concierge', 30000)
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

test('a command reaches the site with what it printed, fetched apart', async () => {
  const { body: { id } } = await talk('concierge-output', { text: 'check the computer', agent: 'codex', fresh: true }).then(async first => {
    const approval = await until(async () => (await service.task(first.body.id)).approvals.find(a => a.status === 'pending'), 'a request', 30000)
    await service.call(`/api/approvals/${approval.id}`, { method: 'POST', body: { decision: 'accept', revision: approval.revision } })
    return first
  })
  const task = await ended(id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.doesNotMatch(JSON.stringify(task.events), /printed by the command/)
  const { body } = await service.call(`/api/tasks/${id}/output`)
  assert.match(JSON.stringify(body.outputs), /printed by the command/)
  assert.equal((await service.call(`/api/tasks/${id}/output?after=${body.outputs.at(-1).seq}`)).body.outputs.length, 0)
})

test('an agent can be stopped from its own computer', async () => {
  const { body: { id } } = await talk('concierge-stop', { text: 'chat until stopped', agent: 'codex', fresh: true })
  await listening(id)
  const [working] = await live()
  assert.equal((await executor.cli('live', 'stop', working.attempt)).code, 0)
  assert.equal((await ended(id)).status, 'cancelled')
})

test('forbidding the concierge on the computer withdraws it', async () => {
  assert.equal((await executor.cli('concierge', 'off')).code, 0)
  assert.equal((await service.overview()).devices[0].concierge, false)
  assert.equal((await talk('concierge-gone', { text: 'still there?' })).status, 409)
})

test('a concierge works as the owner set it up, and full access needs the computer to allow it', async () => {
  assert.equal((await executor.cli('concierge', 'on')).code, 0)
  await until(async () => (await service.overview()).devices[0].concierge, 'the concierge', 30000)
  const set = body => service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body })
  assert.equal((await set({ concierge: { modes: { codex: 'everything' } } })).status, 400)
  assert.equal((await set({ concierge: { agent: 'codex', models: { codex: 'gpt-5.4-mini' }, modes: { codex: 'full' } } })).status, 200)
  const device = () => service.overview().then(o => o.devices[0])
  assert.equal((await device()).agents.find(a => a.id === 'codex').fullAccess, false)

  // Not allowed here: it asks, and says why.
  const first = await talk('concierge-mode-1', { text: 'check the computer', fresh: true })
  const asked = await until(async () => (await service.task(first.body.id)).approvals.find(a => a.status === 'pending'), 'a request', 30000)
  assert.match(JSON.stringify((await service.task(first.body.id)).events), /Full access is not allowed on this computer/)
  // node runs whatever it is given, so only that very command can be allowed for good.
  assert.equal(asked.detail.always.command, 'node --test')
  assert.equal(asked.detail.always.exact, true)
  await service.call(`/api/approvals/${asked.id}`, { method: 'POST', body: { decision: 'accept', revision: asked.revision } })
  await ended(first.body.id)

  assert.equal((await executor.cli('concierge', 'full-access', 'codex', 'on')).code, 0)
  assert.equal((await device()).agents.find(a => a.id === 'codex').fullAccess, true)
  assert.deepEqual((await device()).agents.find(a => a.id === 'codex').models, ['gpt-5.4', 'gpt-5.4-mini'])
})

test('always allow keeps the rule shown, and the same command is not asked again', async () => {
  const ask = async key => {
    const { body: { id } } = await talk(key, { text: 'install the tool', fresh: true })
    return id
  }
  const first = await ask('concierge-rule-1')
  const asked = await until(async () => (await service.task(first)).approvals.find(a => a.status === 'pending'), 'a request', 30000)
  assert.deepEqual(asked.detail.always, { command: 'brew install' })
  await service.call(`/api/approvals/${asked.id}`, { method: 'POST', body: { decision: 'accept', revision: asked.revision, always: true } })
  await ended(first)
  assert.deepEqual((await service.overview()).devices[0].allow_rules, [{ command: 'brew install' }])

  const second = await ask('concierge-rule-2')
  const task = await ended(second)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.equal(task.approvals[0].detail.byRule, true)
  assert.equal((await service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body: { allowRules: [] } })).status, 200)
  assert.deepEqual((await service.overview()).devices[0].allow_rules, [])
})

test('the mode chosen for Claude Code reaches it', async () => {
  const set = modes => service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body: { concierge: { agent: 'claude', modes } } })
  const modeOf = async key => {
    const { body: { id } } = await talk(key, { text: 'mode', fresh: true })
    return JSON.stringify((await ended(id)).events).match(/Permission mode: (\w+)/)?.[1]
  }
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
  for (const [mode, expected] of [['ask', 'default'], ['auto', 'auto'], ['full', 'bypassPermissions']]) {
    assert.equal((await set({ claude: mode })).status, 200)
    assert.equal(await modeOf(`concierge-claude-${mode}`), expected)
  }
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
  assert.equal(await modeOf('concierge-claude-forbidden'), 'default')
})

test('a computer reports what it measures', async () => {
  await until(async () => (await service.overview()).devices[0].stats.at, 'the measurements', 30000)
  const { stats: s } = (await service.overview()).devices[0]
  assert.ok(s.cores > 0 && s.memory.total > s.memory.free && s.disk.total > 0 && s.uptime > 0, JSON.stringify(s))
  assert.ok(Number.isInteger(s.cpu))
})

test('several agents run at once, each with the model and mode it was launched with', async () => {
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
  const modeOf = async id => JSON.stringify((await ended(id)).events).match(/Permission mode: (\w+)\. Model: ([\w-]+)/)?.slice(1)
  const [one, two] = await Promise.all([
    talk('launch-1', { text: 'mode', agent: 'claude', model: 'haiku', permission: 'auto', fresh: true }),
    talk('launch-2', { text: 'mode', agent: 'claude', model: 'opus', permission: 'ask', fresh: true })
  ])
  assert.notEqual(one.body.id, two.body.id)
  assert.deepEqual(await modeOf(one.body.id), ['auto', 'haiku'])
  assert.deepEqual(await modeOf(two.body.id), ['default', 'opus'])
  // A conversation is continued by its id and keeps what it was launched with.
  const again = await talk('launch-1-again', { text: 'mode', task: one.body.id })
  assert.equal(again.body.id, one.body.id)
  await until(async () => (await service.task(one.body.id)).attempts.length === 2 && ['succeeded'].includes((await service.task(one.body.id)).status), 'the second turn', 30000)
  const last = (await service.task(one.body.id)).events.filter(e => /Permission mode/.test(JSON.stringify(e))).at(-1)
  assert.match(JSON.stringify(last), /auto\. Model: haiku/)
  assert.equal((await talk('launch-unknown', { text: 'mode', task: 'tsk_nothing' })).status, 404)
  assert.equal((await talk('launch-bad-model', { text: 'mode', model: 'a b' })).status, 400)
  assert.equal((await talk('launch-bad-mode', { text: 'mode', permission: 'anything' })).status, 400)
  const listed = (await service.overview()).conversations.find(c => c.id === one.body.id)
  assert.equal(listed.model, 'haiku')
  assert.equal(listed.permission, 'auto')
  assert.ok(listed.steps >= 0 && Array.isArray(listed.tail))
})

test('the concierge comments on the measurements and the comment is kept', async () => {
  await service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body: { concierge: { agent: 'claude' } } })
  const asked = await service.call(`/api/computers/${deviceId}/report`, { method: 'POST', headers: { 'idempotency-key': 'report-1' } })
  assert.equal(asked.status, 201, JSON.stringify(asked.body))
  const device = await until(async () => (await service.overview()).devices[0].note && (await service.overview()).devices[0], 'the comment', 30000)
  assert.equal(device.note.text, 'All is well. Nothing needs attention.')
  // The request itself is not one of the owner's agents.
  assert.equal((await service.overview()).conversations.find(c => c.id === asked.body.id).note, true)
  assert.equal((await service.call('/api/computers/dev_nothing/report', { method: 'POST', headers: { 'idempotency-key': 'report-2' } })).status, 404)
})

test('rules can be removed from the site but not invented there', async () => {
  const set = body => service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body })
  assert.equal((await set({ allowRules: [{ command: 'brew install' }] })).status, 200)
  assert.deepEqual((await service.overview()).devices[0].allow_rules, [])
})
