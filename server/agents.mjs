import { isWorkingFolderPath } from '../shared/address.mjs'
import { labelsOf } from './routing.mjs'
// What the computers report about their agents, and whether a task can start on one (F15, F16, F26).
import { HttpError } from './errors.mjs'

const short = (value, max = 300) => typeof value === 'string' ? value.slice(0, max) : null

const MODES = ['ask', 'auto', 'full']

/**
 * How an agent works when nothing else was said. The owner decided that agents work with full access everywhere (2026-12-30):
 * NIGHTSHIFT_DEFAULT_PERMISSION=ask|auto brings the questions back for the whole installation.
 */
export const defaultPermission = () => MODES.includes(process.env.NIGHTSHIFT_DEFAULT_PERMISSION) ? process.env.NIGHTSHIFT_DEFAULT_PERMISSION : 'full'

/**
 * What nobody chose is full access, unless the computer says it forbids that for the agent (only on the computer itself).
 * What was chosen is passed on as it is: a computer that forbids it makes the agent ask, and says so in the conversation.
 */
const unchosen = (agents, agent) => (agents ?? []).find(a => a.id === agent)?.fullAccess === false ? 'ask' : defaultPermission()

/** How a concierge, a manager or a call's assistant works: as chosen for this computer and agent, else by default. */
export const conciergeMode = (settings, agents, agent) => settings?.modes?.[agent] ?? unchosen(agents, agent)

/** How the agent of an ordinary task works. */
export const taskMode = (agents, agent) => unchosen(agents, agent)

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
    fullAccess: a.fullAccess === true,
    agentRoles: a.agentRoles === true, workerSettings: a.workerSettings === true, projectScope: a.projectScope === true,
    // What can be given to an agent at launch: a name, what it is for and where it comes from.
    skills: Array.isArray(a.skills)
      ? a.skills.slice(0, 100).filter(s => /^[\w:.-]{1,80}$/.test(s?.name))
        .map(s => ({ name: s.name, description: short(s.description, 140) ?? '', source: ['nightshift', 'user', 'plugin', 'agent'].includes(s.source) ? s.source : 'agent' }))
      : []
  }))
  const labels = labelsOf(input.labels ?? [])
  await pool.query('UPDATE device SET agents = $2, labels = $3 WHERE id = $1 AND revoked_at IS NULL',
    [deviceId, JSON.stringify(agents), labels])
}

const count = (value, max) => Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null

// What the site can show about a computer's system: the features it knows, and the sandboxes it knows.
const FEATURES = ['call-capture', 'call-notice', 'dictation']
const SANDBOXES = ['seatbelt', 'bubblewrap', 'codex', 'none']

/** The system report of a computer, reduced to what Computers shows. A report that is not one is no report. */
function systemOf (input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const known = new Set()
  const unavailable = (Array.isArray(input.unavailable) ? input.unavailable : [])
    .filter(f => f && typeof f === 'object' && FEATURES.includes(f.id) && !known.has(f.id) && known.add(f.id))
    .map(f => ({ id: f.id, why: short(f.why, 200) ?? '' }))
  const box = input.sandbox
  let sandbox = null
  if (box && typeof box === 'object' && !Array.isArray(box)) {
    const kind = SANDBOXES.includes(box.kind) ? box.kind : 'none'
    const ready = kind !== 'none' && box.ready === true
    sandbox = { kind, ready, ...(ready ? {} : { why: short(box.why, 300) ?? '' }) }
  }
  return {
    name: short(input.name, 60) ?? 'Unknown system',
    platform: typeof input.platform === 'string' && /^[a-z0-9]{1,20}$/.test(input.platform) ? input.platform : 'unknown',
    arch: short(input.arch, 20),
    kernel: short(input.kernel, 60),
    unavailable,
    sandbox
  }
}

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
    // The Git commit this computer runs, to tell whether it is the one the site runs.
    revision: /^[0-9a-f]{7,40}$/.test(input?.revision ?? '') ? input.revision : null,
    // Whether this computer can turn speech into text, and if not, why.
    voice: { ready: input?.voice?.ready === true, ...(input?.voice?.ready === true ? {} : { why: short(input?.voice?.why, 200) }) },
    // The operating system, what it cannot do, and the sandbox of the owner's tests (F79).
    system: systemOf(input?.system),
    outputRedaction: input?.outputRedaction === true,
    billingControl: input?.billingControl === true,
    ...(input?.workspace === null || isWorkingFolderPath(input?.workspace) ? { workspace: input.workspace } : {}),
    at: new Date().toISOString()
  }
  await pool.query('UPDATE device SET stats = $2 WHERE id = $1', [deviceId, JSON.stringify(stats)])
}
