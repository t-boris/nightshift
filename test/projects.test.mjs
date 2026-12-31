// Projects group repositories, and a computer clones or creates new ones in its working folder.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderNameOf, isFolderName, isRepositoryAddress, projectFolderOf } from '../shared/address.mjs'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, source
const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-work-')))
const overview = () => service.overview()
const names = async () => (await overview()).repositories.map(r => r.name).sort()
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' })
const request = async id => (await overview()).requests.find(r => r.id === id)

// The executor creates and advertises one repository at a time. Each request gets
// the same 20 s allowance, even when both were queued before the first poll.
async function waitInOrder (first, second) {
  for (const id of [first, second]) {
    const done = await until(async () => {
      const row = await request(id)
      return row?.status !== 'pending' && row
    }, 'repository request ' + id, 20000)
    assert.equal(done.status, 'done', done.error ?? id)
  }
  const { rows } = await service.app.pool.query(
    'SELECT id FROM repository_request WHERE id = ANY($1::text[]) ORDER BY finished_at, created_at',
    [[first, second]])
  assert.deepEqual(rows.map(r => r.id), [first, second])
}

before(async () => {
  service = new Service(await createDatabase('ns_projects'))
  await service.start()
  await service.signIn()
  source = fixtureRepository()
  executor = new Executor()
  Object.assign(executor.env, {
    NIGHTSHIFT_BRANCH_MS: '300',
    NIGHTSHIFT_REQUEST_MS: '300',
    // Stands in for a Git host: the https address is served from a folder on this computer.
    NIGHTSHIFT_GIT_PROTOCOLS: 'file',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${source.directory}.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://git.example.test/owner/sample.git',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.test',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.test'
  })
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  execFileSync('git', ['init', '-q', '-b', 'main', join(workspace, 'already-there')])
  git(join(workspace, 'already-there'), '-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'one')
  const set = await executor.cli('workspace', 'set', workspace)
  assert.equal(set.code, 0, set.output)
  executor.start()
})
after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  source.remove()
  rmSync(workspace, { recursive: true, force: true })
})

test('only addresses without credentials and folder names that stay inside are accepted', () => {
  for (const url of ['https://github.com/o/r.git', 'git@github.com:o/r.git', 'ssh://git@host:22/o/r']) assert.ok(isRepositoryAddress(url), url)
  for (const url of ['file:///etc', '/etc', 'ext::sh -c id', '-oProxyCommand=id', 'https://user:secret@github.com/o/r', 'http://github.com/o/r']) {
    assert.ok(!isRepositoryAddress(url), url)
  }
  assert.equal(folderNameOf('git@github.com:o/my-app.git'), 'my-app')
  for (const name of ['..', '.hidden', 'a/b', '', 'a b', 'x\u202eyz']) assert.ok(!isFolderName(name), name)
  // The folder of a project is its name made safe, in any language, and never leaves the working folder.
  assert.equal(projectFolderOf('Shop', 'p'), 'Shop')
  assert.equal(projectFolderOf('Мой магазин', 'p'), 'Мой-магазин')
  assert.equal(projectFolderOf('../etc', 'p'), 'etc')
  assert.equal(projectFolderOf('///', 'p'), 'p')
})

test('a repository of the working folder is offered, and follows the ready agents', async () => {
  await until(async () => (await names()).includes('already-there'), 'the folder to be offered')
  const [repository] = (await overview()).repositories
  assert.deepEqual(repository.destinations, ['openai'])
  assert.equal(repository.project_id, null)
})

test('a project receives the repositories cloned and created for it, in the folder of the project', async () => {
  const { body: { id: projectId } } = await service.call('/api/projects', { method: 'POST', body: { name: 'Shop' } })
  const deviceId = (await overview()).devices[0].id
  const ask = async body => (await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, projectId, ...body } })).body.id
  const cloned = await ask({ kind: 'clone', url: 'https://git.example.test/owner/sample.git' })
  const created = await ask({ kind: 'create', name: 'fresh' })
  await waitInOrder(cloned, created)
  assert.equal((await request(cloned)).error, null)
  assert.equal((await request(created)).error, null)
  assert.deepEqual(readdirSync(workspace).sort(), ['Shop', 'already-there'])
  assert.deepEqual(readdirSync(join(workspace, 'Shop')).sort(), ['fresh', 'sample'])
  await until(async () => (await overview()).repositories.filter(r => r.project_id === projectId).length === 2, 'both repositories to join')
  const mine = (await overview()).repositories.filter(r => r.project_id === projectId).map(r => r.name).sort()
  assert.deepEqual(mine, ['Shop/fresh', 'Shop/sample'])
})

test('a repository without a project goes where it always went, and a project may have a name in any language', async () => {
  const deviceId = (await overview()).devices[0].id
  const loose = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, kind: 'create', name: 'loose' } })
  const { body: { id: projectId } } = await service.call('/api/projects', { method: 'POST', body: { name: 'Мой магазин' } })
  const russian = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, projectId, kind: 'create', name: 'backend' } })
  await waitInOrder(loose.body.id, russian.body.id)
  assert.equal((await request(loose.body.id)).error, null)
  assert.equal((await request(russian.body.id)).error, null)
  assert.ok(readdirSync(workspace).includes('loose'))
  assert.deepEqual(readdirSync(join(workspace, 'Мой-магазин')), ['backend'])
  await until(async () => (await names()).includes('Мой-магазин/backend'), 'the repository to be offered')
})

test('a folder that is a repository cannot hold a project, and an existing folder is not overwritten', async () => {
  const deviceId = (await overview()).devices[0].id
  const { body: { id: projectId } } = await service.call('/api/projects', { method: 'POST', body: { name: 'already-there' } })
  const inside = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, projectId, kind: 'create', name: 'x' } })
  await until(async () => (await request(inside.body.id)).status === 'failed', 'the refusal')
  assert.match((await request(inside.body.id)).error, /is a repository itself/)
  assert.ok(!readdirSync(join(workspace, 'already-there')).includes('x'))
  const clash = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, kind: 'create', name: 'already-there' } })
  await until(async () => (await request(clash.body.id)).status === 'failed', 'the refusal')
  assert.match((await request(clash.body.id)).error, /already exists/)
  const again = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, projectId: (await overview()).projects.find(p => p.name === 'Shop').id, kind: 'create', name: 'fresh' } })
  await until(async () => (await request(again.body.id)).status === 'failed', 'the refusal')
  assert.match((await request(again.body.id)).error, /already exists/)
  const bad = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, kind: 'clone', url: 'file:///tmp/x' } })
  assert.equal(bad.status, 400)
})

test('a clone that fails leaves no project folder behind', async () => {
  const deviceId = (await overview()).devices[0].id
  const { body: { id: projectId } } = await service.call('/api/projects', { method: 'POST', body: { name: 'Broken' } })
  const failing = await service.call('/api/repository-requests', { method: 'POST',
    body: { deviceId, projectId, kind: 'clone', url: 'https://nowhere.example.test/owner/missing.git' } })
  await until(async () => (await request(failing.body.id)).status === 'failed', 'the failure', 60000)
  assert.ok(!readdirSync(workspace).includes('Broken'), readdirSync(workspace).join(','))
})

test('repositories found one level into a folder are offered, and one inside a repository is never entered', async () => {
  mkdirSync(join(workspace, 'Manual'))
  execFileSync('git', ['init', '-q', '-b', 'main', join(workspace, 'Manual', 'one')])
  git(join(workspace, 'Manual', 'one'), '-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'one')
  execFileSync('git', ['init', '-q', '-b', 'main', join(workspace, 'already-there', 'inner')])
  mkdirSync(join(workspace, 'Deep', 'a', 'b'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', join(workspace, 'Deep', 'a', 'b')])
  await until(async () => (await names()).includes('Manual/one'), 'the repository in the folder to be offered')
  await new Promise(resolve => setTimeout(resolve, 1500))
  const offered = await names()
  assert.ok(!offered.some(n => n.includes('inner')), `a repository inside a repository: ${offered}`)
  assert.ok(!offered.some(n => n.includes('Deep')), `two levels down: ${offered}`)
  assert.ok(offered.includes('already-there') && offered.includes('loose'), 'those at the top stay as they were')
})

test('what a project manager is launched with is kept with the project, checked, and kept when the name changes', async () => {
  const project = (await overview()).projects.find(p => p.name === 'Shop')
  const device = (await overview()).devices[0].id
  assert.equal(project.folder, 'Shop')
  assert.deepEqual(project.settings, {})
  const save = settings => service.call(`/api/projects/${project.id}`, { method: 'PATCH', body: { settings } })
  assert.equal((await save({ deviceId: device, agent: 'claude', model: 'claude-sonnet-5-5', permission: 'auto', ignored: 'x' })).status, 200)
  assert.deepEqual((await overview()).projects.find(p => p.id === project.id).settings,
    { deviceId: device, agent: 'claude', model: 'claude-sonnet-5-5', permission: 'auto' })
  // A manager may work with full access, a computer must be the owner's, a model name must be a name.
  assert.equal((await save({ deviceId: device, agent: 'claude', model: 'claude-sonnet-5-5', permission: 'full' })).status, 200)
  assert.equal((await save({ permission: 'everything' })).status, 400)
  assert.deepEqual(await save({ deviceId: 'dev_nobody' }).then(r => [r.status, r.body]), [404, { error: 'Unknown computer' }])
  assert.equal((await save({ model: 'a model; rm -rf /' })).status, 400)
  assert.equal((await save({ agent: 'Not An Agent' })).status, 400)
  assert.equal((await save('text')).status, 400)
  assert.equal((await save({ agent: true })).status, 400)
  assert.equal((await save({ model: ['claude'] })).status, 400)
  assert.equal((await service.call(`/api/projects/${project.id}`, { method: 'PATCH', body: { name: 'Shop' } })).status, 200)
  assert.equal((await overview()).projects.find(p => p.id === project.id).settings.agent, 'claude')
  // Saving nothing clears them.
  assert.equal((await save({})).status, 200)
  assert.deepEqual((await overview()).projects.find(p => p.id === project.id).settings, {})
})

test('a project takes its own limit with it when it is deleted', async () => {
  const doomed = (await service.call('/api/projects', { method: 'POST', body: { name: 'Doomed' } })).body.id
  const limit = await service.call('/api/budgets', { method: 'POST', body: { scope: 'project_total', scopeKey: doomed, metric: 'usd', amount: 5, perStep: 0.1 } })
  assert.equal(limit.status, 201, JSON.stringify(limit.body))
  assert.ok((await service.call('/api/budgets')).body.budgets.some(b => b.scope_key === doomed))
  assert.equal((await service.call(`/api/projects/${doomed}`, { method: 'DELETE' })).status, 200)
  assert.ok(!(await service.call('/api/budgets')).body.budgets.some(b => b.scope_key === doomed), 'the limit stays after its project')
})

test('projects belong to their account and leave their repositories behind when deleted', async () => {
  const project = (await overview()).projects.find(p => p.name === 'Shop')
  const repository = (await overview()).repositories.find(r => r.project_id === project.id)
  const stranger = await service.call(`/api/projects/${project.id}`, { method: 'DELETE', cookie: '' })
  assert.equal(stranger.status, 401)
  assert.equal((await service.call(`/api/projects/${project.id}`, { method: 'DELETE' })).status, 200)
  const after = (await overview()).repositories.find(r => r.id === repository.id)
  assert.equal(after.project_id, null)
})

test('a repository removed by hand stays away, and a vanished folder is withdrawn', async () => {
  assert.equal((await executor.cli('repo', 'remove', join(workspace, 'Shop', 'fresh'))).code, 0)
  await until(async () => !(await names()).includes('Shop/fresh'), 'the removal')
  rmSync(join(workspace, 'already-there'), { recursive: true, force: true })
  await until(async () => !(await names()).includes('already-there'), 'the withdrawal')
  const expected = ['Manual/one', 'Shop/sample', 'loose', 'Мой-магазин/backend'].sort()
  await until(async () => JSON.stringify(await names()) === JSON.stringify(expected), 'the folders to settle').catch(() => {})
  assert.deepEqual(await names(), expected)
})

test('the working folder saved on Computers waits for the executor and creates the next project there', async () => {
  const next = realpathSync(mkdtempSync(join(tmpdir(), 'ns-work-next-')))
  const device = (await overview()).devices[0]
  const settings = (path, cookie) => service.call('/api/devices/' + device.id + '/workspace', { method: 'PATCH', body: { path }, cookie })
  const browser = createBrowser({ baseUrl: service.url })
  try {
    assert.equal((await settings(next, '')).status, 401)
    assert.equal((await settings('relative')).status, 400)
    await executor.stop()
    const requested = await settings(next)
    assert.equal(requested.status, 200)
    const pending = (await overview()).devices[0].workspace_settings.pending
    assert.equal(pending.path, next)
    const win = await browser.openWindow({ url: '/#/computers/' + device.id, cookie: service.cookie })
    const control = "Array.from(document.querySelectorAll('button')).find(button => button.getAttribute('title') === 'Defaults and permissions')"
    await win.waitFor(`return !!(${control})`, 'computer settings control')
    await win.eval(`(${control}).click()`)
    await win.waitFor("return document.querySelector('.settings [role=status]')?.textContent.includes('Waiting for the computer')", 'pending folder hint')

    const project = await service.call('/api/projects', { method: 'POST', body: { name: 'Changed workspace' } })
    const repository = await service.call('/api/repository-requests', {
      method: 'POST', body: { deviceId: device.id, projectId: project.body.id, kind: 'create', name: 'clean' }
    })
    assert.equal(repository.status, 201)
    executor.start()
    const folder = await until(async () => {
      const row = (await overview()).devices[0].workspace_settings
      return !row.pending && row.path
    }, 'the executor to confirm the new folder')
    assert.equal(folder, next)
    await win.waitFor("return !!document.querySelector('.settings input[name=path]') && !document.querySelector('.settings [role=status]')", 'the updated computer settings')
    const made = await until(async () => {
      const row = await request(repository.body.id)
      return row?.status !== 'pending' && row
    }, 'the repository created in the new workspace')
    assert.equal(made.status, 'done', made.error)
    assert.deepEqual(readdirSync(join(next, 'Changed-workspace')), ['clean'])

    const bad = await settings(join(next, 'missing'))
    assert.equal(bad.status, 200)
    const failed = await until(async () => (await overview()).devices[0].workspace_settings.error, 'the rejected directory')
    assert.match(failed, /not a folder/)
    assert.equal((await overview()).devices[0].workspace_settings.path, next)
  } finally {
    await browser.close()
    await executor.cli('workspace', 'set', workspace)
    rmSync(next, { recursive: true, force: true })
  }
})
