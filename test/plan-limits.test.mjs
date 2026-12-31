import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { claudePlanLimit, codexPlanLimit } from '../executor/agents/plan-limits.mjs'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, secondExecutor, repo, secondRepo, device, secondDevice, repository, secondRepository, project
let sequence = 0

const call = (path, method = 'GET', body) => service.call('/api/' + path, { method, body })
const billing = (agent, method, subscriptionId, computer = device) =>
  call('devices/' + computer + '/agent-billing', 'PATCH', { agent, method, subscriptionId })
const subscription = async (provider, name) => {
  const response = await call('subscriptions', 'POST', { provider, name, monthlyUsd: 100 })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.id
}
const submit = async (instruction, agent = 'codex', fallbackAgents = [], repositoryId = repository) => {
  const response = await service.submit(`p2-f83-task-${++sequence}`, { repositoryId, instruction, testCommand: 'true', agent, fallbackAgents })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.id
}
const waits = (id, pattern) => until(async () => {
  const task = await service.task(id)
  return task.status === 'waiting' && pattern.test(task.status_reason ?? '') && task
}, `task ${id} to wait for ${pattern}`)
const succeeds = id => until(async () => {
  const task = await service.task(id)
  return task.status === 'succeeded' && task
}, `task ${id} to succeed`)

before(async () => {
  service = new Service(await createDatabase('ns_plan_limits'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_FAKE_CODEX_LIMIT_MARKER = join(executor.home, 'simulated-plan-exhaustion')
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.ANTHROPIC_API_KEY = 'synthetic-f83-fixture'
  repo = fixtureRepository()
  const pair = await call('pairing-codes', 'POST')
  assert.equal((await executor.cli('pair', service.url, pair.body.code)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repo.directory)).code, 0)
  assert.equal((await executor.cli('repo', 'allow', repo.directory, 'openai,anthropic')).code, 0)
  const checked = await executor.cli('agent', 'check', 'claude')
  assert.equal(checked.code, 0, checked.output)
  executor.start()
  const overview = await until(async () => {
    const state = await service.overview()
    const computer = state.devices[0]
    return computer?.stats?.billingControl && computer.agents.some(a => a.id === 'claude' && a.available) && state
  }, 'both fixture agents and billing controls')
  device = overview.devices[0].id
  repository = overview.repositories[0].id
  project = (await call('projects', 'POST', { name: 'Billing fixture' })).body.id
  assert.equal((await call('repositories/' + repository + '/project', 'PUT', { projectId: project })).status, 200)

  secondExecutor = new Executor()
  secondRepo = fixtureRepository()
  const secondPair = await call('pairing-codes', 'POST')
  assert.equal((await secondExecutor.cli('pair', service.url, secondPair.body.code)).code, 0)
  assert.equal((await secondExecutor.cli('repo', 'add', secondRepo.directory)).code, 0)
  secondExecutor.start()
  const second = await until(async () => {
    const state = await service.overview()
    const computer = state.devices.find(d => d.id !== device)
    return computer?.stats?.billingControl && state
  }, 'billing control on the second computer')
  secondDevice = second.devices.find(d => d.id !== device).id
  secondRepository = second.repositories.find(r => r.device_id === secondDevice).id
})

after(async () => {
  await Promise.all([executor?.stop(), secondExecutor?.stop()])
  await service?.stop()
  executor?.remove()
  secondExecutor?.remove()
  repo?.remove()
  secondRepo?.remove()
})

test('only structured subscription signals classify a plan exhaustion', () => {
  assert.equal(codexPlanLimit({ message: 'usage limit reached', codexErrorInfo: 'other' }, {}), null)
  assert.deepEqual(codexPlanLimit({ codexErrorInfo: 'usageLimitExceeded' }, { primary: { usedPercent: 80, resetsAt: 50 } }), { resetAt: null })
  assert.deepEqual(codexPlanLimit({ codexErrorInfo: 'usageLimitExceeded' }, { secondary: { usedPercent: 100, resetsAt: 100 } }), { resetAt: 100 })
  assert.equal(claudePlanLimit({ type: 'result', is_error: true, result: 'HTTP 429' }), null)
  assert.deepEqual(claudePlanLimit({ type: 'rate_limit_event', rate_limit_info: {
    status: 'rejected', rateLimitType: 'five_hour', resetsAt: 200
  } }), { resetAt: 200 })
})

test('a plan limit holds the queue, tells the owner, selects a plan fallback and resumes after reset', async () => {
  const chat = await subscription('OpenAI', 'ChatGPT plan')
  const claude = await subscription('Anthropic', 'Claude plan')
  assert.equal((await billing('claude', 'plan', chat)).status, 404)
  assert.equal((await billing('codex', 'plan', chat)).status, 200)
  assert.equal((await billing('codex', 'plan', chat, secondDevice)).status, 200)
  assert.equal((await billing('claude', 'api')).status, 200)

  const first = await submit('limit plan [usage 10000]')
  const held = await waits(first, /Plan limit for ChatGPT plan, resets/)
  assert.equal(held.attempts.length, 1)
  assert.ok(held.attempts[0].result.planLimit.resetAt)
  const notices = await call('questions')
  assert.equal(notices.status, 200)
  assert.equal(notices.body.limits.length, 1)
  assert.equal(notices.body.limits[0].task_id, first)
  assert.match(notices.body.limits[0].address, new RegExp(project + '/tasks/' + first))
  const plans = await call('projects/' + project + '/subscription-limits')
  assert.equal(plans.status, 200)
  assert.equal(plans.body.plans[0].id, chat)
  assert.ok(plans.body.plans[0].plan_reset_at)

  const elsewhere = await submit('[usage 10000] on the other computer', 'codex', [], secondRepository)
  assert.equal((await waits(elsewhere, /Plan limit for ChatGPT plan, resets/)).attempts.length, 0)

  const second = await submit('[plan] fallback [usage 10000]', 'codex', ['claude'])
  assert.equal((await waits(second, /cannot switch the task to API/)).attempts.length, 0)
  assert.equal((await billing('claude', 'plan', claude)).status, 200)
  const fallback = await succeeds(second)
  assert.equal(fallback.attempts[0].agent, 'claude')
  assert.match(fallback.attempts[0].reason, /skipped: Plan limit for ChatGPT plan/)
  await service.app.pool.query("UPDATE subscription SET plan_reset_at = now() - interval '1 second' WHERE id = $1", [chat])
  assert.equal((await succeeds(first)).attempts.length, 2)
  assert.equal((await succeeds(elsewhere)).attempts.length, 1)
  assert.equal((await call('questions')).body.limits.length, 0)

  assert.equal((await billing('codex', 'api')).status, 200)
  const api = await succeeds(await submit('[usage 1000000] billed to API'))
  assert.ok(api.attempts[0].cost.usd > 0)
  const statement = (await call('statement')).body
  const chatShare = statement.subscriptions.find(s => s.id === chat)
  assert.equal(chatShare.shares.length, 2)
  assert.ok(chatShare.shares.reduce((sum, share) => sum + share.apiEquivalent, 0) < api.attempts[0].cost.usd)
  const recorded = await service.app.pool.query(
    'SELECT billing_method, subscription_id FROM attempt WHERE task_id = $1', [api.id])
  assert.deepEqual(recorded.rows, [{ billing_method: 'api', subscription_id: null }])

  const noReset = await submit('limit claude', 'claude')
  assert.equal((await waits(noReset, /Plan limit for Claude plan, reset time unknown/)).attempts.length, 1)
  assert.equal((await call('subscriptions/' + claude + '/limit', 'DELETE')).status, 200)
})
