// F89 through the HTTP service, Git and three isolated executors with stand-in Codex.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

const REMOTE = 'https://github.com/nightshift-fixtures/sum.git'
const post = (service, path, body, key) => service.call('/api/' + path, {
  method: 'POST', body, headers: key ? { 'idempotency-key': key } : {}
})
const route = (device, labels = []) => ({ computer: device ? 'named' : 'any', ...(device ? { device } : {}), labels })

test('one repository on three executors routes an item, enforces labels and moves a waiting task once', async t => {
  const service = new Service(await createDatabase('ns_routing'), { leaseSeconds: 3 })
  const hosts = []
  t.after(async () => {
    try { await Promise.all(hosts.map(h => h.executor.stop())) } finally {
      try { await service.stop() } finally {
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

  const { body: item } = await post(service, 'items', { repositoryId: hosts[0].clone.id, title: 'A portable item',
    criteria: [{ body: 'Check the sum', checkCommand: 'true' }] })
  assert.equal((await post(service, 'items/' + item.id + '/state', { state: 'ready' })).status, 200)
  await setLimits(one, true)
  await setLimits(three, true)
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

  const { body: held } = await service.submit('routing-missing', {
    repositoryId: hosts[0].clone.id, instruction: 'inspect', mode: 'investigate', routing: route(null, ['tool:unsupported'])
  })
  const missing = await until(async () => {
    const task = await service.task(held.id)
    return task.status_reason?.includes('tool:unsupported') && task
  }, 'reason for unavailable label')
  assert.equal(missing.status, 'waiting')
  assert.equal(missing.attempts.length, 0)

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
