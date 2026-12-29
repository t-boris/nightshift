// Projects group repositories, and a computer clones or creates new ones in its working folder.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderNameOf, isFolderName, isRepositoryAddress } from '../shared/address.mjs'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, source
const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-work-')))
const overview = () => service.overview()
const names = async () => (await overview()).repositories.map(r => r.name).sort()
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' })
const request = async id => (await overview()).requests.find(r => r.id === id)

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
  for (const name of ['..', '.hidden', 'a/b', '']) assert.ok(!isFolderName(name), name)
})

test('a repository of the working folder is offered, and follows the ready agents', async () => {
  await until(async () => (await names()).includes('already-there'), 'the folder to be offered')
  const [repository] = (await overview()).repositories
  assert.deepEqual(repository.destinations, ['openai'])
  assert.equal(repository.project_id, null)
})

test('a project receives the repositories cloned and created for it', async () => {
  const { body: { id: projectId } } = await service.call('/api/projects', { method: 'POST', body: { name: 'Shop' } })
  const deviceId = (await overview()).devices[0].id
  const ask = async body => (await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, projectId, ...body } })).body.id
  const cloned = await ask({ kind: 'clone', url: 'https://git.example.test/owner/sample.git' })
  const created = await ask({ kind: 'create', name: 'fresh' })
  await until(async () => (await request(cloned)).status !== 'pending' && (await request(created)).status !== 'pending', 'both requests')
  assert.equal((await request(cloned)).error, null)
  assert.equal((await request(created)).error, null)
  assert.deepEqual(readdirSync(workspace).sort(), ['already-there', 'fresh', 'sample'])
  const mine = (await overview()).repositories.filter(r => r.project_id === projectId).map(r => r.name).sort()
  assert.deepEqual(mine, ['fresh', 'sample'])
})

test('an existing folder is not overwritten and a bad address is refused', async () => {
  const deviceId = (await overview()).devices[0].id
  const clash = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, kind: 'create', name: 'fresh' } })
  await until(async () => (await request(clash.body.id)).status === 'failed', 'the refusal')
  assert.match((await request(clash.body.id)).error, /already exists/)
  const bad = await service.call('/api/repository-requests', { method: 'POST', body: { deviceId, kind: 'clone', url: 'file:///tmp/x' } })
  assert.equal(bad.status, 400)
})

test('projects belong to their account and leave their repositories behind when deleted', async () => {
  const project = (await overview()).projects[0]
  const repository = (await overview()).repositories.find(r => r.project_id === project.id)
  const stranger = await service.call(`/api/projects/${project.id}`, { method: 'DELETE', cookie: '' })
  assert.equal(stranger.status, 401)
  assert.equal((await service.call(`/api/projects/${project.id}`, { method: 'DELETE' })).status, 200)
  const after = (await overview()).repositories.find(r => r.id === repository.id)
  assert.equal(after.project_id, null)
})

test('a repository removed by hand stays away, and a vanished folder is withdrawn', async () => {
  assert.equal((await executor.cli('repo', 'remove', join(workspace, 'fresh'))).code, 0)
  await until(async () => !(await names()).includes('fresh'), 'the removal')
  rmSync(join(workspace, 'already-there'), { recursive: true, force: true })
  await until(async () => !(await names()).includes('already-there'), 'the withdrawal')
  assert.deepEqual(await names(), ['sample'])
})
