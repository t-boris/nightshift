// Agents work with full access everywhere, without asking (the owner's decision of 2026-12-30). Only the computer
// itself can forbid it for an agent, and an installation can bring the questions back with one setting.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, deviceId

before(async () => {
  delete process.env.NIGHTSHIFT_DEFAULT_PERMISSION
  service = new Service(await createDatabase('ns_fullaccess'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory, '--allow', 'openai,anthropic,github')
  await executor.cli('agent', 'check', 'claude')
  await executor.cli('agent', 'check', 'copilot')
  repositoryId = (await service.overview()).repositories[0].id
  deviceId = (await service.overview()).devices[0].id
  executor.start()
})

after(async () => {
  delete process.env.NIGHTSHIFT_DEFAULT_PERMISSION
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

const claude = async () => (await service.overview()).devices[0].agents?.find(a => a.id === 'claude')
const ended = id => until(async () => {
  const task = await service.task(id)
  return ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status) && task
}, 'the agent to end', 40000).catch(async error => {
  const task = await service.task(id)
  throw new Error(`${error.message}: ${task.status} ${task.status_reason ?? ''} ${JSON.stringify(task.events.slice(-4)).slice(0, 600)} ${JSON.stringify(task.approvals).slice(0, 300)}`)
})
const modeOf = task => JSON.stringify(task.events).match(/Permission mode: (\w+)/)?.[1]

/** An agent of an ordinary task and the concierge, each asked which mode it works in. */
async function modes (key, extra = {}) {
  const asked = await service.submit(`${key}-task`, { repositoryId, instruction: 'mode', mode: 'investigate', agent: 'claude', ...extra })
  assert.equal(asked.status, 201, JSON.stringify(asked.body))
  const talked = await service.call(`/api/computers/${deviceId}/concierge`, {
    method: 'POST', headers: { 'idempotency-key': `${key}-talk` }, body: { text: 'mode', agent: 'claude', fresh: true }
  })
  assert.equal(talked.status, 201, JSON.stringify(talked.body))
  return { task: modeOf(await ended(asked.body.id)), concierge: modeOf(await ended(talked.body.id)) }
}

test('with nothing said, every agent works with full access', async () => {
  await until(async () => {
    const d = (await service.overview()).devices[0]
    return d?.concierge && d.agents?.find(a => a.id === 'claude')?.available
  }, 'Claude Code and concierge offered', 30000)
  assert.equal((await claude()).fullAccess, true, 'allowed unless the computer forbids it')
  assert.deepEqual(await modes('default'), { task: 'bypassPermissions', concierge: 'bypassPermissions' })
})

test('an agent that is asked nothing runs the work to its end', async () => {
  await until(async () => (await service.overview()).devices[0].agents?.find(a => a.id === 'copilot')?.available, 'Copilot offered', 30000)
  const started = await service.submit('copilot-full', { repositoryId, instruction: 'fix the sum', testCommand: 'node --test', agent: 'copilot' })
  const done = await ended(started.body.id)
  assert.equal(done.status, 'succeeded')
  assert.deepEqual(done.approvals, [], 'nobody was asked')
})

test('what the owner chose for one launch is kept', async () => {
  assert.deepEqual(await modes('chosen', {}), { task: 'bypassPermissions', concierge: 'bypassPermissions' })
  const chosen = await service.call(`/api/computers/${deviceId}/concierge`, {
    method: 'POST', headers: { 'idempotency-key': 'chosen-ask' }, body: { text: 'mode', agent: 'claude', fresh: true, permission: 'ask' }
  })
  assert.equal(modeOf(await ended(chosen.body.id)), 'default')
})

test('a computer can forbid full access for an agent, and then the agent asks', async () => {
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
  await until(async () => (await claude()).fullAccess === false, 'full access off', 30000)
  assert.deepEqual(await modes('forbidden'), { task: 'default', concierge: 'default' })
  // Even asked for by name, it is not given: the conversation says so.
  const asked = await service.call(`/api/computers/${deviceId}/concierge`, {
    method: 'POST', headers: { 'idempotency-key': 'forbidden-full' }, body: { text: 'mode', agent: 'claude', fresh: true, permission: 'full' }
  })
  const task = await ended(asked.body.id)
  assert.equal(modeOf(task), 'default')
  assert.match(JSON.stringify(task.events), /Full access is not allowed on this computer/)
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
  await until(async () => (await claude()).fullAccess === true, 'full access on again', 30000)
})

test('an installation can bring the questions back for everything nobody chose', async () => {
  process.env.NIGHTSHIFT_DEFAULT_PERMISSION = 'ask'
  try {
    assert.deepEqual(await modes('installation'), { task: 'default', concierge: 'default' })
    process.env.NIGHTSHIFT_DEFAULT_PERMISSION = 'auto'
    assert.deepEqual(await modes('installation-auto'), { task: 'auto', concierge: 'auto' })
  } finally {
    delete process.env.NIGHTSHIFT_DEFAULT_PERMISSION
  }
})

test('the migration drops the modes that were saved before, and keeps the rest', async () => {
  const { rows: [before] } = await service.app.pool.query('SELECT concierge_settings FROM device WHERE id = $1', [deviceId])
  assert.ok(before)
  await service.app.pool.query(
    `UPDATE device SET concierge_settings = concierge_settings || '{"modes": {"claude": "ask"}, "models": {"claude": "opus"}}'::jsonb WHERE id = $1`, [deviceId])
  const { readFileSync } = await import('node:fs')
  await service.app.pool.query(readFileSync(join(root, 'db/migrations/027_full_access_by_default.sql'), 'utf8'))
  const { rows: [after] } = await service.app.pool.query('SELECT concierge_settings FROM device WHERE id = $1', [deviceId])
  assert.equal(after.concierge_settings.modes, undefined)
  assert.equal(after.concierge_settings.models.claude, 'opus')
})
