// Speaking to agents. The browser sends the sound in small pieces while the owner talks, so a phrase can be as long
// as it needs to be. The chosen computer takes the pieces, turns them into text and sends the text back. The sound
// is removed from here as soon as the computer has taken it, and whatever is left is removed after an hour.
import { newId } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

export const CHUNK_LIMIT = 1024 * 1024
// What the computer has not yet taken. Far more than a few minutes of speech, far less than the database.
const PENDING_LIMIT = 64 * 1024 * 1024
const MIMES = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav)(;.*)?$/
const KEPT_MINUTES = 60
const TEXT_MINUTES = 15

const sweep = pool => pool.query(
  `DELETE FROM voice_session WHERE created_at < now() - make_interval(mins => $1)
     OR (state IN ('done','failed') AND updated_at < now() - make_interval(mins => $2))`, [KEPT_MINUTES, TEXT_MINUTES])

async function owned (pool, accountId, id) {
  const { rows: [session] } = await pool.query(
    'SELECT id, device_id, state, received, total, text, error FROM voice_session WHERE id = $1 AND account_id = $2', [id, accountId])
  if (!session) throw new HttpError(404, 'Unknown recording')
  return session
}

/** The owner starts speaking to a computer. */
export async function open (pool, accountId, deviceId, { mime } = {}) {
  if (typeof mime !== 'string' || !MIMES.test(mime)) throw new HttpError(400, 'The recording must be audio')
  const { rows: [device] } = await pool.query(
    `SELECT stats->'voice' AS voice, coalesce(connected_until > now(), false) AS online FROM device
     WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL`, [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Unknown computer')
  if (!device.online) throw new HttpError(409, 'This computer is offline, so it cannot listen')
  if (device.voice && device.voice.ready === false) {
    throw new HttpError(409, `This computer cannot turn speech into text: ${device.voice.why || 'no speech model'}`)
  }
  await sweep(pool)
  const id = newId('vox')
  return transaction(pool, async db => {
    await db.query('INSERT INTO voice_session (id, account_id, device_id, mime) VALUES ($1,$2,$3,$4)',
      [id, accountId, deviceId, mime.slice(0, 100)])
    await record(db, { owner: accountId, by: person(accountId), subject: 'voice', id, action: 'open', detail: { deviceId } })
    return { id }
  })
}

/** One piece of sound. The browser sends them in order, so a piece is number `received`, or one repeated. */
export async function addChunk (pool, accountId, id, n, bytes) {
  const session = await owned(pool, accountId, id)
  if (session.state !== 'recording') throw new HttpError(409, 'This recording has ended')
  if (!Number.isInteger(n) || n < 0 || n > session.received) throw new HttpError(400, 'Pieces of sound must come in order')
  if (!bytes.length) throw new HttpError(400, 'Empty sound')
  const { rows: [{ pending }] } = await pool.query(
    'SELECT coalesce(sum(length(data)), 0)::bigint AS pending FROM voice_chunk WHERE session_id = $1', [id])
  if (Number(pending) + bytes.length > PENDING_LIMIT) throw new HttpError(429, 'The computer is not keeping up with the recording')
  await pool.query(
    `INSERT INTO voice_chunk (session_id, n, data) VALUES ($1,$2,$3) ON CONFLICT (session_id, n) DO NOTHING`, [id, n, bytes])
  await pool.query(
    `UPDATE voice_session SET received = greatest(received, $2), updated_at = now() WHERE id = $1`, [id, n + 1])
}

/** The owner has stopped. `total` is how many pieces were sent. */
export async function end (pool, accountId, id, { total } = {}) {
  if (!Number.isInteger(total) || total < 1) throw new HttpError(400, 'Nothing was recorded')
  return transaction(pool, async db => {
    const session = await owned(db, accountId, id)
    if (total !== session.received) throw new HttpError(409, `${session.received} of ${total} pieces arrived`)
    const done = await db.query(`UPDATE voice_session SET state = 'ended', total = $2, updated_at = now() WHERE id = $1 AND state = 'recording'`, [id, total])
    if (done.rowCount) {
      await record(db, { owner: accountId, by: person(accountId), subject: 'voice', id, action: 'end', detail: { total } })
    }
    return { state: 'ended' }
  })
}

export async function status (pool, accountId, id) {
  const { state, text, error } = await owned(pool, accountId, id)
  return { state: state === 'recording' ? 'recording' : state === 'ended' ? 'transcribing' : state, text: text ?? undefined, error: error ?? undefined }
}

/** The owner gave up. Everything of it goes. */
export async function discard (pool, accountId, id) {
  return transaction(pool, async db => {
    const done = await db.query('DELETE FROM voice_session WHERE id = $1 AND account_id = $2', [id, accountId])
    if (done.rowCount) {
      await record(db, { owner: accountId, by: person(accountId), subject: 'voice', id, action: 'discard' })
    }
    return {}
  })
}

/** What a computer should be working on. */
export async function pending (pool, deviceId) {
  const { rows } = await pool.query(
    `SELECT id, mime, state, received, total FROM voice_session WHERE device_id = $1 AND state IN ('recording','ended') ORDER BY created_at`,
    [deviceId])
  return { sessions: rows.map(r => ({ id: r.id, mime: r.mime, ended: r.state === 'ended', received: r.received, total: r.total })) }
}

/** Pieces from number `from` on, as many as fit in one answer. */
export async function chunks (pool, deviceId, id, from) {
  const { rows } = await pool.query(
    `SELECT c.n, c.data FROM voice_chunk c JOIN voice_session s ON s.id = c.session_id
     WHERE s.id = $1 AND s.device_id = $2 AND c.n >= $3 ORDER BY c.n LIMIT 40`, [id, deviceId, Math.max(0, Number(from) || 0)])
  const out = []
  let size = 0
  for (const row of rows) {
    size += row.data.length
    if (out.length && size > 1.5 * 1024 * 1024) break
    out.push({ n: row.n, data: row.data.toString('base64') })
  }
  return { chunks: out }
}

/** The computer has stored everything before `through`. */
export async function acknowledge (pool, deviceId, id, { through } = {}) {
  if (!Number.isInteger(through) || through < 0) throw new HttpError(400, 'Say how far the sound was taken')
  await pool.query(
    `DELETE FROM voice_chunk c USING voice_session s WHERE c.session_id = s.id AND s.id = $1 AND s.device_id = $2 AND c.n < $3`,
    [id, deviceId, through])
  return {}
}

/** The computer is done: text, or why not. Either way no sound is left here. */
export async function finish (pool, deviceId, id, { text, error } = {}) {
  const heard = typeof text === 'string' ? text.trim().slice(0, 200000) : ''
  const failed = !heard
  const reason = failed ? String(error || 'No speech was found').slice(0, 300) : null
  const done = await pool.query(
    `UPDATE voice_session SET state = $3, text = $4, error = $5, updated_at = now()
     WHERE id = $1 AND device_id = $2 AND state IN ('recording','ended')`,
    [id, deviceId, failed ? 'failed' : 'done', heard || null, reason])
  await pool.query('DELETE FROM voice_chunk WHERE session_id = $1', [id])
  return { ok: done.rowCount > 0 }
}
