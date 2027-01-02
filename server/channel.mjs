// The device channel: dispatch and leases (F13), ordered event intake (F14) and the WebSocket session (F76).
import { acceptUpgrade, rejectUpgrade } from '../shared/websocket.mjs'
import { EXCHANGE_FRAMES_MAX, canonical, newId, sha256, CHANNEL_PATH, CLOSE_REPLACED, CLOSE_REVOKED, PROTOCOL_VERSION } from '../shared/protocol.mjs'
import { redeemAccessToken } from './auth.mjs'
import { recordHolds, secondsAllowed, settle } from './budget.mjs'
import { transaction } from './db.mjs'
import { announce } from './push.mjs'
import { covered, ruleFor } from './rules.mjs'
import { price } from './pricing.mjs'
import { lockDevice, nextEligible } from './scheduler.mjs'
import { advanceRuns } from './workflow.mjs'
import { advanceCockpitBatches } from './cockpit.mjs'
import { tickCalls } from './callassistant.mjs'
import { finish as manager_finish, resolve as manager_resolve, route, safely, tickManagers } from './manager.mjs'
import { folderOfProject } from '../shared/address.mjs'
import { appendCommand, starterName } from './tasks.mjs'
import { reportedLaunch, settingsForAgent } from './worker-settings.mjs'
import { conciergeMode, taskMode } from './agents.mjs'
import { expireOutput, hasOutput, withoutOutput } from './output-privacy.mjs'
import { observeLimit } from './plan-limits.mjs'
import * as xray from './xray.mjs'

const PING_MS = 10000
// A device counts as connected for this long after its last sign of life.
const PRESENCE_SECONDS = 30
const POLL_PRESENCE_SECONDS = 10
const POLL_WAIT_MAX_SECONDS = 25
const MANAGER_REPLY_STYLE = 'Keep replies to the owner concise unless they ask for detail. Lead with the result, ' +
  'then list only blockers and decisions that need attention. Report routine checks in the activity log; ' +
  'skip play-by-play narration and avoid repeating command output. When waiting for work, confirm in one short sentence.'

/** Give the computer as many waiting tasks as it has free slots. Each assignment is all or nothing. */
export async function dispatch (pool, deviceId, leaseSeconds) {
  let assigned = false
  // Asked every second for every connected computer, and nearly always there is nothing to give: the computer is
  // locked and read only when a task waits.
  const { rows: [waits] } = await pool.query(
    `SELECT 1 FROM task t JOIN device d ON d.account_id = t.account_id WHERE d.id = $1 AND t.status = 'waiting' LIMIT 1`, [deviceId])
  if (!waits) return false
  while (await dispatchOne(pool, deviceId, leaseSeconds)) assigned = true
  return assigned
}

async function dispatchOne (pool, deviceId, leaseSeconds) {
  return transaction(pool, async db => {
    const device = await lockDevice(db, deviceId)
    if (!device) return false
    const attemptId = newId('att')
    const chosen = await nextEligible(db, device, attemptId)
    if (!chosen) return false
    const { task, agent, why, billing } = chosen
    const generation = task.generation + 1
    const next = await continuation(db, task, task.clone_id)
    // A manager works in the folder its project has now, which follows a rename of the project.
    if (next.manager) {
      const { rows: [project] } = await db.query('SELECT id, name, settings FROM project WHERE id = $1', [next.manager.project])
      if (project) next.manager = { ...next.manager, folder: folderOfProject(project), projectOnly: project.settings?.projectOnly === true }
      next.instruction = `${next.instruction}\n\n${MANAGER_REPLY_STYLE}`
    }
    // An assistant of a call works in a folder of the call, inside the folder of the call's project when it has one.
    // Standing permissions follow the project this attempt works for, and no project when that is not plain.
    let ruleProject = task.project_agrees ? task.project_id : null
    if (next.call) {
      const { rows: [found] } = await db.query(
        `SELECT d.id, d.title, p.id AS project_id, p.name AS project FROM discovery d LEFT JOIN project p ON p.id = d.project_id WHERE d.id = $1`, [next.call.id])
      // A conversation is a manager or the assistant of a call. One recorded as both gets the rules of neither.
      ruleProject = next.manager ? null : found?.project_id
      if (found) next.call = { id: found.id, title: found.title, folder: found.project_id ? folderOfProject({ id: found.project_id, name: found.project }) : null }
    }
    const { rows: [privacy] } = ruleProject
      ? await db.query(
        `SELECT output_policy FROM project p WHERE p.id = $1 AND (p.account_id = $2 OR EXISTS
           (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $2))`, [ruleProject, task.account_id])
      : { rows: [] }
    if (privacy?.output_policy?.secretFiles?.length && device.stats?.outputRedaction !== true) return false
    await db.query(`INSERT INTO attempt (id, task_id, device_id, generation, lease_expires_at, agent, mode, reason, repository_id, agent_role, rule_project_id, billing_method, subscription_id, output_redacted)
      VALUES ($1,$2,$3,$4, now() + make_interval(secs => $5), $6, $7, $8, $9, $10, (SELECT id FROM project WHERE id = $11), $12, $13, $14)`,
    [attemptId, task.id, deviceId, generation, leaseSeconds, agent, next.mode, why, task.clone_id, task.agent_role, ruleProject, billing?.method ?? null, billing?.subscription_id ?? null, device.stats?.outputRedaction === true])
    await recordHolds(db, task, attemptId)
    await db.query(`UPDATE task SET status = 'assigned', status_reason = NULL, generation = $2, repository_id = $3, updated_at = now()
      WHERE id = $1`, [task.id, generation, task.clone_id])
    const effective = settingsForAgent(task.worker_settings, agent)
    const { rows: [starter] } = await db.query(`SELECT ${starterName('$2::int')} AS name FROM task t WHERE t.id = $1`, [task.id, generation])
    await appendCommand(db, deviceId, attemptId, {
      op: 'start', attempt: attemptId, generation, task: task.id, number: Number(task.number),
      repository: task.clone_id, startedBy: starter?.name ?? null,
      ...(task.routing ? { gitAddress: task.git_address, requiredCommit: task.required_commit } : {}),
      testCommand: task.test_command, baseRef: task.base_ref, agent,
      ...(billing?.method && { billingMethod: billing.method }),
      maxSeconds: secondsAllowed(task) ?? undefined,
      // How the owner wants an agent to work, unless the launch of this one said otherwise (full access, by default).
      // The computer still decides whether it allows full access.
      ...(next.mode === 'concierge'
        ? { model: device.concierge_settings.models?.[agent], permission: conciergeMode(device.concierge_settings, device.agents, agent) }
        : { permission: taskMode(device.agents, agent), ...effective,
            ...(Object.keys(effective).length ? { workerSettings: effective } : {}) }),
      ...next,
      ...(privacy?.output_policy?.secretFiles?.length && { outputPolicy: { secretFiles: privacy.output_policy.secretFiles } }),
      ...(task.agent_role && { agentRole: task.agent_role, ...effective, workerSettings: effective })
    })
    return true
  })
}

const CHECK_TAIL = 4000

/**
 * What the newest queued instruction adds to the start command: its mode and data and, for a follow-up,
 * the previous failed check and the branch and agent session to continue.
 */
async function continuation (db, task, clone) {
  const { rows: messages } = await db.query(
    'SELECT body, mode, data, after_generation FROM task_message WHERE task_id = $1 ORDER BY created_at, id', [task.id])
  const latest = messages.at(-1)
  if (!latest) return { mode: task.mode, instruction: task.instruction, ...task.data }
  const { rows: attempts } = await db.query(
    `SELECT id, generation, agent, branch, base_commit, thread_id, result, repository_id, agent_role FROM attempt
     WHERE task_id = $1 AND (branch IS NOT NULL OR mode = 'concierge') AND mode IN ('change','investigate','refresh','concierge')
     ORDER BY generation DESC`, [task.id])
  const previous = attempts[0]
  const session = attempts.find(a => a.thread_id && (!a.repository_id || a.repository_id === clone) &&
    a.agent_role?.id === task.agent_role?.id && a.agent_role?.version === task.agent_role?.version &&
    a.agent_role?.purpose === task.agent_role?.purpose)
  const test = previous?.result?.test
  const instructions = messages.filter(m => m.mode === 'change' || m.mode === 'investigate').map(m => m.body)
  // A conversation continues with the message alone: the agent's session remembers the rest.
  const instruction = latest.mode !== 'change' && latest.mode !== 'investigate'
    ? latest.body
    : [
        latest.body,
        `This continues an earlier task: ${task.instruction}`,
        ...instructions.slice(0, -1).map(body => `Earlier follow-up: ${body}`),
        ...(test?.output && test.exitCode !== 0
          ? [`The last run of the check exited with code ${test.exitCode}:\n${String(test.output).slice(-CHECK_TAIL)}`]
          : [])
      ].join('\n\n')
  const scopedManager = task.data?.manager && task.mode === 'concierge'
  const managerContext = scopedManager && attempts.slice(0, 6).reverse().flatMap(attempt => {
    const request = messages.slice(0, -1).findLast(message => message.after_generation < attempt.generation)?.body ?? task.instruction
    const response = typeof attempt.result?.summary === 'string' ? `\nManager: ${attempt.result.summary.slice(0, 1500)}` : ''
    return response ? [`Request: ${request.slice(0, 1000)}${response}`] : []
  }).join('\n\n')
  return {
    mode: latest.mode,
    instruction,
    ...latest.data,
    ...(managerContext && { managerContext: `From this project’s earlier manager conversation:\n\n${managerContext}` }),
    ...(previous
      ? {
          continueFrom: {
            attempt: previous.id, agent: session?.agent, branch: previous.branch,
            baseCommit: previous.base_commit, session: session?.thread_id,
            ...(previous.repository_id && previous.repository_id !== clone ? { transferredHead: task.required_commit } : {})
          }
        }
      : {})
  }
}

/** End the authority of attempts whose lease ran out. Their late reports cannot advance the task. */
export async function expireLeases (pool) {
  await transaction(pool, async db => {
    const { rows } = await db.query(
      `UPDATE attempt SET state = 'expired', finished_at = now()
       WHERE state = 'open' AND lease_expires_at < now() RETURNING id, task_id, launch_granted_at`)
    for (const attempt of rows) {
      await db.query(`UPDATE approval SET status = 'expired' WHERE attempt_id = $1 AND status = 'pending'`, [attempt.id])
      if (!attempt.launch_granted_at) {
        // The executor was never allowed to launch, and this attempt can no longer get permission.
        await settle(db, attempt.id, { launched: false })
        await db.query(
          `UPDATE task SET updated_at = now(),
             status = CASE WHEN status = 'cancelling' THEN 'cancelled' ELSE 'waiting' END,
             status_reason = CASE WHEN status = 'cancelling' THEN 'Cancelled before it started' ELSE NULL END
           WHERE id = $1`, [attempt.task_id])
        continue
      }
      await db.query(
        `UPDATE task SET updated_at = now(),
           status = CASE WHEN status = 'cancelling' THEN 'cancelling' ELSE 'interrupted' END,
           status_reason = CASE WHEN status = 'cancelling'
             THEN 'Stop requested. The lease expired before the executor confirmed it'
             ELSE 'The lease expired. The outcome is unknown until the executor reports' END
         WHERE id = $1`, [attempt.task_id])
    }
  })
}

export async function renewLease (pool, deviceId, attemptId, generation, leaseSeconds) {
  const result = await pool.query(
    `UPDATE attempt a SET lease_expires_at = now() + make_interval(secs => $4),
       launch_granted_at = coalesce(a.launch_granted_at, now()) FROM device d
     WHERE a.id = $1 AND a.generation = $2 AND a.device_id = $3 AND a.state = 'open'
       AND a.lease_expires_at > now() AND d.id = a.device_id AND d.revoked_at IS NULL`,
    [attemptId, generation, deviceId, leaseSeconds])
  return result.rowCount === 1
}

/**
 * Store a batch, then apply events strictly in sequence up to the first gap.
 * Returns the contiguous cursor and, if something is missing, the first sequence to replay.
 */
export async function ingestEvents (pool, deviceId, events) {
  const result = await ingest(pool, deviceId, events)
  if (events.some(e => e?.kind === 'approval_requested')) await announce(pool).catch(error => console.error(error.message))
  return result
}

async function ingest (pool, deviceId, events) {
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT events_through FROM device WHERE id = $1 AND revoked_at IS NULL FOR UPDATE', [deviceId])
    if (!device) return null
    const through = Number(device.events_through)
    let highest = through
    const conflicts = []
    const attempts = [...new Set(events.filter(event => hasOutput(event?.kind) && typeof event.attempt === 'string' && !event.attempt.includes('\0'))
      .map(event => event.attempt))]
    const { rows: cutoffs } = attempts.length ? await db.query(
      `SELECT a.id, t.output_purged_through FROM attempt a JOIN task t ON t.id = a.task_id
       WHERE a.device_id = $1 AND a.id = ANY($2) ORDER BY t.id FOR UPDATE OF t`, [deviceId, attempts]) : { rows: [] }
    const purged = new Map(cutoffs.map(row => [row.id, row.output_purged_through]))

    for (const event of events) {
      const { id, seq, kind } = event ?? {}
      if (typeof id !== 'string' || typeof kind !== 'string' || !Number.isSafeInteger(seq) || seq < 1) continue
      highest = Math.max(highest, seq)
      const hash = sha256(canonical(event))
      const storedEvent = hasOutput(kind) && purged.get(event.attempt) >= event.generation ? withoutOutput(event) : event
      const insert = body => db.query(
        `INSERT INTO event (device_id, seq, id, attempt_id, generation, kind, body, payload_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [deviceId, seq, id, body.attempt ?? null, body.generation ?? null, body.kind, body, hash])
      // Content the database cannot hold is recorded as rejected so that the stream can move on.
      const inserted = await tolerateBadData(db, () => insert(storedEvent)) ??
        await insert({ id, seq, kind: 'rejected', data: {} })
      if (inserted.rowCount) continue
      const { rows } = await db.query(
        'SELECT 1 FROM event WHERE device_id = $1 AND seq = $2 AND id = $3 AND payload_hash = $4',
        [deviceId, seq, id, hash])
      if (!rows.length) {
        await db.query('INSERT INTO event_conflict (device_id, event_id, seq, body) VALUES ($1,$2,$3,$4)',
          [deviceId, id, seq, storedEvent])
        conflicts.push(id)
      }
    }

    const { rows: stored } = await db.query(
      'SELECT seq, body FROM event WHERE device_id = $1 AND seq > $2 ORDER BY seq', [deviceId, through])
    let cursor = through
    for (const row of stored) {
      if (Number(row.seq) !== cursor + 1) break
      const applied = await tolerateBadData(db, () => applyEvent(db, deviceId, row.body))
      await db.query('UPDATE event SET disposition = $3 WHERE device_id = $1 AND seq = $2',
        [deviceId, row.seq, applied ? 'applied' : 'stale'])
      cursor += 1
    }
    await db.query('UPDATE device SET events_through = $2 WHERE id = $1', [deviceId, cursor])
    return { through: cursor, missingFrom: highest > cursor ? cursor + 1 : null, conflicts }
  })
}

/** Run `work`, undoing only its effects and returning null if PostgreSQL refuses the values. */
async function tolerateBadData (db, work) {
  await db.query('SAVEPOINT event')
  try {
    const result = await work()
    await db.query('RELEASE SAVEPOINT event')
    return result
  } catch (error) {
    // Class 22 is a data exception, class 23 an integrity violation. Neither succeeds on retry.
    if (!/^2[23]/.test(error.code ?? '')) throw error
    console.warn('Rejected an event:', error.message)
    await db.query('ROLLBACK TO SAVEPOINT event')
    return null
  }
}

/** Project one event onto the task. Only the open attempt of the current generation may advance it. */
async function applyEvent (db, deviceId, event) {
  const { rows: [attempt] } = await db.query(
    `SELECT a.id, a.task_id, a.state, a.generation, a.mode, a.invocation_id, a.created_at, t.account_id, t.author_account, t.status,
       t.generation AS current, t.test_command, t.work_item_id, t.criteria, a.billing_method, a.subscription_id
     FROM attempt a JOIN task t ON t.id = a.task_id
     WHERE a.id = $1 AND a.device_id = $2 FOR UPDATE OF a, t`, [event.attempt, deviceId])
  if (!attempt || attempt.generation !== event.generation) return false
  const data = event.data ?? {}

  if (event.kind === 'worktree_removed') {
    // Cleanup happens after the attempt has ended. The task branch still holds the change.
    await db.query(`UPDATE attempt SET result = coalesce(result, '{}'::jsonb) || '{"worktreeRemoved":true}'::jsonb
      WHERE id = $1`, [attempt.id])
    return true
  }
  if (attempt.state !== 'open') {
    // Late evidence from an expired attempt is kept. It may confirm a requested stop but never revive the task.
    if (event.kind !== 'finished' || attempt.state !== 'expired' || attempt.current !== attempt.generation) return false
    await db.query('UPDATE attempt SET result = $2 WHERE id = $1', [attempt.id, data])
    // A late report settles what was still held for this attempt.
    await account(db, attempt, data)
    if (attempt.status === 'cancelling') await setTask(db, attempt.task_id, 'cancelled', 'The executor confirmed the stop')
    return false
  }

  // What a project manager says is read for its decisions as it says it, and again when its turn ends.
  if (event.kind === 'progress' && attempt.mode === 'concierge' && data.type === 'message') {
    if (typeof data.text === 'string' && data.text.includes('[#')) await safely(db, () => manager_resolve(db, attempt.task_id, data.text))
    return true
  }

  switch (event.kind) {
    case 'started':
      await db.query(`UPDATE attempt SET invocation_id = $2, branch = $3, base_commit = $4, worktree = $5 WHERE id = $1`,
        [attempt.id, data.invocation, data.branch, data.baseCommit, data.worktree])
      if (attempt.status === 'assigned') await setTask(db, attempt.task_id, 'running', null)
      return true
    case 'turn_started':
      await db.query('UPDATE attempt SET thread_id = $2, turn_id = $3, launch = coalesce(launch, $4) WHERE id = $1',
        [attempt.id, data.threadId, data.turnId, reportedLaunch(data.launch)])
      return true
    case 'launch_blocked': {
      if (attempt.invocation_id || !['assigned', 'cancelling'].includes(attempt.status)) return false
      const reason = typeof data.reason === 'string' ? data.reason.slice(0, 500) : 'Agent settings are unavailable on the computer'
      await db.query(`UPDATE attempt SET state = 'finished', result = $2, finished_at = now() WHERE id = $1`,
        [attempt.id, { status: 'not started', reason }])
      await settle(db, attempt.id, { launched: false })
      await setTask(db, attempt.task_id, attempt.status === 'cancelling' ? 'cancelled' : 'waiting', reason)
      return true
    }
    case 'approval_requested': {
      if (attempt.status === 'cancelling') return false
      const kind = String(data.kind)
      const detail = { ...data.detail }
      // No executor-supplied rule, scope or auto-answer marker is authoritative.
      for (const key of ['always', 'ruleProject', 'ruleComputer', 'byRule', 'granted']) delete detail[key]
      const { rows: [computer] } = await db.query(
        `SELECT d.id, d.name, d.account_id, d.allow_rules, coalesce(d.project_rules, '[]'::jsonb) AS project_rules,
                a.generation, p.id AS project_id, p.name AS project
         FROM attempt a JOIN device d ON d.id = a.device_id
         LEFT JOIN project p ON p.id = a.rule_project_id WHERE a.id = $1`, [attempt.id])
      const actor = attempt.author_account ?? attempt.account_id
      const allowed = covered([...computer.allow_rules, ...computer.project_rules], kind, detail, {
        projectId: computer.project_id, owner: computer.account_id, actor
      })
      const rule = !allowed && actor === computer.account_id && ruleFor(kind, detail)
      if (rule) {
        detail.always = rule
        detail.ruleComputer = computer.name
        if (computer.project_id) detail.ruleProject = { id: computer.project_id, name: computer.project }
      }
      const approvalId = newId('apr')
      const inserted = await db.query(`INSERT INTO approval (id, attempt_id, question, revision, kind, detail, status, decision, answered_at, answered_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $8::text IS NULL THEN NULL ELSE now() END, CASE WHEN $8::text IS NULL THEN NULL ELSE 'rule' END)
        ON CONFLICT (attempt_id, question) DO NOTHING`,
      [approvalId, attempt.id, String(data.question), data.revision ?? 1, kind,
        allowed ? { ...detail, byRule: true } : detail,
        allowed ? 'answered' : 'pending', allowed ? 'accept' : null])
      if (allowed && inserted.rowCount) {
        await appendCommand(db, computer.id, attempt.id, {
          op: 'answer', attempt: attempt.id, generation: computer.generation,
          question: String(data.question), revision: data.revision ?? 1, decision: 'accept'
        })
      } else if (inserted.rowCount) {
        // A project's manager is asked first, when it has one that can be reached.
        await safely(db, () => route(db, attempt.id, approvalId, kind, detail))
      }
      return true
    }
    case 'approval_resolved':
      await db.query(`UPDATE approval SET applied = $3,
          status = CASE WHEN status = 'pending' THEN 'expired' ELSE status END
        WHERE attempt_id = $1 AND question = $2`, [attempt.id, String(data.question), data.applied === true])
      return true
    case 'finished': {
      const status = ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(data.status) ? data.status : 'interrupted'
      const planLimit = data.planLimit && typeof data.planLimit === 'object' ? await observeLimit(db, attempt, data.planLimit) : null
      const waitsForPlan = planLimit && status === 'failed' && attempt.status !== 'cancelling'
      await db.query(`UPDATE attempt SET state = 'finished', result = $2, finished_at = now() WHERE id = $1`,
        [attempt.id, data])
      await db.query(`UPDATE approval SET status = 'expired' WHERE attempt_id = $1 AND status = 'pending'`, [attempt.id])
      if (waitsForPlan) await db.query('UPDATE task SET plan_retry_subscription_id = $2 WHERE id = $1',
        [attempt.task_id, attempt.subscription_id])
      else await recordOutcome(db, attempt, status, data)
      await account(db, attempt, data)
      // A requested stop that lost the race with completion is reported truthfully.
      await setTask(db, attempt.task_id, waitsForPlan ? 'waiting' : status, waitsForPlan ? planLimit : data.reason ?? null)
      if (attempt.mode === 'concierge' && !waitsForPlan) {
        await safely(db, async () => {
          await manager_resolve(db, attempt.task_id, data.summary)
          await manager_finish(db, attempt.task_id)
        })
      }
      // The answer to a request for a comment on the computer becomes its note.
      if (status === 'succeeded' && typeof data.summary === 'string' && data.summary.trim()) {
        await db.query(`UPDATE device SET note = jsonb_build_object('text', left($2::text, 1200), 'at', now())
          WHERE id = $1 AND EXISTS (SELECT 1 FROM task WHERE id = $3 AND data @> '{"note": true}')`,
        [deviceId, data.summary.trim(), attempt.task_id])
      }
      return true
    }
    default:
      return true
  }
}

/** Price the reported use and settle the limits held for the attempt. */
async function account (db, attempt, data) {
  const launched = Boolean(attempt.invocation_id)
  const uses = attempt.mode === 'change' || attempt.mode === 'investigate'
  const cost = launched && uses ? await price(db, attempt.account_id, data.usage, attempt.created_at) : null
  if (cost) await db.query('UPDATE attempt SET cost = $2 WHERE id = $1', [attempt.id, cost])
  const seconds = (Date.now() - new Date(attempt.created_at).getTime()) / 1000
  await settle(db, attempt.id, { launched, usage: data.usage, cost, seconds })
}

/** What a finished attempt proves for the criteria of its task, and what it integrated. */
async function recordOutcome (db, attempt, status, data) {
  if (attempt.mode === 'merge' && status === 'succeeded' && typeof data.integratedCommit === 'string') {
    await db.query('UPDATE task SET integrated_commit = $2, integrated_at = now() WHERE id = $1',
      [attempt.task_id, data.integratedCommit])
  }
  const exitCode = data.test?.exitCode
  if (!attempt.work_item_id || !attempt.criteria.length || !Number.isInteger(exitCode) || status === 'cancelled') return
  // A command that could not start, or did not end in time, says nothing about the code.
  const outcome = exitCode === 0 ? 'passed' : [126, 127, 137].includes(exitCode) ? 'unavailable' : 'failed'
  for (const criterion of attempt.criteria) {
    await db.query(
      `INSERT INTO evidence (id, work_item_id, criterion_id, attempt_id, revision, command, exit_code, outcome)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (criterion_id, attempt_id) DO NOTHING`,
      [newId('evd'), attempt.work_item_id, criterion, attempt.id, data.headCommit ?? null,
        String(data.test.command ?? attempt.test_command), exitCode, outcome])
  }
}

const setTask = (db, id, status, reason) => db.query(
  'UPDATE task SET status = $2, status_reason = $3, updated_at = now() WHERE id = $1', [id, status, reason])

export function createChannel ({ pool, leaseSeconds, tickMs = 1000, isReady, webSocket = true }) {
  // Connections held by this instance. Delivery state itself is in the database, so any instance can serve a device.
  const sessions = new Map()
  const pollers = new Map()
  let ticking = false
  let again = false
  let outputSweepAt = 0

  const newSession = (send, close) => ({ send, close, ready: false, sentThrough: 0, alive: true, queue: Promise.resolve(), voiceSeen: '', xraySeen: '', toolsSeen: '' })
  const welcome = device => ({ type: 'welcome', eventsAckedThrough: Number(device.events_through), leaseSeconds })

  /** Send commands after the session cursor. Returns how many were sent. */
  async function flush (deviceId, session) {
    const { rows } = await pool.query(
      `SELECT c.seq, c.id, c.body FROM command c JOIN device d ON d.id = c.device_id
       WHERE c.device_id = $1 AND c.seq > $2 AND d.revoked_at IS NULL ORDER BY c.seq LIMIT 100`,
      [deviceId, session.sentThrough])
    let sent = 0
    for (const row of rows) {
      const seq = Number(row.seq)
      if (seq <= session.sentThrough) continue
      session.send({ type: 'command', seq, id: row.id, ttlSeconds: leaseSeconds, ...row.body })
      session.sentThrough = seq
      sent++
    }
    return sent
  }

  /**
   * Tell a computer when there is sound to take, or text to make of it, or a recording to forget. Once for every change.
   * When the last session goes (the owner gave it up, or it was swept away) the list is empty, and that is a change
   * too: the computer keeps the sound of a session until it looks at the list again, and over a socket it looks only
   * when it is told to.
   */
  async function nudgeVoice (deviceId, session) {
    const { rows } = await pool.query(
      `SELECT id, received, state FROM voice_session WHERE device_id = $1 AND state IN ('recording','ended') ORDER BY created_at`, [deviceId])
    const seen = rows.map(r => `${r.id}:${r.received}:${r.state}`).join(',')
    if (seen === session.voiceSeen) return
    session.voiceSeen = seen
    session.send({ type: 'voice' })
  }

  async function nudgeXray (deviceId, session) {
    const seen = await xray.pendingDigest(pool, deviceId)
    if (seen === session.xraySeen) return
    session.xraySeen = seen
    if (seen) session.send({ type: 'xray' })
  }

  async function nudgeTools (deviceId, session) {
    const { rows } = await pool.query(
      `SELECT id FROM qa_run WHERE device_id = $1 AND status = 'queued'
       UNION ALL SELECT id FROM repo_read_job WHERE device_id = $1 AND status = 'queued'
       UNION ALL SELECT id FROM environment_observation WHERE device_id = $1 AND status = 'queued'
       ORDER BY 1 LIMIT 20`, [deviceId])
    const seen = rows.map(r => r.id).join(',')
    if (seen === session.toolsSeen) return
    session.toolsSeen = seen
    if (seen) session.send({ type: 'tools' })
  }

  /** Close connections of devices that were revoked through another instance. */
  async function dropRevoked () {
    const held = [...new Set([...sessions.keys(), ...pollers.keys()])]
    if (!held.length) return
    const { rows } = await pool.query('SELECT id FROM device WHERE id = ANY($1) AND revoked_at IS NOT NULL', [held])
    for (const { id } of rows) disconnect(id)
  }

  /** Sweep leases, dispatch and deliver. Safe to call at any time; runs never overlap. */
  async function tick () {
    if (ticking) { again = true; return }
    ticking = true
    try {
      do {
        again = false
        if (!isReady()) return
        await expireLeases(pool)
        if (Date.now() - outputSweepAt >= 60000) {
          outputSweepAt = Date.now()
          await expireOutput(pool).catch(error => console.error('Output retention:', error.message))
        }
        await dropRevoked()
        // Before the runs, so that a run that cannot advance never keeps a request from the owner.
        await tickManagers(pool)
        await tickCalls(pool)
        await advanceRuns(pool).catch(error => console.error(`Workflow runs: ${error.message}`))
        await advanceCockpitBatches(pool).catch(error => console.error(`Cockpit batches: ${error.message}`))
        // A gate that a run has just reached waits for the owner without any agent having asked.
        await announce(pool).catch(error => console.error(error.message))
        for (const [deviceId, session] of sessions) {
          if (!session.ready) continue
          await dispatch(pool, deviceId, leaseSeconds)
          await flush(deviceId, session)
          await nudgeVoice(deviceId, session)
          await nudgeXray(deviceId, session)
          await nudgeTools(deviceId, session)
        }
        for (const [deviceId, poller] of pollers) {
          await dispatch(pool, deviceId, leaseSeconds)
          if (await flush(deviceId, poller.session)) poller.wake()
        }
      } while (again)
    } catch (error) {
      console.warn('Dispatch tick failed:', error.message)
    } finally {
      ticking = false
    }
  }

  /** Start of a connection or of one HTTPS exchange: check the device and resume from its durable cursor. */
  async function hello (deviceId, session, frame, transport, presenceSeconds = PRESENCE_SECONDS) {
    if (frame.version !== PROTOCOL_VERSION) {
      session.close(1002, 'unsupported version')
      return null
    }
    const through = Number(frame.commandsThrough) || 0
    const eventsFrom = Number(frame.eventsFrom) || 1
    // A database restored from a backup may be behind what the computer has already seen. New commands are
    // numbered after that, and events the computer no longer holds are not waited for.
    const { rows: [device] } = await pool.query(
      `UPDATE device SET commands_through = greatest(commands_through, $2), last_seen_at = now(), transport = $3,
         next_command_seq = greatest(next_command_seq, $2 + 1), events_through = greatest(events_through, $6 - 1),
         connected_until = greatest(connected_until, now() + make_interval(secs => $4)),
         accepting_work = coalesce($5, accepting_work)
       WHERE id = $1 AND revoked_at IS NULL RETURNING events_through`,
      [deviceId, through, transport, presenceSeconds, typeof frame.accepting === 'boolean' ? frame.accepting : null,
        eventsFrom])
    if (!device) {
      session.close(CLOSE_REVOKED, 'revoked')
      return null
    }
    // Commands the device has not persisted are sent again.
    session.sentThrough = through
    session.ready = true
    return device
  }

  /** One frame from a device, whichever transport carried it. */
  async function handle (deviceId, session, frame) {
    if (frame?.type === 'ack' && frame.stream === 'commands') {
      await pool.query('UPDATE device SET commands_through = greatest(commands_through, $2) WHERE id = $1',
        [deviceId, Number(frame.through) || 0])
    } else if (frame?.type === 'renew') {
      const ok = await renewLease(pool, deviceId, frame.attempt, frame.generation, leaseSeconds)
      session.send({
        type: 'lease', attempt: frame.attempt, generation: frame.generation, request: frame.request,
        ok, ttlSeconds: leaseSeconds
      })
    } else if (frame?.type === 'bye') {
      // A polling device has no connection to close, so it says when it leaves.
      await pool.query('UPDATE device SET connected_until = now() WHERE id = $1', [deviceId])
    } else if (frame?.type === 'availability') {
      // A paused or stopping executor advertises no slot. Work already started is unaffected.
      await pool.query('UPDATE device SET accepting_work = $2 WHERE id = $1', [deviceId, frame.accepting === true])
      tick()
    } else if (frame?.type === 'events' && Array.isArray(frame.events)) {
      const result = await ingestEvents(pool, deviceId, frame.events)
      if (!result) return session.close(CLOSE_REVOKED, 'revoked')
      for (const id of result.conflicts) session.send({ type: 'conflict', id })
      session.send({ type: 'ack', stream: 'events', through: result.through })
      if (result.missingFrom) session.send({ type: 'replay', from: result.missingFrom })
      tick()
    }
  }

  async function receive (deviceId, session, message) {
    const frame = JSON.parse(message)
    if (frame.type === 'hello') {
      const device = await hello(deviceId, session, frame, 'websocket')
      if (!device) return
      session.send(welcome(device))
      return tick()
    }
    if (!session.ready) return session.close(1002, 'hello required')
    await handle(deviceId, session, frame)
  }

  /**
   * The HTTPS fallback (F76): one request carries the same frames a socket would, under the same checks.
   * `deliver` is the poll endpoint, which also returns commands and may wait for them.
   * Returns null when the device lost its authority during the exchange.
   */
  async function exchange (deviceId, body, { deliver, signal }) {
    const out = []
    let closed = null
    const session = newSession(frame => out.push(frame), code => { closed = code })
    const wait = deliver ? Math.min(Math.max(Number(body?.wait) || 0, 0), POLL_WAIT_MAX_SECONDS) : 0
    const device = await hello(deviceId, session, body ?? {}, 'https', wait + POLL_PRESENCE_SECONDS)
    if (!device) return closed === CLOSE_REVOKED ? null : { unsupported: true }
    if (body.hello === true) out.push(welcome(device))
    const frames = Array.isArray(body?.frames) ? body.frames : []
    // Refused whole: a silently shortened request would lose events the sender believes delivered.
    if (frames.length > EXCHANGE_FRAMES_MAX) return { tooLarge: true }
    for (const frame of frames) {
      await handle(deviceId, session, frame)
      if (closed) return null
    }
    if (deliver) {
      await dispatch(pool, deviceId, leaseSeconds)
      if (!(await flush(deviceId, session)) && wait > 0) await waitForCommands(deviceId, session, wait * 1000, signal)
      if (closed) return null
    }
    return { frames: out }
  }

  /** Hold a poll open until a command arrives, the wait ends or the device goes away. */
  function waitForCommands (deviceId, session, waitMs, signal) {
    return new Promise(resolve => {
      pollers.get(deviceId)?.wake()
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        if (pollers.get(deviceId) === poller) pollers.delete(deviceId)
        resolve()
      }
      const poller = { session, wake: done }
      const timer = setTimeout(done, waitMs)
      signal?.addEventListener('abort', done)
      pollers.set(deviceId, poller)
      if (signal?.aborted) done()
    })
  }

  async function upgrade (request, socket, head) {
    try {
      const url = new URL(request.url, 'http://localhost')
      // Browsers always send Origin. The executor does not, so no web page can open this channel.
      if (url.pathname !== CHANNEL_PATH || request.headers.origin) return rejectUpgrade(socket, 404, 'Not Found')
      if (!webSocket) return rejectUpgrade(socket, 426, 'Upgrade Required')
      if (!isReady()) return rejectUpgrade(socket, 503, 'Service Unavailable')
      const deviceId = await redeemAccessToken(pool, request)
      if (!deviceId) return rejectUpgrade(socket, 401, 'Unauthorized')
      const ws = acceptUpgrade(request, socket, head)
      if (!ws) return
      sessions.get(deviceId)?.close(CLOSE_REPLACED, 'replaced')
      const session = newSession(frame => ws.send(JSON.stringify(frame)), (code, reason) => ws.close(code, reason))
      session.socket = ws
      sessions.set(deviceId, session)
      ws.on('pong', () => { session.alive = true })
      ws.on('message', message => {
        session.alive = true
        session.queue = session.queue.then(() => receive(deviceId, session, message)).catch(error => {
          console.warn('Channel message failed:', error.message)
          ws.close(1011, 'retry')
        })
      })
      ws.on('close', () => {
        if (sessions.get(deviceId) !== session) return
        sessions.delete(deviceId)
        pool.query('UPDATE device SET last_seen_at = now(), connected_until = now() WHERE id = $1', [deviceId]).catch(() => {})
      })
    } catch (error) {
      console.warn('Upgrade failed:', error.message)
      socket.destroy()
    }
  }

  function disconnect (deviceId) {
    pollers.get(deviceId)?.session.close(CLOSE_REVOKED, 'revoked')
    pollers.get(deviceId)?.wake()
    const session = sessions.get(deviceId)
    if (!session) return
    session.send({ type: 'revoked' })
    session.close(CLOSE_REVOKED, 'revoked')
  }

  const ticker = setInterval(tick, tickMs)
  const pinger = setInterval(() => {
    const alive = []
    for (const [deviceId, session] of sessions) {
      if (!session.alive) session.socket.terminate()
      else { session.alive = false; session.socket.ping(); alive.push(deviceId) }
    }
    if (alive.length && isReady()) {
      pool.query(`UPDATE device SET connected_until = now() + make_interval(secs => $2) WHERE id = ANY($1)`,
        [alive, PRESENCE_SECONDS]).catch(() => {})
    }
  }, PING_MS)

  return {
    upgrade,
    tick,
    exchange,
    disconnect,
    close () {
      clearInterval(ticker)
      clearInterval(pinger)
      for (const poller of pollers.values()) poller.wake()
      for (const session of sessions.values()) session.socket.terminate()
      sessions.clear()
    }
  }
}
