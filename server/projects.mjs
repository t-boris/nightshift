import { posix, win32 } from 'node:path'
import { workerSettings } from './worker-settings.mjs'
import { scopedRole } from './roles.mjs'
// Projects group repositories. New repositories are cloned or created by the owner's computer on request.
import { folderNameOf, folderOfProject, githubCloneAddress, isFolderName, isRepositoryAddress, isWorkingFolderPath, projectFolderOf } from '../shared/address.mjs'
import { newId } from '../shared/protocol.mjs'
import { computer, person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { scopeLabels } from './rules.mjs'
import { projectForMember } from './project-members.mjs'

// The colour bands of MarkView, given to new projects in turn.
export const COLORS = ['#E5484D', '#F76B15', '#F5C518', '#30A46C', '#12A594', '#3E63DD', '#8E4EC6', '#D6409F']

const nameOf = value => {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 80) throw new HttpError(400, 'A project name of 1 to 80 characters is required')
  return name
}

/** What a project manager is launched with from the project. Only these fields are kept, each checked. */
async function settingsOf (pool, accountId, projectId, input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Settings are an object')
  const settings = {}
  // Each value is a string or left out; empty means "not set".
  for (const key of ['deviceId', 'agent', 'model', 'permission', 'roleId']) {
    if (input[key] !== undefined && input[key] !== null && typeof input[key] !== 'string') throw new HttpError(400, `${key} must be text`)
  }
  if (input.deviceId) {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [input.deviceId, accountId])
    if (!rowCount) throw new HttpError(400, 'Unknown computer')
    settings.deviceId = input.deviceId
  }
  if (input.agent) {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(input.agent)) throw new HttpError(400, 'Unknown agent')
    settings.agent = input.agent
  }
  if (input.model) {
    if (!/^[\w.:/-]{1,80}$/.test(input.model)) throw new HttpError(400, 'Unknown model name')
    settings.model = input.model
  }
  if (input.permission) {
    if (!['ask', 'auto', 'full'].includes(input.permission)) throw new HttpError(400, 'The mode is ask, auto or full')
    settings.permission = input.permission
  }
  if (input.roleId) {
    await scopedRole(pool, accountId, input.roleId, projectId)
    settings.roleId = input.roleId
  }
  if (input.skills !== undefined) {
    const skills = workerSettings({ skills: input.skills }, { singleAgent: true, stripClears: true }).skills
    if (skills?.length) settings.skills = skills
  }
  return settings
}

/** The project id when it is the caller's, or null when none was chosen. */
export async function ownedProject (pool, accountId, id) {
  if (id === undefined || id === null || id === '') return null
  const { rowCount } = await pool.query('SELECT 1 FROM project WHERE id = $1 AND account_id = $2', [String(id), accountId])
  if (!rowCount) throw new HttpError(404, 'Unknown project')
  return String(id)
}

export async function list (pool, accountId) {
  const [projects, requests] = await Promise.all([
    pool.query(
      `SELECT p.id, p.name, p.color, p.default_workflow_id, p.account_id <> $1 AS joined,
              CASE WHEN p.account_id = $1 THEN p.settings ELSE '{}'::jsonb END AS settings,
              CASE WHEN p.account_id = $1 THEN p.output_policy ELSE '{}'::jsonb END AS output_policy
       FROM project p WHERE p.account_id = $1 OR EXISTS
         (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $1)
       ORDER BY p.name, p.created_at`, [accountId]),
    pool.query(`SELECT q.id, q.kind, q.url, q.name, q.status, q.error, q.project_id, q.created_at, d.name AS device
                FROM repository_request q JOIN device d ON d.id = q.device_id
                WHERE q.account_id = $1 ORDER BY q.created_at DESC LIMIT 20`, [accountId])
  ])
  // The folder each project has on a computer, so that the page can say where its work lives.
  // And the label under which it is told apart wherever the scope of a rule is named.
  const labels = scopeLabels(projects.rows)
  return { projects: projects.rows.map(p => ({ ...p, folder: folderOfProject(p), scope_label: labels.get(p.id) })), requests: requests.rows }
}

export const create = (pool, accountId, input) => transaction(pool, db => insertProject(db, accountId, input))

/** Make a project inside the caller's transaction, with the line of its history. */
export async function insertProject (db, accountId, input) {
  const id = newId('prj')
  const name = nameOf(input?.name)
  const { rows: [{ count }] } = await db.query('SELECT count(*)::int AS count FROM project WHERE account_id = $1', [accountId])
  const color = COLORS[count % COLORS.length]
  await db.query('INSERT INTO project (id, account_id, name, color) VALUES ($1,$2,$3,$4)', [id, accountId, name, color])
  await record(db, { owner: accountId, by: person(accountId), subject: 'project', id, action: 'create', detail: { name, color } })
  return { id }
}

export async function changeDefaults (pool, accountId, id, input) {
  const workflow = input?.defaultWorkflowId
  if (workflow !== null && (typeof workflow !== 'string' || !workflow)) {
    throw new HttpError(400, 'Choose a workflow or clear the default')
  }
  return transaction(pool, async db => {
    await projectForMember(db, accountId, id, { exclusive: true })
    if (workflow) {
      const matching = await db.query('SELECT 1 FROM workflow WHERE id = $1 AND project_id = $2 AND removed_at IS NULL FOR SHARE', [workflow, id])
      if (!matching.rowCount) throw new HttpError(404, 'Unknown workflow for this project')
    }
    const { rows: [project] } = await db.query(
      'UPDATE project SET default_workflow_id = $2 WHERE id = $1 RETURNING account_id', [id, workflow])
    await record(db, { owner: project.account_id, by: person(accountId), subject: 'project', id,
      action: 'default_workflow', detail: { workflowId: workflow } })
    return { id, defaultWorkflowId: workflow }
  })
}

export async function projectActivity (pool, accountId, id) {
  return transaction(pool, async db => {
    await projectForMember(db, accountId, id)
    const { rows } = await db.query(
      `SELECT a.id, a.action, p.name AS author, a.detail, a.created_at
       FROM activity a LEFT JOIN account p ON p.id = a.actor_account
       WHERE a.subject = 'project' AND a.subject_id = $1 ORDER BY a.id DESC LIMIT 100`, [id])
    return { changes: rows }
  })
}

export async function change (pool, accountId, id, input) {
  const name = input?.name === undefined ? null : nameOf(input.name)
  if (input?.color !== undefined && !COLORS.includes(input.color)) throw new HttpError(400, 'Unknown colour')
  const settings = input?.settings === undefined ? null : await settingsOf(pool, accountId, id, input.settings)
  const worker = input?.settings?.worker === undefined ? null : workerSettings(input.settings.worker, { project: true })
  const projectOnly = input?.settings?.projectOnly ?? null
  if (projectOnly !== null && typeof projectOnly !== 'boolean') throw new HttpError(400, 'Project-only access must be on or off')
  const settingKeys = Object.keys(input.settings ?? {})
  const manager = settingKeys.length && settingKeys.every(key => key === 'worker' || key === 'projectOnly') ? null : settings
  // The history keeps what was set, as it was kept.
  const detail = Object.fromEntries(Object.entries({ name, color: input?.color ?? null, settings: worker || projectOnly !== null
    ? { ...settings, ...(worker && { worker }), ...(projectOnly !== null && { projectOnly }) } : settings }).filter(([, value]) => value !== null))
  return transaction(pool, async db => {
    if (projectOnly === true) {
      const { rows: [project] } = await db.query('SELECT settings FROM project WHERE id = $1 AND account_id = $2 FOR UPDATE', [id, accountId])
      if (project && !project.settings?.projectOnly) {
        const { rowCount: active } = await db.query(`SELECT 1 FROM task WHERE account_id = $1 AND data->'manager'->>'project' = $2
          AND status IN ('assigned','running','cancelling') LIMIT 1`, [accountId, id])
        if (active) throw new HttpError(409, 'Stop the active project manager before restricting its folder')
      }
    }
    const done = await db.query(
      `UPDATE project SET name = coalesce($3, name), color = coalesce($4, color),
         settings = coalesce($5::jsonb, settings - 'worker') ||
           CASE WHEN $6::jsonb IS NOT NULL THEN jsonb_build_object('worker', $6::jsonb)
                WHEN settings ? 'worker' THEN jsonb_build_object('worker', settings->'worker') ELSE '{}' END ||
           CASE WHEN $7::boolean IS NOT NULL THEN jsonb_build_object('projectOnly', $7::boolean)
                WHEN settings ? 'projectOnly' THEN jsonb_build_object('projectOnly', settings->'projectOnly') ELSE '{}' END
       WHERE id = $1 AND account_id = $2`,
      [id, accountId, name, input?.color ?? null, manager, worker, projectOnly])
    if (!done.rowCount) throw new HttpError(404, 'Unknown project')
    await record(db, { owner: accountId, by: person(accountId), subject: 'project', id, action: 'change', detail })
    return { id }
  })
}

/** Its repositories and records stay. They only stop belonging to a project. */
export async function remove (pool, accountId, id) {
  return transaction(pool, async db => {
    // Workflows made for the project go with it. They must not turn into library workflows.
    await db.query('UPDATE workflow SET removed_at = coalesce(removed_at, now()) WHERE project_id = $1 AND account_id = $2', [id, accountId])
    const done = await db.query('DELETE FROM project WHERE id = $1 AND account_id = $2', [id, accountId])
    if (!done.rowCount) throw new HttpError(404, 'Unknown project')
    // A limit of the whole project goes with it; the record of what it measured stays.
    await db.query(
      `UPDATE budget SET removed_at = now() WHERE account_id = $1 AND scope = 'project_total' AND scope_key = $2 AND removed_at IS NULL`,
      [accountId, id])
    // The project is gone, its history stays with the account.
    await record(db, { owner: accountId, by: person(accountId), subject: 'project', id, action: 'remove' })
    return { id }
  })
}

export async function assign (pool, accountId, repositoryId, input) {
  return transaction(pool, async db => {
    const projectId = await projectForMember(db, accountId, input?.projectId)
    const { rows: [logical] } = await db.query(
      'SELECT id FROM project_repository WHERE id = $1 AND account_id = $2', [repositoryId, accountId])
    const done = logical
      ? await db.query(
        `UPDATE repository r SET project_id = $3 FROM device d
         WHERE r.project_repository_id = $1 AND r.removed_at IS NULL AND d.id = r.device_id AND d.account_id = $2 AND d.revoked_at IS NULL`,
        [repositoryId, accountId, projectId])
      : await db.query(
        `UPDATE repository r SET project_id = $3 FROM device d
         WHERE r.id = $1 AND r.kind = 'git' AND d.id = r.device_id AND d.account_id = $2`, [repositoryId, accountId, projectId])
    if (!done.rowCount) throw new HttpError(404, 'Unknown repository')
    await record(db, { owner: accountId, by: person(accountId), subject: 'repository', id: repositoryId, action: 'project', detail: { projectId } })
    return { projectId }
  })
}

/** Ask one of the owner's computers to add a repository to its working folder. */
export async function request (pool, accountId, input) {
  const deviceId = String(input?.deviceId ?? '')
  const kind = input?.kind === 'create' ? 'create' : 'clone'
  const url = kind === 'clone' ? String(input?.url ?? '').trim() : null
  if (kind === 'clone' && !isRepositoryAddress(url)) {
    throw new HttpError(400, 'Use an https or ssh Git address without a password in it')
  }
  const name = String(input?.name ?? '').trim() || (url ? folderNameOf(url) : '')
  if (!isFolderName(name)) throw new HttpError(400, 'The folder name may hold letters, digits, dot, dash and underscore')
  return transaction(pool, async db => {
    await preparationComputer(db, accountId, deviceId)
    const projectId = await projectForMember(db, accountId, input?.projectId)
    const id = await queueRepository(db, { accountId, deviceId, projectId, kind, url, name })
    return { id }
  })
}

async function preparationComputer (db, accountId, deviceId) {
  const { rows: [device] } = await db.query(
    'SELECT workspace_settings, stats FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE', [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Choose a paired computer')
  return device
}

async function queueRepository (db, { accountId, deviceId, projectId, kind, url, name }) {
  const id = newId('repreq')
  await db.query(`INSERT INTO repository_request (id, account_id, device_id, project_id, kind, url, name)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, accountId, deviceId, projectId, kind, url, name])
  await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: deviceId,
    action: 'repository_request', detail: { requestId: id, kind, projectId } })
  return id
}

/** Queue the project's existing GitHub repositories on one of the member's own computers. */
export async function prepare (pool, accountId, projectId, deviceId) {
  return transaction(pool, async db => {
    const { workspace_settings: settings, stats } = await preparationComputer(db, accountId, deviceId)
    await projectForMember(db, accountId, projectId)
    const { rows: [project] } = await db.query('SELECT id, name FROM project WHERE id = $1', [projectId])
    const workspace = stats && Object.hasOwn(stats, 'workspace') && (!settings.at || stats.at > settings.at) ? stats.workspace : settings.path
    if (settings.pending) throw new HttpError(409, 'Wait for this computer to confirm its working folder.')
    if (!workspace) throw new HttpError(409, 'Choose a working folder for this computer first.')
    const path = /^[a-z]:/i.test(workspace) ? win32 : posix
    const folder = folderOfProject(project)
    const directory = path.join(workspace, folder)
    const { rows: repositories } = await db.query(`SELECT pr.id, pr.name, pr.git_address,
      ARRAY(SELECT r.path FROM repository r WHERE r.project_repository_id = pr.id AND r.device_id = $2 AND r.removed_at IS NULL) AS local_paths
      FROM project_repository pr WHERE pr.project_id = $1 AND EXISTS (
        SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
        WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
      ) ORDER BY pr.name, pr.id`, [projectId, deviceId])
    const { rows: requests } = await db.query(`SELECT id, url, name FROM repository_request
      WHERE project_id = $1 AND device_id = $2 AND status = 'pending'`, [projectId, deviceId])
    const queued = new Map(requests.map(row => [githubCloneAddress(row.url), row.id]))
    const names = new Set(requests.map(row => row.name.toLowerCase()))
    const result = { folder: directory, ready: [], waiting: [], needsAttention: [] }
    for (const repo of repositories) {
      if (repo.local_paths.some(local => isFolderName(path.relative(directory, local)))) {
        result.ready.push(repo.name)
        continue
      }
      const url = githubCloneAddress(repo.git_address)
      if (!url) {
        result.needsAttention.push(repo.name)
        continue
      }
      if (!queued.has(url)) {
        const base = projectFolderOf(folderNameOf(url), repo.id)
        // The reserved project-repository id suffix distinguishes different remotes with the same name.
        let name = base
        for (let n = 1; names.has(name.toLowerCase()); n++) name = `${base.slice(0, 42)}-${repo.id.slice(-10)}-${n}`
        names.add(name.toLowerCase())
        queued.set(url, await queueRepository(db, { accountId, deviceId, projectId, kind: 'clone', url, name }))
      }
      result.waiting.push(repo.name)
    }
    return result
  })
}

export async function pending (pool, deviceId) {
  const { rows: [device] } = await pool.query('SELECT workspace_settings FROM device WHERE id = $1 AND revoked_at IS NULL', [deviceId])
  const change = device?.workspace_settings.pending
  if (change) return { requests: [], workingFolder: change }
  const { rows } = await pool.query(
    `SELECT q.id, q.kind, q.url, q.name, q.project_id, p.name AS project FROM repository_request q
     JOIN device d ON d.id = q.device_id AND d.revoked_at IS NULL
     LEFT JOIN project p ON p.id = q.project_id
     WHERE q.device_id = $1 AND q.status = 'pending'
       AND NOT (d.workspace_settings ? 'pending') ORDER BY q.created_at LIMIT 5`, [deviceId])
  // The folder of the project, when there is one: the repository goes into it.
  return { requests: rows.map(({ project, project_id: id, ...request }) => ({
    ...request, ...(id ? { folder: folderOfProject({ id, name: project }) } : {}),
    ...(request.kind === 'clone' && githubCloneAddress(request.url) && { githubProfile: true })
  })) }
}

/** The computer reports once. A repository it added joins the project that asked for it. */
export async function finish (pool, deviceId, id, input) {
  const error = input?.error ? String(input.error).slice(0, 1000) : null
  const repositoryId = error ? null : String(input?.repositoryId ?? '')
  if (!error) {
    // Only a repository joins a project: the desk of the computer is nobody's project.
    const { rowCount } = await pool.query(`SELECT 1 FROM repository WHERE id = $1 AND device_id = $2 AND kind = 'git'`, [repositoryId, deviceId])
    if (!rowCount) throw new HttpError(400, 'This computer has not added that repository')
  }
  await transaction(pool, async db => {
    const { rows: [pendingRequest] } = await db.query(
      "SELECT account_id, project_id FROM repository_request WHERE id = $1 AND device_id = $2 AND status = 'pending'",
      [id, deviceId])
    if (!pendingRequest) return
    await projectForMember(db, pendingRequest.account_id, pendingRequest.project_id)
    const { rows: [done] } = await db.query(
      `UPDATE repository_request SET status = $3, error = $4, repository_id = $5, finished_at = now()
       WHERE id = $1 AND device_id = $2 AND status = 'pending' RETURNING project_id`,
      [id, deviceId, error ? 'failed' : 'done', error, repositoryId])
    if (done?.project_id && repositoryId) {
      await db.query('UPDATE repository SET project_id = $2 WHERE id = $1', [repositoryId, done.project_id])
      const { rows: [cloned] } = await db.query('SELECT project_repository_id FROM repository WHERE id = $1', [repositoryId])
      if (cloned?.project_repository_id) {
        await db.query(
          `UPDATE code_analyzer_prepare_request SET status = 'done', repository_id = $2, error = NULL, updated_at = now()
           WHERE repository_request_id = $1 AND status = 'queued'`,
          [id, repositoryId])
        await db.query(
          `UPDATE code_analyzer_grant SET repository_id = $3, updated_at = now()
           WHERE project_id = $1 AND project_repository_id = $2 AND device_id = $4
             AND repository_id IS NULL AND revoked_at IS NULL`,
          [done.project_id, cloned.project_repository_id, repositoryId, deviceId])
      }
    } else if (error) {
      await db.query(
        `UPDATE code_analyzer_prepare_request SET status = 'declined', error = $2, updated_at = now()
         WHERE repository_request_id = $1 AND status = 'queued'`,
        [id, error])
    }
  })
  return {}
}

/** Keep the request until this paired executor confirms it. New repository requests wait meanwhile. */
export async function requestWorkingFolder (pool, accountId, deviceId, path) {
  if (!isWorkingFolderPath(path)) throw new HttpError(400, 'Enter an absolute path on the computer')
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT workspace_settings FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE',
      [deviceId, accountId])
    if (!device) throw new HttpError(404, 'Unknown computer')
    const current = device.workspace_settings
    if (current.pending?.path === path) return { id: current.pending.id }
    const id = newId('folder')
    const settings = { ...current, pending: { id, path }, error: null }
    await db.query('UPDATE device SET workspace_settings = $2 WHERE id = $1', [deviceId, JSON.stringify(settings)])
    await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: deviceId,
      action: 'working_folder_requested', detail: { requestId: id } })
    return { id }
  })
}

export async function finishWorkingFolder (pool, deviceId, id, input) {
  const error = typeof input?.error === 'string' ? input.error.trim().slice(0, 500) : ''
  if (!error && !isWorkingFolderPath(input?.path)) throw new HttpError(400, 'Report an absolute path or an error')
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT account_id, workspace_settings FROM device WHERE id = $1 AND revoked_at IS NULL FOR UPDATE', [deviceId])
    if (!device) throw new HttpError(403, 'This device has been revoked')
    const current = device.workspace_settings
    if (current.pending?.id !== id) return {}
    const settings = { path: error ? current.path ?? null : input.path, error: error || null, at: new Date().toISOString() }
    await db.query('UPDATE device SET workspace_settings = $2 WHERE id = $1', [deviceId, JSON.stringify(settings)])
    await record(db, { owner: device.account_id, by: computer(deviceId), subject: 'device', id: deviceId,
      action: 'working_folder_answered', detail: { requestId: id, applied: !error } })
    return {}
  })
}
