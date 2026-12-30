// The API-equivalent estimate of one attempt, with the rates it was computed from (F28).
import { newId } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const UNITS = [['input', 'input'], ['cacheRead', 'cache_read'], ['cacheWrite', 'cache_write'], ['output', 'output']]

/** `claude-sonnet-5-6[1m]` and a dated snapshot name the same priced model. */
export const baseModel = model => String(model).replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '')

const round = value => Math.round(value * 1e8) / 1e8

/** The amount of stored lines. Recalculation from a stored estimate gives the same number. */
export const total = lines => round(lines.reduce((sum, line) =>
  sum + UNITS.reduce((part, [unit, column]) => part + line.units[unit] * (line.rate[column] ?? 0), 0) / 1e6, 0))

export async function price (db, accountId, usage, at) {
  const byModel = usage?.byModel
  if (!byModel || !Object.keys(byModel).length) {
    return { usd: null, lines: [], missing: ['The agent did not report use per model'] }
  }
  const lines = []
  const missing = []
  for (const [name, units] of Object.entries(byModel)) {
    const model = baseModel(name)
    const { rows: [rate] } = await db.query(
      `SELECT id, provider, model, input::float, cache_read::float, cache_write::float, output::float,
              effective_from::text, source
       FROM rate WHERE model = $1 AND effective_from <= $2::date AND (account_id IS NULL OR account_id = $3)
       ORDER BY effective_from DESC, (account_id IS NOT NULL) DESC, created_at DESC LIMIT 1`, [model, at, accountId])
    const counted = Object.fromEntries(UNITS.map(([unit]) => [unit, Number(units[unit]) || 0]))
    const unpriced = rate ? UNITS.filter(([unit, column]) => counted[unit] > 0 && rate[column] === null).map(([u]) => u) : []
    if (!rate) missing.push(`No rate for ${model}`)
    else if (unpriced.length) missing.push(`No ${unpriced.join(', ')} rate for ${model}`)
    else lines.push({ model: name, units: counted, rate })
  }
  // A partial sum would read as the whole price.
  return { usd: missing.length ? null : total(lines), lines, missing }
}

export async function listRates (pool, accountId) {
  const { rows } = await pool.query(
    `SELECT id, provider, model, input::float, cache_read::float, cache_write::float, output::float,
            effective_from::text, source, account_id IS NOT NULL AS own
     FROM rate WHERE account_id IS NULL OR account_id = $1 ORDER BY provider, model, effective_from DESC`, [accountId])
  const { rows: [check] } = await pool.query('SELECT checked_at FROM rate_check WHERE account_id = $1', [accountId])
  return { rates: rows, checkedAt: check?.checked_at ?? null }
}

const amount = (value, name, optional) => {
  if (optional && (value === '' || value === null || value === undefined)) return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) throw new HttpError(400, `${name} must be a number of US dollars`)
  return number
}

/** A new price from a new date. Earlier estimates keep the rate they were computed with. */
export async function addRate (pool, accountId, input = {}) {
  for (const key of ['provider', 'model', 'source']) {
    if (typeof input[key] !== 'string' || !input[key].trim()) throw new HttpError(400, `${key} is required`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom ?? '')) throw new HttpError(400, 'effectiveFrom must be a date')
  const id = newId('rate')
  const provider = input.provider.trim()
  const model = baseModel(input.model.trim())
  const values = [id, accountId, provider, model, amount(input.input, 'input'),
    amount(input.cacheRead, 'cacheRead', true), amount(input.cacheWrite, 'cacheWrite', true),
    amount(input.output, 'output'), input.effectiveFrom, input.source.trim().slice(0, 500)]
  return transaction(pool, async db => {
    await db.query(
      `INSERT INTO rate (id, account_id, provider, model, input, cache_read, cache_write, output, effective_from, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, values)
    await record(db, { owner: accountId, by: person(accountId), subject: 'rate', id, action: 'create', detail: { provider, model, effectiveFrom: input.effectiveFrom } })
    return { id }
  })
}
