// Noticing a call: a computer sees a call program on its microphone, the owner is asked on the site, and only a yes
// records. The microphone listing and the sound tools are stand-ins; the executor, the service and PostgreSQL are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, root, Service, until } from './helpers.mjs'

let service, executor, bin, microphone, recorded

before(async () => {
  service = new Service(await createDatabase('ns_callnotice'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  bin = mkdtempSync(join(tmpdir(), 'ns-notice-'))
  for (const name of ['ffmpeg', 'whisper-cli', 'capture', 'micwatch']) symlinkSync(join(root, 'test/fake-media.mjs'), join(bin, name))
  writeFileSync(join(bin, 'model.bin'), 'model')
  microphone = join(bin, 'microphone.json')
  Object.assign(executor.env, {
    NIGHTSHIFT_FFMPEG_BIN: join(bin, 'ffmpeg'),
    NIGHTSHIFT_WHISPER_BIN: join(bin, 'whisper-cli'),
    NIGHTSHIFT_CAPTURE_BIN: join(bin, 'capture'),
    NIGHTSHIFT_MICWATCH_BIN: join(bin, 'micwatch'),
    NIGHTSHIFT_FAKE_MIC_FILE: microphone,
    NIGHTSHIFT_WHISPER_MODEL: join(bin, 'model.bin'),
    NIGHTSHIFT_RECORDING_MS: '200',
    NIGHTSHIFT_CALL_HOLD_MS: '500',
    NIGHTSHIFT_CALL_HOLD_OTHER_MS: '1500',
    NIGHTSHIFT_CALL_GONE_MS: '1500',
    NIGHTSHIFT_CALL_STOP_MS: '1500'
  })
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  rmSync(bin, { recursive: true, force: true })
})

const call = (path, method = 'GET', body) => service.call(`/api/${path}`, { method, body })
const asking = async () => (await call('questions')).body.calls
const hold = programs => writeFileSync(microphone, JSON.stringify({ input: programs }))
const zoom = { pid: 4242, bundle: 'us.zoom.xos', name: 'zoom.us' }

test('nothing is noticed until the owner turns it on for the computer', async () => {
  executor.start()
  hold([zoom])
  await new Promise(next => setTimeout(next, 2500))
  assert.deepEqual(await asking(), [])
  assert.match((await executor.cli('record', 'watch')).output, /off/)
})

test('a call program on the microphone is asked about once, and a no records nothing', async () => {
  assert.match((await executor.cli('record', 'watch', 'on')).output, /Nothing is recorded before you say yes/)
  const [asked] = await until(async () => {
    const found = await asking()
    return found.length === 1 && found
  }, 'the question about the call')
  assert.deepEqual(asked.apps, ['Zoom'])
  assert.equal(asked.venue, 'zoom')
  // It is one question for one call, however long the program holds the microphone.
  await new Promise(next => setTimeout(next, 1500))
  assert.equal((await asking()).length, 1)

  assert.equal((await call(`call-notices/${asked.id}/answer`, 'POST', { action: 'decline' })).body.state, 'declined')
  assert.equal((await call(`call-notices/${asked.id}/answer`, 'POST', { action: 'decline' })).status, 409)
  await new Promise(next => setTimeout(next, 1500))
  assert.deepEqual(await asking(), [], 'the same call is not asked about again')
  assert.equal((await call('discoveries')).body.spaces.length, 0, 'no call was made')
  assert.equal(existsSync(join(executor.home, 'recordings')) && (await executor.cli('record', 'list', '--json')).output.trim() !== '[]', false)
})

test('a program that is not a call, or a recording of this very computer, is not asked about', async () => {
  hold([])
  await new Promise(next => setTimeout(next, 2200))
  hold([{ pid: 7, bundle: 'com.wispr.flow', name: 'Wispr Flow' }, { pid: 8, bundle: '', name: 'nightshift-capture' }])
  await new Promise(next => setTimeout(next, 2500))
  assert.deepEqual(await asking(), [])
})

test('a yes records the call, and it ends with the call', async () => {
  hold([])
  await new Promise(next => setTimeout(next, 2200))
  hold([zoom])
  const [asked] = await until(async () => {
    const found = await asking()
    return found.length === 1 && found
  }, 'the second question')
  const other = await service.call('/api/register', { method: 'POST', cookie: '', body: { name: 'Eve', email: 'eve-notice@example.test', password: 'eve-password-1', invitation: (await call('invitations', 'POST')).body.code } })
  const eve = other.headers.get('set-cookie').split(';')[0]
  assert.equal((await service.call(`/api/call-notices/${asked.id}/answer`, { method: 'POST', body: { action: 'record' }, cookie: eve })).status, 404)
  assert.deepEqual((await service.call('/api/questions', { cookie: eve })).body.calls, [])

  const answered = (await call(`call-notices/${asked.id}/answer`, 'POST', { action: 'record' })).body
  assert.equal(answered.state, 'accepted')
  const found = await until(async () => {
    const s = (await call(`discoveries/${answered.discoveryId}`)).body
    return s.recordings[0]?.state === 'recording' && s
  }, 'the recording of the call')
  assert.equal(found.venue, 'zoom')
  assert.deepEqual(await asking(), [])

  // The call program lets go of the microphone: the recording stops by itself and its transcript arrives.
  hold([])
  const done = await until(async () => {
    const s = (await call(`discoveries/${answered.discoveryId}`)).body
    return s.recordings[0]?.erasure === 'verified' && s
  }, 'the transcript of the call', 30000)
  assert.deepEqual(done.sources[0].passages.map(p => p.speaker).sort(), ['Me', 'Others'])
  await until(async () => (await service.app.pool.query('SELECT state FROM call_notice WHERE id = $1', [asked.id])).rows[0].state === 'ended',
    'the end of the call is reported')
  recorded = asked.id
})

test('a question the owner did not answer in time is dropped', async () => {
  await service.app.pool.query(`UPDATE call_notice SET state = 'asking', noticed_at = now() - interval '2 hours', announced_at = now() WHERE id = $1`, [recorded])
  assert.deepEqual(await asking(), [])
  const old = await service.app.pool.query('SELECT state FROM call_notice WHERE id = $1', [recorded])
  assert.equal(old.rows[0].state, 'expired')
  assert.equal((await call(`call-notices/${recorded}/answer`, 'POST', { action: 'record' })).status, 409)
})

test('an answer the computer never asked for does not make it record', async () => {
  const { id } = (await call('discoveries', 'POST', { title: 'Invented' })).body
  const device = (await service.overview()).devices[0].id
  await service.app.pool.query(
    `INSERT INTO call_notice (id, account_id, device_id, apps, state, discovery_id, answered_at)
     SELECT 'call_forged1', account_id, id, ARRAY['Zoom'], 'accepted', $2, now() FROM device WHERE id = $1`, [device, id])
  await new Promise(next => setTimeout(next, 3000))
  assert.equal((await call(`discoveries/${id}`)).body.recordings.length, 0, 'nothing was recorded')
})
