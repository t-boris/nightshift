// What is stuck, since when and what to do about it (F77). Read only, and only the asking account's own
// records. An entry names an identifier to search for and never carries instructions, output or secrets.

const STUCK_SECONDS = 600
const UNDELIVERED_SECONDS = 60

export async function diagnostics (pool, accountId) {
  const query = async (sql, ...values) => (await pool.query(sql, [accountId, ...values])).rows
  const [queue, computers, missed, undelivered, gaps, conflicts, unpushed, unsettled] = await Promise.all([
    query(`SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
        count(*) FILTER (WHERE status IN ('assigned','running','cancelling'))::int AS active,
        coalesce(extract(epoch FROM now() - min(updated_at) FILTER (WHERE status = 'waiting')), 0)::int AS "oldestWaitingSeconds"
      FROM task WHERE account_id = $1`),
    query(`SELECT d.id, d.name, d.last_seen_at AS since, coalesce(d.connected_until > now(), false) AS online, d.paused,
        d.commands_through::int AS "commandsConfirmed", d.next_command_seq::int - 1 AS "commandsSent",
        d.events_through::int AS "eventsApplied",
        (SELECT count(*)::int FROM attempt a JOIN task t ON t.id = a.task_id AND t.generation = a.generation
          WHERE a.device_id = d.id AND (a.state = 'open' OR t.status IN ('interrupted','cancelling') AND a.state = 'expired')
        ) AS open,
        (SELECT count(*)::int FROM task t JOIN repository r ON r.id = t.repository_id
          WHERE r.device_id = d.id AND t.status = 'waiting') AS waiting
      FROM device d WHERE d.account_id = $1 AND d.revoked_at IS NULL ORDER BY d.name`),
    query(`SELECT a.id, t.number::int AS task, a.finished_at AS since, d.name AS computer FROM attempt a
      JOIN task t ON t.id = a.task_id AND t.generation = a.generation JOIN device d ON d.id = a.device_id
      WHERE t.account_id = $1 AND a.state = 'expired' AND t.status IN ('interrupted','cancelling')
      ORDER BY a.finished_at`),
    query(`SELECT c.id, c.seq::int, c.created_at AS since, d.name AS computer, t.number::int AS task FROM command c
      JOIN device d ON d.id = c.device_id JOIN attempt a ON a.id = c.attempt_id AND a.state = 'open'
      JOIN task t ON t.id = a.task_id
      WHERE d.account_id = $1 AND c.seq > d.commands_through AND c.created_at < now() - make_interval(secs => $2)
      ORDER BY c.created_at`, UNDELIVERED_SECONDS),
    query(`SELECT d.id, d.name AS computer, d.events_through::int + 1 AS missing, min(e.received_at) AS since
      FROM event e JOIN device d ON d.id = e.device_id AND e.seq > d.events_through
      WHERE d.account_id = $1 GROUP BY d.id`),
    query(`SELECT c.event_id AS id, c.received_at AS since, d.name AS computer FROM event_conflict c
      JOIN device d ON d.id = c.device_id WHERE d.account_id = $1 ORDER BY c.received_at DESC LIMIT 20`),
    // The newest attempt of a task says whether its commits reached the remote.
    query(`SELECT a.id, t.number::int AS task, a.finished_at AS since, d.name AS computer, a.result->'pushed'->>'error' AS error
      FROM task t JOIN LATERAL (SELECT * FROM attempt WHERE task_id = t.id AND state = 'finished'
        AND result->'pushed' IS NOT NULL ORDER BY generation DESC LIMIT 1) a ON true
      JOIN device d ON d.id = a.device_id
      WHERE t.account_id = $1 AND a.result->'pushed'->>'ok' = 'false' ORDER BY a.finished_at`),
    query(`SELECT r.attempt_id AS id, t.number::int AS task, r.created_at AS since, b.scope, b.metric, r.held::float
      FROM reservation r JOIN budget b ON b.id = r.budget_id JOIN attempt a ON a.id = r.attempt_id
      JOIN task t ON t.id = a.task_id
      WHERE b.account_id = $1 AND a.state <> 'open' AND (r.settled IS NULL OR r.unknown) ORDER BY r.created_at`)
  ])

  const stalled = []
  const add = (kind, id, since, summary, step) => stalled.push({ kind, id, since, summary, step })
  for (const computer of computers) {
    if (!computer.online && (computer.open || computer.waiting)) {
      add('computer_offline', computer.id, computer.since,
        `${computer.name} is not connected, with ${computer.open} unfinished step(s) and ${computer.waiting} task(s) waiting`,
        'Start NightShift on that computer. Waiting tasks start by themselves and running ones report what happened.')
    } else if (computer.paused && computer.waiting) {
      add('computer_paused', computer.id, computer.since, `${computer.name} is paused with ${computer.waiting} task(s) waiting`,
        'Resume the computer when you want it to take work again.')
    }
  }
  if (queue[0].waiting && queue[0].oldestWaitingSeconds > STUCK_SECONDS) {
    add('queue_delayed', 'queue', null, `The oldest task has waited ${Math.round(queue[0].oldestWaitingSeconds / 60)} minutes`,
      'Open the task: it says why it waits. Free a slot, resume a computer or connect its agent.')
  }
  for (const m of missed) {
    add('lease_missed', m.id, m.since, `Task ${m.task}: ${m.computer} stopped renewing its lease, so the outcome is unknown`,
      'Start NightShift on that computer: its late report settles the attempt. Then check the task branch and send a follow-up.')
  }
  for (const c of undelivered) {
    add('command_undelivered', c.id, c.since, `Task ${c.task}: command ${c.seq} has not been confirmed by ${c.computer}`,
      'Check that the computer is connected. It is sent again on reconnect and runs once.')
  }
  for (const g of gaps) {
    add('events_missing', g.id, g.since, `Reports from ${g.computer} are waiting for event ${g.missing}`,
      'Restart NightShift on that computer: it sends again what it still holds.')
  }
  for (const c of conflicts) {
    add('event_conflict', c.id, c.since, `${c.computer} sent two different reports under one number`,
      'The first one stands. If the computer was restored or its profile copied, revoke it and pair again.')
  }
  for (const u of unpushed) {
    add('push_failed', u.id, u.since, `Task ${u.task}: commits did not reach the remote (${u.error})`,
      'Authorize the destination again with `repo push` on that computer. The commits are safe there.')
  }
  for (const u of unsettled) {
    add('usage_unsettled', u.id, u.since, `Task ${u.task}: ${u.held} ${u.metric} stay held on the ${u.scope} limit`,
      'The agent did not report its use. It stays counted; raise or change the limit if that blocks work.')
  }
  return { checkedAt: new Date().toISOString(), queue: queue[0], computers, stalled }
}
