// Speaking to agents: the browser sends sound in pieces, the chosen computer turns it into text, nothing stays behind.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { createDatabase, Executor, root, Service, until } from './helpers.mjs'

let service, executor, deviceId, bin, databaseUrl, db

before(async () => {
  databaseUrl = await createDatabase('ns_voice')
  service = new Service(databaseUrl)
  await service.start()
  await service.signIn()
  db = new pg.Client({ connectionString: databaseUrl })
  await db.connect()
  executor = new Executor()
  bin = mkdtempSync(join(tmpdir(), 'ns-voice-'))
  for (const name of ['ffmpeg', 'whisper-cli', 'capture']) symlinkSync(join(root, 'test/fake-media.mjs'), join(bin, name))
  writeFileSync(join(bin, 'model.bin'), 'model')
  Object.assign(executor.env, {
    NIGHTSHIFT_FFMPEG_BIN: join(bin, 'ffmpeg'),
    NIGHTSHIFT_WHISPER_BIN: join(bin, 'whisper-cli'),
    NIGHTSHIFT_CAPTURE_BIN: join(bin, 'capture'),
    NIGHTSHIFT_WHISPER_MODEL: join(bin, 'model.bin'),
    NIGHTSHIFT_STATS_MS: '300',
    NIGHTSHIFT_CONCIERGE: 'off'
  })
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  deviceId = (await service.overview()).devices[0].id
  executor.start()
})

after(async () => {
  await executor.stop()
  await db.end()
  await service.stop()
  executor.remove()
  rmSync(bin, { recursive: true, force: true })
})

const MIME = 'audio/webm;codecs=opus'
const open = (mime = MIME) => service.call(`/api/computers/${deviceId}/voice`, { method: 'POST', body: { mime } })
const piece = (id, n, text, cookie = service.cookie) => fetch(`${service.url}/api/voice/${id}/chunks/${n}`,
  { method: 'PUT', headers: { cookie, 'content-type': 'audio/webm' }, body: Buffer.from(text) })
const status = async id => (await service.call(`/api/voice/${id}`)).body
const heard = id => until(async () => {
  const s = await status(id)
  return ['done', 'failed'].includes(s.state) && s
}, 'the text', 30000)
const rows = async table => Number((await db.query(`SELECT count(*) FROM ${table}`)).rows[0].count)

test('a computer says whether it can listen, once it has measured itself', async () => {
  const device = await until(async () => {
    const [d] = (await service.overview()).devices
    return d.online && d.stats?.voice?.ready && d
  }, 'a computer that can listen', 30000)
  assert.equal(device.stats.voice.ready, true)
})

test('speech in many pieces becomes one text, and no sound is left behind', async () => {
  const opened = await open()
  assert.equal(opened.status, 201, JSON.stringify(opened.body))
  const { id } = opened.body
  assert.equal((await piece(id, 0, 'we need export to CSV\n')).status, 200)
  // A repeated piece, as after a lost answer, changes nothing.
  assert.equal((await piece(id, 0, 'we need export to CSV\n')).status, 200)
  assert.equal((await piece(id, 1, 'the export must not include emails\n')).status, 200)
  assert.equal((await status(id)).state, 'recording')
  const ended = await service.call(`/api/voice/${id}/end`, { method: 'POST', body: { total: 2 } })
  assert.equal(ended.status, 200, JSON.stringify(ended.body))
  const result = await heard(id)
  assert.equal(result.state, 'done', JSON.stringify(result))
  assert.equal(result.text, 'we need export to CSV the export must not include emails')
  assert.equal(await rows('voice_chunk'), 0)
  const here = join(executor.home, 'voice')
  await until(async () => !existsSync(here) || readdirSync(here).length === 0, 'the computer to erase the sound', 20000)
  // The same path again after being told: nothing was kept.
  assert.equal(await rows('voice_chunk'), 0)
})

test('a recording of silence is reported, not turned into an empty message', async () => {
  const { id } = (await open()).body
  await piece(id, 0, '[BLANK_AUDIO]\n')
  await service.call(`/api/voice/${id}/end`, { method: 'POST', body: { total: 1 } })
  const result = await heard(id)
  assert.equal(result.state, 'failed')
  assert.match(result.error, /No speech/)
  assert.equal(await rows('voice_chunk'), 0)
})

test('a recording that is not sound is reported with the reason', async () => {
  const { id } = (await open()).body
  await piece(id, 0, 'NOT SOUND at all\n')
  await service.call(`/api/voice/${id}/end`, { method: 'POST', body: { total: 1 } })
  const result = await heard(id)
  assert.equal(result.state, 'failed')
  assert.match(result.error, /Invalid data/)
})

test('pieces must come in order, and the end must agree with what arrived', async () => {
  const { id } = (await open()).body
  assert.equal((await piece(id, 3, 'late\n')).status, 400)
  assert.equal((await piece(id, 0, '')).status, 400)
  await piece(id, 0, 'one\n')
  assert.equal((await service.call(`/api/voice/${id}/end`, { method: 'POST', body: { total: 2 } })).status, 409)
  assert.equal((await service.call(`/api/voice/${id}/end`, { method: 'POST', body: {} })).status, 400)
  assert.equal((await service.call(`/api/voice/${id}/end`, { method: 'POST', body: { total: 1 } })).status, 200)
  // Nothing can be added to what has ended.
  assert.equal((await piece(id, 1, 'more\n')).status, 409)
  await heard(id)
})

test('a piece that is too large is refused', async () => {
  const { id } = (await open()).body
  const big = await fetch(`${service.url}/api/voice/${id}/chunks/0`,
    { method: 'PUT', headers: { cookie: service.cookie, 'content-type': 'audio/webm' }, body: Buffer.alloc(1024 * 1024 + 1) })
  assert.equal(big.status, 413)
  await service.call(`/api/voice/${id}`, { method: 'DELETE' })
})

test('what is given up is erased on the service and on the computer', async () => {
  const { id } = (await open()).body
  await piece(id, 0, 'never mind\n')
  assert.equal((await service.call(`/api/voice/${id}`, { method: 'DELETE' })).status, 200)
  assert.equal((await service.call(`/api/voice/${id}`)).status, 404)
  assert.equal(await rows('voice_chunk'), 0)
  const here = join(executor.home, 'voice')
  await until(async () => !existsSync(join(here, id)), `the computer to forget it\n${executor.output.slice(-1500)}`, 20000)
})

test('only audio is accepted, and only for a computer of this account', async () => {
  assert.equal((await open('text/html')).status, 400)
  assert.equal((await service.call('/api/computers/dev_nothing/voice', { method: 'POST', body: { mime: MIME } })).status, 404)
  assert.equal((await service.call('/api/voice/vox_nothing')).status, 404)
  const { id } = (await open()).body
  assert.equal((await service.call(`/api/voice/${id}`, { cookie: '' })).status, 401)
  assert.equal((await piece(id, 0, 'x\n', '')).status, 401)
  await service.call(`/api/voice/${id}`, { method: 'DELETE' })
})

test('old recordings and old text are swept away', async () => {
  const { id: sound } = (await open()).body
  await piece(sound, 0, 'old\n')
  await db.query(`UPDATE voice_session SET created_at = now() - interval '2 hours' WHERE id = $1`, [sound])
  const { id: text } = (await open()).body
  await db.query(`UPDATE voice_session SET state = 'done', text = 'hello', updated_at = now() - interval '20 minutes' WHERE id = $1`, [text])
  await open()
  assert.equal((await service.call(`/api/voice/${sound}`)).status, 404)
  assert.equal((await service.call(`/api/voice/${text}`)).status, 404)
  assert.equal(await rows('voice_chunk'), 0)
})

test('a computer that cannot turn speech into text says so before anyone speaks to it', async () => {
  await db.query(`UPDATE device SET stats = jsonb_set(stats, '{voice}', '{"ready": false, "why": "ffmpeg is not installed"}')`)
  const refused = await open()
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /ffmpeg is not installed/)
})

test('an offline computer cannot listen', async () => {
  await db.query(`UPDATE device SET connected_until = now() - interval '1 minute'`)
  const refused = await open()
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /offline/)
})

test('dictating at the computer gives the words back, sends nothing anywhere and leaves nothing behind', async () => {
  const state = async () => JSON.parse((await executor.cli('dictate', 'state')).output)
  assert.equal((await executor.cli('dictate', 'stop')).code, 1, 'nothing to stop')
  const start = await executor.cli('dictate', 'start')
  assert.equal(start.code, 0, start.output)
  assert.deepEqual(await state(), { listening: true })
  assert.equal((await executor.cli('dictate', 'start')).code, 1, 'one microphone, one dictation')
  const stop = await executor.cli('dictate', 'stop')
  assert.equal(stop.code, 0, stop.output)
  assert.equal(stop.output.trim(), 'we need export to CSV')
  assert.deepEqual(await state(), { listening: false })
  assert.ok(!existsSync(join(executor.home, 'dictation')), 'the sound is erased')
  // It was never a recording: nothing was queued for the site.
  assert.ok(!existsSync(join(executor.home, 'recordings')) || readdirSync(join(executor.home, 'recordings')).length === 0)
})

test('a microphone that is not allowed says why, and nothing is left listening', async () => {
  executor.env.NIGHTSHIFT_FAKE_CAPTURE_REFUSE = '1'
  const refused = await executor.cli('dictate', 'start')
  delete executor.env.NIGHTSHIFT_FAKE_CAPTURE_REFUSE
  assert.equal(refused.code, 1)
  assert.match(refused.output, /needs permission/)
  assert.deepEqual(JSON.parse((await executor.cli('dictate', 'state')).output), { listening: false })
  assert.ok(!existsSync(join(executor.home, 'dictation')))
})

// A recording given up while the computer was not connected, or kept from before a restart, is never mentioned by the
// service again: the list of sessions is empty and there is no change to report. The computer has to look once it connects.
test('sound kept from before a connection is erased as soon as the computer connects', async () => {
  // Nothing is pending on the service, so that nothing about a session can nudge the computer.
  await db.query('DELETE FROM voice_session')
  await executor.stop()
  const left = join(executor.home, 'voice', 'vox_left_behind')
  mkdirSync(left, { recursive: true })
  writeFileSync(join(left, 'piece-000000'), 'never mind\n')
  executor.start()
  await until(async () => !existsSync(left), `the computer to forget what was left\n${executor.output.slice(-1500)}`, 20000)
})
