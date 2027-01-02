// Work items: criteria, notes, evidence, GitHub issue import (F38) and the gated lifecycle (F35, F52, F62, F63).
import { newId } from '../shared/protocol.mjs'
import { projectMembership } from './access.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import * as github from './github.mjs'
import { projectForMember } from './project-members.mjs'
import { insertTask } from './tasks.mjs'

const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}
const optional = (value, name, max) => value === undefined || value === null || value === '' ? null : text(value, name, max)

async function owned (db, accountId, itemId, lock = false) {
  const { rows: [item] } = await db.query(
    `SELECT * FROM work_item WHERE id = $1 AND account_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [itemId, accountId])
  if (!item) throw new HttpError(404, 'Unknown work item')
  return item
}

async function addCriterion (db, itemId, input, accountId = null) {
  const body = text(input?.body, 'Criterion', 2000)
  const command = optional(input?.checkCommand, 'Check command', 2000)
  await db.query(
    `INSERT INTO criterion (id, work_item_id, position, body, check_command, author_account)
     SELECT $1, $2::text, coalesce(max(position), 0) + 1, $3, $4, $5 FROM criterion WHERE work_item_id = $2`,
    [newId('crit'), itemId, body, command, accountId])
}

export async function createItem (pool, accountId, input) {
  const kind = input?.kind === 'bug' ? 'bug' : 'feature'
  const title = text(input?.title, 'Title', 200)
  const description = optional(input?.description, 'Description', 20000) ?? ''
  const criteria = Array.isArray(input?.criteria) ? input.criteria.slice(0, 50) : []
  return transaction(pool, async db => {
    const id = newId('item')
    const repositoryId = String(input?.repositoryId ?? '')
    const inserted = await db.query(
      `INSERT INTO work_item (id, account_id, repository_id, kind, title, description, author_account)
       SELECT $1, $2, r.id, $4, $5, $6, $2 FROM repository r JOIN device d ON d.id = r.device_id
       WHERE (r.id = $3 OR r.project_repository_id = $3) AND d.account_id = $2
         AND r.removed_at IS NULL AND d.revoked_at IS NULL
       ORDER BY r.id LIMIT 1`,
      [id, accountId, repositoryId, kind, title, description])
    if (!inserted.rowCount) throw new HttpError(400, 'The repository is not permitted')
    for (const criterion of criteria) await addCriterion(db, id, criterion, accountId)
    await record(db, { owner: accountId, by: person(accountId), subject: 'item', id, action: 'create', detail: { kind, repositoryId } })
    return { id }
  })
}

export async function editItem (pool, accountId, itemId, input) {
  return transaction(pool, async db => {
    const item = await owned(db, accountId, itemId, true)
    if (['done', 'dropped'].includes(item.state)) throw new HttpError(409, `The item is ${item.state}`)
    const changed = []
    if (input?.title !== undefined || input?.description !== undefined) {
      await db.query('UPDATE work_item SET title = $2, description = $3, updated_at = now() WHERE id = $1',
        [itemId, text(input.title ?? item.title, 'Title', 200),
          optional(input.description ?? item.description, 'Description', 20000) ?? ''])
      if (input.title !== undefined) changed.push('title')
      if (input.description !== undefined) changed.push('description')
    }
    if (input?.addCriterion) {
      await addCriterion(db, itemId, input.addCriterion, accountId)
      changed.push('addCriterion')
    }
    if (input?.removeCriterion) {
      // Evidence keeps pointing at a removed criterion, so it stays in the history.
      // A criterion that does not belong to this item (or was already removed) aborts and rolls back the whole PATCH.
      const removed = await db.query(
        'UPDATE criterion SET removed_at = now() WHERE id = $1 AND work_item_id = $2 AND removed_at IS NULL',
        [String(input.removeCriterion), itemId])
      if (!removed.rowCount) throw new HttpError(404, 'Unknown criterion')
      changed.push('removeCriterion')
    }
    if (changed.length) {
      await record(db, { owner: accountId, by: person(accountId), subject: 'item', id: itemId, action: 'change', detail: { changed } })
    }
    return {}
  })
}

/** Link a task, for example an investigation, to an item created later (F18). */
export async function linkTask (pool, accountId, itemId, taskId) {
  return transaction(pool, async db => {
    const item = await owned(db, accountId, itemId, true)
    const result = await db.query(
      `UPDATE task SET work_item_id = $1, updated_at = now()
       WHERE id = $2 AND account_id = $3 AND CASE WHEN $5::text IS NOT NULL THEN project_repository_id = $5 ELSE repository_id = $4 END AND (work_item_id IS NULL OR work_item_id = $1)`,
      [itemId, taskId, accountId, item.repository_id, item.project_repository_id])
    if (!result.rowCount) {
      throw new HttpError(409, 'The task is unknown, belongs to another folder or is linked to another item')
    }
    await record(db, { owner: accountId, by: person(accountId), subject: 'item', id: itemId, action: 'link_task', detail: { taskId } })
    return {}
  })
}

/** The revision under discussion: the newest result of a change to this item. */
const currentRevision = async (db, itemId) => (await db.query(
  `SELECT a.result->>'headCommit' AS head FROM attempt a JOIN task t ON t.id = a.task_id
   WHERE t.work_item_id = $1 AND a.mode IN ('change','refresh') AND a.result->>'headCommit' IS NOT NULL
   ORDER BY a.finished_at DESC, a.generation DESC LIMIT 1`, [itemId])).rows[0]?.head ?? null

async function criteriaWithProof (db, itemId) {
  const [{ rows: criteria }, { rows: evidence }, revision] = [
    await db.query(
      'SELECT id, position, body, check_command FROM criterion WHERE work_item_id = $1 AND removed_at IS NULL ORDER BY position',
      [itemId]),
    await db.query(
      `SELECT e.*, a.task_id FROM evidence e JOIN attempt a ON a.id = e.attempt_id
       WHERE e.work_item_id = $1 ORDER BY e.created_at, e.id`, [itemId]),
    await currentRevision(db, itemId)
  ]
  return {
    revision,
    evidence,
    criteria: criteria.map(criterion => {
      const latest = evidence.filter(e => e.criterion_id === criterion.id).at(-1)
      // Proof of an older revision says nothing about the current one.
      const proof = !latest ? 'uncovered'
        : latest.outcome === 'unavailable' ? 'blocked'
          : revision && latest.revision !== revision ? 'stale' : latest.outcome
      return { ...criterion, proof, latest: latest ?? null }
    })
  }
}

/** What still has to happen before the item may enter `state`. Empty when nothing does. */
async function gates (db, item, state) {
  const missing = []
  const from = {
    ready: ['draft'],
    implementing: ['ready', 'checking', 'review'],
    checking: ['implementing'],
    review: ['checking'],
    done: ['review'],
    dropped: ['draft', 'ready', 'implementing', 'checking', 'review'],
    draft: ['ready', 'dropped']
  }[state]
  if (!from) throw new HttpError(400, 'Unknown state')
  if (!from.includes(item.state)) return [`An item in "${item.state}" cannot move to "${state}"`]
  if (state === 'draft' || state === 'dropped') return missing
  const { criteria, revision } = await criteriaWithProof(db, item.id)
  if (!criteria.length) missing.push('At least one acceptance criterion')
  if (['checking', 'review', 'done'].includes(state) && !revision) missing.push('A finished change')
  if (['review', 'done'].includes(state)) {
    for (const c of criteria) {
      if (c.proof !== 'passed') missing.push(`Criterion ${c.position}: a passing check of the current revision (now ${c.proof})`)
    }
  }
  if (state === 'done') {
    // Every change of this item must have been reviewed at its latest revision and integrated.
    const { rows } = await db.query(
      `SELECT t.number, t.integrated_commit,
         (SELECT r.verdict = 'approved' AND r.head_commit = a.result->>'headCommit' FROM review r
          WHERE r.task_id = t.id ORDER BY r.created_at DESC LIMIT 1) AS reviewed
       FROM task t JOIN LATERAL (SELECT result FROM attempt WHERE task_id = t.id AND mode IN ('change','refresh')
          AND result->>'headCommit' IS NOT NULL ORDER BY generation DESC LIMIT 1) a ON true
       WHERE t.work_item_id = $1 AND jsonb_array_length(coalesce(a.result->'files', '[]')) > 0`, [item.id])
    if (!rows.some(t => t.integrated_commit)) missing.push('An integrated change')
    for (const t of rows) {
      if (!t.reviewed) missing.push(`Task ${t.number}: an approved review of its current revision`)
      else if (!t.integrated_commit) missing.push(`Task ${t.number}: its merge`)
    }
  }
  return missing
}

/** Move an item to a state. `actor` is the account of the person whose step moved it. */
export async function move (db, item, state, actor) {
  await db.query('UPDATE work_item SET state = $2, updated_at = now() WHERE id = $1', [item.id, state])
  await db.query('INSERT INTO work_event (work_item_id, from_state, to_state, actor_account) VALUES ($1,$2,$3,$4)',
    [item.id, item.state, state, actor ?? null])
}

/** A state changes only here, by the owner's decision, never because a command finished. */
export async function transition (pool, accountId, itemId, state) {
  return transaction(pool, async db => {
    const item = await owned(db, accountId, itemId, true)
    // Repeating a request changes nothing.
    if (item.state === state) return { state }
    const missing = await gates(db, item, state)
    if (missing.length) throw new HttpError(409, `Not yet. Missing: ${missing.join('; ')}`)
    await move(db, item, state, accountId)
    return { state }
  })
}

/**
 * The workflow attached to "implementing": start a task for the item. Repeating it with the same
 * request key returns the same task.
 */
export async function implement (pool, accountId, itemId, requestKey, input) {
  return transaction(pool, async db => {
    const item = await owned(db, accountId, itemId, true)
    const { rows: criteria } = await db.query(
      'SELECT id, position, body, check_command FROM criterion WHERE work_item_id = $1 AND removed_at IS NULL ORDER BY position',
      [itemId])
    const { rows: decisions } = await db.query(
      `SELECT body, answer FROM work_note WHERE work_item_id = $1 AND status = 'accepted' ORDER BY created_at`, [itemId])
    const instruction = [
      optional(input?.instruction, 'Instruction', 10000) ??
        `Implement the ${item.kind} "${item.title}".${item.description ? `\n\n${item.description}` : ''}`,
      `Acceptance criteria:\n${criteria.map(c => `${c.position}. ${c.body}`).join('\n')}`,
      ...(decisions.length
        ? [`Decisions already taken:\n${decisions.map(d => `- ${d.body}${d.answer ? `: ${d.answer}` : ''}`).join('\n')}`]
        : [])
    ].join('\n\n')
    const result = await insertTask(db, accountId, requestKey, {
      repositoryId: item.repository_id,
      instruction,
      testCommand: input?.testCommand,
      baseRef: input?.baseRef,
      agent: input?.agent,
      routing: input?.routing,
      settings: input?.settings,
      inheritWorkerSettings: true,
      projectRepository: item.project_repository_id,
      workItemId: itemId,
      criteria: criteria.map(c => c.id)
    })
    if (!result.existing) {
      if (item.state === 'implementing') return result
      const missing = await gates(db, item, 'implementing')
      // Throwing rolls the task back with everything else.
      if (missing.length) throw new HttpError(409, `Not yet. Missing: ${missing.join('; ')}`)
      await move(db, item, 'implementing', accountId)
    }
    return result
  })
}

/** Run one criterion's declared check on an exact revision, without an agent (F62). */
export async function runCheck (pool, accountId, itemId, requestKey, input) {
  return transaction(pool, async db => {
    const item = await owned(db, accountId, itemId, true)
    const { rows: [criterion] } = await db.query(
      'SELECT id, body, check_command FROM criterion WHERE id = $1 AND work_item_id = $2 AND removed_at IS NULL',
      [String(input?.criterionId ?? ''), itemId])
    if (!criterion) throw new HttpError(404, 'Unknown criterion')
    if (!criterion.check_command) throw new HttpError(409, 'This criterion declares no check command')
    const revision = optional(input?.revision, 'Revision', 200) ?? await currentRevision(db, itemId)
    const commit = revision && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(revision) ? revision : null
    return insertTask(db, accountId, requestKey, {
      repositoryId: item.repository_id,
      projectRepository: item.project_repository_id,
      ...(item.project_repository_id ? { routing: { computer: 'any', labels: [] } } : {}),
      requiredCommit: commit,
      instruction: `Check: ${criterion.body}`,
      testCommand: criterion.check_command,
      baseRef: revision,
      mode: 'check',
      workItemId: itemId,
      criteria: [criterion.id]
    })
  })
}

/** Turn a failed check into a bug that keeps the failure (F63). */
export async function bugFromEvidence (pool, accountId, evidenceId) {
  return transaction(pool, async db => {
    const { rows: [failure] } = await db.query(
      `SELECT e.*, w.title, w.repository_id, w.project_repository_id, a.repository_id AS attempt_repository_id,
         c.body AS criterion, a.task_id FROM evidence e
       JOIN work_item w ON w.id = e.work_item_id JOIN criterion c ON c.id = e.criterion_id
       JOIN attempt a ON a.id = e.attempt_id WHERE e.id = $1 AND w.account_id = $2 FOR UPDATE OF e`,
      [evidenceId, accountId])
    if (!failure) throw new HttpError(404, 'Unknown evidence')
    // A check that could not run says nothing about the code.
    if (failure.outcome !== 'failed') throw new HttpError(409, 'Only a failed check becomes a bug')
    const { rows: [known] } = await db.query('SELECT id FROM work_item WHERE source_evidence = $1', [evidenceId])
    if (known) return { id: known.id, existing: true }
    const { rows: [anchor] } = await db.query(
      `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.account_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND (($2::text IS NOT NULL AND r.project_repository_id = $2) OR r.id = $3)
       ORDER BY (r.id = $4) DESC NULLS LAST, (r.id = $3) DESC, r.id LIMIT 1`,
      [accountId, failure.project_repository_id, failure.repository_id, failure.attempt_repository_id])
    const id = newId('item')
    await db.query(
      `INSERT INTO work_item (id, account_id, repository_id, project_repository_id, kind, title, description, source_evidence, author_account)
       VALUES ($1,$2,$3,$4,'bug',$5,$6,$7,$2)`,
      [id, accountId, anchor?.id ?? failure.repository_id, failure.project_repository_id,
        `Failed check: ${failure.criterion}`.slice(0, 200),
        `\`${failure.command}\` exited with code ${failure.exit_code} on ${failure.revision} while checking "${failure.title}".`,
        evidenceId])
    await addCriterion(db, id, { body: failure.criterion, checkCommand: failure.command }, accountId)
    await record(db, { owner: accountId, by: person(accountId), subject: 'item', id, action: 'create', detail: { kind: 'bug', sourceEvidence: evidenceId } })
    return { id, existing: false }
  })
}

export async function addNote (pool, accountId, itemId, input) {
  const kind = ['decision', 'question', 'note'].includes(input?.kind) ? input.kind : 'note'
  const body = text(input?.body, 'Text', 10000)
  return transaction(pool, async db => {
    await owned(db, accountId, itemId)
    const id = newId('note')
    await db.query('INSERT INTO work_note (id, work_item_id, kind, body, author_account) VALUES ($1,$2,$3,$4,$5)',
      [id, itemId, kind, body, accountId])
    return { id }
  })
}

/**
 * Accept a decision, or answer a question. An accepted decision is queued for publication to Git;
 * it is saved online at once and counts as published only when a computer reports the commit (F37).
 */
export async function acceptNote (pool, accountId, noteId, input) {
  const answer = optional(input?.answer, 'Answer', 10000)
  return transaction(pool, async db => {
    const { rows: [note] } = await db.query(
      `SELECT n.*, w.repository_id, w.project_repository_id, w.number AS item_number, w.title FROM work_note n
       JOIN work_item w ON w.id = n.work_item_id WHERE n.id = $1 AND w.account_id = $2 FOR UPDATE OF n`,
      [noteId, accountId])
    if (!note) throw new HttpError(404, 'Unknown note')
    if (note.kind === 'question' && !answer && note.status === 'open') throw new HttpError(400, 'Answer is required')
    let decidedAt = note.decided_at
    if (note.status === 'open') {
      const { rows } = await db.query(
        `UPDATE work_note SET status = 'accepted', answer = $2, decided_at = now(), decided_account = $3 WHERE id = $1
         RETURNING decided_at`, [noteId, answer, accountId])
      decidedAt = rows[0].decided_at
    } else if (answer && answer !== note.answer) {
      throw new HttpError(409, 'This was already decided')
    }
    if (note.kind !== 'decision') return { syncTaskId: null }
    // Only the decision itself is published. Discussion and other notes stay online.
    const content = `# ${note.body}\n\n${note.answer ?? answer ?? ''}\n\n` +
      `Accepted on ${decidedAt.toISOString()} for NightShift item ${note.item_number}, "${note.title}".\n`
    const published = await insertTask(db, accountId, `decision-${noteId}`, {
      repositoryId: note.repository_id,
      projectRepository: note.project_repository_id,
      ...(note.project_repository_id ? { routing: { computer: 'any', labels: [] } } : {}),
      instruction: `Publish the decision: ${note.body}`.slice(0, 20000),
      mode: 'decision',
      data: { path: `docs/decisions/nightshift-${note.item_number}-${noteId.slice(-8).replace(/[^A-Za-z0-9]/g, '-')}.md`, content },
      workItemId: note.work_item_id
    })
    await db.query('UPDATE work_note SET sync_task_id = $2 WHERE id = $1', [noteId, published.id])
    return { syncTaskId: published.id }
  })
}

export async function listItems (pool, accountId, projectId = null) {
  const { rows } = await pool.query(
    `SELECT w.id, w.number, w.kind, w.title, w.state, w.repository_id, w.project_repository_id,
       w.labels, w.source_url,
       (SELECT a.name FROM account a WHERE a.id = coalesce(w.author_account, w.account_id)) AS author,
       coalesce(p.name, r.name) AS repository,
       CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id,
       CASE WHEN s.id IS NOT NULL THEN jsonb_build_object(
         'provider', s.provider, 'repository', s.repository_slug, 'number', s.issue_number,
         'url', s.source_url, 'state', s.remote_state, 'author', s.remote_author,
         'title', s.remote_title, 'labels', s.labels, 'syncedAt', s.synced_at
       ) END AS github_issue
     FROM work_item w JOIN repository r ON r.id = w.repository_id
     LEFT JOIN project_repository p ON p.id = w.project_repository_id
     LEFT JOIN work_item_source s ON s.work_item_id = w.id
     WHERE ($2::text IS NULL AND w.account_id = $1) OR
       ($2::text = CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END
         AND (w.account_id = $1 OR ${projectMembership('$2', '$1')}))
     ORDER BY w.number DESC LIMIT 200`, [accountId, projectId])
  return { items: rows }
}

const STATES = ['draft', 'ready', 'implementing', 'checking', 'review', 'done', 'dropped']

export async function itemDetail (pool, accountId, itemId) {
  const { rows: [item] } = await pool.query(
    `SELECT w.*, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id,
       coalesce(p.name, r.name) AS repository,
       (SELECT a.name FROM account a WHERE a.id = coalesce(w.author_account, w.account_id)) AS author,
       CASE WHEN s.id IS NOT NULL THEN jsonb_build_object(
         'provider', s.provider, 'repository', s.repository_slug, 'number', s.issue_number,
         'url', s.source_url, 'state', s.remote_state, 'author', s.remote_author,
         'title', s.remote_title, 'labels', s.labels, 'syncedAt', s.synced_at
       ) END AS github_issue
     FROM work_item w JOIN repository r ON r.id = w.repository_id
     LEFT JOIN project_repository p ON p.id = w.project_repository_id
     LEFT JOIN work_item_source s ON s.work_item_id = w.id
     WHERE w.id = $1 AND (w.account_id = $2 OR
       ${projectMembership('CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END', '$2')})`, [itemId, accountId])
  if (!item) throw new HttpError(404, 'Unknown work item')
  const proof = await criteriaWithProof(pool, itemId)
  const [tasks, notes, events] = await Promise.all([
    pool.query(`SELECT t.id, t.number, t.mode, t.status, t.instruction, t.integrated_commit, t.created_at,
                  t.agent, d.name AS computer,
                  (SELECT a.name FROM account a WHERE a.id = coalesce(t.author_account, t.account_id)) AS started_by,
                  t.data->'pullRequest' AS pull_request,
                  CASE WHEN pd.task_id IS NOT NULL THEN jsonb_build_object(
                    'number', pd.pr_number, 'url', pd.pr_url, 'state', pd.pr_state, 'draft', pd.draft,
                    'branch', pd.head_branch, 'headSha', pd.head_sha, 'baseBranch', pd.base_branch,
                    'githubAuthor', pd.github_author, 'ciState', pd.ci_state, 'ciChecks', pd.ci_checks,
                    'reviews', pd.reviews, 'mergedAt', pd.merged_at, 'mergeCommitSha', pd.merge_commit_sha,
                    'issueClosed', pd.issue_closed, 'mismatchReason', pd.mismatch_reason,
                    'secondReviewer', CASE WHEN pd.second_reviewer_account IS NOT NULL AND pd.second_reviewer_head_sha = pd.head_sha THEN jsonb_build_object(
                      'name', (SELECT name FROM account WHERE id = pd.second_reviewer_account),
                      'headSha', pd.second_reviewer_head_sha, 'note', pd.second_reviewer_note, 'at', pd.second_reviewer_at
                    ) END
                  ) END AS delivery
                FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
                LEFT JOIN pull_request_delivery pd ON pd.task_id = t.id
                WHERE t.work_item_id = $1 AND t.mode <> 'decision' ORDER BY t.number`, [itemId]),
    pool.query(`SELECT n.id, n.kind, n.body, n.answer, n.status, n.created_at, n.decided_at, n.author_account, n.decided_account,
                  t.status AS sync_status,
                  t.status_reason AS sync_reason,
                  (SELECT a.result->>'integratedCommit' FROM attempt a WHERE a.task_id = t.id
                   ORDER BY a.generation DESC LIMIT 1) AS commit
                FROM work_note n LEFT JOIN task t ON t.id = n.sync_task_id
                WHERE n.work_item_id = $1 ORDER BY n.created_at`, [itemId]),
    pool.query('SELECT from_state, to_state, actor_account, created_at FROM work_event WHERE work_item_id = $1 ORDER BY id', [itemId])
  ])
  // What each possible next step still needs, so the owner sees it before trying.
  const next = {}
  for (const state of STATES) {
    const missing = state === item.state ? null : await gates(pool, item, state)
    if (missing && !missing[0]?.startsWith('An item in')) next[state] = missing
  }
  return { ...item, ...proof, tasks: tasks.rows, notes: notes.rows, events: events.rows, next }
}

// The patterns run on a line without trailing whitespace (`trimEnd`): a lazy `(.+?)\s*$` or a `\s+#+$` takes
// quadratic time on a long run of spaces, and the body of an issue comes from outside.
const CHECKBOX_ITEM = /^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/
const NUMBERED_ITEM = /^\s*\d{1,9}[.)]\s+(?:\[([ xX])\]\s+)?(.+)$/
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])\s+/
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/

/** `Title ##` is `Title`: a closing run of `#` counts only after a space, or when nothing else is left of the text. */
function withoutClosingHashes (text) {
  let end = text.length
  while (end > 0 && text[end - 1] === '#') end--
  const closing = end < text.length && (end === 0 || text[end - 1] === ' ' || text[end - 1] === '\t')
  return closing ? text.slice(0, end).trimEnd() : text
}

/** The level and the lower-case name of a Markdown `#` heading line, without emphasis, a closing `#` run or a colon. */
function atxHeading (line) {
  const match = ATX_HEADING.exec(line)
  if (!match) return null
  const name = withoutClosingHashes((match[2] ?? '').trim()).replace(/[*_]/g, '').trim().replace(/:$/, '')
  return { level: match[1].length, name: name.trim().replace(/\s+/g, ' ').toLowerCase() }
}

/**
 * Extract acceptance criteria from a GitHub issue body, ignoring fenced code blocks (F38, BUG-035):
 * - checklist items (`- [ ] ...` / `* [x] ...`) anywhere in the body, with their checked state;
 * - the top-level numbered items (`1.` or `1)`) of a section whose `#` heading is "Acceptance criteria",
 *   in the order written and unchecked, unless the item is a task item (`1. [x] ...`). The section runs to the
 *   next heading of the same or a higher level. Numbered lists anywhere else, and lists nested inside another
 *   list item, are not criteria.
 * `acceptanceSection` says whether such a section exists and how many criteria were taken from it, so that an
 * empty section can be shown to the person instead of an empty list.
 */
export function extractChecklistCriteria (markdown) {
  const criteria = []
  let fence = null
  let truncated = false
  let sectionLevel = 0 // the level of the open "Acceptance criteria" heading, 0 outside the section
  let sectionFound = false
  let sectionCount = 0
  let parentIndent = null // indent of the outermost list item in view; a deeper item belongs to it
  for (const rawLine of String(markdown ?? '').split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0]
      else if (fenceMatch[1][0] === fence) fence = null
      continue
    }
    if (fence) continue
    const heading = atxHeading(line)
    if (heading) {
      if (sectionLevel && heading.level <= sectionLevel) sectionLevel = 0
      if (!sectionLevel && heading.name === 'acceptance criteria') { sectionLevel = heading.level; sectionFound = true }
      parentIndent = null
      continue
    }
    let nested = false
    if (sectionLevel) {
      const item = LIST_ITEM.exec(line)
      if (item) {
        const indent = item[1].replace(/\t/g, '    ').length
        nested = parentIndent !== null && indent > parentIndent
        if (!nested) parentIndent = indent
      }
    }
    const match = CHECKBOX_ITEM.exec(line) ?? (sectionLevel && !nested ? NUMBERED_ITEM.exec(line) : null)
    if (!match) continue
    const body = match[2].trim().slice(0, 2000)
    if (!body) continue
    if (criteria.length >= 50) { truncated = true; break }
    criteria.push({ body, checked: match[1]?.toLowerCase() === 'x' })
    if (sectionLevel) sectionCount++
  }
  return { criteria, truncated, acceptanceSection: { found: sectionFound, count: sectionCount } }
}

async function boundGitHubRepositories (db, projectId) {
  const { rows } = await db.query(
    `SELECT pr.id, pr.name, pr.git_address,
       ARRAY(SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
             WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
             ORDER BY r.id) AS clone_ids
     FROM project_repository pr
     WHERE pr.project_id = $1 AND EXISTS (
       SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
       WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
     )
     ORDER BY pr.name, pr.id`, [projectId])
  return rows
    .map(row => ({ ...row, slug: github.githubSlug(row.git_address) }))
    .filter(row => Boolean(row.slug))
}

async function resolveGitHubIssueTarget (db, projectId, { repositoryId, url, number } = {}) {
  const bound = await boundGitHubRepositories(db, projectId)
  if (!bound.length) {
    throw new HttpError(409, 'This project has no bound GitHub repository yet. Add one in Settings → Repositories first.')
  }
  if (url && String(url).trim()) {
    const parsed = github.parseIssueUrl(url)
    if (!parsed) throw new HttpError(400, 'Enter a GitHub issue URL (for example https://github.com/owner/repo/issues/12).')
    const match = bound.find(repo => repo.slug === parsed.slug)
    if (!match) {
      throw new HttpError(409, `Repository ${parsed.slug} is not bound to this project. Bind it in Settings → Repositories first.`)
    }
    if (repositoryId) {
      const requested = bound.find(repo => repo.id === repositoryId || repo.clone_ids.includes(repositoryId))
      if (requested && requested.id !== match.id) {
        throw new HttpError(409, `That issue belongs to ${parsed.slug}, not the selected repository ${requested.slug}.`)
      }
    }
    return { repository: match, slug: parsed.slug, number: parsed.number }
  }
  const parsedNumber = Number(number)
  if (!Number.isSafeInteger(parsedNumber) || parsedNumber < 1 || parsedNumber > 9_999_999_999) {
    throw new HttpError(400, 'Choose an issue or paste a GitHub issue URL.')
  }
  const match = repositoryId
    ? bound.find(repo => repo.id === repositoryId || repo.clone_ids.includes(repositoryId))
    : bound.length === 1 ? bound[0] : null
  if (!match) {
    throw new HttpError(409, repositoryId
      ? 'That repository is not a bound GitHub repository of this project.'
      : 'Choose which GitHub repository of this project to import from.')
  }
  return { repository: match, slug: match.slug, number: parsedNumber }
}

function mapGitHubIssue (raw, slug, number, overrideKind) {
  if (!raw || typeof raw !== 'object') throw new HttpError(404, 'GitHub issue was not found or could not be read.')
  if (raw.pull_request) throw new HttpError(400, 'That GitHub item is a pull request, not an issue.')
  const rawTitle = String(raw.title ?? '').trim()
  if (!rawTitle) throw new HttpError(502, 'GitHub returned an issue without a title.')
  const rawBody = String(raw.body ?? '')
  const limits = []
  const title = rawTitle.length > 200 ? (limits.push('Title exceeds 200 characters and will be truncated.'), rawTitle.slice(0, 200)) : rawTitle
  const description = rawBody.length > 20000 ? (limits.push('Description exceeds 20,000 characters and will be truncated.'), rawBody.slice(0, 20000)) : rawBody
  const labels = [...new Set((Array.isArray(raw.labels) ? raw.labels : [])
    .map(l => typeof l === 'string' ? l.trim() : String(l?.name ?? '').trim())
    .filter(Boolean))].slice(0, 30)
  const { criteria, truncated, acceptanceSection } = extractChecklistCriteria(rawBody)
  if (truncated) limits.push('More than 50 criteria were found; only the first 50 will be imported.')
  else if (acceptanceSection.found && acceptanceSection.count === 0) {
    limits.push('The issue has an "Acceptance criteria" section, but no criteria could be read from it, so none will be imported from it. Write them as a numbered list (1. …) or as checkboxes (- [ ] …).')
  }
  const inferredKind = labels.some(l => l.toLowerCase() === 'bug') ? 'bug' : 'feature'
  const kind = overrideKind === 'bug' || overrideKind === 'feature' ? overrideKind : inferredKind
  const sourceUrl = String(raw.html_url || `https://github.com/${slug}/issues/${number}`)
  return {
    number,
    repositorySlug: slug,
    providerRepoId: raw.repository?.id ? String(raw.repository.id) : null,
    title,
    remoteTitle: rawTitle.slice(0, 500),
    description,
    kind,
    labels,
    criteria,
    sourceUrl,
    remoteState: String(raw.state ?? 'open').toLowerCase(),
    remoteAuthor: typeof raw.user?.login === 'string' ? raw.user.login : null,
    remoteUpdatedAt: raw.updated_at ? new Date(raw.updated_at) : null,
    limits
  }
}

/** List open/closed GitHub issues from a bound project repository (F38 Wave 1 pilot). */
export async function listGitHubIssues (pool, config, accountId, projectId, { repositoryId, state = 'open', q = '' } = {}) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const bound = await boundGitHubRepositories(pool, projectId)
  if (!bound.length) return { repository: null, repositories: [], issues: [] }
  const chosen = repositoryId
    ? bound.find(repo => repo.id === repositoryId || repo.clone_ids.includes(repositoryId))
    : bound[0]
  if (!chosen) throw new HttpError(404, 'Unknown repository')
  const [issues, { rows: existing }] = await Promise.all([
    github.listIssues(pool, config, accountId, chosen.slug, { state, search: q }),
    pool.query(
      `SELECT s.issue_number, s.work_item_id, w.number AS item_number, w.state AS item_state
       FROM work_item_source s JOIN work_item w ON w.id = s.work_item_id
       WHERE s.project_id = $1 AND s.provider = 'github' AND s.repository_slug = $2`,
      [projectId, chosen.slug])
  ])
  const linked = new Map(existing.map(row => [row.issue_number, row]))
  return {
    repository: { id: chosen.id, name: chosen.name, slug: chosen.slug, gitAddress: chosen.git_address },
    repositories: bound.map(r => ({ id: r.id, name: r.name, slug: r.slug, gitAddress: r.git_address })),
    issues: issues.map(entry => {
      const boundItem = linked.get(entry.number)
      return {
        ...entry,
        checklistCount: extractChecklistCriteria(entry.body).criteria.length,
        imported: boundItem ? { id: boundItem.work_item_id, number: Number(boundItem.item_number), state: boundItem.item_state } : null
      }
    })
  }
}

/** Preview a selected GitHub issue before creating or refreshing its linked work item (F38). */
export async function previewGitHubIssue (pool, config, accountId, projectId, input = {}) {
  const target = await transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    return resolveGitHubIssueTarget(db, projectId, input)
  })
  const raw = await github.issue(pool, config, accountId, target.slug, target.number)
  const mapped = mapGitHubIssue(raw, target.slug, target.number)
  const { rows: [existing] } = await pool.query(
    `SELECT s.work_item_id, w.number, w.title, w.state, s.remote_title
     FROM work_item_source s JOIN work_item w ON w.id = s.work_item_id
     WHERE s.project_id = $1 AND s.provider = 'github' AND s.repository_slug = $2 AND s.issue_number = $3`,
    [projectId, target.slug, target.number])
  return {
    repository: { id: target.repository.id, name: target.repository.name, slug: target.slug },
    preview: mapped,
    existing: existing ? {
      id: existing.work_item_id,
      number: Number(existing.number),
      title: existing.title,
      state: existing.state,
      titleChanged: existing.title !== mapped.title
    } : null
  }
}

/**
 * Atomically import one selected GitHub issue into a project work item (F38 Wave 1 pilot).
 * Repeat and concurrent imports (even across two accounts) resolve to the exact same work item
 * and refresh only source-owned metadata without overwriting local edits or criteria decisions.
 */
export async function importGitHubIssue (pool, config, accountId, projectId, input = {}) {
  const target = await transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    return resolveGitHubIssueTarget(db, projectId, input)
  })
  const raw = await github.issue(pool, config, accountId, target.slug, target.number)
  const mapped = mapGitHubIssue(raw, target.slug, target.number, input?.kind)
  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    // Serialize concurrent imports of the same project + GitHub issue across accounts.
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
      [`f38-import:${projectId}`, `${target.slug}#${target.number}`])
    const bound = await boundGitHubRepositories(db, projectId)
    const repo = bound.find(r => r.id === target.repository.id)
    if (!repo) throw new HttpError(409, `Repository ${target.slug} is no longer bound to this project.`)
    const { rows: [existing] } = await db.query(
      `SELECT s.id AS source_id, s.work_item_id, w.number, w.title, w.state
       FROM work_item_source s JOIN work_item w ON w.id = s.work_item_id
       WHERE s.project_id = $1 AND s.provider = 'github' AND s.repository_slug = $2 AND s.issue_number = $3
       FOR UPDATE OF w, s`,
      [projectId, target.slug, target.number])
    if (existing) {
      await db.query(
        `UPDATE work_item_source
         SET remote_state = $2, remote_author = coalesce($3, remote_author), remote_title = $4,
             remote_updated_at = $5, labels = $6, source_url = $7, synced_at = now()
         WHERE id = $1`,
        [existing.source_id, mapped.remoteState, mapped.remoteAuthor, mapped.remoteTitle,
          mapped.remoteUpdatedAt, mapped.labels, mapped.sourceUrl])
      await db.query(
        `UPDATE work_item SET labels = $2, source_url = $3, updated_at = now() WHERE id = $1`,
        [existing.work_item_id, mapped.labels, mapped.sourceUrl])
      await record(db, {
        owner: accountId, by: person(accountId), subject: 'item', id: existing.work_item_id,
        action: 'sync_github_issue', detail: { repository: target.slug, number: target.number }
      })
      return {
        id: existing.work_item_id,
        number: Number(existing.number),
        existing: true,
        sourceUrl: mapped.sourceUrl,
        titleChanged: existing.title !== mapped.title,
        remoteTitle: mapped.remoteTitle
      }
    }
    const { rows: [anchor] } = await db.query(
      `SELECT r.id FROM repository r JOIN device d ON d.id = r.device_id
       WHERE r.project_repository_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
       ORDER BY (d.account_id = $2) DESC, r.id LIMIT 1`,
      [repo.id, accountId])
    if (!anchor) throw new HttpError(409, 'This project repository has no active computer clone yet.')
    const id = newId('item')
    const { rows: [created] } = await db.query(
      `INSERT INTO work_item (id, account_id, repository_id, project_repository_id, kind, title, description, labels, source_url, author_account)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$2) RETURNING number`,
      [id, accountId, anchor.id, repo.id, mapped.kind, mapped.title, mapped.description, mapped.labels, mapped.sourceUrl])
    for (const criterion of mapped.criteria) {
      await addCriterion(db, id, { body: criterion.body }, accountId)
    }
    await db.query(
      `INSERT INTO work_item_source (
         id, project_id, project_repository_id, work_item_id, provider, repository_slug,
         provider_repo_id, issue_number, source_url, remote_state, remote_author, remote_title,
         remote_updated_at, labels, imported_by
       ) VALUES ($1,$2,$3,$4,'github',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [newId('src'), projectId, repo.id, id, target.slug, mapped.providerRepoId, target.number,
        mapped.sourceUrl, mapped.remoteState, mapped.remoteAuthor, mapped.remoteTitle,
        mapped.remoteUpdatedAt, mapped.labels, accountId])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'item', id,
      action: 'import_github_issue', detail: { repository: target.slug, number: target.number, url: mapped.sourceUrl }
    })
    return {
      id,
      number: Number(created.number),
      existing: false,
      sourceUrl: mapped.sourceUrl,
      criteriaImported: mapped.criteria.length,
      limits: mapped.limits
    }
  })
}
