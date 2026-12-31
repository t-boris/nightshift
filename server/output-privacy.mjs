import { isSecretFile } from '../shared/output-policy.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

export async function changeOutputPolicy (pool, accountId, projectId, input) {
  const { days, secretFiles } = input
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) {
    throw new HttpError(400, 'Keep output for 1 to 3650 days, or leave it blank')
  }
  if (!Array.isArray(secretFiles) || secretFiles.length > 16 || !secretFiles.every(isSecretFile)) {
    throw new HttpError(400, 'Enter up to 16 paths relative to the checkout, one per line')
  }
  const policy = { days, secretFiles: [...new Set(secretFiles)] }
  await transaction(pool, async db => {
    const result = await db.query('UPDATE project SET output_policy = $3 WHERE id = $1 AND account_id = $2',
      [projectId, accountId, JSON.stringify(policy)])
    if (!result.rowCount) throw new HttpError(404, 'Unknown project')
    await record(db, { owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'output_policy', detail: { days, markedFiles: policy.secretFiles.length } })
  })
  return policy
}

const ERASED_KINDS = new Set(['progress', 'said', 'test_finished', 'finished'])
export const hasOutput = kind => ERASED_KINDS.has(kind)

/** Keep event order and outcomes when clearing the text of a terminal event. */
export function withoutOutput (event) {
  const data = { ...event.data }
  if (event.kind === 'progress' || event.kind === 'said') delete data.text
  if (event.kind === 'progress' || event.kind === 'test_finished') delete data.output
  if (event.kind === 'finished' && data.test?.output !== undefined) {
    data.test = { ...data.test }
    delete data.test.output
  }
  return { ...event, data }
}

const fields = (row, kind) => '(' +
  '(' + kind + " IN ('progress','said') AND " + row + "->'data' ? 'text') OR " +
  '(' + kind + " IN ('progress','test_finished') AND " + row + "->'data' ? 'output') OR " +
  '(' + kind + " = 'finished' AND " + row + "#>'{data,test}' ? 'output'))"

const clear = (row, kind) => 'CASE ' + kind +
  " WHEN 'progress' THEN " + row + "#-'{data,text}'#-'{data,output}'" +
  " WHEN 'said' THEN " + row + "#-'{data,text}'" +
  " WHEN 'test_finished' THEN " + row + "#-'{data,output}'" +
  " ELSE " + row + "#-'{data,test,output}' END"

/** The cursor and original event digest survive a purge, so a replay does not restore the output. */
export async function eraseOutput (pool, accountId, taskId) {
  return transaction(pool, async db => {
    const { rowCount } = await db.query(
      'UPDATE task SET output_purged_at = now(), output_purged_through = generation WHERE id = $1 AND account_id = $2',
      [taskId, accountId])
    if (!rowCount) throw new HttpError(404, 'Unknown task')
    await db.query('UPDATE event e SET body = ' + clear('e.body', 'e.kind') +
      ' FROM attempt a WHERE a.task_id = $1 AND e.attempt_id = a.id AND e.device_id = a.device_id AND ' + fields('e.body', 'e.kind'),
      [taskId])
    await db.query("UPDATE event_conflict e SET body = " + clear('e.body', "e.body->>'kind'") +
      " FROM attempt a WHERE a.task_id = $1 AND e.body->>'attempt' = a.id AND e.device_id = a.device_id AND " + fields('e.body', "e.body->>'kind'"),
      [taskId])
    await db.query("UPDATE attempt SET result = result #- '{test,output}' WHERE task_id = $1 AND result->'test' ? 'output'", [taskId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'erase_output' })
    return {}
  })
}

const age = "make_interval(days => (p.output_policy->>'days')::int)"
const scope = 'JOIN task t ON t.id = a.task_id LEFT JOIN repository r ON r.id = coalesce(a.repository_id, t.repository_id) ' +
  'JOIN project p ON p.id = coalesce(a.rule_project_id, r.project_id) AND (p.account_id = t.account_id OR t.shared_project_id = p.id)'

export async function expireOutput (pool) {
  const { rows } = await pool.query('UPDATE event e SET body = ' + clear('e.body', 'e.kind') + ' FROM attempt a ' + scope +
    ' WHERE e.attempt_id = a.id AND e.device_id = a.device_id AND e.received_at < now() - ' + age + ' AND ' + fields('e.body', 'e.kind') +
    ' RETURNING a.task_id')
  if (rows.length) {
    const taskIds = [...new Set(rows.map(row => row.task_id))]
    await pool.query('UPDATE task SET output_purged_at = now() WHERE id = ANY($1)', [taskIds])
  }
  await pool.query('UPDATE event_conflict e SET body = ' + clear('e.body', "e.body->>'kind'") + ' FROM attempt a ' + scope +
    " WHERE e.body->>'attempt' = a.id AND e.device_id = a.device_id AND e.received_at < now() - " + age + ' AND ' + fields('e.body', "e.body->>'kind'"))
  await pool.query("UPDATE attempt dst SET result = dst.result #- '{test,output}' FROM attempt a " + scope +
    " WHERE dst.id = a.id AND a.finished_at < now() - " + age + " AND dst.result->'test' ? 'output'")
}
