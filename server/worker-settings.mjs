import { HttpError } from './errors.mjs'

/** Missing fields inherit. Null model / permission and an empty skills list reset their defaults. */
export function workerSettings (input) {
  if (input === undefined) return {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Agent settings must be an object')
  const settings = {}
  if (input.model !== undefined) {
    if (input.model !== null && (typeof input.model !== 'string' || !/^\w[\w.:/-]{0,79}$/.test(input.model))) {
      throw new HttpError(400, 'Use a valid model name')
    }
    settings.model = input.model
  }
  if (input.permission !== undefined) {
    if (input.permission !== null && !['ask', 'auto', 'full'].includes(input.permission)) {
      throw new HttpError(400, 'The mode is ask, auto or full')
    }
    settings.permission = input.permission
  }
  if (input.skills !== undefined) {
    if (!Array.isArray(input.skills) || input.skills.length > 30 ||
        !input.skills.every(name => typeof name === 'string' && /^[\w:.-]{1,80}$/.test(name))) {
      throw new HttpError(400, 'Use a list of up to 30 skill names')
    }
    settings.skills = [...new Set(input.skills)]
  }
  return settings
}

export function resolveWorkerSettings (defaults, choices) {
  const { model, permission, skills } = { ...defaults, ...choices }
  return { ...(model && { model }), ...(permission && { permission }), ...(skills?.length && { skills }) }
}

/** Defaults of the project that owns this repository, including a historical clone. */
export async function repositoryDefaults (db, account, repository) {
  const { rows: [row] } = await db.query(
    `SELECT p.settings->'worker' AS worker
     FROM project p WHERE p.account_id = $1 AND p.id = coalesce(
       (SELECT project_id FROM project_repository WHERE id = $2 AND account_id = $1),
       (SELECT CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END
        FROM repository r JOIN device d ON d.id = r.device_id
        LEFT JOIN project_repository pr ON pr.id = r.project_repository_id
        WHERE r.id = $2 AND d.account_id = $1))`, [account, repository])
  return row?.worker ?? {}
}

/** Only structured, non-sensitive settings from the executor are projected into attempt history. */
export function reportedLaunch (data) {
  try {
    const { model = null, permission, skills = [] } = workerSettings(data)
    return permission ? { model, permission, skills } : null
  } catch {
    return null
  }
}
