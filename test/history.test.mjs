// One durable history per task: follow-ups, attempts, checks and answers (F09). Codex is a stand-in.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId

before(async () => {
  service = new Service(await createDatabase('ns_history'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
})

const follow = (id, instruction, key) => service.call(`/api/tasks/${id}/follow-ups`,
  { method: 'POST', body: { instruction }, headers: { 'idempotency-key': key } })

/** Answer every question with `decision` until the task has ended after `attempts` attempts. */
const finish = (id, attempts, decision) => until(async () => {
  const task = await service.task(id)
  const question = task.approvals.find(a => a.status === 'pending')
  if (question) {
    await service.call(`/api/approvals/${question.id}`, { method: 'POST', body: { decision, revision: question.revision } })
  }
  return task.attempts.length === attempts && task.attempts.at(-1).result && task.status !== 'waiting' && task
}, 'the attempt to end', 30000)

test('a failed check, its correction and the latest result stay in one history on one branch', async () => {
  const { body } = await service.submit('history-key-1', { repositoryId, instruction: 'fix the sum', testCommand: 'node --test' })
  const early = await follow(body.id, 'too soon', 'follow-key-0')
  assert.equal(early.status, 409)
  const failed = await finish(body.id, 1, 'decline')
  assert.equal(failed.status, 'failed')

  assert.equal((await follow(body.id, 'apply the fix this time', 'follow-key-1')).status, 201)
  assert.equal((await follow(body.id, 'apply the fix this time', 'follow-key-1')).status, 200)
  assert.equal((await follow(body.id, 'something else', 'follow-key-1')).status, 409)
  const fixed = await finish(body.id, 2, 'accept')
  assert.equal(fixed.status, 'succeeded')
  const [first, second] = fixed.attempts
  assert.equal(second.branch, first.branch)
  assert.equal(second.base_commit, first.base_commit)
  assert.equal(second.worktree, first.worktree)
  assert.notEqual(first.result.test.exitCode, 0)
  assert.equal(second.result.test.exitCode, 0)
  assert.deepEqual(second.result.files, [{ status: 'M', path: 'sum.mjs' }])
  assert.deepEqual(fixed.messages.map(m => m.body), ['apply the fix this time'])
  assert.deepEqual(fixed.approvals.map(a => a.decision), ['decline', 'accept'])
  assert.equal(executor.turns(), 2)

  // The history survives a service restart, and a removed worktree is recreated on the same branch.
  await executor.cli('worktree', 'remove', '--finished')
  await service.stop()
  await service.start()
  assert.equal((await service.task(body.id)).messages.length, 1)
  await follow(body.id, 'once more', 'follow-key-2')
  const third = await finish(body.id, 3, 'accept')
  assert.equal(third.attempts[2].branch, first.branch)
  assert.notEqual(third.attempts[2].worktree, first.worktree)
  assert.equal(third.status, 'succeeded')
})

test('history can be searched and exported by its owner only', async () => {
  const found = async q => (await service.call(`/api/tasks?q=${encodeURIComponent(q)}`)).body.tasks.length
  assert.equal(await found('fix the sum'), 1)
  assert.equal(await found('apply the fix'), 1)
  assert.equal(await found('%'), 0)
  assert.equal(await found('nothing like this'), 0)
  const exported = await service.call('/api/export')
  assert.equal(exported.body.tasks.length, 1)
  assert.equal(exported.body.tasks[0].attempts.length, 3)
  assert.match(exported.headers.get('content-disposition'), /attachment/)
  assert.equal((await service.call('/api/export', { cookie: '' })).status, 401)
})

test('BUG-016: GET /api/tasks/:task returns a consistent snapshot when a real executor finishes concurrently', async () => {
  const { body } = await service.submit('history-bug016-1', { repositoryId, instruction: 'fix the sum', testCommand: 'node --test' })
  const pending = await until(async () => {
    const t = await service.task(body.id)
    return t.status === 'running' && t.approvals.find(a => a.status === 'pending')
  }, 'running task with pending approval')

  const pool = service.app.pool
  const origQuery = pool.query.bind(pool)
  const origConnect = pool.connect.bind(pool)
  let readRunning, releaseAfterFinish
  const waitReadRunning = new Promise(resolve => { readRunning = resolve })
  const waitFinished = new Promise(resolve => { releaseAfterFinish = resolve })
  let trapped = false

  const wrappedClients = []
  const wrapQuery = fn => function (...args) {
    // pg-pool's own pool.query passes a callback to client.query; leave callback-mode calls untouched.
    if (typeof args.at(-1) === 'function') return fn(...args)
    return (async () => {
      const res = await fn(...args)
      const [sql, params] = args
      if (!trapped && typeof sql === 'string' && sql.includes('FROM task t JOIN repository r ON r.id = t.repository_id') &&
          params?.[0] === body.id && res.rows[0]?.status === 'running') {
        trapped = true
        readRunning()
        await waitFinished
      }
      return res
    })()
  }
  pool.query = wrapQuery(origQuery)
  pool.connect = function (cb) {
    if (typeof cb === 'function') return origConnect(cb)
    return origConnect().then(client => {
      const origClientQuery = client.query.bind(client)
      wrappedClients.push([client, client.query])
      client.query = wrapQuery(origClientQuery)
      return client
    })
  }

  let detailResponse
  try {
    const inFlight = service.call(`/api/tasks/${body.id}`)
    await Promise.race([waitReadRunning, new Promise((_, reject) => setTimeout(() => reject(new Error('barrier did not trigger')), 10000))])
    // Release wrapper so background/test queries run freely while inFlight stays paused between task and attempt reads.
    pool.query = origQuery
    pool.connect = origConnect
    for (const [client, q] of wrappedClients) client.query = q
    assert.equal((await service.call(`/api/approvals/${pending.id}`, {
      method: 'POST', body: { decision: 'accept', revision: pending.revision }
    })).status, 200)
    await until(async () => (await origQuery('SELECT status FROM task WHERE id = $1', [body.id])).rows[0]?.status === 'succeeded',
      'executor finished commit')
    releaseAfterFinish()
    detailResponse = await inFlight
  } finally {
    releaseAfterFinish?.()
    pool.query = origQuery
    pool.connect = origConnect
    for (const [client, q] of wrappedClients) client.query = q
  }

  assert.equal(detailResponse.status, 200)
  const snapshot = detailResponse.body
  assert.ok(snapshot.computer?.id, 'computer.id is present on taskDetail')
  const latest = snapshot.attempts.at(-1)
  if (latest?.result) {
    assert.notEqual(snapshot.status, 'running', 'BUG-016: torn read returned status="running" with attempt.result populated')
  }
  assert.equal(snapshot.status, 'running', 'snapshot before finish saw running')
  assert.equal(latest?.result ?? null, null, 'BUG-016: repeatable-read snapshot must not see post-finish attempt.result')

  // Subsequent read sees the committed post-finish state consistently.
  const after = await service.task(body.id)
  assert.equal(after.status, 'succeeded')
  assert.ok(after.attempts.at(-1)?.result)
  assert.ok(after.computer?.id)
})

test('an offline computer is reported, not shown as live', async () => {
  const { body } = await service.submit('history-key-2', { repositoryId, instruction: 'slow work', testCommand: 'true' })
  await until(async () => (await service.task(body.id)).status === 'running', 'the task to run')
  assert.equal((await service.task(body.id)).computer.online, true)
  await executor.stop('SIGKILL')
  await service.app.pool.query('UPDATE device SET connected_until = now()')
  assert.equal((await service.task(body.id)).computer.online, false)
})
