// The stage one cycle: work item, failing and repaired check, review, merge and usage, with the ways it must refuse.
// Codex is a stand-in; Git, the executor, the service and PostgreSQL are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, repository, repositoryId, remote, itemId, taskId

before(async () => {
  service = new Service(await createDatabase('ns_cycle'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_BRANCH_MS = '300'
  executor.env.NIGHTSHIFT_CHECKPOINT_SECONDS = '1'
  repository = fixtureRepository()
  remote = mkdtempSync(join(tmpdir(), 'ns-remote-'))
  execFileSync('git', ['init', '-q', '--bare', remote])
  repository.git('remote', 'add', 'origin', remote)
  repository.git('config', 'user.name', 'Owner')
  repository.git('config', 'user.email', 'owner@example.test')
  repository.git('config', 'commit.gpgsign', 'false')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  const pushes = await executor.cli('repo', 'push', repository.directory, 'origin')
  assert.equal(pushes.code, 0, pushes.output)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
  rmSync(remote, { recursive: true, force: true })
})

let keys = 0
const post = (path, body, key) => service.call(`/api/${path}`,
  { method: 'POST', body, headers: { 'idempotency-key': key ?? `cycle-key-${++keys}` } })
const item = async id => (await service.call(`/api/items/${id}`)).body
const head = () => repository.git('rev-parse', 'main')

/** Answer questions with `decision` until the task has ended after `attempts` attempts. */
const finish = (id, attempts, decision = 'accept') => until(async () => {
  const task = await service.task(id)
  const question = task.approvals.find(a => a.status === 'pending')
  if (question) await post(`approvals/${question.id}`, { decision, revision: question.revision })
  return task.attempts.length === attempts && task.attempts.at(-1).result &&
    ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status) && task
}, `attempt ${attempts}`, 40000)

/** The site has heard where the base branch is. */
const baseSeen = () => until(async () => (await service.overview()).repositories[0].head_commit === head(), 'the base')

const review = async (id, body = {}) => {
  const task = await service.task(id)
  return post(`tasks/${id}/review`, { verdict: 'approved', headCommit: task.change.head, note: 'read it', ...body })
}

test('an item cannot move on without its criteria, a passing check, a review and a merge', async () => {
  const created = await post('items', {
    repositoryId,
    kind: 'feature',
    title: 'Sum adds',
    description: 'sum must add its arguments'
  })
  itemId = created.body.id
  assert.match((await post(`items/${itemId}/state`, { state: 'ready' })).body.error, /acceptance criterion/)
  await service.call(`/api/items/${itemId}`,
    { method: 'PATCH', body: { addCriterion: { body: 'sum(2, 2) is 4', checkCommand: 'node --test' } } })
  assert.equal((await post(`items/${itemId}/state`, { state: 'done' })).status, 409)
  assert.equal((await post(`items/${itemId}/state`, { state: 'ready' })).status, 200)

  // Starting implementation creates one task, however often the trigger is repeated.
  const first = await post(`items/${itemId}/implement`, { testCommand: 'node --test' }, 'implement-key-1')
  const again = await post(`items/${itemId}/implement`, { testCommand: 'node --test' }, 'implement-key-1')
  assert.equal(first.body.id, again.body.id)
  taskId = first.body.id
  assert.equal((await item(itemId)).state, 'implementing')

  const failed = await finish(taskId, 1, 'decline')
  assert.equal(failed.status, 'failed')
  let detail = await item(itemId)
  assert.equal(detail.criteria[0].proof, 'failed')
  // A finished command moved nothing by itself.
  assert.equal(detail.state, 'implementing')
  await post(`items/${itemId}/state`, { state: 'checking' })
  assert.match((await post(`items/${itemId}/state`, { state: 'review' })).body.error, /passing check/)
  assert.match((await review(taskId)).body.error, /did not pass/)

  await post(`tasks/${taskId}/follow-ups`, { instruction: 'apply the fix' })
  const fixed = await finish(taskId, 2)
  assert.equal(fixed.status, 'succeeded')
  detail = await item(itemId)
  assert.equal(detail.criteria[0].proof, 'passed')
  assert.equal(detail.criteria[0].latest.revision, fixed.change.head)
  assert.equal(detail.evidence[0].outcome, 'failed', 'the first failure is kept')
  assert.equal((await post(`items/${itemId}/state`, { state: 'review' })).status, 200)
  assert.match((await post(`items/${itemId}/state`, { state: 'done' })).body.error, /approved review/)
})

test('an amended revision makes the old review and proof worthless', async () => {
  assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 409)
  await baseSeen()
  const reviewed = (await service.task(taskId)).change.head
  assert.equal((await review(taskId)).status, 200)
  await post(`tasks/${taskId}/follow-ups`, { instruction: 'amend with a note' })
  await finish(taskId, 3)
  assert.match((await post(`tasks/${taskId}/merge`, {})).body.error, /no approved review/)
  assert.match((await review(taskId, { headCommit: reviewed })).body.error, /amended/)
  assert.equal((await service.task(taskId)).reviews.length, 1)
})

test('a moved base needs a refresh, then the merge writes exactly the reviewed tree', async () => {
  await review(taskId)
  writeFileSync(join(repository.directory, 'other.txt'), 'someone else\n')
  repository.git('add', 'other.txt')
  repository.git('commit', '-q', '-m', 'move the base')
  await baseSeen()
  assert.match((await post(`tasks/${taskId}/merge`, {})).body.error, /has moved/)
  assert.equal((await service.task(taskId)).change.baseMoved, true)
  assert.equal((await post(`tasks/${taskId}/refresh`, {})).status, 200)
  const refreshed = await finish(taskId, 4)
  assert.equal(refreshed.status, 'succeeded')
  assert.equal(refreshed.change.base, head())
  assert.match((await post(`tasks/${taskId}/merge`, {})).body.error, /no approved review/)
  await review(taskId)

  // Uncommitted work of the owner is never overwritten.
  writeFileSync(join(repository.directory, 'sum.mjs'), 'owner edit in progress\n')
  const before = head()
  assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 200)
  const blocked = await finish(taskId, 5)
  assert.equal(blocked.status, 'failed')
  assert.match(blocked.status_reason, /would overwrite/)
  assert.equal(head(), before)
  assert.equal(readFileSync(join(repository.directory, 'sum.mjs'), 'utf8'), 'owner edit in progress\n')
  repository.git('checkout', '--', 'sum.mjs')

  writeFileSync(join(repository.directory, 'unrelated.txt'), 'untracked, stays\n')
  assert.equal((await post(`tasks/${taskId}/merge`, {})).status, 200)
  const merged = await finish(taskId, 6)
  assert.equal(merged.status, 'succeeded', merged.status_reason)
  assert.equal(merged.integrated_commit, head())
  assert.equal(repository.git('rev-parse', 'main~1'), before, 'one commit on top of the reviewed base')
  assert.equal(repository.git('rev-parse', `${head()}^{tree}`), repository.git('rev-parse', `${refreshedHead(merged)}^{tree}`))
  assert.match(repository.git('log', '-1', '--format=%B'), /NightShift task \d+, reviewed at/)
  assert.equal(readFileSync(join(repository.directory, 'unrelated.txt'), 'utf8'), 'untracked, stays\n')
  assert.equal(execFileSync('git', ['-C', remote, 'rev-parse', 'main'], { encoding: 'utf8' }).trim(), head())
  assert.equal(merged.attempts.at(-1).result.pushed.ok, true)
  // Asking again reports the same result and writes nothing.
  assert.equal((await post(`tasks/${taskId}/merge`, {})).body.integratedCommit, head())
  assert.equal((await post(`items/${itemId}/state`, { state: 'done' })).status, 200)
})

const refreshedHead = task => task.attempts.findLast(a => a.mode === 'refresh').result.headCommit

test('a conflicting base is reported and leaves the task branch as it was', async () => {
  const { body } = await service.submit('cycle-conflict-1',
    { repositoryId, instruction: 'amend with mine', testCommand: 'true' })
  const done = await finish(body.id, 1)
  writeFileSync(join(repository.directory, 'notes.txt'), 'theirs\n')
  repository.git('add', 'notes.txt')
  repository.git('commit', '-q', '-m', 'conflicting')
  await baseSeen()
  await post(`tasks/${body.id}/refresh`, {})
  const after = await finish(body.id, 2)
  assert.equal(after.status, 'failed')
  assert.match(after.status_reason, /conflicts.*notes\.txt/)
  assert.equal(repository.git('rev-parse', done.attempts[0].branch), done.change.head)
})

test('each counted attempt appears once in usage, and a missing reading is unknown', async () => {
  const report = (await service.call('/api/usage?group=item&key=Sum%20adds')).body
  const total = report.totals.find(t => t.key === 'Sum adds')
  assert.equal(total.attempts, 3, 'refresh and merge use no agent')
  assert.equal(total.unknown, 3)
  assert.equal(total.totalTokens, null)
  assert.equal(report.attempts.length, 3)
  assert.ok(report.attempts.every(a => a.seconds > 0))
})

test('a failed check becomes a bug that is repaired and proved by the same check', async () => {
  const { body } = await post('items', {
    repositoryId,
    title: 'Product multiplies',
    criteria: [{ body: 'product exists', checkCommand: 'test -f product.txt' }, { body: 'tool runs', checkCommand: 'no-such-tool' }]
  })
  const detail = await item(body.id)
  const run = async (criterion, expected) => {
    const check = await post(`items/${body.id}/checks`, { criterionId: criterion.id })
    assert.equal(check.status, 200)
    await finish(check.body.id, 1)
    const after = (await item(body.id)).criteria.find(c => c.id === criterion.id)
    assert.equal(after.proof, expected)
    assert.equal(after.latest.revision, head())
    return after.latest
  }
  const failure = await run(detail.criteria[0], 'failed')
  const unavailable = await run(detail.criteria[1], 'blocked')
  assert.match((await post(`evidence/${unavailable.id}/bug`, {})).body.error, /Only a failed check/)
  const bug = (await post(`evidence/${failure.id}/bug`, {})).body
  assert.equal((await post(`evidence/${failure.id}/bug`, {})).body.id, bug.id)
  const fresh = await item(bug.id)
  assert.equal(fresh.kind, 'bug')
  assert.equal(fresh.criteria[0].check_command, 'test -f product.txt')
  assert.equal((await item(body.id)).evidence.length, 2, 'the failure stays where it happened')
})

test('a decision made while the computer is away is published once, and never over another edit', async () => {
  await executor.stop()
  const { body: note } = await post(`items/${itemId}/notes`, { kind: 'decision', body: 'Use plain addition' })
  await post(`items/${itemId}/notes`, { kind: 'note', body: 'private discussion' })
  const accepted = await post(`notes/${note.id}/accept`, {})
  const repeated = await post(`notes/${note.id}/accept`, {})
  assert.equal(repeated.body.syncTaskId, accepted.body.syncTaskId)
  const saved = (await item(itemId)).notes[0]
  assert.equal(saved.status, 'accepted')
  assert.equal(saved.commit, null, 'saved online is not yet a Git revision')

  executor.start()
  const published = await until(async () => {
    const n = (await item(itemId)).notes[0]
    return n.commit && n
  }, 'the commit', 30000)
  assert.equal(published.commit, head())
  const path = repository.git('show', '--name-only', '--format=', 'HEAD')
  assert.match(path, /^docs\/decisions\/nightshift-\d+-/)
  const content = repository.git('show', `HEAD:${path}`)
  assert.match(content, /Use plain addition/)
  assert.doesNotMatch(content, /private discussion/)

  // The same content is recognised; an edit by a person is not overwritten.
  const { publishFile } = await import('../executor/git.mjs')
  const file = { into: 'main', path, content: `${content}\n`, message: 'again' }
  assert.equal(await publishFile(repository.directory, file), head())
  await assert.rejects(publishFile(repository.directory, { ...file, content: 'something else\n' }), /different content/)
})

test('an investigation needs no test, continues in one session and is linked to an item later', async () => {
  const { body } = await service.submit('cycle-investigate', { repositoryId, instruction: 'why is sum wrong?', mode: 'investigate' })
  const first = await finish(body.id, 1)
  assert.equal(first.status, 'succeeded')
  assert.equal(first.test_command, null)
  assert.equal(first.attempts[0].result.test, null)
  await post(`tasks/${body.id}/follow-ups`, { instruction: 'and the other case?' })
  const second = await finish(body.id, 2)
  assert.equal(second.attempts[1].thread_id, second.attempts[0].thread_id)
  assert.equal((await post(`items/${itemId}/tasks`, { taskId: body.id })).status, 200)
  assert.ok((await item(itemId)).tasks.some(t => t.id === body.id))
  assert.equal(second.approvals.length, 2, 'recorded questions are kept')
})

test('an interrupted change is restorable from its pushed checkpoint and discarded only on request', async () => {
  const onRemote = ref => execFileSync('git', ['-C', remote, 'rev-parse', ref], { encoding: 'utf8' }).trim()
  writeFileSync(join(repository.directory, 'mine.txt'), 'owner work\n')
  const before = repository.git('status', '--porcelain')
  const { body } = await service.submit('cycle-checkpoint', { repositoryId, instruction: 'slow work', testCommand: 'true' })
  const saved = await until(async () =>
    (await service.task(body.id)).events.find(e => e.kind === 'checkpoint' && e.body.data.ref), 'a timed checkpoint')
  const { commit, ref, pushed } = saved.body.data
  assert.equal(pushed.ok, true)
  assert.equal(onRemote(ref), commit)
  assert.equal(repository.git('show', `${commit}:partial.txt`), 'work in progress')

  await post(`tasks/${body.id}/cancel`, {})
  const cancelled = await finish(body.id, 1)
  const { branch, headCommit } = cancelled.attempts[0].result
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(repository.git('rev-parse', branch), headCommit)
  assert.equal(onRemote(branch), headCommit)
  assert.equal(repository.git('status', '--porcelain'), before, 'the owner checkout is untouched')

  // A remote that now points elsewhere is not written to.
  repository.git('remote', 'set-url', 'origin', `${remote}-elsewhere`)
  await post(`tasks/${body.id}/follow-ups`, { instruction: 'amend and finish' })
  const resumed = await finish(body.id, 2)
  assert.equal(resumed.status, 'succeeded')
  assert.equal(resumed.attempts[1].result.pushed.ok, false)
  assert.match(resumed.attempts[1].result.pushed.error, /points elsewhere/)
  assert.equal(repository.git('show', `${branch}:partial.txt`), 'work in progress')
  repository.git('remote', 'set-url', 'origin', remote)

  const refused = await executor.cli('worktree', 'discard', resumed.attempts[1].id)
  assert.notEqual(refused.code, 0)
  const discarded = await executor.cli('worktree', 'discard', resumed.attempts[1].id, '--yes')
  assert.equal(discarded.code, 0, discarded.output)
  assert.throws(() => repository.git('rev-parse', '--verify', '--quiet', branch))
  assert.equal((await service.task(body.id)).attempts.length, 2, 'history and usage stay')
})
