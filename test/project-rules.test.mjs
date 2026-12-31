// F94: real HTTP, executor, worktrees and the three adapter protocols, on one paired computer.
import test, { before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'

let service, executor, device, workspace, serial = 0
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
  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-rules-work-')))
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  const cli = async (...args) => {
    const result = await executor.cli(...args)
    assert.equal(result.code, 0, result.output)
  }
  await cli('pair', service.url, (await call('pairing-codes')).body.code)
  await cli('workspace', 'set', workspace)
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
  await until(async () => (await computer()).online && (await computer()).concierge, 'the computer')
})
after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  if (workspace) rmSync(workspace, { recursive: true, force: true })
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

test('Z1 & Z2: Codex file change protocol (no cwd) offers and reuses project/global rules stored apart from device.allow_rules', async () => {
  const q = await request(0, 'codex', 'scope file abs')
  assert.deepEqual(q.detail.always, { files: true }, 'Codex file change must offer {files:true}')
  assert.equal(q.detail.ruleProject?.id, projects[0].id)
  await finish(q, only(0))

  // Z2: project rule lives in separate nullable column device.project_rules, NOT in device.allow_rules.
  const { rows: [raw] } = await service.app.pool.query('SELECT allow_rules, project_rules FROM device WHERE id = $1', [device])
  assert.deepEqual(raw.allow_rules, [], 'device.allow_rules must stay free of project rules')
  assert.equal(raw.project_rules.length, 1)
  assert.equal(raw.project_rules[0].projectId, projects[0].id)

  // Absolute and relative paths in Alpha are covered; Beta still asks.
  await request(0, 'codex', 'scope file abs', true)
  await request(0, 'codex', 'scope file rel', true)
  await finish(await request(1, 'codex', 'scope file abs'))

  // Outside worktree, grantRoot, move_path outside, symlink & dangling symlink never get an offer or auto-allow.
  for (const mode of ['outside', 'grantroot', 'move-outside', 'symlink', 'dangling']) {
    const blocked = await request(0, 'codex', 'scope file ' + mode)
    assert.equal(blocked.detail.always, undefined, 'Codex ' + mode + ' must not offer always')
    await finish(blocked)
  }

  // Existing computer-wide {files:true} in device.allow_rules covers Codex file changes too.
  await call('devices/' + device + '/limits', { allowRules: [] }, 'PATCH')
  await finish(await request(1, 'claude', 'scope edit sum.mjs'), { always: true })
  const { rows: [globalRow] } = await service.app.pool.query('SELECT allow_rules, project_rules FROM device WHERE id = $1', [device])
  assert.deepEqual(globalRow.allow_rules, [{ files: true }])
  assert.deepEqual(globalRow.project_rules, [])
  await request(0, 'codex', 'scope file abs', true)
})

test('Z3: ACP edit, delete and move inside worktree work under {files:true} while traversal and symlink escapes always ask', async () => {
  // Grant {files:true} only in Alpha via ACP delete.
  const first = await request(0, 'copilot', 'scope acp delete')
  assert.deepEqual(first.detail.always, { files: true }, 'ACP delete inside worktree must offer {files:true}')
  await finish(first, only(0))

  // Allowed inside Alpha: edit, edit-rel, delete, move (locations), move-raw (rawInput), symlink staying inside.
  for (const mode of ['edit', 'edit-rel', 'delete', 'move', 'move-raw', 'symlink-inside']) {
    await request(0, 'copilot', 'scope acp ' + mode, true)
  }
  // Same operations in Beta still ask and offer Beta.
  for (const mode of ['edit', 'delete', 'move']) {
    const betaReq = await request(1, 'copilot', 'scope acp ' + mode)
    assert.deepEqual(betaReq.detail.always, { files: true }, 'ACP ' + mode + ' in Beta offers {files:true}')
    assert.equal(betaReq.detail.ruleProject?.id, projects[1].id)
    await finish(betaReq)
  }
  // Rejected even in Alpha where {files:true} is active: traversal, root, single-path move, and symlink escapes.
  for (const mode of ['edit-outside', 'delete-outside', 'delete-root', 'move-dst-outside', 'move-src-outside',
    'move-one', 'symlink-edit', 'symlink-delete', 'symlink-move-dst', 'symlink-move-src', 'dangling-edit', 'symlink-dotdot']) {
    const blocked = await request(0, 'copilot', 'scope acp ' + mode)
    assert.equal(blocked.detail.always, undefined, 'ACP ' + mode + ' must not offer always')
    await finish(blocked)
  }
  // Claude symlink escape and non-file tools (WebFetch, MCP) must never inherit {files:true}.
  for (const text of ['scope edit-symlink', 'scope tool WebFetch', 'scope tool mcp__demo__fetch']) {
    const blocked = await request(0, 'claude', text)
    assert.equal(blocked.detail.always, undefined, 'Claude ' + text + ' must not offer always')
    await finish(blocked)
  }
})

test('Z4: a pre-upgrade pending approval whose stored always rule is no longer valid hides the always buttons', async () => {
  const q = await request(0, 'claude', 'scope tool WebFetch')
  assert.equal(q.detail.always, undefined)
  // Simulate a pending approval stored by the pre-F94 service before upgrade.
  await service.app.pool.query(
    `UPDATE approval SET detail = detail || '{"always":{"files":true},"ruleComputer":"Mac"}'::jsonb WHERE id = $1`, [q.id])
  assert.equal((await service.task(q.task)).approvals[0].detail.always, undefined, 'taskDetail must hide stale offer')
  const open = (await call('questions', undefined, 'GET')).body.questions.find(x => x.id === q.id)
  assert.equal(open.detail.always, undefined, '/api/questions must hide stale offer')
  const active = (await service.overview()).active.find(a => a.id === q.task)?.approvals.find(x => x.id === q.id)
  assert.equal(active.detail.always, undefined, 'overview.active must hide stale offer')

  // Browser card renders no Always allow controls; direct POST with always:true returns 409; Allow once succeeds.
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/tasks/' + q.task, cookie: service.cookie })
    await win.waitFor('return !!document.querySelector(".approval")', 'approval')
    assert.equal(await win.eval('return document.querySelectorAll(".always-project, .always-computer").length'), 0)
  } finally { await browser.close() }
  assert.equal((await answer(q, { always: true })).status, 409)
  await finish(q)
})

test('Z2: project rules live in separate nullable column device.project_rules, never polluting device.allow_rules', async () => {
  await finish(await request(0, 'claude', 'run: git status'), { always: true })
  await finish(await request(0, 'claude', 'run: npm test'), only(0))
  const { rows: [raw] } = await service.app.pool.query('SELECT allow_rules, project_rules FROM device WHERE id = $1', [device])
  assert.deepEqual(raw.allow_rules, [{ command: 'git status' }])
  assert.equal(raw.project_rules.length, 1)
  assert.equal(raw.project_rules[0].projectId, projects[0].id)
  // Narrowing moves the computer-wide rule out of allow_rules and into project_rules.
  assert.equal((await change(0, projects[1].id)).status, 200)
  const { rows: [narrowed] } = await service.app.pool.query('SELECT allow_rules, project_rules FROM device WHERE id = $1', [device])
  assert.deepEqual(narrowed.allow_rules, [])
  assert.deepEqual(narrowed.project_rules.map(r => r.projectId), [projects[0].id, projects[1].id])
})

test('Z5: legacy limits route accepts deleted-project rules while removing another rule', async () => {
  const gone = (await call('projects', { name: 'Gone' })).body.id
  await finish(await request(0, 'claude', 'run: git status'), { always: true })
  await finish(await request(0, 'claude', 'run: npm test'), { always: true })
  assert.equal((await change(1, gone)).status, 200)
  assert.equal((await call('projects/' + gone, undefined, 'DELETE')).status, 200)

  const list = (await computer()).allow_rules
  assert.equal(list.length, 2)
  const keepDeleted = await call('devices/' + device + '/limits', { allowRules: list.filter(r => r.command !== 'git status') }, 'PATCH')
  assert.equal(keepDeleted.status, 200, JSON.stringify(keepDeleted.body))
  assert.deepEqual((await computer()).allow_rules.map(r => r.projectId), [gone])

  const dropDeleted = await call('devices/' + device + '/limits', { allowRules: [] }, 'PATCH')
  assert.equal(dropDeleted.status, 200)
  assert.deepEqual((await computer()).allow_rules, [])
})

test('M1: malformed rule index returns 400, out-of-range returns 404, and revoked computer returns 404 without change', async () => {
  await finish(await request(0, 'claude', 'run: git status'), { always: true })
  const rev = (await computer()).rules_revision
  for (const bad of ['0', -1, 1.5, null]) {
    assert.equal((await patch({ action: 'remove', index: bad, revision: rev })).status, 400, 'index ' + JSON.stringify(bad))
  }
  assert.equal((await patch({ action: 'remove', index: 99, revision: rev })).status, 404)

  // A separate paired computer revoked cannot have its rules edited.
  const spare = new Executor()
  try {
    const code = (await call('pairing-codes')).body.code
    assert.equal((await spare.cli('pair', service.url, code)).code, 0)
    const spareDev = (await service.overview()).devices.find(d => d.id !== device)
    await service.app.pool.query('UPDATE device SET allow_rules = $2 WHERE id = $1', [spareDev.id, JSON.stringify([{ command: 'git status' }])])
    const spareRev = (await service.overview()).devices.find(d => d.id === spareDev.id).rules_revision
    assert.equal((await call('devices/' + spareDev.id + '/revoke')).status, 200)
    assert.equal((await call('devices/' + spareDev.id + '/rules', { action: 'remove', index: 0, revision: spareRev }, 'PATCH')).status, 404)
    assert.deepEqual((await service.app.pool.query('SELECT allow_rules FROM device WHERE id = $1', [spareDev.id])).rows[0].allow_rules,
      [{ command: 'git status' }])
  } finally { spare.remove() }
})

test('F94 gap: project manager and call assistant attempts inherit their project scope for rules', async () => {
  await finish(await request(0, 'claude', 'run: npm test'), only(0))

  // Project manager for Alpha is covered by Alpha's rule; manager for Beta still asks and offers Beta.
  const conciergeCall = (key, body) => service.call('/api/computers/' + device + '/concierge', {
    method: 'POST', body, headers: { 'idempotency-key': key }
  })
  const mgrA = (await conciergeCall('f94-mgr-a-1', {
    fresh: true, manager: { project: projects[0].id }, text: 'run: npm test', agent: 'claude', permission: 'ask'
  })).body
  assert.ok(mgrA.id, JSON.stringify(mgrA))
  running.add(mgrA.id)
  const qMgrA = await until(async () => (await service.task(mgrA.id)).approvals[0], 'manager A approval')
  assert.equal(qMgrA.status, 'answered')
  assert.equal(qMgrA.answered_by, 'rule')
  assert.equal((await done(mgrA.id)).status, 'succeeded')

  const mgrB = (await conciergeCall('f94-mgr-b-1', {
    fresh: true, manager: { project: projects[1].id }, text: 'run: npm test', agent: 'claude', permission: 'ask'
  })).body
  assert.ok(mgrB.id, JSON.stringify(mgrB))
  running.add(mgrB.id)
  const qMgrB = await until(async () => (await service.task(mgrB.id)).approvals[0], 'manager B approval')
  assert.equal(qMgrB.status, 'pending')
  assert.equal(qMgrB.detail.ruleProject?.id, projects[1].id)
  await finish({ ...qMgrB, task: mgrB.id })

  // Call assistant for a discovery in Alpha is covered by Alpha's rule; outside projects asks with no ruleProject.
  const callA = (await call('discoveries', { title: 'Alpha call', projectId: projects[0].id })).body
  const callNone = (await call('discoveries', { title: 'Standalone call' })).body
  const asstA = (await conciergeCall('f94-call-a-1', {
    fresh: true, call: { id: callA.id }, text: 'run: npm test', agent: 'claude', permission: 'ask'
  })).body
  assert.ok(asstA.id, JSON.stringify(asstA))
  running.add(asstA.id)
  const qCallA = await until(async () => (await service.task(asstA.id)).approvals[0], 'call A approval')
  assert.equal(qCallA.status, 'answered')
  assert.equal(qCallA.answered_by, 'rule')
  assert.equal((await done(asstA.id)).status, 'succeeded')

  const asstNone = (await conciergeCall('f94-call-none-1', {
    fresh: true, call: { id: callNone.id }, text: 'run: npm test', agent: 'claude', permission: 'ask'
  })).body
  assert.ok(asstNone.id, JSON.stringify(asstNone))
  running.add(asstNone.id)
  const qCallNone = await until(async () => (await service.task(asstNone.id)).approvals[0], 'standalone call approval')
  assert.equal(qCallNone.status, 'pending')
  assert.equal(qCallNone.detail.ruleProject, undefined)
  await finish({ ...qCallNone, task: asstNone.id })
})

test('D1: /api/executor/limits, concierge settings and desktop rules list show project scope without undefined or leaking other projects', async () => {
  const gone = (await call('projects', { name: 'DesktopGone' })).body.id
  await finish(await request(0, 'claude', 'run: npm test'), only(0))
  await finish(await request(0, 'claude', 'run: git status'), { always: true })
  await finish(await request(0, 'claude', 'scope edit sum.mjs'), { always: true })
  const rev = (await computer()).rules_revision
  const filesIndex = (await computer()).allow_rules.findIndex(r => r.files === true)
  assert.equal((await patch({ action: 'narrow', index: filesIndex, revision: rev, projectId: gone })).status, 200)
  assert.equal((await call('projects/' + gone, undefined, 'DELETE')).status, 200)

  const cliOut = await executor.cli('concierge', 'settings')
  assert.equal(cliOut.code, 0, cliOut.output)
  const settings = JSON.parse(cliOut.output)
  // Only projects referenced by a live rule on this computer are included; Beta is never leaked.
  assert.deepEqual(settings.projects, [{ id: projects[0].id, name: 'Alpha', label: 'Alpha' }])
  assert.equal(settings.rules.length, 3)

  // Desktop UI helper renders command/file label and scope with zero "undefined".
  const { describeRule } = await import('../desktop/ui/rules.js')
  const shown = settings.rules.map(entry => describeRule(entry, settings.projects))
  assert.deepEqual(shown, [
    { what: 'git status …', scope: 'Everything on this computer' },
    { what: 'npm test …', scope: 'Alpha' },
    { what: 'File changes', scope: 'Deleted project · inactive' }
  ])
  for (const row of shown) assert.doesNotMatch(row.what + ' ' + row.scope, /\bundefined\b/)

  // Removing one rule via concierge settings (PUT /api/executor/limits) removes only that rule.
  const kept = settings.rules.filter(r => r.projectId !== gone)
  const saved = await executor.cli('concierge', 'settings', JSON.stringify({ allowRules: kept }))
  assert.equal(saved.code, 0, saved.output)
  assert.equal((await computer()).allow_rules.length, 2)
})

test('D3: renaming or deleting a project while an approval is pending updates or hides the project offer across all endpoints and live UI', async () => {
  const temp = (await call('projects', { name: 'Ephemeral' })).body.id
  const { repositoryId, id: alphaId } = projects[0]
  assert.equal((await assign(repositoryId, temp)).status, 200)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const q = await request(0, 'claude', 'run: npm test')
    assert.deepEqual(q.detail.ruleProject, { id: temp, name: 'Ephemeral' })

    // Open the task page BEFORE rename/delete so both #detail and #inbox-list cache the pending approval card.
    const win = await browser.openWindow({ url: '/#/tasks/' + q.task, cookie: service.cookie })
    await win.waitFor('return document.querySelectorAll("#inbox-list .always-project").length === 1 && document.querySelectorAll("#detail .always-project").length === 1', 'initial inbox + detail offers', 8000)
    assert.equal(await win.eval('return document.querySelector("#inbox-list .always-project").textContent.trim()'), 'Only in Ephemeral')

    // Renaming the project updates the displayed name on the pending approval across APIs and already-open UI.
    assert.equal((await call('projects/' + temp, { name: 'Ephemeral Two' }, 'PATCH')).status, 200)
    assert.deepEqual((await service.task(q.task)).approvals[0].detail.ruleProject, { id: temp, name: 'Ephemeral Two' })
    assert.deepEqual((await call('questions', undefined, 'GET')).body.questions.find(x => x.id === q.id).detail.ruleProject,
      { id: temp, name: 'Ephemeral Two' })
    assert.deepEqual((await service.overview()).active.find(a => a.id === q.task).approvals.find(x => x.id === q.id).detail.ruleProject,
      { id: temp, name: 'Ephemeral Two' })
    await win.waitFor('return document.querySelector("#inbox-list .always-project")?.textContent.trim() === "Only in Ephemeral Two" && document.querySelector("#detail .always-project")?.textContent.trim() === "Only in Ephemeral Two"', 'renamed offer in inbox + detail', 8000)

    // Deleting the project hides "Only in ..." in APIs and already-open #detail/#inbox-list/#toasts while keeping "Everything on this computer".
    assert.equal((await call('projects/' + temp, undefined, 'DELETE')).status, 200)
    const detailAfter = (await service.task(q.task)).approvals[0].detail
    assert.equal(detailAfter.ruleProject, undefined, 'taskDetail must drop deleted ruleProject')
    assert.deepEqual(detailAfter.always, { command: 'npm test' })
    assert.equal((await call('questions', undefined, 'GET')).body.questions.find(x => x.id === q.id).detail.ruleProject,
      undefined, '/api/questions must drop deleted ruleProject')
    assert.equal((await service.overview()).active.find(a => a.id === q.task).approvals.find(x => x.id === q.id).detail.ruleProject,
      undefined, 'overview.active must drop deleted ruleProject')
    await win.waitFor('return document.querySelectorAll(".always-project").length === 0 && document.querySelectorAll("#inbox-list .always-computer").length === 1 && document.querySelectorAll("#detail .always-computer").length === 1', 'deleted project offer hidden in inbox + detail', 8000)

    assert.equal((await answer(q, { always: 'project', projectId: temp })).status, 404)
    await finish(q, { always: true })
    assert.deepEqual((await computer()).allow_rules, [{ command: 'npm test' }])
  } finally {
    await browser.close()
    await assign(repositoryId, alphaId)
  }
})
