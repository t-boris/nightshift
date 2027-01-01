// Discovery before a project (F39), transcripts of recordings (F44, F46) and requirements a local agent
// proposes from them (F42). The service holds text and metadata only: a recording never reaches it.
import { newId, sha256 } from '../shared/protocol.mjs'
import { projectMembership } from './access.mjs'
import { projectForMember } from './project-members.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { insertProject, ownedProject } from './projects.mjs'
import { price } from './pricing.mjs'

const AGENTS = ['claude', 'codex', 'copilot', 'antigravity', 'cline']
const KINDS = ['requirement', 'question', 'decision', 'contradiction']
const STATUSES = ['proposed', 'approved', 'rejected', 'deferred', 'unexplored']
const RECORDING_STATES = ['recording', 'queued', 'transcribing', 'transcribed', 'failed', 'expired']
const ORIGINS = ['microphone', 'file', 'call']
/** A reading that has not answered for this long was cut off. */
const ANALYSIS_MINUTES = 20

// The same reading can be retried. Its latest request records the person who asked.
export const analysisStarter = `LEFT JOIN LATERAL (
    SELECT l.actor_account AS starter_id, p.name AS started_by FROM activity l JOIN account p ON p.id = l.actor_account
    WHERE l.subject = 'source' AND l.subject_id = a.source_id AND l.action = 'analysis_request' AND l.detail->>'analysisId' = a.id
    ORDER BY l.id DESC LIMIT 1
  ) starter ON true`

const required = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}
const clip = (value, max) => String(value ?? '').trim().slice(0, max)

async function space (db, accountId, id, lock = false) {
  const { rows: [found] } = await db.query(
    `SELECT * FROM discovery WHERE id = $1 AND account_id = $2 AND removed_at IS NULL ${lock ? 'FOR UPDATE' : ''}`, [id, accountId])
  if (!found) throw new HttpError(404, 'Unknown discovery space')
  return found
}

const VENUES = ['', 'zoom', 'meet', 'teams', 'phone', 'person', 'other']
const YEAR_MS = 366 * 86400000

const ISO_START = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/

/** A start is a full ISO date and time with its offset, within five years of now; no start is allowed. */
function startOf (value) {
  if (value === undefined || value === null || value === '') return null
  const text = String(value)
  const parts = ISO_START.exec(text)
  const at = parts ? new Date(text) : null
  // A day such as 30 February rolls over silently in Date; the fields written must be the fields read.
  const [year, month, day, hour, minute] = parts ? parts.slice(1, 6).map(Number) : []
  const check = parts && new Date(Date.UTC(year, month - 1, day, hour, minute))
  const real = check && check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day && check.getUTCHours() === hour && Number(parts[6] ?? 0) < 60
  if (!real || Number.isNaN(at.getTime()) || Math.abs(at.getTime() - Date.now()) > 5 * YEAR_MS) {
    throw new HttpError(400, 'The start must be an ISO date and time with its offset, within five years')
  }
  return at
}

function minutesOf (value) {
  const minutes = Number(value)
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 720) throw new HttpError(400, 'A call lasts 5 to 720 minutes')
  return minutes
}

function venueOf (value) {
  if (!VENUES.includes(value)) throw new HttpError(400, 'Unknown place of the call')
  return value
}

export async function insertSpace (db, accountId, input, by = person(accountId)) {
  const title = required(input?.title, 'Title', 200)
  const hours = Number(input?.retentionHours ?? 72)
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) throw new HttpError(400, 'Retention is 1 to 720 hours')
  const id = newId('disc')
  const projectId = await projectForMember(db, accountId, input?.projectId)
  const startsAt = startOf(input?.startsAt)
  const minutes = input?.minutes === undefined ? 30 : minutesOf(input.minutes)
  const venue = venueOf(input?.venue ?? '')
  await db.query(
    `INSERT INTO discovery (id, account_id, title, retention_hours, project_id, starts_at, planned_minutes, venue)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, accountId, title, hours, projectId, startsAt, minutes, venue])
  await record(db, { owner: accountId, by, subject: 'discovery', id, action: 'create', detail: { projectId } })
  return { id }
}

export const createSpace = (pool, accountId, input) => transaction(pool, db => insertSpace(db, accountId, input))

/** Change what a call is called, when and where it is, and which project it belongs to (null: none). */
export async function updateSpace (pool, accountId, id, input) {
  return transaction(pool, async db => {
    const found = await space(db, accountId, id, true)
    const has = key => input && Object.hasOwn(input, key)
    const title = has('title') ? required(input.title, 'Title', 200) : found.title
    const startsAt = has('startsAt') ? startOf(input.startsAt) : found.starts_at
    const minutes = has('minutes') ? minutesOf(input.minutes) : found.planned_minutes
    const venue = has('venue') ? venueOf(input.venue) : found.venue
    const projectId = has('projectId') ? await ownedProject(db, accountId, input.projectId) : found.project_id
    await db.query(
      'UPDATE discovery SET title = $2, starts_at = $3, planned_minutes = $4, venue = $5, project_id = $6 WHERE id = $1',
      [id, title, startsAt, minutes, venue, projectId])
    // Only which fields changed: a place of a call can be a link that lets anyone in.
    const changed = ['title', 'startsAt', 'minutes', 'venue', 'projectId'].filter(has)
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id, action: 'change', detail: { changed } })
    return { id }
  })
}

/**
 * A call leaves every list and its words are erased. The row stays, so that a work item made from the call keeps its origin
 * and what the readings cost stays in the spending. The recording itself is on a computer: that computer finds out when it
 * next reports the recording, and erases it.
 */
export async function removeSpace (pool, accountId, id) {
  return transaction(pool, async db => {
    await space(db, accountId, id, true)
    const { rows: [{ live }] } = await db.query(
      `SELECT count(*)::int AS live FROM recording WHERE discovery_id = $1 AND state = 'recording'`, [id])
    if (live) throw new HttpError(409, 'A recording of this call is still going. Stop it first')
    const sources = 'SELECT id FROM source WHERE discovery_id = $1'
    await db.query(`UPDATE analysis SET state = 'failed', note = 'The call was deleted' WHERE source_id IN (${sources}) AND state IN ('queued','running')`, [id])
    await db.query(`DELETE FROM passage WHERE source_id IN (${sources})`, [id])
    await db.query('DELETE FROM live_segment WHERE recording_id IN (SELECT id FROM recording WHERE discovery_id = $1)', [id])
    // What the assistant made for the call goes with it, and every link to it.
    await db.query('DELETE FROM call_file WHERE discovery_id = $1', [id])
    await db.query('UPDATE source SET revoked_at = coalesce(revoked_at, now()) WHERE discovery_id = $1', [id])
    await db.query('DELETE FROM candidate WHERE discovery_id = $1 AND work_item_id IS NULL', [id])
    await db.query(`UPDATE candidate SET citations = '[]'::jsonb WHERE discovery_id = $1`, [id])
    await db.query('UPDATE discovery SET removed_at = now() WHERE id = $1', [id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id, action: 'remove' })
    return { id }
  })
}

/** An idea becomes a project: a project is made with the title (or a name) and the idea moves into it. */
export async function startProject (pool, accountId, id, input) {
  return transaction(pool, async db => {
    const found = await space(db, accountId, id, true)
    if (found.project_id) throw new HttpError(409, 'It already belongs to a project')
    const name = input?.name === undefined ? found.title.slice(0, 80) : input.name
    const { id: projectId } = await insertProject(db, accountId, { name })
    await db.query('UPDATE discovery SET project_id = $2 WHERE id = $1', [id, projectId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'discovery', id, action: 'change', detail: { changed: ['projectId'] } })
    return { id, projectId }
  })
}

export async function listSpaces (pool, accountId, projectId = null) {
  const { rows } = await pool.query(
    `SELECT d.id, d.title, d.retention_hours, d.created_at, d.project_id, d.starts_at, d.planned_minutes, d.venue,
       coalesce(d.starts_at, r.first_at, d.created_at) AS happens_at,
       (SELECT count(*)::int FROM source s WHERE s.discovery_id = d.id) AS sources,
       (SELECT count(*)::int FROM candidate c WHERE c.discovery_id = d.id AND c.status = 'proposed') AS proposed,
       r.total AS recordings, r.heard, r.live AS recording_now, r.busy AS transcribing, r.ms AS recorded_ms
     FROM discovery d
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS total,
              count(*) FILTER (WHERE state NOT IN ('failed', 'expired'))::int AS heard,
              count(*) FILTER (WHERE state = 'recording')::int AS live,
              count(*) FILTER (WHERE state IN ('queued', 'transcribing'))::int AS busy,
              coalesce(sum(duration_ms), 0)::float AS ms,
              min(created_at) AS first_at
       FROM recording WHERE discovery_id = d.id) r
     WHERE d.removed_at IS NULL AND (($2::text IS NULL AND d.account_id = $1) OR
       (d.project_id = $2 AND (d.account_id = $1 OR ${projectMembership('$2', '$1')})))
     ORDER BY happens_at DESC, d.created_at DESC`, [accountId, projectId])
  return { spaces: rows }
}

const PROPOSALS_SHOWN = 50
const PROPOSALS_READ = 200

/**
 * Lines proposed from calls that wait for a decision, newest first, with the call each came from. A line whose source was
 * withdrawn is left out (its words are gone); one whose passage changed is marked stale, as on the call page.
 */
export async function listProposals (pool, accountId, projectId) {
  const { rows } = await pool.query(
    `SELECT c.id, c.kind, c.body, c.citations, c.created_at, d.id AS discovery_id, d.title AS call, d.project_id
     FROM candidate c JOIN discovery d ON d.id = c.discovery_id
     WHERE d.account_id = $1 AND d.removed_at IS NULL AND c.status = 'proposed' AND c.work_item_id IS NULL AND ($2::text IS NULL OR d.project_id = $2)
     ORDER BY c.created_at DESC, c.seq DESC LIMIT ${PROPOSALS_READ}`, [accountId, projectId || null])
  const ids = [...new Set(rows.flatMap(row => (row.citations ?? []).map(c => c.passageId)).filter(Boolean))]
  const { rows: found } = ids.length
    ? await pool.query(
      `SELECT p.id, p.body, p.speaker, s.revoked_at IS NOT NULL AS revoked
       FROM passage p JOIN source s ON s.id = p.source_id JOIN discovery d ON d.id = s.discovery_id
       WHERE p.id = ANY($1) AND d.account_id = $2`, [ids, accountId])
    : { rows: [] }
  const passages = new Map(found.map(p => [p.id, p]))
  const judged = rows.map(row => judge({ ...row, citations: row.citations ?? [] }, passages))
    .filter(row => !row.citations.some(c => c.revoked))
  return {
    total: judged.length,
    proposals: judged.slice(0, PROPOSALS_SHOWN).map(({ citations, ...row }) => ({
      ...row, quote: row.stale ? '' : citations[0]?.quote ?? '', speaker: row.stale ? '' : citations[0]?.speaker ?? ''
    }))
  }
}

/** A citation is stale once the passage no longer reads as it did, or its source was withdrawn. */
function judge (candidate, passages) {
  const citations = candidate.citations.map(c => {
    const now = passages.get(c.passageId)
    return { ...c, changed: !now || now.body !== c.quote || now.speaker !== c.speaker, revoked: Boolean(now?.revoked) }
  })
  return { ...candidate, citations, stale: citations.some(c => c.changed || c.revoked) }
}

export async function detail (pool, accountId, spaceId) {
  const { rows: [found] } = await pool.query(
    `SELECT d.* FROM discovery d WHERE d.id = $1 AND d.removed_at IS NULL
      AND (d.account_id = $2 OR ${projectMembership('d.project_id', '$2')})`, [spaceId, accountId])
  if (!found) throw new HttpError(404, 'Unknown discovery space')
  const [sources, passages, recordings, candidates, analyses, live] = await Promise.all([
    pool.query(`SELECT id, kind, title, revision, revoked_at, recording_id, created_at FROM source
                WHERE discovery_id = $1 ORDER BY created_at`, [spaceId]),
    pool.query(`SELECT p.id, p.source_id, p.position, p.start_ms::float AS start_ms, p.end_ms::float AS end_ms, p.speaker, p.body,
                  s.revoked_at IS NOT NULL AS revoked
                FROM passage p JOIN source s ON s.id = p.source_id WHERE s.discovery_id = $1 ORDER BY p.position`, [spaceId]),
    pool.query(`SELECT r.id, r.title, r.origin, r.state, r.note, r.erasure, r.erased_at, r.deadline, r.created_at,
                  r.duration_ms::float AS duration_ms, d.name AS computer,
                  coalesce(d.last_seen_at > now() - interval '90 seconds', false) AS online
                FROM recording r JOIN device d ON d.id = r.device_id
                WHERE r.discovery_id = $1 ORDER BY r.created_at`, [spaceId]),
    pool.query(`SELECT c.id, c.kind, c.body, c.status, c.origin, c.citations, c.work_item_id, c.analysis_id, c.created_at,
                  w.number AS item_number, w.title AS item_title
                FROM candidate c LEFT JOIN work_item w ON w.id = c.work_item_id
                WHERE c.discovery_id = $1 ORDER BY c.seq`, [spaceId]),
    pool.query(`SELECT a.id, a.source_id, a.revision, a.agent, a.state, a.note, a.usage, a.cost, a.created_at, d.name AS computer, starter.started_by
                FROM analysis a JOIN source s ON s.id = a.source_id LEFT JOIN device d ON d.id = a.device_id ${analysisStarter}
                WHERE s.discovery_id = $1 ORDER BY a.created_at`, [spaceId]),
    pool.query(`SELECT l.id, l.recording_id, l.speaker, l.start_ms::float AS start_ms, l.end_ms::float AS end_ms, l.body
                FROM live_segment l JOIN recording r ON r.id = l.recording_id
                WHERE r.discovery_id = $1 AND r.state = 'recording' ORDER BY l.start_ms, l.id`, [spaceId])
  ])
  const byId = new Map(passages.rows.map(p => [p.id, p]))
  return {
    ...found,
    happens_at: found.starts_at ?? recordings.rows[0]?.created_at ?? found.created_at,
    sources: sources.rows.map(s => ({ ...s, passages: passages.rows.filter(p => p.source_id === s.id) })),
    recordings: recordings.rows,
    candidates: candidates.rows.map(c => judge(c, byId)),
    analyses: analyses.rows,
    live: live.rows
  }
}

async function addPassages (db, sourceId, passages) {
  let position = 0
  for (const p of passages) {
    await db.query(
      `INSERT INTO passage (id, source_id, position, start_ms, end_ms, speaker, body) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [newId('pass'), sourceId, ++position, p.startMs ?? null, p.endMs ?? null, p.speaker ?? '', p.body])
  }
}

export async function addNote (pool, accountId, spaceId, input) {
  const title = required(input?.title, 'Title', 200)
  const paragraphs = required(input?.body, 'Text', 100000).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  return transaction(pool, async db => {
    await space(db, accountId, spaceId)
    const id = newId('src')
    await db.query(`INSERT INTO source (id, discovery_id, kind, title, author_account) VALUES ($1,$2,'note',$3,$4)`,
      [id, spaceId, title, accountId])
    await addPassages(db, id, paragraphs.map(body => ({ body })))
    await record(db, { owner: accountId, by: person(accountId), subject: 'source', id, action: 'create', detail: { discoveryId: spaceId } })
    return { id }
  })
}

async function ownedSource (db, accountId, sourceId) {
  const { rows: [source] } = await db.query(
    `SELECT s.* FROM source s JOIN discovery d ON d.id = s.discovery_id WHERE s.id = $1 AND d.account_id = $2 AND d.removed_at IS NULL FOR UPDATE OF s`,
    [sourceId, accountId])
  if (!source) throw new HttpError(404, 'Unknown source')
  return source
}

/** Correct what was heard or who said it. The source gets a new revision. */
export async function correct (pool, accountId, passageId, input) {
  return transaction(pool, async db => {
    const { rows: [passage] } = await db.query('SELECT * FROM passage WHERE id = $1', [passageId])
    if (!passage) throw new HttpError(404, 'Unknown passage')
    await ownedSource(db, accountId, passage.source_id)
    const body = input?.body === undefined ? passage.body : required(input.body, 'Text', 10000)
    const speaker = input?.speaker === undefined ? passage.speaker : clip(input.speaker, 100)
    if (body === passage.body && speaker === passage.speaker) return { id: passageId }
    await db.query('UPDATE passage SET body = $2, speaker = $3, edited_account = $4 WHERE id = $1', [passageId, body, speaker, accountId])
    await db.query('UPDATE source SET revision = revision + 1 WHERE id = $1', [passage.source_id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'source', id: passage.source_id, action: 'passage_edit', detail: { passageId } })
    return { id: passageId }
  })
}

export async function revoke (pool, accountId, sourceId) {
  return transaction(pool, async db => {
    await ownedSource(db, accountId, sourceId)
    await db.query('UPDATE source SET revoked_at = coalesce(revoked_at, now()) WHERE id = $1', [sourceId])
    await db.query(`UPDATE analysis SET state = 'failed', note = 'The source was withdrawn' WHERE source_id = $1 AND state IN ('queued','running')`, [sourceId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'source', id: sourceId, action: 'revoke' })
    return { id: sourceId }
  })
}

const quote = passage => ({ passageId: passage.id, sourceId: passage.source_id, position: passage.position,
  startMs: passage.start_ms === null ? null : Number(passage.start_ms), speaker: passage.speaker, quote: passage.body })

/** What the owner writes down themselves, with the passages it rests on. */
export async function addCandidate (pool, accountId, spaceId, input) {
  const kind = KINDS.includes(input?.kind) ? input.kind : 'requirement'
  const body = required(input?.body, 'Text', 2000)
  const ids = Array.isArray(input?.passages) ? input.passages.slice(0, 20).map(String) : []
  return transaction(pool, async db => {
    await space(db, accountId, spaceId)
    const { rows } = await db.query(
      `SELECT p.* FROM passage p JOIN source s ON s.id = p.source_id
       WHERE p.id = ANY($1) AND s.discovery_id = $2 AND s.revoked_at IS NULL`, [ids, spaceId])
    if (rows.length !== new Set(ids).size) throw new HttpError(400, 'A cited passage is not in this space')
    const id = newId('cand')
    await db.query(`INSERT INTO candidate (id, discovery_id, kind, body, origin, citations, author_account) VALUES ($1,$2,$3,$4,'owner',$5,$6)`,
      [id, spaceId, kind, body, JSON.stringify(rows.map(quote)), accountId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'candidate', id, action: 'create', detail: { discoveryId: spaceId, kind } })
    return { id }
  })
}

/** Only the owner decides what a proposal becomes. */
export async function decide (pool, accountId, candidateId, input) {
  return transaction(pool, async db => {
    const { rows: [candidate] } = await db.query(
      `SELECT c.* FROM candidate c JOIN discovery d ON d.id = c.discovery_id WHERE c.id = $1 AND d.account_id = $2 AND d.removed_at IS NULL FOR UPDATE OF c`,
      [candidateId, accountId])
    if (!candidate) throw new HttpError(404, 'Unknown proposal')
    if (candidate.work_item_id) throw new HttpError(409, 'It is already part of a work item')
    const status = input?.status ?? candidate.status
    if (!STATUSES.includes(status)) throw new HttpError(400, `Status is one of: ${STATUSES.join(', ')}`)
    const body = input?.body === undefined ? candidate.body : required(input.body, 'Text', 2000)
    await db.query('UPDATE candidate SET status = $2, body = $3, updated_at = now() WHERE id = $1', [candidateId, status, body])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'candidate', id: candidateId, action: 'decide',
      detail: { status, ...(body !== candidate.body ? { edited: true } : {}) }
    })
    return { id: candidateId, status }
  })
}

/**
 * Turn approved proposals into one work item of a chosen folder. Requirements become acceptance
 * criteria, decisions and questions become notes. Nothing else of the space goes with them.
 */
export async function promote (pool, accountId, spaceId, input) {
  const title = required(input?.title, 'Title', 200)
  const kind = input?.kind === 'bug' ? 'bug' : 'feature'
  const ids = Array.isArray(input?.candidates) ? [...new Set(input.candidates.map(String))] : []
  if (!ids.length) throw new HttpError(400, 'Choose at least one approved proposal')
  return transaction(pool, async db => {
    await space(db, accountId, spaceId, true)
    const { rows } = await db.query(
      'SELECT * FROM candidate WHERE id = ANY($1) AND discovery_id = $2 ORDER BY seq FOR UPDATE', [ids, spaceId])
    if (rows.length !== ids.length || rows.some(c => c.status !== 'approved' || c.work_item_id)) {
      throw new HttpError(409, 'Only approved proposals that are not in a work item yet can be promoted')
    }
    const id = newId('item')
    const inserted = await db.query(
      `INSERT INTO work_item (id, account_id, repository_id, kind, title, description, author_account)
       SELECT $1, $2, r.id, $4, $5, '', $2 FROM repository r JOIN device d ON d.id = r.device_id
       WHERE (r.id = $3 OR r.project_repository_id = $3) AND d.account_id = $2
         AND r.removed_at IS NULL AND d.revoked_at IS NULL
       ORDER BY r.id LIMIT 1`,
      [id, accountId, String(input?.repositoryId ?? ''), kind, title])
    if (!inserted.rowCount) throw new HttpError(400, 'The repository is not permitted')
    let position = 0
    for (const candidate of rows) {
      if (candidate.kind === 'requirement') {
        await db.query('INSERT INTO criterion (id, work_item_id, position, body, author_account) VALUES ($1,$2,$3,$4,$5)',
          [newId('crit'), id, ++position, candidate.body, candidate.origin === 'agent' ? null : (candidate.author_account ?? accountId)])
      } else {
        const noteKind = candidate.kind === 'decision' ? 'decision' : 'question'
        // Keep the original author: an agent-proposed note has no person author; the promoter is recorded in activity.
        const author = candidate.origin === 'agent' ? null : (candidate.author_account ?? accountId)
        await db.query('INSERT INTO work_note (id, work_item_id, kind, body, author_account) VALUES ($1,$2,$3,$4,$5)',
          [newId('note'), id, noteKind, candidate.body, author])
      }
      await db.query('UPDATE candidate SET work_item_id = $2, updated_at = now() WHERE id = $1', [candidate.id, id])
      await record(db, { owner: accountId, by: person(accountId), subject: 'candidate', id: candidate.id, action: 'promote', detail: { itemId: id } })
    }
    await record(db, { owner: accountId, by: person(accountId), subject: 'item', id, action: 'create', detail: { discoveryId: spaceId, candidates: ids.length } })
    return { id }
  })
}

/** For a work item: what came from a discovery space, and the passages behind each line. */
export async function originOf (pool, itemId, accountId) {
  const { rows } = await pool.query(
    `SELECT c.id, c.kind, c.body, c.citations, c.discovery_id, d.title AS space FROM candidate c
     JOIN discovery d ON d.id = c.discovery_id WHERE c.work_item_id = $1
       AND (d.account_id = $2 OR ${projectMembership('d.project_id', '$2')})
     ORDER BY c.seq`, [itemId, accountId])
  return rows
}

/** Ask for a reading of one revision. Asking again returns the same one and costs nothing. */
export async function requestAnalysis (pool, accountId, sourceId, input) {
  const agent = String(input?.agent ?? '')
  if (!AGENTS.includes(agent)) throw new HttpError(400, 'Choose an agent')
  return transaction(pool, async db => {
    const source = await ownedSource(db, accountId, sourceId)
    if (source.revoked_at) throw new HttpError(409, 'The source was withdrawn')
    const { rows: [device] } = await db.query(
      'SELECT id FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL', [String(input?.deviceId ?? ''), accountId])
    if (!device) throw new HttpError(400, 'Choose a paired computer')
    const { rows: [known] } = await db.query('SELECT id, state FROM analysis WHERE source_id = $1 AND revision = $2',
      [sourceId, source.revision])
    if (known && known.state !== 'failed') return { id: known.id, state: known.state, existing: true }
    if (known) {
      await db.query(`UPDATE analysis SET state = 'queued', note = '', agent = $2, device_id = $3, claimed_at = NULL WHERE id = $1`,
        [known.id, agent, device.id])
      await record(db, { owner: accountId, by: person(accountId), subject: 'source', id: sourceId, action: 'analysis_request', detail: { analysisId: known.id, agent, deviceId: device.id } })
      return { id: known.id, state: 'queued' }
    }
    const id = newId('ana')
    await db.query('INSERT INTO analysis (id, source_id, revision, agent, device_id) VALUES ($1,$2,$3,$4,$5)',
      [id, sourceId, source.revision, agent, device.id])
    await record(db, { owner: accountId, by: person(accountId), subject: 'source', id: sourceId, action: 'analysis_request', detail: { analysisId: id, agent, deviceId: device.id } })
    return { id, state: 'queued' }
  })
}

// --- What a paired computer may do. Its account is that of the pairing. ---

async function accountOf (db, deviceId) {
  const { rows: [device] } = await db.query('SELECT account_id FROM device WHERE id = $1', [deviceId])
  return device.account_id
}

export async function deviceSpaces (pool, deviceId) {
  const { rows } = await pool.query(
    'SELECT id, title, retention_hours FROM discovery WHERE account_id = $1 AND removed_at IS NULL ORDER BY created_at DESC', [await accountOf(pool, deviceId)])
  return { spaces: rows.map(({ id, title, retention_hours: hours }) => ({ id, title, retentionHours: hours })) }
}

/** The state of a recording as its computer last saw it. The deadline is set once. */
export async function reportRecording (pool, deviceId, input) {
  const id = String(input?.id ?? '')
  if (!/^rec_[\w-]{8,60}$/.test(id) || !RECORDING_STATES.includes(input?.state) || !ORIGINS.includes(input?.origin) ||
      !['pending', 'verified', 'failed'].includes(input?.erasure) || Number.isNaN(Date.parse(input?.deadline))) {
    throw new HttpError(400, 'Not a recording report')
  }
  return transaction(pool, async db => {
    const { rows: [device] } = await db.query('SELECT account_id, revoked_at FROM device WHERE id = $1 FOR SHARE', [deviceId])
    if (!device || device.revoked_at) throw new HttpError(403, 'This device has been revoked')
    const accountId = device.account_id
    await space(db, accountId, String(input.spaceId ?? ''))
    const done = await db.query(
      `INSERT INTO recording (id, account_id, device_id, discovery_id, title, origin, state, note, erasure, erased_at, deadline, duration_ms)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $9 = 'verified' THEN now() END, $10, $11)
       ON CONFLICT (id) DO UPDATE SET state = excluded.state, note = excluded.note, erasure = excluded.erasure,
         erased_at = coalesce(recording.erased_at, excluded.erased_at),
         duration_ms = coalesce(excluded.duration_ms, recording.duration_ms)
       WHERE recording.device_id = excluded.device_id`,
      [id, accountId, deviceId, input.spaceId, clip(input.title, 200) || 'Recording', input.origin, input.state,
        clip(input.note, 500), input.erasure, new Date(input.deadline),
        Number.isFinite(input.durationMs) ? Math.round(input.durationMs) : null])
    if (!done.rowCount) {
      const { rows: [existing] } = await db.query('SELECT account_id FROM recording WHERE id = $1', [id])
      // Own-account cross-device conflict stays 409; another account's id answers 404 so existence is never revealed.
      if (existing?.account_id === accountId) throw new HttpError(409, 'This recording belongs to another computer')
      throw new HttpError(404, 'Unknown recording')
    }
    // Once a recording is no longer running, the words heard live are not kept: the transcript replaces them.
    if (input.state !== 'recording') await db.query('DELETE FROM live_segment WHERE recording_id = $1', [id])
    return { id }
  })
}

const LIVE_LIMIT = 2000

/** Words of a call that is still being recorded. The computer sends what it has heard of each piece of sound. */
export async function storeLive (pool, deviceId, recordingId, input) {
  const segments = (Array.isArray(input?.segments) ? input.segments : []).slice(0, 100).map(s => ({
    startMs: Number.isFinite(s?.startMs) ? Math.round(s.startMs) : null,
    endMs: Number.isFinite(s?.endMs) ? Math.round(s.endMs) : null,
    speaker: clip(s?.speaker, 100),
    body: clip(s?.text, 2000)
  })).filter(s => s.body)
  const { rows: [recording] } = await pool.query(
    `SELECT r.id, r.state FROM recording r JOIN discovery d ON d.id = r.discovery_id
     WHERE r.id = $1 AND r.device_id = $2 AND d.removed_at IS NULL`, [recordingId, deviceId])
  if (!recording) throw new HttpError(404, 'Unknown recording')
  if (recording.state !== 'recording' || !segments.length) return { stored: 0 }
  await pool.query(
    `INSERT INTO live_segment (recording_id, speaker, start_ms, end_ms, body)
     SELECT $1, speaker, start_ms, end_ms, body FROM unnest($2::text[], $3::bigint[], $4::bigint[], $5::text[]) AS t (speaker, start_ms, end_ms, body)`,
    [recordingId, segments.map(s => s.speaker), segments.map(s => s.startMs), segments.map(s => s.endMs), segments.map(s => s.body)])
  // A call that goes on for hours does not grow without end: the oldest words go first.
  await pool.query(
    `DELETE FROM live_segment WHERE recording_id = $1 AND id NOT IN
       (SELECT id FROM live_segment WHERE recording_id = $1 ORDER BY id DESC LIMIT ${LIVE_LIMIT})`, [recordingId])
  return { stored: segments.length }
}

/** Store a transcript once. The computer deletes the recording only after this answers. */
export async function storeTranscript (pool, deviceId, recordingId, input) {
  const segments = (Array.isArray(input?.segments) ? input.segments : []).slice(0, 20000).map(s => ({
    startMs: Number.isFinite(s?.startMs) ? Math.round(s.startMs) : null,
    endMs: Number.isFinite(s?.endMs) ? Math.round(s.endMs) : null,
    speaker: clip(s?.speaker, 100),
    body: clip(s?.text, 10000)
  })).filter(s => s.body)
  if (!segments.length) throw new HttpError(400, 'The transcript is empty')
  return transaction(pool, async db => {
    const { rows: [recording] } = await db.query(
      `SELECT r.* FROM recording r JOIN discovery d ON d.id = r.discovery_id
       WHERE r.id = $1 AND r.device_id = $2 AND d.removed_at IS NULL FOR UPDATE OF r`, [recordingId, deviceId])
    if (!recording) throw new HttpError(404, 'Unknown recording')
    await db.query('DELETE FROM live_segment WHERE recording_id = $1', [recordingId])
    const { rows: [known] } = await db.query('SELECT id FROM source WHERE recording_id = $1', [recordingId])
    if (known) return { sourceId: known.id }
    const id = newId('src')
    await db.query(`INSERT INTO source (id, discovery_id, recording_id, kind, title) VALUES ($1,$2,$3,'transcript',$4)`,
      [id, recording.discovery_id, recordingId, recording.title])
    await addPassages(db, id, segments)
    return { sourceId: id }
  })
}

/** Hand one waiting reading to its computer, with what has not been withdrawn. */
export async function claimAnalysis (pool, deviceId) {
  return transaction(pool, async db => {
    await db.query(
      `UPDATE analysis SET state = 'failed', note = 'The reading was cut off. Ask again' WHERE device_id = $1
       AND state = 'running' AND claimed_at < now() - make_interval(mins => $2)`, [deviceId, ANALYSIS_MINUTES])
    const { rows: [next] } = await db.query(
      `SELECT a.id, a.agent, a.revision, s.id AS source_id, s.title, s.revision AS current FROM analysis a
       JOIN source s ON s.id = a.source_id
       WHERE a.device_id = $1 AND a.state = 'queued' AND s.revoked_at IS NULL
       ORDER BY a.created_at LIMIT 1 FOR UPDATE OF a SKIP LOCKED`, [deviceId])
    if (!next) return { analysis: null }
    if (next.current !== next.revision) {
      await db.query(`UPDATE analysis SET state = 'failed', note = 'The source changed before it was read. Ask again' WHERE id = $1`, [next.id])
      return { analysis: null }
    }
    await db.query(`UPDATE analysis SET state = 'running', claimed_at = now() WHERE id = $1`, [next.id])
    const { rows: passages } = await db.query(
      `SELECT position AS n, speaker, start_ms::float AS "startMs", body AS text FROM passage WHERE source_id = $1 ORDER BY position`,
      [next.source_id])
    return { analysis: { id: next.id, agent: next.agent, title: next.title, passages } }
  })
}

/** Record what the agent proposed. A line that cites nothing real is dropped. */
export async function finishAnalysis (pool, deviceId, analysisId, input) {
  return transaction(pool, async db => {
    const { rows: [analysis] } = await db.query(
      `SELECT a.*, s.discovery_id, d.account_id FROM analysis a JOIN source s ON s.id = a.source_id
       JOIN discovery d ON d.id = s.discovery_id WHERE a.id = $1 AND a.device_id = $2 FOR UPDATE OF a`,
      [analysisId, deviceId])
    if (!analysis) throw new HttpError(404, 'Unknown analysis')
    // A replayed or late report adds neither proposals nor usage.
    if (analysis.state !== 'running') return { state: analysis.state }
    const usage = input?.usage && typeof input.usage === 'object' ? input.usage : null
    const cost = usage ? await price(db, analysis.account_id, usage, analysis.created_at) : null
    const state = input?.state === 'done' ? 'done' : 'failed'
    let kept = 0
    if (state === 'done') {
      const { rows: passages } = await db.query(
        'SELECT *, start_ms::float AS start_ms FROM passage WHERE source_id = $1', [analysis.source_id])
      const byPosition = new Map(passages.map(p => [p.position, p]))
      for (const finding of (Array.isArray(input.findings) ? input.findings : []).slice(0, 100)) {
        const cited = [...new Set(Array.isArray(finding?.passages) ? finding.passages : [])]
          .map(n => byPosition.get(n)).filter(Boolean).slice(0, 20)
        const body = clip(finding?.text, 2000)
        if (!KINDS.includes(finding?.kind) || !body || !cited.length) continue
        // A contradiction needs both sides.
        if (finding.kind === 'contradiction' && cited.length < 2) continue
        await db.query(
          `INSERT INTO candidate (id, discovery_id, analysis_id, kind, body, origin, citations) VALUES ($1,$2,$3,$4,$5,'agent',$6)`,
          [newId('cand'), analysis.discovery_id, analysisId, finding.kind, body, JSON.stringify(cited.map(quote))])
        kept += 1
      }
    }
    await db.query('UPDATE analysis SET state = $2, note = $3, usage = $4, cost = $5 WHERE id = $1',
      [analysisId, state, clip(input?.note, 500) || (state === 'done' ? `${kept} proposals` : 'The reading failed'),
        usage ? JSON.stringify(usage) : null, cost ? JSON.stringify(cost) : null])
    return { state, proposals: kept }
  })
}
