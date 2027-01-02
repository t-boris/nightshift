// Owner operations on tasks (F08, F55), approvals (F25), repositories (F58) and revocation (F12).
import { canonical, newId, sha256 } from '../shared/protocol.mjs'
import { readSnapshot, transaction } from './db.mjs'
import { computer, person, record } from './activity.mjs'
import { check } from './access.mjs'
import { HttpError } from './errors.mjs'
import { assessRisk } from './risk.mjs'
import { lockDevice, PRIORITIES } from './scheduler.mjs'
import { automaticWait, automaticWaits, moveOptions, routingOf } from './routing.mjs'
import { repositoryDefaults, resolveWorkerSettings, settingsForAgent, workerSettings } from './worker-settings.mjs'
import { roleOptions, snapshot, scopedRole } from './roles.mjs'
import { ruleFor, sanitizeApprovalDetail, scopedRule, scopeLabels } from './rules.mjs'
import { conciergeMode } from './agents.mjs'
import { agentsWithSkillNames } from './device-row.mjs'

const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}

const agentId = value => {
  if (value === undefined || value === null || value === '') return null
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(value)) throw new HttpError(400, 'Unknown agent')
  return value
}

/** Append one command to the device outbox inside the caller's transaction. */
export async function appendCommand (db, deviceId, attemptId, body) {
  // This takes the computer's row, so a caller holds the computer's lock BEFORE any task or request it locked: lockDevice,
  // then the task (or the repository), then the approval. An ingest and the tick of the managers keep that order; a writer
  // that locks a task first and writes a command last can wait for one that holds the computer and wants the task.
  const { rows } = await db.query(
    'UPDATE device SET next_command_seq = next_command_seq + 1 WHERE id = $1 RETURNING next_command_seq - 1 AS seq',
    [deviceId])
  const id = newId('cmd')
  await db.query('INSERT INTO command (device_id, seq, id, attempt_id, body) VALUES ($1,$2,$3,$4,$5)',
    [deviceId, rows[0].seq, id, attemptId, body])
}

/** Lock the computer that works on a task, before the task is locked. Does nothing for a task that nobody works on. */
export async function lockComputerOf (db, taskId, accountId) {
  const { rows: [open] } = await db.query(
    `SELECT a.device_id FROM attempt a JOIN task t ON t.id = a.task_id WHERE t.id = $1 AND t.account_id = $2 AND a.state = 'open'`,
    [taskId, accountId])
  if (open) await lockDevice(db, open.device_id)
  return open?.device_id ?? null
}

const priorityOf = value => {
  if (value === undefined || value === null || value === '') return 0
  const index = PRIORITIES.indexOf(value)
  if (index < 0) throw new HttpError(400, 'Priority is normal, high or urgent')
  return index
}

/** Move a waiting task in the queue. */
export async function setPriority (pool, accountId, taskId, { priority } = {}) {
  const level = priorityOf(priority)
  return transaction(pool, async db => {
    const done = await db.query('UPDATE task SET priority = $3, updated_at = now() WHERE id = $1 AND account_id = $2',
      [taskId, accountId, level])
    if (!done.rowCount) throw new HttpError(404, 'Unknown task')
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'priority', detail: { priority: priority || 'normal' } })
    return { priority: priority || 'normal' }
  })
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export const MODES_OF_PERMISSION = ['ask', 'auto', 'full']

/** Which agent is the concierge, and the model and mode of each agent in that role. */
function conciergeSettings (input) {
  const agent = agentId(input?.agent)
  const perAgent = (values, valid, message) => Object.fromEntries(Object.entries(values ?? {})
    .filter(([, value]) => value !== '' && value !== null)
    .map(([id, value]) => {
      if (!agentId(id) || !valid(value)) throw new HttpError(400, message)
      return [id, value]
    }))
  return {
    ...(agent ? { agent } : {}),
    models: perAgent(input?.models, v => typeof v === 'string' && /^[\w.:/-]{1,80}$/.test(v), 'Unknown model name'),
    modes: perAgent(input?.modes, v => MODES_OF_PERMISSION.includes(v), 'The mode is ask, auto or full')
  }
}

/**
 * What the owner allows this computer to do. Stored by the service, so a tightened limit
 * applies before the next assignment whether it was set on the site or on the computer.
 */
/**
 * Change what a computer may do: on the site by its owner (`by` a person), or on the computer itself (`by` the computer,
 * see activity.mjs). The change and its history are one.
 */
export async function setLimits (pool, accountId, deviceId, input = {}, by = person(accountId)) {
  const set = []
  // What the history keeps: the values that were set, and only the names of the larger ones.
  const detail = {}
  const values = [deviceId, accountId]
  const column = (name, value) => set.push(`${name} = $${values.push(value)}`)
  if (input.slots !== undefined) {
    const slots = Number(input.slots)
    if (!Number.isInteger(slots) || slots < 1 || slots > 8) throw new HttpError(400, 'Slots must be 1 to 8')
    column('slots', slots)
    detail.slots = slots
  }
  if (input.hours !== undefined) {
    const { from, to, zone } = input.hours ?? {}
    if (input.hours !== null) {
      if (!TIME.test(from ?? '') || !TIME.test(to ?? '')) throw new HttpError(400, 'Hours are written HH:MM')
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone }).format()
        if (!zone) throw new Error()
      } catch {
        throw new HttpError(400, 'Unknown time zone')
      }
    }
    column('hours_from', from ?? null)
    column('hours_to', to ?? null)
    column('hours_zone', zone ?? null)
    detail.hours = input.hours === null ? null : { from, to, zone }
  }
  if (input.allowedAgents !== undefined) {
    const list = input.allowedAgents
    if (list !== null && (!Array.isArray(list) || list.length > 20)) throw new HttpError(400, 'Agents must be a list')
    column('allowed_agents', list && list.map(agentId).filter(Boolean))
    detail.allowedAgents = list && list.map(agentId).filter(Boolean)
  }
  if (input.paused !== undefined) {
    column('paused', Boolean(input.paused))
    detail.paused = Boolean(input.paused)
  }
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100) throw new HttpError(400, 'A computer needs a name of up to 100 characters')
    column('name', input.name.trim())
    detail.name = input.name.trim()
  }
  if (input.concierge !== undefined) {
    const concierge = conciergeSettings(input.concierge)
    column('concierge_settings', concierge)
    detail.concierge = concierge
  }
  if (input.allowRules !== undefined) {
    const rules = input.allowRules
    if (!Array.isArray(rules) || rules.length > 200 ||
        !rules.every(r => r?.files === true || typeof r?.command === 'string' || (r?.projectId && r?.rule))) {
      throw new HttpError(400, 'Rules must be a list')
    }
    // Rules are made only with "Always allow" on a real request. Here they can only be taken away.
    const kept = values.push(JSON.stringify(rules))
    set.push(`allow_rules = (SELECT coalesce(jsonb_agg(rule), '[]'::jsonb) FROM jsonb_array_elements(allow_rules) rule
      WHERE EXISTS (SELECT FROM jsonb_array_elements($${kept}::jsonb) k WHERE k = rule))`)
    set.push(`project_rules = CASE WHEN project_rules IS NULL THEN NULL ELSE
      (SELECT coalesce(jsonb_agg(rule), '[]'::jsonb) FROM jsonb_array_elements(project_rules) rule
       WHERE EXISTS (SELECT FROM jsonb_array_elements($${kept}::jsonb) k WHERE k = rule)) END`)
  }
  if (!set.length) throw new HttpError(400, 'Nothing to change')
  return transaction(pool, async db => {
    const { rows: [existing] } = await db.query(
      `SELECT jsonb_array_length(allow_rules) + jsonb_array_length(coalesce(project_rules, '[]'::jsonb)) AS rules_before
       FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE`,
      [deviceId, accountId])
    if (!existing) throw new HttpError(404, 'Unknown or revoked device')
    const { rows: [updated] } = await db.query(
      `UPDATE device SET ${set.join(', ')} WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL
       RETURNING jsonb_array_length(allow_rules) + jsonb_array_length(coalesce(project_rules, '[]'::jsonb)) AS rules_after`, values)
    if (!updated) throw new HttpError(404, 'Unknown or revoked device')
    if (input.allowRules !== undefined) {
      detail.allowRules = {
        before: existing.rules_before,
        after: updated.rules_after,
        removed: existing.rules_before - updated.rules_after
      }
    }
    await record(db, { owner: accountId, by, subject: 'device', id: deviceId, action: 'limits', detail })
    return { id: deviceId }
  })
}

const rulesRevision = rules => sha256(canonical(rules))

/** Modify exactly one stored grant. A stale list cannot delete another grant or undo a concurrent edit. */
export async function changeRule (pool, accountId, deviceId, { action, index, revision, projectId }) {
  return transaction(pool, async db => {
    const device = await lockDevice(db, deviceId)
    if (!device || device.account_id !== accountId) throw new HttpError(404, 'Unknown computer')
    if (action !== 'narrow' && action !== 'remove') throw new HttpError(400, 'Choose narrow or remove')
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw new HttpError(400, 'Choose a valid rule')
    const globalRules = [...(device.allow_rules ?? [])]
    const projectRules = [...(device.project_rules ?? [])]
    const combined = [...globalRules, ...projectRules]
    if (revision !== rulesRevision(combined)) throw new HttpError(409, 'The rules have changed. Check the list and try again.')
    if (!combined[index]) throw new HttpError(404, 'Unknown rule')
    const entry = combined[index]
    const isScoped = index >= globalRules.length || Boolean(entry.projectId)
    if (action === 'narrow') {
      if (isScoped) throw new HttpError(409, 'This rule is already limited to a project')
      if (!projectId || typeof projectId !== 'string') throw new HttpError(400, 'Choose a project')
      const project = await db.query('SELECT id FROM project WHERE id = $1 AND account_id = $2 FOR KEY SHARE', [projectId, accountId])
      if (!project.rowCount) throw new HttpError(404, 'Unknown project')
      const limited = scopedRule(entry, projectId, accountId)
      globalRules.splice(index, 1)
      if (!projectRules.some(r => canonical(r) === canonical(limited))) projectRules.push(limited)
    } else if (index < globalRules.length) {
      globalRules.splice(index, 1)
    } else {
      projectRules.splice(index - globalRules.length, 1)
    }
    const nextProjectRules = device.project_rules === null && !projectRules.length ? null : JSON.stringify(projectRules)
    await db.query('UPDATE device SET allow_rules = $2, project_rules = $3 WHERE id = $1',
      [deviceId, JSON.stringify(globalRules), nextProjectRules])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'device', id: deviceId, action: 'allow_rule_' + action,
      detail: { projectId: action === 'narrow' ? projectId : entry.projectId, total: globalRules.length + projectRules.length }
    })
    return { id: deviceId }
  })
}

const MODES = ['change', 'investigate', 'check', 'decision', 'concierge']
// These have no check to run.
const UNCHECKED = ['investigate', 'decision', 'concierge']

/**
 * Persist a task inside the caller's transaction. The same request key and payload returns the original
 * task; the same key with a different payload is refused.
 */
export async function insertTask (db, accountId, requestKey, input, by = person(accountId)) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required')
  }
  const mode = MODES.includes(input?.mode) ? input.mode : 'change'
  const routing = routingOf(input?.routing)
  const payload = {
    routing,
    repositoryId: text(input?.repositoryId, 'Repository', 100),
    instruction: text(input?.instruction, 'Task', 20000),
    testCommand: UNCHECKED.includes(mode) ? null : text(input?.testCommand, 'Test command', 2000),
    baseRef: input?.baseRef ? text(input.baseRef, 'Base ref', 200) : null,
    // Left out of the hash when not chosen, so that requests made before these existed still match.
    agent: agentId(input?.agent) ?? undefined,
    mode: mode === 'change' ? undefined : mode,
    workItemId: input?.workItemId ?? undefined,
    priority: priorityOf(input?.priority) || undefined,
    fallbackAgents: input?.fallbackAgents?.length ? input.fallbackAgents.map(agentId).filter(Boolean) : undefined,
    ...(input?.roleId && { roleId: input.roleId }),
    data: input?.data
  }
  if (payload.baseRef && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(payload.baseRef)) {
    throw new HttpError(400, 'Base ref may contain letters, digits and ._/-')
  }
  const choices = workerSettings(input?.settings)
  const hash = sha256(canonical(Object.keys(choices).length ? { ...payload, settings: choices } : payload))

  // Look first so that a repeated request does not consume a task number. The insert still settles a race.
  const original = async () => {
    const { rows } = await db.query('SELECT id, request_hash FROM task WHERE account_id = $1 AND request_key = $2',
      [accountId, requestKey])
    if (!rows.length) return null
    if (rows[0].request_hash !== hash) throw new HttpError(409, 'This request key was already used with different content')
    return { id: rows[0].id, existing: true }
  }

  const known = await original()
  if (known) return known
  const candidates = [payload.agent ?? 'codex', ...(payload.fallbackAgents ?? [])]
  const defaults = input?.defaults ??
    (input?.inheritWorkerSettings ? await repositoryDefaults(db, accountId, input?.projectRepository ?? payload.repositoryId) : {})
  let role = input.snapshot ?? null
  if (input.roleId && !role) {
    const { rows: [repo] } = await db.query(`SELECT project_id FROM project_repository WHERE id = $1 AND account_id = $2
      UNION ALL SELECT CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END AS project_id
        FROM repository r JOIN device d ON d.id = r.device_id
        LEFT JOIN project_repository pr ON pr.id = r.project_repository_id
        WHERE r.id = $1 AND d.account_id = $2`, [payload.repositoryId, accountId])
    role = snapshot(await scopedRole(db, accountId, input.roleId, repo?.project_id), 'worker')
  }
  const selected = roleOptions(defaults, role, choices, candidates)
  const authorAccount = by.actor === 'person' ? by.account : null
  const authorDevice = by.actor === 'computer' ? by.device : null
  const inserted = await db.query(
    `INSERT INTO task (id, account_id, request_key, request_hash, repository_id, instruction, test_command, base_ref,
       agent, mode, data, work_item_id, criteria, priority, fallback_agents, author_account, author_device,
       project_repository_id, routing, required_labels, required_commit, routing_request, worker_settings, agent_role, shared_project_id)
     SELECT $1,$8,$2,$3,clone.id,$5,$6,$7,$9,$10,$11,$12,$13,$14,$15,$17,$18,
       anchor.logical, $20, $21, $23, $24, $25, $26,
       CASE WHEN $10::text IN ('change', 'investigate', 'check') THEN clone.project_id END
     FROM (
       SELECT r.id, coalesce($19, r.project_repository_id) AS logical FROM repository r
       JOIN device d ON d.id = r.device_id WHERE r.id = $4 AND d.account_id = $8
       UNION ALL
       SELECT NULL::text, p.id FROM project_repository p WHERE p.id = $4
         AND (p.account_id = $8 OR EXISTS
           (SELECT 1 FROM project_member m WHERE m.project_id = p.project_id AND m.account_id = $8))
     ) anchor
     CROSS JOIN LATERAL (
       SELECT r.id, r.project_id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE r.removed_at IS NULL AND d.revoked_at IS NULL AND d.account_id = $8
         AND (r.kind = 'concierge') = ($16::boolean)
         AND ($22::text IS NULL OR d.id = $22)
         AND CASE WHEN $20::text IS NULL AND $19::text IS NULL AND anchor.id IS NOT NULL THEN r.id = anchor.id
           ELSE r.project_repository_id = anchor.logical END
       ORDER BY (r.id = anchor.id) DESC NULLS LAST, r.id LIMIT 1
     ) clone
     ON CONFLICT (account_id, request_key) DO NOTHING RETURNING id`,
    [newId('task'), requestKey, hash, payload.repositoryId, payload.instruction, payload.testCommand, payload.baseRef,
      accountId, payload.agent ?? 'codex', mode, input?.data ?? {}, payload.workItemId ?? null, input?.criteria ?? [],
      payload.priority ?? 0, payload.fallbackAgents ?? [], mode === 'concierge', authorAccount, authorDevice,
      input?.projectRepository ?? null, routing?.computer ?? null, routing?.labels ?? [], routing?.device ?? null, input?.requiredCommit ?? null, (routing || payload.roleId) && !input?.workItemId && mode !== 'concierge' ? {
        repositoryId: payload.repositoryId, instruction: payload.instruction, testCommand: payload.testCommand,
        baseRef: payload.baseRef, agent: payload.agent, mode, priority: PRIORITIES[payload.priority ?? 0],
        fallbackAgents: payload.fallbackAgents, routing, roleId: payload.roleId, settings: choices
      } : null, selected, role])
  if (inserted.rowCount) {
    const id = inserted.rows[0].id
    await record(db, { owner: accountId, by, subject: 'task', id, action: 'create', detail: { mode, repositoryId: payload.repositoryId } })
    return { id, existing: false }
  }
  const raced = await original()
  if (raced) return raced
  if (routing?.computer === 'named') throw new HttpError(404, 'Unknown computer for this repository')
  throw new HttpError(400, 'The repository is not permitted')
}

/** A task submitted inside the caller's transaction: on the site (person) or from a computer via MCP (computer). */
export function submitTaskIn (db, accountId, requestKey, input, by = person(accountId)) {
  const { repositoryId, instruction, testCommand, baseRef, agent, mode, priority, fallbackAgents, routing, settings } = input ?? {}
  if (fallbackAgents !== undefined && (!Array.isArray(fallbackAgents) || fallbackAgents.length > 8)) {
    throw new HttpError(400, 'Fallback agents must be a short list')
  }
  return insertTask(db, accountId, requestKey, {
    repositoryId, instruction, testCommand, baseRef, agent, priority, fallbackAgents, routing,
    mode: mode === 'investigate' ? mode : 'change', roleId: input?.roleId, settings, inheritWorkerSettings: true
  }, by)
}

/** A task submitted by the owner: a change or an investigation. Other modes have their own operations. */
export async function submitTask (pool, accountId, requestKey, input, by = person(accountId)) {
  return transaction(pool, db => submitTaskIn(db, accountId, requestKey, input, by))
}

export const FINISHED = ['succeeded', 'failed', 'cancelled', 'interrupted']

/** Queue one more attempt of an ended task, inside the caller's transaction. */
export async function queueAttempt (db, task, { requestKey, hash = sha256(requestKey), body, mode, data, agent = null, fallbackAgents = null, options = null, role = undefined, by = null, labels = null, requiredCommit = null }) {
  const authorAccount = by?.actor === 'person' ? by.account : null
  await db.query(
    `INSERT INTO task_message (id, task_id, account_id, request_key, request_hash, body, after_generation, mode, data, author_account)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (task_id, request_key) DO NOTHING`,
    [newId('msg'), task.id, task.account_id, requestKey, hash, body, task.generation, mode, data, authorAccount])
  await db.query(`UPDATE task SET status = 'waiting', status_reason = NULL, cancel_requested_at = NULL,
    agent = coalesce($2, agent),
    routing = CASE WHEN cardinality($3::text[]) > 0 THEN 'any' WHEN routing IS NOT NULL THEN 'named' END,
    required_labels = coalesce($3, required_labels), required_commit = $4,
    agent_role = CASE WHEN $7 THEN $8::jsonb ELSE agent_role END,
    worker_settings = coalesce($5, worker_settings), fallback_agents = coalesce($6, fallback_agents), updated_at = now() WHERE id = $1`,
  [task.id, agent, labels, requiredCommit, options, fallbackAgents, role !== undefined, role ?? null])
}

/**
 * Add an instruction to a task that has ended. It runs as a new attempt on the same branch,
 * so the earlier result and the correction stay in one history.
 */
export async function followUp (pool, accountId, taskId, requestKey, input) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required')
  }
  const body = text(input?.instruction, 'Instruction', 20000)
  const agent = agentId(input?.agent)
  const choices = workerSettings(input?.settings, { singleAgent: true })
  const hasChoices = Object.keys(choices).length > 0
  const hash = sha256(hasChoices
    ? canonical({ body, ...(agent ? { agent } : {}), settings: choices })
    : agent ? canonical({ body, agent }) : body)
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query(
      `SELECT t.*, r.removed_at, d.revoked_at FROM task t
       JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
       WHERE t.id = $1 AND t.account_id = $2 FOR UPDATE OF t`, [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    const { rows: [known] } = await db.query(
      'SELECT request_hash FROM task_message WHERE task_id = $1 AND request_key = $2', [taskId, requestKey])
    if (known) {
      if (known.request_hash !== hash) throw new HttpError(409, 'This request key was already used with different content')
      return { existing: true }
    }
    if (!FINISHED.includes(task.status)) throw new HttpError(409, 'The task has not ended yet')
    if (task.mode !== 'change' && task.mode !== 'investigate') throw new HttpError(409, 'This task takes no follow-ups')
    if (task.integrated_commit) throw new HttpError(409, 'This change is already integrated. Start a new task')
    if (task.revoked_at || task.removed_at) {
      throw new HttpError(409, 'The computer or folder of this task is no longer permitted')
    }
    const nextAgent = agent ?? task.agent
    const switched = nextAgent !== task.agent
    let nextSettings
    if (!switched) {
      nextSettings = resolveWorkerSettings(settingsForAgent(task.worker_settings, task.agent), choices, [nextAgent])
    } else {
      const defaults = await repositoryDefaults(db, accountId, task.project_repository_id ?? task.repository_id)
      const preservedPermission = task.worker_settings?.permission ?? task.agent_role?.settings?.permission
      const base = {
        ...settingsForAgent(defaults, nextAgent),
        // Preserve permission when switching CLIs, never carrying the previous CLI's model or skills.
        ...(preservedPermission ? { permission: preservedPermission } : {})
      }
      nextSettings = resolveWorkerSettings(base, choices, [nextAgent])
    }
    const by = person(accountId)
    await queueAttempt(db, task, {
      requestKey, hash, body, mode: task.mode, data: {}, agent,
      fallbackAgents: switched ? [] : null, options: nextSettings, by
    })
    await record(db, {
      owner: accountId, by, subject: 'task', id: taskId, action: 'follow_up',
      detail: { ...(agent ? { agent } : {}), ...(hasChoices ? { settings: choices } : {}) }
    })
    return { existing: false }
  })
}

/** Stop a task inside the caller's transaction. `by` is explicit so automatic stops never blame a person. */
export async function cancelTaskIn (db, accountId, taskId, by, { lockedDevice = null } = {}) {
  if (!by) throw new Error('cancelTask requires an explicit actor')
  const locked = lockedDevice ?? await lockComputerOf(db, taskId, accountId)
  const { rows: [task] } = await db.query('SELECT status, shared_project_id FROM task WHERE id = $1 AND account_id = $2 FOR UPDATE',
    [taskId, accountId])
  if (!task) throw new HttpError(404, 'Unknown task')
  if (task.status === 'cancelled' || task.status === 'cancelling') return { status: task.status }
  const rememberStop = async () => {
    await record(db, { owner: accountId, by, subject: 'task', id: taskId, action: 'cancel' })
    if (task.shared_project_id) {
      const { rows: [project] } = await db.query('SELECT account_id FROM project WHERE id = $1', [task.shared_project_id])
      if (project) await record(db, {
        owner: project.account_id, by, subject: 'project', id: task.shared_project_id,
        action: 'cancel_task', detail: { taskId }
      })
    }
  }
  if (task.status === 'waiting') {
    await db.query(`UPDATE task SET status = 'cancelled', status_reason = 'Cancelled before any executor started it',
      cancel_requested_at = now(), updated_at = now() WHERE id = $1`, [taskId])
    await rememberStop()
    return { status: 'cancelled' }
  }
  if (task.status !== 'assigned' && task.status !== 'running') throw new HttpError(409, `The task is already ${task.status}`)
  const { rows: [attempt] } = await db.query(
    `SELECT id, device_id, generation FROM attempt WHERE task_id = $1 AND state = 'open'`, [taskId])
  // The task was started, or moved to another computer, between the lookup and the lock. Taking that computer now would be the
  // wrong order, so ask again.
  if (attempt.device_id !== locked) throw new HttpError(409, 'The task changed while it was being cancelled. Try again')
  await db.query(`UPDATE task SET status = 'cancelling', status_reason = 'Waiting for the executor to confirm the stop',
    cancel_requested_at = now(), updated_at = now() WHERE id = $1`, [taskId])
  await db.query(`UPDATE approval SET status = 'expired' WHERE attempt_id = $1 AND status = 'pending'`, [attempt.id])
  await appendCommand(db, attempt.device_id, attempt.id,
    { op: 'cancel', attempt: attempt.id, generation: attempt.generation })
  await rememberStop()
  return { status: 'cancelling' }
}

/** Stop a task visible to the caller (owner, shared project member, or computer owner running the attempt). */
export async function cancelVisibleTask (pool, accountId, taskId) {
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query('SELECT account_id FROM task WHERE id = $1', [taskId])
    if (!task) throw new HttpError(404, 'Unknown task')
    const lockedDevice = await lockComputerOf(db, taskId, task.account_id)
    await check(db, { account: accountId }, 'cancel', 'task', [taskId])
    return cancelTaskIn(db, task.account_id, taskId, person(accountId), { lockedDevice })
  })
}

/** Stop a task: on the site by a person, from MCP by a computer, or automatically by the system (`by`, see activity.mjs). */
export async function cancelTask (pool, accountId, taskId, by) {
  return transaction(pool, db => cancelTaskIn(db, accountId, taskId, by))
}

/** One answer in words for every question the agent asked. */
function answersTo (detail, answers) {
  return Object.fromEntries(detail.questions.map(({ id }) => {
    const value = typeof answers?.[id] === 'string' ? answers[id].trim() : ''
    if (!value || value.length > 4000) throw new HttpError(400, 'Answer every question, in at most 4000 characters')
    return [id, value]
  }))
}

/** Resolve one approval once, for the current attempt only. The first answer wins. */
export async function answerApproval (pool, accountId, approvalId, { decision, revision, answers, always, projectId } = {}) {
  if (decision !== 'accept' && decision !== 'decline') throw new HttpError(400, 'Decision must be accept or decline')
  return transaction(pool, async db => {
    // The computer first, then the request: the order of an ingest and of the managers' tick. Answering writes a command
    // for the computer, so taking the request first lets this answer and a tick wait for each other until Postgres ends one.
    const { rows: [owned] } = await db.query(
      `SELECT t.device_id FROM approval a JOIN attempt t ON t.id = a.attempt_id JOIN task k ON k.id = t.task_id
       WHERE a.id = $1 AND k.account_id = $2`, [approvalId, accountId])
    if (!owned) throw new HttpError(404, 'Unknown approval')
    await lockDevice(db, owned.device_id)
    const { rows: [approval] } = await db.query(
      `SELECT a.*, t.generation AS attempt_generation, t.device_id, t.state, t.lease_expires_at > now() AS leased,
              k.status AS task_status, t.rule_project_id, d.account_id AS device_owner, d.revoked_at
       FROM approval a JOIN attempt t ON t.id = a.attempt_id JOIN task k ON k.id = t.task_id
       JOIN device d ON d.id = t.device_id
       WHERE a.id = $1 AND k.account_id = $2 FOR UPDATE OF a`, [approvalId, accountId])
    if (!approval) throw new HttpError(404, 'Unknown approval')
    if (always === 'project') {
      if (!projectId || typeof projectId !== 'string') throw new HttpError(400, 'Choose a project')
      if (projectId !== approval.rule_project_id) throw new HttpError(404, 'Unknown project')
    } else if (projectId !== undefined || (always !== undefined && typeof always !== 'boolean')) {
      throw new HttpError(400, 'Choose a valid rule scope')
    }
    if (approval.revision !== revision) throw new HttpError(409, 'The question has changed. Reload and answer again')
    // What this answer would allow from now on: nothing, the attempt's project, or the whole computer.
    const permission = approval.kind !== 'question' && decision === 'accept'
    const wanted = !permission ? null : always === 'project' ? { scope: 'project', projectId } : always ? { scope: 'computer' } : { scope: 'once' }
    if (approval.status === 'answered') {
      if (approval.decision !== decision) throw new HttpError(409, `This question was already answered with "${approval.decision}"`)
      // A second window succeeds only when it asked for what was really saved by the first.
      const granted = approval.detail.granted
      if (!permission) return { decision, repeated: true }
      if (!granted) {
        // Answered before scopes were kept: nothing is claimed about it.
        if (wanted.scope === 'once') return { decision, repeated: true }
        throw new HttpError(409, 'This was already allowed. Which rule was saved with it is not recorded: check the rules of the computer')
      }
      if (canonical(granted) === canonical(wanted)) return { decision, repeated: true, granted }
      throw new HttpError(409, `This was already allowed ${await grantedWords(db, accountId, granted)}. Nothing was changed`)
    }
    if (approval.status !== 'pending' || approval.state !== 'open' || !approval.leased ||
        approval.revoked_at || approval.task_status === 'cancelling') {
      throw new HttpError(409, 'This question is no longer open')
    }
    const given = approval.kind === 'question' && decision === 'accept' ? answersTo(approval.detail, answers) : null
    // "Always allow" keeps the rule that was shown with the request, never one sent by the browser.
    // Adding a new persistent rule is recorded on the computer's history without any command text.
    if (always && decision === 'accept') {
      if (approval.device_owner !== accountId) throw new HttpError(404, 'Unknown approval')
      if (projectId) {
        const project = await db.query('SELECT id FROM project WHERE id = $1 AND account_id = $2 FOR KEY SHARE', [projectId, accountId])
        if (!project.rowCount) throw new HttpError(404, 'Unknown project')
      }
      const rule = ruleFor(approval.kind, approval.detail)
      if (!rule || canonical(rule) !== canonical(approval.detail.always)) throw new HttpError(409, 'No matching rule was offered')
      const entry = projectId ? scopedRule(rule, projectId, accountId) : rule
      const added = projectId
        ? await db.query(
          `UPDATE device SET project_rules = coalesce(project_rules, '[]'::jsonb) || $2::jsonb
           WHERE id = $1 AND NOT EXISTS (SELECT FROM jsonb_array_elements(coalesce(project_rules, '[]'::jsonb)) r WHERE r = ($2::jsonb -> 0))
           RETURNING jsonb_array_length(allow_rules) + jsonb_array_length(coalesce(project_rules, '[]'::jsonb)) AS total`,
          [approval.device_id, JSON.stringify([entry])])
        : await db.query(
          `UPDATE device SET allow_rules = allow_rules || $2::jsonb
           WHERE id = $1 AND NOT EXISTS (SELECT FROM jsonb_array_elements(allow_rules) r WHERE r = ($2::jsonb -> 0))
           RETURNING jsonb_array_length(allow_rules) + jsonb_array_length(coalesce(project_rules, '[]'::jsonb)) AS total`,
          [approval.device_id, JSON.stringify([entry])])
      if (added.rowCount) {
        await record(db, {
          owner: accountId, by: person(accountId), subject: 'device', id: approval.device_id,
          action: 'allow_rule_add',
          detail: { projectId, kind: rule.files ? 'files' : 'command', total: added.rows[0].total }
        })
      }
    }
    await settle(db, approval, decision, given, 'owner', accountId, wanted)
    return { decision, ...(wanted ? { granted: wanted } : {}) }
  })
}

/** In words, what an allowed request allowed from then on. */
async function grantedWords (db, accountId, granted) {
  if (granted.scope === 'computer') return 'for everything on this computer'
  if (granted.scope !== 'project') return 'once, and no rule was saved'
  const { rows } = await db.query('SELECT id, name FROM project WHERE account_id = $1', [accountId])
  const label = scopeLabels(rows).get(granted.projectId)
  return label ? `only in ${label}` : 'only in a project that has since been deleted'
}

/**
 * Record a decision on a pending request and hand it to the computer. `by` is who decided: owner, manager or rule; only
 * the owner is a person, whose account is `account`.
 */
export async function settle (db, approval, decision, given, by, account = null, granted = null) {
  // A permission that was given says how far it reaches. Only the owner's own answer can reach past this once.
  const reach = granted ?? (approval.kind !== 'question' && decision === 'accept' ? { scope: 'once' } : null)
  await db.query(`UPDATE approval SET status = 'answered', decision = $2, answers = $3, answered_at = now(), answered_by = $4,
    answered_account = $5, detail = CASE WHEN $6::jsonb IS NULL THEN detail ELSE detail || jsonb_build_object('granted', $6::jsonb) END
    WHERE id = $1`, [approval.id, decision, given, by, by === 'owner' ? account : null, reach ? JSON.stringify(reach) : null])
  await appendCommand(db, approval.device_id, approval.attempt_id, {
    op: 'answer', attempt: approval.attempt_id, generation: approval.attempt_generation,
    question: approval.question, revision: approval.revision, decision, ...(given ? { answers: given } : {})
  })
}

/** Revoke a device. Nothing new is leased to it and open attempts lose their authority. */
export async function revokeDevice (pool, accountId, deviceId) {
  await transaction(pool, async db => {
    const revoked = await db.query(
      'UPDATE device SET revoked_at = now() WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL',
      [deviceId, accountId])
    if (!revoked.rowCount) throw new HttpError(404, 'Unknown or already revoked device')
    await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: deviceId, action: 'revoke' })
    await db.query('DELETE FROM access_token WHERE device_id = $1', [deviceId])
    await db.query(
      `UPDATE call_notice SET state = 'expired', note = 'The computer was revoked'
       WHERE device_id = $1 AND state IN ('asking', 'accepted', 'recording')`, [deviceId])
    await db.query('UPDATE repository SET removed_at = now() WHERE device_id = $1 AND removed_at IS NULL', [deviceId])
    await db.query(
      `UPDATE code_analyzer_grant SET revoked_at = now(), revoked_reason = 'The computer was revoked', updated_at = now()
       WHERE device_id = $1 AND revoked_at IS NULL`, [deviceId])
    await db.query(
      `UPDATE xray_run SET status = 'blocked', status_reason = 'The computer was revoked',
         next_action = 'change_computer', lease_expires_at = now(), cancel_requested_at = coalesce(cancel_requested_at, now()),
         finished_at = coalesce(finished_at, now()), updated_at = now()
       WHERE device_id = $1 AND status IN ('queued', 'running')`, [deviceId])
    await db.query(
      `UPDATE code_analyzer_prepare_request SET status = 'cancelled', error = 'The computer was revoked', updated_at = now()
       WHERE device_id = $1 AND status IN ('pending', 'queued')`, [deviceId])
    const { rows } = await db.query(
      `UPDATE attempt SET state = 'revoked', finished_at = now() WHERE device_id = $1 AND state = 'open'
       RETURNING id, task_id`, [deviceId])
    for (const attempt of rows) {
      await db.query(`UPDATE approval SET status = 'expired' WHERE attempt_id = $1 AND status = 'pending'`, [attempt.id])
      await db.query(`UPDATE task SET status = 'interrupted', updated_at = now(),
        status_reason = 'The device was revoked. The stop is unconfirmed; inspect the task branch on that computer'
        WHERE id = $1`, [attempt.task_id])
    }
    // A requested stop whose lease already expired can no longer be confirmed.
    await db.query(
      `UPDATE task SET status = 'interrupted', updated_at = now(),
         status_reason = 'The device was revoked before it confirmed the requested stop'
       WHERE status = 'cancelling' AND repository_id IN (SELECT id FROM repository WHERE device_id = $1)`, [deviceId])
    await db.query(
      `UPDATE task SET status = 'cancelled', status_reason = 'The device was revoked before the task started',
         updated_at = now()
       WHERE status = 'waiting' AND routing IS DISTINCT FROM 'any' AND repository_id IN (SELECT id FROM repository WHERE device_id = $1)`, [deviceId])
    // Cancel waiting 'any' tasks only when NO permitted active clone remains for their project repository.
    await db.query(
      `UPDATE task SET status = 'cancelled',
         status_reason = 'The last permitted clone of this repository was revoked before the task started',
         updated_at = now()
       WHERE account_id = $2 AND status = 'waiting' AND routing = 'any'
         AND project_repository_id IN (SELECT project_repository_id FROM repository WHERE device_id = $1 AND project_repository_id IS NOT NULL)
         AND NOT EXISTS (
           SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
           WHERE r.project_repository_id = task.project_repository_id
             AND r.removed_at IS NULL AND r.kind = 'git'
             AND d.revoked_at IS NULL AND d.account_id = $2
         )`, [deviceId, accountId])
  })
}

export async function addRepository (pool, deviceId, input) {
  const id = text(input?.id, 'Repository id', 100)
  const name = text(input?.name, 'Name', 100)
  const path = text(input?.path, 'Path', 1000)
  const branch = text(input?.defaultBranch, 'Branch', 200)
  const head = /^[0-9a-f]{40,64}$/.test(input?.headCommit ?? '') ? input.headCommit : null
  const destinations = input?.destinations ?? ['openai']
  if (!Array.isArray(destinations) || destinations.length > 20 ||
      !destinations.every(d => typeof d === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(d) && d !== 'unknown')) {
    throw new HttpError(400, 'Destinations must be a list of names')
  }
  const kind = input?.kind === 'concierge' ? 'concierge' : 'git'
  const ci = input?.ci ?? null
  if (ci && !(Array.isArray(ci.required) && ci.required.length && ci.required.length <= 30 &&
      ci.required.every(n => typeof n === 'string' && n.length <= 200))) {
    throw new HttpError(400, 'Required checks must be a list of names')
  }
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT account_id, name, revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const { rows: [prev] } = await db.query(
      `SELECT r.device_id, r.removed_at, r.project_repository_id, d.account_id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE r.id = $1 FOR NO KEY UPDATE OF r`, [id])
    const result = await db.query(
      `INSERT INTO repository (id, device_id, name, path, default_branch, destinations, head_commit, ci, kind, git_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,project_git_address($10))
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, default_branch = EXCLUDED.default_branch,
         destinations = EXCLUDED.destinations, head_commit = coalesce(EXCLUDED.head_commit, repository.head_commit),
         ci = EXCLUDED.ci, removed_at = NULL,
         git_address = coalesce(EXCLUDED.git_address, repository.git_address)
       WHERE repository.device_id = EXCLUDED.device_id AND repository.path = EXCLUDED.path
       RETURNING project_repository_id`,
      [id, deviceId, name, path, branch, destinations, head,
        ci && { repository: String(ci.repository).slice(0, 200), required: ci.required, rerun: ci.rerun === true }, kind, typeof input.gitAddress === 'string' ? input.gitAddress.slice(0, 501) : null])
    if (!result.rowCount) {
      // Same account conflict keeps 409; another account's id answers 404 so existence is never revealed.
      if (prev?.account_id === device.account_id) throw new HttpError(409, 'Repository id is already in use')
      throw new HttpError(404, 'Unknown repository')
    }
    const updatedLogical = result.rows[0].project_repository_id
    if (prev && prev.project_repository_id && updatedLogical && prev.project_repository_id !== updatedLogical) {
      // Keep waiting named/moved tasks honest when the clone's origin changed to a different repository.
      await db.query(
        `UPDATE task SET status_reason = $3, updated_at = now()
         WHERE repository_id = $1 AND status = 'waiting' AND routing IS DISTINCT FROM 'any'
           AND project_repository_id IS DISTINCT FROM $2`,
        [id, updatedLogical, `The clone on ${device.name} now has a different Git address`])
      await db.query(
        `UPDATE task SET status_reason = NULL, updated_at = now()
         WHERE repository_id = $1 AND status = 'waiting' AND project_repository_id = $2
           AND status_reason LIKE 'The clone on % now has a different Git address'`,
        [id, updatedLogical])
    }
    if (!prev || prev.removed_at !== null) {
      await record(db, {
        owner: device.account_id, by: computer(deviceId), subject: 'repository', id, action: 'add',
        detail: { name, kind }
      })
    }
  })
}

export async function removeRepository (pool, deviceId, repositoryId) {
  await transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT account_id, revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const removed = await db.query(
      'UPDATE repository SET removed_at = now() WHERE id = $1 AND device_id = $2 AND removed_at IS NULL RETURNING project_repository_id',
      [repositoryId, deviceId])
    await db.query(
      `UPDATE xray_run SET status = 'blocked', status_reason = 'The local repository copy was removed from this computer',
         next_action = 'prepare_copy', lease_expires_at = now(), cancel_requested_at = coalesce(cancel_requested_at, now()),
         finished_at = coalesce(finished_at, now()), updated_at = now()
       WHERE repository_id = $1 AND device_id = $2 AND status IN ('queued', 'running')`, [repositoryId, deviceId])
    await db.query(
      `UPDATE code_analyzer_grant SET repository_id = NULL, updated_at = now()
       WHERE repository_id = $1 AND device_id = $2 AND revoked_at IS NULL`, [repositoryId, deviceId])
    await db.query(`UPDATE task SET status = 'cancelled', status_reason = 'The repository permission was withdrawn',
      updated_at = now() WHERE repository_id = $1 AND status = 'waiting' AND routing IS DISTINCT FROM 'any'
      AND repository_id IN (SELECT id FROM repository WHERE device_id = $2)`, [repositoryId, deviceId])
    const logicalId = removed.rows[0]?.project_repository_id
    if (logicalId) {
      await db.query(
        `UPDATE task SET status = 'cancelled',
           status_reason = 'All permitted clones of this repository were withdrawn before the task started',
           updated_at = now()
         WHERE account_id = $1 AND status = 'waiting' AND routing = 'any'
           AND project_repository_id = $2
           AND NOT EXISTS (
             SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
             WHERE r.project_repository_id = $2
               AND r.removed_at IS NULL AND r.kind = 'git'
               AND d.revoked_at IS NULL AND d.account_id = $1
           )`, [device.account_id, logicalId])
    }
    if (removed.rowCount) {
      await record(db, { owner: device.account_id, by: computer(deviceId), subject: 'repository', id: repositoryId, action: 'remove' })
    }
  })
}

/** The person responsible for this launch, including a named follow-up or its workflow. */
export const starterAccount = generation => `coalesce(
    (SELECT m.author_account FROM task_message m WHERE m.task_id = t.id AND m.after_generation < (${generation})
       AND m.author_account IS NOT NULL ORDER BY m.after_generation DESC, m.created_at DESC, m.id DESC LIMIT 1),
    t.author_account,
    (SELECT run.author_account FROM run WHERE run.id = t.run_id)
  )`
export const starterName = generation => `(SELECT account.name FROM account WHERE id = ${starterAccount(generation)})`

export async function overview (pool, accountId) {
  const [devices, repositories, tasks, active, concierges, conversations, projectRepositories] = await Promise.all([
    // Presence comes from the database, so the answer is the same whichever instance holds the connection.
    pool.query(`SELECT id, name, platform, created_at, revoked_at, last_seen_at, transport, ${agentsWithSkillNames('agents')} AS agents, concierge_settings,
                  allow_rules, coalesce(project_rules, '[]'::jsonb) AS project_rules, stats, note, labels, workspace_settings,
                  accepting_work AS accepting, slots, hours_from, hours_to, hours_zone, allowed_agents, paused,
                  (SELECT count(*)::int FROM attempt a WHERE a.device_id = device.id AND a.state = 'open') AS load, (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
                FROM device WHERE account_id = $1 ORDER BY created_at DESC`, [accountId]),
    pool.query(`SELECT r.id, r.name, r.path, r.default_branch, r.destinations, r.head_commit, r.device_id, r.project_id, r.project_repository_id, d.name AS device, a.name AS owner
                FROM repository r JOIN device d ON d.id = r.device_id JOIN account a ON a.id = d.account_id
                WHERE d.account_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
                ORDER BY r.name, d.name`, [accountId]),
    pool.query(`SELECT t.id, t.number, t.instruction, t.status, t.status_reason, t.priority, t.created_at, t.plan_retry_subscription_id,
                  ${starterName("t.generation + (t.status = 'waiting')::int")} AS started_by,
                  t.agent_role - 'prompt' - 'settings' - 'builtin' AS role, t.routing, t.project_repository_id, t.required_labels, t.required_commit, t.agent, t.fallback_agents, t.mode, t.worker_settings,
                  r.name AS repository, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id, t.repository_id,
                  d.name AS device_name, (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS device_online,
                  (SELECT mode FROM task_message m WHERE m.task_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS queued_mode,
                  (SELECT count(*)::int FROM approval a JOIN attempt p ON p.id = a.attempt_id
                   WHERE p.task_id = t.id AND a.status = 'pending' AND a.routed_to IS NULL) AS pending_approvals
                FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
                LEFT JOIN project_repository p ON p.id = t.project_repository_id
                WHERE t.account_id = $1 AND t.mode NOT IN ('decision','concierge') ORDER BY t.number DESC LIMIT 100`, [accountId]),
    // What each agent is doing now: its latest confirmed step, last output and open questions.
    pool.query(`SELECT t.id, t.number, t.instruction, t.status, a.agent, r.name AS repository, t.repository_id, d.name AS device,
                  ${starterName('a.generation')} AS started_by,
                  a.created_at AS started_at, a.branch, rp.id AS rule_project_id, rp.name AS rule_project_name,
                  (SELECT e.kind FROM event e WHERE e.device_id = a.device_id AND e.attempt_id = a.id
                     AND e.seq <= d.events_through AND e.kind <> 'progress' ORDER BY e.seq DESC LIMIT 1) AS step,
                  (SELECT (e.body->'data') - 'output' FROM event e WHERE e.device_id = a.device_id AND e.attempt_id = a.id
                     AND e.seq <= d.events_through AND e.kind = 'progress' ORDER BY e.seq DESC LIMIT 1) AS output,
                  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'detail', p.detail,
                       'revision', p.revision, 'routed_to', p.routed_to, 'manager_note', p.manager_note) ORDER BY p.created_at), '[]'::jsonb)
                   FROM approval p WHERE p.attempt_id = a.id AND p.status = 'pending') AS approvals
                FROM task t JOIN repository r ON r.id = t.repository_id
                JOIN attempt a ON a.task_id = t.id AND a.generation = t.generation
                JOIN device d ON d.id = a.device_id
                LEFT JOIN project rp ON rp.id = a.rule_project_id
                WHERE t.account_id = $1 AND t.status IN ('assigned','running','cancelling') AND t.mode <> 'concierge'
                ORDER BY t.number`,
    [accountId]),
    // The computers that offer a concierge, and the agents each computer has worked with lately.
    pool.query(`SELECT r.device_id FROM repository r JOIN device d ON d.id = r.device_id
                WHERE d.account_id = $1 AND r.kind = 'concierge' AND r.removed_at IS NULL AND d.revoked_at IS NULL`, [accountId]),
    pool.query(`SELECT t.id, t.number, t.instruction, t.status, t.status_reason, t.mode, t.agent, t.worker_settings,
                  ${starterName("t.generation + (t.status = 'waiting')::int")} AS started_by,
                  t.agent_role - 'prompt' - 'settings' - 'builtin' AS role, r.name AS repository,
                  t.repository_id, r.device_id, t.created_at, t.updated_at,
                  t.data->>'model' AS model, t.data->>'permission' AS permission, coalesce(t.data->'skills', '[]'::jsonb) AS skills, (t.data @> '{"note": true}') AS note,
                  t.data->'manager'->>'project' AS manager_project, t.data->'call'->>'title' AS call_title,
                  (SELECT p.name FROM project p WHERE p.id = t.data->'manager'->>'project') AS manager_project_name,
                  a.created_at AS started_at, a.finished_at, a.result->>'summary' AS result,
                  a.launch->>'permission' AS launched_as,
                  (SELECT count(*)::int FROM event e WHERE e.device_id = a.device_id AND e.attempt_id = a.id
                     AND e.kind = 'progress' AND e.seq <= d.events_through) AS steps,
                  (SELECT coalesce(jsonb_agg(l.text ORDER BY l.seq), '[]'::jsonb) FROM (
                     SELECT e.seq, e.body->'data'->>'text' AS text FROM event e
                     WHERE e.device_id = a.device_id AND e.attempt_id = a.id AND e.kind = 'progress'
                       AND e.seq <= d.events_through AND e.body->'data' ? 'text'
                     ORDER BY e.seq DESC LIMIT 3) l) AS tail,
                  (SELECT count(*)::int FROM approval a2 JOIN attempt p ON p.id = a2.attempt_id
                   WHERE p.task_id = t.id AND a2.status = 'pending' AND a2.routed_to IS NULL) AS pending_approvals,
                  (SELECT count(*)::int FROM approval a2 JOIN attempt p ON p.id = a2.attempt_id
                   WHERE p.task_id = t.id AND a2.status = 'pending' AND a2.routed_to IS NOT NULL) AS with_manager
                FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
                LEFT JOIN attempt a ON a.task_id = t.id AND a.generation = t.generation
                WHERE t.account_id = $1 AND t.mode <> 'decision' AND d.revoked_at IS NULL AND NOT (t.data @> '{"dismissed": true}')
                ORDER BY (t.status IN ('assigned','running','cancelling','waiting')) DESC, t.updated_at DESC LIMIT 60`, [accountId]),
    pool.query(`SELECT id, name, project_id, git_address FROM project_repository
                  WHERE (account_id = $1 OR EXISTS
                    (SELECT 1 FROM project_member m WHERE m.project_id = project_repository.project_id AND m.account_id = $1))
                    AND EXISTS (SELECT 1 FROM repository r WHERE r.project_repository_id = project_repository.id AND r.removed_at IS NULL)
                  ORDER BY name, id`, [accountId])
  ])
  const STALE_OFFLINE = /^(Paused on the (site|computer)|Outside working hours |Waiting for a free slot )/
  const anyReasons = await automaticWaits(pool, accountId, tasks.rows)
  const taskList = tasks.rows.map(({
    routing, project_repository_id, required_labels, required_commit, agent, fallback_agents, mode,
    device_name, device_online, queued_mode, ...row
  }) => {
    if (row.status === 'waiting' && routing === 'any') {
      row.status_reason = anyReasons.get(row.id) ?? row.status_reason
    } else if (row.status === 'waiting' && !device_online && (!row.status_reason || STALE_OFFLINE.test(row.status_reason))) {
      row.status_reason = `${device_name} is offline`
    }
    return row
  })
  const desks = new Set(concierges.rows.map(c => c.device_id))
  return {
    // The forms need offered names. Descriptions are still fetched only when preparing a conversation.
    devices: devices.rows.map(({ project_rules: projectRules, ...d }) => {
      const allow_rules = [...d.allow_rules, ...projectRules]
      return {
        ...d, allow_rules, concierge: desks.has(d.id), rules_revision: rulesRevision(allow_rules),
        agents: (d.agents ?? []).map(({ skills, ...agent }) => ({ ...agent, skillCount: skills?.length ?? 0, skillNames: (skills ?? []).map(s => s.name) }))
      }
    }),
    repositories: repositories.rows,
    projectRepositories: projectRepositories.rows.map(r => ({
      ...r, clones: repositories.rows.filter(c => c.project_repository_id === r.id)
    })), tasks: taskList, active: active.rows.map(({ rule_project_id: ruleProjectId, rule_project_name: ruleProjectName, ...item }) => {
      const ruleProject = ruleProjectId ? { id: ruleProjectId, name: ruleProjectName } : null
      return {
        ...item,
        approvals: (item.approvals ?? []).map(a => ({ ...a, detail: sanitizeApprovalDetail(a.kind, a.detail, 'pending', ruleProject) }))
      }
    }),
    // `permission` is what the launch asked for. `works_as` is what the agent really does: the mode its running or
    // last turn reported, else the mode its next command will carry (the role and choices of the conversation, then
    // what was asked at launch, then the computer's settings), in the order the command is built.
    conversations: conversations.rows.map(({ launched_as: launched, ...c }) => {
      if (c.mode !== 'concierge') return c
      const device = devices.rows.find(d => d.id === c.device_id)
      const agent = c.agent ?? device?.concierge_settings?.agent
      const requested = settingsForAgent(c.worker_settings, agent).permission ?? c.permission ??
        (agent && device ? conciergeMode(device.concierge_settings, device.agents, agent) : null)
      return { ...c, works_as: (c.status !== 'waiting' ? launched : null) ?? requested }
    })
  }
}

/** What CI last said about exactly this revision, or null when it was not asked. */
export const latestCi = (attempts, head) =>
  attempts.findLast(a => a.mode === 'ci' && a.result?.ci?.commit === head)?.result.ci ?? null

const OUTPUT_PAGE_BYTES = 1024 * 1024

/** What the commands of a task printed, from one event on, in parts that fit one response. */
export async function taskOutput (pool, accountId, taskId, after) {
  const { rows } = await pool.query(
    `SELECT e.seq, e.body->'data'->>'output' AS output FROM event e
     JOIN attempt p ON p.id = e.attempt_id AND p.device_id = e.device_id
     JOIN task t ON t.id = p.task_id JOIN device d ON d.id = e.device_id
     WHERE t.id = $1 AND t.account_id = $2 AND e.seq <= d.events_through AND e.seq > $3 AND e.body->'data' ? 'output'
     ORDER BY e.seq LIMIT 200`, [taskId, accountId, Number.isInteger(after) && after > 0 ? after : 0])
  const outputs = []
  let bytes = 0
  for (const row of rows) {
    bytes += Buffer.byteLength(row.output)
    if (outputs.length && bytes > OUTPUT_PAGE_BYTES) break
    outputs.push({ seq: Number(row.seq), output: row.output })
  }
  return { outputs, more: outputs.length < rows.length || rows.length === 200 }
}

/** Move an unstarted task while its selected computer is offline. Dispatch and move lock the same task row. */
export async function moveTask (pool, accountId, taskId, deviceId) {
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query(
      'SELECT * FROM task WHERE id = $1 AND account_id = $2 FOR UPDATE', [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    if (task.routing === 'any' || task.mode === 'concierge') throw new HttpError(404, 'Unknown computer for this repository')
    const { rows: [source] } = await db.query(
      `SELECT d.id, coalesce(d.connected_until > now(), false) AND d.revoked_at IS NULL AS online
       FROM repository r JOIN device d ON d.id = r.device_id WHERE r.id = $1`, [task.repository_id])
    if (task.status !== 'waiting' || source.online) throw new HttpError(409, 'This task is no longer waiting on an offline computer')
    // A continuation uses local branch and agent session state of an already started task.
    const { rowCount } = await db.query('SELECT 1 FROM attempt WHERE task_id = $1 AND launch_granted_at IS NOT NULL', [taskId])
    if (rowCount) throw new HttpError(409, 'This task has already started on its computer')
    const target = (await moveOptions(db, task, source)).find(c => c.id === deviceId)
    if (!target) throw new HttpError(404, 'Unknown computer for this repository')
    await db.query(`UPDATE task SET repository_id = $2, routing = 'moved', status_reason = NULL, updated_at = now() WHERE id = $1`,
      [taskId, target.clone])
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'move_computer',
      detail: { from: source.id, to: target.id } })
    return { id: taskId }
  })
}

/** Read full task detail sequentially on an existing client/transaction (no concurrent queries on one pg.Client). */
export async function taskDetailOn (db, accountId, taskId) {
  const { rows: [task] } = await db.query(
    `SELECT t.id, t.number, t.request_key, t.instruction, t.test_command, t.base_ref, t.status, t.status_reason,
            ${starterName("t.generation + (t.status = 'waiting')::int")} AS started_by,
            t.created_at, t.updated_at, t.cancel_requested_at, t.repository_id, t.agent, t.mode, t.work_item_id, t.output_purged_at,
            t.criteria, t.priority, t.fallback_agents, t.account_id, t.routing, t.required_labels, t.required_commit,
            r.git_address, t.data->'pullRequest' AS pull_request,
            t.project_repository_id, t.routing_request, t.worker_settings, t.agent_role - 'prompt' - 'settings' - 'builtin' AS role, t.integrated_commit, t.integrated_at, r.name AS repository, r.path, r.default_branch,
            r.head_commit, r.ci, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id,
            (SELECT mode FROM task_message m WHERE m.task_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS queued_mode
     FROM task t JOIN repository r ON r.id = t.repository_id
     LEFT JOIN project_repository p ON p.id = t.project_repository_id WHERE t.id = $1 AND t.account_id = $2`,
    [taskId, accountId])
  if (!task) throw new HttpError(404, 'Unknown task')
  const attempts = await db.query(`SELECT a.id, a.generation, a.state, a.mode, a.agent, a.reason, a.cost, a.invocation_id, a.thread_id, a.turn_id, a.branch, a.base_commit, a.worktree, a.device_id, a.launch_granted_at,
                  a.result, a.launch, a.agent_role - 'prompt' - 'settings' - 'builtin' AS role, a.created_at, a.finished_at,
                  ${starterName('a.generation')} AS started_by
                  FROM attempt a JOIN task t ON t.id = a.task_id WHERE a.task_id = $1 ORDER BY a.generation`, [taskId])
  const approvals = await db.query(`SELECT a.id, a.question, a.revision, a.kind, a.detail, a.status, a.decision, a.answers, a.applied, a.created_at,
                  a.answered_by, a.answered_account, a.routed_to, a.manager_note, rp.id AS rule_project_id, rp.name AS rule_project_name
                FROM approval a JOIN attempt p ON p.id = a.attempt_id
                LEFT JOIN project rp ON rp.id = p.rule_project_id
                WHERE p.task_id = $1 ORDER BY a.created_at`, [taskId])
  const events = await db.query(`SELECT e.seq, e.kind, e.body #- '{data,output}' AS body, e.disposition, e.received_at FROM event e
                JOIN attempt p ON p.id = e.attempt_id AND p.device_id = e.device_id
                JOIN device d ON d.id = e.device_id
                WHERE p.task_id = $1 AND e.seq <= d.events_through AND e.kind <> 'finished' ORDER BY e.seq`, [taskId])
  const messages = await db.query(`SELECT id, body, mode, after_generation, created_at FROM task_message
                WHERE task_id = $1 ORDER BY created_at, id`, [taskId])
  const reviews = await db.query(`SELECT id, attempt_id, head_commit, base_commit, verdict, note, risk, reviewer_account, created_at FROM review
                WHERE task_id = $1 ORDER BY created_at`, [taskId])
  const { rows: [deliveryRow] } = await db.query(
    `SELECT pd.*,
       CASE WHEN pd.second_reviewer_account IS NOT NULL THEN (SELECT name FROM account WHERE id = pd.second_reviewer_account) END AS second_reviewer_name
     FROM pull_request_delivery pd WHERE pd.task_id = $1`, [taskId])
  const { rows: [issueSource] } = task.work_item_id
    ? await db.query(
        `SELECT repository_slug AS repository, issue_number AS number, source_url AS url, remote_state AS state, remote_author AS author
         FROM work_item_source WHERE work_item_id = $1`, [task.work_item_id])
    : { rows: [] }
  const { rows: [computer] } = await db.query(
    `SELECT d.id, d.name, coalesce(d.connected_until > now(), false) AND d.revoked_at IS NULL AS online, d.last_seen_at
     FROM repository r JOIN device d ON d.id = r.device_id WHERE r.id = $1`, [task.repository_id])
  const options = attempts.rows.some(a => a.launch_granted_at) ? [] : await moveOptions(db, task, computer)
  task.status_reason = await automaticWait(db, task)
  delete task.account_id
  delete task.queued_mode
  const change = attempts.rows.findLast(a => (a.mode === 'change' || a.mode === 'refresh') && a.result?.headCommit)
  const confirmationValid = Boolean(deliveryRow?.second_reviewer_account && deliveryRow.second_reviewer_head_sha === deliveryRow.head_sha && !deliveryRow.mismatch_reason)
  const delivery = deliveryRow ? {
    repositorySlug: deliveryRow.repository_slug,
    number: Number(deliveryRow.pr_number),
    url: deliveryRow.pr_url,
    headRepo: deliveryRow.head_repo,
    branch: deliveryRow.head_branch,
    headSha: deliveryRow.head_sha,
    baseRepo: deliveryRow.base_repo,
    baseBranch: deliveryRow.base_branch,
    state: deliveryRow.pr_state,
    draft: Boolean(deliveryRow.draft),
    githubAuthor: deliveryRow.github_author,
    reviews: Array.isArray(deliveryRow.reviews) ? deliveryRow.reviews : [],
    ciState: deliveryRow.ci_state,
    ciChecks: Array.isArray(deliveryRow.ci_checks) ? deliveryRow.ci_checks : [],
    requiredChecks: deliveryRow.required_checks ?? [],
    ciHeadSha: deliveryRow.ci_head_sha,
    ciError: deliveryRow.ci_error,
    mergedAt: deliveryRow.merged_at,
    mergeCommitSha: deliveryRow.merge_commit_sha,
    mergedBy: deliveryRow.merged_by,
    closesIssueNumber: deliveryRow.closes_issue_number ? Number(deliveryRow.closes_issue_number) : null,
    issueClosed: deliveryRow.issue_closed,
    mismatchReason: deliveryRow.mismatch_reason,
    secondReviewer: confirmationValid ? {
      accountId: deliveryRow.second_reviewer_account,
      name: deliveryRow.second_reviewer_name ?? null,
      headSha: deliveryRow.second_reviewer_head_sha,
      note: deliveryRow.second_reviewer_note ?? '',
      at: deliveryRow.second_reviewer_at
    } : null,
    syncedAt: deliveryRow.synced_at
  } : null
  return {
    ...task,
    computer,
    delivery,
    github_issue: issueSource ?? null,
    moveOptions: options.map(({ id, name }) => ({ id, name })),
    attempts: attempts.rows,
    approvals: approvals.rows.map(({ rule_project_id: ruleProjectId, rule_project_name: ruleProjectName, ...a }) => ({
      ...a,
      detail: sanitizeApprovalDetail(a.kind, a.detail, a.status, ruleProjectId ? { id: ruleProjectId, name: ruleProjectName } : null)
    })),
    events: events.rows,
    messages: messages.rows,
    reviews: reviews.rows,
    // The revision a review or merge would be about, and whether its base has moved on.
    change: change && task.mode === 'change'
      ? {
          attemptId: change.id,
          head: change.result.headCommit,
          base: change.base_commit,
          baseMoved: !task.integrated_commit && task.head_commit !== null && task.head_commit !== change.base_commit,
          risk: assessRisk(change.result),
          ci: latestCi(attempts.rows, change.result.headCommit)
        }
      : null
  }
}

export function taskDetail (pool, accountId, taskId) {
  return readSnapshot(pool, db => taskDetailOn(db, accountId, taskId))
}

/** Older tasks, newest first, optionally matching words in an instruction. */
export async function searchTasks (pool, accountId, { before, query } = {}) {
  const words = String(query ?? '').trim().slice(0, 200)
  const pattern = `%${words.replace(/[\\%_]/g, '\\$&')}%`
  const { rows } = await pool.query(
    `SELECT t.id, t.number, t.instruction, t.status, t.created_at, r.name AS repository, t.repository_id, 0 AS pending_approvals
     FROM task t JOIN repository r ON r.id = t.repository_id
     WHERE t.account_id = $1 AND ($2::bigint IS NULL OR t.number < $2)
       AND ($3 = '' OR t.instruction ILIKE $4
         OR EXISTS (SELECT 1 FROM task_message m WHERE m.task_id = t.id AND m.body ILIKE $4))
     ORDER BY t.number DESC LIMIT 100`,
    [accountId, /^\d+$/.test(before ?? '') ? before : null, words, pattern])
  return { tasks: rows }
}

/** Everything the account's tasks recorded, for its owner to keep. */
export async function exportHistory (pool, accountId) {
  const { rows } = await pool.query('SELECT id FROM task WHERE account_id = $1 ORDER BY number', [accountId])
  const tasks = []
  for (const { id } of rows) tasks.push(await taskDetail(pool, accountId, id))
  return { exportedAt: new Date().toISOString(), tasks }
}
