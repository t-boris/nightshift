// A discovery space is shown as a call or a note: when it is, how long, where, and which project it belongs to.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Service } from './helpers.mjs'
import { deviceSpaces } from '../server/discovery.mjs'

let service
before(async () => {
  service = new Service(await createDatabase('ns_calls'))
  await service.start()
  await service.signIn()
})
after(async () => { await service.stop() })

const call = (path, method = 'GET', body) => service.call(`/api/${path}`, { method, body })
const spaces = async () => (await call('discoveries')).body.spaces
const spaceOf = async id => (await spaces()).find(s => s.id === id)
/** A computer of the account, made directly: these tests are about calls, not about pairing. */
const computer = (pool, accountId) => pool.query(
  `INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES ('dev_calls_test', 'Test Mac', 'darwin', 'hash-calls-test', $1)
   ON CONFLICT (id) DO NOTHING`, [accountId])
const hour = n => new Date(Date.now() + n * 3600000).toISOString()

test('a call is planned with a start, a length and a place, and the list carries them', async () => {
  const start = hour(48)
  const made = await call('discoveries', 'POST', { title: 'Design sync', startsAt: start, minutes: 45, venue: 'meet' })
  assert.equal(made.status, 201)
  const found = await spaceOf(made.body.id)
  assert.equal(new Date(found.starts_at).toISOString(), start)
  assert.equal(found.planned_minutes, 45)
  assert.equal(found.venue, 'meet')
  assert.equal(new Date(found.happens_at).toISOString(), start)
  assert.equal(found.recordings, 0)
  assert.equal(found.recording_now, 0)
})

test('a space without a start is placed by the day it was made, and nothing about it is invented', async () => {
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Rules for returns' })
  const found = await spaceOf(id)
  assert.equal(found.starts_at, null)
  assert.equal(found.venue, '')
  assert.equal(found.planned_minutes, 30)
  assert.equal(new Date(found.happens_at).getTime(), new Date(found.created_at).getTime())
})

test('a start, a length and a place are checked', async () => {
  for (const [body, message] of [
    [{ title: 'A', startsAt: 'next week' }, /within five years/],
    [{ title: 'A', startsAt: '2090-01-01T10:00:00Z' }, /within five years/],
    [{ title: 'A', minutes: 2 }, /5 to 720 minutes/],
    [{ title: 'A', minutes: 30.5 }, /5 to 720 minutes/],
    [{ title: 'A', venue: 'skype' }, /Unknown place/]
  ]) {
    const refused = await call('discoveries', 'POST', body)
    assert.equal(refused.status, 400, JSON.stringify(body))
    assert.match(refused.body.error, message)
  }
})

test('a call can be changed, moved into a project and out of it, and the start can be cleared', async () => {
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Shop' })
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Standup', startsAt: hour(2), venue: 'zoom' })

  assert.equal((await call(`discoveries/${id}`, 'PATCH', { projectId })).status, 200)
  let found = await spaceOf(id)
  assert.equal(found.project_id, projectId)
  assert.equal(found.venue, 'zoom', 'what was not named stays')

  await call(`discoveries/${id}`, 'PATCH', { title: 'Shop standup', minutes: 15, startsAt: null })
  found = await spaceOf(id)
  assert.equal(found.title, 'Shop standup')
  assert.equal(found.planned_minutes, 15)
  assert.equal(found.starts_at, null)
  assert.equal(found.project_id, projectId)

  await call(`discoveries/${id}`, 'PATCH', { projectId: null })
  assert.equal((await spaceOf(id)).project_id, null)

  const unknown = await call(`discoveries/${id}`, 'PATCH', { projectId: 'prj_nobody' })
  assert.equal(unknown.status, 404)
  assert.equal((await call('discoveries/disc_nobody', 'PATCH', { title: 'x' })).status, 404)
  assert.equal((await call(`discoveries/${id}`, 'PATCH', { title: '   ' })).status, 400)
})

test('an idea becomes a project: the project takes its title and the idea moves in, once', async () => {
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Chat with Anna about a booking tool' })
  const made = await call(`discoveries/${id}/project`, 'POST', {})
  assert.equal(made.status, 201)
  const project = (await service.overview()).projects.find(p => p.id === made.body.projectId)
  assert.equal(project.name, 'Chat with Anna about a booking tool')
  assert.equal((await spaceOf(id)).project_id, project.id)

  const again = await call(`discoveries/${id}/project`, 'POST', {})
  assert.equal(again.status, 409)
  assert.equal((await service.overview()).projects.filter(p => p.name === project.name).length, 1)

  const { body: { id: second } } = await call('discoveries', 'POST', { title: 'x'.repeat(150) })
  const long = await call(`discoveries/${second}/project`, 'POST', {})
  assert.equal(long.status, 201)
  assert.equal((await service.overview()).projects.find(p => p.id === long.body.projectId).name.length, 80)

  const { body: { id: third } } = await call('discoveries', 'POST', { title: 'Notes' })
  const named = await call(`discoveries/${third}/project`, 'POST', { name: 'Invoices' })
  assert.equal((await service.overview()).projects.find(p => p.id === named.body.projectId).name, 'Invoices')
  const refused = await call(`discoveries/${(await call('discoveries', 'POST', { title: 'Y' })).body.id}/project`, 'POST', { name: '' })
  assert.equal(refused.status, 400)
})

test('a project that is deleted lets its calls go: they stay and belong to no project', async () => {
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Gone' })
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Kept', projectId })
  assert.equal((await call(`projects/${projectId}`, 'DELETE')).status, 200)
  const found = await spaceOf(id)
  assert.ok(found)
  assert.equal(found.project_id, null)
})

test('lines waiting for a decision are listed with their call and quote, for one project or for all', async () => {
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Returns' })
  const { body: { id: inside } } = await call('discoveries', 'POST', { title: 'Interview: store manager', projectId })
  const { body: { id: outside } } = await call('discoveries', 'POST', { title: 'Idea about invoices' })
  await call(`discoveries/${inside}/notes`, 'POST', { title: 'Transcript', body: 'Without a receipt we cannot refund.\n\nThe window is fourteen days.' })
  const passage = (await call(`discoveries/${inside}`)).body.sources[0].passages[0]
  const line = (await call(`discoveries/${inside}/candidates`, 'POST', { kind: 'requirement', body: 'A return needs the receipt number', passages: [passage.id] })).body.id
  await call(`discoveries/${outside}/candidates`, 'POST', { kind: 'question', body: 'Who pays the tax?' })

  const mine = (await call(`proposals?project=${projectId}`)).body.proposals
  assert.equal(mine.length, 1)
  assert.equal(mine[0].call, 'Interview: store manager')
  assert.equal(mine[0].quote, 'Without a receipt we cannot refund.')
  assert.equal(mine[0].project_id, projectId)
  assert.equal(mine[0].citations, undefined, 'the list carries the first quote, not every citation')

  const all = (await call('proposals')).body.proposals
  assert.ok(all.length >= 2)
  assert.ok(all.some(p => p.call === 'Idea about invoices' && p.project_id === null))
  const nobody = await call('proposals?project=prj_nobody')
  assert.deepEqual([nobody.status, nobody.body], [404, { error: 'Unknown project' }])

  await call(`candidates/${line}`, 'PATCH', { status: 'approved' })
  assert.equal((await call(`proposals?project=${projectId}`)).body.proposals.length, 0, 'a decided line is no longer waiting')
})

test('a start is a full ISO date and time: a rolled-over day, a loose format or a missing offset is refused', async () => {
  const inYear = new Date(Date.now() + 86400000).getUTCFullYear()
  for (const startsAt of [`${inYear}-02-30T10:00:00Z`, `${inYear}-02-30T10:00:00+02:00`, '12/31/2026', 'Dec 31 2026 10:00',
    `${inYear}-12-31T10:00`, `${inYear}-12-31T25:00:00Z`]) {
    const refused = await call('discoveries', 'POST', { title: 'A', startsAt })
    assert.equal(refused.status, 400, startsAt)
  }
  const offset = await call('discoveries', 'POST', { title: 'With an offset', startsAt: new Date(Date.now() + 3 * 86400000).toISOString().replace('Z', '+00:00') })
  assert.equal(offset.status, 201)
})

test('a recording that failed does not make a call "heard", and the list says how many were heard', async () => {
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Failed take', startsAt: hour(-3) })
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await computer(pool, account.id)
  await pool.query(
    `INSERT INTO recording (id, account_id, device_id, discovery_id, title, origin, state, deadline)
     VALUES ('rec_failedtake01', $1, 'dev_calls_test', $2, 'take', 'microphone', 'failed', now() + interval '1 day'),
            ('rec_failedtake02', $1, 'dev_calls_test', $2, 'take', 'microphone', 'expired', now() + interval '1 day')`, [account.id, id])
  const found = await spaceOf(id)
  assert.equal(found.recordings, 2)
  assert.equal(found.heard, 0)
})

test('another account cannot read, change, move or list what belongs to this one', async () => {
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Mine' })
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Private call', projectId, startsAt: hour(5) })
  await call(`discoveries/${id}/notes`, 'POST', { title: 'T', body: 'We must keep it private.' })
  const passage = (await call(`discoveries/${id}`)).body.sources[0].passages[0]
  await call(`discoveries/${id}/candidates`, 'POST', { kind: 'requirement', body: 'Keep it private', passages: [passage.id] })

  const invitation = (await call('invitations', 'POST')).body.code
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Eve', email: 'eve-calls@example.test', password: 'eve-password-1', invitation }
  })
  assert.equal(registered.status, 201)
  const eve = registered.headers.get('set-cookie').split(';')[0]
  const as = (path, method = 'GET', body) => service.call(`/api/${path}`, { method, body, cookie: eve })

  assert.deepEqual((await as('discoveries')).body.spaces, [])
  assert.deepEqual((await as('proposals')).body.proposals, [])
  // A project of another account is not found, as one that does not exist (F86).
  const foreign = await as(`proposals?project=${projectId}`)
  assert.deepEqual([foreign.status, foreign.body], [404, { error: 'Unknown project' }])
  assert.equal((await as(`discoveries/${id}`)).status, 404)
  assert.equal((await as(`discoveries/${id}`, 'PATCH', { title: 'Taken' })).status, 404)
  assert.equal((await as(`discoveries/${id}/project`, 'POST', {})).status, 404)
  // Her own call cannot be moved into a project that is not hers, and a project is not found by its id alone.
  const hers = (await as('discoveries', 'POST', { title: 'Hers' })).body.id
  assert.equal((await as(`discoveries/${hers}`, 'PATCH', { projectId })).status, 404)
  assert.equal((await as('discoveries', 'POST', { title: 'Hers 2', projectId })).status, 404)
  assert.equal((await spaceOf(id)).title, 'Private call')
})

test('a line whose source was withdrawn is not offered, and one whose words changed is marked', async () => {
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Withdrawn' })
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Call with a withdrawn source', projectId })
  await call(`discoveries/${id}/notes`, 'POST', { title: 'First', body: 'The old words stay here.' })
  await call(`discoveries/${id}/notes`, 'POST', { title: 'Second', body: 'These words will be withdrawn.' })
  const detail = (await call(`discoveries/${id}`)).body
  const [keep, gone] = detail.sources.map(s => s.passages[0])
  await call(`discoveries/${id}/candidates`, 'POST', { kind: 'requirement', body: 'Keeps its source', passages: [keep.id] })
  await call(`discoveries/${id}/candidates`, 'POST', { kind: 'requirement', body: 'Loses its source', passages: [gone.id] })
  assert.equal((await call(`proposals?project=${projectId}`)).body.proposals.length, 2)

  await call(`sources/${detail.sources[1].id}/revoke`, 'POST')
  const after = await call(`proposals?project=${projectId}`)
  assert.equal(after.body.total, 1)
  assert.deepEqual(after.body.proposals.map(p => p.body), ['Keeps its source'])
  assert.equal(after.body.proposals[0].stale, false)
  assert.equal(after.body.proposals[0].quote, 'The old words stay here.')

  await service.app.pool.query('UPDATE passage SET body = $2 WHERE id = $1', [keep.id, 'Changed after it was proposed.'])
  const changed = (await call(`proposals?project=${projectId}`)).body.proposals[0]
  assert.equal(changed.stale, true)
  assert.equal(changed.quote, '', 'the old wording is not shown once it no longer matches the source')
})

test('the list of calls has no cap, and the computers still see every space', async () => {
  const before = (await spaces()).length
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await computer(pool, account.id)
  await pool.query(
    `INSERT INTO discovery (id, account_id, title) SELECT 'disc_bulk' || n, $1, 'Bulk ' || n FROM generate_series(1, 520) n`, [account.id])
  assert.equal((await spaces()).length, before + 520)
  const seen = (await deviceSpaces(pool, 'dev_calls_test')).spaces
  assert.equal(seen.length, before + 520)
  assert.ok(seen.every(space => space.id && space.title && space.retentionHours))
})

test('a deleted call leaves every list and loses its words, and a work item made from it keeps its origin', async () => {
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await computer(pool, account.id)
  await pool.query(`INSERT INTO repository (id, device_id, name, path, default_branch) VALUES ('repo_delete_call', 'dev_calls_test', 'r', '/tmp/r', 'main') ON CONFLICT (id) DO NOTHING`)
  const { body: { id: projectId } } = await call('projects', 'POST', { name: 'Deleting' })
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Call to delete', projectId, startsAt: hour(2) })
  await call(`discoveries/${id}/notes`, 'POST', { title: 'T', body: 'The refund needs a receipt.\n\nThe window is fourteen days.' })
  const passages = (await call(`discoveries/${id}`)).body.sources[0].passages
  await call(`discoveries/${id}/candidates`, 'POST', { kind: 'requirement', body: 'A refund needs a receipt', passages: [passages[0].id] })
  await call(`discoveries/${id}/candidates`, 'POST', { kind: 'question', body: 'Which window?', passages: [passages[1].id] })
  assert.equal((await call(`proposals?project=${projectId}`)).body.total, 2)
  // One line was turned into a work item before the call is deleted.
  const [kept] = (await call(`discoveries/${id}`)).body.candidates
  await pool.query(`INSERT INTO work_item (id, account_id, repository_id, kind, title, state) VALUES ('item_delete_call', $1, 'repo_delete_call', 'feature', 'Receipts', 'draft')`, [account.id])
  await pool.query(`UPDATE candidate SET status = 'approved', work_item_id = 'item_delete_call' WHERE id = $1`, [kept.id])

  const removed = await call(`discoveries/${id}`, 'DELETE')
  assert.equal(removed.status, 200)
  assert.ok(!(await spaces()).some(s => s.id === id))
  assert.equal((await call(`discoveries/${id}`)).status, 404)
  assert.equal((await call(`discoveries/${id}`, 'PATCH', { title: 'Back' })).status, 404)
  assert.equal((await call(`discoveries/${id}`, 'DELETE')).status, 404, 'it is not deleted twice')
  assert.equal((await call(`discoveries/${id}/notes`, 'POST', { title: 'T', body: 'More words.' })).status, 404)
  assert.equal((await call(`proposals?project=${projectId}`)).body.total, 0)

  assert.equal((await pool.query('SELECT count(*)::int AS n FROM passage p JOIN source s ON s.id = p.source_id WHERE s.discovery_id = $1', [id])).rows[0].n, 0,
    'no word of the call is kept')
  // The line that became a work item stays, with no quotation, so that the item still says where it came from.
  const left = (await pool.query('SELECT body, citations FROM candidate WHERE discovery_id = $1', [id])).rows
  assert.deepEqual(left.map(c => [c.body, c.citations]), [['A refund needs a receipt', []]])
  const { originOf } = await import('../server/discovery.mjs')
  assert.deepEqual((await originOf(pool, 'item_delete_call', account.id)).map(o => [o.body, o.space]), [['A refund needs a receipt', 'Call to delete']])
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM source WHERE discovery_id = $1 AND revoked_at IS NULL', [id])).rows[0].n, 0)
})

test('a call with a recording that is still going is not deleted, and the computer is not told of calls that are gone', async () => {
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Live call' })
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await computer(pool, account.id)
  await pool.query(
    `INSERT INTO recording (id, account_id, device_id, discovery_id, title, origin, state, deadline)
     VALUES ('rec_livecall0001', $1, 'dev_calls_test', $2, 'live', 'call', 'recording', now() + interval '1 day')`, [account.id, id])
  const refused = await call(`discoveries/${id}`, 'DELETE')
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /Stop it first/)

  await pool.query(`UPDATE recording SET state = 'queued' WHERE id = 'rec_livecall0001'`)
  assert.equal((await call(`discoveries/${id}`, 'DELETE')).status, 200)
  assert.ok(!(await deviceSpaces(pool, 'dev_calls_test')).spaces.some(s => s.id === id))
  const { reportRecording, storeTranscript } = await import('../server/discovery.mjs')
  const report = { id: 'rec_livecall0001', spaceId: id, title: 'live', origin: 'call', state: 'transcribing', erasure: 'pending', deadline: hour(5) }
  await assert.rejects(reportRecording(pool, 'dev_calls_test', report), error => error.status === 404)
  await assert.rejects(storeTranscript(pool, 'dev_calls_test', 'rec_livecall0001', { segments: [{ text: 'late words' }] }), error => error.status === 404)
})

test('another account cannot delete a call', async () => {
  const { body: { id } } = await call('discoveries', 'POST', { title: 'Not Eve’s' })
  const invitation = (await call('invitations', 'POST')).body.code
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Eve', email: 'eve-delete@example.test', password: 'eve-password-1', invitation }
  })
  const eve = registered.headers.get('set-cookie').split(';')[0]
  assert.equal((await service.call(`/api/discoveries/${id}`, { method: 'DELETE', cookie: eve })).status, 404)
  assert.equal((await spaceOf(id)).title, 'Not Eve’s')
})
