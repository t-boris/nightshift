// A computer that notices a call, and the owner's answer. Nothing is recorded before the owner says so on the site.
import { HttpError } from './errors.mjs'
import { newId } from '../shared/protocol.mjs'
import { computer, person } from './activity.mjs'
import { insertSpace } from './discovery.mjs'
import { transaction } from './db.mjs'

/** A question the owner did not answer in this time is dropped: the call is probably over. */
const ASK_SECONDS = 30
const ACCEPTED_SECONDS = 600
const VENUES = ['zoom', 'meet', 'teams']
const clip = (value, length) => String(value ?? '').trim().slice(0, length)

async function expire (db) {
  await db.query(
    `UPDATE call_notice SET state = 'expired' WHERE state = 'asking' AND noticed_at < now() - make_interval(secs => $1)`, [ASK_SECONDS])
  // An answer the computer never picked up (it was off) is not kept for ever either.
  await db.query(
    `UPDATE call_notice SET state = 'expired', note = 'The computer did not start recording'
     WHERE state = 'accepted' AND answered_at < now() - make_interval(secs => $1)`, [ACCEPTED_SECONDS])
}

/** The computer says that an app holds the microphone like a call. The same call is asked about once. */
export async function notice (pool, deviceId, input) {
  const apps = (Array.isArray(input?.apps) ? input.apps : []).map(a => clip(a, 60)).filter(Boolean).slice(0, 5)
  if (!apps.length) throw new HttpError(400, 'Name the app that holds the microphone')
  const venue = VENUES.includes(input?.venue) ? input.venue : ''
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query('SELECT account_id, revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    await expire(db)
    const id = newId('call')
    const { rows: [made] } = await db.query(
      `INSERT INTO call_notice (id, account_id, device_id, apps, venue) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (device_id) WHERE state IN ('asking', 'accepted', 'recording') DO NOTHING RETURNING id`,
      [id, device.account_id, deviceId, apps, venue])
    if (made) return { id, state: 'asking' }
    const { rows: [open] } = await db.query(
      `SELECT id, state FROM call_notice WHERE device_id = $1 AND state IN ('asking', 'accepted', 'recording')`, [deviceId])
    return { id: open.id, state: open.state, existing: true }
  })
}

/** What waits for the owner's answer: shown with what needs the owner, on every page. */
export async function asking (pool, accountId) {
  await expire(pool)
  const { rows } = await pool.query(
    `SELECT n.id, n.apps, n.venue, n.noticed_at, n.noticed_at + make_interval(secs => $2) AS expires_at, d.name AS computer, d.id AS device_id
     FROM call_notice n JOIN device d ON d.id = n.device_id
     WHERE n.account_id = $1 AND n.state = 'asking' AND d.revoked_at IS NULL ORDER BY n.noticed_at`, [accountId, ASK_SECONDS])
  return rows
}

/** One call notice of the owner, including after it was answered or expired, so its notification address keeps working. */
export async function detail (pool, accountId, id) {
  await expire(pool)
  const { rows: [row] } = await pool.query(
    `SELECT n.id, n.apps, n.venue, n.state, n.note, n.noticed_at, n.answered_at, n.answered_on,
            n.discovery_id, d.name AS computer, d.id AS device_id, d.revoked_at IS NOT NULL AS device_revoked,
            disc.project_id AS discovery_project_id, disc.removed_at AS discovery_removed_at
     FROM call_notice n
     JOIN device d ON d.id = n.device_id
     LEFT JOIN discovery disc ON disc.id = n.discovery_id
     WHERE n.id = $1 AND n.account_id = $2`, [id, accountId])
  if (!row) throw new HttpError(404, 'Unknown call')
  return {
    id: row.id,
    apps: row.apps,
    venue: row.venue,
    state: row.state,
    note: row.note,
    noticed_at: row.noticed_at,
    answered_at: row.answered_at,
    answered_on: row.answered_on,
    computer: row.computer,
    device_id: row.device_id,
    device_revoked: row.device_revoked,
    discoveryId: row.discovery_removed_at ? null : row.discovery_id,
    discoveryProjectId: row.discovery_removed_at ? null : row.discovery_project_id
  }
}

async function answerIn (db, accountId, id, input, { on, deviceId }) {
  const byAccount = on === 'site' ? accountId : null
  const actor = on === 'site' ? person(accountId) : computer(deviceId)
  const { rows: [found] } = await db.query(
    `SELECT n.*, d.name AS computer, d.revoked_at, n.noticed_at + make_interval(secs => $3) <= now() AS too_old
     FROM call_notice n JOIN device d ON d.id = n.device_id
     WHERE n.id = $1 AND n.account_id = $2 FOR UPDATE OF n`, [id, accountId, ASK_SECONDS])
  if (!found) throw new HttpError(404, 'Unknown call')
  if (found.revoked_at) throw new HttpError(on === 'computer' ? 403 : 409, on === 'computer' ? 'This device has been revoked' : 'The computer was revoked')
  if (found.state === 'expired' || (found.state === 'asking' && found.too_old)) throw new HttpError(409, 'The call notice has expired')
  if (found.state !== 'asking') throw new HttpError(409, 'It was answered already')
  if (input.action === 'decline') {
    await db.query(`UPDATE call_notice SET state = 'declined', answered_at = now(), answered_on = $2, answered_account = $3 WHERE id = $1`,
      [id, on, byAccount])
    return { id, state: 'declined' }
  }
  const when = new Date().toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }).replace(',', '')
  const made = await insertSpace(db, accountId, {
    title: `Call ${found.apps[0]} ${when}`, projectId: input.projectId || null, venue: found.venue, startsAt: new Date().toISOString()
  }, actor)
  await db.query(`UPDATE call_notice SET state = 'accepted', answered_at = now(), discovery_id = $2, answered_on = $3, answered_account = $4
    WHERE id = $1`, [id, made.id, on, byAccount])
  return { id, state: 'accepted', discoveryId: made.id }
}

/**
 * The owner answers at the computer itself, in its menu. Locked against revocation so a computer revoked while the
 * request was in flight cannot answer or create a discovery space.
 */
export async function answerFromComputer (pool, deviceId, id, input) {
  if (!['record', 'decline'].includes(input?.action)) throw new HttpError(400, 'Choose record or decline')
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query('SELECT account_id, revoked_at FROM device WHERE id = $1 FOR UPDATE', [deviceId])
    if (device?.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const { rows: [found] } = await db.query('SELECT account_id FROM call_notice WHERE id = $1 AND device_id = $2', [id, deviceId])
    if (!device || !found) throw new HttpError(404, 'This computer asked no such question')
    return answerIn(db, found.account_id, id, { action: input.action }, { on: 'computer', deviceId })
  })
}

/**
 * The owner answers: record it (in a project or outside of projects) or not. On the site the answer names the person
 * signed in; on the computer it names the computer it was given on, whoever sat at it.
 */
export async function answer (pool, accountId, id, input, on = 'site') {
  if (!['record', 'decline'].includes(input?.action)) throw new HttpError(400, 'Choose record or decline')
  return transaction(pool, async db => {
    const { rows: [meta] } = await db.query('SELECT device_id FROM call_notice WHERE id = $1 AND account_id = $2', [id, accountId])
    if (!meta) throw new HttpError(404, 'Unknown call')
    // Canonical lock order: device first, then call_notice.
    await db.query('SELECT id FROM device WHERE id = $1 FOR SHARE', [meta.device_id])
    return answerIn(db, accountId, id, input, { on, deviceId: meta.device_id })
  })
}

/** What the computer should start: the calls the owner said yes to. */
export async function accepted (pool, deviceId) {
  await expire(pool)
  const { rows: [device] } = await pool.query('SELECT revoked_at FROM device WHERE id = $1', [deviceId])
  if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
  const { rows } = await pool.query(
    `SELECT n.id, n.apps, d.id AS space_id, d.title, d.retention_hours AS "retentionHours"
     FROM call_notice n JOIN discovery d ON d.id = n.discovery_id
     WHERE n.device_id = $1 AND n.state = 'accepted' AND d.removed_at IS NULL`, [deviceId])
  // The questions still waiting for the owner, so that this computer's menu stops asking when one was answered elsewhere.
  const { rows: waiting } = await pool.query(`SELECT id FROM call_notice WHERE device_id = $1 AND state = 'asking'`, [deviceId])
  return { notices: rows, asking: waiting.map(w => w.id) }
}

/** The computer reports what became of it. */
export async function report (pool, deviceId, id, input) {
  const state = input?.state
  if (!['recording', 'ended', 'failed'].includes(state)) throw new HttpError(400, 'Not a state of a call')
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query('SELECT revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const { rowCount } = await db.query(
      `UPDATE call_notice SET state = $3, note = $4 WHERE id = $1 AND device_id = $2 AND state IN ('asking', 'accepted', 'recording')`,
      [id, deviceId, state, clip(input?.note, 300)])
    if (!rowCount) throw new HttpError(404, 'No such open call on this computer')
    return { id, state }
  })
}
