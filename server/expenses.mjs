// Operating expenses and one cost view per project (F31). An expense is counted once, at its amount;
// its shares only say whose it is, and what is not shared stays unallocated.
import { newId } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const cents = value => Math.round(value * 100) / 100

function sharesOf (input, amount) {
  const list = input ?? []
  if (!Array.isArray(list) || list.length > 100) throw new HttpError(400, 'Shares are a list of projects and amounts')
  const shares = list.filter(s => Number(s?.usd) !== 0).map(s => ({ project: String(s.project ?? '').trim(), usd: cents(Number(s.usd)) }))
  if (shares.some(s => !s.project || s.project.length > 100 || !(s.usd > 0)) ||
      new Set(shares.map(s => s.project)).size !== shares.length) {
    throw new HttpError(400, 'Each project appears once, with an amount above zero')
  }
  if (cents(shares.reduce((sum, s) => sum + s.usd, 0)) > amount) {
    throw new HttpError(400, 'The shares exceed the expense')
  }
  return JSON.stringify(shares)
}

export async function addExpense (pool, accountId, requestKey, input = {}) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required')
  }
  const usd = Number(input.usd)
  const name = String(input.name ?? '').trim().slice(0, 100)
  if (!name || !PERIOD.test(input.period ?? '') || input.usd === '' || !(usd >= 0 && usd < 1e9)) {
    throw new HttpError(400, 'A name, a month (YYYY-MM) and an amount are required')
  }
  const id = newId('exp')
  const amount = cents(usd)
  const shares = sharesOf(input.shares, amount)
  return transaction(pool, async db => {
    const done = await db.query(
      `INSERT INTO expense (id, account_id, period, name, usd, shares, request_key) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (account_id, request_key) DO NOTHING`,
      [id, accountId, input.period, name, amount, shares, requestKey])
    if (done.rowCount === 1) {
      await record(db, { owner: accountId, by: person(accountId), subject: 'expense', id, action: 'create', detail: { period: input.period, usd: amount } })
    }
    return { recorded: done.rowCount === 1 }
  })
}

/** Replace who an expense belongs to, or remove it. The amount is never edited. */
export async function changeExpense (pool, accountId, id, input = {}) {
  return transaction(pool, async db => {
    const { rows: [expense] } = await db.query(
      'SELECT usd::float FROM expense WHERE id = $1 AND account_id = $2 AND removed_at IS NULL FOR UPDATE', [id, accountId])
    if (!expense) throw new HttpError(404, 'Unknown expense')
    if (input.remove) {
      await db.query('UPDATE expense SET removed_at = now() WHERE id = $1', [id])
      await record(db, { owner: accountId, by: person(accountId), subject: 'expense', id, action: 'remove' })
    } else {
      await db.query('UPDATE expense SET shares = $2 WHERE id = $1', [id, sharesOf(input.shares, expense.usd)])
      await record(db, { owner: accountId, by: person(accountId), subject: 'expense', id, action: 'change' })
    }
    return { id }
  })
}

/**
 * The expenses of a month and, per project, three separate figures: the API equivalent of its AI work
 * (an estimate), its part of the subscriptions (an estimate) and its part of the expenses (paid).
 */
export async function projectCosts (pool, accountId, statement) {
  const { rows: expenses } = await pool.query(
    `SELECT id, name, usd::float, shares FROM expense
     WHERE account_id = $1 AND period = $2 AND removed_at IS NULL ORDER BY created_at`, [accountId, statement.period])
  const { rows: ai } = await pool.query(
    `SELECT r.name AS project, sum((a.cost->>'usd')::numeric)::float AS usd,
        count(*) FILTER (WHERE a.cost->>'usd' IS NULL)::int AS unpriced
     FROM attempt a JOIN task t ON t.id = a.task_id JOIN repository r ON r.id = t.repository_id
     WHERE t.account_id = $1 AND a.cost IS NOT NULL AND to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM') = $2
     GROUP BY r.name`, [accountId, statement.period])
  const projects = new Map()
  const line = name => {
    if (!projects.has(name)) projects.set(name, { project: name, ai: 0, unpriced: 0, subscriptions: 0, infrastructure: 0 })
    return projects.get(name)
  }
  for (const row of ai) Object.assign(line(row.project), { ai: row.usd === null ? null : cents(row.usd), unpriced: row.unpriced })
  for (const subscription of statement.subscriptions) {
    for (const share of subscription.shares) line(share.project).subscriptions = cents(line(share.project).subscriptions + share.usd)
  }
  for (const expense of expenses) {
    for (const share of expense.shares) line(share.project).infrastructure = cents(line(share.project).infrastructure + share.usd)
    expense.unallocated = cents(expense.usd - expense.shares.reduce((sum, s) => sum + s.usd, 0))
  }
  return { expenses, projects: [...projects.values()].sort((a, b) => a.project.localeCompare(b.project)) }
}
