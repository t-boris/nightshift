// Project and task Discussions (Wave 1 Step 6):
// Scoped threads, immutable messages, recorded decisions & open questions (kept separate from Git publication),
// and atomic idempotent conversion of a message into a linked work item with backlinks.
// Adapted from MarkView Discussion.swift and DiscussionsHost.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
import { newId } from '../shared/protocol.mjs'
import { projectMembership } from './access.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { projectForMember } from './project-members.mjs'

const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}
const optional = (value, max) => value === undefined || value === null || value === '' ? null : String(value).trim().slice(0, max)

async function assertItemInProject (db, projectId, workItemId) {
  if (!workItemId) return null
  const { rows: [item] } = await db.query(
    `SELECT w.id, w.number, w.title, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id
     FROM work_item w JOIN repository r ON r.id = w.repository_id
     LEFT JOIN project_repository p ON p.id = w.project_repository_id
     WHERE w.id = $1`, [workItemId])
  if (!item || item.project_id !== projectId) throw new HttpError(404, 'Unknown work item')
  return item
}

/** List discussions for a project (optionally filtered to one work item). */
export async function listThreads (pool, accountId, projectId, { workItemId } = {}) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const { rows } = await pool.query(
    `SELECT t.id, t.project_id, t.work_item_id, t.title, t.scope, t.created_by, t.created_at, t.updated_at,
            (SELECT name FROM account WHERE id = t.created_by) AS author_name,
            w.number AS item_number, w.title AS item_title,
            (SELECT count(*)::int FROM discussion_message m WHERE m.thread_id = t.id) AS message_count,
            (SELECT count(*)::int FROM discussion_item di WHERE di.thread_id = t.id AND di.kind = 'decision') AS decision_count,
            (SELECT count(*)::int FROM discussion_item di WHERE di.thread_id = t.id AND di.kind = 'question' AND di.status = 'open') AS open_questions
     FROM discussion_thread t
     LEFT JOIN work_item w ON w.id = t.work_item_id
     WHERE t.project_id = $1 AND ($2::text IS NULL OR t.work_item_id = $2)
     ORDER BY t.updated_at DESC, t.created_at DESC LIMIT 100`,
    [projectId, workItemId || null])
  return {
    projectId,
    threads: rows.map(r => ({
      id: r.id, projectId: r.project_id, workItemId: r.work_item_id,
      itemNumber: r.item_number ? Number(r.item_number) : null, itemTitle: r.item_title ?? null,
      title: r.title, scope: r.scope, authorName: r.author_name,
      messageCount: r.message_count, decisionCount: r.decision_count, openQuestions: r.open_questions,
      createdAt: r.created_at, updatedAt: r.updated_at
    }))
  }
}

/** Create a discussion thread in a project (optionally anchored to a work item) with an optional opening message. */
export async function createThread (pool, accountId, projectId, input = {}) {
  const title = text(input.title, 'Title', 180)
  const scope = optional(input.scope, 160) || (input.workItemId ? 'work_item' : 'project')
  const openingBody = optional(input.body, 10000)
  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const item = await assertItemInProject(db, projectId, input.workItemId)
    const id = newId('dth')
    await db.query(
      `INSERT INTO discussion_thread (id, project_id, work_item_id, title, scope, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, projectId, item?.id ?? null, title, scope, accountId])
    let messageId = null
    if (openingBody) {
      messageId = newId('dmsg')
      await db.query(
        `INSERT INTO discussion_message (id, thread_id, project_id, author_account_id, body)
         VALUES ($1,$2,$3,$4,$5)`,
        [messageId, id, projectId, accountId, openingBody])
    }
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'create_discussion', detail: { threadId: id, workItemId: item?.id ?? null, title }
    })
    return { id, projectId, workItemId: item?.id ?? null, messageId }
  })
}

/** Read one discussion thread with all immutable messages and recorded decisions/questions. */
export async function getThread (pool, accountId, threadId) {
  const { rows: [thread] } = await pool.query(
    `SELECT t.*, (SELECT name FROM account WHERE id = t.created_by) AS author_name,
            w.number AS item_number, w.title AS item_title, w.state AS item_state
     FROM discussion_thread t
     LEFT JOIN work_item w ON w.id = t.work_item_id
     WHERE t.id = $1 AND ${projectMembership('t.project_id', '$2')}`,
    [threadId, accountId])
  if (!thread) throw new HttpError(404, 'Unknown discussion')

  const [messages, items] = await Promise.all([
    pool.query(
      `SELECT m.id, m.thread_id, m.author_account_id, m.body, m.converted_work_item_id, m.created_at,
              (SELECT name FROM account WHERE id = m.author_account_id) AS author_name,
              w.number AS converted_number, w.title AS converted_title, w.state AS converted_state
       FROM discussion_message m
       LEFT JOIN work_item w ON w.id = m.converted_work_item_id
       WHERE m.thread_id = $1 ORDER BY m.created_at ASC, m.id ASC`, [threadId]),
    pool.query(
      `SELECT i.id, i.thread_id, i.message_id, i.kind, i.status, i.body, i.resolution,
              i.author_account_id, i.resolved_by, i.resolved_at, i.created_at,
              (SELECT name FROM account WHERE id = i.author_account_id) AS author_name,
              (SELECT name FROM account WHERE id = i.resolved_by) AS resolver_name
       FROM discussion_item i WHERE i.thread_id = $1 ORDER BY i.created_at ASC, i.id ASC`, [threadId])
  ])

  return {
    id: thread.id,
    projectId: thread.project_id,
    workItemId: thread.work_item_id,
    item: thread.work_item_id ? { id: thread.work_item_id, number: Number(thread.item_number), title: thread.item_title, state: thread.item_state } : null,
    title: thread.title,
    scope: thread.scope,
    authorName: thread.author_name,
    createdAt: thread.created_at,
    updatedAt: thread.updated_at,
    messages: messages.rows.map(m => ({
      id: m.id, threadId: m.thread_id, authorAccountId: m.author_account_id, authorName: m.author_name,
      body: m.body, createdAt: m.created_at,
      convertedWorkItem: m.converted_work_item_id
        ? { id: m.converted_work_item_id, number: Number(m.converted_number), title: m.converted_title, state: m.converted_state }
        : null
    })),
    items: items.rows.map(i => ({
      id: i.id, threadId: i.thread_id, messageId: i.message_id, kind: i.kind, status: i.status,
      body: i.body, resolution: i.resolution, authorName: i.author_name,
      resolverName: i.resolver_name, resolvedAt: i.resolved_at, createdAt: i.created_at
    }))
  }
}

/** Post an immutable message to a discussion thread. */
export async function postMessage (pool, accountId, threadId, input = {}) {
  const body = text(input.body, 'Message', 10000)
  return transaction(pool, async db => {
    const { rows: [thread] } = await db.query(
      `SELECT id, project_id FROM discussion_thread WHERE id = $1 AND ${projectMembership('project_id', '$2')}`,
      [threadId, accountId])
    if (!thread) throw new HttpError(404, 'Unknown discussion')
    const id = newId('dmsg')
    await db.query(
      `INSERT INTO discussion_message (id, thread_id, project_id, author_account_id, body)
       VALUES ($1,$2,$3,$4,$5)`, [id, thread.id, thread.project_id, accountId, body])
    await db.query('UPDATE discussion_thread SET updated_at = now() WHERE id = $1', [thread.id])
    return { id, threadId: thread.id, projectId: thread.project_id }
  })
}

/** Record a decision, open question, or rejected option inside a discussion thread (no Git side effect). */
export async function addItem (pool, accountId, threadId, input = {}) {
  const kind = ['decision', 'question', 'rejected'].includes(input.kind) ? input.kind : 'decision'
  const body = text(input.body, 'Text', 4000)
  const resolution = optional(input.resolution, 4000)
  const status = input.status === 'resolved' || (kind === 'decision' && input.resolved === true) ? 'resolved' : 'open'
  return transaction(pool, async db => {
    const { rows: [thread] } = await db.query(
      `SELECT id, project_id FROM discussion_thread WHERE id = $1 AND ${projectMembership('project_id', '$2')}`,
      [threadId, accountId])
    if (!thread) throw new HttpError(404, 'Unknown discussion')
    let messageId = null
    if (input.messageId) {
      const { rows: [msg] } = await db.query(
        'SELECT id FROM discussion_message WHERE id = $1 AND thread_id = $2', [input.messageId, thread.id])
      if (!msg) throw new HttpError(404, 'Unknown discussion message')
      messageId = msg.id
    }
    const id = newId('ditm')
    await db.query(
      `INSERT INTO discussion_item (id, thread_id, project_id, message_id, kind, status, body, resolution, author_account_id, resolved_by, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, thread.id, thread.project_id, messageId, kind, status, body, resolution, accountId,
        status === 'resolved' ? accountId : null, status === 'resolved' ? new Date() : null])
    await db.query('UPDATE discussion_thread SET updated_at = now() WHERE id = $1', [thread.id])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: thread.project_id,
      action: 'record_discussion_item', detail: { threadId: thread.id, itemId: id, kind, status }
    })
    return { id, threadId: thread.id, kind, status }
  })
}

/** Resolve (or reopen) a discussion decision or question (keeps explicit Git publication separate). */
export async function updateItem (pool, accountId, itemId, input = {}) {
  const status = input.status === 'open' ? 'open' : 'resolved'
  const resolution = optional(input.resolution, 4000)
  return transaction(pool, async db => {
    const { rows: [item] } = await db.query(
      `SELECT * FROM discussion_item WHERE id = $1 AND ${projectMembership('project_id', '$2')} FOR UPDATE`,
      [itemId, accountId])
    if (!item) throw new HttpError(404, 'Unknown discussion item')
    if (item.kind === 'question' && status === 'resolved' && !resolution && !item.resolution) {
      throw new HttpError(400, 'An answer is required to resolve an open question.')
    }
    await db.query(
      `UPDATE discussion_item
       SET status = $2, resolution = coalesce($3, resolution),
           resolved_by = CASE WHEN $2 = 'resolved' THEN $4 ELSE NULL END,
           resolved_at = CASE WHEN $2 = 'resolved' THEN now() ELSE NULL END
       WHERE id = $1`,
      [item.id, status, resolution, accountId])
    await db.query('UPDATE discussion_thread SET updated_at = now() WHERE id = $1', [item.thread_id])
    return { id: item.id, status, resolution: resolution ?? item.resolution }
  })
}

/**
 * Convert an immutable discussion message into a linked work item with a backlink.
 * Strictly idempotent under concurrent/repeated calls (returns ONE work item per project/message pair).
 */
export async function convertMessageToWorkItem (pool, accountId, messageId, input = {}) {
  const kind = input.kind === 'bug' ? 'bug' : 'feature'
  return transaction(pool, async db => {
    const { rows: [msg] } = await db.query(
      `SELECT m.*, t.title AS thread_title
       FROM discussion_message m JOIN discussion_thread t ON t.id = m.thread_id
       WHERE m.id = $1 AND ${projectMembership('m.project_id', '$2')} FOR UPDATE OF m`,
      [messageId, accountId])
    if (!msg) throw new HttpError(404, 'Unknown discussion message')
    if (msg.converted_work_item_id) {
      const { rows: [existing] } = await db.query('SELECT id, number, title, state FROM work_item WHERE id = $1', [msg.converted_work_item_id])
      if (existing) {
        return {
          id: existing.id, number: Number(existing.number), title: existing.title, state: existing.state,
          existing: true, threadId: msg.thread_id, messageId: msg.id
        }
      }
    }
    const { rows: [repo] } = await db.query(
      `SELECT r.id AS local_id, pr.id AS project_repo_id
       FROM project_repository pr
       JOIN repository r ON r.project_repository_id = pr.id
       JOIN device d ON d.id = r.device_id
       WHERE pr.project_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND ($2::text IS NULL OR pr.id = $2 OR r.id = $2)
       ORDER BY (d.account_id = $3) DESC, r.id LIMIT 1`,
      [msg.project_id, input.repositoryId || null, accountId])
    if (!repo) throw new HttpError(409, 'Bind an active Git repository to this project before creating a work item from a discussion.')

    const firstLine = msg.body.split('\n')[0].trim()
    const title = (optional(input.title, 200) || firstLine || `From discussion: ${msg.thread_title}`).slice(0, 200)
    const description = `${msg.body}\n\n---\nSource discussion: "${msg.thread_title}" (thread ${msg.thread_id}, message ${msg.id})`.slice(0, 20000)
    const workItemId = newId('item')
    const { rows: [created] } = await db.query(
      `INSERT INTO work_item (
         id, account_id, repository_id, project_repository_id, kind, title, description,
         source_discussion_message_id, author_account
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$2) RETURNING number`,
      [workItemId, accountId, repo.local_id, repo.project_repo_id, kind, title, description, msg.id])
    await db.query(
      `INSERT INTO criterion (id, work_item_id, position, body, author_account)
       VALUES ($1,$2,1,$3,$4)`,
      [newId('crit'), workItemId, `Deliver outcome agreed in discussion "${msg.thread_title}"`, accountId])
    await db.query('UPDATE discussion_message SET converted_work_item_id = $2 WHERE id = $1', [msg.id, workItemId])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'item', id: workItemId,
      action: 'create_from_discussion', detail: { threadId: msg.thread_id, messageId: msg.id, projectId: msg.project_id }
    })
    return {
      id: workItemId, number: Number(created.number), title, state: 'draft',
      existing: false, threadId: msg.thread_id, messageId: msg.id
    }
  })
}
