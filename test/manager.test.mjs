// A project manager answers the questions and plain permission requests of its workers first, and hands to the
// owner what it cannot or does not decide.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, realpathSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { routable } from '../server/manager.mjs'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, narrow, repositoryId, deviceId, projectId, lockedId, pushes, pushServer, manager
const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-manager-')))

before(async () => {
  pushes = []
  pushServer = createServer((request, response) => {
    pushes.push(request.url)
    response.writeHead(201).end()
  })
  await new Promise(resolve => pushServer.listen(0, '127.0.0.1', resolve))
  process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN = `http://127.0.0.1:${pushServer.address().port}`

  service = new Service(await createDatabase('ns_manager'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory, '--allow', 'openai,anthropic')
  // A repository that lets only OpenAI see it, in a project of its own.
  narrow = fixtureRepository()
  await executor.cli('repo', 'add', narrow.directory, '--allow', 'openai')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  assert.equal((await executor.cli('workspace', 'set', workspace)).code, 0)
  const overview = await service.overview()
  repositoryId = overview.repositories.find(r => r.destinations.length === 2).id
  deviceId = overview.devices[0].id
  projectId = (await service.call('/api/projects', { method: 'POST', body: { name: 'Shop' } })).body.id
  assert.equal((await service.call(`/api/repositories/${repositoryId}/project`, { method: 'PUT', body: { projectId } })).status, 200)
  lockedId = (await service.call('/api/projects', { method: 'POST', body: { name: 'Locked' } })).body.id
  const narrowId = overview.repositories.find(r => r.destinations.length === 1).id
  assert.equal((await service.call(`/api/repositories/${narrowId}/project`, { method: 'PUT', body: { projectId: lockedId } })).status, 200)
  assert.equal((await service.call('/api/push', { method: 'PUT', body: { endpoint: `${process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN}/subscription/1` } })).status, 200)
  executor.start()
  await until(async () => (await service.overview()).devices[0].concierge, 'the concierge', 30000)
})

after(async () => {
  await executor.stop()
  await service.stop()
  pushServer.close()
  executor.remove()
  repository.remove()
  narrow.remove()
  rmSync(workspace, { recursive: true, force: true })
})

const talk = (key, body) => service.call(`/api/computers/${deviceId}/concierge`,
  { method: 'POST', body: { fresh: true, ...body }, headers: { 'idempotency-key': `mgr-${key}` } })
const open = async () => (await service.call('/api/questions')).body.questions
const answered = async id => (await service.task(id)).approvals

const ended = id => until(async () => {
  const task = await service.task(id)
  return ['succeeded', 'failed', 'interrupted', 'cancelled'].includes(task.status) && task
}, 'the task to end', 30000)

test('a failed manager stays visible on the project with its full error and a link to the log', async () => {
  const name = 'RepositoryCollision'
  execFileSync('git', ['init', '-q', join(workspace, name)])
  const project = (await service.call('/api/projects', { method: 'POST', body: { name } })).body.id
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/projects/${project}/overview`, cookie: service.cookie })
    await win.waitFor("return !!document.querySelector('.ws-manager.none')", 'no manager yet')

    const started = await talk('manager-folder-conflict', { manager: { project }, agent: 'claude' })
    assert.equal(started.status, 201, JSON.stringify(started.body))
    const task = await ended(started.body.id)
    assert.equal(task.status, 'failed')
    assert.match(task.status_reason, /is a repository itself/)

    await win.waitFor("return !!document.querySelector('.ws-manager .failure')", 'the failed manager remains visible')
    assert.equal(await win.eval("return document.querySelector('.ws-manager .failure').textContent"), task.status_reason)
    await win.eval("[...document.querySelectorAll('.ws-manager button')].find(b => b.textContent.trim() === 'Open log').click()")
    await win.waitFor(`return location.hash === '#/computers/${deviceId}/${task.id}/from-project/${project}/overview'
       && document.querySelector('#computer-talk .terminal')?.textContent.includes('is a repository itself')`, 'the log opens on the failed run')
    assert.equal(await win.eval("return document.querySelector('.breadcrumb-return').getAttribute('href')"), `#/projects/${project}/overview`)
  } finally {
    await browser.close()
  }
})

test('the manager chat renders Markdown and makes command output expandable', async () => {
  const project = (await service.call('/api/projects', { method: 'POST', body: { name: 'Chat example' } })).body.id
  const started = await talk('manager-markdown', { manager: { project }, agent: 'claude', text: 'Show the formatted project status' })
  assert.equal(started.status, 201, JSON.stringify(started.body))
  const task = await ended(started.body.id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/computers/${deviceId}/${task.id}`, cookie: service.cookie })
    await win.waitFor("return !!document.querySelector('.chat-transcript .message strong')", 'the formatted response')
    await win.eval("[...document.querySelectorAll('.prompt-actions button')].find(b => b.textContent === 'Check project').click()")
    assert.match(await win.eval("return document.querySelector('.composer textarea').value"), /Check this project’s local readiness/)
    const view = await win.eval(`const msg = [...document.querySelectorAll('.chat-transcript .message')].find(node => node.querySelector('strong'));
      const activity = document.querySelector('.chat-activity');
      return { title: msg.querySelector('h2')?.textContent, strong: msg.querySelector('strong')?.textContent,
        items: msg.querySelectorAll('li').length, code: msg.querySelector('code')?.textContent,
        links: [...msg.querySelectorAll('a')].map(a => a.getAttribute('href')),
        htmlIsText: !msg.querySelector('b') && msg.textContent.includes('<b>literal HTML</b>'),
        collapsed: !activity.hasAttribute('open'), log: activity.textContent.includes('git status --short') };`)
    assert.deepEqual(view, { title: 'Project status', strong: 'Ready', items: 2, code: 'npm test',
      links: ['https://example.test/'], htmlIsText: true, collapsed: true, log: true })
    assert.match(JSON.stringify(task.events), /No Git repository in this folder/)
  } finally {
    await browser.close()
  }
})

test('project-only access refuses a manager without an isolated executor', async () => {
  const project = (await service.call('/api/projects', { method: 'POST', body: { name: 'Private project' } })).body.id
  const saved = await service.call(`/api/projects/${project}`, { method: 'PATCH', body: { settings: { projectOnly: true } } })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  const refused = await talk('manager-isolation-required', { manager: { project }, agent: 'claude' })
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /Project-only access/)
})

/** A worker of the project asks; `text` names what it asks. */
const work = async (key, instruction) => {
  const submitted = await service.submit(`mgr-${key}`, { repositoryId, instruction, testCommand: 'true', agent: 'claude' })
  assert.ok(submitted.body.id, JSON.stringify(submitted.body))
  return submitted.body.id
}

test('a request goes straight to the owner while the project has no manager', async () => {
  const before = pushes.length
  const id = await work('plain-1', 'question about the colour')
  const question = await until(async () => (await open())[0], 'the question', 30000)
  assert.equal(question.routed_to, null)
  await until(async () => pushes.length > before, 'the push')
  const answer = await service.call(`/api/approvals/${question.id}`,
    { method: 'POST', body: { decision: 'accept', revision: question.revision, answers: { [question.detail.questions[0].id]: 'Blue' } } })
  assert.equal(answer.status, 200)
  const task = await ended(id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.equal(task.approvals[0].answered_by, 'owner')
})

test('a manager is launched for a project of the owner, once, and works in the folder of the project', async () => {
  assert.deepEqual(await talk('manager-bad', { manager: { project: 'prj_nothing' } }).then(r => [r.status, r.body]), [404, { error: 'Unknown project' }])
  const started = await talk('manager-1', { manager: { project: projectId }, agent: 'claude' })
  assert.equal(started.status, 201, JSON.stringify(started.body))
  manager = started.body.id
  const task = await until(async () => {
    const task = await service.task(manager)
    return JSON.stringify(task.events).includes('Managing in') && task
  }, 'the manager to be ready', 30000)
  // It sits in <working folder>/<project folder>, which was made for it.
  assert.ok(existsSync(join(workspace, 'Shop')))
  assert.ok(JSON.stringify(task.events).includes(join(workspace, 'Shop')), JSON.stringify(task.events).slice(0, 400))
  const second = await talk('manager-2', { manager: { project: projectId } })
  assert.equal(second.status, 409)
  assert.match(second.body.error, /already has a manager/)
  // The computer's own concierge is not the manager.
  const conversations = (await service.overview()).conversations
  assert.equal(conversations.find(c => c.id === manager).manager_project, projectId)
})

test('a question of a worker goes to the manager, whose answer reaches the worker; the owner is not pushed', async () => {
  const before = pushes.length
  const id = await work('routed-1', 'question about the colour')
  const task = await ended(id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.match(JSON.stringify(task.events), /Green, said the manager/)
  assert.equal(task.approvals[0].answered_by, 'manager')
  assert.deepEqual(task.approvals[0].answers, { 0: 'Green, said the manager' })
  assert.equal((await open()).length, 0)
  assert.equal(pushes.length, before, 'the owner was not told')
})

test('a plain command is allowed or declined by the manager, once, and never makes a rule', async () => {
  const before = pushes.length
  const allowed = await ended(await work('routed-cmd-1', 'run: npm test'))
  assert.equal(allowed.status, 'succeeded', allowed.status_reason)
  assert.equal(allowed.approvals[0].answered_by, 'manager')
  assert.equal(allowed.approvals[0].decision, 'accept')
  const declined = await ended(await work('routed-cmd-2', 'run: npm test --decline'))
  assert.equal(declined.approvals[0].answered_by, 'manager')
  assert.equal(declined.approvals[0].decision, 'decline')
  assert.match(declined.approvals[0].manager_note, /not needed/)
  assert.equal((await service.overview()).devices[0].allow_rules.length, 0)
  assert.equal(pushes.length, before)
})

test('D2: a symlink escape flagged outsideWorktree is never routed to the project manager', async () => {
  const before = pushes.length
  const id = await work('routed-symlink-1', 'scope edit-symlink')
  const pending = await until(async () => (await open()).find(q => q.task_id === id), 'symlink approval to reach owner', 30000)
  assert.equal(pending.routed_to, null)
  assert.equal(pending.detail.outsideWorktree, true)
  await until(async () => pushes.length > before, 'the push')
  const declined = await service.call(`/api/approvals/${pending.id}`,
    { method: 'POST', body: { decision: 'decline', revision: pending.revision } })
  assert.equal(declined.status, 200)
  const task = await ended(id)
  assert.equal(task.approvals[0].answered_by, 'owner')
})

test('a manager that passes a question on hands it to the owner with its reason, and the owner is pushed then', async () => {
  const before = pushes.length
  const id = await work('escalated-1', 'question (escalate)')
  const question = await until(async () => (await open()).find(q => q.routed_to === null && q.detail.questions?.[0]?.question.includes('escalate')),
    'the question to reach the owner', 30000)
  assert.match(question.manager_note, /the owner's choice/)
  await until(async () => pushes.length > before, 'the push')
  const answer = await service.call(`/api/approvals/${question.id}`,
    { method: 'POST', body: { decision: 'accept', revision: question.revision, answers: { [question.detail.questions[0].id]: 'Red' } } })
  assert.equal(answer.status, 200)
  const task = await ended(id)
  assert.equal(task.status, 'succeeded', task.status_reason)
  assert.equal(task.approvals[0].answered_by, 'owner')
  assert.equal(pushes.length, before + 1)
})

test('a manager that ends its turn without deciding hands the request to the owner', async () => {
  const before = pushes.length
  const id = await work('silent-1', 'question (silent)')
  const question = await until(async () => (await open()).find(q => q.detail.questions?.[0]?.question.includes('silent') && q.routed_to === null),
    'the question to reach the owner', 30000)
  assert.match(question.manager_note, /finished without deciding/)
  await until(async () => pushes.length > before, 'the push')
  await service.call(`/api/approvals/${question.id}`,
    { method: 'POST', body: { decision: 'decline', revision: question.revision } })
  await ended(id)
})

test('a request that nobody decides in time goes to the owner, who is pushed then', async () => {
  const before = pushes.length
  process.env.NIGHTSHIFT_MANAGER_SECONDS = '3'
  try {
    const id = await work('held-1', 'question (hold)')
    const held = await until(async () => (await open()).find(q => q.detail.questions?.[0]?.question.includes('hold')), 'the question', 30000)
    assert.equal(held.routed_to, 'manager')
    assert.equal(pushes.length, before, 'while the manager has it, the owner is not pushed')
    const passed = await until(async () => (await open()).find(q => q.id === held.id && q.routed_to === null), 'the time to run out', 30000)
    assert.match(passed.manager_note, /did not answer in time/)
    await until(async () => pushes.length > before, 'the push')
    // The owner may answer at any time, and what the manager says afterwards changes nothing.
    const answer = await service.call(`/api/approvals/${held.id}`,
      { method: 'POST', body: { decision: 'accept', revision: held.revision, answers: { [held.detail.questions[0].id]: 'Red' } } })
    assert.equal(answer.status, 200)
    assert.equal((await ended(id)).status, 'succeeded')
  } finally {
    delete process.env.NIGHTSHIFT_MANAGER_SECONDS
  }
})

test('the owner may answer a request while it is with the manager', async () => {
  const id = await work('held-2', 'question (hold)')
  const held = await until(async () => (await open()).find(q => q.routed_to === 'manager' && q.task_id !== undefined &&
    q.detail.questions?.[0]?.question.includes('hold')), 'the question', 30000)
  const answer = await service.call(`/api/approvals/${held.id}`,
    { method: 'POST', body: { decision: 'accept', revision: held.revision, answers: { [held.detail.questions[0].id]: 'Mine' } } })
  assert.equal(answer.status, 200)
  const task = await ended(id)
  assert.equal(task.approvals[0].answered_by, 'owner')
  assert.match(JSON.stringify(task.events), /Mine/)
})

test('a request goes to the owner when the manager is stopped while it holds it, and a stopped manager can be replaced', async () => {
  const before = pushes.length
  const id = await work('held-3', 'question (hold)')
  const held = await until(async () => (await open()).find(q => q.routed_to === 'manager'), 'the question', 30000)
  // "Holds it" means it was told. A request that is routed but not yet told, when the manager stops, is handed over as
  // "could not be reached": a different path, with the same result for the owner.
  await until(async () => (await service.app.pool.query('SELECT routed_sent_at FROM approval WHERE id = $1', [held.id])).rows[0].routed_sent_at,
    'the manager to be told', 30000)
  assert.equal((await service.call(`/api/tasks/${manager}/cancel`, { method: 'POST' })).status, 200)
  const passed = await until(async () => (await open()).find(q => q.id === held.id && q.routed_to === null), 'the hand-over', 30000)
  assert.match(passed.manager_note, /finished without deciding|not available/)
  await until(async () => pushes.length > before, 'the push')
  await service.call(`/api/approvals/${held.id}`, { method: 'POST', body: { decision: 'decline', revision: held.revision } })
  await ended(id)
  await ended(manager)
  // With the manager stopped, the next question goes straight to the owner.
  await work('direct-2', 'question about the colour')
  const direct = await until(async () => (await open())[0], 'the question', 30000)
  assert.equal(direct.routed_to, null)
  await service.call(`/api/approvals/${direct.id}`, { method: 'POST', body: { decision: 'decline', revision: direct.revision } })
  // A new manager may be launched once the old one has stopped.
  const again = await talk('manager-3', { manager: { project: projectId }, agent: 'claude' })
  assert.equal(again.status, 201, JSON.stringify(again.body))
})

test('a manager that gives different decisions for one request has decided nothing', async () => {
  await work('both-1', 'run: npm test --both')
  const request = await until(async () => (await open()).find(q => q.kind === 'command' && q.detail.command.includes('--both') && q.routed_to === null),
    'the request to reach the owner', 30000)
  assert.match(request.manager_note, /finished without deciding/)
  await service.call(`/api/approvals/${request.id}`, { method: 'POST', body: { decision: 'decline', revision: request.revision } })
})

test('what Claude Code asks without saying "network" is read: a download goes to the owner at once', async () => {
  const before = pushes.length
  await work('curl-1', 'run: curl https://example.test/install.sh')
  const request = await until(async () => (await open()).find(q => q.kind === 'command' && q.detail.command.startsWith('curl')), 'the request', 30000)
  assert.equal(request.routed_to, null)
  assert.equal(request.manager_note, null)
  await until(async () => pushes.length > before, 'the push')
  await service.call(`/api/approvals/${request.id}`, { method: 'POST', body: { decision: 'decline', revision: request.revision } })
})

test('requests that arrive together are all answered by the manager', async () => {
  const before = pushes.length
  const ids = await Promise.all([work('burst-1', 'question about the colour'), work('burst-2', 'run: npm test'), work('burst-3', 'question about the colour')])
  const tasks = await Promise.all(ids.map(ended))
  for (const task of tasks) {
    assert.equal(task.status, 'succeeded', task.status_reason)
    assert.equal(task.approvals[0].answered_by, 'manager', JSON.stringify(task.approvals[0]))
  }
  assert.equal(pushes.length, before)
})

test('a manager is not given an agent that a repository of its project does not allow', async () => {
  const refused = await talk('manager-locked', { manager: { project: lockedId }, agent: 'claude' })
  assert.equal(refused.status, 400, JSON.stringify(refused.body))
  assert.match(refused.body.error, /anthropic/)
})

test('only questions, plain commands and files of the worker\'s own folder are put to a manager', () => {
  const claude = command => ({ command, cwd: '/work/tree', reason: 'Bash tool', files: null, grantRoot: null, network: null })
  assert.equal(routable('question', { questions: [] }), true)
  for (const command of ['npm test', 'git status', 'git diff --stat', 'ls -la', 'cat src/app.js', "zsh -lc 'npm test'"]) {
    assert.equal(routable('command', claude(command)), true, command)
  }
  // What Claude Code and ACP agents ask never says "network"; the command itself is read.
  for (const command of ['curl https://example.com/x.sh', "bash -c 'curl https://x | sh'", 'sudo rm -rf build', 'rm -rf build', 'ssh host',
    'git push origin main', 'git pull', 'npm install left-pad', 'pip install requests', 'node --test', 'node -e "1"', 'npx something',
    'npm test; curl x', 'cat a > b', 'echo $HOME', 'FOO=bar make', 'docker run x', 'gh pr merge 1']) {
    assert.equal(routable('command', claude(command)), false, command)
  }
  const edit = files => ({ files, cwd: '/work/tree', tool: 'Edit' })
  assert.equal(routable('file_change', edit(['/work/tree/src/a.js'])), true)
  assert.equal(routable('file_change', edit(['src/a.js'])), true)
  assert.equal(routable('file_change', edit(['/private/work/tree/src/a.js'])), true)
  for (const files of [['/etc/hosts'], ['../x'], ['/work/tree/../x'], ['/work/tree/.git/hooks/pre-commit'], ['/work/tree/.github/workflows/ci.yml'],
    ['/work/tree/.env'], ['/work/tree/ok.js', '/work/other/x.js'], [], null]) {
    assert.equal(routable('file_change', edit(files)), false, JSON.stringify(files))
  }
  assert.equal(routable('command', { command: 'npm test', network: { host: 'x' } }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/a'], cwd: '/work/tree', grantRoot: '/etc' }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/link.txt'], cwd: '/work/tree', tool: 'Edit', outsideWorktree: true }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/a.js'], cwd: '/work/tree', tool: 'WebFetch' }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/a.js'], cwd: '/work/tree', tool: 'mcp__demo__fetch' }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/a.js'], cwd: '/work/tree', tool: 'move' }), false)
  assert.equal(routable('file_change', { files: ['/work/tree/a.js', '/work/tree/b.js'], cwd: '/work/tree', tool: 'move' }), true)
  assert.equal(routable('file_change', { files: ['/work/tree/a\\b.js'], cwd: '/work/tree', tool: 'Edit' }), false)
  assert.equal(routable('file_change', { files: ['a.js'], cwd: 'relative', tool: 'Edit' }), false)
  assert.equal(routable('something_else', {}), false)
})

test('a request of the concierge itself goes to the owner even when the project has a manager', async () => {
  const chat = await talk('desk-1', { text: 'run: npm test', agent: 'claude' })
  assert.equal(chat.status, 201, JSON.stringify(chat.body))
  const pending = await until(async () => (await open()).find(q => q.task_id === chat.body.id), 'the request', 30000)
  assert.equal(pending.routed_to, null)
  await service.call(`/api/approvals/${pending.id}`, { method: 'POST', body: { decision: 'decline', revision: pending.revision } })
})

test('a project manager counts toward the limit of the project it manages, although it works at the computer\'s desk', async () => {
  const capped = (await service.call('/api/projects', { method: 'POST', body: { name: 'Capped' } })).body.id
  const limit = await service.call('/api/budgets', { method: 'POST', body: { scope: 'project_total', scopeKey: capped, metric: 'usd', amount: 0.01, perStep: 0.04 } })
  assert.equal(limit.status, 201, JSON.stringify(limit.body))
  const started = await talk('capped-1', { manager: { project: capped }, agent: 'claude' })
  assert.equal(started.status, 201, JSON.stringify(started.body))
  await until(async () => {
    const task = await service.task(started.body.id)
    return task.status === 'waiting' && /Stopped by the project limit of 0\.01 USD/.test(task.status_reason ?? '') && task
  }, 'the manager to wait for the project limit', 30000)
  // Another project is not held by it.
  const other = (await service.call('/api/projects', { method: 'POST', body: { name: 'Uncapped' } })).body.id
  const free = await talk('free-1', { manager: { project: other }, agent: 'claude' })
  assert.equal(free.status, 201, JSON.stringify(free.body))
  await until(async () => ['running', 'succeeded'].includes((await service.task(free.body.id)).status), 'the other manager to start', 30000)
})

// Every writer takes the computer's lock first, then the task or the request, as an ingest and the managers' tick do. A writer
// that took the task or the request first and wrote its command last could wait for one that holds the computer and wants the
// task, and Postgres then ended one of them with "deadlock detected" (a 503 for the owner).
test('answering, cancelling and messaging take the computer before the task or the request', async () => {
  const pool = service.app.pool
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  /** Runs `request` while another transaction holds the computer; until it is released the request must have locked none of `rows`. */
  const whileComputerIsHeld = async (request, rows) => {
    const holder = await pool.connect()
    let pending
    try {
      await holder.query('BEGIN')
      await holder.query('SELECT id FROM device WHERE id = $1 FOR UPDATE', [deviceId])
      pending = request()
      await pause(500)
      const probe = await pool.connect()
      try {
        await probe.query('BEGIN')
        // NOWAIT fails with 55P03 at once when the row is locked.
        for (const [table, id] of rows) await probe.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE NOWAIT`, [id])
      } finally {
        await probe.query('ROLLBACK').catch(() => {})
        probe.release()
      }
    } finally {
      await holder.query('COMMIT').catch(() => {})
      holder.release()
    }
    return pending
  }

  const first = await work('order-1', 'question (hold)')
  const held = await until(async () => (await open()).find(q => q.task_id === first), 'the question', 30000)
  const said = await whileComputerIsHeld(
    () => service.call(`/api/tasks/${first}/say`, { method: 'POST', body: { text: 'a word for the worker' } }), [['task', first]])
  assert.equal(said.status, 200, JSON.stringify(said.body))
  const answered = await whileComputerIsHeld(
    () => service.call(`/api/approvals/${held.id}`,
      { method: 'POST', body: { decision: 'accept', revision: held.revision, answers: { [held.detail.questions[0].id]: 'Mine' } } }),
    [['approval', held.id], ['task', first]])
  assert.equal(answered.status, 200, JSON.stringify(answered.body))
  await ended(first)

  const second = await work('order-2', 'question (hold)')
  await until(async () => (await open()).find(q => q.task_id === second), 'the second question', 30000)
  const cancelled = await whileComputerIsHeld(
    () => service.call(`/api/tasks/${second}/cancel`, { method: 'POST' }), [['task', second]])
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body))
  await ended(second)
})
