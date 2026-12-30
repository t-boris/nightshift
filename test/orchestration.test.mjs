// Stage two: limits of a computer, the queue, prices, budgets, subscriptions and workflows.
// The agents are stand-ins that speak the real protocols; Git, the executor, the service and PostgreSQL are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, deviceId, pages
const published = {}

before(async () => {
  // Stand-ins for the official price pages, so that reading them is checked without the network.
  pages = createServer((request, response) => response.end(published[request.url] ?? 'moved'))
  await new Promise(resolve => pages.listen(0, '127.0.0.1', resolve))
  const site = `http://127.0.0.1:${pages.address().port}`
  process.env.NIGHTSHIFT_PRICING_OPENAI = `${site}/openai`
  process.env.NIGHTSHIFT_PRICING_ANTHROPIC = `${site}/anthropic`

  service = new Service(await createDatabase('ns_orchestration'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  await executor.cli('repo', 'allow', repository.directory, 'openai,anthropic')
  const checked = await executor.cli('agent', 'check', 'claude')
  assert.equal(checked.code, 0, checked.output)
  executor.start()
  await until(async () => (await service.overview()).devices[0].agents?.find(a => a.id === 'claude')?.available, 'claude')
  const overview = await service.overview()
  repositoryId = overview.repositories[0].id
  deviceId = overview.devices[0].id
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
  pages.close()
})

let keys = 0
const post = (path, body = {}, key) => service.call(`/api/${path}`,
  { method: 'POST', body, headers: { 'idempotency-key': key ?? `orch-key-${++keys}` } })
const get = async path => (await service.call(`/api/${path}`)).body
const limits = body => service.call(`/api/devices/${deviceId}/limits`, { method: 'PATCH', body })
const ENDED = ['succeeded', 'failed', 'cancelled', 'interrupted']
const submit = async (instruction, extra = {}) => (await service.submit(`orch-task-${++keys}`,
  { repositoryId, instruction, testCommand: 'true', ...extra })).body.id

const answer = async (decision = 'accept') => {
  for (const task of (await service.overview()).active) {
    for (const question of task.approvals) await post(`approvals/${question.id}`, { decision, revision: question.revision })
  }
}
const ended = id => until(async () => {
  await answer()
  const task = await service.task(id)
  return ENDED.includes(task.status) && task
}, 'the task to end', 40000)
const running = id => until(async () => (await service.task(id)).status === 'running', 'the task to run')
const waitsBecause = (id, pattern) => until(async () => {
  const task = await service.task(id)
  return task.status === 'waiting' && pattern.test(task.status_reason ?? '') && task
}, `waiting: ${pattern}`)

test('two slots run two tasks and the third says why it waits', async () => {
  await limits({ slots: 2 })
  const [one, two, three] = [await submit('slow one'), await submit('slow two'), await submit('slow three')]
  await running(one)
  await running(two)
  await waitsBecause(three, /free slot \(2 of 2 busy\)/)
  assert.equal((await service.overview()).devices[0].load, 2)

  // Pausing lets running work finish and starts nothing new.
  await limits({ paused: true })
  await post(`tasks/${one}/cancel`)
  await ended(one)
  await waitsBecause(three, /Paused on the site/)
  assert.equal((await service.task(two)).status, 'running')

  // A tightened limit applies before the next assignment.
  await limits({ paused: false, slots: 1 })
  await waitsBecause(three, /free slot \(1 of 1 busy\)/)
  for (const id of [three, two]) {
    await post(`tasks/${id}/cancel`)
    await ended(id)
  }
})

test('a higher priority starts first, submission order holds within one, and the reason is kept', async () => {
  await limits({ paused: true })
  const [a1, a2] = [await submit('amend a1'), await submit('amend a2')]
  const c1 = await submit('amend c1', { priority: 'urgent' })
  await limits({ paused: false })
  const tasks = [await ended(c1), await ended(a1), await ended(a2)]
  const started = tasks.map(t => Date.parse(t.attempts[0].created_at))
  assert.deepEqual(started, [...started].sort((a, b) => a - b))
  assert.match(tasks[0].attempts[0].reason, /urgent priority.*codex on .*holds/)
})

test('a task waits for an allowed agent or moves to another eligible one, and says so', async () => {
  await limits({ allowedAgents: ['claude'] })
  const only = await submit('amend only codex')
  await waitsBecause(only, /codex is not allowed/)
  const either = await submit('[plan] then whoever can', { mode: 'investigate', testCommand: null })
  await post(`tasks/${either}/cancel`)
  const moved = await submit('[plan] say', { fallbackAgents: ['claude'] })
  const done = await ended(moved)
  assert.equal(done.attempts[0].agent, 'claude')
  assert.match(done.attempts[0].reason, /skipped: codex is not allowed/)

  await limits({ allowedAgents: null, hours: { from: '00:00', to: '00:00', zone: 'UTC' } })
  await waitsBecause(only, /Outside working hours/)
  assert.equal((await limits({ hours: { from: '1', to: '2', zone: 'UTC' } })).status, 400)
  await limits({ hours: null })
  await ended(only)
})

test('each attempt keeps the price and source it was computed with', async () => {
  const run = async () => (await ended(await submit('[usage 1000000] price this', { agent: 'codex' }))).attempts[0]
  const first = await run()
  assert.equal(first.cost.usd, 2.5)
  assert.match(first.cost.lines[0].rate.source, /openai\.com/)
  const added = await post('rates', {
    provider: 'OpenAI', model: 'gpt-5.4', input: 3, output: 15, effectiveFrom: '2026-12-02', source: 'typed in'
  })
  assert.equal(added.status, 201, added.body.error)
  const second = await run()
  assert.equal(second.cost.usd, 3)
  const all = await get('usage?group=agent&key=codex')
  const stored = all.attempts.filter(a => a.cost?.usd !== undefined && a.cost?.usd !== null)
  const { total } = await import('../server/pricing.mjs')
  for (const attempt of stored) assert.equal(total(attempt.cost.lines), attempt.cost.usd)
  assert.ok(stored.some(a => a.cost.usd === 2.5) && stored.some(a => a.cost.usd === 3), 'the first price did not move')

  const { price } = await import('../server/pricing.mjs')
  const unknown = await price({ query: async () => ({ rows: [] }) }, 'x',
    { byModel: { 'unpublished-model': { input: 5 } } }, new Date())
  assert.equal(unknown.usd, null)
})

test('reading the price pages proposes changes and stores nothing until they are accepted', async () => {
  const moved = await post('rates/check')
  assert.equal(moved.body.errors.length, 2)
  assert.equal((await get('rates')).checkedAt, null)

  published['/openai'] = `# Pricing
### Standard pricing data

| Model | Short context input | Short context output | Short context cached input |
| --- | --- | --- | --- |
| gpt-5.4 (<272K context length) | $4.00 | $20.00 | $0.40 |
| gpt-5.4-mini | $0.75 | $4.50 | $0.075 |
| gpt-9 | $1.00 | $2.00 | - |

### Fast pricing data

| Model | Short context input | Short context output |
| --- | --- | --- |
| gpt-5.4 | $99.00 | $99.00 |
`
  published['/anthropic'] = `# Pricing
## Model pricing

| Model | Base input tokens | 5m cache writes | 1h cache writes | Cache hits and refreshes | Output tokens |
| --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | $2 / MTok | $2.50 / MTok | $4 / MTok | $0.10 / MTok<sup>2</sup> | $10 / MTok |
| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok |
| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok |
| Claude Opus 9 ([new](https://example.test)) | $7 / MTok | $8 / MTok | $9 / MTok | $1 / MTok | $30 / MTok |

## Cloud platform pricing
`
  const found = await post('rates/check')
  assert.deepEqual(found.body.errors, [])
  assert.deepEqual(found.body.changes.map(c => c.model), ['claude-opus-9', 'gpt-5.4', 'gpt-9'])
  assert.equal(found.body.changes[1].input, 4)
  assert.ok((await get('rates')).checkedAt)
  assert.equal((await get('rates')).rates.filter(r => r.model === 'gpt-9').length, 0)
  assert.equal((await post('rates/apply', { revision: 'something else' })).status, 409)
  assert.equal((await post('rates/apply', { revision: found.body.revision })).body.added, 3)
  assert.equal((await post('rates/check')).body.changes.length, 0)
})

test('two steps of 0.040 against 0.050 start one, and an unreported use stays held', async () => {
  await limits({ slots: 2 })
  const { body: budget } = await post('budgets', { scope: 'day', metric: 'usd', amount: 0.05, perStep: 0.04 })
  const tasks = [await submit('slow spend one'), await submit('slow spend two')]
  const refused = await waitsBecause(tasks[1], /Stopped by the day limit of 0\.05 USD/)
  await running(tasks[0])
  assert.equal((await get('budgets')).budgets[0].buckets[0].held, 0.04)

  await post(`tasks/${tasks[0]}/cancel`)
  await ended(tasks[0])
  const after = (await get('budgets')).budgets[0]
  // The cancelled attempt reported no use, so its share is not given back.
  assert.equal(after.buckets[0].used, 0.04)
  assert.equal(after.buckets[0].unknown, 1)
  assert.deepEqual([...new Set(after.entries.map(e => e.kind))].sort(), ["refuse", "reserve", "settle", "warn"])
  assert.match((await service.task(refused.id)).status_reason, /Stopped by the/)

  // Raising the limit lets the waiting step start; its report then settles what it used.
  await service.call(`/api/budgets/${budget.id}`, { method: 'PATCH', body: { amount: 1 } })
  await running(tasks[1])
  await post(`tasks/${tasks[1]}/cancel`)
  await ended(tasks[1])
  await service.call(`/api/budgets/${budget.id}`, { method: 'PATCH', body: { remove: true } })
  await limits({ slots: 1 })
})

test('a project limit counts the repositories of the project together, a folder limit one repository', async () => {
  await limits({ slots: 2 })
  const project = (await post('projects', { name: 'Limited' })).body.id
  const put = projectId => service.call(`/api/repositories/${repositoryId}/project`, { method: 'PUT', body: { projectId } })
  assert.equal((await put(project)).status, 200)
  // Somebody else's project, or none at all, cannot be named.
  assert.equal((await post('budgets', { scope: 'project_total', scopeKey: 'prj_nothing', metric: 'usd', amount: 1, perStep: 0.04 })).status, 404)

  const { body: budget } = await post('budgets', { scope: 'project_total', scopeKey: project, metric: 'usd', amount: 0.05, perStep: 0.04 })
  const tasks = [await submit('slow project one'), await submit('slow project two')]
  await waitsBecause(tasks[1], /Stopped by the project limit of 0\.05 USD/)
  await running(tasks[0])
  assert.equal((await get('budgets')).budgets.find(b => b.id === budget.id).buckets[0].bucket, project)

  // A repository that belongs to no project is not held against a project limit.
  assert.equal((await put('')).status, 200)
  await running(tasks[1])
  for (const id of tasks) await post(`tasks/${id}/cancel`)
  for (const id of tasks) await ended(id)
  await service.call(`/api/budgets/${budget.id}`, { method: 'PATCH', body: { remove: true } })

  // The same allowance as a folder limit follows the repository, whatever project it is in.
  const { body: folder } = await post('budgets', { scope: 'project', scopeKey: repositoryId, metric: 'usd', amount: 0.05, perStep: 0.04 })
  const more = [await submit('slow folder one'), await submit('slow folder two')]
  await waitsBecause(more[1], /Stopped by the folder limit of 0\.05 USD/)
  for (const id of more) await post(`tasks/${id}/cancel`)
  for (const id of more) await ended(id)
  await service.call(`/api/budgets/${folder.id}`, { method: 'PATCH', body: { remove: true } })
  await limits({ slots: 1 })
})

test('a subscription is split in proportion to API equivalents, and a correction is recorded once', async () => {
  const { body: sub } = await post('subscriptions', { name: 'Plan', provider: 'Anthropic', monthlyUsd: 80 })
  const second = fixtureRepository()
  await executor.cli('repo', 'add', second.directory)
  await executor.cli('repo', 'allow', second.directory, 'anthropic')
  const other = await until(async () => (await service.overview()).repositories.find(r => r.id !== repositoryId), 'folder')
  // At 2 USD per million: 30 and 20.
  await ended(await submit('[usage 15000000] big', { agent: 'claude' }))
  await ended(await submit('[usage 10000000] small', { agent: 'claude', repositoryId: other.id }))
  let [statement] = (await get('statement')).subscriptions
  assert.deepEqual(statement.shares.map(s => s.usd).sort(), [32, 48])

  const period = (await get('statement')).period
  const path = `subscriptions/${sub.id}/corrections`
  assert.equal((await post(path, { period, outsidePercent: 10 }, 'correction-key-1')).body.recorded, true)
  assert.equal((await post(path, { period, outsidePercent: 10 }, 'correction-key-1')).body.recorded, false)
  ;[statement] = (await get('statement')).subscriptions
  assert.equal(statement.history.length, 1)
  assert.deepEqual(statement.shares.map(s => s.usd).sort(), [28.8, 43.2])
  assert.equal((await get('statement?period=2020-01')).subscriptions[0].unallocated, 80)
  // A hosting bill of 30 split 18 and 12 between the two folders. The AI figures stay as they were.
  const names = (await service.overview()).repositories.map(r => r.name)
  const before = (await get('statement')).projects
  const expense = { name: 'Vercel and Neon', usd: 30, period, shares: [{ project: names[0], usd: 18 }, { project: names[1], usd: 12 }] }
  assert.equal((await post('expenses', expense, 'expense-key-1')).body.recorded, true)
  assert.equal((await post('expenses', expense, 'expense-key-1')).body.recorded, false)
  assert.equal((await post('expenses', { ...expense, shares: [{ project: names[0], usd: 31 }] }, 'expense-key-2')).status, 400)
  const costs = await get('statement')
  assert.equal(costs.expenses.length, 1)
  assert.equal(costs.expenses[0].unallocated, 0)
  assert.deepEqual(names.map(n => costs.projects.find(p => p.project === n).infrastructure), [18, 12])
  assert.deepEqual(costs.projects.map(p => [p.ai, p.subscriptions]), before.map(p => [p.ai, p.subscriptions]))

  await executor.cli('repo', 'remove', second.directory)
  second.remove()
})

const steps = [
  { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: '[plan] plan it' },
  { id: 'approve-plan', kind: 'approval', after: ['plan'] },
  { id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], command: 'true', instruction: 'implement it', after: ['approve-plan'] },
  { id: 'tests', kind: 'check', command: 'node --test', after: ['implement'], retry: { step: 'implement', max: 2 } },
  { id: 'review', kind: 'agent', role: 'review', agents: ['claude'], instruction: '[review] review it', after: ['tests'] },
  { id: 'approve-result', kind: 'approval', after: ['review'] }
]

test('a graph with an unbounded loop, a bypass or a step nobody can take is not published', async () => {
  const { body } = await post('workflows', { name: 'Broken', definition: { steps: [] } })
  const problems = async definition => {
    await service.call(`/api/workflows/${body.id}`, { method: 'PUT', body: { definition: { steps: definition } } })
    return (await get(`workflows/${body.id}`)).problems.map(p => p.message).join('; ')
  }
  const changed = (id, changes) => steps.map(s => s.id === id ? { ...s, ...changes } : s)
  assert.match(await problems(changed('tests', { retry: { step: 'implement' } })), /unbounded repair loop/)
  assert.match(await problems(changed('plan', { after: ['approve-result'] })), /cycle/)
  assert.match(await problems(changed('plan', { agents: ['cline'] })), /no eligible agent/)
  assert.match(await problems([...steps, { id: 'ship', kind: 'approval', after: ['implement'] }]), /without passing/)
  assert.match(await problems(changed('review', { after: ['missing'] })), /does not exist/)
  assert.equal((await post(`workflows/${body.id}/publish`)).status, 409)
})

test('a work item runs through two agents, a repaired check and two approvals', async () => {
  const { body: workflow } = await post('workflows', { name: 'Two agents', definition: { steps } })
  assert.equal((await post(`workflows/${workflow.id}/publish`)).body.number, 1)
  const { body: item } = await post('items', { repositoryId, title: 'Sum adds', criteria: [{ body: 'adds', checkCommand: 'node --test' }] })
  assert.equal((await post('runs', { workflowId: workflow.id, workItemId: item.id })).status, 409)
  await post(`items/${item.id}/state`, { state: 'ready' })
  const started = await post('runs', { workflowId: workflow.id, workItemId: item.id }, 'run-key-once')
  assert.equal((await post('runs', { workflowId: workflow.id, workItemId: item.id }, 'run-key-once')).body.id, started.body.id)
  const id = started.body.id

  // A later version does not change a run that has started.
  await service.call(`/api/workflows/${workflow.id}`, { method: 'PUT', body: { definition: { steps: steps.slice(0, 1) } } })
  await post(`workflows/${workflow.id}/publish`)

  let declined = false
  const reach = predicate => until(async () => {
    // The first change is refused its command, so the check fails once and is repaired.
    for (const task of (await service.overview()).active) {
      for (const question of task.approvals) {
        const decision = task.agent === 'codex' && !declined ? (declined = true, 'decline') : 'accept'
        await post(`approvals/${question.id}`, { decision, revision: question.revision })
      }
    }
    const run = await get(`runs/${id}`)
    return predicate(run) && run
  }, 'the run', 60000)
  const waiting = step => run => run.steps.some(s => s.current && s.step_id === step && s.status === 'waiting')

  await reach(waiting('approve-plan'))
  await post(`runs/${id}/steps/approve-plan`, { approve: true })
  const run = await reach(waiting('approve-result'))
  await post(`runs/${id}/steps/approve-result`, { approve: true })
  const done = await reach(r => r.status !== 'running')

  assert.equal(done.status, 'succeeded', done.reason)
  assert.equal(done.version, 1)
  const of = step => done.steps.filter(s => s.step_id === step)
  assert.deepEqual(of('tests').map(s => [s.iteration, s.status]), [[1, 'failed'], [2, 'passed']])
  assert.equal(of('implement')[0].task_id, of('implement')[1].task_id, 'the repair continues the same branch')
  assert.equal(of('plan')[0].agent, 'claude')
  assert.equal(of('implement')[1].agent, 'codex')
  assert.match(of('implement')[1].input, /Plan: make sum add/)
  assert.match(of('review')[0].output, /VERDICT: approve/)
  assert.ok(run)
  const detail = await get(`items/${item.id}`)
  assert.equal(detail.criteria[0].proof, 'passed')
})

test('a run is stopped by the owner, or by a limit that it names', async () => {
  const slow = [{ id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'slow build' }]
  const { body: workflow } = await post('workflows', { name: 'Slow', definition: { steps: slow } })
  await post(`workflows/${workflow.id}/publish`)
  const { body: item } = await post('items', { repositoryId, title: 'Slow one', criteria: [{ body: 'x' }] })
  await post(`items/${item.id}/state`, { state: 'ready' })
  const start = async () => (await post('runs', { workflowId: workflow.id, workItemId: item.id })).body.id

  const first = await start()
  const task = await until(async () => (await get(`runs/${first}`)).steps[0]?.task_id, 'a task')
  await running(task)
  await post(`runs/${first}/stop`)
  assert.equal((await get(`runs/${first}`)).status, 'stopped')
  assert.equal((await ended(task)).status, 'cancelled')
  // Manual stop attributes both the run stop and the cancelled task to the person who stopped it.
  const manualRunHist = await get(`activity?subject=run&id=${first}`)
  const manualTaskHist = await get(`activity?subject=task&id=${task}`)
  assert.ok(manualRunHist.changes.some(c => c.action === 'stop' && c.actor === 'person' && c.actor_account))
  assert.ok(manualTaskHist.changes.some(c => c.action === 'cancel' && c.actor === 'person' && c.actor_account))

  const { body: budget } = await post('budgets', { scope: 'run', metric: 'requests', amount: 1, perStep: 2 })
  const second = await start()
  const stopped = await until(async () => {
    const run = await get(`runs/${second}`)
    return run.status !== 'running' && run
  }, 'the limit', 30000)
  assert.equal(stopped.status, 'stopped')
  assert.match(stopped.reason, /run limit of 1 requests/)
  // Automatic stop by a limit must never blame a person in the task's history.
  const autoLimitHist = await get(`activity?subject=task&id=${stopped.steps[0].task_id}`)
  assert.equal(autoLimitHist.changes.some(c => c.action === 'cancel' && c.actor === 'person'), false)
  assert.ok(autoLimitHist.changes.some(c => c.action === 'cancel' && c.actor === 'system' && c.actor_account === null))
  await service.call(`/api/budgets/${budget.id}`, { method: 'PATCH', body: { remove: true } })

  // Automatic cancellation of a parallel step when its sibling fails must also be recorded as system, never person.
  await limits({ slots: 2 })
  const parallelSteps = [
    { id: 'fast-fail', kind: 'agent', role: 'plan', agents: ['codex'], instruction: 'crash immediately' },
    { id: 'slow-sibling', kind: 'agent', role: 'plan', agents: ['codex'], instruction: 'slow parallel sibling' }
  ]
  const { body: pWf } = await post('workflows', { name: 'Parallel fail', definition: { steps: parallelSteps } })
  await post(`workflows/${pWf.id}/publish`)
  const { body: pRun } = await post('runs', { workflowId: pWf.id, workItemId: item.id })
  const pDone = await until(async () => {
    const run = await get(`runs/${pRun.id}`)
    return run.status !== 'running' && run
  }, 'the parallel run to fail', 40000)
  assert.equal(pDone.status, 'failed')
  const siblingTaskId = pDone.steps.find(s => s.step_id === 'slow-sibling').task_id
  assert.equal((await ended(siblingTaskId)).status, 'cancelled')
  const siblingHist = await get(`activity?subject=task&id=${siblingTaskId}`)
  assert.equal(siblingHist.changes.some(c => c.actor === 'person'), false, `false person row: ${JSON.stringify(siblingHist.changes)}`)
  assert.ok(siblingHist.changes.some(c => c.action === 'cancel' && c.actor === 'system' && c.actor_account === null))
  await limits({ slots: 1 })

  await post('budgets', { scope: 'run', metric: 'seconds', amount: 2, perStep: 1 })
  const third = await start()
  const timed = await until(async () => {
    const run = await get(`runs/${third}`)
    return run.status !== 'running' && run
  }, 'the time limit', 40000)
  assert.equal(timed.status, 'failed')
  const spent = (await service.task(timed.steps[0].task_id)).status_reason
  assert.match(spent, /time limit of a budget/)
})
