// Repository routing uses only clones authorized by the task's starter.
import { agentsWithSkillNames } from './device-row.mjs'
import { HttpError } from './errors.mjs'
import { fundingBlock, limitReason } from './plan-limits.mjs'
import { blockReason, workerBlock } from '../shared/agents.mjs'
import { settingsForAgent } from './worker-settings.mjs'

export const AGENT_MODES = ['change', 'investigate', 'concierge']

/** Why this computer starts nothing right now, or null. */
export function closedReason (device) {
  if (device.paused) return 'Paused on the site'
  if (!device.accepting_work) return 'Paused on the computer'
  if (!device.in_hours) return `Outside working hours ${device.hours_from.slice(0, 5)}–${device.hours_to.slice(0, 5)} ${device.hours_zone}`
  return null
}

export function validLabels (labels) {
  return Array.isArray(labels) && labels.length <= 24 &&
    labels.every(label => typeof label === 'string' && /^(os|cpu|tool):[a-z0-9][a-z0-9_.-]{0,30}$/.test(label))
}

export function labelsOf (labels) {
  if (!validLabels(labels)) throw new HttpError(400, 'Use up to 24 labels such as os:linux, cpu:arm64 or tool:docker')
  return [...new Set(labels)].sort()
}

export function routingOf (routing) {
  if (routing === undefined) return undefined
  if (!routing || !['named', 'any'].includes(routing.computer) ||
      (routing.computer === 'named' ? typeof routing.device !== 'string' || !/^[\w-]{1,100}$/.test(routing.device) : routing.device !== undefined)) {
    throw new HttpError(400, 'Choose a named computer or any computer that fits')
  }
  return {
    computer: routing.computer,
    ...(routing.device ? { device: routing.device } : {}),
    labels: labelsOf(routing.labels ?? [])
  }
}

/** Use the same exact revision test for automatic dispatch and for a move offer. */
export const revisionOnClone = commit => `(r.head_commit = ${commit} OR EXISTS (
  SELECT 1 FROM attempt a WHERE a.repository_id = r.id AND a.result->>'headCommit' = ${commit}
))`

export function agentReason (device, agent, destinations, settings, role) {
  if (role && !role.builtin && !device.agents?.find(a => a.id === agent)?.agentRoles) return 'Update the executor on ' + device.name + ' to use roles'
  return device.allowed_agents && !device.allowed_agents.includes(agent)
    ? `${agent} is not allowed on ${device.name}`
    : blockReason(device.agents, agent, destinations, device.name) ??
      workerBlock(device.agents?.find(a => a.id === agent), settingsForAgent(settings, agent), device.name)
}

/**
 * Why this agent may not manage the project on this computer, or null. The manager reads the repositories of the
 * project there, so each of them must permit the agent's service. Asked before every command to a manager: at the
 * launch, when its conversation continues (also with another agent), and again when the command is handed out.
 */
export async function managerBlock (db, projectId, deviceId, agent, device) {
  const { rows: [project] } = await db.query('SELECT settings FROM project WHERE id = $1 FOR SHARE', [projectId])
  if (project?.settings?.projectOnly && (agent !== 'codex' || !device.agents?.find(a => a.id === agent)?.projectScope)) {
    return `Project-only access on ${device.computer ?? device.name} needs an updated macOS executor with Codex`
  }
  const { rows } = await db.query(
    'SELECT name, destinations FROM repository WHERE project_id = $1 AND device_id = $2 AND removed_at IS NULL ORDER BY name, id',
    [projectId, deviceId])
  for (const repository of rows) {
    const reason = blockReason(device.agents, agent, repository.destinations, device.computer ?? device.name)
    if (reason) return `${repository.name}: ${reason}`
  }
  return null
}

function agentBlockOn (clone, task) {
  const skipped = []
  const billing = clone.billing
  const requiresPlan = task.plan_retry_subscription_id || limitReason(billing[task.agent])
  for (const candidate of [task.agent, ...(task.fallback_agents ?? [])]) {
    const reason = fundingBlock(clone, billing[candidate], requiresPlan) ?? agentReason({ ...clone, name: clone.device_name }, candidate, clone.destinations, task.worker_settings, task.role ?? task.agent_role)
    if (!reason) return null
    skipped.push(reason)
  }
  return skipped.join('. ')
}

/**
 * Compute deterministic whole-pool waiting reasons for every waiting `'any'` task in one batch,
 * so both `GET /api/overview` and `GET /api/tasks/:task` reflect all eligible clones rather than
 * whichever computer happened to poll last.
 */
export async function automaticWaits (db, accountId, tasks) {
  const reasons = new Map()
  const wanted = tasks.filter(t => t.status === 'waiting' && t.routing === 'any')
  if (!wanted.length) return reasons

  const repoIds = [...new Set(wanted.map(t => t.project_repository_id).filter(Boolean))]
  const { rows: clones } = repoIds.length
    ? await db.query(
      `SELECT r.id AS clone_id, r.project_repository_id, r.head_commit, r.destinations,
         d.id AS device_id, d.name AS device_name, d.labels, d.paused, d.accepting_work,
         d.slots, d.hours_from, d.hours_to, d.hours_zone, ${agentsWithSkillNames('d.agents')} AS agents, d.allowed_agents, d.stats,
         (SELECT coalesce(jsonb_object_agg(b.agent, jsonb_build_object('method', b.method, 'name', s.name,
                    'plan_limit_at', s.plan_limit_at, 'plan_reset_at', s.plan_reset_at, 'removed_at', s.removed_at)), '{}'::jsonb)
            FROM device_agent_billing b LEFT JOIN subscription s ON s.id = b.subscription_id
            WHERE b.device_id = d.id) AS billing,
         coalesce(d.connected_until > now(), false) AS online,
         CASE
           WHEN d.hours_from IS NULL THEN true
           WHEN d.hours_from <= d.hours_to THEN (now() AT TIME ZONE d.hours_zone)::time BETWEEN d.hours_from AND d.hours_to
           ELSE (now() AT TIME ZONE d.hours_zone)::time >= d.hours_from OR (now() AT TIME ZONE d.hours_zone)::time <= d.hours_to
         END AS in_hours,
         (SELECT count(*)::int FROM attempt a WHERE a.device_id = d.id AND a.state = 'open' AND a.mode <> 'concierge') AS load
       FROM repository r JOIN device d ON d.id = r.device_id
       WHERE r.project_repository_id = ANY($1) AND d.account_id = $2
         AND r.removed_at IS NULL AND r.kind = 'git' AND d.revoked_at IS NULL
       ORDER BY d.name, d.id, r.id`, [repoIds, accountId])
    : { rows: [] }

  const commits = [...new Set(wanted.map(t => t.required_commit).filter(Boolean))]
  const cloneIds = clones.map(c => c.clone_id)
  const attemptCommits = new Set()
  if (commits.length && cloneIds.length) {
    const { rows } = await db.query(
      `SELECT DISTINCT repository_id, result->>'headCommit' AS commit FROM attempt
       WHERE repository_id = ANY($1) AND result->>'headCommit' = ANY($2)`, [cloneIds, commits])
    for (const row of rows) attemptCommits.add(`${row.repository_id}\n${row.commit}`)
  }

  for (const task of wanted) {
    if (task.status_reason?.startsWith('Stopped by the')) {
      reasons.set(task.id, task.status_reason)
      continue
    }
    const pool = clones.filter(c => c.project_repository_id === task.project_repository_id)
    if (!pool.length) {
      reasons.set(task.id, 'No computer holds a permitted clone of this repository')
      continue
    }
    const online = pool.filter(c => c.online)
    if (!online.length) {
      reasons.set(task.id, 'Waiting for a computer with a permitted clone to come online')
      continue
    }
    const reqLabels = task.required_labels ?? []
    const labeled = online.filter(c => reqLabels.every(label => c.labels.includes(label)))
    if (!labeled.length) {
      reasons.set(task.id, `Waiting for required labels: ${reqLabels.join(', ')}`)
      continue
    }
    const withCommit = task.required_commit
      ? labeled.filter(c => c.head_commit === task.required_commit || attemptCommits.has(`${c.clone_id}\n${task.required_commit}`))
      : labeled
    if (!withCommit.length) {
      reasons.set(task.id, `Waiting for a matching clone that has commit ${task.required_commit.slice(0, 12)}`)
      continue
    }
    const mode = task.queued_mode ?? task.mode ?? 'change'
    const eligible = []
    const agentBlocks = new Map()
    for (const clone of withCommit) {
      const blocked = AGENT_MODES.includes(mode) ? agentBlockOn(clone, task) : null
      if (!blocked) eligible.push(clone)
      else if (!agentBlocks.has(clone.device_id)) agentBlocks.set(clone.device_id, blocked)
    }
    if (!eligible.length) {
      const notes = [...agentBlocks.values()]
      if (task.status_reason?.startsWith('Plan limit for ') && !notes.some(note => note.includes(task.status_reason))) {
        notes.unshift(task.status_reason)
      }
      const note = notes.join('; ')
      reasons.set(task.id, pool.some(c => !c.online) ? `${note} (other clones are offline)` : note)
      continue
    }
    // Deduplicate eligible computers (sorted deterministically by device name).
    const byDevice = new Map()
    for (const clone of eligible) {
      if (!byDevice.has(clone.device_id)) byDevice.set(clone.device_id, clone)
    }
    const held = []
    let ready = false
    for (const device of byDevice.values()) {
      const why = closedReason(device) ?? (device.load >= device.slots ? `Waiting for a free slot (${device.load} of ${device.slots} busy)` : null)
      if (!why) { ready = true; break }
      held.push(`${device.device_name}: ${why}`)
    }
    reasons.set(task.id, ready ? 'Waiting for a matching computer with a free slot' : held.join('; '))
  }
  return reasons
}

export async function automaticWait (db, task) {
  if (task.status !== 'waiting' || task.routing !== 'any') return task.status_reason
  return (await automaticWaits(db, task.account_id, [task])).get(task.id) ?? task.status_reason
}

/** When the old clone is unavailable, these are the alternatives the starter can explicitly select. */
export async function moveOptions (db, task, computer) {
  if (task.status !== 'waiting' || computer?.online || task.mode === 'concierge' || task.routing === 'any' || !task.project_repository_id) return []
  const { rows } = await db.query(
    `SELECT d.id, d.name, r.id AS clone, r.destinations, d.agents, d.allowed_agents
     FROM repository r JOIN device d ON d.id = r.device_id
     WHERE r.project_repository_id = $1 AND r.kind = 'git' AND r.removed_at IS NULL
       AND d.account_id = $2 AND d.id <> $3 AND d.revoked_at IS NULL AND d.connected_until > now()
       AND NOT d.paused AND d.accepting_work AND d.labels @> $4::text[]
       AND ($5::text IS NULL OR ${revisionOnClone('$5')})
     ORDER BY d.name, d.id, r.id`, [task.project_repository_id, task.account_id, computer.id, task.required_labels, task.required_commit])
  const computers = new Map()
  for (const row of rows) {
    const canRun = !['change', 'investigate'].includes(task.mode) || [task.agent, ...task.fallback_agents].some(agent =>
      !agentReason(row, agent, row.destinations, task.worker_settings, task.role ?? task.agent_role))
    if (canRun && !computers.has(row.id)) computers.set(row.id, { id: row.id, name: row.name, clone: row.clone })
  }
  return [...computers.values()]
}
