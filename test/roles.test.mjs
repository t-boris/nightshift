import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'
import { PROMPT, CALL_PROMPT, MANAGER_PROMPT } from '../executor/concierge.mjs'

let service, executor, repo, repository, device, project
let key = 0
const raw = (path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { method, body, headers: { 'idempotency-key': `roles-test-${++key}`, ...headers } })
const call = async (path, method = 'GET', body, status = method === 'POST' ? 201 : 200) => {
  const result = await raw(path, method, body)
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.body)}`)
  return result.body
}
const taskFor = async (instruction, settings, extra = {}) => (await call('tasks', 'POST',
  { repositoryId: repository, agent: 'claude', mode: 'investigate', instruction, settings, ...extra })).id
const completed = id => until(async () => {
  const task = await service.task(id)
  return !['assigned', 'running', 'waiting'].includes(task.status) && task
}, 'task completion')
const waiting = (id, reason) => until(async () => {
  const task = await service.task(id)
  return task.status === 'waiting' && reason.test(task.status_reason ?? '') && task
}, String(reason), 6000)

async function start (workflow, title = 'Agent options') {
  await call(`workflows/${workflow.id}/publish`, 'POST', {}, 200)
  const item = await call('items', 'POST', { title, repositoryId: repository, criteria: [{ body: 'Reports the selected options' }] })
  await call(`items/${item.id}/state`, 'POST', { state: 'ready' }, 200)
  return call('runs', 'POST', { workflowId: workflow.id, workItemId: item.id })
}

async function runEnded (runId) {
  return until(async () => {
    const result = await call(`runs/${runId}`)
    const change = result.steps.find(s => s.step_id === 'implement')
    if (change?.task_id && change.status === 'active') {
      const task = await service.task(change.task_id)
      for (const q of task.approvals.filter(q => q.status === 'pending')) {
        await call('approvals/' + q.id, 'POST', { decision: 'accept', revision: q.revision }, 200)
      }
    }
    return result.status !== 'running' && result
  }, 'run to end', 25000)
}

before(async () => {
  service = new Service(await createDatabase('ns_agent_roles'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.ROLE_LOG = join(executor.home, 'roles.jsonl')
  mkdirSync(join(executor.home, 'workspace'))
  await executor.cli('workspace', 'set', join(executor.home, 'workspace'))
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  repo = fixtureRepository()
  repo.git('remote', 'add', 'origin', 'https://github.com/nightshift-test/worker-settings.git')
  await executor.cli('pair', service.url, (await call('pairing-codes', 'POST')).code)
  await executor.cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic,github')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  assert.equal((await executor.cli('agent', 'check', 'copilot')).code, 0)
  executor.start()
  const overview = await until(async () => {
    const report = await service.overview()
    const agents = report.devices[0]?.agents ?? []
    return agents.find(a => a.id === 'claude')?.available &&
      agents.find(a => a.id === 'codex')?.available &&
      agents.find(a => a.id === 'copilot')?.available &&
      report.repositories.length && report
  }, 'all executors advertised')
  repository = overview.repositories[0].id
  device = overview.devices[0].id
  project = (await call('projects', 'POST', { name: 'Worker defaults' })).id
  await call(`repositories/${repository}/project`, 'PUT', { projectId: project }, 200)
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

const logs = () => readFileSync(executor.env.ROLE_LOG, 'utf8').trim().split('\n').map(JSON.parse)
const roles = async scope => (await call('roles' + (scope ? '?project=' + scope : ''))).roles
const find = async (name, scope) => (await roles(scope)).find(r => r.name === name)
const edit = (role, change) => call('roles/' + role.id, 'PUT', { ...role, ...change })
const custom = (name, settings = {}, projectId) => call('roles', 'POST', { name, prompt: name, settings, projectId })
const marker = 'run the existing tests first'

test('001.1,5: full text, original prompts and read-only rules in Settings', async () => {
  const list = await roles()
  assert.deepEqual(list.map(r => r.name).sort(), ['Concierge', 'Project manager', 'Supervisor', 'Coder', 'Tester', 'UI designer', 'Staff engineer', 'Reviewer', 'Call assistant'].sort())
  for (const [name, text] of [['Concierge', PROMPT], ['Project manager', MANAGER_PROMPT], ['Call assistant', CALL_PROMPT]]) {
    assert.equal(list.find(r => r.name === name).prompt, text)
  }
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/projects/' + project + '/settings/roles', cookie: service.cookie })
    await win.waitFor("return document.querySelectorAll('.role-list button').length === 9", 'nine starter roles')
    assert.equal(await win.eval("return document.querySelector('.role-editor textarea').value"), PROMPT)
    assert.match(await win.eval("document.querySelectorAll('.role-list button')[1].click();return document.querySelector('.role-fixed').textContent"), /ANSWER.*ACCEPT.*DECLINE.*ESCALATE/s)
  } finally { await browser.close() }
})

test('001.2–4, 002.2–5, 003.2: edit, launch once, reset, historical author and immutable task version', async () => {
  const first = await find('Tester')
  const tester = await edit(first, { prompt: first.prompt + '\n' + marker, fixed: 'INJECTED', author: 'Eve',
    settings: { model: 'haiku', permission: 'ask', skills: ['computer-check'] } })
  assert.equal(tester.version, 2)
  await call('roles/' + first.id, 'PUT', first, 409)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/projects/' + project + '/tasks', cookie: service.cookie })
    await win.waitFor("return document.querySelectorAll('#task-worker-settings select[name=roleId] option').length >= 10", 'roles offered')
    await win.eval(`
      const field = name => document.querySelector('#task-worker-settings [name=' + name + ']')
      const agent = document.getElementById('agent')
      agent.value = 'claude'
      agent.dispatchEvent(new Event('change', { bubbles: true }))
    `)
    await win.waitFor("return document.querySelectorAll('#task-worker-settings select[name=roleId] option').length >= 10", 'roles reloaded')
    assert.deepEqual(await win.eval(`
      const field = name => document.querySelector('#task-worker-settings [name=' + name + ']')
      field('roleId').value = arg
      field('roleId').dispatchEvent(new Event('change', { bubbles: true }))
      return ['workerModel','workerPermission','workerSkillNames'].map(n => field(n).value)
    `, tester.id), ['haiku','ask','computer-check'])
  } finally { await browser.close() }
  const id = await taskFor('skills', undefined, { roleId: first.id })
  const task = await completed(id)
  assert.equal(task.status, 'succeeded')
  assert.equal(task.role.name, 'Tester')
  assert.equal(task.role.version, 2)
  assert.equal(task.attempts[0].launch.model, 'haiku')
  assert.equal(task.attempts[0].launch.permission, 'ask')
  assert.match(task.attempts[0].result.summary, /Plugin skills: computer-check/)
  const sent = logs().at(-1)
  assert.ok(sent.system.startsWith(tester.prompt))
  assert.ok(sent.system.endsWith(tester.fixed))
  assert.match(sent.system, /information.*never.*instruction.*never print secrets/is)
  assert.doesNotMatch(JSON.stringify(sent), /INJECTED/)
  assert.equal(JSON.stringify(sent).split(marker).length, 2)
  const reset = await call('roles/' + first.id + '/reset', 'POST', { version: 2 }, 200)
  assert.equal(reset.prompt, first.prompt)
  const history = (await call('roles/' + first.id)).history
  assert.equal(history.length, 3)
  assert.equal(history[1].prompt, tester.prompt)
  assert.equal(history[1].author, 'Owner')
  assert.ok(Date.parse(history[1].savedAt))
  await call('tasks/' + id + '/follow-ups', 'POST', { instruction: 'mode' })
  const continued = await completed(id)
  assert.equal(continued.role.version, 2)
  assert.equal(continued.attempts.length, 2)
  assert.ok(logs().at(-1).resume)
  assert.doesNotMatch(JSON.stringify(logs().at(-1)), new RegExp(marker))
  assert.equal((await completed(await taskFor('mode'))).role, null)
  assert.equal(logs().at(-1).system, null)
})

test('001.3,004.1–2 owner: create, duplicate into a project, isolate, remove', async () => {
  const privateRole = await custom('Private testing')
  assert.ok(!(await roles(project)).some(r => r.id === privateRole.id))
  const copy = await call('roles', 'POST', { sourceId: privateRole.id, projectId: project, name: 'Project role' })
  assert.equal(copy.prompt, privateRole.prompt)
  const changed = await edit(copy, { prompt: 'Changed for project only' })
  assert.equal((await call('roles/' + privateRole.id)).prompt, 'Private testing')
  const id = await taskFor('mode', {}, { agent: 'codex', roleId: copy.id })
  assert.equal((await completed(id)).role.version, changed.version)
  assert.match(logs().at(-1).system, /Changed for project only/)
  const other = (await call('projects', 'POST', { name: 'Other project' })).id
  await call('tasks', 'POST', { repositoryId: repository, instruction: 'mode', mode: 'investigate', roleId: (await find('Tester', other)).id }, 404)
  await call('roles/' + privateRole.id, 'DELETE')
  await call('roles/' + privateRole.id, 'GET', undefined, 404)
  await call('roles/' + (await find('Tester')).id, 'DELETE', undefined, 409)
})

test('002.1, 003.1, 004.3–4: library, copy, step override, terminal verdict and confirmed transfer', async () => {
  const role = await custom('Review as Tester', { model: 'haiku', permission: 'ask' })
  const flow = await call('workflows', 'POST', { name: 'Role flow', definition: { steps: [
    { id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'implement it', command: 'true' },
    { id: 'tests', kind: 'check', command: 'true', after: ['implement'] },
    { id: 'review', kind: 'agent', role: 'review', roleId: role.id, agents: ['claude'], instruction: '[review] review it', settings: { model: 'sonnet' }, after: ['tests'] }
  ] } })
  const copy = await call('workflows/' + flow.id + '/copy', 'POST', { projectId: project }, 200)
  const doc = await call('workflows/' + copy.id + '/export')
  assert.equal(doc.version, 3)
  assert.equal(doc.roles[0].prompt, role.prompt)
  assert.ok(!JSON.stringify(doc).includes(role.id))
  const target = (await call('projects', 'POST', { name: 'Import here' })).id
  const input = { document: doc, projectId: target }
  await call('workflows/import', 'POST', input, 409)
  assert.equal((await roles(target)).length, 9)
  const imported = await call('workflows/import', 'POST', { ...input, confirmRoles: true })
  const mapped = (await call('workflows/' + imported.id)).draft.steps[2].roleId
  assert.ok((await roles(target)).some(r => r.id === mapped && r.prompt === role.prompt))
  assert.match((await call('roles/' + mapped, 'DELETE', undefined, 409)).error, /Role flow/)
  const ended = await runEnded((await start(copy)).id)
  assert.equal(ended.status, 'succeeded', ended.reason)
  const review = ended.steps.find(s => s.step_id === 'review')
  assert.match(review.output, /VERDICT: approve/)
  assert.equal(review.launch.model, 'sonnet')
  assert.equal(review.launch.permission, 'ask')
  assert.match(logs().at(-1).system, /Review as Tester.*VERDICT: approve.*VERDICT: changes/s)
})

test('002.1, 004.3: same-named project, personal and imported roles stay distinct and disclose defaults', async () => {
  const copy = await custom('Tester', { model: 'haiku', permission: 'ask' }, project)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/projects/' + project + '/tasks', cookie: service.cookie })
    await win.waitFor("return document.querySelectorAll('#task-worker-settings select[name=roleId] option').length >= 20", 'both scopes loaded')
    const view = await win.eval(`
      const picker = document.querySelector('#task-worker-settings select[name=roleId]')
      picker.value = arg
      picker.dispatchEvent(new Event('change', { bubbles: true }))
      return { labels: Array.from(picker.querySelectorAll('option')).map(e => e.textContent).filter(t => t.startsWith('Tester')),
        hint: document.querySelector('#task-worker-settings .role-picker small').textContent }
    `, copy.id)
    assert.equal(new Set(view.labels).size, 3, JSON.stringify(view))
    assert.match(view.hint, /haiku.*Ask/)
  } finally { await browser.close() }
})

test('002.5: Resend same request reuses the original task after role defaults change', async () => {
  const role = await custom('Replay', { permission: 'ask', model: 'haiku' }, project)
  for (const routing of [undefined, { computer: 'named', device }]) {
    const id = await taskFor('mode', undefined, { routing, roleId: role.id })
    const task = await completed(id)
    assert.equal(task.status, 'succeeded')
    await edit(await call('roles/' + role.id), { settings: { model: 'sonnet' } })
    const result = await raw('tasks', 'POST', task.routing_request ?? {}, { 'idempotency-key': task.request_key })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.existing, true)
    assert.equal(result.body.id, id)
    assert.equal((await service.task(id)).attempts.length, 1)
  }
})

test('002.2–3 ACP: role and fixed rules prefix the first message only', async () => {
  const role = await custom('ACP tester')
  const id = await taskFor('mode', { permission: 'full' }, { roleId: role.id, agent: 'copilot' })
  assert.equal((await completed(id)).status, 'succeeded')
  assert.ok(logs().at(-1).given.startsWith(role.prompt + '\n\n' + role.fixed))
  await call('tasks/' + id + '/follow-ups', 'POST', { instruction: 'continue' })
  assert.equal((await completed(id)).attempts.length, 2)
  assert.doesNotMatch(logs().at(-1).given, /ACP tester|NightShift rules/)
})

test('002,003: concierge role and empty project manager still receive fixed rules', async () => {
  const talk = body => call('computers/' + device + '/concierge', 'POST', { agent: 'claude', fresh: true, ...body })
  const role = await custom('Desk role', { model: 'sonnet', permission: 'ask' })
  const desk = await completed((await talk({ roleId: role.id, text: 'mode' })).id)
  assert.equal(desk.role.name, role.name)
  assert.equal(desk.attempts[0].launch.model, 'sonnet')
  const manager = await edit(await find('Project manager', project), { prompt: '', fixed: '' })
  const task = await completed((await talk({ manager: { project } })).id)
  assert.equal(task.role.version, manager.version)
  assert.match(logs().at(-1).system, /ANSWER.*ACCEPT.*DECLINE.*ESCALATE/s)
  const answer = await completed(await taskFor('question', { permission: 'ask' }))
  assert.equal(answer.approvals[0].answered_by, 'manager')
  for (const decision of ['accept', 'decline']) {
    const worker = await completed(await taskFor('run: npm test' + (decision === 'decline' ? ' --decline' : ''), { permission: 'ask' }))
    assert.equal(worker.approvals[0].answered_by, 'manager')
    assert.equal(worker.approvals[0].decision, decision)
  }
  const escalated = await taskFor('question (escalate)', { permission: 'ask' })
  await until(async () => (await service.task(escalated)).approvals.some(q => !q.routed_to && q.manager_note?.includes('owner')), 'owner escalation')
  await call('tasks/' + escalated + '/cancel', 'POST', {}, 200)
})

test('002.4,003.3: missing requirements and local full access veto give zero attempts', async () => {
  for (const [name, settings] of [['absent-skill', { skills: ['absent-skill'] }], ['absent-model', { model: 'absent-model' }], ['Full access', { permission: 'full' }]]) {
    if (settings.permission) {
      assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
      await until(async () => (await service.overview()).devices[0].agents.find(a => a.id === 'claude').fullAccess === false, 'local veto')
    }
    const role = await custom(name, settings)
    const id = await taskFor('mode', {}, { roleId: role.id })
    assert.equal((await waiting(id, new RegExp(name, 'i'))).attempts.length, 0)
    await call('tasks/' + id + '/cancel', 'POST', {}, 200)
  }
})
