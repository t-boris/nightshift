// An agent's own question reaches the owner, is pushed to their browser and the answer returns to the agent.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createPublicKey, verify } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, pushes, pushServer, endpoint

before(async () => {
  pushes = []
  pushServer = createServer((request, response) => {
    pushes.push({ path: request.url, headers: request.headers })
    response.writeHead(201).end()
  })
  await new Promise(resolve => pushServer.listen(0, '127.0.0.1', resolve))
  process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN = `http://127.0.0.1:${pushServer.address().port}`
  endpoint = `${process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN}/subscription/1`

  service = new Service(await createDatabase('ns_questions'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory, '--allow', 'openai,anthropic')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await service.stop()
  pushServer.close()
  executor.remove()
  repository.remove()
})

const open = async () => (await service.call('/api/questions')).body
const answer = (question, body) => service.call(`/api/approvals/${question.id}`,
  { method: 'POST', body: { revision: question.revision, ...body } })

test('only the known push services can be subscribed', async () => {
  for (const bad of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'nonsense']) {
    assert.equal((await service.call('/api/push', { method: 'PUT', body: { endpoint: bad } })).status, 400, bad)
  }
  assert.equal((await service.call('/api/push', { method: 'PUT', body: { endpoint } })).status, 200)
  assert.equal((await service.call('/api/questions', { cookie: '' })).status, 401)
})

for (const agent of ['claude', 'codex']) {
  test(`a question of ${agent} is listed, pushed once and answered`, async () => {
    const before = pushes.length
    const submitted = await service.submit(`question-${agent}`,
      { repositoryId, instruction: 'question about the colour', testCommand: 'true', agent })
    const { id } = submitted.body
    assert.ok(id, JSON.stringify(submitted.body))
    const question = await until(async () => (await open()).questions[0], 'the question', 30000)
    assert.equal(question.kind, 'question')
    assert.equal(question.detail.questions[0].question, 'Which colour?')
    await until(async () => pushes.length > before, 'the push')

    assert.equal((await answer(question, { decision: 'accept', answers: {} })).status, 400)
    const given = { [question.detail.questions[0].id]: 'Green, like the logo' }
    assert.equal((await answer(question, { decision: 'accept', answers: given })).status, 200)
    const task = await until(async () => {
      const task = await service.task(id)
      return ['succeeded', 'failed', 'interrupted'].includes(task.status) && task
    }, 'the task to end', 30000)
    assert.equal(task.status, 'succeeded', task.status_reason)
    assert.match(JSON.stringify(task.events), /Green, like the logo/)
    assert.deepEqual(task.approvals[0].answers, given)
    assert.equal((await open()).questions.length, 0)
    assert.equal(pushes.length, before + 1)
  })
}

test('the push is signed with the published key and carries no text', async () => {
  const { key } = (await service.call('/api/push')).body
  const [, token, sent] = pushes[0].headers.authorization.match(/^vapid t=(\S+), k=(\S+)$/)
  assert.equal(sent, key)
  const point = Buffer.from(key, 'base64url')
  const publicKey = createPublicKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }
  })
  const [header, payload, signature] = token.split('.')
  assert.ok(verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url')))
  assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).aud, process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN)
  assert.equal(pushes[0].headers['content-length'], '0')
})

test('a workflow gate that opens by itself is pushed once, and not again when nothing new waits', async () => {
  const post = (path, body = {}, key) => service.call(`/api/${path}`, { method: 'POST', body, headers: { 'idempotency-key': key } })
  const { body: workflow } = await post('workflows', { name: 'Gate only', definition: { steps: [{ id: 'ship', kind: 'approval' }] } }, 'gate-workflow')
  const published = await post(`workflows/${workflow.id}/publish`, {}, 'gate-publish')
  assert.equal(published.status, 200, JSON.stringify(published.body))
  const { body: item } = await post('items', { repositoryId, title: 'Gate item', criteria: [{ body: 'x' }] }, 'gate-item')
  await post(`items/${item.id}/state`, { state: 'ready' }, 'gate-ready')
  const before = pushes.length
  const { body: run } = await post('runs', { workflowId: workflow.id, workItemId: item.id }, 'gate-run')
  const waiting = await until(async () => {
    const detail = (await service.call(`/api/runs/${run.id}`)).body
    return detail.steps.some(s => s.current && s.step_id === 'ship' && s.status === 'waiting') && detail
  }, 'the gate to open', 30000)
  assert.ok(waiting)
  // No agent asked anything: the gate alone must reach the owner.
  await until(async () => pushes.length > before, 'the push for the gate')
  // The ticks that follow do not tell the owner about the same gate again.
  await new Promise(resolve => setTimeout(resolve, 2500))
  assert.equal(pushes.length, before + 1)
  assert.equal((await service.call(`/api/runs/${run.id}/steps/ship`, { method: 'POST', body: { approve: true }, headers: { 'idempotency-key': 'gate-pass' } })).status, 200)
})
