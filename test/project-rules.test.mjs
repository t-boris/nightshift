// F94: real HTTP, executor, worktrees and the three adapter protocols, on one paired computer.
import test, { before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'

let service, executor, device, serial = 0
const projects = []
const repos = []
const call = (path, body, method = 'POST') => service.call('/api/' + path, { method, body })
const computer = async () => (await service.overview()).devices.find(d => d.id === device)
const assign = (repository, projectId) => call('repositories/' + repository + '/project', { projectId }, 'PUT')
before(async () => {
  service = new Service(await createDatabase('ns_project_rules'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  const cli = async (...args) => {
    const result = await executor.cli(...args)
    assert.equal(result.code, 0, result.output)
  }
  await cli('pair', service.url, (await call('pairing-codes')).body.code)
  for (const name of ['Alpha', 'Beta']) {
    const repo = fixtureRepository()
    repos.push(repo)
    await cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic,github')
    const { id } = (await call('projects', { name })).body
    const repositoryId = (await service.overview()).repositories.find(r => !r.project_id).id
    assert.equal((await assign(repositoryId, id)).status, 200)
    projects.push({ id, repositoryId })
  }
  for (const agent of ['claude', 'copilot']) await cli('agent', 'check', agent)
  device = (await service.overview()).devices[0].id
  executor.start()
  await until(async () => (await computer()).online, 'the computer')
})
after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  for (const repo of repos) repo.remove()
})
const answer = (q, extra = {}) => call('approvals/' + q.id, { decision: 'accept', revision: q.revision, ...extra })
const patch = body => call('devices/' + device + '/rules', body, 'PATCH')
const change = async (index, projectId) => patch({ index, revision: (await computer()).rules_revision,
  action: projectId ? 'narrow' : 'remove', projectId })
const done = id => until(async () => {
  const task = await service.task(id)
  return ['succeeded', 'failed', 'cancelled'].includes(task.status) && task
}, 'task ' + id)
const running = new Set()
beforeEach(async () => {
  await call('devices/' + device + '/limits', { allowRules: [] }, 'PATCH')
})
afterEach(async () => {
  for (const id of running) {
    if (!['succeeded', 'failed', 'cancelled'].includes((await service.task(id)).status)) {
      await call('tasks/' + id + '/cancel')
      await done(id)
    }
  }
  running.clear()
})
async function request (n, agent = 'claude', instruction = 'run: npm test', automatic = false) {
  const { body, status } = await service.submit('project-rules-' + ++serial, {
    agent, repositoryId: projects[n].repositoryId, instruction, testCommand: 'node --test', settings: { permission: 'ask' }
  })
  assert.ok(body.id, JSON.stringify({ status, body }))
  running.add(body.id)
  const q = await until(async () => (await service.task(body.id)).approvals[0], agent + ' approval')
  assert.equal(q.status, automatic ? 'answered' : 'pending', agent + ' in ' + n + ': ' + JSON.stringify(q))
  if (automatic) {
    assert.equal(q.answered_by, 'rule')
    assert.equal((await done(body.id)).status, 'succeeded')
  }
  return { ...q, task: body.id }
}
async function finish (q, extra) {
  const result = await answer(q, extra)
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal((await done(q.task)).status, 'succeeded')
}
const only = n => ({ always: 'project', projectId: projects[n].id })

test('F94.1/4: the same npm test on one computer asks only outside Alpha across Claude, Codex shell and ACP variants', async () => {
  const q = await request(0)
  await finish(q, only(0))
  assert.equal((await computer()).allow_rules[0]?.projectId, projects[0].id)
  for (const [agent, instruction] of [['claude', 'run: npm test'], ['codex', 'scope npm'],
    ['copilot', 'scope npm'], ['copilot', 'scope upper'], ['copilot', 'scope args']]) {
    await request(0, agent, instruction, true)
    await finish(await request(1, agent, instruction))
  }
})

test('F94.2/Pass: legacy global npm test → Alpha only → removed, with a stale browser and unchanged Beta', async () => {
  await finish(await request(1), { always: true })
  const old = await computer()
  assert.deepEqual(old.allow_rules, [{ command: 'npm test' }])
  await request(0, 'codex', 'scope npm', true)
  await request(1, 'copilot', 'scope npm', true)
  assert.equal((await change(0, projects[0].id)).status, 200)
  assert.equal((await patch({ action: 'remove', index: 0, revision: old.rules_revision })).status, 409)
  assert.equal((await change(0, projects[1].id)).status, 409)
  await request(0, 'claude', 'run: npm test', true)
  await finish(await request(1))
  assert.equal((await change(0)).status, 200)
  await finish(await request(0))
  assert.deepEqual((await computer()).allow_rules, [])
})

test('F94.1: request cannot substitute another project, create a wider rule or change the attempt project after dispatch', async () => {
  const q = await request(0)
  assert.equal((await answer(q, only(1))).status, 404)
  assert.equal((await answer(q, { always: 'project', projectId: 'missing' })).status, 404)
  assert.equal((await answer(q, { always: 'project' })).status, 400)
  assert.equal((await answer(q, { always: true, projectId: projects[0].id })).status, 400)
  assert.equal((await service.task(q.task)).approvals[0].status, 'pending')
  assert.deepEqual((await computer()).allow_rules, [])
  const { repositoryId, id } = projects[0]
  assert.equal((await assign(repositoryId, projects[1].id)).status, 200)
  try {
    assert.equal((await answer(q, only(1))).status, 404)
    await finish(q, { ...only(0), rule: { files: true } })
    assert.deepEqual((await computer()).allow_rules[0].rule, { command: 'npm test' })
    await finish(await request(0))
  } finally { await assign(repositoryId, id) }
})

test('F94.4: a file rule stays in its project and incomplete adapter requests cannot reuse it', async () => {
  await finish(await request(0, 'claude', 'scope edit sum.mjs'), only(0))
  await request(0, 'claude', 'scope edit sum.mjs', true)
  await finish(await request(1, 'claude', 'scope edit sum.mjs'))
  for (const [agent, text] of [['claude', 'scope edit ../outside'], ['copilot', 'scope missing'],
    ['codex', 'scope missing'], ['claude', 'scope missing']]) {
    const q = await request(0, agent, text)
    assert.equal(q.detail.always, undefined)
    await finish(q)
  }
})

test('F94.3: the real Computers page lists both scopes, filters, narrows and removes without losing other rules', async () => {
  await finish(await request(0), only(0))
  await finish(await request(1, 'claude', 'run: git status'), { always: true })
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/computers/' + device, cookie: service.cookie })
    const toggle = `Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('title') === 'Defaults and permissions')`
    await win.waitFor('return !!' + toggle, 'settings button')
    await win.eval(toggle + '.click()')
    await win.waitFor('return !!document.querySelector(".rule-filter")', 'rule filter', 4000)
    const list = 'document.querySelector(".rule-list")'
    assert.match(await win.eval('return ' + list + '.textContent'), /Alpha/)
    assert.match(await win.eval('return ' + list + '.textContent'), /Everything on this computer/)
    const select = (cls, id) => win.eval('const node=document.querySelector(arg.cls); node.value=arg.id; node.dispatchEvent(new Event("change"))', { cls, id })
    await select('.rule-filter', projects[0].id)
    assert.doesNotMatch(await win.eval('return ' + list + '.textContent'), /git status/)
    await select('.rule-filter', '')
    await select('.rule-target', projects[1].id)
    await win.eval('document.querySelector(".rule-narrow").click()')
    await win.waitFor('return !document.querySelector(".rule-narrow")', 'narrowed')
    assert.equal((await computer()).allow_rules[1].projectId, projects[1].id)
    await win.eval('document.querySelector(".rule-remove").click()')
    await win.waitFor('return document.querySelectorAll(".rule-remove").length === 1', 'removed')
    assert.deepEqual((await computer()).allow_rules.map(r => r.projectId), [projects[1].id])
  } finally { await browser.close() }
})

test('F94: the approval card names the actual computer and project and sends the narrow choice', async () => {
  const q = await request(0)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/tasks/' + q.task, cookie: service.cookie })
    await win.waitFor('return !!document.querySelector(".approval")', 'approval')
    const card = await win.eval('return document.querySelector(".approval").textContent')
    assert.match(card, /Only in Alpha/)
    assert.match(card, /Everything on this computer/)
    assert.ok(card.includes((await computer()).name))
    await win.eval('document.querySelector(".always-project").click()')
    assert.equal((await done(q.task)).status, 'succeeded')
    await finish(await request(1))
  } finally { await browser.close() }
})
