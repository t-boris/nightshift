// Repository routing uses only clones authorized by the task's starter.
import { HttpError } from './errors.mjs'
import { blockReason } from '../shared/agents.mjs'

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

export async function automaticWait (db, task) {
  if (task.status !== 'waiting' || task.routing !== 'any') return task.status_reason
  const { rows: [availability] } = await db.query(
    `SELECT bool_or(d.connected_until > now()) AS online,
       bool_or(d.connected_until > now() AND d.labels @> $3::text[]) AS labels,
       bool_or(d.connected_until > now() AND d.labels @> $3::text[] AND ${revisionOnClone('$4::text')}) AS revision
     FROM repository r JOIN device d ON d.id = r.device_id
     WHERE r.project_repository_id = $1 AND d.account_id = $2 AND r.removed_at IS NULL
       AND r.kind = 'git' AND d.revoked_at IS NULL`,
    [task.project_repository_id, task.account_id, task.required_labels, task.required_commit])
  if (!availability.online) return 'Waiting for a computer with a permitted clone to come online'
  if (!availability.labels) return `Waiting for required labels: ${task.required_labels.join(', ')}`
  if (task.required_commit && !availability.revision) return `Waiting for a matching clone that has commit ${task.required_commit.slice(0, 12)}`
  return task.status_reason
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
      (!row.allowed_agents || row.allowed_agents.includes(agent)) && !blockReason(row.agents, agent, row.destinations, row.name))
    if (canRun && !computers.has(row.id)) computers.set(row.id, { id: row.id, name: row.name, clone: row.clone })
  }
  return [...computers.values()]
}
