// Everything that waits for the owner, in one list: agents' requests and questions, workflow approval gates, and calls that
// a computer noticed and asks about.
import { asking } from './callnotice.mjs'
import { waitSeconds } from './manager.mjs'
import { sanitizeApprovalDetail } from './rules.mjs'

export async function open (pool, accountId) {
  const [asked, gates, calls, limits] = await Promise.all([
    pool.query(
      `SELECT a.id, a.revision, a.kind, a.detail, a.created_at,
              -- A request that has been with its manager longer than that is the owner's, whether or not it was handed over yet.
              CASE WHEN a.routed_at > now() - make_interval(secs => $2) THEN a.routed_to END AS routed_to,
              coalesce(a.manager_note, CASE WHEN a.routed_to IS NOT NULL AND a.routed_at <= now() - make_interval(secs => $2)
                THEN 'The manager did not answer in time' END) AS manager_note, p.agent, k.id AS task_id, k.number AS task_number, k.mode, d.id AS device_id,
              r.name AS repository, r.project_id, d.name AS computer, rp.id AS rule_project_id, rp.name AS rule_project_name
       FROM approval a JOIN attempt p ON p.id = a.attempt_id JOIN task k ON k.id = p.task_id
       JOIN repository r ON r.id = k.repository_id JOIN device d ON d.id = p.device_id
       LEFT JOIN project rp ON rp.id = p.rule_project_id
       WHERE k.account_id = $1 AND a.status = 'pending' AND p.state = 'open' AND d.revoked_at IS NULL
       ORDER BY a.created_at`, [accountId, waitSeconds()]),
    pool.query(
      `SELECT s.run_id, s.step_id, r.number AS run_number, i.title AS item, repo.project_id
       FROM run_step s JOIN run r ON r.id = s.run_id JOIN work_item i ON i.id = r.work_item_id
       JOIN repository repo ON repo.id = r.repository_id
       WHERE r.account_id = $1 AND r.status = 'running' AND s.current AND s.status = 'waiting'
       ORDER BY s.started_at`, [accountId]),
    asking(pool, accountId),
    pool.query(
      `SELECT n.id, n.task_id, s.name, s.plan_reset_at AS reset_at, t.mode, t.number AS task_number, r.device_id,
              coalesce(p.project_id, r.project_id) AS project_id
         FROM plan_limit_notice n JOIN subscription s ON s.id = n.subscription_id
         JOIN task t ON t.id = n.task_id JOIN repository r ON r.id = t.repository_id
         LEFT JOIN project_repository p ON p.id = t.project_repository_id
         WHERE n.account_id = $1 AND s.removed_at IS NULL AND n.observed_at = s.plan_limit_at
           AND (s.plan_reset_at IS NULL OR s.plan_reset_at > now())
         ORDER BY n.observed_at DESC, n.id`, [accountId])
  ])
  // The browser and the push worker use the same destination, including when
  // the notification outlives the question. A call notice precedes the call itself.
  const base = row => row.project_id ? '#/projects/' + row.project_id : '#'
  for (const q of asked.rows) {
    const ruleProject = q.rule_project_id ? { id: q.rule_project_id, name: q.rule_project_name } : null
    delete q.rule_project_id
    delete q.rule_project_name
    q.detail = sanitizeApprovalDetail(q.kind, q.detail, 'pending', ruleProject)
    q.address = q.mode === 'concierge'
      ? '#/computers/' + q.device_id + '/' + q.task_id
      : base(q) + '/tasks/' + q.task_id
  }
  for (const g of gates.rows) g.address = base(g) + '/flows/run/' + g.run_id
  for (const c of calls) c.address = '#/inbox/' + c.id
  for (const line of limits.rows) line.address = line.mode === 'concierge'
    ? '#/computers/' + line.device_id + '/' + line.task_id
    : base(line) + '/tasks/' + line.task_id
  return { questions: asked.rows, gates: gates.rows, calls, limits: limits.rows }
}
