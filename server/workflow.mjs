// Publishing workflows and running them (F53). The engine keeps no memory of its own: each pass reads the
// run from the database and starts what has become possible, so any instance can continue any run.
import { newId, sha256 } from '../shared/protocol.mjs'
import { check, projectMembership } from './access.mjs'
import { projectForMember } from './project-members.mjs'
import { blockReason } from '../shared/agents.mjs'
import { transaction } from './db.mjs'
import { person, record, system } from './activity.mjs'
import { HttpError } from './errors.mjs'
import { ancestors, normalize, validate } from './graph.mjs'
import { cancelTask, FINISHED, insertTask, queueAttempt } from './tasks.mjs'
import { scopedRole, createRole, snapshot, roleOptions } from './roles.mjs'
import { repositoryDefaults } from './worker-settings.mjs'
import { automaticWaits } from './routing.mjs'
import { ownedProject } from './projects.mjs'
import { move } from './work.mjs'

const CONTEXT = 6000
const VERDICT_LINE = /^[`*_>#\s]*VERDICT:\s*(approve|changes)[`*_.\s!]*$/i

/** The verdicts a review wrote on lines of their own (Markdown emphasis and punctuation allowed), in order. */
export function verdictLines (summary) {
  const found = []
  for (const line of String(summary ?? '').split(/\r?\n/)) {
    const match = VERDICT_LINE.exec(line.trim())
    if (match) found.push(match[1].toLowerCase())
  }
  return found
}

/**
 * The verdict of a review: exactly one standalone line decides. No line, or more than one (conflicting or
 * repeated), decides nothing, so a review can never pass on the last of several verdicts.
 */
export function parseVerdict (summary) {
  const found = verdictLines(summary)
  return found.length === 1 ? found[0] : undefined
}

/** Whether any connected, ready agent of this account can take a step. */
async function eligibility (db, accountId) {
  const { rows } = await db.query(
    `SELECT d.name AS device, d.agents, d.allowed_agents, r.destinations FROM device d
     JOIN repository r ON r.device_id = d.id AND r.removed_at IS NULL
     WHERE d.account_id = $1 AND d.revoked_at IS NULL`, [accountId])
  return agent => rows.some(row => (!row.allowed_agents || row.allowed_agents.includes(agent)) &&
    !blockReason(row.agents, agent, row.destinations, row.device))
}

async function ownedWorkflow (db, accountId, id, lock = false) {
  const { rows: [workflow] } = await db.query(
    `SELECT * FROM workflow WHERE id = $1 AND account_id = $2 AND removed_at IS NULL ${lock ? 'FOR UPDATE' : ''}`, [id, accountId])
  if (!workflow) throw new HttpError(404, 'Unknown workflow')
  return workflow
}

/** A name that no other workflow of the same place (the library, or one project) has: "Name", "Name (2)", ... */
async function freeName (db, accountId, projectId, wanted) {
  const base = String(wanted ?? '').trim().slice(0, 90) || 'Workflow'
  const { rows } = await db.query(
    `SELECT name FROM workflow WHERE account_id = $1 AND project_id IS NOT DISTINCT FROM $2 AND removed_at IS NULL`, [accountId, projectId])
  const taken = new Set(rows.map(r => r.name))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`)) return `${base} (${n})`
}

async function workflowRoles (db, account, project, definition) {
  const roles = new Map()
  for (const { roleId } of definition.steps) {
    if (roleId && !roles.has(roleId)) roles.set(roleId, await scopedRole(db, account, roleId, project))
  }
  return roles
}

export async function saveWorkflow (pool, accountId, id, input = {}) {
  const name = String(input.name ?? '').trim().slice(0, 100)
  const draft = normalize(input.definition)
  if (id) {
    return transaction(pool, async db => {
      const current = await ownedWorkflow(db, accountId, id, true)
      await workflowRoles(db, accountId, current.project_id, draft)
      await db.query(`UPDATE workflow SET draft = $2, name = coalesce(nullif($3, ''), name) WHERE id = $1`, [id, draft, name])
      await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'change', detail: name ? { name } : {} })
      return { id }
    })
  }
  if (!name) throw new HttpError(400, 'A name is required')
  return transaction(pool, async db => {
    await workflowRoles(db, accountId, null, draft)
    const created = newId('wf')
    await db.query('INSERT INTO workflow (id, account_id, name, draft, author_account) VALUES ($1,$2,$3,$4,$2)',
      [created, accountId, name, draft])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id: created, action: 'create', detail: { name } })
    return { id: created }
  })
}

export async function workflowDetail (pool, accountId, id) {
  const { rows: [workflow] } = await pool.query(
    `SELECT w.* FROM workflow w WHERE w.id = $1 AND w.removed_at IS NULL
      AND (w.account_id = $2 OR ${projectMembership('w.project_id', '$2')})`, [id, accountId])
  if (!workflow) throw new HttpError(404, 'Unknown workflow')
  const { rows: versions } = await pool.query(
    'SELECT id, number, published_at FROM workflow_version WHERE workflow_id = $1 ORDER BY number DESC', [id])
  return {
    id, name: workflow.name, draft: workflow.draft, versions,
    projectId: workflow.project_id, sourceId: workflow.source_id, unpublished: workflow.unpublished_at !== null,
    difference: await differenceFromLibrary(pool, accountId, workflow),
    problems: validate(workflow.draft, await eligibility(pool, accountId))
  }
}

/** For a copy made for a project: how its draft differs from the library workflow it came from (null: no such source). */
async function differenceFromLibrary (db, accountId, copy) {
  if (!copy.source_id) return null
  const { rows: [source] } = await db.query(
    'SELECT name, draft FROM workflow WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [copy.source_id, accountId])
  if (!source) return null
  const mine = new Map(copy.draft.steps.map(step => [step.id, step]))
  const theirs = new Map(source.draft.steps.map(step => [step.id, step]))
  const name = step => step.name || step.id
  return {
    library: source.name,
    added: [...theirs.values()].filter(step => !mine.has(step.id)).map(name),
    removed: [...mine.values()].filter(step => !theirs.has(step.id)).map(name),
    changed: [...theirs.values()].filter(step => mine.has(step.id) &&
      JSON.stringify(step) !== JSON.stringify(mine.get(step.id))).map(name)
  }
}

/** The library (no project given) or the copies that belong to one project. */
export async function listWorkflows (pool, accountId, projectId = null) {
  const [workflows, runs] = await Promise.all([
    pool.query(`SELECT w.id, w.name, w.project_id, w.source_id, w.unpublished_at IS NOT NULL AS unpublished,
                  (SELECT max(number) FROM workflow_version v WHERE v.workflow_id = w.id) AS version
                FROM workflow w WHERE w.removed_at IS NULL AND w.project_id IS NOT DISTINCT FROM $2
                  AND (w.account_id = $1 OR ${projectMembership('w.project_id', '$1')})
                ORDER BY w.created_at`, [accountId, projectId || null]),
    pool.query(`SELECT r.id, r.number, r.status, r.reason, r.created_at, w.name, v.number AS version,
                  i.title AS item, r.repository_id,
                  CASE WHEN p.id IS NULL THEN repo.project_id ELSE p.project_id END AS project_id,
                  EXISTS (SELECT 1 FROM run_step s WHERE s.run_id = r.id AND s.current AND s.status = 'waiting') AS awaits_owner
                FROM run r JOIN workflow_version v ON v.id = r.version_id JOIN workflow w ON w.id = v.workflow_id
                JOIN work_item i ON i.id = r.work_item_id JOIN repository repo ON repo.id = r.repository_id
                LEFT JOIN project_repository p ON p.id = i.project_repository_id
                WHERE ($2::text IS NULL AND r.account_id = $1) OR
                 ($2::text = CASE WHEN p.id IS NULL THEN repo.project_id ELSE p.project_id END
                   AND (r.account_id = $1 OR ${projectMembership('$2', '$1')}))
                ORDER BY CASE WHEN $2::text IS NOT NULL THEN r.created_at END DESC, r.number DESC, r.id
                LIMIT 50`, [accountId, projectId || null])
  ])
  return { workflows: workflows.rows, runs: runs.rows }
}

export async function publish (pool, accountId, id) {
  return transaction(pool, async db => {
    const workflow = await ownedWorkflow(db, accountId, id, true)
    await workflowRoles(db, accountId, workflow.project_id, workflow.draft)
    const problems = validate(workflow.draft, await eligibility(db, accountId))
    if (problems.length) throw new HttpError(409, `Not published: ${problems.map(p => p.message).join('; ')}`)
    const { rows: [version] } = await db.query(
      `INSERT INTO workflow_version (id, workflow_id, number, definition)
       VALUES ($1, $2, (SELECT coalesce(max(number), 0) + 1 FROM workflow_version WHERE workflow_id = $2), $3)
       RETURNING id, number`, [newId('wfv'), id, workflow.draft])
    await db.query('UPDATE workflow SET unpublished_at = NULL WHERE id = $1', [id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'publish', detail: { version: version.number } })
    return version
  })
}

/** No new run can start on it. Runs that are going keep their version, and publishing again brings it back. */
export async function unpublish (pool, accountId, id) {
  return transaction(pool, async db => {
    const workflow = await ownedWorkflow(db, accountId, id, true)
    const { rows: [{ versions }] } = await db.query('SELECT count(*)::int AS versions FROM workflow_version WHERE workflow_id = $1', [id])
    if (!versions) throw new HttpError(409, 'It was never published')
    await db.query('UPDATE workflow SET unpublished_at = coalesce(unpublished_at, now()) WHERE id = $1', [workflow.id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'unpublish' })
    return { id }
  })
}

/** Gone from the lists. Its finished runs stay readable. A run that is still going has to be stopped first. */
export async function removeWorkflow (pool, accountId, id) {
  return transaction(pool, async db => {
    await ownedWorkflow(db, accountId, id, true)
    const { rows: [{ going }] } = await db.query(
      `SELECT count(*)::int AS going FROM run r JOIN workflow_version v ON v.id = r.version_id
       WHERE v.workflow_id = $1 AND r.status = 'running'`, [id])
    if (going) throw new HttpError(409, 'A run of it is still going. Stop the run first')
    await db.query('UPDATE workflow SET removed_at = now() WHERE id = $1', [id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'remove' })
    return { id }
  })
}

/** A library workflow becomes a workflow of the project: its own copy, runnable at once when the library one is published. */
export async function addToProject (pool, accountId, id, input) {
  return transaction(pool, async db => {
    const source = await ownedWorkflow(db, accountId, id, true)
    if (source.project_id) throw new HttpError(409, 'Only a workflow of the library can be added to a project')
    const projectId = await projectForMember(db, accountId, input?.projectId)
    if (!projectId) throw new HttpError(400, 'Choose a project')
    // A library workflow that is in use brings what was published, so that the copy can run at once.
    const { rows: [published] } = source.unpublished_at ? { rows: [] } : await db.query(
      'SELECT definition FROM workflow_version WHERE workflow_id = $1 ORDER BY number DESC LIMIT 1', [id])
    const copy = newId('wf')
    const draft = published?.definition ?? source.draft
    await workflowRoles(db, accountId, projectId, draft)
    await db.query('INSERT INTO workflow (id, account_id, name, draft, project_id, source_id, author_account) VALUES ($1,$2,$3,$4,$5,$6,$2)',
      [copy, accountId, await freeName(db, accountId, projectId, source.name), draft, projectId, id])
    if (published) {
      await db.query('INSERT INTO workflow_version (id, workflow_id, number, definition) VALUES ($1,$2,1,$3)', [newId('wfv'), copy, published.definition])
    }
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id: copy, action: 'copy', detail: { sourceId: id, projectId } })
    return { id: copy }
  })
}

/** Take the library version of the draft over the copy's own. Nothing is published by it. */
export async function takeLibraryVersion (pool, accountId, id) {
  return transaction(pool, async db => {
    const copy = await ownedWorkflow(db, accountId, id, true)
    const { rows: [source] } = copy.source_id
      ? await db.query('SELECT draft FROM workflow WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [copy.source_id, accountId])
      : { rows: [] }
    if (!source) throw new HttpError(409, 'There is no library workflow to take it from')
    await workflowRoles(db, accountId, copy.project_id, source.draft)
    await db.query('UPDATE workflow SET draft = $2 WHERE id = $1', [id, source.draft])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'take_library', detail: { sourceId: copy.source_id } })
    return { id }
  })
}

const FORMAT = 'nightshift-workflow'
const FORMAT_VERSION = 3

/** Export settings (v2) or named roles (v3) only when used. Never include local role IDs or history. */
export async function exportWorkflow (pool, accountId, id) {
  const workflow = await ownedWorkflow(pool, accountId, id)
  const definition = normalize(workflow.draft)
  const hasSettings = definition.steps.some(step => step.settings && Object.keys(step.settings).length > 0)
  const named = await workflowRoles(pool, accountId, workflow.project_id, definition)
  const keys = [...named.keys()]
  const roles = [...named.values()].map(({ name, prompt, settings }) => ({ name, prompt, settings }))
  for (const step of definition.steps) {
    if (!step.roleId) continue
    step.roleIndex = keys.indexOf(step.roleId)
    delete step.roleId
  }
  return { format: FORMAT, version: roles.length ? 3 : hasSettings ? 2 : 1, name: workflow.name, definition,
    ...(roles.length ? { roles } : {}) }
}

/** A shared file becomes a draft of the library, or of a project. A name that is taken gets a number. */
export async function importWorkflow (pool, accountId, document, input = {}) {
  if (document?.format !== FORMAT) throw new HttpError(400, 'This is not a NightShift workflow file')
  if (!Number.isInteger(document.version) || document.version < 1) throw new HttpError(400, 'The file has no format version')
  if (document.version > FORMAT_VERSION) {
    throw new HttpError(422, `The file is in format ${document.version}. This NightShift reads format ${FORMAT_VERSION}: update it, then import again`)
  }
  if (!Array.isArray(document.definition?.steps) || !document.definition.steps.length) throw new HttpError(400, 'The file has no steps')
  if (document.definition.steps.length > 30) throw new HttpError(400, 'A workflow has 1 to 30 steps')
  const draft = normalize(document.definition, document.version >= 2)
  return transaction(pool, async db => {
    const projectId = await ownedProject(db, accountId, input?.projectId)
    // File references are local indices only. An imported document can never bind an account's existing ID.
    const imported = new Map()
    if (document.version === 3) {
      if (!Array.isArray(document.roles) || !document.roles.length || document.roles.length > 30) throw new HttpError(400, 'Invalid role list')
      if (input.confirmRoles !== true) throw new HttpError(409, 'Review and confirm the roles before importing')
    }
    for (const [i, step] of draft.steps.entries()) {
      delete step.roleId
      const index = document.definition.steps[i]?.roleIndex
      if (index === undefined || document.version < 3) continue
      if (step.kind !== 'agent' || !Number.isInteger(index) || index < 0 || index >= document.roles.length) throw new HttpError(400, 'Invalid step role')
      if (!imported.has(index)) imported.set(index, await createRole(db, accountId, document.roles[index], projectId, { imported: true }))
      step.roleId = imported.get(index).id
    }
    if (document.version === 3 && imported.size !== document.roles.length) throw new HttpError(400, 'Unused workflow role')
    const id = newId('wf')
    await db.query('INSERT INTO workflow (id, account_id, name, draft, project_id, author_account) VALUES ($1,$2,$3,$4,$5,$2)',
      [id, accountId, await freeName(db, accountId, projectId, document.name), draft, projectId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'workflow', id, action: 'import', detail: { projectId } })
    return { id }
  })
}

/** Start a run inside an existing transaction (supports pinned workflow version for Cockpit nested steps). */
export async function startRunIn (db, accountId, requestKey, input = {}) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required')
  }
  const { rows: [known] } = await db.query('SELECT id FROM run WHERE account_id = $1 AND request_key = $2',
    [accountId, requestKey])
  if (known) return { id: known.id, existing: true }
  const { rows: [workflow] } = await db.query(
    `SELECT w.* FROM workflow w WHERE w.id = $1 AND w.removed_at IS NULL
      AND (w.account_id = $2 OR ${projectMembership('w.project_id', '$2')})`, [input.workflowId, accountId])
  if (!workflow) throw new HttpError(404, 'Unknown workflow')
  if (workflow.unpublished_at && !input.versionId) throw new HttpError(409, 'The workflow is unpublished. Publish it first')
  const { rows: [version] } = input.versionId
    ? await db.query('SELECT id, definition FROM workflow_version WHERE id = $1 AND workflow_id = $2', [input.versionId, input.workflowId])
    : await db.query('SELECT id, definition FROM workflow_version WHERE workflow_id = $1 ORDER BY number DESC LIMIT 1', [input.workflowId])
  if (!version) throw new HttpError(409, 'Publish the workflow first')
  const { rows: [item] } = await db.query(
    `SELECT w.*, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id
     FROM work_item w JOIN repository r ON r.id = w.repository_id
     LEFT JOIN project_repository p ON p.id = w.project_repository_id
     WHERE w.id = $1 AND (w.account_id = $2 OR ${projectMembership('CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END', '$2')}) FOR UPDATE OF w`,
    [input.workItemId, accountId])
  if (!item) throw new HttpError(404, 'Unknown work item')
  if (!['ready', 'implementing'].includes(item.state)) throw new HttpError(409, 'Mark the work item ready first')
  if (workflow.project_id && item.project_id !== workflow.project_id) {
    throw new HttpError(409, 'The work item is not in the project of this workflow')
  }
  const problems = validate(version.definition, await eligibility(db, accountId))
  if (problems.length) throw new HttpError(409, problems.map(p => p.message).join('; '))
  const id = newId('run')
  const roles = await workflowRoles(db, workflow.account_id, workflow.project_id, version.definition)
  const snapshots = Object.fromEntries(version.definition.steps.filter(s => s.roleId).map(s =>
    [s.id, snapshot(roles.get(s.roleId), s.role === 'review' ? 'reviewer' : 'worker')]))
  const defaults = await repositoryDefaults(db, accountId, item.project_repository_id ?? item.repository_id)
  const repoId = input.repositoryId || item.repository_id
  await db.query(
    `INSERT INTO run (id, account_id, request_key, version_id, work_item_id, repository_id, priority, author_account, worker_defaults, role_snapshots)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$2,$8,$9)`,
    [id, accountId, requestKey, version.id, item.id, repoId, ['normal', 'high', 'urgent'].indexOf(input.priority ?? 'normal'), defaults, snapshots])
  await record(db, { owner: accountId, by: person(accountId), subject: 'run', id, action: 'start', detail: { workflowId: input.workflowId, workItemId: item.id, versionId: version.id } })
  if (item.state === 'ready') await move(db, item, 'implementing', accountId)
  return { id, existing: false }
}

/** Run one work item through the newest published version. */
export async function startRun (pool, accountId, requestKey, input = {}) {
  const result = await transaction(pool, db => startRunIn(db, accountId, requestKey, input))
  await advance(pool, result.id)
  return result
}

export async function runDetail (pool, accountId, id) {
  const { rows: [run] } = await pool.query(
    `SELECT r.*, CASE WHEN p.id IS NULL THEN repo.project_id ELSE p.project_id END AS project_id, v.number AS version, v.definition, w.name, i.title AS item, i.number AS item_number
     FROM run r JOIN workflow_version v ON v.id = r.version_id JOIN workflow w ON w.id = v.workflow_id
     JOIN work_item i ON i.id = r.work_item_id JOIN repository repo ON repo.id = r.repository_id
                LEFT JOIN project_repository p ON p.id = i.project_repository_id
     WHERE r.id = $1 AND (r.account_id = $2 OR
       ${projectMembership('CASE WHEN p.id IS NULL THEN repo.project_id ELSE p.project_id END', '$2')})`, [id, accountId])
  if (!run) throw new HttpError(404, 'Unknown run')
  const { rows: steps } = await pool.query(
    `SELECT s.step_id, s.iteration, s.current, s.status, s.task_id, s.output, s.started_at, s.finished_at, s.decided_account,
            t.number AS task_number, t.status AS task_status, t.status_reason, t.instruction AS input,
            a.agent, a.launch, coalesce(a.agent_role, t.agent_role) - 'prompt' - 'settings' - 'builtin' AS role, d.name AS computer, t.routing, t.mode, t.project_repository_id, t.required_labels,
            t.required_commit, t.fallback_agents, t.agent AS requested_agent, t.worker_settings, a.result->'usage'->>'totalTokens' AS tokens, a.cost->>'usd' AS usd,
            (SELECT count(*)::int FROM approval p WHERE p.attempt_id = a.id AND p.status = 'pending') AS questions
     FROM run_step s LEFT JOIN task t ON t.id = s.task_id
     LEFT JOIN attempt a ON a.task_id = t.id AND (a.id = s.attempt_id OR (s.attempt_id IS NULL AND t.status <> 'waiting' AND a.generation = t.generation))
     LEFT JOIN device d ON d.id = a.device_id
     WHERE s.run_id = $1 ORDER BY s.started_at, s.iteration`, [id])
  const waiting = await automaticWaits(pool, run.account_id, steps.filter(s => s.status === 'active')
    .map(s => ({ ...s, id: s.task_id, status: s.task_status, agent: s.requested_agent })))
  const detail = steps.map(({ routing, mode, project_repository_id, required_labels, required_commit,
    fallback_agents, requested_agent, worker_settings, ...step }) => ({
    ...step, status_reason: step.status === 'active' ? waiting.get(step.task_id) ?? step.status_reason : null
  }))
  const { role_snapshots, ...publicRun } = run
  return { ...publicRun, steps: detail }
}

/** A project member passes or refuses an approval gate. */
export async function decide (pool, accountId, runId, stepId, { approve } = {}) {
  await transaction(pool, async db => {
    const run = await lockRun(db, runId)
    if (!run) throw new HttpError(404, 'Unknown run')
    await check(db, { account: accountId }, 'member', 'run', [runId])
    const done = await db.query(
      `UPDATE run_step SET status = $3, finished_at = now(), decided_account = $4
       WHERE run_id = $1 AND step_id = $2 AND current AND status = 'waiting'`, [runId, stepId, approve ? 'passed' : 'failed', accountId])
    if (!done.rowCount) throw new HttpError(409, 'This approval is not waiting')
    const by = person(accountId)
    const detail = { stepId, approve: Boolean(approve) }
    await record(db, { owner: run.account_id, by, subject: 'run', id: runId, action: 'gate', detail })
    await recordProjectRunAction(db, runId, by, 'answer_workflow_gate', detail)
  })
  await advance(pool, runId)
  return { id: runId }
}

async function recordProjectRunAction (db, runId, by, action, detail = {}) {
  const { rows: [project] } = await db.query(
    `SELECT p.id, p.account_id FROM run r
     JOIN work_item i ON i.id = r.work_item_id JOIN repository repo ON repo.id = r.repository_id
     LEFT JOIN project_repository logical ON logical.id = i.project_repository_id
     JOIN project p ON p.id = CASE WHEN logical.id IS NULL THEN repo.project_id ELSE logical.project_id END
     WHERE r.id = $1`, [runId])
  if (project) await record(db, { owner: project.account_id, by, subject: 'project', id: project.id,
    action, detail: { runId, ...detail } })
}

export async function stopRun (pool, accountId, runId) {
  const by = person(accountId)
  const { owner, tasks } = await transaction(pool, async db => {
    const run = await lockRun(db, runId)
    if (!run) throw new HttpError(404, 'Unknown run')
    await check(db, { account: accountId }, 'member', 'run', [runId])
    const owner = run.account_id
    if (run.status !== 'running') return { owner, tasks: [] }
    await record(db, { owner, by, subject: 'run', id: runId, action: 'stop' })
    await recordProjectRunAction(db, runId, by, 'stop_workflow_run')
    const tasks = await finishRun(db, run, 'stopped', owner === accountId ? 'Stopped by the owner' : 'Stopped by a project member')
    return { owner, tasks }
  })
  await cancelAll(pool, owner, tasks, by)
  return { id: runId }
}

const lockRun = async (db, id, skip = false) => (await db.query(
  `SELECT * FROM run WHERE id = $1 FOR UPDATE ${skip ? 'SKIP LOCKED' : ''}`, [id])).rows[0]

/** End a run. Returns the tasks that still have to be told to stop. */
async function finishRun (db, run, status, reason) {
  await db.query('UPDATE run SET status = $2, reason = $3, finished_at = now() WHERE id = $1', [run.id, status, reason])
  const { rows } = await db.query(
    `UPDATE run_step s SET status = 'stopped', finished_at = now() WHERE s.run_id = $1 AND s.current
       AND s.status IN ('active','waiting') RETURNING s.task_id`, [run.id])
  return rows.map(r => r.task_id).filter(Boolean)
}

async function cancelAll (pool, accountId, taskIds, by) {
  for (const id of taskIds) await cancelTask(pool, accountId, id, by).catch(error => { if (error.status !== 409) throw error })
}

/** Advance every run that is still going. */
export async function advanceRuns (pool) {
  const { rows } = await pool.query(`SELECT id FROM run WHERE status = 'running'`)
  for (const { id } of rows) await advance(pool, id)
}

export async function advance (pool, runId) {
  const { cancel, accountId } = await transaction(pool, async db => {
    const run = await lockRun(db, runId, true)
    if (!run || run.status !== 'running') return { cancel: [] }
    const { rows: [{ definition }] } = await db.query('SELECT definition FROM workflow_version WHERE id = $1',
      [run.version_id])
    return { cancel: await pass(db, run, definition.steps), accountId: run.account_id }
  })
  // Automatic cancellations (budget limit, failed sibling, repair) are recorded as system, never a person.
  await cancelAll(pool, accountId, cancel, system('workflow'))
}

async function currentSteps (db, runId) {
  const { rows } = await db.query('SELECT * FROM run_step WHERE run_id = $1 AND current', [runId])
  return new Map(rows.map(row => [row.step_id, row]))
}

/** One pass: collect finished tasks, repair or fail, then start what is ready. */
async function pass (db, run, steps) {
  let rows = await currentSteps(db, run.id)

  for (const step of steps) {
    const row = rows.get(step.id)
    if (row?.status !== 'active') continue
    const { rows: [task] } = await db.query('SELECT * FROM task WHERE id = $1', [row.task_id])
    // A step that a limit keeps from starting ends the run and names the limit.
    if (task.status === 'waiting' && task.status_reason?.startsWith('Stopped by the')) {
      return finishRun(db, run, 'stopped', `${step.name}: ${task.status_reason}`)
    }
    if (!FINISHED.includes(task.status)) continue
    if (task.status === 'cancelled') return finishRun(db, run, 'stopped', `${step.name} was stopped`)
    const { rows: [attempt] } = await db.query(
      'SELECT id, result FROM attempt WHERE task_id = $1 AND generation = $2', [task.id, task.generation])
    const summary = attempt?.result?.summary ?? ''
    const verdict = parseVerdict(summary)
    const passed = task.status === 'succeeded' && (step.role !== 'review' || verdict === 'approve')
    const output = step.kind === 'check' || (!passed && task.status !== 'succeeded')
      ? [attempt?.result?.test ? `Exit ${attempt.result.test.exitCode}\n${String(attempt.result.test.output ?? '')}` : task.status_reason, summary].filter(Boolean).join('\n')
      : step.role === 'review' && !verdict
        ? `${verdictLines(summary).length > 1 ? 'The review gave more than one verdict.' : 'The review gave no verdict.'}\n${summary}`
        : summary
    await db.query(`UPDATE run_step SET status = $4, output = $5, finished_at = now(), attempt_id = $6
      WHERE run_id = $1 AND step_id = $2 AND iteration = $3`,
    [run.id, step.id, row.iteration, passed ? 'passed' : 'failed', output.slice(-CONTEXT), attempt?.id ?? null])
  }

  rows = await currentSteps(db, run.id)
  for (const step of steps) {
    const row = rows.get(step.id)
    if (row?.status !== 'failed') continue
    if (step.retry) {
      const { rows: [{ failures }] } = await db.query(
        `SELECT count(*)::int AS failures FROM run_step WHERE run_id = $1 AND step_id = $2 AND status = 'failed'`,
        [run.id, step.id])
      if (failures <= step.retry.max) {
        return repair(db, run, steps, step, row, rows)
      }
      return finishRun(db, run, 'failed', `${step.name} still fails after ${step.retry.max} repair${step.retry.max > 1 ? 's' : ''}`)
    }
    if (!steps.some(s => s.after.some(e => e.step === step.id && e.on === 'failed'))) {
      return finishRun(db, run, 'failed', `${step.name} ${step.kind === 'approval' ? 'was refused' : 'failed'}`)
    }
  }

  // Start or skip everything whose dependencies are settled. Skipping can settle more, so repeat.
  for (let changed = true; changed;) {
    changed = false
    for (const step of steps) {
      if (rows.has(step.id)) continue
      const before = step.after.map(edge => ({ edge, row: rows.get(edge.step) }))
      if (before.some(({ row }) => !row || row.status === 'active' || row.status === 'waiting')) continue
      const open = before.every(({ edge, row }) => row.status === edge.on)
      const started = open ? await start(db, run, steps, step, rows) : { status: 'skipped' }
      const { rows: [{ n }] } = await db.query(
        'SELECT count(*)::int AS n FROM run_step WHERE run_id = $1 AND step_id = $2', [run.id, step.id])
      const { rows: [row] } = await db.query(
        `INSERT INTO run_step (run_id, step_id, iteration, status, task_id) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [run.id, step.id, n + 1, started.status, started.taskId ?? null])
      rows.set(step.id, row)
      changed = true
    }
  }

  if (steps.every(s => ['passed', 'failed', 'skipped'].includes(rows.get(s.id)?.status))) {
    return finishRun(db, run, 'succeeded', null)
  }
  return []
}

/** Send the failure back to the implement step. It and everything after it run again; history stays. */
async function repair (db, run, steps, failed, failedRow, rows) {
  const target = steps.find(s => s.id === failed.retry.step)
  const redo = steps.filter(s => s.id === target.id || ancestors(steps, s.id).has(target.id)).map(s => s.id)
  const row = rows.get(target.id)
  const { rows: [task] } = await db.query('SELECT * FROM task WHERE id = $1 FOR UPDATE', [row.task_id])
  // Work still looking at the revision being replaced is stopped.
  const { rows: superseded } = await db.query(
    `UPDATE run_step SET status = 'stopped', finished_at = now()
     WHERE run_id = $1 AND step_id = ANY($2) AND current AND status IN ('active','waiting') RETURNING task_id`,
    [run.id, redo])
  await db.query('UPDATE run_step SET current = false WHERE run_id = $1 AND step_id = ANY($2)', [run.id, redo])
  const iteration = row.iteration + 1
  await queueAttempt(db, task, {
    requestKey: `${run.id}-${target.id}-${iteration}`.slice(0, 100),
    body: `${failed.name} did not pass. Correct the change.\n\n${failedRow.output ?? ''}`.slice(0, 20000),
    mode: 'change',
    data: {},
    ...stepLaunch(run, target),
    by: system('workflow')
  })
  await db.query(`INSERT INTO run_step (run_id, step_id, iteration, status, task_id) VALUES ($1,$2,$3,'active',$4)`,
    [run.id, target.id, iteration, task.id])
  return superseded.map(r => r.task_id).filter(Boolean)
}

/** The newest commit of the change made so far in this run. */
async function changeOf (db, run) {
  const { rows: [change] } = await db.query(
    `SELECT a.result->>'headCommit' AS head, a.base_commit AS base, t.id AS task_id, t.repository_id FROM run_step s
     JOIN task t ON t.id = s.task_id JOIN attempt a ON a.task_id = t.id AND a.generation = t.generation
     WHERE s.run_id = $1 AND t.mode = 'change' AND a.result->>'headCommit' ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'
     ORDER BY s.started_at DESC LIMIT 1`, [run.id])
  return change
}

function stepLaunch (run, step) {
  const [agent, ...fallbackAgents] = step.agents ?? []
  const role = Object.hasOwn(run.role_snapshots, step.id) ? run.role_snapshots[step.id] : null
  const options = roleOptions(run.worker_defaults, role, step.settings, [agent, ...fallbackAgents].filter(Boolean))
  return { options, role, agent, fallbackAgents }
}

async function start (db, run, steps, step, rows) {
  if (step.kind === 'approval') return { status: 'waiting' }
  const { rows: [item] } = await db.query('SELECT * FROM work_item WHERE id = $1', [run.work_item_id])
  const { rows: criteria } = await db.query(
    'SELECT id, body, check_command FROM criterion WHERE work_item_id = $1 AND removed_at IS NULL ORDER BY position',
    [item.id])
  const change = await changeOf(db, run)

  // A later implement step continues the same branch and session.
  if (step.role === 'implement' && change) {
    const { rows: [task] } = await db.query('SELECT * FROM task WHERE id = $1 FOR UPDATE', [change.task_id])
    const iteration = await iterations(db, run, step) + 1
    await queueAttempt(db, task, {
      requestKey: `${run.id}-${step.id}-${iteration}`.slice(0, 100), body: step.instruction, mode: 'change', data: {}, by: system('workflow'),
      labels: step.labels ?? [], requiredCommit: change.head, ...stepLaunch(run, step)
    })
    return { status: 'active', taskId: task.id }
  }

  // Everything produced on the way here, also across approval gates.
  const before = ancestors(steps, step.id)
  const earlier = steps.filter(s => before.has(s.id) && rows.get(s.id)?.output)
    .map(s => `Result of ${s.name}:\n${rows.get(s.id).output.slice(-CONTEXT / 2)}`)
  const command = step.command || criteria.find(c => c.check_command)?.check_command || 'true'
  const instruction = step.kind === 'check'
    ? `${step.name}: ${step.command}`
    : [
        step.instruction,
        `Work item: ${item.title}\n${item.description}`,
        criteria.length ? `Acceptance criteria:\n${criteria.map(c => `- ${c.body}`).join('\n')}` : '',
        ...earlier,
        step.role === 'review'
          ? `Review the change from ${change?.base} to ${change?.head} (git diff). Do not change files.\n` +
            'End your answer with exactly one line: "VERDICT: approve" or "VERDICT: changes".'
          : step.role === 'plan' ? 'Describe the plan. Do not change files.' : ''
      ].filter(Boolean).join('\n\n').slice(0, 20000)

  const mode = step.kind === 'check' ? 'check' : step.role === 'implement' ? 'change' : 'investigate'
  const [agent, ...fallbackAgents] = step.agents ?? []
  const task = await insertTask(db, run.account_id, `${run.id}-${sha256(step.id).slice(0, 12)}-${await iterations(db, run, step)}`, {
    repositoryId: change?.repository_id ?? run.repository_id,
    projectRepository: item.project_repository_id,
    ...(step.labels?.length ? { routing: { computer: 'any', labels: step.labels } } : {}),
    requiredCommit: change?.head,
    instruction,
    testCommand: command,
    baseRef: mode === 'change' ? null : change?.head ?? null,
    agent,
    fallbackAgents,
    ...(step.kind === 'agent' ? {
      settings: step.settings,
      defaults: run.worker_defaults,
      snapshot: step.roleId && Object.hasOwn(run.role_snapshots, step.id) ? run.role_snapshots[step.id] : null
    } : {}),
    mode,
    priority: ['normal', 'high', 'urgent'][run.priority],
    workItemId: item.id,
    criteria: criteria.filter(c => c.check_command === command && mode !== 'investigate').map(c => c.id),
    ...(step.role === 'review' && change?.head ? { data: { reviewReadOnly: true } } : {})
  }, system('workflow'))
  await db.query('UPDATE task SET run_id = $2 WHERE id = $1', [task.id, run.id])
  return { status: 'active', taskId: task.id }
}

const iterations = async (db, run, step) => (await db.query(
  'SELECT count(*)::int AS n FROM run_step WHERE run_id = $1 AND step_id = $2', [run.id, step.id])).rows[0].n
