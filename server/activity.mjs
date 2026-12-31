// The history of changes that overwrite a setting, a limit or a state (F86). A change and its row are written in one
// transaction, so neither exists without the other. Who did it comes from the session or the computer's credential,
// never from what the request says.
import { HttpError } from './errors.mjs'

// The things whose changes are kept here, and the kind of thing access.mjs checks before their history is shown.
export const SUBJECTS = [
  'budget', 'candidate', 'device', 'discovery', 'expense', 'item', 'project', 'rate',
  'repository', 'role', 'run', 'source', 'subscription', 'task', 'voice', 'workflow'
]

/** A person who signed in. */
export const person = accountId => ({ actor: 'person', account: accountId })

/** The computer a change was made on, by whoever sat at it. */
export const computer = deviceId => ({ actor: 'computer', device: deviceId })

/** An automatic action by the service (such as a workflow stopping a sibling or hitting a limit), never a person. */
export const system = (source = 'workflow') => ({ actor: 'system', source })

/**
 * Keep one change, inside the caller's transaction. `owner` is whose thing it is, `by` is `person(...)`,
 * `computer(...)` or `system(...)`, `detail` holds safe metadata (never a secret).
 */
export async function record (db, { owner, by, subject, id, action, detail = {} }) {
  if (!SUBJECTS.includes(subject)) throw new Error(`No history is kept for ${subject}`)
  if (!by || !['person', 'computer', 'system'].includes(by.actor)) throw new Error('Activity requires an actor')
  const stored = by.actor === 'system' && by.source ? { source: by.source, ...detail } : detail
  await db.query(
    `INSERT INTO activity (account_id, subject, subject_id, action, actor, actor_account, actor_device, detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [owner, subject, id, action, by.actor, by.account ?? null, by.device ?? null, stored])
}

/** What was changed on one thing, oldest first. The caller has checked that the thing is the account's. */
export async function history (pool, accountId, subject, id) {
  if (!SUBJECTS.includes(subject)) throw new HttpError(400, `History is kept for: ${SUBJECTS.join(', ')}`)
  const { rows } = await pool.query(
    `SELECT a.action, a.actor, a.actor_account, p.name AS actor_name, a.actor_device, d.name AS actor_device_name,
            a.detail, a.created_at
     FROM activity a LEFT JOIN account p ON p.id = a.actor_account LEFT JOIN device d ON d.id = a.actor_device
     WHERE a.account_id = $1 AND a.subject = $2 AND a.subject_id = $3 ORDER BY a.id`, [accountId, subject, String(id ?? '')])
  return { subject, id, changes: rows }
}
