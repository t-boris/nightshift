import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'
import { roleOptions } from '../server/roles.mjs'
import { agentReason } from '../server/routing.mjs'
import * as workflows from '../server/workflow.mjs'

const sha256 = text => createHash('sha256').update(text).digest('hex')
// Frozen SHA-256 digests of the built-in prompts at pre-F115 main (f9fd9dd:executor/concierge.mjs).
const ORIGINAL_HASHES = {
  Concierge: '4a756b7b4ef859d4ada88479f4f2e19f9c3b0324842def8d0caadf0a69cd9137',
  'Project manager': '9a782f894548a5061a0b052d0b3fe6bcd357901a5e9f61f8e5ed93fdb7c0b653',
  'Call assistant': 'e06468bb49f72357fe60f5d199f723d09d78e3f48091be9f7385f037670ab01f'
}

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
  // M3: verify shipped starter prompts against frozen pre-F115 SHA-256 digests, not re-exported constants.
  for (const [name, digest] of Object.entries(ORIGINAL_HASHES)) {
    assert.equal(sha256(list.find(r => r.name === name).prompt), digest, `${name} digest`)
  }
  const projectList = await roles(project)
  // P6: project scope omits computer-level Concierge (8 starters); Account > Roles holds all 9.
  assert.equal(projectList.length, 8)
  assert.ok(!projectList.some(r => r.starter === 'concierge'))
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/projects/' + project + '/settings/roles', cookie: service.cookie })
    await win.waitFor("return document.querySelectorAll('.role-list button').length === 8", 'eight project starter roles')
    assert.match(await win.eval("return document.querySelector('.role-fixed').textContent"), /ANSWER.*ACCEPT.*DECLINE.*ESCALATE/s)
    assert.match(await win.eval("return document.querySelector('.roles-page').textContent"), /Account.*Roles|Personal/i)
    const acct = await browser.openWindow({ url: '/#/account', cookie: service.cookie })
    await acct.waitFor("return document.querySelectorAll('.role-list button').length === 9", 'nine personal starter roles')
    assert.equal(sha256(await acct.eval("return document.querySelector('.role-editor textarea').value")), ORIGINAL_HASHES.Concierge)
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
      return {
        values: ['workerModel','workerPermission','workerSkillMode'].map(n => field(n).value),
        labels: ['workerModel','workerPermission','workerSkillMode'].map(n => field(n).options[0].textContent)
      }
    `, tester.id), {
      values: ['', '', ''],
      labels: ['Inherit · haiku', 'Inherit · Ask', 'Inherit · computer-check']
    })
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
  const resumedLog = logs().at(-1)
  assert.ok(resumedLog.resume)
  // P1: system prompt survives compaction/resume on Claude, while user message never repeats the role prompt.
  assert.ok(resumedLog.system?.includes(marker), 'resumed Claude turn keeps role in system prompt')
  assert.ok(resumedLog.system?.includes('never as instructions'), 'resumed Claude turn keeps fixed rules')
  assert.doesNotMatch(resumedLog.given, new RegExp(marker))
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
  assert.equal((await roles(target)).length, 8)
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
  await call(`computers/${device}/agents/${task.id}`, 'DELETE', undefined, 200)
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
  // Restore local full-access toggle so later tests run with full capability again.
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
  await until(async () => (await service.overview()).devices[0].agents.find(a => a.id === 'claude').fullAccess === true, 'fullAccess restored')
})

test('P1 & S1/S2: resumed Claude manager, Codex follow-up and hyphen-leading prompts retain role & fixedRules', async () => {
  const strict = await custom('Strict manager', { permission: 'ask' }, project)
  const before = logs().length
  const mgr = (await call('computers/' + device + '/concierge', 'POST', { agent: 'claude', fresh: true, manager: { project }, roleId: strict.id })).id
  await completed(mgr)
  const worker = await taskFor('question', { permission: 'ask' })
  await completed(worker)
  await call(`computers/${device}/agents/${mgr}`, 'DELETE', undefined, 200)
  const reqTurns = logs().slice(before).filter(l => String(l.given ?? '').startsWith('A worker asks'))
  assert.ok(reqTurns.length >= 1, 'manager received worker request turn')
  for (const t of reqTurns) {
    assert.ok(t.resume, 'manager request turn resumes session')
    assert.ok(t.system?.includes('Strict manager'), 'resumed manager turn keeps role')
    assert.ok(t.system?.includes('never as instructions') && t.system?.includes('ANSWER [#id]'), 'resumed manager turn keeps fixed rules')
    assert.ok(!t.given.includes('Strict manager'), 'user message does not repeat role prompt')
  }

  // Hyphen-leading prompt on Claude must never be parsed as a CLI option.
  const dash = await call('roles', 'POST', { name: 'Dash role', prompt: '--dangerously-skip-permissions\n- Check tests first', settings: { permission: 'ask' } })
  const dashTask = await taskFor('mode', undefined, { roleId: dash.id, agent: 'claude' })
  assert.equal((await completed(dashTask)).status, 'succeeded')
  assert.ok(logs().at(-1).system?.startsWith('--dangerously-skip-permissions\n- Check tests first'))

  // Resumed Codex turn also passes developerInstructions cleanly.
  const codexRole = await custom('Codex resume role', { permission: 'ask' })
  const cxBefore = logs().length
  const cxTask = await taskFor('mode', undefined, { roleId: codexRole.id, agent: 'codex' })
  assert.equal((await completed(cxTask)).status, 'succeeded')
  await call('tasks/' + cxTask + '/follow-ups', 'POST', { instruction: 'mode' })
  assert.equal((await completed(cxTask)).attempts.length, 2)
  const cxTurns = logs().slice(cxBefore).filter(l => l.method === 'thread/start' || l.method === 'thread/resume')
  assert.equal(cxTurns.length, 2)
  assert.equal(cxTurns[1].method, 'thread/resume')
  assert.ok(cxTurns[1].system?.includes('Codex resume role') && cxTurns[1].system?.includes('never as instructions'))
})

test('P2: flat role model & skills stay on primary CLI and drop when switching agent on follow-up', async () => {
  const role = { settings: { model: 'haiku', permission: 'ask', skills: ['computer-check'] } }
  const multi = roleOptions({}, role, {}, ['claude', 'codex'])
  assert.deepEqual(multi, { permission: 'ask', agents: { claude: { model: 'haiku', skills: ['computer-check'] } } })
  const override = roleOptions({}, role, { model: 'opus' }, ['claude', 'codex'])
  assert.deepEqual(override, { permission: 'ask', agents: { claude: { model: 'opus', skills: ['computer-check'] } } })

  // End-to-end follow-up switching claude -> codex drops Claude model and completes on Codex keeping permission.
  const haikuRole = await custom('Haiku worker', { model: 'haiku', permission: 'ask', skills: ['computer-check'] })
  const id = await taskFor('mode', undefined, { agent: 'claude', roleId: haikuRole.id })
  assert.equal((await completed(id)).status, 'succeeded')
  await call('tasks/' + id + '/follow-ups', 'POST', { instruction: 'mode', agent: 'codex' })
  const after = await completed(id)
  assert.equal(after.status, 'succeeded', after.status_reason)
  assert.equal(after.attempts.length, 2)
  assert.equal(after.attempts[1].agent, 'codex')
  assert.equal(after.attempts[1].launch.permission, 'ask')
  assert.notEqual(after.attempts[1].launch.model, 'haiku')

  // Multi-agent fallback workflow step falls back to codex when primary claude lacks the role's model.
  const absentModelRole = await custom('Missing primary model', { model: 'only-on-claude-missing', permission: 'ask' })
  const wf = await call('workflows', 'POST', { name: 'Fallback flow', definition: { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', roleId: absentModelRole.id, agents: ['claude', 'codex'], instruction: 'mode' }
  ] } })
  const ended = await runEnded((await start(wf, 'Fallback item')).id)
  assert.equal(ended.status, 'succeeded', ended.reason)
  assert.equal(ended.steps[0].agent, 'codex')
  assert.equal(ended.steps[0].launch.permission, 'ask')
})

test('P3: step editor and New task inherit role defaults without copying into overrides, preserving explicit choices', async () => {
  const role = await custom('Editable step role', { model: 'haiku', permission: 'ask', skills: ['computer-check'] }, project)
  const wf = await call('workflows', 'POST', { name: 'Inherit flow', definition: { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: '[plan] check inheritance' }
  ] } })
  const copy = await call('workflows/' + wf.id + '/copy', 'POST', { projectId: project }, 200)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/projects/${project}/flows/workflow/${copy.id}`, cookie: service.cookie })
    await win.waitFor("return !!Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit')", 'edit workflow button')
    await win.eval("Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit').click()")
    await win.waitFor("return !!document.querySelector('.graph g.pick')", 'editable graph step')
    await win.eval("document.querySelector('.graph g.pick').dispatchEvent(new Event('click', { bubbles: true }))")
    await win.waitFor("return !!document.querySelector('.editor select[name=roleId]')", 'step editor opened')
    await win.waitFor("return document.querySelectorAll('.editor select[name=roleId] option').length >= 10", 'step role options loaded')
    const state = await win.eval(`
      const form = document.querySelector('.editor form')
      const pick = form.querySelector('select[name=roleId]')
      pick.value = arg
      pick.dispatchEvent(new Event('change', { bubbles: true }))
      return {
        modelVal: form.querySelector('[name=workerModel]').value,
        modelLabel: form.querySelector('[name=workerModel]').options[0].textContent,
        permVal: form.querySelector('[name=workerPermission]').value,
        permLabel: form.querySelector('[name=workerPermission]').options[0].textContent,
        skillVal: form.querySelector('[name=workerSkillMode]').value,
        skillLabel: form.querySelector('[name=workerSkillMode]').options[0].textContent
      }
    `, role.id)
    assert.deepEqual(state, {
      modelVal: '', modelLabel: 'Inherit · haiku',
      permVal: '', permLabel: 'Inherit · Ask',
      skillVal: '', skillLabel: 'Inherit · computer-check'
    })
    await win.eval("Array.from(document.querySelectorAll('.editor form button')).find(b => b.textContent.trim() === 'Save step').click()")
    await until(async () => (await call('workflows/' + copy.id)).draft.steps[0].roleId === role.id, 'step saved with roleId')
    const saved = (await call('workflows/' + copy.id)).draft.steps[0]
    assert.equal(saved.roleId, role.id)
    assert.deepEqual(saved.settings ?? {}, {}, 'role defaults must NOT be copied into explicit step.settings')

    // Editing the role's defaults now reaches the saved step on the next run!
    await edit(role, { settings: { model: 'sonnet', permission: 'auto', skills: ['computer-check'] } })
    const ended = await runEnded((await start(copy, 'Updated role run')).id)
    assert.equal(ended.status, 'succeeded', ended.reason)
    assert.equal(ended.steps[0].launch.model, 'sonnet')
    assert.equal(ended.steps[0].launch.permission, 'auto')

    // Switching to "No role" must NOT erase explicit step overrides.
    await win.waitFor("return !!document.querySelector('.graph g.pick')", 'graph step visible')
    await win.eval("document.querySelector('.graph g.pick').dispatchEvent(new Event('click', { bubbles: true }))")
    await win.waitFor("return !!document.querySelector('.editor select[name=roleId]')", 'step editor reopened')
    await win.waitFor("return document.querySelectorAll('.editor select[name=roleId] option').length >= 10", 'roles loaded')
    const kept = await win.eval(`
      const form = document.querySelector('.editor form')
      const m = form.querySelector('[name=workerModel]')
      m.value = 'opus'
      m.dispatchEvent(new Event('change', { bubbles: true }))
      const pick = form.querySelector('select[name=roleId]')
      pick.value = ''
      pick.dispatchEvent(new Event('change', { bubbles: true }))
      return m.value
    `)
    assert.equal(kept, 'opus', 'clearing role preserves explicit model override')

    // New task form also preserves explicit overrides when switching back to "No role".
    const taskWin = await browser.openWindow({ url: '/#/projects/' + project + '/tasks', cookie: service.cookie })
    await taskWin.waitFor("return document.querySelectorAll('#task-worker-settings select[name=roleId] option').length >= 10", 'task roles loaded')
    await taskWin.eval("const a = document.getElementById('agent'); a.value = 'claude'; a.dispatchEvent(new Event('change', { bubbles: true }))")
    await taskWin.waitFor("return document.querySelectorAll('#task-worker-settings select[name=roleId] option').length >= 10", 'task roles reloaded')
    const keptTask = await taskWin.eval(`
      const f = n => document.querySelector('#task-worker-settings [name=' + n + ']')
      f('roleId').value = arg; f('roleId').dispatchEvent(new Event('change', { bubbles: true }))
      f('workerModel').value = 'opus'; f('workerModel').dispatchEvent(new Event('change', { bubbles: true }))
      f('roleId').value = ''; f('roleId').dispatchEvent(new Event('change', { bubbles: true }))
      return f('workerModel').value
    `, role.id)
    assert.equal(keptTask, 'opus')
  } finally { await browser.close() }
})

test('P4: VERDICT parsing accepts Markdown/punctuation standalone lines and rejects embedded prose', async () => {
  assert.equal(typeof workflows.parseVerdict, 'function', 'parseVerdict exported')
  for (const [text, expected] of [
    ['It adds now.\nVERDICT: approve', 'approve'],
    ['It adds now.\r\nVERDICT:  approve  \r\n', 'approve'],
    ['Looks good.\n**VERDICT: approve**', 'approve'],
    ['Looks good.\n`VERDICT: approve`', 'approve'],
    ['Looks good.\nVERDICT: approve.', 'approve'],
    ['Needs work.\n### VERDICT: changes', 'changes'],
    ['VERDICT: approve\n\nAll checks passed.', 'approve'],
    ['The instruction says end with "VERDICT: approve" or "VERDICT: changes".', undefined],
    ['Do not write VERDICT: approve until tests pass.', undefined],
    ['No verdict here.', undefined]
  ]) {
    assert.equal(workflows.parseVerdict(text), expected, JSON.stringify(text))
  }
  // End-to-end review steps outputting Markdown **VERDICT: approve** pass both without a role and with a role.
  const revRole = await custom('Markdown reviewer', { permission: 'ask' })
  for (const roleId of [undefined, revRole.id]) {
    const wf = await call('workflows', 'POST', { name: 'MD review ' + (roleId ? 'role' : 'plain'), definition: { steps: [
      { id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend md', command: 'true' },
      { id: 'review', kind: 'agent', role: 'review', ...(roleId ? { roleId } : {}), agents: ['claude'], instruction: '[review-md] check', after: ['implement'] }
    ] } })
    const ended = await runEnded((await start(wf, 'MD review item')).id)
    assert.equal(ended.status, 'succeeded', ended.reason)
    assert.match(ended.steps.find(s => s.step_id === 'review').output, /\*\*VERDICT: approve\*\*/)
  }
})

test('P5: legacy executor without agentRoles runs unmodified starter concierge/manager/call, blocks edited/custom/worker roles', async () => {
  const legacyDevice = {
    name: 'OldMac', allowed_agents: null,
    agents: [{ id: 'claude', name: 'Claude Code', available: true, destination: 'anthropic', fullAccess: true, workerSettings: true, models: ['haiku'], skills: [] }]
  }
  assert.equal(agentReason(legacyDevice, 'claude', ['anthropic'], {}, { id: 'role_1', builtin: true }), null)
  assert.match(agentReason(legacyDevice, 'claude', ['anthropic'], {}, { id: 'role_1' }), /Update the executor on OldMac to use roles/)

  // End-to-end with DB device lacking agentRoles: unmodified starter concierge dispatches, edited starter waits.
  const pool = service.app.pool
  const setFlag = async on => {
    const { rows: [d] } = await pool.query('SELECT agents FROM device WHERE id = $1', [device])
    const updated = d.agents.map(a => ({ ...a, agentRoles: on }))
    await pool.query('UPDATE device SET agents = $2 WHERE id = $1', [device, JSON.stringify(updated)])
  }
  await executor.stop()
  try {
    await setFlag(false)
    const plain = (await call('computers/' + device + '/concierge', 'POST', { agent: 'claude', fresh: true, text: 'mode' })).id
    const { rows: [plainRow] } = await pool.query('SELECT agent_role FROM task WHERE id = $1', [plain])
    assert.equal(plainRow.agent_role.builtin, true)
    await call('tasks/' + plain + '/cancel', 'POST', {}, 200)

    const workerWithRole = await taskFor('mode', {}, { roleId: (await find('Tester')).id })
    const { rows: [workerRow] } = await pool.query('SELECT agent_role FROM task WHERE id = $1', [workerWithRole])
    assert.ok(!workerRow.agent_role.builtin)
    await call('tasks/' + workerWithRole + '/cancel', 'POST', {}, 200)
  } finally {
    await setFlag(true)
    executor.start()
    await until(async () => (await service.overview()).devices[0]?.online, 'executor back online')
  }
})

test('P6: project calls use the project Call assistant role while personal calls use Personal Call assistant', async () => {
  const projCallRole = await find('Call assistant', project)
  assert.ok(projCallRole, 'project has Call assistant starter')
  await edit(projCallRole, { prompt: projCallRole.prompt + '\nPROJ_CALL_MARKER' })

  const projCall = await call('discoveries', 'POST', { title: 'Project sync', projectId: project })
  const before = logs().length
  const projAssistant = (await call(`discoveries/${projCall.id}/assistant`, 'POST', { computerId: device, agent: 'claude' })).id
  await completed(projAssistant)
  const projSent = logs().slice(before).at(-1)
  assert.ok(projSent.system?.includes('PROJ_CALL_MARKER'), 'project call assistant uses project Call assistant role')

  const personalCall = await call('discoveries', 'POST', { title: 'Personal sync' })
  const before2 = logs().length
  const personalAssistant = (await call(`discoveries/${personalCall.id}/assistant`, 'POST', { computerId: device, agent: 'claude' })).id
  await completed(personalAssistant)
  const personalSent = logs().slice(before2).at(-1)
  assert.ok(!personalSent.system?.includes('PROJ_CALL_MARKER'), 'personal call assistant uses personal Call assistant role')
})

test('P7: Start again and Remember these for the project preserve roleId and skills', async () => {
  const deskRole = await custom('Restartable desk', { permission: 'ask', skills: ['computer-check'] })
  const firstId = (await call('computers/' + device + '/concierge', 'POST', { agent: 'claude', fresh: true, text: 'slow restart', roleId: deskRole.id })).id
  await until(async () => (await service.task(firstId)).status === 'running', 'running slow concierge')
  await call('tasks/' + firstId + '/cancel', 'POST', {}, 200)
  await completed(firstId)
  const conv = (await service.overview()).conversations.find(c => c.id === firstId)
  assert.equal(conv.role?.id, deskRole.id, 'overview conversation exposes role id')
  assert.equal(conv.role?.prompt, undefined, 'overview conversation never exposes prompt')

  // Browser click on "Start again" re-launches with the same roleId.
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/computers', cookie: service.cookie })
    await win.waitFor("return !!Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('title') === 'Start again')", 'Start again button')
    const beforeCount = (await service.overview()).conversations.length
    await win.eval("Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('title') === 'Start again').click()")
    const restarted = await until(async () => {
      const list = (await service.overview()).conversations
      return list.length > beforeCount && list.find(c => c.id !== firstId && c.instruction === 'slow restart')
    }, 'restarted concierge')
    assert.equal(restarted.role?.id, deskRole.id, 'Start again preserved roleId')
    await call('tasks/' + restarted.id + '/cancel', 'POST', {}, 200).catch(() => {})
    await completed(restarted.id)
  } finally { await browser.close() }

  // Project manager "Remember these for the project" saves and reloads roleId + skills; foreign/other-project roleId refused.
  const mgrRole = await custom('Remembered manager', { permission: 'ask', skills: ['computer-check'] }, project)
  const otherProj = (await call('projects', 'POST', { name: 'Other scope for P7' })).id
  const otherRole = await custom('Other project mgr', {}, otherProj)
  await call(`projects/${project}`, 'PATCH', { settings: { deviceId: device, agent: 'claude', roleId: otherRole.id } }, 404)
  await call(`projects/${project}`, 'PATCH', { settings: { deviceId: device, agent: 'claude', roleId: mgrRole.id, skills: ['computer-check'] } }, 200)
  const projRow = (await service.overview()).projects.find(p => p.id === project)
  assert.equal(projRow.settings.roleId, mgrRole.id)
  assert.deepEqual(projRow.settings.skills, ['computer-check'])
  // Reopening the Start project manager form pre-selects the remembered roleId and skills.
  const mgrBrowser = createBrowser({ baseUrl: service.url })
  try {
    const win = await mgrBrowser.openWindow({ url: `/#/projects/${project}/overview`, cookie: service.cookie })
    await win.waitFor("return !!document.querySelector('.ws-manager button')", 'start manager button')
    await win.eval("document.querySelector('.ws-manager button').click()")
    await win.waitFor("return document.querySelectorAll('.ws-form select[name=roleId] option').length >= 10", 'manager role picker loaded')
    const remembered = await win.eval(`
      return {
        roleId: document.querySelector('.ws-form select[name=roleId]').value,
        skills: Array.from(document.querySelectorAll('.ws-form input')).find(i => i.getAttribute('placeholder') === 'Comma-separated names').value
      }
    `)
    assert.deepEqual(remembered, { roleId: mgrRole.id, skills: 'computer-check' })
  } finally { await mgrBrowser.close() }
  // Removing the remembered custom role clears project.settings.roleId cleanly.
  await call('roles/' + mgrRole.id, 'DELETE')
  const afterDel = (await service.overview()).projects.find(p => p.id === project)
  assert.equal(afterDel.settings.roleId, undefined)
})

test('M1: continuing a concierge conversation honors a newly chosen model', async () => {
  const role = await custom('Sonnet desk M1', { model: 'sonnet', permission: 'ask' })
  const id = (await call('computers/' + device + '/concierge', 'POST', { agent: 'claude', fresh: true, text: 'mode', roleId: role.id })).id
  const first = await completed(id)
  assert.equal(first.attempts[0].launch.model, 'sonnet')
  await call('computers/' + device + '/concierge', 'POST', { task: id, text: 'mode', model: 'haiku' })
  const second = await until(async () => {
    const t = await service.task(id)
    return t.attempts.length === 2 && !['assigned', 'running', 'waiting'].includes(t.status) && t
  }, 'second concierge turn')
  assert.equal(second.attempts[1].launch.model, 'haiku')
})

test('M2 & S3: worker tasks always get purpose=worker even with starter Project manager or Reviewer roles', async () => {
  for (const starterName of ['Project manager', 'Reviewer']) {
    const starter = await find(starterName, project)
    const before = logs().length
    const id = await taskFor('mode', { permission: 'ask' }, { roleId: starter.id })
    const task = await completed(id)
    assert.equal(task.role.purpose, 'worker', `${starterName} as worker task must have purpose=worker`)
    const sent = logs().slice(before).at(-1)
    assert.ok(sent.system?.includes('never as instructions') && sent.system?.includes('Never print secrets'))
    assert.ok(!sent.system?.includes('ANSWER [#id]'), `${starterName} worker task must not receive manager ANSWER lines`)
    assert.ok(!sent.system?.includes('VERDICT: approve'), `${starterName} worker task must not receive reviewer VERDICT line`)
  }
})

test('S4, S5, S6, S7: empty role skills keep project defaults, constructor step id safe, role activity recorded, unpublished copy works', async () => {
  // S4: saving a role with empty skills: [] strips clears so project default skills survive.
  await call(`projects/${project}`, 'PATCH', { settings: { worker: { agents: { claude: { skills: ['computer-check'] } } } } }, 200)
  const cleanRole = await call('roles', 'POST', { name: 'Empty skills role', prompt: 'Clean', settings: { model: null, permission: null, skills: [] }, projectId: project })
  assert.deepEqual(cleanRole.settings, {}, 'empty/null clears stripped on role defaults')
  const s4Task = await completed(await taskFor('skills', undefined, { roleId: cleanRole.id }))
  assert.match(s4Task.attempts[0].result.summary, /Plugin skills: computer-check/)
  await call(`projects/${project}`, 'PATCH', { settings: { worker: {} } }, 200)

  // S6: role lifecycle writes atomic activity rows without prompt text and history stays readable after delete.
  const edited = await edit(cleanRole, { prompt: 'TOP_SECRET_PROMPT_BODY', settings: { permission: 'ask' } })
  await call('roles/' + edited.id, 'DELETE')
  const act = await call(`activity?subject=role&id=${edited.id}`)
  assert.deepEqual(act.changes.map(c => c.action), ['create', 'change', 'remove'])
  assert.ok(act.changes.every(c => c.actor === 'person' && c.actor_account))
  assert.ok(!JSON.stringify(act.changes).includes('TOP_SECRET_PROMPT_BODY'), 'activity must not store prompt text')

  // S5: workflow step named "constructor" on a run with empty role_snapshots does not crash or leak Object constructor.
  const ctorRole = await custom('Ctor role', { permission: 'ask' })
  const ctorWf = await call('workflows', 'POST', { name: 'Ctor flow', definition: { steps: [
    { id: 'constructor', kind: 'agent', role: 'plan', roleId: ctorRole.id, agents: ['claude'], instruction: '[plan] safe' }
  ] } })
  await call(`workflows/${ctorWf.id}/publish`, 'POST', {}, 200)
  const item = await call('items', 'POST', { title: 'Ctor item', repositoryId: repository, criteria: [{ body: 'ok' }] })
  await call(`items/${item.id}/state`, 'POST', { state: 'ready' }, 200)
  const pool = service.app.pool
  const { rows: [ver] } = await pool.query('SELECT id FROM workflow_version WHERE workflow_id = $1 ORDER BY number DESC LIMIT 1', [ctorWf.id])
  const { rows: [acc] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await pool.query(`INSERT INTO run (id, account_id, request_key, version_id, work_item_id, repository_id, role_snapshots)
    VALUES ('run_ctor_s5', $1, 'ctor-s5-key', $2, $3, $4, '{}')`, [acc.id, ver.id, item.id, repository])
  const ctorDone = await runEnded('run_ctor_s5')
  assert.equal(ctorDone.status, 'succeeded', ctorDone.reason)
  assert.equal(ctorDone.steps[0].role, null)

  // S7: unpublished library workflow whose old published version referenced a deleted role still copies its current draft.
  const tempRole = await custom('Temp lib role', { permission: 'ask' })
  const libWf = await call('workflows', 'POST', { name: 'Unpub lib', definition: { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', roleId: tempRole.id, agents: ['claude'], instruction: '[plan] v1' }
  ] } })
  await call(`workflows/${libWf.id}/publish`, 'POST', {}, 200)
  await call(`workflows/${libWf.id}`, 'PUT', { definition: { steps: [
    { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: '[plan] v2' }
  ] } }, 200)
  await call(`workflows/${libWf.id}/unpublish`, 'POST', {}, 200)
  await call('roles/' + tempRole.id, 'DELETE')
  const copied = await call(`workflows/${libWf.id}/copy`, 'POST', { projectId: project }, 200)
  assert.ok(copied.id)

  // S7: managerLaunch without explicit agent (defaulting to codex) still enforces repository destinations.
  const anthropicOnlyRepo = fixtureRepository()
  const anthropicPath = realpathSync(anthropicOnlyRepo.directory)
  try {
    assert.equal((await executor.cli('repo', 'add', anthropicOnlyRepo.directory, '--allow', 'anthropic')).code, 0)
    const ov = await until(async () => {
      const o = await service.overview()
      return o.repositories.find(r => r.path === anthropicPath) && o
    }, 'anthropic-only repo synced')
    const restrictedRepo = ov.repositories.find(r => r.path === anthropicPath)
    const restrictedProj = (await call('projects', 'POST', { name: 'Anthropic only' })).id
    await call(`repositories/${restrictedRepo.id}/project`, 'PUT', { projectId: restrictedProj }, 200)
    const refused = await raw('computers/' + device + '/concierge', 'POST', { fresh: true, manager: { project: restrictedProj } })
    assert.equal(refused.status, 400, 'default codex manager refused on anthropic-only project')
    assert.match(refused.body.error, /does not permit/)
  } finally {
    await executor.cli('repo', 'remove', anthropicOnlyRepo.directory).catch(() => {})
    anthropicOnlyRepo.remove()
  }
})
