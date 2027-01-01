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
  role: ['role', 'SELECT id, account_id FROM agent_role WHERE id = ANY($1) AND removed_at IS NULL'],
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
  pushSubscription: ['subscription', 'SELECT endpoint AS id, account_id FROM push_subscription WHERE endpoint = ANY($1)'],
  rate: ['rate', 'SELECT id, account_id FROM rate WHERE id = ANY($1)'],
  repository: ['repository', `SELECT r.id, d.account_id FROM repository r JOIN device d ON d.id = r.device_id
    WHERE r.id = ANY($1)
    UNION ALL SELECT id, account_id FROM project_repository WHERE id = ANY($1)`],
  run: ['run', 'SELECT id, account_id FROM run WHERE id = ANY($1)'],
  session: ['session', 'SELECT id, account_id FROM session WHERE id = ANY($1)'],
  share: ['link', `SELECT s.id, d.account_id FROM call_share s JOIN call_file f ON f.id = s.file_id
    JOIN discovery d ON d.id = f.discovery_id WHERE s.id = ANY($1)`],
  source: ['source', `SELECT s.id, d.account_id FROM source s JOIN discovery d ON d.id = s.discovery_id
    WHERE s.id = ANY($1)`],
  subscription: ['subscription', 'SELECT id, account_id FROM subscription WHERE id = ANY($1)'],
  task: ['task', 'SELECT id, account_id FROM task WHERE id = ANY($1)'],
  voice: ['recording', 'SELECT id, account_id FROM voice_session WHERE id = ANY($1)'],
  workflow: ['workflow', 'SELECT id, account_id FROM workflow WHERE id = ANY($1)'],
  xrayFinding: ['audit finding', 'SELECT id, author_account_id AS account_id FROM xray_finding WHERE id = ANY($1)'],
  xrayGrant: ['analyzer grant', 'SELECT id, owner_account_id AS account_id FROM code_analyzer_grant WHERE id = ANY($1)'],
  xrayPrepare: ['preparation request', 'SELECT id, owner_account_id AS account_id FROM code_analyzer_prepare_request WHERE id = ANY($1)'],
  xrayRun: ['X-Ray run', 'SELECT id, initiator_account_id AS account_id FROM xray_run WHERE id = ANY($1)'],
  desktopAuth: ['desktop sign-in request', `SELECT id, account_id, account_id IS NULL AND expires_at > now() AS open
    FROM desktop_auth_request WHERE id = ANY($1)`],
  cockpitPlan: ['Cockpit plan', 'SELECT id, account_id FROM cockpit_plan WHERE id = ANY($1)'],
  cockpitBatch: ['Cockpit batch', 'SELECT id, account_id FROM cockpit_batch WHERE id = ANY($1)'],
  discussionThread: ['discussion', 'SELECT id, created_by AS account_id FROM discussion_thread WHERE id = ANY($1)'],
  discussionMessage: ['discussion message', 'SELECT id, author_account_id AS account_id FROM discussion_message WHERE id = ANY($1)'],
  discussionItem: ['discussion item', 'SELECT id, author_account_id AS account_id FROM discussion_item WHERE id = ANY($1)'],
  qaScenario: ['QA scenario', 'SELECT id, account_id FROM qa_scenario WHERE id = ANY($1)'],
  qaRun: ['QA run', 'SELECT id, initiator_account_id AS account_id FROM qa_run WHERE id = ANY($1)'],
  repoReadJob: ['repository read job', 'SELECT id, initiator_account_id AS account_id FROM repo_read_job WHERE id = ANY($1)'],
  prototype: ['prototype', 'SELECT id, author_account_id AS account_id FROM project_prototype WHERE id = ANY($1)'],
  uiSnapshot: ['UI preview snapshot', 'SELECT id, author_account_id AS account_id FROM ui_preview_snapshot WHERE id = ANY($1)'],
  projectEnvironment: ['environment', 'SELECT id, account_id FROM project_environment WHERE id = ANY($1)'],
  environmentObservation: ['environment observation', 'SELECT id, initiator_account_id AS account_id FROM environment_observation WHERE id = ANY($1)']
}

/**
 * What a computer reaches when it acts for its owner, as the local MCP server of an IDE does (F16): only its own
 * active Git folders and non-concierge tasks in them, while the computer itself is not revoked. `$2` is the computer.
 */
// Inputs are fixed column expressions and parameter placeholders from internal queries.
export const projectMembership = (project, viewer) =>
  `EXISTS (SELECT 1 FROM project access_project WHERE access_project.id = ${project}
    AND (access_project.account_id = ${viewer} OR EXISTS
      (SELECT 1 FROM project_member pm WHERE pm.project_id = access_project.id AND pm.account_id = ${viewer})))`

const ITEM_PROJECT = 'CASE WHEN pr.id IS NULL THEN repo.project_id ELSE pr.project_id END'
const MEMBER_READ = {
  item: `SELECT w.id FROM work_item w JOIN repository repo ON repo.id = w.repository_id
    LEFT JOIN project_repository pr ON pr.id = w.project_repository_id
    WHERE w.id = ANY($1) AND ${projectMembership(ITEM_PROJECT, '$2')}`,
  discovery: `SELECT d.id FROM discovery d WHERE d.id = ANY($1) AND d.removed_at IS NULL
    AND ${projectMembership('d.project_id', '$2')}`,
  workflow: `SELECT w.id FROM workflow w WHERE w.id = ANY($1) AND w.removed_at IS NULL
    AND ${projectMembership('w.project_id', '$2')}`,
  run: `SELECT r.id FROM run r JOIN work_item w ON w.id = r.work_item_id
    JOIN repository repo ON repo.id = r.repository_id
    LEFT JOIN project_repository pr ON pr.id = w.project_repository_id
    WHERE r.id = ANY($1) AND ${projectMembership(ITEM_PROJECT, '$2')}`,
  task: `SELECT t.id FROM task t JOIN repository repo ON repo.id = t.repository_id
    LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
    WHERE t.id = ANY($1) AND ${projectMembership(`coalesce(t.shared_project_id, ${ITEM_PROJECT})`, '$2')}`,
  xrayFinding: `SELECT f.id FROM xray_finding f
    WHERE f.id = ANY($1) AND ${projectMembership('f.project_id', '$2')}`,
  xrayRun: `SELECT xr.id FROM xray_run xr JOIN project_repository pr ON pr.id = xr.project_repository_id
    WHERE xr.id = ANY($1) AND xr.shared_with_project = true AND pr.project_id = xr.project_id
      AND ${projectMembership('xr.project_id', '$2')}`,
  cockpitPlan: `SELECT p.id FROM cockpit_plan p WHERE p.id = ANY($1) AND ${projectMembership('p.project_id', '$2')}`,
  cockpitBatch: `SELECT b.id FROM cockpit_batch b WHERE b.id = ANY($1) AND ${projectMembership('b.project_id', '$2')}`,
  discussionThread: `SELECT t.id FROM discussion_thread t WHERE t.id = ANY($1) AND ${projectMembership('t.project_id', '$2')}`,
  discussionMessage: `SELECT m.id FROM discussion_message m WHERE m.id = ANY($1) AND ${projectMembership('m.project_id', '$2')}`,
  discussionItem: `SELECT i.id FROM discussion_item i WHERE i.id = ANY($1) AND ${projectMembership('i.project_id', '$2')}`,
  qaScenario: `SELECT s.id FROM qa_scenario s WHERE s.id = ANY($1) AND ${projectMembership('s.project_id', '$2')}`,
  qaRun: `SELECT r.id FROM qa_run r WHERE r.id = ANY($1) AND ${projectMembership('r.project_id', '$2')}`,
  prototype: `SELECT p.id FROM project_prototype p WHERE p.id = ANY($1) AND ${projectMembership('p.project_id', '$2')}`,
  uiSnapshot: `SELECT s.id FROM ui_preview_snapshot s WHERE s.id = ANY($1) AND ${projectMembership('s.project_id', '$2')}`,
  projectEnvironment: `SELECT e.id FROM project_environment e WHERE e.id = ANY($1) AND ${projectMembership('e.project_id', '$2')}`,
  environmentObservation: `SELECT o.id FROM environment_observation o WHERE o.id = ANY($1) AND ${projectMembership('o.project_id', '$2')}`
}

const TASK_STOP = `SELECT t.id FROM task t WHERE t.id = ANY($1) AND (t.account_id = $2 OR
  ${projectMembership('t.shared_project_id', '$2')} OR EXISTS (
    SELECT 1 FROM attempt a JOIN device d ON d.id = a.device_id
    WHERE a.task_id = t.id AND a.state = 'open' AND d.account_id = $2 AND d.revoked_at IS NULL))`

const XRAY_STOP = `SELECT xr.id FROM xray_run xr WHERE xr.id = ANY($1)
  AND (xr.initiator_account_id = $2 OR xr.device_owner_id = $2)`

const ANALYZE_DEVICES = `SELECT d.id FROM device d WHERE d.id = ANY($1) AND d.revoked_at IS NULL AND (
  d.account_id = $2 OR EXISTS (
    SELECT 1 FROM code_analyzer_grant g
    WHERE g.device_id = d.id AND g.grantee_account_id = $2 AND g.capability = 'code.analyze.read'
      AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > now())
      AND ${projectMembership('g.project_id', '$2')}
  ))`

const ANALYZE_REPOSITORIES = `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
  WHERE r.id = ANY($1) AND d.revoked_at IS NULL AND (
    d.account_id = $2 OR EXISTS (
      SELECT 1 FROM code_analyzer_grant g
      WHERE g.repository_id = r.id AND g.device_id = d.id AND g.grantee_account_id = $2
        AND g.capability = 'code.analyze.read' AND g.revoked_at IS NULL
        AND (g.expires_at IS NULL OR g.expires_at > now())
        AND ${projectMembership('g.project_id', '$2')}
    ))
  UNION ALL SELECT r.id FROM project_repository r WHERE r.id = ANY($1)
    AND (r.account_id = $2 OR EXISTS
      (SELECT 1 FROM project_member m WHERE m.project_id = r.project_id AND m.account_id = $2))`

const ANALYZE_GRANTS = `SELECT g.id FROM code_analyzer_grant g WHERE g.id = ANY($1)
  AND (g.owner_account_id = $2 OR g.grantee_account_id = $2)`

const ANALYZE_PREPARES = `SELECT p.id FROM code_analyzer_prepare_request p WHERE p.id = ANY($1)
  AND (p.owner_account_id = $2 OR p.requester_account_id = $2)`

const MEMBER_PROJECTS = `SELECT p.id, $2::text AS account_id FROM project p WHERE p.id = ANY($1)
  AND (p.account_id = $2 OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $2))`

const MEMBER_REPOSITORIES = `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
  WHERE r.id = ANY($1) AND d.account_id = $2
  UNION ALL SELECT r.id FROM project_repository r WHERE r.id = ANY($1)
    AND (r.account_id = $2 OR EXISTS
      (SELECT 1 FROM project_member m WHERE m.project_id = r.project_id AND m.account_id = $2))`

const ON_COMPUTER = {
  repository: `SELECT r.id, d.account_id FROM repository r JOIN device d ON d.id = r.device_id
    WHERE r.id = ANY($1) AND r.device_id = $2 AND r.removed_at IS NULL AND r.kind = 'git' AND d.revoked_at IS NULL`,
  task: `SELECT t.id, t.account_id FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
    WHERE t.id = ANY($1) AND r.device_id = $2 AND r.removed_at IS NULL AND r.kind = 'git' AND d.revoked_at IS NULL AND t.mode <> 'concierge'`
}

export const KINDS = Object.keys(OWNERS)
export const COMPUTER_KINDS = Object.keys(ON_COMPUTER)
export const ACTIONS = ['read', 'change', 'claim', 'history', 'member', 'cancel', 'analyze']

/** The words of the refusal for a kind of thing. */
export const refusal = kind => kind === 'pairRequest'
  ? 'This pairing request expired. Start again on the computer'
  : kind === 'desktopAuth'
    ? 'This desktop sign-in request expired. Start again in the Mac app'
    : `Unknown ${Object.hasOwn(OWNERS, kind) ? OWNERS[kind][0] : 'thing'}`

/**
 * Whether `who` may `action` every one of the things of `kind` with these ids. `who` is `{ account }` for a person who
 * signed in, or `{ account, device }` for a computer that acts for its owner. Ownership decides actions today.
 * - `claim`: creating or updating an owned binding (e.g. a push subscription endpoint): unclaimed or caller's own.
 * - `member`: project membership grants access to the named project and its logical repositories.
 * - `history`: reading the activity of an object, including one the caller later deleted (project, voice session).
 */
export async function may (db, who, action, kind, ids) {
  if (!ACTIONS.includes(action)) throw new Error(`Unknown action ${action}`)
  const wanted = [...new Set(ids)]
  if (!wanted.length) return true
  if (!who.device && action === 'cancel' && kind === 'task') {
    const { rowCount } = await db.query(TASK_STOP, [wanted, who.account])
    return rowCount === wanted.length
  }
  if (!who.device && action === 'cancel' && kind === 'xrayRun') {
    const { rowCount } = await db.query(XRAY_STOP, [wanted, who.account])
    return rowCount === wanted.length
  }
  if (!who.device && action === 'analyze') {
    if (kind === 'project') {
      const { rowCount } = await db.query(MEMBER_PROJECTS, [wanted, who.account])
      return rowCount === wanted.length
    }
    if (kind === 'device') {
      const { rowCount } = await db.query(ANALYZE_DEVICES, [wanted, who.account])
      return rowCount === wanted.length
    }
    if (kind === 'repository') {
      const { rowCount } = await db.query(ANALYZE_REPOSITORIES, [wanted, who.account])
      return rowCount === wanted.length
    }
    if (kind === 'xrayGrant') {
      const { rowCount } = await db.query(ANALYZE_GRANTS, [wanted, who.account])
      return rowCount === wanted.length
    }
    if (kind === 'xrayPrepare') {
      const { rowCount } = await db.query(ANALYZE_PREPARES, [wanted, who.account])
      return rowCount === wanted.length
    }
  }
  if (!who.device && action === 'member' && ['project', 'repository'].includes(kind)) {
    const { rowCount } = await db.query(kind === 'project' ? MEMBER_PROJECTS : MEMBER_REPOSITORIES, [wanted, who.account])
    return rowCount === wanted.length
  }
  const query = who.device
    ? (Object.hasOwn(ON_COMPUTER, kind) ? ON_COMPUTER[kind] : null)
    : (Object.hasOwn(OWNERS, kind) ? OWNERS[kind][1] : null)
  if (!query) return false
  const { rows } = await db.query(query, who.device ? [wanted, who.device] : [wanted])
  const found = new Map(rows.map(row => [row.id, row]))
  if (action === 'claim' && !who.device) {
    return wanted.every(id => !found.has(id) || found.get(id).account_id === who.account)
  }
  if (action === 'history' && !who.device) {
    const missing = wanted.filter(id => !found.has(id))
    if (missing.length) {
      const { rows: archived } = await db.query(
        'SELECT DISTINCT subject_id AS id, account_id FROM activity WHERE subject = $1 AND subject_id = ANY($2)',
        [kind, missing])
      for (const row of archived) found.set(row.id, row)
    }
  }
  const allowed = id => found.get(id)?.account_id === who.account || found.get(id)?.open === true
  const denied = wanted.filter(id => !allowed(id))
  if (!denied.length) return true
  if (who.device || !['member', 'analyze'].includes(action) || !Object.hasOwn(MEMBER_READ, kind)) return false
  const shared = await db.query(MEMBER_READ[kind], [denied, who.account])
  return shared.rowCount === denied.length
}

/** Refuse with "not found", whether the thing belongs to someone else or does not exist. */
export async function check (db, who, action, kind, ids) {
  if (!(await may(db, who, action, kind, ids))) throw new HttpError(404, refusal(kind))
}
