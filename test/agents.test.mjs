// Several agents behind one interface, permitted destinations and the local MCP server (F15, F16, F26).
// The agents are stand-ins that speak the real protocols.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId

before(async () => {
  // These tests are about the questions an agent asks, so they run where nobody chose full access (the default
  // everywhere else: see fullaccess.test.mjs).
  process.env.NIGHTSHIFT_DEFAULT_PERMISSION = 'ask'
  service = new Service(await createDatabase('ns_agents'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
})

after(async () => {
  delete process.env.NIGHTSHIFT_DEFAULT_PERMISSION
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

const agents = async () => Object.fromEntries((await service.overview()).devices[0].agents?.map(a => [a.id, a]) ?? [])

const finish = (id, decision = 'accept') => until(async () => {
  const task = await service.task(id)
  const question = task.approvals.find(a => a.status === 'pending')
  if (question) {
    await service.call(`/api/approvals/${question.id}`, { method: 'POST', body: { decision, revision: question.revision } })
  }
  return ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status) && task
}, 'the task to end', 40000)

const submit = (key, agent, instruction = 'fix the sum') =>
  service.submit(key, { repositoryId, instruction, testCommand: 'node --test', agent })

test('an agent is not offered until its controls were checked on this computer', async () => {
  await until(async () => (await agents()).claude, 'the capability report')
  const before = await agents()
  assert.equal(before.codex.available, true)
  assert.equal(before.claude.available, false)
  assert.match(before.claude.reason, /Not checked/)
  assert.equal(before.cline.found, false)

  for (const id of ['claude', 'copilot']) {
    const result = await executor.cli('agent', 'check', id)
    assert.equal(result.code, 0, result.output)
  }
  const listed = await executor.cli('agent', 'list')
  assert.match(listed.output, /claude\tready/)
  assert.match(listed.output, /copilot\tready/)
  // A running executor tells the service when it connects again.
  await executor.stop()
  executor.start()
  await until(async () => (await agents()).claude?.available && (await agents()).copilot.available, 'the new report')
})

test('a destination the folder does not permit blocks the task and says why', async () => {
  const { body } = await submit('agents-key-blocked', 'claude')
  const blocked = await until(async () => {
    const task = await service.task(body.id)
    return task.status_reason && task
  }, 'a reason')
  assert.equal(blocked.status, 'waiting')
  assert.match(blocked.status_reason, /anthropic.*does not permit/)
  assert.equal(blocked.attempts.length, 0)

  // Work behind a blocked task still runs.
  const codex = await submit('agents-key-behind', 'codex')
  assert.equal((await finish(codex.body.id)).status, 'succeeded')

  await executor.cli('repo', 'allow', repository.directory, 'openai,anthropic,github')
  const done = await finish(body.id)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.attempts[0].agent, 'claude')
  assert.equal(done.attempts[0].result.usage.totalTokens, 150)
})

for (const agent of ['claude', 'copilot']) {
  test(`${agent}: declining stops the action, accepting runs it, cancelling ends the run`, async () => {
    const declined = await finish((await submit(`${agent}-decline-key`, agent)).body.id, 'decline')
    assert.equal(declined.status, 'failed')
    assert.deepEqual(declined.attempts[0].result.files, [])

    const accepted = await finish((await submit(`${agent}-accept-key`, agent)).body.id)
    assert.equal(accepted.status, 'succeeded')
    assert.equal(accepted.approvals[0].kind, 'command')
    assert.equal(accepted.attempts[0].result.usage.totalTokens, 150)

    const slow = await submit(`${agent}-cancel-key`, agent, 'slow work')
    await until(async () => (await service.task(slow.body.id)).attempts[0]?.thread_id, 'the session')
    await service.call(`/api/tasks/${slow.body.id}/cancel`, { method: 'POST' })
    assert.equal((await finish(slow.body.id)).status, 'cancelled')
  })
}

test('a follow-up may hand the task to another agent on the same branch', async () => {
  const first = await finish((await submit('handoff-key-0001', 'claude')).body.id, 'decline')
  await service.call(`/api/tasks/${first.id}/follow-ups`,
    { method: 'POST', body: { instruction: 'try again', agent: 'copilot' }, headers: { 'idempotency-key': 'handoff-follow-1' } })
  const second = await until(async () => {
    const task = await finish(first.id)
    return task.attempts.length === 2 && task
  }, 'the second attempt')
  assert.equal(second.status, 'succeeded')
  assert.deepEqual(second.attempts.map(a => a.agent), ['claude', 'copilot'])
  assert.equal(second.attempts[1].branch, second.attempts[0].branch)
})

test('the MCP server has the same authority as the Cockpit and nothing more', async () => {
  const child = spawn(process.execPath, ['executor/cli.mjs', 'mcp'], { cwd: root, env: executor.env })
  const replies = new Map()
  createInterface({ input: child.stdout }).on('line', line => { const m = JSON.parse(line); replies.set(m.id, m) })
  let next = 0
  const rpc = async (method, params) => {
    const id = ++next
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    return until(async () => replies.get(id), method)
  }
  const tool = async (name, args) => {
    const { result } = await rpc('tools/call', { name, arguments: args })
    return { ...result, data: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) }
  }
  try {
    assert.equal((await rpc('initialize', {})).result.serverInfo.name, 'nightshift')
    const names = (await rpc('tools/list', {})).result.tools.map(t => t.name)
    assert.equal(names.length, 4)
    assert.equal(names.some(n => /shell|exec|approv/.test(n)), false)
    assert.match((await tool('run_shell', { command: 'ls' })).data, /Unsupported/)

    const workspace = await tool('nightshift_workspace', {})
    assert.equal(workspace.data.repositories[0].id, repositoryId)
    const request = { requestId: 'mcp-request-0001', repositoryId, instruction: 'fix the sum', testCommand: 'node --test' }
    const one = await tool('nightshift_submit_task', request)
    const two = await tool('nightshift_submit_task', request)
    assert.equal(one.data.id, two.data.id)
    assert.match((await tool('nightshift_submit_task', { ...request, sandbox: 'none' })).data, /Unsupported argument/)
    assert.equal((await tool('nightshift_submit_task', { ...request, repositoryId: 'repo_other', requestId: 'mcp-request-0002' })).data,
      'Unknown repository')
    assert.equal((await finish(one.data.id)).status, 'succeeded')
    assert.equal((await tool('nightshift_task', { taskId: one.data.id })).data.attempts.length, 1)
  } finally {
    child.kill()
  }
})
