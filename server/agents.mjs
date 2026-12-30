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

const count = (value, max) => Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null

/** What a computer measures about itself. Only numbers and short names are kept. */
export async function reportStats (pool, deviceId, input) {
  const stats = {
    cpu: count(input?.cpu, 1000),
    memory: { total: count(input?.memory?.total, 2 ** 50), free: count(input?.memory?.free, 2 ** 50) },
    disk: { total: count(input?.disk?.total, 2 ** 60), free: count(input?.disk?.free, 2 ** 60) },
    uptime: count(input?.uptime, 2 ** 32),
    cores: count(input?.cores, 4096),
    node: short(input?.node, 30),
    platform: short(input?.platform, 40),
    version: short(input?.version, 30),
    // Whether this computer can turn speech into text, and if not, why.
    voice: { ready: input?.voice?.ready === true, ...(input?.voice?.ready === true ? {} : { why: short(input?.voice?.why, 200) }) },
    at: new Date().toISOString()
  }
  await pool.query('UPDATE device SET stats = $2 WHERE id = $1', [deviceId, JSON.stringify(stats)])
}
