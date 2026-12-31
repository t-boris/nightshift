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

  // Managed OS label reported through the real executor HTTP endpoint. Real Linux OS is tested on the live Alpine stand.
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const pairingTwo = JSON.parse(readFileSync(join(hosts[1].executor.home, 'pairing.json'), 'utf8'))
  const deviceTwo = (await service.overview()).devices.find(d => d.id === two)
  const labelReport = await fetch(`${service.url}/api/executor/agents`, {
    method: 'PUT', headers: { authorization: `Bearer ${pairingTwo.credential}`, 'content-type': 'application/json' },
    body: JSON.stringify({ agents: deviceTwo.agents, labels: [...deviceTwo.labels, 'os:win32'] })
  })
  assert.equal(labelReport.status, 200)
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

// --- F89 independent review regressions (З1–З6, Н1, Н3–Н5, test gaps 1–9) ---

const FINAL = ['succeeded', 'failed', 'interrupted', 'cancelled']
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function setupClones (t, dbName, names, { remote = REMOTE, projectName = 'Review', leaseSeconds = 3 } = {}) {
  const url = await createDatabase(dbName)
  const pool = createPool(url)
  const service = new Service(url, { leaseSeconds })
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
  const { body: project } = projectName ? await post(service, 'projects', { name: projectName }) : { body: null }
  for (const [index, name] of names.entries()) {
    const executor = new Executor()
    const repo = fixtureRepository()
    const host = { executor, repo, name }
    hosts.push(host)
    if (remote) repo.git('remote', 'add', 'origin', index === 1 && remote === REMOTE ? 'git@github.com:nightshift-fixtures/sum.git' : remote)
    const { body: { code } } = await post(service, 'pairing-codes')
    assert.equal((await executor.cli('pair', service.url, code, '--name', name)).code, 0)
    assert.equal((await executor.cli('repo', 'add', repo.directory, '--name', `sum-${name}`)).code, 0)
    host.clone = (await service.overview()).repositories.find(r => r.name === `sum-${name}`)
    if (project) {
      assert.equal((await service.call('/api/repositories/' + host.clone.id + '/project',
        { method: 'PUT', body: { projectId: project.id } })).status, 200)
    }
    executor.start()
  }
  const view = await until(async () => {
    const v = await service.overview()
    return v.devices.filter(d => d.online && d.agents?.some(a => a.available)).length === names.length && v
  }, `${names.length} connected executors`)
  const logical = project ? view.projectRepositories.find(r => r.project_id === project.id) : view.projectRepositories[0]
  return { pool, service, project, hosts, logical }
}

const waitFinished = (service, id, what, ms = 30000) => until(async () => {
  const task = await service.task(id)
  return FINAL.includes(task.status) && task
}, what, ms)

test('З1 & Н5: moving or removing a three-clone repository preserves every work item and creates no orphan rows on sync', async t => {
  const { pool, service, project: p1, hosts, logical } = await setupClones(t, 'ns_routing_z1', ['A', 'B', 'C'])
  const { body: p2 } = await post(service, 'projects', { name: 'Second' })

  // Н5: clear the pre-assignment unassigned row created during initial repo add, then verify repeated
  // periodic syncs of project clones do not insert stray project_id IS NULL rows via ON CONFLICT DO UPDATE.
  await pool.query(
    `DELETE FROM project_repository WHERE project_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM repository r WHERE r.project_repository_id = project_repository.id)`)
  for (const h of hosts) {
    assert.equal((await h.executor.cli('repo', 'add', h.repo.directory, '--name', `sum-${h.name}`)).code, 0)
  }
  const orphansAfterSync = (await pool.query(
    `SELECT id FROM project_repository WHERE project_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM repository r WHERE r.project_repository_id = project_repository.id)`)).rows
  assert.deepEqual(orphansAfterSync, [], 'periodic syncs must not create unreferenced project_id=NULL rows')

  // Create one work item anchored on each of the three clones.
  const itemIds = []
  for (const h of hosts) {
    const { body: item } = await post(service, 'items', {
      repositoryId: h.clone.id, title: `Item on ${h.name}`, criteria: [{ body: 'passes', checkCommand: 'true' }]
    })
    assert.equal((await post(service, `items/${item.id}/state`, { state: 'ready' })).status, 200)
    itemIds.push(item.id)
  }

  // Moving only clone A to P2 keeps all P1 items in P1, re-anchoring A's item onto an active P1 clone.
  assert.equal((await service.call(`/api/repositories/${hosts[0].clone.id}/project`,
    { method: 'PUT', body: { projectId: p2.id } })).status, 200)
  const itemAAfterSplit = (await service.call(`/api/items/${itemIds[0]}`)).body
  assert.equal(itemAAfterSplit.project_id, p1.id)
  assert.equal(itemAAfterSplit.project_repository_id, logical.id)
  assert.notEqual(itemAAfterSplit.repository_id, hosts[0].clone.id)
  const splitRun = await post(service, `items/${itemIds[0]}/implement`, { instruction: 'amend split check', testCommand: 'true' }, 'z1-split-run')
  assert.equal(splitRun.status, 200, JSON.stringify(splitRun.body))
  await waitFinished(service, splitRun.body.id, 'split item run')

  // Move A back to P1, then take the whole repository out of P1 one clone at a time (review probe P1).
  assert.equal((await service.call(`/api/repositories/${hosts[0].clone.id}/project`,
    { method: 'PUT', body: { projectId: p1.id } })).status, 200)
  for (const h of hosts) {
    assert.equal((await service.call(`/api/repositories/${h.clone.id}/project`,
      { method: 'PUT', body: { projectId: '' } })).status, 200)
  }
  const listedOut = (await service.call('/api/items')).body.items.filter(i => itemIds.includes(i.id))
  const ungrouped = (await service.overview()).projectRepositories.find(r => r.project_id === null && r.clones.length === 3)
  assert.ok(ungrouped, 'all 3 clones share one unassigned logical repository')
  for (const item of listedOut) {
    assert.equal(item.project_id, null, `item ${item.id} must leave P1`)
    assert.equal(item.project_repository_id, ungrouped.id, `item ${item.id} must move to unassigned logical repo`)
    const started = await post(service, `items/${item.id}/implement`,
      { instruction: 'amend after removal', testCommand: 'true', routing: route(null) }, `z1-out-${item.id}`)
    assert.equal(started.status, 200, `${item.id}: ${JSON.stringify(started.body)}`)
    assert.equal((await waitFinished(service, started.body.id, `run ${item.id} after removal`)).status, 'succeeded')
  }

  // Move all 3 clones into P2 one clone at a time -> all 3 items move to P2 and run.
  for (const h of hosts) {
    assert.equal((await service.call(`/api/repositories/${h.clone.id}/project`,
      { method: 'PUT', body: { projectId: p2.id } })).status, 200)
  }
  const p2Repo = (await service.overview()).projectRepositories.find(r => r.project_id === p2.id)
  assert.equal(p2Repo?.clones.length, 3)
  for (const id of itemIds) {
    const detail = (await service.call(`/api/items/${id}`)).body
    assert.equal(detail.project_id, p2.id)
    assert.equal(detail.project_repository_id, p2Repo.id)
  }

  // Atomic single-call removal by logical project_repository_id moves all 3 clones and all 3 items together.
  assert.equal((await service.call(`/api/repositories/${p2Repo.id}/project`,
    { method: 'PUT', body: { projectId: '' } })).status, 200)
  const afterLogicalOut = (await service.overview()).projectRepositories.find(r => r.project_id === null && r.clones.length === 3)
  assert.ok(afterLogicalOut)
  for (const id of itemIds) {
    const detail = (await service.call(`/api/items/${id}`)).body
    assert.equal(detail.project_id, null)
    assert.equal(detail.project_repository_id, afterLogicalOut.id)
    const started = await post(service, `items/${id}/implement`,
      { instruction: 'amend after atomic removal', testCommand: 'true', routing: route(null) }, `z1-atomic-${id}`)
    assert.equal(started.status, 200, JSON.stringify(started.body))
    assert.equal((await waitFinished(service, started.body.id, `atomic run ${id}`)).status, 'succeeded')
  }
})

test('З2: Run check, bug-from-evidence and decision publication work after implementing on a non-anchor clone', async t => {
  const { service, hosts, logical } = await setupClones(t, 'ns_routing_z2', ['A', 'B'])
  const [anchor, other] = [...hosts].sort((x, y) => x.clone.id < y.clone.id ? -1 : 1)

  const { body: item } = await post(service, 'items', {
    repositoryId: logical.id, title: 'Portable check item',
    criteria: [
      { body: 'Notes exist', checkCommand: 'test -s notes.txt' },
      { body: 'Missing file fails', checkCommand: 'test -f does-not-exist.txt' }
    ]
  })
  assert.equal((await post(service, `items/${item.id}/state`, { state: 'ready' })).status, 200)

  // Implement on the non-anchor clone B so the head commit exists ONLY on B.
  const impl = await post(service, `items/${item.id}/implement`, {
    instruction: 'amend non-anchor', testCommand: 'true', routing: route(other.clone.device_id)
  }, 'z2-implement')
  assert.equal(impl.status, 200)
  const implDone = await waitFinished(service, impl.body.id, 'non-anchor implement')
  assert.equal(implDone.status, 'succeeded')
  assert.equal(implDone.computer.id, other.clone.device_id)
  const headCommit = implDone.attempts.at(-1).result.headCommit

  // Manual "Run check" routes to B (exact commit) and passes instead of failing on anchor A.
  const detail = (await service.call(`/api/items/${item.id}`)).body
  const passCheck = await post(service, `items/${item.id}/checks`, { criterionId: detail.criteria[0].id }, 'z2-check-pass')
  assert.equal(passCheck.status, 200)
  const passDone = await waitFinished(service, passCheck.body.id, 'passing criterion check')
  assert.equal(passDone.status, 'succeeded', passDone.status_reason)
  assert.equal(passDone.computer.id, other.clone.device_id)
  assert.equal(passDone.required_commit, headCommit)
  assert.equal((await service.call(`/api/items/${item.id}`)).body.criteria[0].proof, 'passed')

  // Failing check on B -> bugFromEvidence inherits logical repository and can be implemented on anchor A.
  const failCheck = await post(service, `items/${item.id}/checks`, { criterionId: detail.criteria[1].id }, 'z2-check-fail')
  assert.equal(failCheck.status, 200)
  const failDone = await waitFinished(service, failCheck.body.id, 'failing criterion check')
  assert.equal(failDone.status, 'failed')
  assert.equal(failDone.computer.id, other.clone.device_id)
  const evidence = (await service.call(`/api/items/${item.id}`)).body.criteria[1].latest
  const { body: bug } = await post(service, `evidence/${evidence.id}/bug`, {})
  const bugDetail = (await service.call(`/api/items/${bug.id}`)).body
  assert.equal(bugDetail.project_repository_id, logical.id)
  assert.equal((await post(service, `items/${bug.id}/state`, { state: 'ready' })).status, 200)
  const bugImpl = await post(service, `items/${bug.id}/implement`,
    { instruction: 'amend fix bug', testCommand: 'true', routing: route(anchor.clone.device_id) }, 'z2-bug-impl')
  assert.equal(bugImpl.status, 200)
  assert.equal((await waitFinished(service, bugImpl.body.id, 'bug implement on anchor')).status, 'succeeded')

  // Decision publication works on B even while anchor A is offline.
  await anchor.executor.stop()
  await until(async () => !(await service.overview()).devices.find(d => d.id === anchor.clone.device_id)?.online, 'anchor offline', 35000)
  const { body: note } = await post(service, `items/${item.id}/notes`, { kind: 'decision', body: 'Publish on any active clone' })
  const accepted = await post(service, `notes/${note.id}/accept`, {})
  assert.equal(accepted.status, 200)
  const published = await until(async () => {
    const n = (await service.call(`/api/items/${item.id}`)).body.notes.find(x => x.id === note.id)
    return n?.commit && n
  }, 'decision published by online clone B', 30000)
  assert.ok(published.commit)
})

test('З3 & Н1: origin change reports explicit mismatch, unreadable origin preserves address, and executor refuses mismatches', async t => {
  const { pool, service, hosts, logical } = await setupClones(t, 'ns_routing_z3', ['A', 'B'])
  const [a] = hosts
  const OTHER = 'https://github.com/nightshift-fixtures/other.git'
  const limits = (id, body) => service.call(`/api/devices/${id}/limits`, { method: 'PATCH', body })

  // Unreadable origin in gitAddress() returns undefined (not null); absent origin returns null.
  const { gitAddress } = await import('../executor/git.mjs')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const notGit = mkdtempSync(join(tmpdir(), 'ns-notgit-'))
  const noOrigin = fixtureRepository()
  try {
    assert.equal(await gitAddress(notGit), undefined)
    assert.equal(await gitAddress(noOrigin.directory), null)
  } finally {
    rmSync(notGit, { recursive: true, force: true })
    noOrigin.remove()
  }

  // Server never wipes a known git_address when an executor sends null or omits gitAddress (old executor).
  const { readFileSync } = await import('node:fs')
  const pairingA = JSON.parse(readFileSync(join(a.executor.home, 'pairing.json'), 'utf8'))
  const postRepo = body => fetch(`${service.url}/api/executor/repositories`, {
    method: 'POST', headers: { authorization: `Bearer ${pairingA.credential}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  const baseBody = { id: a.clone.id, name: a.clone.name, path: a.clone.path, defaultBranch: 'main', destinations: ['openai'] }
  assert.equal((await postRepo({ ...baseBody, gitAddress: null })).status, 200)
  assert.equal((await postRepo(baseBody)).status, 200)
  const kept = (await pool.query('SELECT git_address, project_repository_id FROM repository WHERE id = $1', [a.clone.id])).rows[0]
  assert.equal(kept.git_address, REMOTE)
  assert.equal(kept.project_repository_id, logical.id)

  // Review probe P3: named task on paused A; origin changes to OTHER; unpausing shows explicit mismatch, restoring runs it.
  await limits(a.clone.device_id, { paused: true })
  const named = await service.submit('z3-named-origin', {
    repositoryId: logical.id, instruction: 'inspect origin [usage 1]', mode: 'investigate', routing: route(a.clone.device_id)
  })
  assert.equal(named.status, 201)
  await until(async () => (await service.task(named.body.id)).status_reason === 'Paused on the site', 'paused reason')
  a.repo.git('remote', 'set-url', 'origin', OTHER)
  assert.equal((await a.executor.cli('repo', 'add', a.repo.directory, '--name', `sum-${a.name}`)).code, 0)
  await limits(a.clone.device_id, { paused: false })
  const mismatched = await until(async () => {
    const task = await service.task(named.body.id)
    return /different Git address/i.test(task.status_reason ?? '') && task
  }, 'explicit origin mismatch reason')
  assert.equal(mismatched.status, 'waiting')
  assert.equal(mismatched.attempts.length, 0)
  // Restore origin -> task runs immediately and succeeds.
  a.repo.git('remote', 'set-url', 'origin', REMOTE)
  assert.equal((await a.executor.cli('repo', 'add', a.repo.directory, '--name', `sum-${a.name}`)).code, 0)
  const resumed = await waitFinished(service, named.body.id, 'resumed after origin restore')
  assert.equal(resumed.status, 'succeeded')
  assert.equal(resumed.attempts.length, 1)

  // Н1 refusal path 1: origin changes locally after scheduling (before executor launch) -> fails explicitly and resyncs DB.
  await limits(a.clone.device_id, { paused: true })
  const localDrift = await service.submit('n1-local-drift', {
    repositoryId: logical.id, instruction: 'drift test', mode: 'investigate', routing: route(a.clone.device_id)
  })
  assert.equal(localDrift.status, 201)
  a.repo.git('remote', 'set-url', 'origin', OTHER)
  await limits(a.clone.device_id, { paused: false })
  const drifted = await waitFinished(service, localDrift.body.id, 'executor address mismatch refusal')
  assert.equal(drifted.status, 'failed')
  assert.match(drifted.status_reason, /different Git address/)
  await until(async () => (await pool.query('SELECT git_address FROM repository WHERE id = $1', [a.clone.id])).rows[0].git_address === OTHER,
    'executor resyncs changed address')
  a.repo.git('remote', 'set-url', 'origin', REMOTE)
  assert.equal((await a.executor.cli('repo', 'add', a.repo.directory, '--name', `sum-${a.name}`)).code, 0)

  // Н1 refusal path 2: requiredCommit no longer exists locally in the clone -> executor declines explicitly.
  const ghost = 'deadbeef'.repeat(5)
  await limits(a.clone.device_id, { paused: true })
  const missingRev = await service.submit('n1-missing-commit', {
    repositoryId: logical.id, instruction: 'missing commit test', mode: 'investigate', routing: route(a.clone.device_id)
  })
  await pool.query('UPDATE repository SET head_commit = $2 WHERE id = $1', [a.clone.id, ghost])
  await pool.query('UPDATE task SET required_commit = $2 WHERE id = $1', [missingRev.body.id, ghost])
  await limits(a.clone.device_id, { paused: false })
  const refusedRev = await waitFinished(service, missingRev.body.id, 'executor missing revision refusal')
  assert.equal(refusedRev.status, 'failed')
  assert.match(refusedRev.status_reason, /exact revision is no longer available/)
})

test('З4 & Н4: whole-pool waiting reasons appear in detail and overview, and offline named tasks avoid stale reasons', async t => {
  const { pool, service, hosts, logical } = await setupClones(t, 'ns_routing_z4', ['A', 'B'])
  const [a, b] = hosts
  const limits = (id, body) => service.call(`/api/devices/${id}/limits`, { method: 'PATCH', body })

  // Review probe P5: A (only codex-eligible computer) is paused; B forbids codex.
  await limits(a.clone.device_id, { paused: true })
  await limits(b.clone.device_id, { allowedAgents: ['claude'] })
  const anyTask = await service.submit('z4-any-pause', {
    repositoryId: logical.id, instruction: 'inspect z4', mode: 'investigate', routing: route(null)
  })
  assert.equal(anyTask.status, 201)
  await sleep(1500)
  const detail = await service.task(anyTask.body.id)
  const listEntry = (await service.overview()).tasks.find(x => x.id === anyTask.body.id)
  const dbReason = (await pool.query('SELECT status_reason FROM task WHERE id = $1', [anyTask.body.id])).rows[0].status_reason
  assert.equal(dbReason, null, 'per-computer refusal must not pollute DB status_reason of an any task')
  assert.doesNotMatch(detail.status_reason ?? '', /not allowed on B/i)
  assert.match(detail.status_reason ?? '', /A:.*Paused on the site/i)
  assert.equal(listEntry.status_reason, detail.status_reason, 'overview task list must match detail reason')

  // Unreachable label reason also appears in overview task list (not null).
  const badLabel = await service.submit('z4-any-label', {
    repositoryId: logical.id, instruction: 'inspect label', mode: 'investigate', routing: route(null, ['tool:unsupported'])
  })
  const labelEntry = (await service.overview()).tasks.find(x => x.id === badLabel.body.id)
  assert.match(labelEntry.status_reason ?? '', /tool:unsupported/)

  // Н4: named task on paused A -> A goes offline -> overview reports offline rather than stale "Paused on the site".
  const named = await service.submit('n4-offline-named', {
    repositoryId: logical.id, instruction: 'inspect offline', mode: 'investigate', routing: route(a.clone.device_id)
  })
  await until(async () => (await service.task(named.body.id)).status_reason === 'Paused on the site', 'paused before offline')
  await a.executor.stop()
  await until(async () => !(await service.overview()).devices.find(d => d.id === a.clone.device_id)?.online, 'A offline', 35000)
  const offlineEntry = (await service.overview()).tasks.find(x => x.id === named.body.id)
  assert.match(offlineEntry.status_reason ?? '', /A is offline/)
  assert.doesNotMatch(offlineEntry.status_reason ?? '', /Paused on the site/)
})

test('З5: 50 unreachable any tasks do not starve later named or matching any tasks', async t => {
  const { service, hosts, logical } = await setupClones(t, 'ns_routing_z5', ['A', 'B'])
  const [a, b] = hosts
  // Occupy B's single slot with a slow task.
  const busy = await service.submit('z5-busy-b', {
    repositoryId: logical.id, instruction: 'slow', mode: 'investigate', routing: route(b.clone.device_id)
  })
  await until(async () => (await service.task(busy.body.id)).status === 'running', 'B occupied')
  await service.call(`/api/devices/${a.clone.device_id}/limits`, { method: 'PATCH', body: { paused: true } })

  // Queue 50 unreachable 'any' tasks ahead of runnable work.
  for (let i = 0; i < 50; i++) {
    const r = await service.submit(`z5-block-${i}`, {
      repositoryId: logical.id, instruction: `blocked ${i}`, mode: 'investigate', routing: route(null, ['tool:unsupported'])
    })
    assert.equal(r.status, 201)
  }

  // Named task behind all 50 blockers immediately gets evaluated and shows slot reason while B is busy.
  const named = await service.submit('z5-named-behind', {
    repositoryId: logical.id, instruction: 'named behind 50 [usage 1]', mode: 'investigate', routing: route(b.clone.device_id)
  })
  const waitingNamed = await until(async () => {
    const task = await service.task(named.body.id)
    return /Waiting for a free slot/.test(task.status_reason ?? '') && task
  }, '51st task evaluated despite 50 unreachable any tasks', 10000)
  assert.equal(waitingNamed.status, 'waiting')

  // Release B's slot: both the 51st named task and a 52nd matching 'any' task complete while all 50 blockers stay waiting.
  assert.equal((await post(service, `tasks/${busy.body.id}/cancel`)).status, 200)
  await waitFinished(service, busy.body.id, 'busy task cancelled')
  const namedDone = await waitFinished(service, named.body.id, '51st named task runs without cancelling blockers')
  assert.equal(namedDone.status, 'succeeded')
  const matchingAny = await service.submit('z5-any-behind', {
    repositoryId: logical.id, instruction: 'any behind 50 [usage 1]', mode: 'investigate', routing: route(null, ['tool:git'])
  })
  const anyDone = await waitFinished(service, matchingAny.body.id, '52nd matching any task runs')
  assert.equal(anyDone.status, 'succeeded')
  assert.equal(anyDone.computer.id, b.clone.device_id)
})

test('З6: revoking or removing clones cancels waiting any tasks only when the last permitted clone is gone', async t => {
  const { service, hosts, logical } = await setupClones(t, 'ns_routing_z6', ['A', 'B', 'C', 'D'])
  const [a, b, c, d] = hosts
  const limits = (id, body) => service.call(`/api/devices/${id}/limits`, { method: 'PATCH', body })
  for (const h of hosts) await limits(h.clone.device_id, { paused: true })

  // Keep C and D in a separate project so A+B form one logical repo and C+D form another.
  const { body: p2 } = await post(service, 'projects', { name: 'RemoveGroup' })
  for (const h of [c, d]) {
    assert.equal((await service.call(`/api/repositories/${h.clone.id}/project`,
      { method: 'PUT', body: { projectId: p2.id } })).status, 200)
  }
  const logical2 = (await service.overview()).projectRepositories.find(r => r.project_id === p2.id)

  // Part 1: revocation (A and B). Stop B temporarily so B is offline (NOT revoked).
  const anyRev = await service.submit('z6-any-revoke', { repositoryId: logical.id, instruction: 'any rev', mode: 'investigate', routing: route(null) })
  const namedRev = await service.submit('z6-named-revoke', { repositoryId: logical.id, instruction: 'named rev', mode: 'investigate', routing: route(a.clone.device_id) })
  await b.executor.stop()
  await until(async () => !(await service.overview()).devices.find(x => x.id === b.clone.device_id)?.online, 'B offline', 35000)
  assert.equal((await post(service, `devices/${a.clone.device_id}/revoke`)).status, 200)
  assert.equal((await service.task(namedRev.body.id)).status, 'cancelled')
  assert.equal((await service.task(anyRev.body.id)).status, 'waiting', 'offline remaining clone B keeps any task waiting')
  // Revoking the LAST permitted clone B cancels the waiting any task.
  assert.equal((await post(service, `devices/${b.clone.device_id}/revoke`)).status, 200)
  const cancelledRev = await service.task(anyRev.body.id)
  assert.equal(cancelledRev.status, 'cancelled')
  assert.match(cancelledRev.status_reason ?? '', /last permitted clone/i)

  // Part 2: repo remove (C and D). Removing C keeps any waiting; removing D (last clone) cancels it.
  const anyRem = await service.submit('z6-any-remove', { repositoryId: logical2.id, instruction: 'any rem', mode: 'investigate', routing: route(null) })
  assert.equal((await c.executor.cli('repo', 'remove', c.repo.directory)).code, 0)
  assert.equal((await service.task(anyRem.body.id)).status, 'waiting', 'remaining clone D keeps any task waiting')
  assert.equal((await d.executor.cli('repo', 'remove', d.repo.directory)).code, 0)
  const cancelledRem = await service.task(anyRem.body.id)
  assert.equal(cancelledRem.status, 'cancelled')
  assert.match(cancelledRem.status_reason ?? '', /withdrawn|last permitted clone/i)
})

test('Gap 7 & Gap 8: move error branches, source return, dispatch-vs-move race, and 400 on malformed labels', async t => {
  const { pool, service, hosts, logical } = await setupClones(t, 'ns_routing_move_branches', ['A', 'B'])
  const [a, b] = hosts
  const limits = (id, body) => service.call(`/api/devices/${id}/limits`, { method: 'PATCH', body })
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const pairingB = JSON.parse(readFileSync(join(b.executor.home, 'pairing.json'), 'utf8'))

  // Gap 8: malformed labels return 400 across tasks, items/implement, workflows, and executor/agents.
  const badTask = await service.submit('gap8-bad-label-task', {
    repositoryId: logical.id, instruction: 'bad', mode: 'investigate', routing: route(null, ['INVALID LABEL!'])
  })
  assert.equal(badTask.status, 400)
  const { body: item } = await post(service, 'items', { repositoryId: logical.id, title: 'Label validation', criteria: [{ body: 'ok' }] })
  assert.equal((await post(service, `items/${item.id}/state`, { state: 'ready' })).status, 200)
  assert.equal((await post(service, `items/${item.id}/implement`,
    { instruction: 'bad', testCommand: 'true', routing: route(null, ['not-a-kind:x']) }, 'gap8-bad-impl')).status, 400)
  assert.equal((await post(service, 'workflows', {
    name: 'Bad label wf', definition: { steps: [{ id: 'p', name: 'P', kind: 'agent', role: 'plan', agents: ['codex'], instruction: 'x', labels: ['bad:label'] }] }
  })).status, 400)
  const badAgents = await fetch(`${service.url}/api/executor/agents`, {
    method: 'PUT', headers: { authorization: `Bearer ${pairingB.credential}`, 'content-type': 'application/json' },
    body: JSON.stringify({ agents: [], labels: ['bad:label'] })
  })
  assert.equal(badAgents.status, 400)

  // Run one real task to completion on A first, so we can test follow-up "already started" (launch_granted_at IS NOT NULL) -> 409.
  const prior = await service.submit('gap7-already-started', {
    repositoryId: logical.id, instruction: 'started before [usage 1]', mode: 'investigate', routing: route(a.clone.device_id)
  })
  assert.equal((await waitFinished(service, prior.body.id, 'prior task completes on A')).status, 'succeeded')

  // Gap 7: /move 409 when source is online, 404 for 'any' and concierge, 404 for ineligible targets, 409 when already started.
  await limits(a.clone.device_id, { paused: true })
  const waitingNamed = await service.submit('gap7-named', {
    repositoryId: logical.id, instruction: 'move checks [usage 1]', mode: 'investigate', routing: route(a.clone.device_id, ['tool:git'])
  })
  const waitingAny = await service.submit('gap7-any', {
    repositoryId: logical.id, instruction: 'any cannot move', mode: 'investigate', routing: route(null, ['tool:unsupported'])
  })
  assert.equal((await post(service, `tasks/${waitingNamed.body.id}/move`, { device: b.clone.device_id })).status, 409, 'source online -> 409')

  // Create a concierge task on A (paused).
  const deskRes = await post(service, `computers/${a.clone.device_id}/concierge`, { text: 'hello concierge', fresh: true }, 'gap7-concierge')
  assert.equal(deskRes.status, 201)

  // Take A offline.
  await a.executor.stop()
  await until(async () => !(await service.overview()).devices.find(x => x.id === a.clone.device_id)?.online, 'A offline', 35000)
  assert.equal((await post(service, `tasks/${waitingAny.body.id}/move`, { device: b.clone.device_id })).status, 404, 'any task -> 404')
  assert.equal((await post(service, `tasks/${deskRes.body.id}/move`, { device: b.clone.device_id })).status, 404, 'concierge task -> 404')
  assert.equal((await post(service, `tasks/${deskRes.body.id}/cancel`)).status, 200)

  // Ineligible target B: paused -> 404; forbidden agent -> 404; missing label -> 404; missing commit -> 404.
  await limits(b.clone.device_id, { paused: true })
  assert.equal((await post(service, `tasks/${waitingNamed.body.id}/move`, { device: b.clone.device_id })).status, 404, 'paused target -> 404')
  await limits(b.clone.device_id, { paused: false, allowedAgents: ['claude'] })
  assert.equal((await post(service, `tasks/${waitingNamed.body.id}/move`, { device: b.clone.device_id })).status, 404, 'disallowed agent -> 404')
  await limits(b.clone.device_id, { allowedAgents: null })

  const needsLabel = await service.submit('gap7-missing-label', {
    repositoryId: logical.id, instruction: 'needs missing label', mode: 'investigate', routing: route(a.clone.device_id, ['tool:unsupported'])
  })
  assert.equal((await post(service, `tasks/${needsLabel.body.id}/move`, { device: b.clone.device_id })).status, 404, 'missing label -> 404')
  await pool.query('UPDATE task SET required_commit = $2 WHERE id = $1', [waitingNamed.body.id, '11111111'.repeat(5)])
  assert.equal((await post(service, `tasks/${waitingNamed.body.id}/move`, { device: b.clone.device_id })).status, 404, 'missing commit -> 404')
  await pool.query('UPDATE task SET required_commit = NULL WHERE id = $1', [waitingNamed.body.id])

  // Real follow-up on offline A (launch_granted_at IS NOT NULL from attempt 1) -> empty moveOptions and 409.
  assert.equal((await post(service, `tasks/${prior.body.id}/follow-ups`, { instruction: 'continue [usage 1]' }, 'gap7-followup')).status, 201)
  assert.deepEqual((await service.task(prior.body.id)).moveOptions, [])
  assert.equal((await post(service, `tasks/${prior.body.id}/move`, { device: b.clone.device_id })).status, 409, 'already started -> 409')
  assert.equal((await post(service, `tasks/${prior.body.id}/cancel`)).status, 200)

  // Source A comes back online before move is accepted -> moveOptions clears, /move returns 409, task runs once on A.
  a.executor.start()
  await until(async () => (await service.overview()).devices.find(x => x.id === a.clone.device_id)?.online, 'A back online')
  assert.deepEqual((await service.task(waitingNamed.body.id)).moveOptions, [])
  assert.equal((await post(service, `tasks/${waitingNamed.body.id}/move`, { device: b.clone.device_id })).status, 409)
  const turnsBefore = hosts.reduce((n, h) => n + h.executor.turns(), 0)
  await limits(a.clone.device_id, { paused: false })
  const ranOnSource = await waitFinished(service, waitingNamed.body.id, 'task runs on returned source A')
  assert.equal(ranOnSource.status, 'succeeded')
  assert.equal(ranOnSource.computer.id, a.clone.device_id)
  assert.equal(ranOnSource.attempts.length, 1)
  assert.equal(hosts.reduce((n, h) => n + h.executor.turns(), 0), turnsBefore + 1)

  // Deterministic dispatch-vs-move race: dispatch() on A and moveTask() to B run concurrently -> exactly one wins, 1 attempt & 1 turn.
  const { dispatch } = await import('../server/channel.mjs')
  const { moveTask } = await import('../server/tasks.mjs')
  await limits(a.clone.device_id, { paused: true })
  const raced = await service.submit('gap7-race', {
    repositoryId: logical.id, instruction: 'race test [usage 1]', mode: 'investigate', routing: route(a.clone.device_id)
  })
  await a.executor.stop()
  await until(async () => !(await service.overview()).devices.find(x => x.id === a.clone.device_id)?.online, 'A offline for race', 35000)
  await limits(a.clone.device_id, { paused: false })
  const accountId = (await service.overview()).accountId
  const raceTurnsBefore = hosts.reduce((n, h) => n + h.executor.turns(), 0)
  const [dispatched, moveResult] = await Promise.all([
    dispatch(pool, a.clone.device_id, 15),
    moveTask(pool, accountId, raced.body.id, b.clone.device_id).then(() => 'moved', err => err.status)
  ])
  assert.ok((dispatched && moveResult === 409) || (!dispatched && moveResult === 'moved'),
    `expected mutually exclusive outcome, got dispatched=${dispatched}, moveResult=${moveResult}`)
  if (dispatched) a.executor.start()
  const finalRaced = await waitFinished(service, raced.body.id, 'raced task settles')
  assert.equal(finalRaced.status, 'succeeded')
  assert.equal(finalRaced.attempts.length, 1)
  assert.equal(hosts.reduce((n, h) => n + h.executor.turns(), 0), raceTurnsBefore + 1)
})

test('Gap 9 (Н3): workflow implement continues on a second clone via transferredHead and refuses mismatched branch', async t => {
  const { service, hosts, logical } = await setupClones(t, 'ns_routing_transfer_head', ['A', 'B'])
  const [anchor, other] = [...hosts].sort((x, y) => x.clone.id < y.clone.id ? -1 : 1)

  // Report a managed label via the real HTTP /api/executor/agents endpoint (not raw SQL).
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const pairingOther = JSON.parse(readFileSync(join(other.executor.home, 'pairing.json'), 'utf8'))
  const otherDevice = (await service.overview()).devices.find(d => d.id === other.clone.device_id)
  const reportRes = await fetch(`${service.url}/api/executor/agents`, {
    method: 'PUT', headers: { authorization: `Bearer ${pairingOther.credential}`, 'content-type': 'application/json' },
    body: JSON.stringify({ agents: otherDevice.agents, labels: [...otherDevice.labels, 'os:win32'] })
  })
  assert.equal(reportRes.status, 200)

  const { body: wf } = await post(service, 'workflows', {
    name: 'Transfer implement head',
    definition: { steps: [
      { id: 'impl-a', name: 'Implement A', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend step one', command: 'true' },
      { id: 'impl-b', name: 'Implement B', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend step two', command: 'true', after: ['impl-a'], labels: ['os:win32'] }
    ] }
  })
  assert.equal((await post(service, `workflows/${wf.id}/publish`)).status, 200)
  const { body: item } = await post(service, 'items', {
    repositoryId: anchor.clone.id, title: 'Transfer head item', criteria: [{ body: 'ok', checkCommand: 'true' }]
  })
  assert.equal((await post(service, `items/${item.id}/state`, { state: 'ready' })).status, 200)
  const { body: run } = await post(service, 'runs', { workflowId: wf.id, workItemId: item.id }, 'n3-transfer-run')
  const graph = async () => (await service.call(`/api/runs/${run.id}`)).body

  // Step 1 runs on anchor A; step 2 waits for A's head commit on B.
  const waitingStep2 = await until(async () => {
    const g = await graph()
    const step2 = g.steps.find(s => s.step_id === 'impl-b' && s.current)
    if (!step2?.task_id) return null
    const task = await service.task(step2.task_id)
    return task.status === 'waiting' && task.status_reason?.includes('has commit') && task
  }, 'step 2 waiting for commit on B')
  const step1Head = waitingStep2.attempts[0].result.headCommit
  const taskBranch = waitingStep2.attempts[0].branch
  assert.equal(waitingStep2.attempts[0].device_id, anchor.clone.device_id)

  // Fetch the commit into B WITHOUT creating taskBranch locally -> continueWorktree uses transferredHead!
  other.repo.git('fetch', anchor.repo.directory, step1Head)
  other.repo.git('update-ref', 'refs/heads/main', step1Head)
  assert.equal((await other.executor.cli('repo', 'add', other.repo.directory, '--name', `sum-${other.name}`)).code, 0)
  await until(async () => (await graph()).status === 'succeeded', 'step 2 completes on B via transferredHead', 30000)
  const finalTask = await service.task(waitingStep2.id)
  assert.equal(finalTask.attempts.length, 2)
  assert.equal(finalTask.attempts[1].device_id, other.clone.device_id)
  assert.equal(finalTask.attempts[1].branch, taskBranch)
  assert.equal(other.repo.git('rev-parse', taskBranch), finalTask.attempts[1].result.headCommit)

  // Mismatch branch in continueWorktree: local task branch pointing at a different commit is refused.
  const { continueWorktree } = await import('../executor/git.mjs')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const mismatchDir = mkdtempSync(join(tmpdir(), 'ns-wt-mismatch-'))
  rmSync(mismatchDir, { recursive: true, force: true })
  const baseHead = other.repo.git('rev-parse', 'HEAD')
  await assert.rejects(
    continueWorktree({ repository: other.repo.directory, directory: mismatchDir, branch: taskBranch, baseCommit: baseHead, transferredHead: baseHead }),
    /transferred branch differs from its recorded revision/
  )
})
