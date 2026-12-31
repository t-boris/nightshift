// A project manager answers the questions and plain permission requests of the project's workers first (stage 4).
// The manager is a concierge-mode conversation on a chosen computer, working in the folder of the project. It is told
// about a request in a message and decides in lines the service reads in what it says. A request it does not decide
// belongs to the owner again, with the manager's note, and the owner is told then.
//
// Nothing here takes a lock on another computer while events of a computer are being ingested: ingest only records
// where a request is and what the manager said, and the tick tells the manager and applies its decisions, each in a
// transaction of its own that locks in the order ingest does (computer, task, request).
import { posix } from 'node:path'
import { blockReason } from '../shared/agents.mjs'
import { transaction } from './db.mjs'
import { deliver } from './computers.mjs'
import { HttpError } from './errors.mjs'
import { ANYTHING, FILE_TOOLS, plain } from './rules.mjs'
import { lockDevice } from './scheduler.mjs'
import { system } from './activity.mjs'
import { queueAttempt, settle } from './tasks.mjs'

/** How long a request may wait with the manager. */
export const waitSeconds = () => Number(process.env.NIGHTSHIFT_MANAGER_SECONDS) || 300
/** At most this many requests wait with one manager; the rest go to the owner, which also bounds what a manager costs. */
const MAX_WAITING = 5
/** A manager in one of these states can be given a message now. */
const LIVE = ['running', 'succeeded', 'waiting']
/** A manager that is starting cannot hear yet; requests for it are kept and told when it has started. */
const STARTING = [...LIVE, 'assigned']
/** A manager can be reached when its computer is connected and takes work. */
const REACHABLE = `d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false) AND NOT d.paused AND d.accepting_work AND r.removed_at IS NULL`
const QUEUED_LIMIT = 20000

// Programs and sub-commands that reach the network. Only Codex says so itself; for the others the command is read.
const NETWORK_PROGRAMS = new Set(['curl', 'wget', 'ssh', 'scp', 'sftp', 'rsync', 'nc', 'ncat', 'telnet', 'ftp', 'gh', 'aws',
  'gcloud', 'az', 'kubectl', 'terraform', 'vercel', 'netlify', 'heroku', 'fly', 'flyctl', 'ping', 'dig', 'nslookup'])
const NETWORK_COMMANDS = /^(git (push|fetch|pull|clone|remote|submodule|ls-remote)|(npm|pnpm|yarn|bun) (install|i|ci|add|update|upgrade|publish|exec|dlx|create)|(pip3?|uv|poetry|brew|gem|cargo|go|apt|apt-get|dnf|yum|pacman) (install|add|get|fetch|update|upgrade|publish|build)|docker (pull|push|login|run|build|compose)|npx)\b/

/** A single plain command that stays on the computer: no shell tricks, no program that runs anything, no network. */
function plainCommand (command) {
  if (typeof command !== 'string') return false
  // One command, without redirections, substitutions, pipes or lists.
  const single = plain(command)
  if (!single) return false
  const first = single.split(/\s+/)[0]
  const program = first.split('/').at(-1)
  return !first.includes('=') && !ANYTHING.has(program) && !NETWORK_PROGRAMS.has(program) && !NETWORK_COMMANDS.test(single)
}

/** Files that are all inside the folder the worker works in, and none of them where code runs by itself. */
function insideFolder (detail) {
  if (typeof detail.cwd !== 'string' || !posix.isAbsolute(detail.cwd) || !Array.isArray(detail.files) || !detail.files.length) return false
  if (detail.tool !== undefined && !FILE_TOOLS.has(detail.tool)) return false
  if (detail.tool === 'move' && detail.files.length < 2) return false
  const normal = path => path.replace(/^\/private\//, '/')
  const root = posix.resolve(normal(detail.cwd))
  return detail.files.every(file => {
    if (typeof file !== 'string' || !file || file.includes('\\') || file.includes('\0')) return false
    const full = posix.resolve(root, normal(file))
    const inside = full.slice(root.length)
    return full.startsWith(`${root}/`) && !/(^|\/)(\.git|\.github)(\/|$)/.test(inside) && !/(^|\/)\.env[^/]*$/.test(inside)
  })
}

/**
 * Only questions, plain commands and changes of files in the worker's own folder are put to a manager. What cannot be
 * judged from the request itself (network, a new root, anything that runs anything) is for the owner.
 */
export function routable (kind, detail) {
  if (kind === 'question') return true
  if (!detail || detail.network || detail.grantRoot || detail.outsideWorktree) return false
  if (kind === 'command') return plainCommand(detail.command)
  if (kind === 'file_change') return insideFolder(detail)
  return false
}

/**
 * The live manager of a project on a computer that can be reached: its task and its computer's agents.
 * The agent of a manager is the one it was launched with, or the computer's concierge agent.
 */
async function findManager (db, accountId, projectId) {
  const { rows: [manager] } = await db.query(
    `SELECT mt.id, d.name AS computer_name, d.agents AS computer_agents,
            coalesce(mt.agent, d.concierge_settings->>'agent') AS manager_agent
     FROM task mt JOIN repository r ON r.id = mt.repository_id JOIN device d ON d.id = r.device_id
     WHERE mt.mode = 'concierge' AND mt.account_id = $1 AND mt.data->'manager'->>'project' = $2 AND NOT (mt.data ? 'call')
       AND NOT (mt.data @> '{"dismissed": true}') AND mt.status = ANY($3) AND ${REACHABLE}
     ORDER BY mt.number DESC LIMIT 1`, [accountId, projectId, STARTING])
  return manager
}

const excerpt = (value, limit = 1500) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '')
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

function describe (id, kind, detail, worker) {
  const who = `Worker: task #${worker.number} on ${worker.repository}${worker.agent ? ` (${worker.agent})` : ''}.`
  if (kind === 'question') {
    const asked = (detail.questions ?? []).map((q, i) =>
      `Question q${i + 1}: ${q.question}${q.options?.length ? `\nOptions: ${q.options.map(o => o.label ?? o).join(' | ')}` : ''}`)
    return [`A worker asks for your decision [#${id}].`, who, ...asked,
      'Decide it from what you know of the project. Reply with one line per question, each starting at the beginning of a line:',
      ...(detail.questions ?? []).map((_, i) => `ANSWER [#${id}] q${i + 1}: <your answer on one line>`),
      `or, when the owner has to decide: ESCALATE [#${id}]: <why>`].join('\n')
  }
  const what = kind === 'command'
    ? `It wants to run this command${detail.cwd ? ` in ${detail.cwd}` : ''}:\n${excerpt(detail.command ?? '', 2000)}`
    : `It wants to change these files${detail.cwd ? ` in ${detail.cwd}` : ''}:\n${(detail.files ?? []).join('\n')}` +
      (detail.input ? `\nThe change: ${excerpt(detail.input)}` : '')
  return [`A worker asks for your permission [#${id}].`, who, what, ...(detail.reason ? [`Its reason: ${excerpt(detail.reason, 500)}`] : []),
    'Allow it only when it is plainly part of the work and cannot do harm. Reply with one line, at the beginning of a line:',
    `ACCEPT [#${id}]  (allows it this once)`, `DECLINE [#${id}]: <why>`, `ESCALATE [#${id}]: <why the owner has to decide>`].join('\n')
}

/** Give a message to the manager: a working one hears it, an idle one continues, a queued one gets it added. */
async function tell (db, manager, text, key) {
  if (manager.status === 'running') {
    try {
      await deliver(db, manager.id, text)
      return true
    } catch (error) {
      // "Nobody is working on this now" is expected when the turn has just ended; anything else is a real failure.
      if (error instanceof HttpError) return false
      throw error
    }
  }
  if (manager.status === 'succeeded') {
    await queueAttempt(db, manager, { requestKey: `route-${key}`.slice(0, 100), body: text, mode: 'concierge', data: manager.data, by: system('manager') })
    return true
  }
  const { rows: [queued] } = await db.query(
    `SELECT id, body FROM task_message WHERE task_id = $1 AND after_generation = $2 ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
    [manager.id, manager.generation])
  if (!queued || queued.body.length + text.length + 2 > QUEUED_LIMIT) return false
  await db.query(`UPDATE task_message SET body = body || E'\n\n' || $2::text WHERE id = $1`, [queued.id, text])
  return true
}

/**
 * Run `work` so that a failure undoes only its own effects. A manager must never stall the stream of events: when
 * routing or reading its decision fails (odd data, a lock that is not given), the request simply goes with the owner.
 */
export async function safely (db, work) {
  await db.query('SAVEPOINT manager')
  try {
    const result = await work()
    await db.query('RELEASE SAVEPOINT manager')
    return result
  } catch (error) {
    console.warn('The project manager step failed:', error.message)
    await db.query('ROLLBACK TO SAVEPOINT manager')
    return false
  }
}

/** Hand a request back to the owner. A verdict that was not applied goes with it. */
const hand = (db, id, note) => db.query(
  `UPDATE approval SET routed_to = NULL, manager_verdict = NULL, manager_note = left($2::text, 500)
   WHERE id = $1 AND routed_to = 'manager'`, [id, note])

const MOVED = 'The work is no longer in the project of this manager'

/**
 * Whether the request still belongs to the manager that has it: the attempt started in the manager's project and
 * its folder is in that project now. Asked again before the manager is told and before its decision is applied.
 */
async function inCare (db, approvalId) {
  const { rows: [found] } = await db.query(
    `SELECT (p.rule_project_id IS NOT NULL AND p.rule_project_id = r.project_id
             AND mt.data->'manager'->>'project' = p.rule_project_id AND NOT (mt.data ? 'call')) AS same
     FROM approval a JOIN attempt p ON p.id = a.attempt_id JOIN task t ON t.id = p.task_id
     JOIN repository r ON r.id = coalesce(p.repository_id, t.repository_id)
     LEFT JOIN task mt ON mt.id = a.routed_task WHERE a.id = $1`, [approvalId])
  return found?.same === true
}

/**
 * A new request of a worker, while its computer's events are ingested: when its project has a manager that can be asked,
 * mark it as with the manager. The manager is told by the next tick. Never for the concierge's own requests.
 */
export async function route (db, attemptId, approvalId, kind, detail) {
  if (!routable(kind, detail)) return false
  // The project is the one the attempt started in. A folder that has moved since is in no manager's care.
  const { rows: [worker] } = await db.query(
    `SELECT t.account_id, t.mode, r.destinations,
            CASE WHEN a.rule_project_id = r.project_id THEN a.rule_project_id END AS project_id
     FROM attempt a JOIN task t ON t.id = a.task_id
     JOIN repository r ON r.id = coalesce(a.repository_id, t.repository_id) WHERE a.id = $1`, [attemptId])
  if (!worker?.project_id || worker.mode === 'concierge') return false
  const manager = await findManager(db, worker.account_id, worker.project_id)
  if (!manager) return false
  // What the worker asked is sent to the manager's agent: the repository must allow that agent to see project material.
  if (blockReason(manager.computer_agents, manager.manager_agent, worker.destinations, manager.computer_name)) return false
  const { rows: [{ waiting }] } = await db.query(
    `SELECT count(*)::int AS waiting FROM approval WHERE routed_task = $1 AND routed_to = 'manager' AND status = 'pending'`, [manager.id])
  if (waiting >= MAX_WAITING) return false
  await db.query(`UPDATE approval SET routed_to = 'manager', routed_task = $2, routed_at = now() WHERE id = $1`, [approvalId, manager.id])
  return true
}

const VERBS = /^[`*]*(ANSWER|ACCEPT|DECLINE|ESCALATE)\s+\[#(\S+?)\]\s*:?\s*(.*?)[`*\s]*$/

/**
 * What the manager said in one message, while its computer's events are ingested. Only requests put to this manager
 * that still wait are touched, and a decision is only recorded here: the tick applies it as the owner's click would be
 * applied, except that it never makes an "Always allow" rule. A request that is given different decisions is not decided.
 */
export async function resolve (db, managerTaskId, text) {
  if (typeof text !== 'string' || !text.includes('[#')) return false
  const said = new Map()
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.length > 4200) continue
    const found = VERBS.exec(line)
    if (found) said.set(found[2], [...(said.get(found[2]) ?? []), { verb: found[1], rest: found[3] }])
  }
  let changed = false
  for (const [id, lines] of said) {
    const { rows: [approval] } = await db.query(
      `SELECT id, kind, detail FROM approval
       WHERE id = $1 AND routed_to = 'manager' AND routed_task = $2 AND status = 'pending' AND manager_verdict IS NULL FOR UPDATE`,
      [id, managerTaskId])
    if (!approval) continue
    const verbs = new Set(lines.map(l => l.verb))
    if (verbs.has('ESCALATE')) {
      await hand(db, id, lines.find(l => l.verb === 'ESCALATE').rest || 'The manager passed it on')
      changed = true
      continue
    }
    let verdict = null
    if (approval.kind === 'question') {
      if (verbs.size !== 1 || !verbs.has('ANSWER')) continue
      const answers = {}
      for (const { rest } of lines) {
        const found = /^(q\d+)\s*:\s*(.+)$/s.exec(rest)
        if (found) answers[found[1]] = found[2].trim()
      }
      const given = {}
      const complete = (approval.detail.questions ?? []).every(({ id: question }, i) => {
        const value = answers[`q${i + 1}`]
        // The template of the message is not an answer.
        if (!value || value.length > 4000 || /^<.*>$/.test(value)) return false
        given[question] = value
        return true
      })
      if (complete) verdict = { decision: 'accept', answers: given }
    } else if (verbs.size === 1 && (verbs.has('ACCEPT') || verbs.has('DECLINE'))) {
      verdict = verbs.has('ACCEPT') ? { decision: 'accept' } : { decision: 'decline', ...(lines[0].rest ? { note: lines[0].rest.slice(0, 500) } : {}) }
    }
    if (!verdict) continue
    await db.query('UPDATE approval SET manager_verdict = $2 WHERE id = $1', [id, verdict])
    changed = true
  }
  return changed
}

/** The manager's turn is over: what it did not decide goes to the owner. */
export async function finish (db, managerTaskId) {
  await db.query(
    `UPDATE approval SET routed_to = NULL, manager_note = coalesce(manager_note, 'The manager finished without deciding')
     WHERE routed_task = $1 AND routed_to = 'manager' AND status = 'pending' AND manager_verdict IS NULL`, [managerTaskId])
}

/** Tell the manager about the requests that are with it and have not been told yet. */
export async function deliverRouted (pool) {
  const { rows } = await pool.query(
    `SELECT a.id, r.device_id FROM approval a JOIN task mt ON mt.id = a.routed_task JOIN repository r ON r.id = mt.repository_id
     WHERE a.routed_to = 'manager' AND a.status = 'pending' AND a.routed_sent_at IS NULL ORDER BY a.routed_at LIMIT 20`)
  for (const row of rows) {
    await transaction(pool, async db => {
      // The computer of the manager first, then its task, then the request: the order of an ingest.
      await lockDevice(db, row.device_id)
      const { rows: [manager] } = await db.query(
        `SELECT mt.* FROM task mt JOIN repository r ON r.id = mt.repository_id JOIN device d ON d.id = r.device_id
         WHERE mt.id = (SELECT routed_task FROM approval WHERE id = $1) AND mt.status = ANY($2)
           AND NOT (mt.data @> '{"dismissed": true}') AND ${REACHABLE} FOR UPDATE OF mt`, [row.id, STARTING])
      const { rows: [approval] } = await db.query(
        `SELECT a.id, a.kind, a.detail, t.number, r.name AS repository, p.agent
         FROM approval a JOIN attempt p ON p.id = a.attempt_id JOIN task t ON t.id = p.task_id JOIN repository r ON r.id = t.repository_id
         WHERE a.id = $1 AND a.routed_to = 'manager' AND a.status = 'pending' AND a.routed_sent_at IS NULL FOR UPDATE OF a`, [row.id])
      if (!approval) return
      if (!await inCare(db, approval.id)) return hand(db, approval.id, MOVED)
      // Told when it has started: the next tick.
      if (manager?.status === 'assigned') return
      if (manager && await tell(db, manager, describe(approval.id, approval.kind, approval.detail, approval), approval.id)) {
        await db.query('UPDATE approval SET routed_sent_at = now() WHERE id = $1', [approval.id])
      } else {
        await hand(db, approval.id, 'The project manager could not be reached')
      }
    })
  }
}

/** Apply what managers decided, as the owner's click would be applied. */
export async function applyVerdicts (pool) {
  const { rows } = await pool.query(
    `SELECT a.id, p.device_id FROM approval a JOIN attempt p ON p.id = a.attempt_id
     WHERE a.status = 'pending' AND a.manager_verdict IS NOT NULL AND p.state = 'open' ORDER BY a.routed_at LIMIT 20`)
  for (const row of rows) {
    await transaction(pool, async db => {
      // The computer of the worker first, as its own ingest does.
      await lockDevice(db, row.device_id)
      const { rows: [approval] } = await db.query(
        `SELECT a.*, t.generation AS attempt_generation, t.device_id, t.state, t.lease_expires_at > now() AS leased,
                k.status AS task_status, d.revoked_at
         FROM approval a JOIN attempt t ON t.id = a.attempt_id JOIN task k ON k.id = t.task_id JOIN device d ON d.id = t.device_id
         WHERE a.id = $1 AND a.status = 'pending' AND a.manager_verdict IS NOT NULL FOR UPDATE OF a`, [row.id])
      if (!approval) return
      if (!await inCare(db, approval.id)) return hand(db, approval.id, MOVED)
      const open = approval.state === 'open' && approval.leased && !approval.revoked_at && approval.task_status !== 'cancelling'
      if (!open) return
      const { decision, answers, note } = approval.manager_verdict
      if (note) await db.query('UPDATE approval SET manager_note = $2 WHERE id = $1', [approval.id, note])
      await settle(db, approval, decision, answers ?? null, 'manager')
    })
  }
}

/** Requests that waited too long, or whose manager stopped or went away, belong to the owner again. */
export async function sweep (pool) {
  await pool.query(
    `UPDATE approval a SET routed_to = NULL,
       manager_note = CASE WHEN a.routed_at < now() - make_interval(secs => $1)
         THEN 'The manager did not answer in time' ELSE 'The manager is not available' END
     WHERE a.routed_to = 'manager' AND a.status = 'pending' AND a.manager_verdict IS NULL AND (
       a.routed_at < now() - make_interval(secs => $1) OR NOT EXISTS (
         SELECT 1 FROM task mt JOIN repository r ON r.id = mt.repository_id JOIN device d ON d.id = r.device_id
         WHERE mt.id = a.routed_task AND mt.status IN ('assigned', 'running', 'succeeded', 'waiting')
           AND NOT (mt.data @> '{"dismissed": true}') AND ${REACHABLE}))`,
    [waitSeconds()])
}

/** One step of the tick for the managers. A failure of one step never stops the others, nor the rest of the tick. */
export async function tickManagers (pool) {
  for (const step of [deliverRouted, applyVerdicts, sweep]) {
    await step(pool).catch(error => console.error(`Project manager: ${error.message}`))
  }
}
