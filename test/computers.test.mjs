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

test('the computer tells its own menu app how it is doing and what each agent works with', async () => {
  const { body: { id } } = await talk('overview-1', { text: 'chat until told', agent: 'claude', model: 'haiku', permission: 'auto', skills: ['computer-check'], fresh: true })
  await listening(id)
  const overview = JSON.parse((await executor.cli('live', 'overview')).output)
  assert.ok(overview.stats.memory.total > overview.stats.memory.free && overview.stats.disk.total > 0 && overview.stats.uptime > 0)
  const mine = overview.agents.find(a => a.agent === 'claude' && a.model === 'haiku')
  assert.ok(mine, JSON.stringify(overview.agents))
  assert.equal(mine.concierge, true)
  assert.equal(mine.permission, 'auto')
  assert.deepEqual(mine.skills, ['computer-check'])
  assert.ok(Date.now() - mine.startedAt < 60000 && mine.startedAt > 0)
  assert.deepEqual(mine.tail.at(-1), 'Listening')
  assert.equal((await executor.cli('live', 'stop', mine.attempt)).code, 0)
  assert.equal((await ended(id)).status, 'cancelled')
  assert.deepEqual(JSON.parse((await executor.cli('live', 'overview')).output).agents.filter(a => a.attempt === mine.attempt), [])
})

test('stopped agents can be deleted from the list, one by one or all together, and nothing else goes', async () => {
  const listed = async () => (await service.overview()).conversations.filter(c => c.device_id === deviceId && !c.note).map(c => c.id)
  const stopped = async key => {
    const { body: { id } } = await talk(key, { text: 'chat until stopped', agent: 'codex', fresh: true })
    await listening(id)
    const [working] = await live()
    assert.equal((await executor.cli('live', 'stop', working.attempt)).code, 0)
    assert.equal((await ended(id)).status, 'cancelled')
    return id
  }
  const [one, two] = [await stopped('dismiss-1'), await stopped('dismiss-2')]
  const idle = (await talk('dismiss-idle', { text: 'mode', agent: 'claude', fresh: true })).body.id
  await ended(idle)
  const working = (await talk('dismiss-working', { text: 'chat until stopped', agent: 'codex', fresh: true })).body.id
  await listening(working)
  const dismiss = (id, who = deviceId) => service.call(`/api/computers/${who}/agents${id ? `/${id}` : ''}`, { method: 'DELETE' })

  // One agent that is working cannot be deleted; a stopped one can, and is gone from the list.
  assert.equal((await dismiss(working)).status, 409)
  assert.equal((await dismiss('tsk_nothing')).status, 404)
  assert.equal((await dismiss(one)).status, 200)
  assert.ok(!(await listed()).includes(one))
  assert.ok((await listed()).includes(two))
  // All the stopped ones go together; an idle agent is not stopped and a working one is not touched.
  assert.ok((await dismiss()).body.dismissed >= 1, 'it takes every stopped agent of the computer, earlier ones too')
  assert.deepEqual((await listed()).filter(id => [one, two, idle, working].includes(id)).sort(), [idle, working].sort())
  assert.deepEqual((await dismiss()).body, { dismissed: 0 })
  // An idle agent can be deleted by name, and a deleted conversation is not continued.
  assert.deepEqual((await dismiss(idle)).body, { dismissed: 1 })
  assert.equal((await talk('dismiss-again', { text: 'mode', task: idle })).status, 404)
  // What it did is still in the log.
  assert.equal((await service.task(one)).status, 'cancelled')
  assert.equal((await service.call('/api/computers/dev_nothing/agents', { method: 'DELETE' })).status, 404)
  const [still] = await live()
  assert.equal((await executor.cli('live', 'stop', still.attempt)).code, 0)
  assert.equal((await ended(working)).status, 'cancelled')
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
  assert.equal((await device()).agents.find(a => a.id === 'codex').fullAccess, true, 'full access is allowed unless the computer forbids it')
  assert.equal((await executor.cli('concierge', 'full-access', 'codex', 'off')).code, 0)
  await until(async () => (await device()).agents.find(a => a.id === 'codex').fullAccess === false, 'full access off for codex', 30000)

  // Forbidden here: it asks, and says why.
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

test('a concierge that nobody set up works with full access unless the computer forbids it', async () => {
  const set = modes => service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body: { concierge: { agent: 'claude', modes } } })
  const launch = async key => {
    const { body: { id } } = await talk(key, { text: 'mode', agent: 'claude', fresh: true })
    return { id, mode: JSON.stringify((await ended(id)).events).match(/Permission mode: (\w+)/)?.[1] }
  }
  const worksAs = async id => (await service.overview()).conversations.find(c => c.id === id).works_as
  assert.equal((await set({})).status, 200)
  // Nobody said anything: the agent works with full access, as the owner decided for everywhere.
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
  await until(async () => (await service.overview()).devices[0].agents.find(a => a.id === 'claude').fullAccess === true, 'full access on', 30000)
  const full = await launch('default-full')
  assert.equal(full.mode, 'bypassPermissions')
  assert.equal(await worksAs(full.id), 'full')
  // The computer itself can forbid it for an agent: it asks, and the card says so.
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
  await until(async () => (await service.overview()).devices[0].agents.find(a => a.id === 'claude').fullAccess === false, 'full access off', 30000)
  const asking = await launch('default-ask')
  assert.equal(asking.mode, 'default')
  assert.equal(await worksAs(asking.id), 'ask')
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
  await until(async () => (await service.overview()).devices[0].agents.find(a => a.id === 'claude').fullAccess === true, 'full access on again', 30000)
  // What the owner chose stays what the owner chose.
  assert.equal((await set({ claude: 'auto' })).status, 200)
  const chosen = await launch('default-chosen')
  assert.equal(chosen.mode, 'auto')
  assert.equal(await worksAs(chosen.id), 'auto')
  assert.equal((await set({})).status, 200)
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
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

const lastMessage = async (id, pattern) => (await service.task(id)).events.map(e => JSON.stringify(e)).filter(e => pattern.test(e)).at(-1)

test('agents report their skills, NightShift\'s own included, and the lists are fetched when needed', async () => {
  const [device] = (await service.overview()).devices
  // The overview stays small: it says how many, the list is fetched.
  for (const agent of device.agents.filter(a => a.available)) assert.equal(agent.skills, undefined)
  const { agents } = (await service.call(`/api/computers/${deviceId}/skills`)).body
  for (const id of ['claude', 'codex']) {
    const own = agents[id].filter(s => s.source === 'nightshift').map(s => s.name)
    assert.deepEqual(own.sort(), ['computer-check', 'computer-cleanup'])
    assert.ok(agents[id].every(s => !('path' in s)), 'a path stays on the computer')
  }
  // What Codex has of its own is listed unless it is switched off.
  assert.ok(agents.codex.some(s => s.name === 'fake:docs' && s.source === 'agent'))
  assert.ok(!agents.codex.some(s => s.name === 'fake:off'))
  assert.equal((await service.call('/api/computers/dev_nothing/skills')).status, 404)
})

test('a Claude Code agent is given the skills chosen at launch, and keeps them', async () => {
  const one = await talk('skills-claude', { text: 'skills please', agent: 'claude', fresh: true, skills: ['computer-cleanup', 'computer-check', 'not-here'] })
  assert.equal(one.status, 201, JSON.stringify(one.body))
  await ended(one.body.id)
  assert.match(await lastMessage(one.body.id, /Plugin skills/), /Plugin skills: computer-check,computer-cleanup\. Skill tool: true\. Told: computer-cleanup, computer-check/)
  assert.match(await lastMessage(one.body.id, /not available/), /The skill not-here is not available on this computer/)
  const listed = (await service.overview()).conversations.find(c => c.id === one.body.id)
  assert.deepEqual(listed.skills, ['computer-cleanup', 'computer-check', 'not-here'])
  // The conversation goes on with the same skills.
  await talk('skills-claude-again', { text: 'skills again', task: one.body.id })
  await until(async () => (await service.task(one.body.id)).attempts.length === 2 && (await service.task(one.body.id)).status === 'succeeded', 'the second turn', 30000)
  assert.match(await lastMessage(one.body.id, /Plugin skills/), /Plugin skills: computer-check,computer-cleanup\. Skill tool: true/)
  // An agent launched without skills gets neither the folder nor the tool.
  const none = await talk('skills-claude-none', { text: 'skills none', agent: 'claude', fresh: true })
  await ended(none.body.id)
  assert.match(await lastMessage(none.body.id, /Plugin skills/), /Plugin skills: none\. Skill tool: false\. Told: nothing/)
})

test('a Codex agent is told its skills and finds NightShift\'s own in its working folder, and only the chosen ones', async () => {
  const one = await talk('skills-codex', { text: 'skills please', agent: 'codex', fresh: true, skills: ['computer-check', 'fake:docs'] })
  assert.equal(one.status, 201, JSON.stringify(one.body))
  await ended(one.body.id)
  assert.match(await lastMessage(one.body.id, /Codex skills/), /Codex skills: computer-check,fake:docs\. Lent: computer-check/)
  const none = await talk('skills-codex-none', { text: 'skills none', agent: 'codex', fresh: true })
  await ended(none.body.id)
  assert.match(await lastMessage(none.body.id, /Codex skills/), /Codex skills: none\. Lent: none/)
})

test('skills are a short list of names', async () => {
  for (const skills of ['computer-check', [1], ['a b'], Array.from({ length: 31 }, (_, i) => `s${i}`)]) {
    assert.equal((await talk(`skills-bad-${JSON.stringify(skills).length}`, { text: 'skills', fresh: true, skills })).status, 400, JSON.stringify(skills))
  }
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
