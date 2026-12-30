// Who may do what to which thing (F86). Every route that a person or a computer calls names the things it reaches, and
// the router asks here before the module of the route runs. Today a thing belongs to one account and only that account
// reaches it. Members of a project and their roles (F05, F06) will be answered here as well, so that no module decides
// access by itself.
import { HttpError } from './errors.mjs'

/**
 * The account each kind of thing belongs to, looked up by its ids in one query. `word` names the thing in the refusal.
 * A refusal is the same for a thing of another account and for one that does not exist, so it tells nobody what exists.
 */
const OWNERS = {
  approval: ['approval', `SELECT a.id, k.account_id FROM approval a JOIN attempt t ON t.id = a.attempt_id
    JOIN task k ON k.id = t.task_id WHERE a.id = ANY($1)`],
  budget: ['limit', 'SELECT id, account_id FROM budget WHERE id = ANY($1)'],
  callNotice: ['call', 'SELECT id, account_id FROM call_notice WHERE id = ANY($1)'],
  candidate: ['proposal', `SELECT c.id, d.account_id FROM candidate c JOIN discovery d ON d.id = c.discovery_id
    WHERE c.id = ANY($1)`],
  criterion: ['criterion', `SELECT c.id, w.account_id FROM criterion c JOIN work_item w ON w.id = c.work_item_id
    WHERE c.id = ANY($1)`],
  device: ['computer', 'SELECT id, account_id FROM device WHERE id = ANY($1)'],
  discovery: ['call', 'SELECT id, account_id FROM discovery WHERE id = ANY($1)'],
  evidence: ['evidence', `SELECT e.id, w.account_id FROM evidence e JOIN work_item w ON w.id = e.work_item_id
    WHERE e.id = ANY($1)`],
  expense: ['expense', 'SELECT id, account_id FROM expense WHERE id = ANY($1)'],
  file: ['file', `SELECT f.id, d.account_id FROM call_file f JOIN discovery d ON d.id = f.discovery_id
    WHERE f.id = ANY($1)`],
  item: ['work item', 'SELECT id, account_id FROM work_item WHERE id = ANY($1)'],
  note: ['note', `SELECT n.id, w.account_id FROM work_note n JOIN work_item w ON w.id = n.work_item_id
    WHERE n.id = ANY($1)`],
  // A computer that asks to be paired belongs to nobody until someone approves it. Its id is shown on that computer,
  // and whoever is signed in and has it may look at the request and approve it, as long as it is open.
  pairRequest: ['pairing request', `SELECT id, account_id, account_id IS NULL AND expires_at > now() AS open
    FROM pairing_request WHERE id = ANY($1)`],
  passage: ['passage', `SELECT p.id, d.account_id FROM passage p JOIN source s ON s.id = p.source_id
    JOIN discovery d ON d.id = s.discovery_id WHERE p.id = ANY($1)`],
  project: ['project', 'SELECT id, account_id FROM project WHERE id = ANY($1)'],
  repository: ['repository', `SELECT r.id, d.account_id FROM repository r JOIN device d ON d.id = r.device_id
    WHERE r.id = ANY($1)`],
  run: ['run', 'SELECT id, account_id FROM run WHERE id = ANY($1)'],
  session: ['session', 'SELECT id, account_id FROM session WHERE id = ANY($1)'],
  share: ['link', `SELECT s.id, d.account_id FROM call_share s JOIN call_file f ON f.id = s.file_id
    JOIN discovery d ON d.id = f.discovery_id WHERE s.id = ANY($1)`],
  source: ['source', `SELECT s.id, d.account_id FROM source s JOIN discovery d ON d.id = s.discovery_id
    WHERE s.id = ANY($1)`],
  subscription: ['subscription', 'SELECT id, account_id FROM subscription WHERE id = ANY($1)'],
  task: ['task', 'SELECT id, account_id FROM task WHERE id = ANY($1)'],
  voice: ['recording', 'SELECT id, account_id FROM voice_session WHERE id = ANY($1)'],
  workflow: ['workflow', 'SELECT id, account_id FROM workflow WHERE id = ANY($1)']
}

/**
 * What a computer reaches when it acts for its owner, as the local MCP server of an IDE does (F16): its own folders and
 * the tasks in them, nothing else of the owner. `$2` is the computer.
 */
const ON_COMPUTER = {
  repository: `SELECT r.id, d.account_id FROM repository r JOIN device d ON d.id = r.device_id
    WHERE r.id = ANY($1) AND r.device_id = $2`,
  task: `SELECT t.id, t.account_id FROM task t JOIN repository r ON r.id = t.repository_id
    WHERE t.id = ANY($1) AND r.device_id = $2`
}

export const KINDS = Object.keys(OWNERS)
export const COMPUTER_KINDS = Object.keys(ON_COMPUTER)
export const ACTIONS = ['read', 'change']

/** The words of the refusal for a kind of thing. */
export const refusal = kind => kind === 'pairRequest'
  ? 'This pairing request expired. Start again on the computer'
  : `Unknown ${OWNERS[kind]?.[0] ?? 'thing'}`

/**
 * Whether `who` may `action` every one of the things of `kind` with these ids. `who` is `{ account }` for a person who
 * signed in, or `{ account, device }` for a computer that acts for its owner. Ownership decides both actions today.
 */
export async function may (db, who, action, kind, ids) {
  if (!ACTIONS.includes(action)) throw new Error(`Unknown action ${action}`)
  const wanted = [...new Set(ids)]
  if (!wanted.length) return true
  const query = who.device ? ON_COMPUTER[kind] : OWNERS[kind]?.[1]
  if (!query) return false
  const { rows } = await db.query(query, who.device ? [wanted, who.device] : [wanted])
  const found = new Map(rows.map(row => [row.id, row]))
  return wanted.every(id => found.get(id)?.account_id === who.account || found.get(id)?.open === true)
}

/** Refuse with "not found", whether the thing belongs to someone else or does not exist. */
export async function check (db, who, action, kind, ids) {
  if (!(await may(db, who, action, kind, ids))) throw new HttpError(404, refusal(kind))
}
