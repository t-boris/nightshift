import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, fixtureRepository, Service } from './helpers.mjs'

test('AI usage shows dated cost, model and initiator breakdowns with attempt details', async t => {
  const service = new Service(await createDatabase('ns_usage_dashboard'))
  const executor = new Executor()
  const repository = fixtureRepository()
  t.after(async () => {
    await service.stop()
    executor.remove()
    repository.remove()
  })
  await service.start()
  await service.signIn()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repository.directory)).code, 0)
  const { devices, repositories } = await service.overview()
  const { body: { id: project } } = await service.call('/api/projects', { method: 'POST', body: { name: 'Example project' } })
  await service.call(`/api/repositories/${repositories[0].id}/project`, { method: 'PUT', body: { projectId: project } })
  const { body: task } = await service.submit('usage-dashboard-1', { repositoryId: repositories[0].id, instruction: 'Review the example', testCommand: 'true', agent: 'codex' })
  assert.ok(task.id)

  const date = new Date().toISOString().slice(0, 10)
  const before = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10)
  const first = { input: 900, cacheRead: 100, cacheWrite: 0, output: 100 }
  const second = { input: 400, cacheRead: 0, cacheWrite: 0, output: 100 }
  const rate = { input: 1000, output: 1000, cache_read: 1000, cache_write: 1000, effective_from: '2026-01-01', source: 'Fixture' }
  const lines = [{ model: 'sample-primary', rate, units: first }, { model: 'sample-secondary', rate, units: second }]
  const usage = { totalTokens: 1600, requests: 2, input: 1300, cacheRead: 100, output: 200,
    byModel: { 'sample-primary': first, 'sample-secondary': second } }
  const add = (generation, day, result, cost) => service.app.pool.query(`INSERT INTO attempt
    (id, task_id, device_id, repository_id, agent, generation, mode, state, lease_expires_at, created_at, finished_at, result, cost)
    VALUES ($1,$2,$3,$4,'codex',$5,'change','finished',now(),$6::date + interval '2 seconds',$6::date + interval '12 seconds',$7,$8)`,
  [`att_usage_${generation}`, task.id, devices[0].id, repositories[0].id, generation, day, result, cost])
  await add(1, before, { status: 'succeeded', usage: { totalTokens: 100 } }, null)
  await add(2, date, { status: 'succeeded', usage }, { usd: 1.6, lines, missing: [] })
  await service.app.pool.query("UPDATE task SET status = 'succeeded', generation = 2 WHERE id = $1", [task.id])

  const { status, body } = await service.call(`/api/usage?from=${date}&to=${date}&group=model&metric=totalTokens&detail=attempts&project=${project}`)
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.summary.totalTokens, 1600)
  assert.equal(body.summary.requests, 2)
  assert.equal(body.summary.usd, 1.6)
  assert.equal(body.previous.totalTokens, 100)
  assert.deepEqual(body.totals.map(row => [row.label, row.totalTokens, row.requests, row.usd]), [
    ['sample-primary', 1100, null, 1.1], ['sample-secondary', 500, null, 0.5]
  ])
  assert.equal(body.trend[0].value, 1600)
  assert.equal(body.attempts[0].started_by, 'Owner')
  assert.equal((await service.task(task.id)).attempts.at(-1).started_by, 'Owner')

  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/usage', cookie: service.cookie })
    await win.waitFor("return !!document.querySelector('.usage-dashboard .usage-table')", 'AI usage report')
    await win.eval(`const control = document.querySelector('.usage-panel-head select'); control.value = 'model'; control.dispatchEvent(new Event('change'))`)
    await win.waitFor("return document.querySelector('.usage-table')?.textContent.includes('sample-primary')", 'model breakdown')
    await win.eval("[...document.querySelectorAll('.usage-table button')].find(b => b.textContent === 'sample-primary').click()")
    await win.waitFor("return document.querySelectorAll('.usage-table')[1]?.textContent.includes('Owner')", 'attempt drill-down shows the initiator')
  } finally { await browser.close() }
})
