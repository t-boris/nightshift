import { HttpError } from './errors.mjs'

const AGENT_ID = /^[a-z][a-z0-9-]{1,30}$/
const MODEL_NAME = /^\w[\w.:/[\]-]{0,99}$/
const PERMISSIONS = ['ask', 'auto', 'full']
const SKILL_NAME = /^[\w:.-]{1,80}$/
const SOURCES = ['agent', 'requested', 'default']

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function parseModel (value) {
  if (value !== null && (typeof value !== 'string' || !MODEL_NAME.test(value))) {
    throw new HttpError(400, 'Use a valid model name')
  }
  return value
}

function parseSkills (value) {
  if (!Array.isArray(value) || value.length > 30 ||
      !value.every(name => typeof name === 'string' && SKILL_NAME.test(name))) {
    throw new HttpError(400, 'Use a list of up to 30 skill names')
  }
  return [...new Set(value)]
}

function parseAgentMap (input, { stripClears = false } = {}) {
  if (!isPlainObject(input)) throw new HttpError(400, 'Per-agent settings must be an object')
  const entries = Object.entries(input)
  if (entries.length > 20) throw new HttpError(400, 'Too many agent entries')
  const out = {}
  for (const [id, raw] of entries) {
    if (!AGENT_ID.test(id)) throw new HttpError(400, 'Unknown agent in settings')
    if (!isPlainObject(raw)) throw new HttpError(400, 'Each agent entry must be an object')
    const entry = {}
    if (raw.model !== undefined) {
      const model = parseModel(raw.model)
      if (!stripClears || model !== null) entry.model = model
    }
    if (raw.skills !== undefined) {
      const skills = parseSkills(raw.skills)
      if (!stripClears || skills.length > 0) entry.skills = skills
    }
    if (Object.keys(entry).length) out[id] = entry
  }
  return out
}

/**
 * Validate agent settings.
 * Missing fields inherit. Null model/permission and an empty skills list reset their defaults.
 * Project defaults require per-agent `agents[id]` for models and skills so one agent's model never blocks another.
 */
export function workerSettings (input, { project = false, singleAgent = false, stripClears = false } = {}) {
  if (input === undefined) return {}
  if (!isPlainObject(input)) throw new HttpError(400, 'Agent settings must be an object')
  const settings = {}
  const omitClears = project || stripClears
  if (input.permission !== undefined) {
    if (input.permission !== null && !PERMISSIONS.includes(input.permission)) {
      throw new HttpError(400, 'The mode is ask, auto or full')
    }
    if (!omitClears || input.permission !== null) settings.permission = input.permission
  }
  if (project) {
    if (input.model !== undefined) throw new HttpError(400, 'Choose a default model per agent')
    if (input.skills !== undefined) throw new HttpError(400, 'Choose default skills per agent')
    if (input.agents !== undefined) {
      const agents = parseAgentMap(input.agents, { stripClears: true })
      if (Object.keys(agents).length) settings.agents = agents
    }
    return settings
  }
  if (input.model !== undefined) {
    const model = parseModel(input.model)
    if (!omitClears || model !== null) settings.model = model
  }
  if (input.skills !== undefined) {
    const skills = parseSkills(input.skills)
    if (!omitClears || skills.length > 0) settings.skills = skills
  }
  if (input.agents !== undefined) {
    if (singleAgent) throw new HttpError(400, 'Use model and skills directly for a single agent')
    const agents = parseAgentMap(input.agents, { stripClears: omitClears })
    if (Object.keys(agents).length) settings.agents = agents
  }
  return settings
}

/** Extract the effective flat { model?, permission?, skills? } for one candidate agent from stored worker settings. */
export function settingsForAgent (settings, agentId) {
  if (!settings || typeof settings !== 'object') return {}
  const hasAgents = Boolean(settings.agents && typeof settings.agents === 'object')
  const scoped = hasAgents && agentId && Object.hasOwn(settings.agents, agentId) ? settings.agents[agentId] : null
  const model = scoped?.model ?? (!hasAgents ? settings.model : undefined)
  const skills = scoped?.skills ?? (!hasAgents ? settings.skills : undefined)
  const permission = settings.permission
  return { ...(model && { model }), ...(permission && { permission }), ...(skills?.length && { skills }) }
}

/**
 * Resolve project defaults and task/step overrides for the candidate agent list.
 * Single-agent tasks store flat { model?, permission?, skills? }; multi-agent tasks store { permission?, agents: { ... } }
 * so fallback agents never inherit another agent's model or skills.
 */
export function resolveWorkerSettings (defaults = {}, choices = {}, agents = []) {
  const list = [...new Set((Array.isArray(agents) ? agents : [agents]).filter(Boolean))]
  const permission = choices?.permission !== undefined ? choices.permission : defaults?.permission
  if (list.length <= 1) {
    const id = list[0]
    const defScoped = id && defaults?.agents && Object.hasOwn(defaults.agents, id) ? defaults.agents[id] : null
    const chScoped = id && choices?.agents && Object.hasOwn(choices.agents, id) ? choices.agents[id] : null
    const defModel = defScoped?.model ?? (!defaults?.agents ? defaults?.model : undefined)
    const defSkills = defScoped?.skills ?? (!defaults?.agents ? defaults?.skills : undefined)
    const chModel = chScoped && Object.hasOwn(chScoped, 'model') ? chScoped.model : choices?.model
    const chSkills = chScoped && Object.hasOwn(chScoped, 'skills') ? chScoped.skills : choices?.skills
    const model = chModel !== undefined ? chModel : defModel
    const skills = chSkills !== undefined ? chSkills : defSkills
    return { ...(model && { model }), ...(permission && { permission }), ...(skills?.length && { skills }) }
  }
  const primary = list[0]
  const perAgent = {}
  for (const id of list) {
    const defScoped = defaults?.agents && Object.hasOwn(defaults.agents, id) ? defaults.agents[id] : null
    const chScoped = choices?.agents && Object.hasOwn(choices.agents, id) ? choices.agents[id] : null
    const defModel = defScoped?.model
    const defSkills = defScoped?.skills ?? (!defaults?.agents ? defaults?.skills : undefined)
    const chModel = chScoped && Object.hasOwn(chScoped, 'model') ? chScoped.model : (id === primary ? choices?.model : undefined)
    const chSkills = chScoped && Object.hasOwn(chScoped, 'skills') ? chScoped.skills : choices?.skills
    const model = chModel !== undefined ? chModel : defModel
    const skills = chSkills !== undefined ? chSkills : defSkills
    const entry = { ...(model && { model }), ...(skills?.length && { skills }) }
    if (Object.keys(entry).length) perAgent[id] = entry
  }
  return { ...(permission && { permission }), ...(Object.keys(perAgent).length && { agents: perAgent }) }
}

/** Defaults of the project that owns this repository, including a historical clone. */
export async function repositoryDefaults (db, account, repository) {
  const { rows: [row] } = await db.query(
    `SELECT p.settings->'worker' AS worker
     FROM project p WHERE (p.account_id = $1 OR EXISTS
       (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $1)) AND p.id = coalesce(
       (SELECT project_id FROM project_repository WHERE id = $2),
       (SELECT CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END
        FROM repository r JOIN device d ON d.id = r.device_id
        LEFT JOIN project_repository pr ON pr.id = r.project_repository_id
        WHERE r.id = $2 AND d.account_id = $1))`, [account, repository])
  return row?.worker ?? {}
}

/**
 * Only structured, non-sensitive settings from the executor are projected into attempt history.
 * Each field is validated independently so one unexpected value never drops the rest of the launch record.
 */
export function reportedLaunch (data) {
  if (!isPlainObject(data)) return null
  const model = typeof data.model === 'string' && MODEL_NAME.test(data.model) ? data.model : null
  const permission = PERMISSIONS.includes(data.permission) ? data.permission : null
  const skills = Array.isArray(data.skills)
    ? [...new Set(data.skills.filter(name => typeof name === 'string' && SKILL_NAME.test(name)))].slice(0, 30)
    : []
  if (!model && !permission && !skills.length) return null
  let source = null
  if (isPlainObject(data.source)) {
    const clean = {}
    for (const key of ['model', 'permission', 'skills']) {
      if (!SOURCES.includes(data.source[key])) continue
      if (key === 'model' && data.model != null && model === null) continue
      if (key === 'permission' && data.permission != null && permission === null) continue
      clean[key] = data.source[key]
    }
    if (Object.keys(clean).length) source = clean
  }
  return { model, permission, skills, ...(source ? { source } : {}) }
}
