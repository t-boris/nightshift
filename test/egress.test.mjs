// What is asked every second must stay small: the database once ran out of its monthly transfer because every request
// of a computer read the descriptions of all its skills. These tests watch what really comes out of the database.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { causeOf } from '../server/outage.mjs'
import { dispatch } from '../server/channel.mjs'
import { causeOfAnswer, reason } from '../web/outage.js'
import { pollDelay } from '../web/pace.js'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

const DESCRIPTION = 'A description that only the list of skills shows. '.repeat(2).trim()
const SKILLS = Array.from({ length: 100 }, (_, i) => ({ name: `skill-${i}`, description: DESCRIPTION, source: 'user' }))
const AGENTS = [{ id: 'codex', name: 'Codex', available: true, destination: 'openai', models: ['m1'], fullAccess: true, workerSettings: true, skills: SKILLS }]

let service, executor, repository, deviceId, credential, repositoryId
let rows = null
const addRow = pg.Result.prototype.addRow

/** Everything the database sent while `work` ran, as text. */
async function sent (work) {
  rows = []
  try { await work(); return JSON.stringify(rows) } finally { rows = null }
}
const executorCall = (path, { method = 'POST', body = {} } = {}) => fetch(service.url + path, {
  method,
  headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
  body: method === 'GET' ? undefined : JSON.stringify(body)
})

before(async () => {
  pg.Result.prototype.addRow = function (row) { rows?.push(row); return addRow.call(this, row) }
  service = new Service(await createDatabase('ns_egress'))
  await service.start()
  await service.signIn()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const paired = await service.call('/api/executor/pair', { method: 'POST', body: { code, name: 'Desk', platform: 'darwin' } })
  ;({ deviceId, credential } = paired.body)
  await service.app.pool.query('UPDATE device SET agents = $2 WHERE id = $1', [deviceId, JSON.stringify(AGENTS)])
  await service.app.pool.query(
    "INSERT INTO repository (id, device_id, name, path, default_branch, kind) VALUES ('repo_egress', $1, 'app', '/tmp/app', 'main', 'git')", [deviceId])
  repositoryId = 'repo_egress'
})

after(async () => {
  pg.Result.prototype.addRow = addRow
  await executor?.stop()
  await service.stop()
  executor?.remove()
  repository?.remove()
})

test('the requests a computer repeats read no agents at all', async () => {
  for (const path of ['xray/claim', 'qa/claim', 'deployments/claim', 'repo-reads/claim', 'analyses/claim']) {
    const text = await sent(async () => assert.equal((await executorCall('/api/executor/' + path)).status, 200, path))
    assert.ok(!text.includes('skill-0'), `${path} reads the agents of the computer`)
  }
})

test('the overview carries the names of skills and never their descriptions', async () => {
  let overview
  const text = await sent(async () => { overview = await service.overview() })
  assert.ok(!text.includes(DESCRIPTION), 'descriptions came out of the database')
  const [agent] = overview.devices[0].agents
  assert.equal(agent.skillCount, 100)
  assert.deepEqual(agent.skillNames, SKILLS.map(s => s.name), 'every name, in the order reported')
  assert.deepEqual([agent.id, agent.available, agent.models], ['codex', true, ['m1']], 'the rest of the agent is unchanged')
})

test('looking for work reads nothing of a computer while no task waits, and no descriptions when one does', async () => {
  // The service looks by itself ten times a second in tests, so only a look with nothing to find is measured here.
  const { pool } = service.app
  assert.ok(!(await sent(() => dispatch(pool, deviceId, 30))).includes('skill-0'), 'an idle look reads the agents')

  const { status, body } = await service.submit('egress-key-1', { repositoryId, instruction: 'Do it', testCommand: 'node --test', agent: 'codex', settings: { skills: ['skill-7'] } })
  assert.equal(status, 201, JSON.stringify(body))
  let assigned
  const text = await sent(async () => { assigned = await dispatch(pool, deviceId, 30) })
  assert.equal(assigned, true, 'a task that asks for a skill the computer has is given to it')
  assert.ok(!text.includes(DESCRIPTION), 'giving out a task reads the descriptions')
})

test('a computer that never reported its agents, or reported none, is shown as before', async () => {
  for (const [stored, shown] of [[null, []], ['[]', []], [JSON.stringify([{ id: 'codex', available: true }]), [{ id: 'codex', available: true, skillCount: 0, skillNames: [] }]]]) {
    await service.app.pool.query('UPDATE device SET agents = $2 WHERE id = $1', [deviceId, stored])
    assert.deepEqual((await service.overview()).devices[0].agents, shown)
  }
  await service.app.pool.query('UPDATE device SET agents = $2 WHERE id = $1', [deviceId, JSON.stringify(AGENTS)])
})

test('the list of skills and the tools of the computer itself still have the descriptions', async () => {
  const { body } = await service.call(`/api/computers/${deviceId}/skills`)
  assert.equal(body.agents.codex[0].description, DESCRIPTION)
  const own = await (await executorCall('/api/executor/workspace', { method: 'GET' })).json()
  assert.equal(own.agents[0].skills[0].description, DESCRIPTION)
})

test('over WebSocket a computer waits to be told about work instead of asking every second', async () => {
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  let asked = 0
  let counting = false
  service.app.server.on('request', request => { if (counting && /\/(xray|qa|deployments|repo-reads)\/claim$/.test(request.url)) asked++ })
  executor.start()
  await until(async () => (await service.overview()).devices.some(d => d.id !== deviceId && d.online), 'the computer')
  await new Promise(resolve => setTimeout(resolve, 1500))
  counting = true
  await new Promise(resolve => setTimeout(resolve, 5000))
  assert.equal(asked, 0, `${asked} requests in five idle seconds`)
})

test('a hidden page and a failing site are asked rarely, and an open page as often as before', () => {
  assert.equal(pollDelay(1500), 1500)
  assert.equal(pollDelay(1500, { failures: 1 }), 3000)
  assert.equal(pollDelay(1500, { failures: 3 }), 12000)
  assert.equal(pollDelay(1500, { failures: 1000 }), 30000)
  assert.equal(pollDelay(1500, { hidden: true }), 30000)
})

test('a database stopped for its allowance is named, not called a failure of the site', () => {
  const stopped = new Error('Your account or project has exceeded the quota. Upgrade your plan to increase limits.')
  assert.equal(causeOf(stopped), 'database_quota')
  assert.equal(causeOf(Object.assign(new Error('refused'), { code: '53000' })), 'database_quota')
  assert.equal(causeOf(Object.assign(new Error('too many clients'), { code: '53300' })), 'database')
  assert.equal(causeOfAnswer(503, 'database_quota'), 'database_quota')
  assert.match(reason({ outage: true, status: 503, cause: 'database_quota' }), /used up the allowance of its plan/)
})
