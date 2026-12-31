// Web Push without a payload: the browser's push service only wakes the page's worker, which then asks this
// service what waits. No question text leaves through a third party.
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

/** A subscription address comes from the browser, so only the known push services are ever called. */
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/]
const SEND_MS = 5000
const DEVICES_MAX = 20

const allowed = endpoint => {
  try {
    const url = new URL(endpoint)
    const test = process.env.NIGHTSHIFT_PUSH_TEST_ORIGIN
    if (test && url.origin === test) return true
    return url.protocol === 'https:' && !url.port && HOSTS.some(host => host.test(url.hostname))
  } catch {
    return false
  }
}

async function keys (pool) {
  const read = () => pool.query('SELECT public_key, private_key FROM push_key WHERE id = 1')
  let { rows: [row] } = await read()
  if (!row) {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk = privateKey.export({ format: 'jwk' })
    const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])
    await pool.query('INSERT INTO push_key (id, public_key, private_key) VALUES (1,$1,$2) ON CONFLICT (id) DO NOTHING',
      [point.toString('base64url'), JSON.stringify(jwk)])
    ;({ rows: [row] } = await read())
  }
  return row
}

export const publicKey = async pool => ({ key: (await keys(pool)).public_key })

export async function subscribe (pool, accountId, { endpoint } = {}) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !allowed(endpoint)) {
    throw new HttpError(400, 'This browser’s push service is not supported')
  }
  return transaction(pool, async db => {
    const done = await db.query(
      `INSERT INTO push_subscription (endpoint, account_id) VALUES ($1,$2)
       ON CONFLICT (endpoint) DO UPDATE SET created_at = now()
       WHERE push_subscription.account_id = EXCLUDED.account_id`, [endpoint, accountId])
    if (!done.rowCount) throw new HttpError(404, 'Unknown subscription')
    await db.query(
      `DELETE FROM push_subscription WHERE account_id = $1 AND endpoint NOT IN
         (SELECT endpoint FROM push_subscription WHERE account_id = $1 ORDER BY created_at DESC LIMIT ${DEVICES_MAX})`,
      [accountId])
    return {}
  })
}

export async function unsubscribe (pool, accountId, { endpoint } = {}) {
  const done = await pool.query('DELETE FROM push_subscription WHERE endpoint = $1 AND account_id = $2', [String(endpoint), accountId])
  if (!done.rowCount) throw new HttpError(404, 'Unknown subscription')
  return {}
}

function authorization (key, endpoint) {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: process.env.NIGHTSHIFT_PUBLIC_URL || 'https://github.com/t-boris/nightshift'
  })}`
  const signature = sign('sha256', Buffer.from(body),
    { key: createPrivateKey({ key: JSON.parse(key.private_key), format: 'jwk' }), dsaEncoding: 'ieee-p1363' })
  return `vapid t=${body}.${signature.toString('base64url')}, k=${key.public_key}`
}

/** Tell each account once about what newly waits for it. A push that fails changes nothing else. */
export async function announce (pool) {
  const { rows } = await pool.query(`
    WITH asked AS (
      UPDATE approval a SET announced_at = now() FROM attempt p, task k
      WHERE a.attempt_id = p.id AND p.task_id = k.id AND a.status = 'pending' AND a.announced_at IS NULL AND a.routed_to IS NULL
      RETURNING k.account_id
    ), noticed AS (
      UPDATE call_notice SET announced_at = now() WHERE state = 'asking' AND announced_at IS NULL
      RETURNING account_id
    ), gates AS (
      UPDATE run_step s SET announced_at = now() FROM run r
      WHERE s.run_id = r.id AND s.current AND s.status = 'waiting' AND s.announced_at IS NULL
      RETURNING r.account_id
    ), plan_limited AS (
      UPDATE plan_limit_notice n SET announced_at = now() FROM subscription s
      WHERE n.subscription_id = s.id AND n.announced_at IS NULL AND s.removed_at IS NULL
        AND s.plan_limit_at = n.observed_at AND (s.plan_reset_at IS NULL OR s.plan_reset_at > now())
      RETURNING n.account_id
    )
    SELECT endpoint FROM push_subscription
    WHERE account_id IN (SELECT account_id FROM asked UNION SELECT account_id FROM gates UNION
      SELECT account_id FROM noticed UNION SELECT account_id FROM plan_limited)`)
  if (!rows.length) return
  const key = await keys(pool)
  await Promise.all(rows.map(async ({ endpoint }) => {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(SEND_MS),
        headers: { authorization: authorization(key, endpoint), ttl: '86400', urgency: 'high' }
      })
      // The browser gave the subscription up.
      if (response.status === 404 || response.status === 410) {
        await pool.query('DELETE FROM push_subscription WHERE endpoint = $1', [endpoint])
      }
    } catch (error) {
      console.error(`Push to ${new URL(endpoint).hostname} failed: ${error.message}`)
    }
  }))
}
