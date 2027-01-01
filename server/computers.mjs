// The owner's conversations with the agents on their computers: the concierge of each computer, and a word
// into any agent that is working.
import { listRoles, scopedRole, snapshot } from './roles.mjs'
import { resolveWorkerSettings, settingsForAgent } from './worker-settings.mjs'
import { folderOfProject } from '../shared/address.mjs'
import { blockReason } from '../shared/agents.mjs'
import { newId, sha256 } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { appendCommand, FINISHED, insertTask, lockComputerOf, queueAttempt } from './tasks.mjs'
import { managerBlock } from './routing.mjs'

const words = value => {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > 20000) throw new HttpError(400, 'Write a message of at most 20000 characters')
  return text
}

/** Pass a message into the running attempt of a task, inside the caller's transaction. */
export async function deliver (db, taskId, text) {
  const { rows: [attempt] } = await db.query(
    `SELECT a.id, a.device_id, a.generation FROM attempt a JOIN device d ON d.id = a.device_id
     WHERE a.task_id = $1 AND a.state = 'open' AND d.revoked_at IS NULL`, [taskId])
  if (!attempt) throw new HttpError(409, 'No agent is working on this now')
  await appendCommand(db, attempt.device_id, attempt.id,
    { op: 'say', attempt: attempt.id, generation: attempt.generation, say: newId('say'), text })
}

export async function say (pool, accountId, taskId, input) {
  const text = words(input?.text)
  return transaction(pool, async db => {
    await lockComputerOf(db, taskId, accountId)
    const { rows: [task] } = await db.query('SELECT id FROM task WHERE id = $1 AND account_id = $2 FOR UPDATE',
      [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    await deliver(db, task.id, text)
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: task.id, action: 'say' })
    return {}
  })
}

const PERMISSIONS = ['ask', 'auto', 'full']

/** What the owner chose for this agent at launch: its model and its mode. Left out, the computer's defaults apply. */
function choices (input) {
  const model = String(input?.model ?? '').trim()
  if (model && !/^[\w.:/-]{1,80}$/.test(model)) throw new HttpError(400, 'Unknown model name')
  if (input?.permission && !PERMISSIONS.includes(input.permission)) throw new HttpError(400, 'The mode is ask, auto or full')
  const skills = input?.skills
  if (skills !== undefined && (!Array.isArray(skills) || skills.length > 30 || !skills.every(s => typeof s === 'string' && /^[\w:.-]{1,80}$/.test(s)))) {
    throw new HttpError(400, 'Skills are a list of names')
  }
  return { ...(model ? { model } : {}), ...(input?.permission ? { permission: input.permission } : {}), ...(skills?.length ? { skills: [...new Set(skills)] } : {}) }
}

/**
 * Write to the concierge of a computer. A working one hears it at once; an idle one continues the
 * conversation; `fresh` starts a new one, and `task` names the conversation to continue.
 */
export async function talk (pool, accountId, deviceId, requestKey, input) {
  const manager = input?.manager
  // The first turn checks the project before the manager waits for its workers.
  const text = manager && !input?.text ? MANAGER_START : words(input?.text)
  const chosen = choices(input)
  if (manager && !input?.fresh) throw new HttpError(400, 'A manager is launched, not continued from here: name the conversation to continue')
  if (manager && input?.call) throw new HttpError(400, 'A conversation is the manager of a project or the assistant of a call, not both')
  return transaction(pool, async db => {
    // The computer first: a message to a running agent writes a command for it (see appendCommand).
    await db.query('SELECT id FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE', [deviceId, accountId])
    const { rows: [desk] } = await db.query(
      `SELECT r.id, r.device_id, d.concierge_settings AS settings, d.agents, d.name AS computer FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.id = $1 AND d.account_id = $2 AND d.revoked_at IS NULL AND r.kind = 'concierge' AND r.removed_at IS NULL
       FOR UPDATE OF r`, [deviceId, accountId])
    if (!desk) throw new HttpError(409, 'This computer offers no concierge: it is forbidden there, or NightShift there has not connected since it was updated')
    const { rows: [task] } = input?.fresh
      ? { rows: [] }
      : input?.task
        ? await db.query(`SELECT * FROM task WHERE id = $1 AND repository_id = $2 AND mode = 'concierge' AND NOT ${GONE} FOR UPDATE`,
          [String(input.task), desk.id])
        // The computer's own concierge: a project's manager is another conversation and is named when it is meant.
        : await db.query(`SELECT * FROM task WHERE repository_id = $1 AND mode = 'concierge' AND NOT ${GONE} AND NOT (data ? 'manager') AND NOT (data ? 'call') ORDER BY number DESC LIMIT 1 FOR UPDATE`,
          [desk.id])
    if (input?.task && !input?.fresh && !task) throw new HttpError(404, 'Unknown agent on this computer')
    // The computer's concierge, unless this message names another. Left undecided, the conversation keeps its agent.
    const agent = input?.agent || (task ? undefined : desk.settings.agent) || undefined
    if (task && input.roleId && task.agent_role?.id !== input.roleId) throw new HttpError(409, 'Start a new conversation to change roles')
    const lead = manager ? await managerLaunch(db, accountId, requestKey, manager, { desk, agent }) : null
    // The assistant of a call is launched for one call and keeps it.
    const call = input?.call && !task ? await callLaunch(db, accountId, input.call) : null
    // A conversation keeps the model, mode and skills it was launched with, and a manager its project.
    const data = { ...(task ? { model: task.data?.model, permission: task.data?.permission, skills: task.data?.skills, manager: task.data?.manager, call: task.data?.call } : {}), ...chosen,
      ...(lead ? { manager: lead } : {}), ...(call ? { call } : {}), ...(input?.note === true ? { note: true } : {}) }
    if (input?.model === null) delete data.model
    if (input?.permission === null) delete data.permission
    if (Array.isArray(input?.skills) && !input.skills.length) delete data.skills
    for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key]
    const by = person(accountId)
    if (!task) {
      const purpose = lead ? 'manager' : call ? 'call' : 'concierge'
      const scope = lead?.project ?? call?.project ?? null
      const role = input.roleId
        ? await scopedRole(db, accountId, input.roleId, scope)
        : (await listRoles(db, accountId, scope)).find(r => r.starter === purpose)
      const created = await insertTask(db, accountId, requestKey,
        { repositoryId: desk.id, instruction: text, mode: 'concierge', agent, data,
          roleId: role.id, snapshot: snapshot(role, purpose),
          settings: !input.roleId && !Object.keys(role.settings).length ? {} : { ...chosen, ...(input.skills !== undefined && { skills: input.skills }),
            ...(input.model === null && { model: null }), ...(input.permission === null && { permission: null }) } }, by)
      return { id: created.id }
    }
    if (task.status === 'running') {
      await deliver(db, task.id, text)
      await record(db, { owner: accountId, by, subject: 'task', id: task.id, action: 'say' })
    } else if (FINISHED.includes(task.status)) {
      // A manager that continues, with its own agent or another, still needs every folder of its project to permit it.
      if (task.data?.manager?.project) {
        const reason = await managerBlock(db, task.data.manager.project, desk.device_id, agent ?? task.agent, desk)
        if (reason) throw new HttpError(400, reason)
      }
      let options = null
      if (Object.keys(task.worker_settings ?? {}).length) {
        const nextAgent = agent ?? task.agent
        const switched = Boolean(agent && agent !== task.agent)
        const current = settingsForAgent(task.worker_settings, task.agent)
        const base = switched ? (current.permission ? { permission: current.permission } : {}) : current
        const nextChoices = {
          ...chosen,
          ...(input?.model === null && { model: null }),
          ...(input?.permission === null && { permission: null }),
          ...(input?.skills !== undefined && { skills: chosen.skills ?? [] })
        }
        options = resolveWorkerSettings(base, nextChoices, [nextAgent])
      }
      await queueAttempt(db, task, { requestKey, hash: sha256(text), body: text, mode: 'concierge', data, agent, options, by })
      await record(db, { owner: accountId, by, subject: 'task', id: task.id, action: 'follow_up' })
    } else {
      throw new HttpError(409, 'The concierge has not started on the earlier message yet. Try again in a moment')
    }
    return { id: task.id }
  })
}

/** The call an assistant is launched for: the owner's own, not removed, and without a live assistant already. */
async function callLaunch (db, accountId, input) {
  const id = String(input?.id ?? '')
  const { rows: [call] } = await db.query(
    'SELECT id, title, project_id FROM discovery WHERE id = $1 AND account_id = $2 AND removed_at IS NULL FOR UPDATE', [id, accountId])
  if (!call) throw new HttpError(404, 'Unknown call')
  const { rows: [existing] } = await db.query(
    `SELECT id FROM task WHERE account_id = $1 AND mode = 'concierge' AND data->'call'->>'id' = $2 AND NOT ${GONE}
       AND status IN ('assigned', 'running', 'waiting', 'succeeded') LIMIT 1`, [accountId, id])
  if (existing) throw new HttpError(409, 'This call has an assistant already')
  return { id: call.id, title: call.title, ...(call.project_id ? { project: call.project_id } : {}) }
}

export const MANAGER_START = 'You are now the manager of this project. Check readiness using only this project folder. ' +
  'Review the local repositories, setup instructions, tests and CI configuration that are present. ' +
  'If the repository is missing, report that without looking elsewhere. Report what is ready and what is blocked. ' +
  'Ask the owner before installing anything or changing settings. Then wait for requests from the project’s workers.'

/** The project a manager is launched for: the owner's own, without a manager already, and the folder it works in. */
async function managerLaunch (db, accountId, requestKey, input, { desk, agent }) {
  const id = String(input?.project ?? '')
  // The project is locked so that two launches at once cannot both find it without a manager.
  const { rows: [project] } = await db.query('SELECT id, name FROM project WHERE id = $1 AND account_id = $2 FOR UPDATE', [id, accountId])
  if (!project) throw new HttpError(400, 'Unknown project')
  const { rows: [existing] } = await db.query(
    `SELECT d.name FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
     WHERE t.account_id = $1 AND t.mode = 'concierge' AND t.data->'manager'->>'project' = $2 AND NOT (t.data @> '{"dismissed": true}')
       AND t.status IN ('assigned', 'running', 'waiting', 'succeeded') AND t.request_key IS DISTINCT FROM $3 LIMIT 1`,
    [accountId, project.id, requestKey])
  if (existing) throw new HttpError(409, `${project.name} already has a manager, on ${existing.name}. Stop or delete it first`)
  const reason = await managerBlock(db, project.id, desk.device_id, agent ?? 'codex', desk)
  if (reason) throw new HttpError(400, reason)
  return { project: project.id, folder: folderOfProject(project) }
}

/** Whether the owner has taken a conversation off the list. */
export const GONE = `(data @> '{"dismissed": true}')`

/**
 * Take agents off the list of a computer: the one named, once it is not working, or all that have stopped (failed,
 * stopped or interrupted; one that is only idle, waiting for the next word, is not stopped). Nothing is erased. What an
 * agent did stays in the log and in the costs; it only stops being shown, and the conversation cannot be continued.
 */
export async function dismiss (pool, accountId, deviceId, taskId) {
  return transaction(pool, async db => {
    const { rows: [desk] } = await db.query(
      `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.id = $1 AND d.account_id = $2 AND d.revoked_at IS NULL AND r.kind = 'concierge'`, [deviceId, accountId])
    if (!desk) throw new HttpError(404, 'Unknown computer')
    if (taskId) {
      const { rows: [task] } = await db.query(
        'SELECT status FROM task WHERE id = $1 AND repository_id = $2 AND mode = \'concierge\' FOR UPDATE', [taskId, desk.id])
      if (!task) throw new HttpError(404, 'Unknown agent on this computer')
      if (!FINISHED.includes(task.status)) throw new HttpError(409, 'Stop the agent first')
    }
    const { rowCount } = await db.query(
      `UPDATE task SET data = data || '{"dismissed": true}'
       WHERE repository_id = $1 AND mode = 'concierge' AND NOT ${GONE} AND status = ANY($2) AND ($3::text IS NULL OR id = $3)`,
      [desk.id, taskId ? FINISHED : FINISHED.filter(status => status !== 'succeeded'), taskId ?? null])
    if (rowCount) {
      await record(db, taskId
        ? { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'dismiss', detail: { deviceId } }
        : { owner: accountId, by: person(accountId), subject: 'device', id: deviceId, action: 'dismiss_agents', detail: { dismissed: rowCount } })
    }
    return { dismissed: rowCount }
  })
}

/** The skills each agent on a computer can be given. */
export async function skills (pool, accountId, deviceId) {
  const { rows: [device] } = await pool.query(
    'SELECT agents FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Unknown computer')
  return { agents: Object.fromEntries((device.agents ?? []).filter(a => a.available).map(a => [a.id, a.skills ?? []])) }
}

const REPORT = measures => [
  'Write a short comment for the owner on how this computer is doing. At most three sentences, plain words.',
  'Say whether anything needs attention and what to do about it. Do not run commands unless the numbers below ' +
    'are not enough, and change nothing.',
  `Measurements: ${measures}`
].join('\n')

const gigabytes = bytes => `${Math.round(bytes / 2 ** 30)} GB`

/** Ask the concierge of a computer to comment on what the computer measured. Its answer becomes the note. */
export async function report (pool, accountId, deviceId, requestKey) {
  const { rows: [device] } = await pool.query(
    'SELECT stats, agents, name FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [deviceId, accountId])
  if (!device) throw new HttpError(404, 'Unknown computer')
  const { stats, agents } = device
  const measures = [
    stats.cpu != null && `processor load ${stats.cpu}%`,
    stats.memory?.total && `memory ${gigabytes(stats.memory.free)} free of ${gigabytes(stats.memory.total)}`,
    stats.disk?.total && `disk ${gigabytes(stats.disk.free)} free of ${gigabytes(stats.disk.total)}`,
    stats.uptime != null && `up for ${Math.round(stats.uptime / 3600)} hours`,
    ...agents.filter(a => a.found).map(a => `${a.name}: ${a.available ? `ready, ${a.version ?? 'version unknown'}` : a.reason ?? 'not ready'}${a.limited ? ` (${a.limited})` : ''}`)
  ].filter(Boolean).join('; ')
  return talk(pool, accountId, deviceId, requestKey, { text: REPORT(measures || 'none reported yet'), fresh: true, note: true })
}
