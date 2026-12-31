// Repository routing uses only clones authorized by the task's starter.
import { HttpError } from './errors.mjs'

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

/** When the old clone is unavailable, these are the alternatives the starter can explicitly select. */
export async function moveOptions (db, task, computer) {
  if (task.status !== 'waiting' || computer?.online || task.mode === 'concierge' || !task.project_repository_id) return []
  const { rows } = await db.query(
    `SELECT DISTINCT ON (d.id) d.id, d.name, r.id AS clone
     FROM repository r JOIN device d ON d.id = r.device_id
     WHERE r.project_repository_id = $1 AND r.kind = 'git' AND r.removed_at IS NULL
       AND d.account_id = $2 AND d.id <> $3 AND d.revoked_at IS NULL AND d.connected_until > now()
       AND NOT d.paused AND d.accepting_work AND d.labels @> $4::text[]
       AND ($5::text IS NULL OR $5 = r.head_commit OR EXISTS (
         SELECT 1 FROM attempt a WHERE a.repository_id = r.id AND a.result->>'headCommit' = $5
       ))
     ORDER BY d.id, r.id`, [task.project_repository_id, task.account_id, computer.id, task.required_labels, task.required_commit])
  return rows
}
