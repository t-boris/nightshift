// A monthly subscription price split over the work done, in proportion to API equivalents (F30).
import { newId } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const cents = value => Math.round(value * 100) / 100

export async function addSubscription (pool, accountId, input = {}) {
  const monthly = Number(input.monthlyUsd)
  if (!String(input.name ?? '').trim() || !String(input.provider ?? '').trim()) {
    throw new HttpError(400, 'A name and a provider are required')
  }
  if (!Number.isFinite(monthly) || monthly < 0) throw new HttpError(400, 'The monthly price must be a number')
  const id = newId('sub')
  const provider = input.provider.trim().slice(0, 100)
  return transaction(pool, async db => {
    await db.query('INSERT INTO subscription (id, account_id, name, provider, monthly_usd) VALUES ($1,$2,$3,$4,$5)',
      [id, accountId, input.name.trim().slice(0, 100), provider, monthly])
    await record(db, { owner: accountId, by: person(accountId), subject: 'subscription', id, action: 'create', detail: { provider, monthlyUsd: monthly } })
    return { id }
  })
}

export async function removeSubscription (pool, accountId, id) {
  return transaction(pool, async db => {
    const done = await db.query(
      'UPDATE subscription SET removed_at = now() WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [id, accountId])
    if (!done.rowCount) throw new HttpError(404, 'Unknown subscription')
    await record(db, { owner: accountId, by: person(accountId), subject: 'subscription', id, action: 'remove' })
    return { id }
  })
}

/** Say how much of a month happened elsewhere. The same request is recorded once. */
export async function correct (pool, accountId, id, requestKey, input = {}) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required')
  }
  const percent = Number(input.outsidePercent)
  if (!PERIOD.test(input.period ?? '') || input.outsidePercent === '' || !(percent >= 0 && percent <= 100)) {
    throw new HttpError(400, 'A month (YYYY-MM) and a share from 0 to 100 are required')
  }
  const source = input.source === 'provider' ? 'provider' : 'owner'
  return transaction(pool, async db => {
    const { rows: [owned] } = await db.query('SELECT 1 FROM subscription WHERE id = $1 AND account_id = $2', [id, accountId])
    if (!owned) throw new HttpError(404, 'Unknown subscription')
    const done = await db.query(
      `INSERT INTO subscription_correction (subscription_id, period, outside_percent, source, request_key)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (subscription_id, request_key) DO NOTHING`,
      [id, input.period, percent, source, requestKey])
    if (done.rowCount === 1) {
      await record(db, { owner: accountId, by: person(accountId), subject: 'subscription', id, action: 'correction', detail: { period: input.period, outsidePercent: percent, source } })
    }
    return { recorded: done.rowCount === 1 }
  })
}

export async function statement (pool, accountId, period) {
  const month = PERIOD.test(period ?? '') ? period : new Date().toISOString().slice(0, 7)
  const { rows: subscriptions } = await pool.query(
    `SELECT id, name, provider, monthly_usd::float, plan_limit_at, plan_reset_at FROM subscription
     WHERE account_id = $1 AND removed_at IS NULL ORDER BY created_at`, [accountId])
  const { rows: attempts } = await pool.query(
    `SELECT a.cost, a.agent, a.billing_method, a.subscription_id, t.number AS task, r.name AS project FROM attempt a JOIN task t ON t.id = a.task_id
     JOIN repository r ON r.id = t.repository_id
     WHERE t.account_id = $1 AND a.cost IS NOT NULL AND to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM') = $2`,
    [accountId, month])
  const unpriced = attempts.filter(a => a.cost.usd === null).length
  const result = []
  for (const subscription of subscriptions) {
    const { rows: history } = await pool.query(
      `SELECT outside_percent::float, source, created_at FROM subscription_correction
       WHERE subscription_id = $1 AND period = $2 ORDER BY id DESC`, [subscription.id, month])
    // Provider figures replace the owner's estimate. Both stay in the history.
    const current = history.find(h => h.source === 'provider') ?? history[0]
    const outsidePercent = current?.outside_percent ?? 0
    const attributable = subscription.monthly_usd * (1 - outsidePercent / 100)
    const weights = new Map()
    for (const attempt of attempts) {
      if (attempt.billing_method === 'api') continue
      const belongs = attempt.billing_method === 'plan' ? attempt.subscription_id === subscription.id
        : attempt.cost.lines.some(line => line.rate.provider === subscription.provider)
      const usd = belongs ? attempt.cost.usd : null
      if (usd > 0) weights.set(attempt.project, (weights.get(attempt.project) ?? 0) + usd)
    }
    const sum = [...weights.values()].reduce((a, b) => a + b, 0)
    result.push({
      ...subscription,
      outsidePercent,
      outsideSource: current?.source ?? null,
      outside: cents(subscription.monthly_usd - attributable),
      shares: [...weights].map(([project, weight]) =>
        ({ project, apiEquivalent: cents(weight), usd: cents(attributable * weight / sum) })),
      unallocated: sum ? 0 : cents(attributable),
      history
    })
  }
  const { rows: billingDevices } = await pool.query(
    `SELECT d.id, d.name, d.agents, coalesce(d.stats->>'billingControl' = 'true', false) AS billing_control,
            coalesce(jsonb_object_agg(b.agent, jsonb_build_object('method', b.method, 'subscriptionId', b.subscription_id))
              FILTER (WHERE b.agent IS NOT NULL), '{}'::jsonb) AS bindings
       FROM device d LEFT JOIN device_agent_billing b ON b.device_id = d.id
       WHERE d.account_id = $1 AND d.revoked_at IS NULL
       GROUP BY d.id ORDER BY d.name, d.id`, [accountId])
  return { period: month, subscriptions: result, unpriced, billingDevices }
}
