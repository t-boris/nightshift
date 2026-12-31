// F89 through the HTTP service, Git and three isolated executors with stand-in Codex.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, loadMigrations, migrate } from '../server/db.mjs'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

const REMOTE = 'https://github.com/nightshift-fixtures/sum.git'
const post = (service, path, body, key) => service.call('/api/' + path, {
  method: 'POST', body, headers: key ? { 'idempotency-key': key } : {}
})
const route = (device, labels = []) => ({ computer: device ? 'named' : 'any', ...(device ? { device } : {}), labels })

test('one repository on three executors routes an item, enforces labels and moves a waiting task once', async t => {
  const url = await createDatabase('ns_routing')
  const pool = createPool(url)
  const service = new Service(url, { leaseSeconds: 3 })
  const hosts = []
  t.after(async () => {
    try { await Promise.all(hosts.map(h => h.executor.stop())) } finally {
      try { await service.stop() } finally {
        await pool.end()
        for (const h of hosts) { h.executor.remove(); h.repo.remove() }
      }
    }
  })
  await service.start()
  await service.signIn()
  const { body: project } = await post(service, 'projects', { name: 'Routing' })
  for (const [index, name] of ['One', 'Two', 'Three'].entries()) {
    const executor = new Executor()
    const repo = fixtureRepository()
    const host = { executor, repo, name }
    hosts.push(host)
    repo.git('remote', 'add', 'origin', index === 1 ? 'git@github.com:nightshift-fixtures/sum.git' : REMOTE)
    const { body: { code } } = await post(service, 'pairing-codes')
    assert.equal((await executor.cli('pair', service.url, code, '--name', name)).code, 0)
    assert.equal((await executor.cli('repo', 'add', repo.directory, '--name', name)).code, 0)
    host.clone = (await service.overview()).repositories.find(r => r.name === name)
    assert.equal((await service.call('/api/repositories/' + host.clone.id + '/project',
      { method: 'PUT', body: { projectId: project.id } })).status, 200)
    executor.start()
  }
  const [one, two, three] = hosts.map(h => h.clone.device_id)
  const setLimits = (device, paused) => service.call('/api/devices/' + device + '/limits', { method: 'PATCH', body: { paused } })
  const overview = await until(async () => {
    const view = await service.overview()
    return view.devices.filter(d => d.online && d.agents?.some(a => a.available)).length === 3 && view
  }, 'three connected executors')
  const logical = overview.projectRepositories?.find(r => r.project_id === project.id)
  assert.equal(logical?.git_address, REMOTE)
  assert.equal(overview.projectRepositories.filter(r => r.project_id === project.id).length, 1)
  assert.deepEqual(new Set(logical.clones.map(c => c.device_id)), new Set([one, two, three]))
  assert(logical.clones.every(c => c.owner === 'Owner'))
  const hostLabels = overview.devices.find(d => d.id === one).labels
  assert(hostLabels.includes('os:' + process.platform))
  assert(hostLabels.includes('cpu:' + process.arch))
  assert(hostLabels.includes('tool:git'))

  const { body: item } = await post(service, 'items', { repositoryId: logical.id, title: 'A portable item',
    criteria: [{ body: 'Check the sum', checkCommand: 'true' }] })
  assert.equal((await post(service, 'items/' + item.id + '/state', { state: 'ready' })).status, 200)
  await setLimits(three, true)
  const { body: busy } = await service.submit('routing-busy-host', {
    repositoryId: logical.id, instruction: 'slow', mode: 'investigate', routing: route(one)
  })
  await until(async () => (await service.task(busy.id)).status === 'running', 'one busy computer')
  const result = await post(service, 'items/' + item.id + '/implement', {
    instruction: 'amend a portable item', testCommand: 'true', routing: route(null, ['cpu:' + process.arch, 'tool:git'])
  }, 'routing-item')
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const change = result.body
  const chosen = await until(async () => {
    const task = await service.task(change.id)
    return ['succeeded', 'failed', 'interrupted'].includes(task.status) && task
  }, 'item launched on the only free clone')
  assert.equal(chosen.status, 'succeeded', JSON.stringify(chosen.attempts.map(a => a.result)))
  assert.equal(chosen.computer.id, two)
  assert.match(chosen.attempts[0].reason, /free slot.*tool:git/i)
  assert.equal((await service.call('/api/items/' + item.id)).body.project_repository_id, logical.id)
  assert.equal((await post(service, 'tasks/' + busy.id + '/cancel')).status, 200)
  await until(async () => (await service.task(busy.id)).status === 'cancelled', 'the busy slot to be released')

  const { body: held } = await service.submit('routing-missing', {
    repositoryId: hosts[0].clone.id, instruction: 'inspect', mode: 'investigate', routing: route(null, ['tool:unsupported'])
  })
  const missing = await until(async () => {
    const task = await service.task(held.id)
    return task.status_reason?.includes('tool:unsupported') && task
  }, 'reason for unavailable label')
  assert.equal(missing.status, 'waiting')
  assert.equal(missing.attempts.length, 0)

  // Managed OS label on this executor. The actual Linux OS report is tested on the live Alpine stand.
  await pool.query("UPDATE device SET labels = labels || '{os:win32}'::text[] WHERE id = $1", [two])
  const { body: workflow } = await post(service, 'workflows', { name: 'Revision routing', definition: { steps: [
    { id: 'plan', name: 'Plan', kind: 'agent', role: 'plan', agents: ['codex'], instruction: '[usage 1]', labels: ['os:win32'] },
    { id: 'implement', name: 'Implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend workflow',
      command: 'true', after: ['plan'] },
    { id: 'verify', name: 'Verify exact commit', kind: 'check', command: 'test -s notes.txt', after: ['implement'], labels: ['os:win32'] }
  ] } })
  assert.equal((await post(service, 'workflows/' + workflow.id + '/publish')).status, 200)
  // The implementation's legacy anchor is deterministic and stays on this clone.
  const { body: work } = await post(service, 'items', { repositoryId: hosts[0].clone.id, title: 'A revision checked elsewhere',
    criteria: [{ body: 'Changed tree exists', checkCommand: 'true' }] })
  assert.equal((await post(service, 'items/' + work.id + '/state', { state: 'ready' })).status, 200)
  const { body: run } = await post(service, 'runs', { workflowId: workflow.id, workItemId: work.id }, 'routing-workflow')
  const graph = async () => (await service.call('/api/runs/' + run.id)).body
  const stepTask = async id => {
    const step = (await graph()).steps.find(s => s.step_id === id && s.current)
    return step?.task_id ? service.task(step.task_id) : null
  }
  const blocked = await until(async () => {
    const task = await stepTask('verify')
    return task?.status_reason?.includes('has commit') && task
  }, 'the required Windows-label clone must also have the exact revision')
  assert.equal((await stepTask('plan')).computer.id, two)
  assert.equal(blocked.attempts.length, 0)
  const changed = await stepTask('implement')
  assert.equal(changed.computer.id, one)
  const revision = changed.attempts.at(-1).result.headCommit
  hosts[1].repo.git('fetch', hosts[0].repo.directory, revision)
  hosts[1].repo.git('update-ref', 'refs/heads/main', revision)
  // Re-report the local branch head via the executor CLI as the site would on its next periodic sync.
  assert.equal((await hosts[1].executor.cli('repo', 'add', hosts[1].repo.directory, '--name', hosts[1].name)).code, 0)
  await until(async () => (await graph()).status === 'succeeded', 'workflow checks the now available exact revision')
  const verified = await stepTask('verify')
  assert.equal(verified.computer.id, two)
  assert.equal(verified.attempts.length, 1)
  assert.equal(verified.attempts[0].base_commit, revision)

  await setLimits(one, true)
  const submitted = await service.submit('routing-transfer', {
    repositoryId: hosts[0].clone.id, instruction: 'inspect after transfer [usage 1]', mode: 'investigate', routing: route(one)
  })
  assert.equal(submitted.status, 201)
  await hosts[0].executor.stop()
  const offer = await until(async () => {
    const task = await service.task(submitted.body.id)
    return task.moveOptions?.some(o => o.id === two) && task
  }, 'offline transfer offer', 40000)
  assert.equal(offer.status, 'waiting')
  const before = hosts.reduce((n, h) => n + h.executor.turns(), 0)
  const transfer = () => post(service, 'tasks/' + offer.id + '/move', { device: two })
  const responses = await Promise.all([transfer(), transfer()])
  assert(responses.every(r => [200, 409].includes(r.status)), JSON.stringify(responses.map(r => [r.status, r.body])))
  assert(responses.some(r => r.status === 200))
  hosts[0].executor.start()
  const moved = await until(async () => {
    const task = await service.task(offer.id)
    return ['succeeded', 'failed', 'interrupted'].includes(task.status) && task
  }, 'the transferred task result')
  assert.equal(moved.status, 'succeeded', JSON.stringify(moved.attempts.map(a => a.result)))
  assert.equal(moved.computer.id, two)
  assert.equal(moved.attempts.length, 1)
  assert.equal(hosts.reduce((n, h) => n + h.executor.turns(), 0), before + 1)
})

test('migration 028 to 029 preserves old tasks and items and backfills only known clone addresses', async t => {
  const url = await createDatabase('ns_routing_upgrade')
  const db = createPool(url)
  const service = new Service(url)
  t.after(async () => { try { await service.stop() } finally { await db.end() } })
  const all = await loadMigrations()
  const old = all.filter(m => m.version <= 28)
  await migrate(db, old)
  await db.query(`INSERT INTO account (id, name) VALUES ('old-owner', 'Old owner');
    INSERT INTO project (id, account_id, name, color) VALUES ('old-project', 'old-owner', 'Old project', '#E5484D');
    INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES
      ('old-a', 'Old A', 'darwin', 'test-a', 'old-owner'), ('old-b', 'Old B', 'linux', 'test-b', 'old-owner');
    INSERT INTO repository (id, device_id, name, path, default_branch, project_id) VALUES
      ('old-clone-a', 'old-a', 'sum', '/a/sum', 'main', 'old-project'),
      ('old-clone-b', 'old-b', 'sum', '/b/sum', 'main', 'old-project'),
      ('old-local', 'old-b', 'sum', '/local/sum', 'main', 'old-project');
    INSERT INTO repository_request (id, account_id, device_id, project_id, repository_id, kind, url, name, status) VALUES
      ('request-a', 'old-owner', 'old-a', 'old-project', 'old-clone-a', 'clone', '${REMOTE}', 'sum', 'done'),
      ('request-b', 'old-owner', 'old-b', 'old-project', 'old-clone-b', 'clone', 'git@github.com:nightshift-fixtures/sum.git', 'sum', 'done');
    INSERT INTO work_item (id, account_id, repository_id, kind, title) VALUES ('old-item', 'old-owner', 'old-clone-a', 'feature', 'Old item');
    INSERT INTO task (id, account_id, request_key, request_hash, repository_id, instruction, test_command, work_item_id)
      VALUES ('old-task', 'old-owner', 'old-req', 'old-hash', 'old-clone-a', 'Old instruction', 'true', 'old-item')`)
  await migrate(db, all)
  const { rows } = await db.query('SELECT id, git_address, project_repository_id FROM repository ORDER BY id')
  assert.equal(rows[0].git_address, REMOTE)
  assert.equal(rows[0].project_repository_id, rows[1].project_repository_id)
  assert.equal(rows[2].git_address, null)
  assert.notEqual(rows[0].project_repository_id, rows[2].project_repository_id)
  const { rows: [preserved] } = await db.query(`SELECT t.repository_id, t.request_hash, t.instruction, t.status, t.project_repository_id AS task_repository,
      w.title, w.project_repository_id AS item_repository FROM task t JOIN work_item w ON w.id = t.work_item_id WHERE t.id = 'old-task'`)
  assert.deepEqual(preserved, { repository_id: 'old-clone-a', request_hash: 'old-hash', instruction: 'Old instruction', status: 'waiting',
    task_repository: rows[0].project_repository_id, title: 'Old item', item_repository: rows[0].project_repository_id })
  // The old migration loader and an old-shaped write remain valid on the additive schema.
  await migrate(db, old, { allowNewer: true })
  await db.query("INSERT INTO work_item (id, account_id, repository_id, kind, title) VALUES ('old-write', 'old-owner', 'old-local', 'feature', 'Old writer')")
  assert.equal((await db.query("SELECT project_repository_id FROM work_item WHERE id = 'old-write'")).rows[0].project_repository_id, rows[2].project_repository_id)
  await service.start()
  assert.equal((await service.call('/api/health')).status, 200)
})
