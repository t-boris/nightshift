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

/**
 * Write to the concierge of a computer. A working one hears it at once; an idle one continues the
 * conversation; `fresh` starts a new one.
 */
export async function talk (pool, accountId, deviceId, requestKey, input) {
  const text = words(input?.text)
  // Left out, a conversation stays with the agent it was started with.
  const agent = input?.agent || undefined
  const model = String(input?.model ?? '').trim()
  if (model && !/^[\w.:/-]{1,80}$/.test(model)) throw new HttpError(400, 'Unknown model name')
  return transaction(pool, async db => {
    const { rows: [desk] } = await db.query(
      `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.id = $1 AND d.account_id = $2 AND d.revoked_at IS NULL AND r.kind = 'concierge' AND r.removed_at IS NULL
       FOR UPDATE OF r`, [deviceId, accountId])
    if (!desk) throw new HttpError(409, 'This computer offers no concierge: it is forbidden there, or NightShift there has not connected since it was updated')
    const { rows: [task] } = input?.fresh
      ? { rows: [] }
      : await db.query('SELECT * FROM task WHERE repository_id = $1 AND mode = \'concierge\' ORDER BY number DESC LIMIT 1 FOR UPDATE',
        [desk.id])
    const data = model ? { model } : {}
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
