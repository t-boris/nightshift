import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { newId } from '../shared/protocol.mjs'

const PLAN_PROVIDERS = { codex: 'OpenAI', claude: 'Anthropic' }

export async function billingOn (db, deviceId) {
  const { rows } = await db.query(
    'SELECT b.agent, b.method, b.subscription_id, s.name, s.plan_limit_at, s.plan_reset_at, s.removed_at' +
    ' FROM device_agent_billing b LEFT JOIN subscription s ON s.id = b.subscription_id WHERE b.device_id = $1', [deviceId])
  return new Map(rows.map(row => [row.agent, row]))
}

export function limitReason (binding, now = Date.now()) {
  if (binding?.method !== 'plan') return null
  if (binding.removed_at) return 'Choose another subscription for this agent'
  if (!binding.plan_limit_at || (binding.plan_reset_at && new Date(binding.plan_reset_at).getTime() <= now)) return null
  return binding.plan_reset_at
    ? 'Plan limit for ' + binding.name + ', resets ' + new Date(binding.plan_reset_at).toISOString()
    : 'Plan limit for ' + binding.name + ', reset time unknown'
}

export function fundingBlock (device, binding, requiresPlan) {
  if (binding && device.stats?.billingControl !== true) return 'Update this executor to use the configured payment method'
  return limitReason(binding) ?? (requiresPlan && binding?.method !== 'plan'
    ? 'A plan limit cannot switch the task to API or unverified billing' : null)
}

export async function configureBilling (pool, accountId, deviceId, input) {
  const { agent, method, subscriptionId } = input
  if (typeof agent !== 'string' || !/^[a-z][a-z0-9-]{1,30}$/.test(agent)) throw new HttpError(400, 'Choose an agent')
  if (![null, 'plan', 'api'].includes(method) || (method === 'plan') !== Boolean(subscriptionId)) {
    throw new HttpError(400, 'Choose a subscription, an API key, or an unassigned payment method')
  }
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query(
      'SELECT agents FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE', [deviceId, accountId])
    if (!device) throw new HttpError(404, 'Unknown computer')
    if (!device.agents.some(row => row.id === agent)) throw new HttpError(400, 'This computer does not offer that agent')
    if (method === 'plan') {
      const provider = PLAN_PROVIDERS[agent]
      if (!provider) throw new HttpError(400, 'This agent does not report subscription limits')
      const plan = await db.query(
        'SELECT id FROM subscription WHERE id = $1 AND account_id = $2 AND lower(provider) = lower($3) AND removed_at IS NULL FOR UPDATE',
        [subscriptionId, accountId, provider])
      if (!plan.rowCount) throw new HttpError(404, 'Unknown subscription')
    }
    if (method === null) await db.query('DELETE FROM device_agent_billing WHERE device_id = $1 AND agent = $2', [deviceId, agent])
    else await db.query(
      'INSERT INTO device_agent_billing (device_id, agent, method, subscription_id) VALUES ($1,$2,$3,$4)' +
      ' ON CONFLICT (device_id, agent) DO UPDATE SET method = EXCLUDED.method, subscription_id = EXCLUDED.subscription_id',
      [deviceId, agent, method, subscriptionId ?? null])
    await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: deviceId,
      action: 'agent_billing', detail: { agent, method, subscriptionId: subscriptionId ?? null } })
    return {}
  })
}

/** A limit reported by a running, subscription-funded attempt, tied to its dispatch snapshot. */
export async function observeLimit (db, attempt, input) {
  if (attempt.billing_method !== 'plan' || !attempt.subscription_id) return null
  const now = Date.now()
  const reset = Number.isSafeInteger(input?.resetAt) && input.resetAt * 1000 > now && input.resetAt * 1000 < now + 90 * 86400000
    ? new Date(input.resetAt * 1000) : null
  const { rows: [plan] } = await db.query(
    'SELECT name, plan_limit_at, plan_reset_at FROM subscription WHERE id = $1 AND account_id = $2 AND removed_at IS NULL FOR UPDATE',
    [attempt.subscription_id, attempt.account_id])
  if (!plan) return null
  const active = Boolean(plan.plan_limit_at && (!plan.plan_reset_at || plan.plan_reset_at.getTime() > now))
  const limitAt = active ? plan.plan_limit_at : new Date(now)
  const later = active && plan.plan_reset_at && reset && plan.plan_reset_at > reset ? plan.plan_reset_at : reset
  const resetAt = reset ? later : active ? plan.plan_reset_at : null
  await db.query('UPDATE subscription SET plan_limit_at = $2, plan_reset_at = $3 WHERE id = $1',
    [attempt.subscription_id, limitAt, resetAt])
  if (!active) {
    await db.query(
      'INSERT INTO plan_limit_notice (id, subscription_id, account_id, task_id, observed_at) VALUES ($1,$2,$3,$4,$5)',
      [newId('planlim'), attempt.subscription_id, attempt.account_id, attempt.task_id, limitAt])
  }
  return limitReason({ ...plan, method: 'plan', plan_limit_at: limitAt, plan_reset_at: resetAt }, now)
}

export async function projectPlans (pool, accountId, projectId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT s.id, s.name, s.provider, s.plan_limit_at, s.plan_reset_at,
            d.name AS computer, b.agent
       FROM device_agent_billing b JOIN subscription s ON s.id = b.subscription_id
       JOIN device d ON d.id = b.device_id
       JOIN repository r ON r.device_id = d.id
       LEFT JOIN project_repository p ON p.id = r.project_repository_id
       WHERE s.account_id = $1 AND d.account_id = $1 AND s.removed_at IS NULL
         AND d.revoked_at IS NULL AND r.removed_at IS NULL AND r.kind = 'git'
         AND coalesce(p.project_id, r.project_id) = $2
       ORDER BY s.name, d.name, b.agent`, [accountId, projectId])
  return { plans: rows }
}

export async function clearLimit (pool, accountId, id) {
  return transaction(pool, async db => {
    const found = await db.query(
      'UPDATE subscription SET plan_limit_at = NULL, plan_reset_at = NULL WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [id, accountId])
    if (!found.rowCount) throw new HttpError(404, 'Unknown subscription')
    await record(db, { owner: accountId, by: person(accountId), subject: 'subscription', id, action: 'clear_plan_limit' })
    return {}
  })
}
