import { newId } from '../shared/protocol.mjs'
import { STARTERS, fixedParts } from '../shared/roles.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { workerSettings, resolveWorkerSettings } from './worker-settings.mjs'

const missing = () => new HttpError(404, 'Unknown role')
const columns = `r.id, r.project_id AS "projectId", r.starter, v.version, v.name, v.prompt, v.settings,
  v.saved_at AS "savedAt", a.name AS author`
const source = `agent_role r JOIN agent_role_version v ON v.role_id = r.id
  LEFT JOIN account a ON a.id = v.author_account`
const BUILTIN_PURPOSES = new Set(['concierge', 'manager', 'call'])

// The read-only rules depend on how a role runs (worker, project manager, review step), never on which role it is,
// so every role shows the same blocks the executor will append.
function describe (role) {
  const original = STARTERS[role.starter]
  const { always, when } = fixedParts()
  return { ...role, fixed: always, fixedWhen: when, ...(original && { original: original[1] }) }
}

function fields (input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 80 || name.includes('\0')) throw new HttpError(400, 'Enter a role name of 1 to 80 characters')
  const prompt = input?.prompt
  if (typeof prompt !== 'string' || prompt.includes('\0') || prompt.length > 12000) {
    throw new HttpError(400, 'Use a prompt of up to 12,000 characters')
  }
  // Role settings are defaults: empty/null values mean "inherit", never clearing project defaults.
  return { name, prompt, settings: workerSettings(input.settings, { singleAgent: true, stripClears: true }) }
}

async function append (db, id, version, author, { name, prompt, settings }) {
  await db.query(`INSERT INTO agent_role_version (role_id, version, name, prompt, settings, author_account)
    VALUES ($1,$2,$3,$4,$5,$6)`, [id, version, name, prompt, settings, author])
}

// Initialize a scope once, in a single transaction. Concurrent first visits never overwrite a role.
// Computer-level Concierge lives only in Personal roles; projects keep the 8 project-applicable starters.
export async function listRoles (db, account, project = null) {
  const keys = Object.keys(STARTERS).filter(key => !project || key !== 'concierge')
  const read = async () => (await db.query(`SELECT ${columns} FROM ${source}
    WHERE r.account_id = $1 AND r.project_id IS NOT DISTINCT FROM $2 AND r.removed_at IS NULL
      AND ($2::text IS NULL OR r.starter IS DISTINCT FROM 'concierge')
      AND v.version = r.version ORDER BY v.name, r.id`, [account, project])).rows
  let rows = await read()
  const absent = keys.filter(key => !rows.some(r => r.starter === key))
  if (absent.length) {
    for (const key of absent) {
      const id = newId('role')
      const added = await db.query(`INSERT INTO agent_role (id, account_id, project_id, starter)
        VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [id, account, project, key])
      const [name, prompt] = STARTERS[key]
      if (added.rowCount) await append(db, id, 1, null, { name, prompt, settings: {} })
    }
    rows = await read()
  }
  const rank = r => r.starter ? keys.indexOf(r.starter) : keys.length
  return rows.sort((a, b) => rank(a) - rank(b)).map(describe)
}

export async function getRole (db, account, id, lock = 'SHARE') {
  const { rows: [role] } = await db.query(`SELECT ${columns} FROM ${source}
    WHERE r.id = $1 AND r.account_id = $2 AND r.removed_at IS NULL AND v.version = r.version
    FOR ${lock} OF r`, [id, account])
  if (!role) throw missing()
  return describe(role)
}

export async function scopedRole (db, account, id, project) {
  const role = await getRole(db, account, id)
  if (role.projectId && role.projectId !== project) throw missing()
  return role
}

export async function createRole (db, account, input, project = null, meta = {}) {
  const content = fields(input)
  const id = newId('role')
  await db.query('INSERT INTO agent_role (id, account_id, project_id) VALUES ($1,$2,$3)', [id, account, project])
  await append(db, id, 1, account, content)
  await record(db, {
    owner: account, by: person(account), subject: 'role', id, action: 'create',
    detail: { name: content.name, projectId: project, ...(meta.sourceId && { sourceId: meta.sourceId }), ...(meta.imported && { imported: true }) }
  })
  return getRole(db, account, id)
}

export function roleRoutes (route, pool, json) {
  const handle = (status, work) => async ({ response, account, params, body, search }) =>
    json(response, status, await transaction(pool, db => work(db, account, params.role, body, search)))
  const write = reset => handle(200, async (db, account, id, body) => {
    const role = await getRole(db, account, id, 'UPDATE')
    if (role.version !== body.version) throw new HttpError(409, 'This role has changed. Reload before saving.')
    if (reset && !role.starter) throw new HttpError(409, 'Only starter roles can be reset')
    const next = reset ? { ...role, prompt: role.original } : fields(body)
    await append(db, id, role.version + 1, account, next)
    await db.query('UPDATE agent_role SET version = version + 1 WHERE id = $1', [id])
    await record(db, {
      owner: account, by: person(account), subject: 'role', id, action: reset ? 'reset' : 'change',
      detail: { version: role.version + 1, name: next.name }
    })
    return getRole(db, account, id)
  })
  return [
    route('GET', '/api/roles', { query: { project: 'project' } },
      handle(200, async (db, account, id, body, search) => ({ roles: await listRoles(db, account, search.get('project') || null) }))),
    route('GET', '/api/roles/:role', {}, handle(200, async (db, account, id) => {
      const role = await getRole(db, account, id)
      const { rows: history } = await db.query(`SELECT ${columns} FROM ${source}
        WHERE r.id = $1 AND r.account_id = $2 ORDER BY v.version DESC`, [id, account])
      return { ...role, history }
    })),
    route('POST', '/api/roles', { json: true, body: { projectId: 'project', sourceId: 'role' }, fields: ['name', 'prompt', 'settings'] },
      handle(201, async (db, account, id, input) => {
        const role = input.sourceId ? await getRole(db, account, input.sourceId) : null
        return createRole(db, account, role ? { ...role, name: input.name || role.name + ' copy' } : input,
          input.projectId || null, role ? { sourceId: role.id } : {})
      })),
    route('PUT', '/api/roles/:role', { json: true, fields: ['version', 'name', 'prompt', 'settings'] }, write(false)),
    route('POST', '/api/roles/:role/reset', { json: true, fields: ['version'] }, write(true)),
    route('DELETE', '/api/roles/:role', {}, handle(200, async (db, account, id) => {
      const role = await getRole(db, account, id, 'UPDATE')
      if (role.starter) throw new HttpError(409, 'Starter roles cannot be removed')
      const { rows } = await db.query(`SELECT w.name FROM workflow w
        LEFT JOIN LATERAL (SELECT definition FROM workflow_version WHERE workflow_id = w.id ORDER BY number DESC LIMIT 1) pub ON true
        WHERE w.account_id = $1 AND w.removed_at IS NULL AND
          (w.draft->'steps' @> $2::jsonb OR (w.unpublished_at IS NULL AND pub.definition->'steps' @> $2::jsonb))`,
      [account, JSON.stringify([{ roleId: id }])])
      if (rows.length) throw new HttpError(409, 'Used by workflows: ' + rows.map(r => r.name).join(', '))
      await db.query('UPDATE agent_role SET removed_at = now(), removed_by = $2 WHERE id = $1', [id, account])
      // Clear any remembered manager role preference on projects that pointed to this removed role.
      await db.query(`UPDATE project SET settings = settings - 'roleId' WHERE account_id = $1 AND settings->>'roleId' = $2`, [account, id])
      await record(db, { owner: account, by: person(account), subject: 'role', id, action: 'remove', detail: { name: role.name } })
      return { id }
    }))
  ]
}

export function snapshot ({ id, name, version, prompt, settings, starter }, purpose = 'worker') {
  const builtin = BUILTIN_PURPOSES.has(purpose) && starter === purpose && prompt === STARTERS[purpose]?.[1]
  return { id, name, version, prompt, settings, purpose, ...(builtin && { builtin: true }) }
}

// A role supplies defaults between the project and explicit choices. Permission applies to every
// candidate agent; flat model and skills apply only to the primary CLI so fallback CLIs stay usable.
export function roleOptions (defaults, role, overrides, agents) {
  if (!role) return resolveWorkerSettings(defaults, overrides, agents)
  if (agents.length <= 1) return resolveWorkerSettings(resolveWorkerSettings(defaults, role.settings, agents), overrides, agents)
  const [primary] = agents
  const fallbackRole = role.settings?.permission ? { permission: role.settings.permission } : {}
  const scoped = {}
  for (const agent of agents) {
    const base = resolveWorkerSettings(defaults, agent === primary ? role.settings : fallbackRole, [agent])
    const agentOverrides = agent === primary
      ? overrides
      : { ...(overrides?.permission !== undefined ? { permission: overrides.permission } : {}),
          ...(overrides?.agents && Object.hasOwn(overrides.agents, agent) ? { agents: { [agent]: overrides.agents[agent] } } : {}) }
    const { permission, ...options } = resolveWorkerSettings(base, agentOverrides, [agent])
    if (Object.keys(options).length) scoped[agent] = options
  }
  const permission = resolveWorkerSettings(resolveWorkerSettings(defaults, role.settings, agents), overrides, agents).permission
  return { ...(Object.keys(scoped).length && { agents: scoped }), ...(permission && { permission }) }
}
