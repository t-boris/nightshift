import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, owner, github, pull
const withCookie = (cookie, path, method = 'GET', body) => service.call('/api/' + path, { cookie, method, body })
const register = async (created, address) => {
  const result = await withCookie('', 'register', 'POST', {
    name: address, email: address + '@example.test', password: 'fixture-password', invitation: created
  })
  assert.equal(result.status, 201, JSON.stringify(result.body))
  return result.headers.get('set-cookie').split(';')[0]
}
const privateProject = async name => {
  const result = await withCookie(owner, 'projects', 'POST', { name })
  assert.equal(result.status, 201)
  return result.body.id
}
const invite = async (cookie, project) => {
  const response = await withCookie(cookie, `projects/${project}/invitations`, 'POST')
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.code
}

before(async () => {
  github = createServer((request, response) => {
    response.writeHead(request.url === '/repos/example-fixture/team/pulls/42' && pull ? 200 : 404, { 'content-type': 'application/json' })
    response.end(JSON.stringify(pull ?? {}))
  })
  await new Promise(resolve => github.listen(0, '127.0.0.1', resolve))
  service = new Service(await createDatabase('ns_project_members'), { githubApp: { api: `http://127.0.0.1:${github.address().port}` } })
  await service.start()
  await service.signIn()
  owner = service.cookie
})

after(async () => { await service?.stop(); github?.close() })

test('members can invite others to one project and cannot expose a separate project or consume a link twice', async () => {
  const shared = await privateProject('Shared')
  const privateId = await privateProject('Personal')
  const first = await invite(owner, shared)
  const second = await register(first, 'project-member')
  const secondProjects = (await withCookie(second, 'overview')).body.projects
  assert.deepEqual(secondProjects.map(p => [p.id, p.joined]), [[shared, true]])

  const concealed = await withCookie(second, `projects/${privateId}/members`)
  const missing = await withCookie(second, 'projects/prj_missing/members')
  assert.equal(concealed.status, 404)
  assert.deepEqual(concealed.body, missing.body)
  assert.equal((await withCookie(second, `projects/${privateId}/invitations`, 'POST')).status, 404)
  const thirdCode = (await withCookie(owner, 'invitations', 'POST')).body.code
  const third = await register(thirdCode, 'existing-member')
  assert.equal((await withCookie(third, 'project-invitations/accept', 'POST', { code: first })).status, 404)

  const another = await invite(second, shared)
  const joined = await Promise.all([
    withCookie(third, 'project-invitations/accept', 'POST', { code: another }),
    withCookie(third, 'project-invitations/accept', 'POST', { code: another })
  ])
  assert.deepEqual(joined.map(r => r.status).sort(), [200, 404])
  assert.deepEqual(joined.find(r => r.status === 200).body, { projectId: shared })
  const members = await withCookie(third, `projects/${shared}/members`)
  assert.deepEqual(new Map(members.body.members.map(m => [m.name, m.owner])),
    new Map([['Owner', true], ['existing-member', false], ['project-member', false]]))
  const future = await invite(second, shared)
  assert.equal((await withCookie(second, `projects/${shared}/membership`, 'DELETE')).status, 200)
  assert.equal((await withCookie(second, `projects/${shared}/members`)).status, 404)
  assert.deepEqual((await withCookie(second, 'overview')).body.projects, [])
  assert.equal((await withCookie(second, 'project-invitations/accept', 'POST', { code: future })).status, 404)
  assert.equal((await withCookie(owner, `projects/${shared}/membership`, 'DELETE')).status, 409)
})

test('a member attaches their clone, runs a task there and shares the named result', async t => {
  const shared = await privateProject('Shared repository')
  const guest = await register(await invite(owner, shared), 'clone-owner')
  const installations = [
    { cookie: owner, executor: new Executor(), repo: fixtureRepository() },
    { cookie: guest, executor: new Executor(), repo: fixtureRepository() }
  ]
  t.after(async () => {
    await Promise.all(installations.map(i => i.executor.stop()))
    for (const i of installations) {
      i.executor.remove()
      i.repo.remove()
    }
  })
  for (const i of installations) {
    i.repo.git('remote', 'add', 'origin', 'https://github.com/example-fixture/team.git')
    const code = (await withCookie(i.cookie, 'pairing-codes', 'POST')).body.code
    assert.equal((await i.executor.cli('pair', service.url, code)).code, 0)
    assert.equal((await i.executor.cli('repo', 'add', i.repo.directory)).code, 0)
    const overview = (await withCookie(i.cookie, 'overview')).body
    const local = overview.repositories.find(r => r.path === realpathSync(i.repo.directory))
    assert.ok(local, 'a clone on the paired fixture computer')
    i.repository = local.id
    assert.equal((await withCookie(i.cookie, `repositories/${i.repository}/project`, 'PUT', { projectId: shared })).status, 200)
  }
  const repositories = await service.app.pool.query(
    'SELECT project_repository_id FROM repository WHERE id = ANY($1)', [installations.map(i => i.repository)])
  assert.equal(new Set(repositories.rows.map(r => r.project_repository_id)).size, 1)
  const [{ repository: own }, { repository: their, executor }] = installations
  const logicalId = repositories.rows[0].project_repository_id
  const guestOverview = await withCookie(guest, 'overview')
  assert.ok(guestOverview.body.projectRepositories.some(r => r.id === logicalId && r.project_id === shared))
  assert.equal((await withCookie(guest, `repositories/${own}/project`, 'PUT', { projectId: shared })).status, 404)
  executor.start()
  const submitted = await service.submit('task-from-project-member', {
    repositoryId: their, instruction: 'amend the shared project fixture', testCommand: 'true'
  })
  // The owner cannot start this member's task on the member's machine through the ordinary submit path.
  assert.equal(submitted.status, 404)
  const task = await service.call('/api/tasks', {
    cookie: guest, method: 'POST', headers: { 'idempotency-key': 'task-from-project-member' },
    body: { repositoryId: logicalId, instruction: 'amend the shared project fixture', testCommand: 'true' }
  })
  assert.equal(task.status, 201, JSON.stringify(task.body))
  const result = await until(async () => {
    const list = (await withCookie(owner, `projects/${shared}/shared-tasks`)).body.tasks
    return list.find(row => row.id === task.body.id && row.status === 'succeeded')
  }, 'the member’s shared result')
  assert.equal(result.author, 'clone-owner')
  assert.match(result.revision, /^[a-f\d]{40}$/)
  const detail = await readTask(guest, task.body.id)
  const url = 'https://github.com/example-fixture/team/pull/42'
  pull = { head: { sha: 'deadbeef'.repeat(5), ref: detail.attempts[0].branch }, base: { ref: 'main', repo: { full_name: 'example-fixture/team' } } }
  assert.equal((await withCookie(guest, `tasks/${task.body.id}/pull-request`, 'POST', { url })).status, 409)
  pull.head.sha = detail.change.head
  assert.equal((await withCookie(owner, `tasks/${task.body.id}/pull-request`, 'POST', { url })).status, 404)
  assert.equal((await withCookie(guest, `tasks/${task.body.id}/pull-request`, 'POST', { url })).status, 200)
  const published = (await withCookie(owner, `projects/${shared}/shared-tasks`)).body.tasks.find(row => row.id === task.body.id)
  assert.deepEqual(published.pull_request, { url, number: 42, head: detail.change.head })
  const cost = await withCookie(owner, `projects/${shared}/member-usage`)
  assert.equal(cost.status, 200)
  assert.deepEqual(cost.body.members.map(m => [m.name, m.attempts]), [['clone-owner', 1]])
  assert.equal((await withCookie('', `projects/${shared}/shared-tasks`)).status, 401)

  const item = await withCookie(owner, 'items', 'POST', {
    repositoryId: own, title: 'Shared draft', description: 'Project context'
  })
  assert.equal(item.status, 201)
  const call = await withCookie(owner, 'discoveries', 'POST', { title: 'Project call', projectId: shared })
  assert.equal(call.status, 201)
  const workflow = await withCookie(owner, 'workflows', 'POST', {
    name: 'Shared workflow', definition: { steps: [{ id: 'plan', type: 'agent', mode: 'investigate' }] }
  })
  assert.equal(workflow.status, 201, JSON.stringify(workflow.body))
  const copy = await withCookie(owner, `workflows/${workflow.body.id}/copy`, 'POST', { projectId: shared })
  assert.equal(copy.status, 200, JSON.stringify(copy.body))

  for (const [kind, property, id] of [
    ['items', 'items', item.body.id], ['discoveries', 'spaces', call.body.id], ['workflows', 'workflows', copy.body.id]
  ]) {
    const list = await withCookie(guest, `${kind}?project=${shared}`)
    assert.equal(list.status, 200)
    assert.ok(list.body[property].some(row => row.id === id))
    assert.equal((await withCookie(guest, `${kind}/${id}`)).status, 200)
  }
  assert.equal((await withCookie(guest, `workflows/${workflow.body.id}`)).status, 404)
  const guestItem = await withCookie(guest, 'items', 'POST', { repositoryId: logicalId, title: 'Guest draft' })
  assert.equal(guestItem.status, 201)
  assert.equal((await withCookie(owner, 'items/' + guestItem.body.id)).status, 200)
  const guestCall = await withCookie(guest, 'discoveries', 'POST', { title: 'Guest call', projectId: shared })
  assert.equal(guestCall.status, 201)
  assert.equal((await withCookie(owner, 'discoveries/' + guestCall.body.id)).status, 200)
  assert.equal((await withCookie(guest, `projects/${shared}/membership`, 'DELETE')).status, 200)
  for (const [kind, id] of [['items', item.body.id], ['discoveries', call.body.id], ['workflows', copy.body.id]]) {
    assert.equal((await withCookie(guest, `${kind}/${id}`)).status, 404)
  }
})

async function readTask (cookie, id) {
  const { status, body } = await withCookie(cookie, `tasks/${id}`)
  assert.equal(status, 200)
  return body
}

test('a member prepares GitHub repositories once on their own computer and reuses a matching project copy', async t => {
  const project = await privateProject('Dogfood')
  const guest = await register(await invite(owner, project), 'prepare-member')
  const [mine, theirs] = [new Executor(), new Executor()]
  const [remote, prepared] = [fixtureRepository(), fixtureRepository()]
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'ns-prepare-')))
  t.after(async () => {
    await theirs.stop()
    mine.remove(); theirs.remove(); remote.remove(); prepared.remove()
    rmSync(folder, { recursive: true, force: true })
  })
  const url = 'https://github.com/example-fixture/team.git'
  remote.git('remote', 'add', 'origin', url)
  prepared.git('remote', 'add', 'origin', url)
  for (const [cookie, executor] of [[owner, mine], [guest, theirs]]) {
    const code = (await withCookie(cookie, 'pairing-codes', 'POST')).body.code
    assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  }
  assert.equal((await mine.cli('repo', 'add', remote.directory)).code, 0)
  const source = (await withCookie(owner, 'overview')).body.repositories.find(row => row.path === realpathSync(remote.directory))
  assert.equal((await withCookie(owner, `repositories/${source.id}/project`, 'PUT', { projectId: project })).status, 200)
  const deviceId = (await withCookie(guest, 'overview')).body.devices[0].id
  const prepare = id => withCookie(guest, `projects/${project}/prepare`, 'POST', { deviceId: id })
  assert.equal((await prepare(source.device_id)).status, 404)
  assert.equal((await prepare(deviceId)).status, 409)
  assert.equal((await theirs.cli('workspace', 'set', folder)).code, 0)
  await service.app.pool.query(`UPDATE device SET stats = jsonb_build_object('workspace', $2::text) WHERE id = $1`, [deviceId, folder])

  const expected = { folder: join(folder, 'Dogfood'), ready: [], waiting: ['team'], needsAttention: [] }
  assert.deepEqual((await Promise.all([prepare(deviceId), prepare(deviceId)])).map(r => r.body), [expected, expected])
  const queued = (await withCookie(guest, 'overview')).body.requests.filter(q => q.project_id === project)
  assert.equal(queued.length, 1)
  mkdirSync(expected.folder)
  const alreadyHere = join(expected.folder, 'team')
  renameSync(prepared.directory, alreadyHere)
  theirs.start()
  await until(async () => (await withCookie(guest, 'overview')).body.requests.find(q => q.id === queued[0].id)?.status === 'done', 'the existing clone to be attached')
  assert.deepEqual((await prepare(deviceId)).body, { ...expected, ready: ['team'], waiting: [] })
  assert.equal(theirs.turns(), 0)
})
