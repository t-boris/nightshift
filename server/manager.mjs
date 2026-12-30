// A project manager answers the questions and plain permission requests of the project's workers first (stage 4).
// The manager is a concierge-mode conversation on a chosen computer, working in the folder of the project. It is told
// about a request in a message and decides in lines the service reads in what it says. A request it does not decide
// belongs to the owner again, with the manager's note, and the owner is told then.
import { deliver } from './computers.mjs'
import { queueAttempt, settle } from './tasks.mjs'

/** How long a request may wait with the manager. */
const waitSeconds = () => Number(process.env.NIGHTSHIFT_MANAGER_SECONDS) || 300
/** A manager in one of these states can be given a message now. */
const LIVE = ['running', 'succeeded', 'waiting']
const NOT_GONE = `NOT (mt.data @> '{"dismissed": true}')`

/**
 * Run `work` so that a failure undoes only its own effects. A manager must never stall the stream of events: when
 * routing or reading its decision fails (a deadlock between two computers, odd data), the request simply stays or goes
 * with the owner.
 */
export async function safely (db, work) {
  await db.query('SAVEPOINT manager')
  try {
    const result = await work()
    await db.query('RELEASE SAVEPOINT manager')
    return result
  } catch (error) {
    console.warn('The project manager step failed:', error.message)
    await db.query('ROLLBACK TO SAVEPOINT manager')
    return false
  }
}

/** Only questions and permissions that need nothing beyond the worker's own folder are put to a manager. */
export const routable = (kind, detail) => kind === 'question' ||
  ((kind === 'command' || kind === 'file_change') && !detail?.network && !detail?.grantRoot)

/** The live manager of a project on a computer that can be reached, locked. */
export async function managerOf (db, projectId) {
  const { rows: [manager] } = await db.query(
    `SELECT mt.* FROM task mt JOIN repository r ON r.id = mt.repository_id JOIN device d ON d.id = r.device_id
     WHERE mt.mode = 'concierge' AND mt.data->'manager'->>'project' = $1 AND ${NOT_GONE} AND mt.status = ANY($2)
       AND d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)
     ORDER BY mt.number DESC LIMIT 1 FOR UPDATE OF mt`, [projectId, LIVE])
  return manager
}

function describe (id, kind, detail, worker) {
  const who = `Worker: task #${worker.number} on ${worker.repository}${worker.agent ? ` (${worker.agent})` : ''}.`
  if (kind === 'question') {
    const asked = (detail.questions ?? []).map((q, i) =>
      `Question q${i + 1}: ${q.question}${q.options?.length ? `\nOptions: ${q.options.map(o => o.label ?? o).join(' | ')}` : ''}`)
    return [`A worker asks for your decision [#${id}].`, who, ...asked,
      'Decide it from what you know of the project. Reply with one line per question, each starting at the beginning of a line:',
      ...(detail.questions ?? []).map((_, i) => `ANSWER [#${id}] q${i + 1}: <your answer on one line>`),
      `or, when the owner has to decide: ESCALATE [#${id}]: <why>`].join('\n')
  }
  const what = kind === 'command'
    ? `It wants to run this command${detail.cwd ? ` in ${detail.cwd}` : ''}:\n${detail.command ?? ''}`
    : `It wants to change these files${detail.cwd ? ` in ${detail.cwd}` : ''}:\n${(detail.files ?? []).join('\n')}`
  return [`A worker asks for your permission [#${id}].`, who, what,
    'Allow it only when it is plainly part of the work and cannot do harm. Reply with one line, at the beginning of a line:',
    `ACCEPT [#${id}]  (allows it this once)`, `DECLINE [#${id}]: <why>`, `ESCALATE [#${id}]: <why the owner has to decide>`].join('\n')
}

/** Give a message to the manager: a working one hears it, an idle one continues, a queued one gets it added. */
async function tell (db, manager, text, key) {
  if (manager.status === 'running') {
    try {
      await deliver(db, manager.id, text)
      return true
    } catch {
      return false
    }
  }
  if (manager.status === 'succeeded') {
    await queueAttempt(db, manager, { requestKey: `route-${key}`.slice(0, 100), body: text, mode: 'concierge', data: manager.data })
    return true
  }
  const { rowCount } = await db.query(
    `UPDATE task_message SET body = left(body || E'\n\n' || $3::text, 20000)
     WHERE id = (SELECT id FROM task_message WHERE task_id = $1 AND after_generation = $2 ORDER BY created_at DESC, id DESC LIMIT 1)`,
    [manager.id, manager.generation, text])
  return rowCount === 1
}

/**
 * A new request of a worker: when its project has a manager that can be asked, ask it. Returns whether it did.
 * Never for the concierge's or a manager's own requests.
 */
export async function route (db, attemptId, approvalId, kind, detail) {
  if (!routable(kind, detail)) return false
  const { rows: [worker] } = await db.query(
    `SELECT t.number, t.mode, r.name AS repository, r.project_id, a.agent FROM attempt a JOIN task t ON t.id = a.task_id
     JOIN repository r ON r.id = t.repository_id WHERE a.id = $1`, [attemptId])
  if (!worker?.project_id || worker.mode === 'concierge') return false
  const manager = await managerOf(db, worker.project_id)
  if (!manager || !(await tell(db, manager, describe(approvalId, kind, detail, worker), approvalId))) return false
  await db.query(`UPDATE approval SET routed_to = 'manager', routed_task = $2, routed_at = now() WHERE id = $1`, [approvalId, manager.id])
  return true
}

const LINE = /^[ \t>*-]*(ANSWER|ACCEPT|DECLINE|ESCALATE)\s+\[#(\S+?)\]\s*:?\s*(.*?)\s*$/gm

/** Hand a request back to the owner. */
const hand = (db, id, note) => db.query(
  `UPDATE approval SET routed_to = NULL, manager_note = left($2::text, 500) WHERE id = $1 AND routed_to = 'manager'`, [id, note])

/**
 * Apply what the manager said in one message. Only requests that were put to this manager and still wait are touched,
 * and a decision is applied exactly as the owner's click would be, except that it never makes an "Always allow" rule.
 */
export async function resolve (db, managerTaskId, text) {
  if (typeof text !== 'string' || !text.includes('[#')) return false
  const said = new Map()
  for (const [, verb, id, rest] of text.matchAll(LINE)) said.set(id, [...(said.get(id) ?? []), { verb, rest }])
  let changed = false
  for (const [id, lines] of said) {
    const { rows: [approval] } = await db.query(
      `SELECT a.*, t.generation AS attempt_generation, t.device_id, t.state, t.lease_expires_at > now() AS leased,
              k.status AS task_status, d.revoked_at
       FROM approval a JOIN attempt t ON t.id = a.attempt_id JOIN task k ON k.id = t.task_id JOIN device d ON d.id = t.device_id
       WHERE a.id = $1 AND a.routed_to = 'manager' AND a.routed_task = $2 AND a.status = 'pending' FOR UPDATE OF a`,
      [id, managerTaskId])
    if (!approval) continue
    const open = approval.state === 'open' && approval.leased && !approval.revoked_at && approval.task_status !== 'cancelling'
    if (!open) continue
    const passed = lines.find(l => l.verb === 'ESCALATE')
    if (passed) {
      await hand(db, id, passed.rest || 'The manager passed it on')
      changed = true
    } else if (approval.kind === 'question') {
      const answers = Object.fromEntries(lines.filter(l => l.verb === 'ANSWER').map(l => /^(q\d+)\s*:\s*(.+)$/s.exec(l.rest))
        .filter(Boolean).map(([, key, value]) => [key, value.trim()]))
      const given = {}
      const complete = (approval.detail.questions ?? []).every(({ id: question }, i) => {
        const value = answers[`q${i + 1}`]
        if (!value || value.length > 4000) return false
        given[question] = value
        return true
      })
      if (!complete) continue
      await settle(db, approval, 'accept', given, 'manager')
      changed = true
    } else {
      const decided = lines.find(l => l.verb === 'ACCEPT' || l.verb === 'DECLINE')
      if (!decided) continue
      if (decided.verb === 'DECLINE' && decided.rest) {
        await db.query('UPDATE approval SET manager_note = left($2::text, 500) WHERE id = $1', [id, decided.rest])
      }
      await settle(db, approval, decided.verb === 'ACCEPT' ? 'accept' : 'decline', null, 'manager')
      changed = true
    }
  }
  return changed
}

/** The manager's turn is over: what it did not decide goes to the owner. */
export async function finish (db, managerTaskId) {
  await db.query(
    `UPDATE approval SET routed_to = NULL, manager_note = coalesce(manager_note, 'The manager finished without deciding')
     WHERE routed_task = $1 AND routed_to = 'manager' AND status = 'pending'`, [managerTaskId])
}

/** Requests that waited too long, or whose manager stopped or went away, belong to the owner again. */
export async function sweep (pool) {
  await pool.query(
    `UPDATE approval a SET routed_to = NULL,
       manager_note = CASE WHEN a.routed_at < now() - make_interval(secs => $1)
         THEN 'The manager did not answer in time' ELSE 'The manager is not available' END
     WHERE a.routed_to = 'manager' AND a.status = 'pending' AND (
       a.routed_at < now() - make_interval(secs => $1) OR NOT EXISTS (
         SELECT 1 FROM task mt JOIN repository r ON r.id = mt.repository_id JOIN device d ON d.id = r.device_id
         WHERE mt.id = a.routed_task AND mt.status IN ('assigned', 'running', 'succeeded', 'waiting')
           AND NOT (mt.data @> '{"dismissed": true}') AND d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)))`,
    [waitSeconds()])
}
