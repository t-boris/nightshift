// The assistant of a call: an agent conversation started for one call. It is given the words of the call as they are
// heard, and the lines the owner types on the call page. What it writes into the folder of the call is kept with the
// call and can be shared by a link the owner makes.
import { randomBytes } from 'node:crypto'
import { extensionOf, FILE_LIMIT, FILE_NAME, FILES_MAX, MIME } from '../shared/call-files.mjs'
import { newId, sha256 } from '../shared/protocol.mjs'
import { person, record, system } from './activity.mjs'
import { deliver, talk } from './computers.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { queueAttempt } from './tasks.mjs'

const HEARD_LIMIT = 6000
const ENDED_LIMIT = 60000

/** How often what is heard goes to an assistant that is not busy. A busy one is told at once. */
const heardSeconds = () => Number(process.env.NIGHTSHIFT_CALL_HEARD_SECONDS) || 20
const REACHABLE = `d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false) AND NOT d.paused AND d.accepting_work`

const START = 'You are the assistant of this call. The words of the call are sent to you as they are heard. ' +
  'Do nothing until the owner asks you for something or something in the call clearly needs your work.'

const clock = ms => {
  const s = Math.floor(Number(ms ?? 0) / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The call the assistant works for. */
async function ownCall (db, accountId, id) {
  const { rows: [call] } = await db.query(
    'SELECT id, title, project_id FROM discovery WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [String(id ?? ''), accountId])
  if (!call) throw new HttpError(404, 'Unknown call')
  return call
}

/** The live assistant of a call, and what the page needs to show of it. */
export async function assistantOf (db, accountId, discoveryId) {
  const { rows: [found] } = await db.query(
    `SELECT t.id AS task_id, t.status, t.agent, t.number, d.id AS device_id, d.name AS computer, coalesce(c.listening, true) AS listening
     FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
     LEFT JOIN call_assistant c ON c.task_id = t.id
     WHERE t.account_id = $1 AND t.mode = 'concierge' AND t.data->'call'->>'id' = $2 AND NOT (t.data @> '{"dismissed": true}')
     ORDER BY t.number DESC LIMIT 1`, [accountId, discoveryId])
  return found ?? null
}

/** What the call page shows beside the transcript: the assistant and the files. */
export async function overview (pool, accountId, discoveryId) {
  const assistant = await assistantOf(pool, accountId, discoveryId)
  const { rows: files } = await pool.query(
    `SELECT f.id, f.name, f.mime, f.size, f.updated_at,
            coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'expiresAt', s.expires_at) ORDER BY s.created_at)
                      FROM call_share s WHERE s.file_id = f.id AND s.revoked_at IS NULL AND s.expires_at > now()), '[]'::jsonb) AS shares
     FROM call_file f WHERE f.discovery_id = $1 ORDER BY f.updated_at DESC, f.name`, [discoveryId])
  return { assistant, files }
}

/** The owner starts the assistant of a call, or writes to the one it has. */
export async function say (pool, accountId, discoveryId, requestKey, input) {
  const call = await ownCall(pool, accountId, discoveryId)
  const text = typeof input?.text === 'string' ? input.text.trim() : ''
  const existing = await assistantOf(pool, accountId, call.id)
  if (existing) {
    if (!text) throw new HttpError(400, 'Write what the assistant should do')
    return talk(pool, accountId, existing.device_id, requestKey, { task: existing.task_id, text })
  }
  // A call is assisted on the computer that records it, or on the one the owner names.
  let deviceId = input?.computerId
  if (!deviceId) {
    const { rows: [recorded] } = await pool.query(
      `SELECT r.device_id FROM recording r JOIN device d ON d.id = r.device_id
       WHERE r.discovery_id = $1 AND d.revoked_at IS NULL ORDER BY r.created_at DESC LIMIT 1`, [call.id])
    deviceId = recorded?.device_id
  }
  if (!deviceId) {
    const { rows: [any] } = await pool.query(
      `SELECT d.id FROM device d WHERE d.account_id = $1 AND d.revoked_at IS NULL
       ORDER BY coalesce(d.connected_until > now(), false) DESC, d.connected_until DESC NULLS LAST LIMIT 1`, [accountId])
    deviceId = any?.id
  }
  if (!deviceId) throw new HttpError(409, 'No computer is connected to run the assistant on')
  const started = await talk(pool, accountId, deviceId, requestKey, {
    fresh: true, text: text || START, call: { id: call.id }, ...(input?.agent ? { agent: input.agent } : {}),
    ...(input?.model ? { model: input.model } : {}), ...(input?.permission ? { permission: input.permission } : {})
  })
  await pool.query('INSERT INTO call_assistant (task_id, discovery_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [started.id, call.id])
  return started
}

/** The owner stops, or resumes, the call going to the assistant. */
export async function listen (pool, accountId, discoveryId, on) {
  return transaction(pool, async db => {
    const found = await assistantOf(db, accountId, discoveryId)
    if (!found) throw new HttpError(404, 'This call has no assistant')
    await db.query(
      `INSERT INTO call_assistant (task_id, discovery_id, listening) VALUES ($1,$2,$3)
       ON CONFLICT (task_id) DO UPDATE SET listening = excluded.listening`, [found.task_id, discoveryId, Boolean(on)])
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id: discoveryId, action: 'assistant_listening', detail: { listening: Boolean(on) } })
    return { listening: Boolean(on) }
  })
}

/** What was said since the assistant was last told, in the words of a transcript. */
const lines = rows => rows.map(r => `[${clock(r.start_ms)}] ${r.speaker ? `${r.speaker}: ` : ''}${r.body}`).join('\n')

/** Hand a message to the assistant now (when it is working) or as its next turn (when it is idle). */
async function tell (db, task, text, key) {
  if (task.status === 'running') {
    await deliver(db, task.id, text)
    return true
  }
  if (task.status === 'succeeded') {
    await queueAttempt(db, task, { requestKey: key, body: text, mode: 'concierge', data: task.data, by: system('call_assistant') })
    return true
  }
  return false
}

const END_NOTE = 'The call has ended. Its whole transcript follows. Write a summary of it as a file named summary.html in your ' +
  'current directory (one page, plain HTML, no network): what was decided, what is still open, and who promised what. ' +
  'Then say in one line that it is ready.'

/** One step of the tick: tell each assistant what its call said since, and that the call ended. */
async function tellAssistants (pool) {
  await pool.query(
    `INSERT INTO call_assistant (task_id, discovery_id)
     SELECT t.id, (t.data->'call'->>'id') FROM task t JOIN discovery d ON d.id = t.data->'call'->>'id'
     WHERE t.mode = 'concierge' AND t.data ? 'call' AND d.removed_at IS NULL ON CONFLICT DO NOTHING`)
  const { rows } = await pool.query(
    `SELECT c.task_id, c.discovery_id, r.device_id FROM call_assistant c JOIN task t ON t.id = c.task_id
     JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id JOIN discovery x ON x.id = c.discovery_id
     WHERE c.listening AND x.removed_at IS NULL AND t.status IN ('running', 'succeeded') AND NOT (t.data @> '{"dismissed": true}') AND ${REACHABLE}`)
  for (const { task_id: taskId, discovery_id: discoveryId, device_id: deviceId } of rows) {
    await transaction(pool, async db => {
      // The computer first, then the task: the order of every writer to a conversation.
      await db.query('SELECT id FROM device WHERE id = $1 FOR UPDATE', [deviceId])
      const { rows: [task] } = await db.query(`SELECT * FROM task WHERE id = $1 AND status IN ('running', 'succeeded') FOR UPDATE`, [taskId])
      const { rows: [state] } = await db.query('SELECT * FROM call_assistant WHERE task_id = $1 FOR UPDATE', [taskId])
      if (!task || !state?.listening) return
      const { rows: [call] } = await db.query(
        `SELECT (SELECT bool_or(state = 'recording') FROM recording WHERE discovery_id = $1) AS going FROM discovery WHERE id = $1`, [discoveryId])
      if (call?.going) {
        const idle = task.status === 'succeeded'
        const wait = idle ? heardSeconds() : Math.max(2, heardSeconds() / 4)
        const { rows: [{ late }] } = await db.query(
          `SELECT coalesce(now() - $1::timestamptz > make_interval(secs => $2), true) AS late`, [state.heard_at, wait])
        if (!late) return
        const { rows: heard } = await db.query(
          `SELECT l.id, l.speaker, l.start_ms::float AS start_ms, l.body FROM live_segment l JOIN recording r ON r.id = l.recording_id
           WHERE r.discovery_id = $1 AND l.id > $2 ORDER BY l.id LIMIT 200`, [discoveryId, state.heard_cursor])
        if (!heard.length) return
        let text = lines(heard)
        if (text.length > HEARD_LIMIT) text = `${text.slice(0, HEARD_LIMIT)}\n(more was said; it is cut here)`
        if (await tell(db, task, `Heard in the call just now:\n${text}`, `heard_${taskId}_${heard.at(-1).id}`)) {
          await db.query('UPDATE call_assistant SET heard_cursor = $2, heard_at = now() WHERE task_id = $1', [taskId, heard.at(-1).id])
        }
        return
      }
      if (state.ended_told) return
      // The call is over and its transcript has arrived: the assistant is told once, and writes the summary.
      const { rows: passages } = await db.query(
        `SELECT p.speaker, p.start_ms::float AS start_ms, p.body FROM passage p JOIN source s ON s.id = p.source_id
         WHERE s.discovery_id = $1 AND s.revoked_at IS NULL ORDER BY s.created_at, p.position`, [discoveryId])
      if (!passages.length) return
      let transcript = lines(passages)
      if (transcript.length > ENDED_LIMIT) transcript = `${transcript.slice(0, ENDED_LIMIT)}\n(the rest of the transcript is cut here)`
      if (await tell(db, task, `${END_NOTE}\n\n${transcript}`, `ended_${taskId}`)) {
        await db.query('UPDATE call_assistant SET ended_told = true, heard_at = now() WHERE task_id = $1', [taskId])
      }
    }).catch(error => console.error(`Call assistant: ${error.message}`))
  }
}

export async function tickCalls (pool) {
  await tellAssistants(pool).catch(error => console.error(`Call assistants: ${error.message}`))
}

// ---- Files ----

/** The computer sends a file the assistant wrote. Only the computer the assistant works on may. */
export async function storeFile (pool, deviceId, discoveryId, input) {
  const name = typeof input?.name === 'string' ? input.name.normalize('NFC') : ''
  const mime = MIME[extensionOf(name)]
  if (!FILE_NAME.test(name) || !name.includes('.') || !mime) throw new HttpError(400, 'This kind of file is not kept')
  const body = Buffer.from(String(input?.base64 ?? ''), 'base64')
  if (!body.length || body.length > FILE_LIMIT) throw new HttpError(400, 'A file is kept when it is between 1 byte and 1 MB')
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query('SELECT revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const { rows: [found] } = await db.query(
      `SELECT x.id FROM discovery x JOIN call_assistant c ON c.discovery_id = x.id JOIN task t ON t.id = c.task_id
       JOIN repository r ON r.id = t.repository_id
       WHERE x.id = $1 AND x.removed_at IS NULL AND r.device_id = $2 LIMIT 1 FOR UPDATE OF x`, [discoveryId, deviceId])
    if (!found) throw new HttpError(404, 'Unknown call')
    const { rows: [{ count, known }] } = await db.query(
      'SELECT count(*)::int AS count, bool_or(name = $2) AS known FROM call_file WHERE discovery_id = $1', [discoveryId, name])
    if (!known && count >= FILES_MAX) throw new HttpError(409, `A call keeps ${FILES_MAX} files at most`)
    const id = newId('file')
    const { rows: [saved] } = await db.query(
      `INSERT INTO call_file (id, discovery_id, name, mime, size, body) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (discovery_id, name) DO UPDATE SET body = excluded.body, mime = excluded.mime, size = excluded.size, updated_at = now()
       RETURNING id`, [id, discoveryId, name, mime, body.length, body])
    return { id: saved.id }
  })
}

/** A file of a call of this account, as it is served to the owner. */
export async function readFile (pool, accountId, discoveryId, fileId) {
  const { rows: [file] } = await pool.query(
    `SELECT f.name, f.mime, f.body FROM call_file f JOIN discovery d ON d.id = f.discovery_id
     WHERE f.id = $1 AND f.discovery_id = $2 AND d.account_id = $3 AND d.removed_at IS NULL`, [fileId, discoveryId, accountId])
  if (!file) throw new HttpError(404, 'Unknown file')
  return file
}

export async function removeFile (pool, accountId, discoveryId, fileId) {
  return transaction(pool, async db => {
    const { rowCount } = await db.query(
      `DELETE FROM call_file f USING discovery d WHERE f.id = $1 AND f.discovery_id = $2 AND d.id = f.discovery_id AND d.account_id = $3`,
      [fileId, discoveryId, accountId])
    if (!rowCount) throw new HttpError(404, 'Unknown file')
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id: discoveryId, action: 'file_remove', detail: { fileId } })
    return { id: fileId }
  })
}

const SHARE_DAYS = 7

/** The owner makes a link to one file. The secret is shown once; only its hash is kept. */
export async function share (pool, accountId, discoveryId, fileId, input) {
  const days = input?.days === undefined ? SHARE_DAYS : Number(input.days)
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new HttpError(400, 'A link lasts 1 to 30 days')
  return transaction(pool, async db => {
    await readFile(db, accountId, discoveryId, fileId)
    const secret = randomBytes(32).toString('base64url')
    const id = newId('shr')
    const { rows: [made] } = await db.query(
      `INSERT INTO call_share (id, file_id, token_hash, expires_at, author_account) VALUES ($1,$2,$3, now() + make_interval(days => $4), $5)
       RETURNING expires_at`, [id, fileId, sha256(secret), days, accountId])
    // Never store the link secret in activity.
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id: discoveryId, action: 'share_create', detail: { fileId, shareId: id, days } })
    return { id, path: `/s/${secret}`, expiresAt: made.expires_at }
  })
}

export async function revokeShare (pool, accountId, discoveryId, fileId, shareId) {
  return transaction(pool, async db => {
    const { rowCount } = await db.query(
      `UPDATE call_share s SET revoked_at = now() FROM call_file f JOIN discovery d ON d.id = f.discovery_id
       WHERE s.id = $1 AND s.file_id = f.id AND f.id = $2 AND f.discovery_id = $3 AND d.account_id = $4 AND s.revoked_at IS NULL`,
      [shareId, fileId, discoveryId, accountId])
    if (!rowCount) throw new HttpError(404, 'Unknown link')
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id: discoveryId, action: 'share_revoke', detail: { fileId, shareId } })
    return { id: shareId }
  })
}

/** What a link shows. Anyone with the secret reads it, until it ends or is revoked, or the call is deleted. */
export async function readShared (pool, secret) {
  if (typeof secret !== 'string' || !/^[\w-]{20,100}$/.test(secret)) throw new HttpError(404, 'This link does not work')
  const { rows: [file] } = await pool.query(
    `SELECT f.name, f.mime, f.body FROM call_share s JOIN call_file f ON f.id = s.file_id JOIN discovery d ON d.id = f.discovery_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND d.removed_at IS NULL`, [sha256(secret)])
  if (!file) throw new HttpError(404, 'This link does not work')
  return file
}
