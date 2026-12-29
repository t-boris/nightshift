// What a restored database must give up before anything runs on it again (F10). The backup is older than
// the computers: an attempt it shows as open may since have run, finished or been cancelled.
import { transaction } from './db.mjs'

const REASON = 'Restored from a backup. What happened after the backup is unknown: check the branch, then continue'

export async function reconcile (pool) {
  return transaction(pool, async db => {
    // No lease taken before the backup is honoured, and nothing is queued again by itself.
    const { rows: interrupted } = await db.query(
      `UPDATE attempt a SET state = 'expired', finished_at = now() FROM task t, repository r, device d
       WHERE a.state = 'open' AND t.id = a.task_id AND r.id = t.repository_id AND d.id = r.device_id
       RETURNING a.id AS attempt, a.mode, a.branch, t.id AS task_id, t.number::int AS task, r.path AS folder,
         d.name AS computer`)
    for (const attempt of interrupted) {
      await db.query(`UPDATE approval SET status = 'expired' WHERE attempt_id = $1 AND status = 'pending'`,
        [attempt.attempt])
      await db.query(`UPDATE task SET updated_at = now(), status_reason = $2,
          status = CASE WHEN status = 'cancelling' THEN 'cancelling' ELSE 'interrupted' END WHERE id = $1`,
      [attempt.task_id, REASON])
    }
    const { rows: waiting } = await db.query(
      `SELECT t.number::int AS task, r.path AS folder, d.name AS computer FROM task t
       JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
       WHERE t.status = 'waiting' ORDER BY t.number`)
    // Scheduling stays off until the owner has looked and resumes each computer.
    const { rows: computers } = await db.query(
      'UPDATE device SET paused = true WHERE revoked_at IS NULL RETURNING name, last_seen_at')
    await db.query(`UPDATE analysis SET state = 'failed', note = $1 WHERE state = 'running'`, [REASON])
    // Signing out, using a code or revoking after the backup is undone by restoring. The first two are dropped.
    for (const table of ['session', 'access_token', 'pairing_code', 'pairing_request', 'invitation', 'oauth_state']) {
      await db.query(`DELETE FROM ${table}`)
    }
    const { rows: [{ newest }] } = await db.query('SELECT max(updated_at) AS newest FROM task')
    return { backupHolds: newest, interrupted: interrupted.map(({ attempt, task_id: id, ...rest }) => rest), waiting, computers }
  })
}
