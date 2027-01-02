import { billingOn, fundingBlock, limitReason } from './plan-limits.mjs'
// Which waiting task a computer takes next, with which agent, and why (F19, F21).
import { agentsWithSkillNames } from './device-row.mjs'
import { reserve } from './budget.mjs'
import { agentReason, AGENT_MODES, closedReason, managerBlock, revisionOnClone } from './routing.mjs'

export { closedReason }
export const PRIORITIES = ['normal', 'high', 'urgent']
const PAGE_SIZE = 50
const MAX_PAGES = 10

/** The device row, locked, with whether the local time of its owner is inside the working hours. */
export async function lockDevice (db, deviceId) {
  const { rows: [device] } = await db.query(
    `SELECT id, account_id, name, labels, paused, accepting_work, slots, hours_from, hours_to, hours_zone, allowed_agents,
       stats, concierge_settings, allow_rules, project_rules, ${agentsWithSkillNames('agents')} AS agents, CASE
       WHEN hours_from IS NULL THEN true
       WHEN hours_from <= hours_to THEN (now() AT TIME ZONE hours_zone)::time BETWEEN hours_from AND hours_to
       ELSE (now() AT TIME ZONE hours_zone)::time >= hours_from OR (now() AT TIME ZONE hours_zone)::time <= hours_to
     END AS in_hours, coalesce(connected_until > now(), false) AS online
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
  const bindings = await billingOn(db, device.id)
  const busy = await db.query(
    `SELECT count(*)::int AS n FROM attempt WHERE device_id = $1 AND state = 'open' AND mode <> 'concierge'`, [device.id])
  const full = busy.rows[0].n >= device.slots ? `Waiting for a free slot (${busy.rows[0].n} of ${device.slots} busy)` : null
  const closed = closedReason(device) ?? full
  // An 'any' task can only be dispatched when this computer is online, unblocked and able to accept work,
  // and its labels, exact commit and available agents match — so unreachable 'any' tasks never hide runnable work.
  const canTakeAny = Boolean(device.online && !closed)
  const usableAgents = (device.agents ?? [])
    .filter(a => a.available && a.destination && a.destination !== 'unknown' &&
      (!device.allowed_agents || device.allowed_agents.includes(a.id)) && !fundingBlock(device, bindings.get(a.id), false))
    .map(a => ({ id: a.id, destination: a.destination, models: a.models ?? [], skills: (a.skills ?? []).map(s => s.name),
      full_access: a.fullAccess === true, agent_roles: a.agentRoles === true, worker_settings: a.workerSettings === true }))

  let cursor = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const { rows } = await db.query(
      `SELECT t.*, retry.name AS retry_plan, retry.plan_limit_at AS retry_limit_at, retry.plan_reset_at AS retry_reset_at, r.destinations, r.name AS repository_name, r.id AS clone_id, r.git_address,
         -- A project manager works at the computer's desk, and still counts as work of the project it manages.
         -- The desk itself belongs to no project, whatever was once written on it.
         CASE WHEN r.kind = 'concierge' THEN t.data->'manager'->>'project' ELSE r.project_id END AS project_id,
         -- The project the task is shown in is the project of the clone it runs on, or no project's rule applies.
         (r.kind = 'concierge' OR t.project_repository_id IS NULL OR r.project_id IS NOT DISTINCT FROM
           (SELECT l.project_id FROM project_repository l WHERE l.id = t.project_repository_id)) AS project_agrees,
         (SELECT jsonb_array_length(coalesce(p.output_policy->'secretFiles', '[]'::jsonb)) > 0
          FROM project p WHERE (p.account_id = t.account_id OR EXISTS
            (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = t.account_id))
            AND p.id = CASE WHEN r.kind = 'concierge' THEN
            coalesce(t.data->'manager'->>'project', (SELECT d.project_id FROM discovery d WHERE d.id = t.data->'call'->>'id'))
            ELSE r.project_id END
         ) AS needs_output_redaction,
         (t.routing IS NULL OR r.project_repository_id = t.project_repository_id) AS matches_repository,
         (t.required_commit IS NULL OR ${revisionOnClone('t.required_commit')}) AS has_commit,
         (SELECT mode FROM task_message m WHERE m.task_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS queued_mode
       FROM task t LEFT JOIN subscription retry ON retry.id = t.plan_retry_subscription_id AND retry.removed_at IS NULL
       CROSS JOIN LATERAL (
         SELECT r.* FROM repository r
         WHERE r.device_id = $1 AND r.removed_at IS NULL AND
           CASE WHEN t.routing = 'any' THEN r.kind = 'git' AND r.project_repository_id = t.project_repository_id
             ELSE r.id = t.repository_id END
         ORDER BY (r.id = t.repository_id) DESC, r.id LIMIT 1
       ) r
       WHERE t.status = 'waiting' AND t.account_id = $2
         AND ($6::int IS NULL OR t.priority < $6 OR (t.priority = $6 AND t.number > $7))
         AND (t.routing IS DISTINCT FROM 'any' OR (
           $3
           AND $4::text[] @> t.required_labels
           AND (t.required_commit IS NULL OR ${revisionOnClone('t.required_commit')})
           AND (
             coalesce((SELECT mode FROM task_message m WHERE m.task_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), t.mode)
               NOT IN ('change', 'investigate', 'concierge')
             OR EXISTS (
               SELECT 1 FROM jsonb_to_recordset($5::jsonb) AS a(id text, destination text, models text[], skills text[], full_access boolean, worker_settings boolean, agent_roles boolean)
               WHERE (a.id = t.agent OR a.id = ANY(t.fallback_agents))
                 AND a.destination = ANY(r.destinations) AND (t.agent_role IS NULL OR coalesce((t.agent_role->>'builtin')::boolean, false) OR a.agent_roles)
                 AND (
                   (
                     NOT (t.worker_settings ? 'permission')
                     AND CASE WHEN t.worker_settings ? 'agents'
                       THEN NOT (coalesce(t.worker_settings->'agents'->a.id, '{}'::jsonb) ?| ARRAY['model', 'skills'])
                       ELSE NOT (t.worker_settings ?| ARRAY['model', 'skills']) END
                   )
                   OR (
                     a.worker_settings
                     AND (t.worker_settings->>'permission' IS DISTINCT FROM 'full' OR a.full_access)
                     AND CASE WHEN t.worker_settings ? 'agents' THEN
                       (NOT (coalesce(t.worker_settings->'agents'->a.id, '{}'::jsonb) ? 'model')
                         OR t.worker_settings->'agents'->a.id->>'model' = ANY(a.models))
                       AND (NOT (coalesce(t.worker_settings->'agents'->a.id, '{}'::jsonb) ? 'skills')
                         OR t.worker_settings->'agents'->a.id->'skills' <@ to_jsonb(a.skills))
                     ELSE
                       (NOT (t.worker_settings ? 'model') OR t.worker_settings->>'model' = ANY(a.models))
                       AND (NOT (t.worker_settings ? 'skills') OR t.worker_settings->'skills' <@ to_jsonb(a.skills))
                     END
                   )
                 )
             )
           )
         ))
       ORDER BY t.priority DESC, t.number LIMIT ${PAGE_SIZE} FOR UPDATE OF t SKIP LOCKED`,
      [device.id, device.account_id, canTakeAny, device.labels ?? [], JSON.stringify(usableAgents),
        cursor?.priority ?? null, cursor?.number ?? null])

    for (const task of rows) {
      if (!task.matches_repository) {
        if (task.routing !== 'any') await waiting(db, task, `The clone on ${device.name} now has a different Git address`)
        continue
      }
      const mode = task.queued_mode ?? task.mode
      if (task.needs_output_redaction && device.stats?.outputRedaction !== true) {
        if (task.routing !== 'any') await waiting(db, task, 'Update this executor to use the project’s marked secret files')
        continue
      }
      // The concierge answers its owner whatever the hours and the slots. A pause still stops it.
      const held = mode === 'concierge' ? (device.paused || !device.accepting_work ? closedReason(device) : null) : closed
      if (held) {
        if (task.routing !== 'any') await waiting(db, task, held)
        continue
      }
      if (task.required_labels.some(label => !device.labels.includes(label))) {
        if (task.routing !== 'any') await waiting(db, task, `Waiting for required labels: ${task.required_labels.join(', ')}`)
        continue
      }
      if (!task.has_commit) {
        if (task.routing !== 'any') await waiting(db, task, `Waiting for a matching clone that has commit ${task.required_commit.slice(0, 12)}`)
        continue
      }
      let agent = task.agent
      const skipped = []
      if (AGENT_MODES.includes(mode)) {
        agent = null
        const managed = task.data?.manager?.project
        if (managed && task.generation === 0) {
          const { rowCount } = await db.query(`SELECT 1 FROM repository_request
            WHERE project_id = $1 AND device_id = $2 AND status = 'pending' LIMIT 1`, [managed, device.id])
          if (rowCount) {
            await waiting(db, task, 'Waiting for this computer to prepare the project repositories')
            continue
          }
        }
        const retryLimit = limitReason({
          method: 'plan', name: task.retry_plan, plan_limit_at: task.retry_limit_at, plan_reset_at: task.retry_reset_at
        })
        const primaryLimit = limitReason(bindings.get(task.agent))
        if (retryLimit && retryLimit !== primaryLimit) skipped.push(retryLimit)
        for (const candidate of [task.agent, ...task.fallback_agents]) {
          const binding = bindings.get(candidate)
          const funding = fundingBlock(device, binding, task.plan_retry_subscription_id || primaryLimit)
          if (funding) { skipped.push(funding); continue }
          // A manager reads the folders of its project, so their permissions are checked when its command is handed out too.
          const reason = agentReason(device, candidate, task.destinations, task.worker_settings, task.agent_role) ??
            (managed ? await managerBlock(db, managed, device.id, candidate, device) : null)
          if (!reason) {
            agent = candidate
            break
          }
          skipped.push(reason)
        }
        if (!agent) {
          if (task.routing !== 'any') await waiting(db, task, skipped.join('. '))
          continue
        }
      }
      // A step that no budget can pay for does not start, and says which limit stopped it.
      const refused = AGENT_MODES.includes(mode) ? await reserve(db, task, attemptId) : null
      if (refused) {
        if (task.routing !== 'any' || !refused.startsWith('Stopped by the folder limit')) {
          await waiting(db, task, refused)
        }
        continue
      }
      const why = [
        `${PRIORITIES[task.priority]} priority, task #${task.number} in submission order`,
        AGENT_MODES.includes(mode) ? `${agent} on ${device.name}, which holds ${task.repository_name}` : `${mode} on ${device.name}`,
        ...(task.routing ? [
          task.routing === 'any' ? 'Available clone with a free slot' :
            task.routing === 'moved' ? 'Moved here by the task owner' : 'Computer selected by the task owner',
          ...(task.required_labels.length ? [`Required labels: ${task.required_labels.join(', ')}`] : [])
        ] : []),
        ...skipped.map(reason => `skipped: ${reason}`)
      ].join('. ')
      return { task, agent: agent ?? task.agent, why, billing: AGENT_MODES.includes(mode) ? bindings.get(agent) : null, run: AGENT_MODES.includes(mode) }
    }
    if (rows.length < PAGE_SIZE) break
    cursor = { priority: rows.at(-1).priority, number: rows.at(-1).number }
  }
  return null
}
