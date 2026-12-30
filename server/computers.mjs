// The owner's conversations with the agents on their computers: the concierge of each computer, and a word
// into any agent that is working.
import { newId, sha256 } from '../shared/protocol.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { appendCommand, FINISHED, insertTask, queueAttempt } from './tasks.mjs'

const words = value => {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > 20000) throw new HttpError(400, 'Write a message of at most 20000 characters')
  return text
}

/** Pass a message into the running attempt of a task, inside the caller's transaction. */
async function deliver (db, taskId, text) {
  const { rows: [attempt] } = await db.query(
    `SELECT a.id, a.device_id, a.generation FROM attempt a JOIN device d ON d.id = a.device_id
     WHERE a.task_id = $1 AND a.state = 'open' AND d.revoked_at IS NULL`, [taskId])
  if (!attempt) throw new HttpError(409, 'No agent is working on this now')
  await appendCommand(db, attempt.device_id, attempt.id,
    { op: 'say', attempt: attempt.id, generation: attempt.generation, say: newId('say'), text })
}

export async function say (pool, accountId, taskId, input) {
  const text = words(input?.text)
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query('SELECT id FROM task WHERE id = $1 AND account_id = $2 FOR UPDATE',
      [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    await deliver(db, task.id, text)
    return {}
  })
}

const PERMISSIONS = ['ask', 'auto', 'full']

/** What the owner chose for this agent at launch: its model and its mode. Left out, the computer's defaults apply. */
function choices (input) {
  const model = String(input?.model ?? '').trim()
  if (model && !/^[\w.:/-]{1,80}$/.test(model)) throw new HttpError(400, 'Unknown model name')
  if (input?.permission && !PERMISSIONS.includes(input.permission)) throw new HttpError(400, 'The mode is ask, auto or full')
  const skills = input?.skills
  if (skills !== undefined && (!Array.isArray(skills) || skills.length > 30 || !skills.every(s => typeof s === 'string' && /^[\w:.-]{1,80}$/.test(s)))) {
    throw new HttpError(400, 'Skills are a list of names')
  }
  return { ...(model ? { model } : {}), ...(input?.permission ? { permission: input.permission } : {}), ...(skills?.length ? { skills: [...new Set(skills)] } : {}) }
}

/**
 * Write to the concierge of a computer. A working one hears it at once; an idle one continues the
 * conversation; `fresh` starts a new one, and `task` names the conversation to continue.
 */
export async function talk (pool, accountId, deviceId, requestKey, input) {
  const text = words(input?.text)
  const chosen = choices(input)
  return transaction(pool, async db => {
    const { rows: [desk] } = await db.query(
      `SELECT r.id, d.concierge_settings AS settings FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.id = $1 AND d.account_id = $2 AND d.revoked_at IS NULL AND r.kind = 'concierge' AND r.removed_at IS NULL
       FOR UPDATE OF r`, [deviceId, accountId])
    if (!desk) throw new HttpError(409, 'This computer offers no concierge: it is forbidden there, or NightShift there has not connected since it was updated')
    const { rows: [task] } = input?.fresh
      ? { rows: [] }
      : input?.task
        ? await db.query(`SELECT * FROM task WHERE id = $1 AND repository_id = $2 AND mode = 'concierge' AND NOT ${GONE} FOR UPDATE`,
          [String(input.task), desk.id])
        : await db.query(`SELECT * FROM task WHERE repository_id = $1 AND mode = 'concierge' AND NOT ${GONE} ORDER BY number DESC LIMIT 1 FOR UPDATE`,
          [desk.id])
    if (input?.task && !input?.fresh && !task) throw new HttpError(404, 'Unknown agent on this computer')
    // The computer's concierge, unless this message names another. Left undecided, the conversation keeps its agent.
    const agent = input?.agent || (task ? undefined : desk.settings.agent) || undefined
    // A conversation keeps the model, mode and skills it was launched with.
    const data = { ...(task ? { model: task.data?.model, permission: task.data?.permission, skills: task.data?.skills } : {}), ...chosen,
      ...(input?.note === true ? { note: true } : {}) }
    for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key]
    if (!task) {
      const created = await insertTask(db, accountId, requestKey,
        { repositoryId: desk.id, instruction: text, mode: 'concierge', agent, data })
      return { id: created.id }
    }
    if (task.status === 'running') {
      await deliver(db, task.id, text)
    } else if (FINISHED.includes(task.status)) {
      await queueAttempt(db, task, { requestKey, hash: sha256(text), body: text, mode: 'concierge', data, agent })
    } else {
      throw new HttpError(409, 'The concierge has not started on the earlier message yet. Try again in a moment')
    }
    return { id: task.id }
  })
}

/** Whether the owner has taken a conversation off the list. */
export const GONE = `(data @> '{"dismissed": true}')`

/**
 * Take agents off the list of a computer: the one named, once it is not working, or all that have stopped (failed,
 * stopped or interrupted; one that is only idle, waiting for the next word, is not stopped). Nothing is erased. What an
 * agent did stays in the log and in the costs; it only stops being shown, and the conversation cannot be continued.
 */
export async function dismiss (pool, accountId, deviceId, taskId) {
  const { rows: [desk] } = await pool.query(
    `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
     WHERE d.id = $1 AND d.account_id = $2 AND d.revoked_at IS NULL AND r.kind = 'concierge'`, [deviceId, accountId])
  if (!desk) throw new HttpError(404, 'Unknown computer')
  if (taskId) {
    const { rows: [task] } = await pool.query(
      'SELECT status FROM task WHERE id = $1 AND repository_id = $2 AND mode = \'concierge\'', [taskId, desk.id])
    if (!task) throw new HttpError(404, 'Unknown agent on this computer')
    if (!FINISHED.includes(task.status)) throw new HttpError(409, 'Stop the agent first')
  }
  const { rowCount } = await pool.query(
    `UPDATE task SET data = data || '{"dismissed": true}'
     WHERE repository_id = $1 AND mode = 'concierge' AND NOT ${GONE} AND status = ANY($2) AND ($3::text IS NULL OR id = $3)`,
    [desk.id, taskId ? FINISHED : FINISHED.filter(status => status !== 'succeeded'), taskId ?? null])
  return { dismissed: rowCount }
}

/** The skills each agent on a computer can be given. */
export async function skills (pool, accountId, deviceId) {
  const { rows: [device] } = await pool.query(
    'SELECT agents FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Unknown computer')
  return { agents: Object.fromEntries((device.agents ?? []).filter(a => a.available).map(a => [a.id, a.skills ?? []])) }
}

const REPORT = measures => [
  'Write a short comment for the owner on how this computer is doing. At most three sentences, plain words.',
  'Say whether anything needs attention and what to do about it. Do not run commands unless the numbers below ' +
    'are not enough, and change nothing.',
  `Measurements: ${measures}`
].join('\n')

const gigabytes = bytes => `${Math.round(bytes / 2 ** 30)} GB`

/** Ask the concierge of a computer to comment on what the computer measured. Its answer becomes the note. */
export async function report (pool, accountId, deviceId, requestKey) {
  const { rows: [device] } = await pool.query(
    'SELECT stats, agents, name FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Unknown computer')
  const { stats, agents } = device
  const measures = [
    stats.cpu != null && `processor load ${stats.cpu}%`,
    stats.memory?.total && `memory ${gigabytes(stats.memory.free)} free of ${gigabytes(stats.memory.total)}`,
    stats.disk?.total && `disk ${gigabytes(stats.disk.free)} free of ${gigabytes(stats.disk.total)}`,
    stats.uptime != null && `up for ${Math.round(stats.uptime / 3600)} hours`,
    ...agents.filter(a => a.found).map(a => `${a.name}: ${a.available ? `ready, ${a.version ?? 'version unknown'}` : a.reason ?? 'not ready'}${a.limited ? ` (${a.limited})` : ''}`)
  ].filter(Boolean).join('; ')
  return talk(pool, accountId, deviceId, requestKey, { text: REPORT(measures || 'none reported yet'), fresh: true, note: true })
}
