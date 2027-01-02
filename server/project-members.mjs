import { newSecret, sha256 } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const MEMBER = 'EXISTS (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $2)'

async function lockMembership (db, accountId, projectId, exclusive = false) {
  const { rows: [project] } = await db.query(
    'SELECT id, account_id AS owner FROM project WHERE id = $1 ' + (exclusive ? 'FOR UPDATE' : 'FOR SHARE'),
    [projectId])
  if (!project || (project.owner !== accountId && !(await db.query(
    'SELECT 1 FROM project_member WHERE project_id = $1 AND account_id = $2', [projectId, accountId])).rowCount)) {
    throw new HttpError(404, 'Unknown project')
  }
  return project
}

export async function projectForMember (db, accountId, id, { exclusive = false } = {}) {
  if (id === undefined || id === null || id === '') return null
  return (await lockMembership(db, accountId, id, exclusive)).id
}

export async function createInvitation (pool, accountId, projectId) {
  const code = newSecret()
  return transaction(pool, async db => {
    const project = await lockMembership(db, accountId, projectId)
    const { rows: [invitation] } = await db.query(
      `INSERT INTO project_invitation (code_hash, created_by, project_id, expires_at)
       VALUES ($1,$2,$3,now() + interval '24 hours') RETURNING expires_at`, [sha256(code), accountId, projectId])
    await record(db, { owner: project.owner, by: person(accountId), subject: 'project', id: projectId, action: 'invite_member' })
    return { code, expiresAt: invitation.expires_at }
  })
}

export async function memberUsage (pool, accountId, projectId) {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, count(*)::int AS attempts,
            sum((b.cost->>'usd')::numeric)::float AS usd,
            count(*) FILTER (WHERE b.cost IS NULL OR b.cost->>'usd' IS NULL)::int AS unpriced
     FROM project p JOIN task t ON t.shared_project_id = p.id
     JOIN account a ON a.id = coalesce(t.author_account, t.account_id)
     JOIN attempt b ON b.task_id = t.id AND b.state = 'finished'
     WHERE p.id = $1 AND (p.account_id = $2 OR ${MEMBER})
     GROUP BY a.id ORDER BY a.name, a.id`, [projectId, accountId])
  return { members: rows }
}

export async function sharedTasks (pool, accountId, projectId) {
  const { rows } = await pool.query(
    `SELECT t.id, t.number, t.instruction, t.status, t.created_at, a.name AS author,
            t.agent, d.name AS computer,
            CASE WHEN attempt.output_redacted THEN attempt.result->>'summary' END AS summary,
            attempt.result->>'headCommit' AS revision, t.data->'pullRequest' AS pull_request,
            CASE WHEN pd.task_id IS NOT NULL THEN jsonb_build_object(
              'number', pd.pr_number, 'url', pd.pr_url, 'state', pd.pr_state, 'draft', pd.draft,
              'branch', pd.head_branch, 'headSha', pd.head_sha, 'baseBranch', pd.base_branch,
              'githubAuthor', pd.github_author, 'ciState', pd.ci_state, 'ciChecks', pd.ci_checks,
              'reviews', pd.reviews, 'mergedAt', pd.merged_at, 'mergeCommitSha', pd.merge_commit_sha,
              'issueClosed', pd.issue_closed, 'mismatchReason', pd.mismatch_reason
            ) END AS delivery
     FROM project p JOIN task t ON t.shared_project_id = p.id
     JOIN account a ON a.id = coalesce(t.author_account, t.account_id)
     JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
     LEFT JOIN attempt ON attempt.task_id = t.id AND attempt.generation = t.generation
     LEFT JOIN pull_request_delivery pd ON pd.task_id = t.id
     WHERE p.id = $1 AND (p.account_id = $2 OR ${MEMBER})
     ORDER BY t.created_at DESC, t.id LIMIT 50`, [projectId, accountId])
  return { tasks: rows }
}

export async function listMembers (pool, accountId, projectId) {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.id = p.account_id AS owner
     FROM project p JOIN account a ON a.id = p.account_id OR a.id IN
       (SELECT account_id FROM project_member WHERE project_id = p.id)
     WHERE p.id = $1 AND (p.account_id = $2 OR ${MEMBER}) ORDER BY a.name, a.id`, [projectId, accountId])
  if (!rows.length) throw new HttpError(404, 'Unknown project')
  return { members: rows }
}

/** The caller holds the project row lock and is consuming the invitation in the same transaction. */
export async function joinProject (db, invitation, accountId) {
  if (invitation.owner !== accountId) {
    const added = await db.query('INSERT INTO project_member (project_id, account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [invitation.id, accountId])
    if (added.rowCount) await record(db, { owner: invitation.owner, by: person(accountId), subject: 'project',
      id: invitation.id, action: 'join_project' })
  }
  return { projectId: invitation.id }
}

/** Project and invitation are locked in the same order in acceptance and membership changes. */
export async function projectGrant (db, hash) {
  const { rows: [project] } = await db.query(
    `SELECT p.id, p.account_id AS owner FROM project p JOIN project_invitation i ON i.project_id = p.id
      WHERE i.code_hash = $1 AND i.used_at IS NULL AND i.expires_at > now() FOR UPDATE OF p`, [hash])
  if (!project) return null
  // The lock can wait behind a claimant, so read the invitation again with a fresh snapshot.
  const valid = await db.query(
    'SELECT 1 FROM project_invitation WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE',
    [hash])
  return valid.rowCount ? project : null
}

export async function acceptInvitation (pool, accountId, input) {
  const code = input?.code
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{32,100}$/.test(code)) throw new HttpError(404, 'Unknown project invitation')
  return transaction(pool, async db => {
    const project = await acceptProjectGrant(db, sha256(code), accountId)
    if (!project) throw new HttpError(404, 'Unknown project invitation')
    return project
  })
}

export async function acceptProjectGrant (db, hash, accountId) {
  const project = await projectGrant(db, hash)
  if (!project) return null
  if (project.owner === accountId || (await db.query(
    'SELECT 1 FROM project_member WHERE project_id = $1 AND account_id = $2', [project.id, accountId])).rowCount) {
    throw new HttpError(409, 'This account is already a member of the project')
  }
  const used = await db.query(
    'UPDATE project_invitation SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()', [hash])
  return used.rowCount ? joinProject(db, project, accountId) : null
}

export async function leaveProject (pool, accountId, projectId) {
  return transaction(pool, async db => {
    const project = await lockMembership(db, accountId, projectId, true)
    if (project.owner === accountId) throw new HttpError(409, 'The project owner must hand over ownership before leaving')
    await db.query(`UPDATE repository r SET project_id = NULL FROM device d
      WHERE r.device_id = d.id AND d.account_id = $2 AND r.project_id = $1`, [projectId, accountId])
    await db.query(`UPDATE repository_request SET status = 'failed', error = 'Project membership ended', finished_at = now()
      WHERE project_id = $1 AND account_id = $2 AND status = 'pending'`, [projectId, accountId])
    await db.query('DELETE FROM project_member WHERE project_id = $1 AND account_id = $2', [projectId, accountId])
    await db.query('DELETE FROM project_invitation WHERE project_id = $1 AND created_by = $2 AND used_at IS NULL', [projectId, accountId])
    await db.query(
      `UPDATE code_analyzer_grant SET revoked_at = now(), revoked_reason = 'Project membership ended', updated_at = now()
       WHERE project_id = $1 AND (grantee_account_id = $2 OR owner_account_id = $2) AND revoked_at IS NULL`,
      [projectId, accountId])
    await db.query(
      `UPDATE xray_run SET status = 'blocked', status_reason = 'Project membership ended',
         next_action = 'request_access', lease_expires_at = now(), cancel_requested_at = coalesce(cancel_requested_at, now()),
         finished_at = coalesce(finished_at, now()), updated_at = now()
       WHERE project_id = $1 AND (initiator_account_id = $2 OR device_owner_id = $2) AND status IN ('queued', 'running')`,
      [projectId, accountId])
    await db.query(
      `UPDATE code_analyzer_prepare_request SET status = 'cancelled', error = 'Project membership ended', updated_at = now()
       WHERE project_id = $1 AND (requester_account_id = $2 OR owner_account_id = $2) AND status IN ('pending', 'queued')`,
      [projectId, accountId])
    await record(db, { owner: project.owner, by: person(accountId), subject: 'project', id: projectId, action: 'leave_project' })
    return {}
  })
}
