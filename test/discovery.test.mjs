// Stage four: discovery spaces, recordings that stay on the computer, and requirements proposed from them.
// Sound tools and the agent are stand-ins; the executor, the service, PostgreSQL and the files are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'

let service, executor, repository, deviceId, bin

before(async () => {
  service = new Service(await createDatabase('ns_discovery'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  bin = mkdtempSync(join(tmpdir(), 'ns-media-'))
  for (const name of ['ffmpeg', 'whisper-cli', 'capture']) symlinkSync(join(root, 'test/fake-media.mjs'), join(bin, name))
  writeFileSync(join(bin, 'model.bin'), 'model')
  Object.assign(executor.env, {
    NIGHTSHIFT_CLAUDE_BIN: join(root, 'test/fake-claude.mjs'),
    NIGHTSHIFT_FFMPEG_BIN: join(bin, 'ffmpeg'),
    NIGHTSHIFT_WHISPER_BIN: join(bin, 'whisper-cli'),
    NIGHTSHIFT_CAPTURE_BIN: join(bin, 'capture'),
    NIGHTSHIFT_WHISPER_MODEL: join(bin, 'model.bin'),
    NIGHTSHIFT_RECORDING_MS: '200'
  })
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  await executor.cli('repo', 'add', repository.directory)
  const checked = await executor.cli('agent', 'check', 'claude')
  assert.equal(checked.code, 0, checked.output)
  deviceId = (await service.overview()).devices[0].id
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  repository.remove()
  rmSync(bin, { recursive: true, force: true })
})

const post = async (path, body = {}) => (await service.call(`/api/${path}`, { method: 'POST', body })).body
const patch = async (path, body) => (await service.call(`/api/${path}`, { method: 'PATCH', body })).body
const get = async path => (await service.call(`/api/${path}`)).body
const space = async id => get(`discoveries/${id}`)
const file = (name, text) => {
  writeFileSync(join(bin, name), text)
  return join(bin, name)
}
const recordings = async () => JSON.parse((await executor.cli('record', 'list', '--json')).output)
const media = id => join(executor.home, 'recordings', id, 'media')

test('a file waits for the computer, is transcribed there, removed and only its text arrives', async () => {
  const { id } = await post('discoveries', { title: 'Export' })
  const source = file('interview.wav', 'the export must include emails\nbut the export must not include emails\n')
  assert.match((await executor.cli('record', 'add', file('notes.txt', 'x'), '--space', 'Export')).output, /Not an audio or video file/)
  assert.match((await executor.cli('record', 'add', file('fake.mp3', 'NOT SOUND'), '--space', 'Export')).output, /no readable audio/)
  const added = await executor.cli('record', 'add', source, '--space', 'Export')
  assert.match(added.output, /It waits/)
  const [waiting] = await recordings()
  assert.equal(waiting.state, 'queued')
  assert.ok(existsSync(media(waiting.id)))
  assert.equal((await space(id)).recordings[0].state, 'queued', 'the site shows that it waits')

  executor.start()
  const done = await until(async () => {
    const found = await space(id)
    return found.recordings[0]?.erasure === 'verified' && found
  }, 'transcription and removal')
  assert.equal(done.recordings[0].state, 'transcribed')
  assert.deepEqual(done.sources[0].passages.map(p => [p.start_ms, p.body]),
    [[0, 'the export must include emails'], [4000, 'but the export must not include emails']])
  assert.ok(!existsSync(media(waiting.id)), 'no copy is left')
  assert.ok(existsSync(source), 'the file of the owner is not managed')
})

test('a reading proposes cited lines once, and a corrected passage marks them stale', async () => {
  const [{ id }] = (await get('discoveries')).spaces
  let found = await space(id)
  const sourceId = found.sources[0].id
  await until(async () => (await service.overview()).devices[0].agents?.some(a => a.id === 'claude' && a.available), 'claude')
  const first = await post(`sources/${sourceId}/analyses`, { agent: 'claude', deviceId })
  found = await until(async () => {
    const s = await space(id)
    return s.analyses[0].state === 'done' && s.candidates.length > 0 && s
  }, 'the reading')
  assert.deepEqual(found.candidates.map(c => c.kind), ['requirement', 'requirement', 'contradiction'])
  assert.equal(found.candidates[2].citations.length, 2)
  const repeated = await post(`sources/${sourceId}/analyses`, { agent: 'claude', deviceId })
  assert.deepEqual([repeated.id, repeated.existing], [first.id, true])
  const usage = await get('usage?group=project')
  assert.equal(usage.totals.find(t => t.key === 'Discovery: Export').attempts, 1)

  await patch(`passages/${found.sources[0].passages[1].id}`, { body: 'the export may include emails' })
  found = await space(id)
  assert.equal(found.sources[0].revision, 2)
  assert.deepEqual(found.candidates.map(c => c.stale), [false, true, true])
})

test('only approved lines become a work item, with their passages', async () => {
  const [{ id }] = (await get('discoveries')).spaces
  const found = await space(id)
  const [requirement, other] = found.candidates
  const question = await post(`discoveries/${id}/candidates`, { kind: 'question', body: 'Which regional role?' })
  await patch(`candidates/${question.id}`, { status: 'deferred' })
  await patch(`candidates/${requirement.id}`, { status: 'approved' })
  const repositoryId = (await service.overview()).repositories[0].id
  const refused = await service.call(`/api/discoveries/${id}/promote`,
    { method: 'POST', body: { repositoryId, title: 'CSV export', candidates: [requirement.id, other.id] } })
  assert.equal(refused.status, 409)
  const item = await post(`discoveries/${id}/promote`, { repositoryId, title: 'CSV export', candidates: [requirement.id] })
  const detail = await get(`items/${item.id}`)
  assert.deepEqual(detail.criteria.map(c => c.body), [requirement.body])
  assert.equal(detail.origin[0].citations[0].quote, 'the export must include emails')
  assert.equal(detail.notes.length, 0, 'the deferred question stays behind')
})

test('a call is recorded after consent, with both sides told apart', async () => {
  const { id } = await post('discoveries', { title: 'Calls' })
  assert.match((await executor.cli('record', 'start', '--space', 'Calls', '--call')).output, /add --consent/)
  executor.env.NIGHTSHIFT_FAKE_CAPTURE_REFUSE = '1'
  const refused = await executor.cli('record', 'start', '--space', 'Calls', '--call', '--consent')
  assert.match(refused.output, /needs permission/)
  delete executor.env.NIGHTSHIFT_FAKE_CAPTURE_REFUSE
  assert.equal((await recordings()).filter(r => r.spaceId === id).length, 0)
  assert.equal((await space(id)).recordings.length, 0, 'a refused capture is not reported')

  const started = await executor.cli('record', 'start', '--space', 'Calls', '--call', '--consent')
  assert.equal(started.code, 0, started.output)
  assert.match((await executor.cli('record', 'start', '--space', 'Calls')).output, /already running/)
  await until(async () => (await space(id)).recordings[0]?.state === 'recording', 'the indicator')
  const stopped = await executor.cli('record', 'stop')
  assert.equal(stopped.code, 0, stopped.output)
  const found = await until(async () => {
    const s = await space(id)
    return s.recordings[0]?.erasure === 'verified' && s
  }, 'the call transcript')
  assert.deepEqual(found.sources[0].passages.map(p => p.speaker).sort(), ['Me', 'Others'])
  assert.equal(found.recordings[0].note, '')
})

test('the words of a call are shown while it goes on, and the transcript of the whole recording replaces them', async () => {
  const { id } = await post('discoveries', { title: 'Live words' })
  const started = await executor.cli('record', 'start', '--space', 'Live words', '--call', '--consent')
  assert.equal(started.code, 0, started.output)
  const during = await until(async () => {
    const s = await space(id)
    return s.live.length >= 3 && s
  }, 'the words of the call')
  assert.deepEqual(during.live.map(l => [l.speaker, l.start_ms, l.body]),
    [['Me', 0, 'we are live'], ['Others', 0, 'they answer'], ['Me', 10000, 'second piece']])
  assert.equal(during.sources.length, 0, 'nothing is kept as a source while the call goes on')
  assert.equal(during.recordings[0].state, 'recording')

  assert.equal((await executor.cli('record', 'stop')).code, 0)
  const done = await until(async () => {
    const s = await space(id)
    return s.recordings[0]?.erasure === 'verified' && s
  }, 'the transcript')
  assert.deepEqual(done.live, [], 'the live words are gone once the transcript is stored')
  assert.deepEqual(done.sources[0].passages.map(p => p.speaker).sort(), ['Me', 'Others'])
  const left = await service.app.pool.query('SELECT count(*)::int AS n FROM live_segment')
  assert.equal(left.rows[0].n, 0)
})

test('a computer that was told not to send words live records the call as before', async () => {
  const { id } = await post('discoveries', { title: 'Quiet call' })
  await executor.stop()
  writeFileSync(join(executor.home, 'recording-settings.json'), JSON.stringify({ live: false }))
  executor.start()
  assert.equal((await executor.cli('record', 'start', '--space', 'Quiet call', '--call', '--consent')).code, 0)
  await until(async () => (await space(id)).recordings[0]?.state === 'recording', 'the indicator')
  await new Promise(next => setTimeout(next, 2500))
  assert.deepEqual((await space(id)).live, [])
  assert.equal((await executor.cli('record', 'stop')).code, 0)
  await until(async () => (await space(id)).recordings[0]?.erasure === 'verified', 'the transcript')
  writeFileSync(join(executor.home, 'recording-settings.json'), '{}')
})

test('the deadline removes what could not be transcribed, and a failed removal stays visible', async () => {
  const { id } = await post('discoveries', { title: 'Deadlines' })
  await executor.stop()
  executor.env.NIGHTSHIFT_TEST_RETENTION_SECONDS = '6'
  await executor.cli('record', 'add', file('stuck.wav', 'HANG\n'), '--space', 'Deadlines')
  const [stuck] = (await recordings()).filter(r => r.spaceId === id)
  // A directory without write permission cannot be emptied: a removal that really fails.
  chmodSync(media(stuck.id), 0o500)
  executor.start()
  const failed = await until(async () => {
    const r = (await space(id)).recordings[0]
    return r?.erasure === 'failed' && r
  }, 'the failed removal', 30000)
  assert.equal(failed.state, 'expired')
  assert.equal(failed.deadline, new Date(stuck.deadline).toISOString())
  assert.ok(readdirSync(media(stuck.id)).length > 0)

  chmodSync(media(stuck.id), 0o700)
  await until(async () => (await space(id)).recordings[0].erasure === 'verified', 'the retried removal')
  assert.ok(!existsSync(media(stuck.id)))
  assert.equal((await space(id)).sources.length, 0)
  assert.match((await executor.cli('record', 'retry', stuck.id)).output, /Nothing to retry/)
})

test('a call that is deleted while its recording waits makes the computer erase the sound and send no text', async () => {
  await executor.stop()
  const { id } = await post('discoveries', { title: 'Doomed' })
  const added = await executor.cli('record', 'add', file('doomed.wav', 'the secret plan\n'), '--space', 'Doomed')
  assert.match(added.output, /It waits/)
  const waiting = (await recordings()).find(r => r.spaceId === id)
  assert.ok(waiting && existsSync(media(waiting.id)))
  assert.equal((await service.call(`/api/discoveries/${id}`, { method: 'DELETE' })).status, 200)

  executor.start()
  await until(async () => !existsSync(join(executor.home, 'recordings', waiting.id)), 'the sound and its record erased')
  const { rows } = await service.app.pool.query('SELECT count(*)::int AS n FROM source WHERE discovery_id = $1', [id])
  assert.equal(rows[0].n, 0, 'no text of the deleted call arrived')
})
