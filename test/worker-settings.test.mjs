import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repo, repository, device, project
let key = 0
const call = async (path, method = 'GET', body, status = method === 'POST' ? 201 : 200) => {
  const result = await service.call('/api/' + path, { method, body, headers: { 'idempotency-key': `f82-test-${++key}` } })
  assert.equal(result.status, status, JSON.stringify(result.body))
  return result.body
}
const taskFor = async (instruction, settings) => (await call('tasks', 'POST',
  { repositoryId: repository, agent: 'claude', mode: 'investigate', instruction, settings })).id
const settings = worker => call('projects/' + project, 'PATCH', { settings: { worker } })
const completed = id => until(async () => {
  const task = await service.task(id)
  return !['assigned', 'running', 'waiting'].includes(task.status) && task
}, 'task completion')
const waiting = (id, reason) => until(async () => {
  const task = await service.task(id)
  return task.status === 'waiting' && reason.test(task.status_reason) && task
}, String(reason), 4500)

before(async () => {
  service = new Service(await createDatabase('ns_worker_settings'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  repo = fixtureRepository()
  await executor.cli('pair', service.url, (await call('pairing-codes', 'POST')).code)
  await executor.cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  executor.start()
  const overview = await until(async () => {
    const report = await service.overview()
    return report.devices[0]?.agents?.find(a => a.id === 'claude')?.available && report.repositories.length && report
  }, 'both executors advertised')
  repository = overview.repositories[0].id
  device = overview.devices[0].id
  project = (await call('projects', 'POST', { name: 'Worker defaults' })).id
  await call(`repositories/${repository}/project`, 'PUT', { projectId: project })
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

test('ordinary tasks inherit each project setting, and can explicitly clear or override it', async () => {
  await settings({ model: 'sonnet', permission: 'ask', skills: ['computer-check'] })
  const source = (await service.overview()).projects.find(p => p.id === project).settings
  assert.deepEqual(source.worker, { model: 'sonnet', permission: 'ask', skills: ['computer-check'] })
  const inherited = await completed(await taskFor('skills'))
  assert.equal(inherited.status, 'succeeded')
  assert.deepEqual(inherited.attempts[0].launch, { model: 'sonnet', permission: 'ask', skills: ['computer-check'] })
  assert.match(inherited.attempts[0].result.summary, /Plugin skills: computer-check\. Skill tool: true/)
  const chosen = await completed(await taskFor('mode', { model: 'haiku', permission: 'auto', skills: [] }))
  assert.match(chosen.attempts[0].result.summary, /Permission mode: auto\. Model: haiku/)
  assert.deepEqual(chosen.attempts[0].launch, { model: 'haiku', permission: 'auto', skills: [] })
})

test('model and skill requirements wait with no attempted launch, including workflow and automatic routing', async () => {
  await settings({})
  const model = await taskFor('mode', { model: 'no-such-model', permission: 'ask' })
  assert.deepEqual((await waiting(model, /model "no-such-model"/)).attempts, [])
  await call(`tasks/${model}/cancel`, 'POST', {}, 200)
  const flow = await call('workflows', 'POST', { name: 'Missing skill', definition: { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'skills', labels: ['tool:git'],
      settings: { skills: ['no-such-skill'] } }
  ] } })
  const run = await start(flow)
  const row = await until(async () => (await call(`runs/${run.id}`)).steps[0], 'workflow step')
  assert.deepEqual((await waiting(row.task_id, /skill "no-such-skill"/)).attempts, [])
  await call(`runs/${run.id}/stop`, 'POST', {}, 200)
})

test('a locally disallowed full choice waits while a legacy launch still asks', async () => {
  const change = async allowed => {
    assert.equal((await executor.cli('concierge', 'full-access', 'claude', allowed ? 'on' : 'off')).code, 0)
    await until(async () => (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'claude')?.fullAccess === allowed, 'permission report', 30000)
  }
  await settings({})
  await change(false)
  try {
    const denied = await taskFor('mode', { permission: 'full' })
    assert.deepEqual((await waiting(denied, /Full access.*not allowed/)).attempts, [])
    await call(`tasks/${denied}/cancel`, 'POST', {}, 200)
    assert.match((await completed(await taskFor('mode'))).attempts[0].result.summary, /Permission mode: default/)
  } finally { await change(true) }
})

async function start (workflow) {
  await call(`workflows/${workflow.id}/publish`, 'POST', {}, 200)
  const item = await call('items', 'POST', { title: 'Agent options', repositoryId: repository, criteria: [{ body: 'Reports the selected options' }] })
  await call(`items/${item.id}/state`, 'POST', { state: 'ready' }, 200)
  return call('runs', 'POST', { workflowId: workflow.id, workItemId: item.id })
}

test('a v2 workflow preserves options on a project copy and starts Claude and Codex with distinct settings', async () => {
  await settings({ permission: 'ask' })
  const definition = { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'mode', settings: { model: 'haiku' } },
    { id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'skills', command: 'true', after: ['plan'],
      settings: { model: 'gpt-5.4-mini', permission: 'auto', skills: ['computer-check'] } }
  ] }
  const workflow = await call('workflows', 'POST', { name: 'Two configured agents', definition })
  const document = await call(`workflows/${workflow.id}/export`)
  assert.equal(document.version, 2)
  assert.deepEqual(document.definition.steps.map(s => s.settings), definition.steps.map(s => s.settings))
  const old = await call('workflows/import', 'POST', { document: { ...document, version: 1, definition: { steps: [
    { ...definition.steps[0], settings: undefined }
  ] } } })
  assert.equal((await call(`workflows/${old.id}`)).draft.steps[0].settings, undefined)
  const copy = await call('workflows/import', 'POST', { projectId: project, document })
  await call(`workflows/${copy.id}`, 'PUT', { definition })
  const run = await start(copy)
  const ended = await until(async () => {
    const result = await call(`runs/${run.id}`)
    return result.status !== 'running' && result
  }, 'both steps to finish')
  assert.equal(ended.status, 'succeeded')
  const [plan, implement] = await Promise.all(ended.steps.map(s => service.task(s.task_id)))
  assert.match(plan.attempts[0].result.summary, /Permission mode: default\. Model: haiku/)
  assert.match(implement.attempts[0].result.summary, /Codex skills: computer-check/)
  assert.deepEqual(plan.attempts[0].launch, { model: 'haiku', permission: 'ask', skills: [] })
  assert.deepEqual(implement.attempts[0].launch, { model: 'gpt-5.4-mini', permission: 'auto', skills: ['computer-check'] })
})
