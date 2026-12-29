// Usage per attempt, rolled up to task, agent, computer, project and work item (F27).
// The attempt is the unit of record, so a replayed report cannot be counted twice.
const GROUPS = { task: 'task', agent: 'agent', computer: 'computer', project: 'project', item: 'item' }
const COUNTERS = ['totalTokens', 'input', 'cacheRead', 'cacheWrite', 'output', 'reasoning', 'requests']

export async function usage (pool, accountId, { group = 'project', key } = {}) {
  const column = GROUPS[group] ?? 'project'
  const { rows } = await pool.query(
    `SELECT a.id AS attempt_id, a.generation, a.mode, a.agent, a.state, a.reason, a.cost, coalesce(a.result->>'status', a.state) AS outcome,
       a.result->'usage' AS usage, a.created_at,
       extract(epoch FROM (a.finished_at - a.created_at))::float AS seconds,
       (SELECT coalesce(sum(extract(epoch FROM (p.answered_at - p.created_at))), 0)::float FROM approval p
        WHERE p.attempt_id = a.id AND p.answered_at IS NOT NULL) AS waiting_seconds,
       t.id AS task_id, t.number AS task_number, d.name AS computer, r.name AS project,
       w.id AS item_id, w.title AS item_title
     FROM attempt a JOIN task t ON t.id = a.task_id JOIN device d ON d.id = a.device_id
     JOIN repository r ON r.id = t.repository_id LEFT JOIN work_item w ON w.id = t.work_item_id
     WHERE t.account_id = $1 ORDER BY a.created_at DESC`, [accountId])

  const agentless = new Set(['check', 'refresh', 'merge', 'decision', 'ci'])
  const attempts = rows.filter(row => !agentless.has(row.mode)).map(row => ({
    ...row,
    keys: {
      task: `#${row.task_number}`, agent: row.agent, computer: row.computer, project: row.project,
      item: row.item_title ?? 'No work item'
    }
  }))
  const groups = new Map()
  for (const attempt of attempts) {
    const name = attempt.keys[column]
    const total = groups.get(name) ?? {
      key: name, attempts: 0, seconds: 0, waitingSeconds: 0, unknown: 0, usd: null, unpriced: 0,
      ...Object.fromEntries(COUNTERS.map(c => [c, null]))
    }
    total.attempts += 1
    total.seconds += attempt.seconds ?? 0
    total.waitingSeconds += attempt.waiting_seconds
    // The API-equivalent estimate adds only attempts that have one.
    if (typeof attempt.cost?.usd === 'number') total.usd = (total.usd ?? 0) + attempt.cost.usd
    else total.unpriced += 1
    // A missing reading is unknown, never zero.
    if (typeof attempt.usage?.totalTokens !== 'number') total.unknown += 1
    for (const counter of COUNTERS) {
      const value = attempt.usage?.[counter]
      if (typeof value === 'number') total[counter] = (total[counter] ?? 0) + value
    }
    groups.set(name, total)
  }
  return {
    group: column,
    totals: [...groups.values()],
    attempts: key === undefined || key === null ? [] : attempts.filter(a => a.keys[column] === key).map(({ keys, ...a }) => a)
  }
}
