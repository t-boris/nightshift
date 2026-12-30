// What the computers report about their agents, and whether a task can start on one (F15, F16, F26).
import { HttpError } from './errors.mjs'

const short = (value, max = 300) => typeof value === 'string' ? value.slice(0, max) : null

/** Keep only the known fields of a capability report. */
export async function reportAgents (pool, deviceId, input) {
  if (!Array.isArray(input?.agents) || input.agents.length > 20) throw new HttpError(400, 'A list of agents is required')
  const agents = input.agents.filter(a => /^[a-z][a-z0-9-]{1,30}$/.test(a?.id)).map(a => ({
    id: a.id,
    name: short(a.name, 60) ?? a.id,
    found: a.found === true,
    version: short(a.version, 100),
    destination: short(a.destination, 40) ?? 'unknown',
    available: a.available === true,
    reason: short(a.reason),
    limited: short(a.limited),
    checkedAt: short(a.checkedAt, 40),
    models: Array.isArray(a.models) ? a.models.slice(0, 40).map(m => short(m, 80)).filter(Boolean) : [],
    fullAccess: a.fullAccess === true
  }))
  await pool.query('UPDATE device SET agents = $2 WHERE id = $1', [deviceId, JSON.stringify(agents)])
}
