// Limits that are reserved before a step starts and settled from its real use (F29).
import { newId } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { ownedProject } from './projects.mjs'

// `project` is one repository folder, as it always was; `project_total` is every repository of one project together.
const SCOPES = ['task', 'run', 'day', 'project', 'project_total']
// The kind of thing the key of each scope names: a task, a run, a repository folder or a project. A day names none.
export const SCOPE_KINDS = { task: 'task', run: 'run', project: 'repository', project_total: 'project' }
const WORDS = { project: 'folder', project_total: 'project' }
const METRICS = { usd: 'USD', tokens: 'tokens', requests: 'requests', seconds: 'seconds', repairs: 'repair attempts' }
const WARN_AT = 0.8

export const describe = budget => `${WORDS[budget.scope] ?? budget.scope} limit of ${Number(budget.amount)} ${METRICS[budget.metric]}`

const bucketOf = (budget, task) => ({
  task: task.id,
  run: task.run_id,
  // One repository, or every repository of one project together; a task without a project has no project bucket.
  project: task.repository_id,
  project_total: task.project_id,
  day: new Date().toISOString().slice(0, 10)
})[budget.scope]

async function applicable (db, task) {
  // Locked in one order, so that two steps competing for the last allowance are decided one after the other.
  const { rows } = await db.query(
    `SELECT * FROM budget WHERE account_id = $1 AND removed_at IS NULL ORDER BY id FOR UPDATE`, [task.account_id])
  return rows.filter(budget => {
    const bucket = bucketOf(budget, task)
    return bucket && (!budget.scope_key || budget.scope === 'day' || budget.scope_key === bucket)
  })
}

const used = async (db, budget, bucket) => Number((await db.query(
  'SELECT coalesce(sum(coalesce(settled, held)), 0) AS n FROM reservation WHERE budget_id = $1 AND bucket = $2',
  [budget.id, bucket])).rows[0].n)

const entry = (db, budget, task, attempt, kind, amount, note = '') => db.query(
  'INSERT INTO budget_entry (budget_id, task_id, attempt_id, kind, amount, note) VALUES ($1,$2,$3,$4,$5,$6)',
  [budget.id, task, attempt, kind, amount, note])

/**
 * Hold the allowance of one step against every applicable limit, or hold nothing.
 * Returns why it may not start. Must run in the transaction that creates the attempt.
 */
export async function reserve (db, task, attemptId) {
  const budgets = await applicable(db, task)
  const repair = task.queued_mode === 'change' ? 1 : 0
  const holds = []
  for (const budget of budgets) {
    const bucket = bucketOf(budget, task)
    const spent = await used(db, budget, bucket)
    const step = budget.metric === 'repairs' ? repair : Number(budget.per_step)
    if (spent + step > Number(budget.amount) + 1e-9) {
      const note = `Stopped by the ${describe(budget)}: ${round(spent)} already used or held, this step needs ${step}`
      const { rows: [last] } = await db.query(
        'SELECT note FROM budget_entry WHERE budget_id = $1 AND task_id = $2 ORDER BY id DESC LIMIT 1', [budget.id, task.id])
      if (last?.note !== note) await entry(db, budget, task.id, null, 'refuse', step, note)
      return note
    }
    holds.push({ budget, bucket, step, spent })
  }
  // The attempt row does not exist yet. The caller records the holds once it does.
  task.holds = holds.map(hold => ({ ...hold, attemptId }))
  return null
}

const round = value => Math.round(value * 1e6) / 1e6

export async function recordHolds (db, task, attemptId) {
  for (const { budget, bucket, step, spent } of task.holds ?? []) {
    await db.query('INSERT INTO reservation (budget_id, attempt_id, bucket, held) VALUES ($1,$2,$3,$4)',
      [budget.id, attemptId, bucket, step])
    await entry(db, budget, task.id, attemptId, 'reserve', step)
    if (spent + step >= Number(budget.amount) * WARN_AT - 1e-9) {
      await entry(db, budget, task.id, attemptId, 'warn', round(spent + step), `Near the ${describe(budget)}`)
    }
  }
}

/** Seconds a step may still run under the time limits it holds, or null when none applies. */
export function secondsAllowed (task) {
  const left = (task.holds ?? []).filter(h => h.budget.metric === 'seconds')
    .map(h => Number(h.budget.amount) - h.spent)
  return left.length ? Math.max(1, Math.floor(Math.min(...left))) : null
}

/**
 * Replace what was held with what was used. Use that was not reported stays held and is marked unknown,
 * until a later report replaces it. Repeating a report changes nothing.
 */
export async function settle (db, attemptId, { launched, usage, cost, seconds }) {
  const { rows } = await db.query(
    `SELECT r.*, b.metric, a.task_id FROM reservation r JOIN budget b ON b.id = r.budget_id
     JOIN attempt a ON a.id = r.attempt_id WHERE r.attempt_id = $1 AND (r.settled IS NULL OR r.unknown) FOR UPDATE OF r`,
    [attemptId])
  for (const row of rows) {
    const actual = !launched ? 0 : {
      usd: cost?.usd, tokens: usage?.totalTokens, requests: usage?.requests, seconds, repairs: Number(row.held)
    }[row.metric]
    const known = typeof actual === 'number'
    await db.query('UPDATE reservation SET settled = $3, unknown = $4 WHERE budget_id = $1 AND attempt_id = $2',
      [row.budget_id, attemptId, known ? actual : row.held, !known])
    await entry(db, { id: row.budget_id }, row.task_id, attemptId, launched ? 'settle' : 'release',
      known ? actual : row.held, known ? '' : 'Use was not reported. The held amount stays reserved')
  }
}

export async function createBudget (pool, accountId, input = {}) {
  const amount = Number(input.amount)
  const perStep = Number(input.metric === 'repairs' ? 1 : input.perStep)
  if (!SCOPES.includes(input.scope) || !Object.hasOwn(METRICS, input.metric)) throw new HttpError(400, 'Unknown scope or metric')
  if (input.amount === '' || !Number.isFinite(amount) || amount < 0) throw new HttpError(400, 'A limit is required')
  if (!Number.isFinite(perStep) || perStep < 0 || (input.metric !== 'repairs' && (input.perStep ?? '') === '')) {
    throw new HttpError(400, 'Say how much to hold for one step')
  }
  // A limit names a project of its own, or none to count each project on its own.
  const scopeKey = input.scope === 'project_total' ? await ownedProject(pool, accountId, input.scopeKey || undefined) : input.scopeKey || null
  const id = newId('bud')
  return transaction(pool, async db => {
    await db.query(
      `INSERT INTO budget (id, account_id, scope, scope_key, metric, amount, per_step) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, accountId, input.scope, scopeKey, input.metric, amount, perStep])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'budget', id, action: 'create',
      detail: { scope: input.scope, scopeKey, metric: input.metric, amount, perStep }
    })
    return { id }
  })
}

/** Change or remove a limit. Waiting steps are looked at again against the new value. */
export async function changeBudget (pool, accountId, id, { amount, remove } = {}) {
  if (!remove && !(Number(amount) >= 0)) throw new HttpError(400, 'A limit is required')
  return transaction(pool, async db => {
    const done = await db.query(
      `UPDATE budget SET amount = coalesce($3, amount), removed_at = CASE WHEN $4 THEN now() ELSE removed_at END
       WHERE id = $1 AND account_id = $2 AND removed_at IS NULL`, [id, accountId, remove ? null : Number(amount), Boolean(remove)])
    if (!done.rowCount) throw new HttpError(404, 'Unknown limit')
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'budget', id, action: remove ? 'remove' : 'change',
      detail: remove ? {} : { amount: Number(amount) }
    })
    return { id }
  })
}

export async function listBudgets (pool, accountId) {
  const { rows: budgets } = await pool.query(
    `SELECT id, scope, scope_key, metric, amount::float, per_step::float FROM budget
     WHERE account_id = $1 AND removed_at IS NULL ORDER BY created_at`, [accountId])
  for (const budget of budgets) {
    budget.buckets = (await pool.query(
      `SELECT bucket, sum(coalesce(settled, 0))::float AS used,
              sum(CASE WHEN settled IS NULL THEN held ELSE 0 END)::float AS held,
              count(*) FILTER (WHERE unknown)::int AS unknown
       FROM reservation WHERE budget_id = $1 GROUP BY bucket ORDER BY max(created_at) DESC LIMIT 20`, [budget.id])).rows
    budget.entries = (await pool.query(
      `SELECT kind, amount::float, note, task_id, attempt_id, at FROM budget_entry
       WHERE budget_id = $1 ORDER BY id DESC LIMIT 30`, [budget.id])).rows
  }
  return { budgets }
}
