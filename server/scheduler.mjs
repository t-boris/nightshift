// Which waiting task a computer takes next, with which agent, and why (F19, F21).
import { blockReason } from '../shared/agents.mjs'
import { reserve } from './budget.mjs'

export const PRIORITIES = ['normal', 'high', 'urgent']
const AGENT_MODES = ['change', 'investigate', 'concierge']

/** Why this computer starts nothing right now, or null. */
export function closedReason (device) {
  if (device.paused) return 'Paused on the site'
  if (!device.accepting_work) return 'Paused on the computer'
  if (!device.in_hours) return `Outside working hours ${device.hours_from.slice(0, 5)}–${device.hours_to.slice(0, 5)} ${device.hours_zone}`
  return null
}

/** The device row, locked, with whether the local time of its owner is inside the working hours. */
export async function lockDevice (db, deviceId) {
  const { rows: [device] } = await db.query(
    `SELECT *, CASE
       WHEN hours_from IS NULL THEN true
       WHEN hours_from <= hours_to THEN (now() AT TIME ZONE hours_zone)::time BETWEEN hours_from AND hours_to
       ELSE (now() AT TIME ZONE hours_zone)::time >= hours_from OR (now() AT TIME ZONE hours_zone)::time <= hours_to
     END AS in_hours
     FROM device WHERE id = $1 AND revoked_at IS NULL FOR UPDATE`, [deviceId])
  return device
}

const waiting = (db, task, reason) => task.status_reason !== reason &&
  db.query('UPDATE task SET status_reason = $2, updated_at = now() WHERE id = $1', [task.id, reason])

/**
 * The first waiting task, by priority and then submission order, that can start on this computer.
 * A task that cannot says why and lets the ones behind it run.
 */
export async function nextEligible (db, device, attemptId) {
  const { rows } = await db.query(
    `SELECT t.*, r.destinations, r.name AS repository_name,
       -- A project manager works at the computer's desk, and still counts as work of the project it manages.
       coalesce(r.project_id, t.data->'manager'->>'project') AS project_id,
       (SELECT mode FROM task_message m WHERE m.task_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS queued_mode
     FROM task t JOIN repository r ON r.id = t.repository_id
     WHERE t.status = 'waiting' AND r.device_id = $1 AND r.removed_at IS NULL
     ORDER BY t.priority DESC, t.number LIMIT 50 FOR UPDATE OF t SKIP LOCKED`, [device.id])

  const busy = await db.query(
    `SELECT count(*)::int AS n FROM attempt WHERE device_id = $1 AND state = 'open' AND mode <> 'concierge'`, [device.id])
  const full = busy.rows[0].n >= device.slots ? `Waiting for a free slot (${busy.rows[0].n} of ${device.slots} busy)` : null
  const closed = closedReason(device) ?? full

  for (const task of rows) {
    const mode = task.queued_mode ?? task.mode
    // The concierge answers its owner whatever the hours and the slots. A pause still stops it.
    const held = mode === 'concierge' ? (device.paused || !device.accepting_work ? closedReason(device) : null) : closed
    if (held) {
      await waiting(db, task, held)
      continue
    }
    let agent = task.agent
    const skipped = []
    if (AGENT_MODES.includes(mode)) {
      agent = null
      for (const candidate of [task.agent, ...task.fallback_agents]) {
        const reason = device.allowed_agents && !device.allowed_agents.includes(candidate)
          ? `${candidate} is not allowed on ${device.name}`
          : blockReason(device.agents, candidate, task.destinations, device.name)
        if (!reason) {
          agent = candidate
          break
        }
        skipped.push(reason)
      }
      if (!agent) {
        await waiting(db, task, skipped.join('. '))
        continue
      }
    }
    // A step that no budget can pay for does not start, and says which limit stopped it.
    const refused = AGENT_MODES.includes(mode) ? await reserve(db, task, attemptId) : null
    if (refused) {
      await waiting(db, task, refused)
      continue
    }
    const why = [
      `${PRIORITIES[task.priority]} priority, task #${task.number} in submission order`,
      AGENT_MODES.includes(mode) ? `${agent} on ${device.name}, which holds ${task.repository_name}` : `${mode} on ${device.name}`,
      ...skipped.map(reason => `skipped: ${reason}`)
    ].join('. ')
    return { task, agent: agent ?? task.agent, why, run: AGENT_MODES.includes(mode) }
  }
  return null
}
