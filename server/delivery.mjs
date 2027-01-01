// Review of an exact revision, refresh after a moved base and integration (F36, F60, F61, F92).
import { newId } from '../shared/protocol.mjs'
import { githubCloneAddress } from '../shared/address.mjs'
import { projectMembership } from './access.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { assessRisk } from './risk.mjs'
import { FINISHED, latestCi, queueAttempt, starterAccount } from './tasks.mjs'
import { move } from './work.mjs'
import * as github from './github.mjs'

/** The task with its newest changed revision, locked, when nothing is running for it. */
async function change (db, accountId, taskId) {
  const { rows: [task] } = await db.query(
    `SELECT t.*, r.head_commit, r.default_branch, r.git_address, r.ci, r.removed_at, d.revoked_at,
            CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END AS project_id
     FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
     LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
     WHERE t.id = $1 AND t.account_id = $2 FOR UPDATE OF t`, [taskId, accountId])
  if (!task) throw new HttpError(404, 'Unknown task')
  if (task.mode !== 'change') throw new HttpError(409, 'Only a change can be reviewed and merged')
  if (!FINISHED.includes(task.status)) throw new HttpError(409, 'The task has not ended yet')
  if (task.revoked_at || task.removed_at) throw new HttpError(409, 'The computer or folder is no longer permitted')
  const { rows: [attempt] } = await db.query(
    `SELECT * FROM attempt WHERE task_id = $1 AND mode IN ('change','refresh') AND result->>'headCommit' IS NOT NULL
     ORDER BY generation DESC LIMIT 1`, [taskId])
  if (!attempt) throw new HttpError(409, 'There is no result to review')
  return { task, attempt, head: attempt.result.headCommit, base: attempt.base_commit }
}

const requireCurrentBase = (task, base) => {
  if (task.head_commit !== base) {
    throw new HttpError(409, `${task.default_branch} has moved since this change was made. Refresh it first`)
  }
}

const CHECK_RANK = { passed: 0, missing: 1, neutral: 2, skipped: 3, pending: 4, failed: 5, unavailable: 6 }

/**
 * Evaluate GitHub check runs and commit statuses while preserving raw conclusions
 * so skipped/neutral checks are never miscounted as green required CI in F92.
 */
export function evaluateGitHubChecks (checkRuns, statuses, required = [], { ok = true, status = 200, error = null } = {}) {
  if (!ok) {
    const unavailable = status === 404 && !required.length
    return {
      ciState: unavailable ? 'unknown' : 'unavailable',
      ciChecks: required.map(name => ({ name, state: 'unavailable', rawState: 'unavailable', required: true })),
      ciError: unavailable ? null : (error || 'Could not read CI checks from GitHub.')
    }
  }
  const byName = new Map()
  const put = entry => {
    const prev = byName.get(entry.name)
    if (!prev || CHECK_RANK[entry.state] >= CHECK_RANK[prev.state]) byName.set(entry.name, entry)
  }
  for (const run of checkRuns ?? []) {
    if (!run?.name) continue
    const completed = run.status === 'completed'
    const conclusion = completed ? String(run.conclusion ?? 'unknown').toLowerCase() : 'pending'
    const state = !completed ? 'pending'
      : conclusion === 'success' ? 'passed'
        : conclusion === 'skipped' ? 'skipped'
          : conclusion === 'neutral' ? 'neutral' : 'failed'
    put({
      name: String(run.name),
      status: String(run.status ?? 'unknown'),
      conclusion: completed ? conclusion : null,
      rawState: conclusion,
      state,
      htmlUrl: typeof run.html_url === 'string' ? run.html_url : (typeof run.details_url === 'string' ? run.details_url : null),
      jobId: Number.isSafeInteger(run.id) ? run.id : null
    })
  }
  for (const st of statuses ?? []) {
    if (!st?.context) continue
    const raw = String(st.state ?? 'unknown').toLowerCase()
    const state = raw === 'success' ? 'passed' : raw === 'pending' ? 'pending' : 'failed'
    put({
      name: String(st.context),
      status: raw === 'pending' ? 'in_progress' : 'completed',
      conclusion: raw === 'pending' ? null : raw,
      rawState: raw,
      state,
      htmlUrl: typeof st.target_url === 'string' ? st.target_url : null,
      jobId: null
    })
  }
  const reqSet = new Set(required)
  const list = []
  for (const name of required) {
    const found = byName.get(name)
    list.push(found
      ? { ...found, required: true }
      : { name, status: 'missing', conclusion: null, rawState: 'missing', state: 'missing', htmlUrl: null, jobId: null, required: true })
  }
  for (const [name, entry] of byName) {
    if (!reqSet.has(name)) list.push({ ...entry, required: false })
  }
  const relevant = required.length ? list.filter(c => c.required) : list
  let ciState = 'missing'
  if (relevant.length) {
    if (relevant.some(c => c.state === 'failed')) ciState = 'failed'
    else if (relevant.some(c => c.state === 'pending')) ciState = 'pending'
    else if (relevant.some(c => c.state === 'missing')) ciState = 'missing'
    else if (relevant.some(c => c.state === 'skipped')) ciState = 'skipped'
    else if (relevant.some(c => c.state === 'neutral')) ciState = 'neutral'
    else if (relevant.every(c => c.state === 'passed')) ciState = 'passed'
    else ciState = 'unknown'
  }
  return { ciState, ciChecks: list, ciError: null }
}

function summarizeReviews (reviews, headSha) {
  const byUser = new Map()
  for (const r of reviews ?? []) {
    const state = String(r?.state ?? '').toUpperCase()
    const author = typeof r?.user?.login === 'string' ? r.user.login : null
    if (!author || !state || state === 'PENDING') continue
    if (state === 'COMMENTED' && !String(r.body ?? '').trim()) continue
    byUser.set(author, {
      author,
      state,
      commitId: r.commit_id ?? null,
      stale: Boolean(r.commit_id && headSha && r.commit_id !== headSha),
      submittedAt: r.submitted_at ?? null
    })
  }
  return [...byUser.values()]
}

function checkPullRequestIdentity (found, { slug, defaultBranch, branch, head }) {
  if (!found) return 'GitHub did not find that pull request.'
  const baseRepo = found.base?.repo?.full_name?.toLowerCase()
  if (baseRepo !== slug) return `Pull request targets ${baseRepo ?? 'another repository'}, expected ${slug}.`
  if (found.base?.ref !== defaultBranch) return `Pull request base branch is ${found.base?.ref ?? 'unknown'}, expected ${defaultBranch}.`
  const headRepo = found.head?.repo?.full_name?.toLowerCase() ?? null
  const repoName = slug.split('/')[1]
  if (headRepo && headRepo !== slug && found.head?.repo?.fork !== true && found.head?.repo?.name?.toLowerCase() !== repoName) {
    return `Pull request head repository ${headRepo} does not match ${slug} or its fork.`
  }
  if (found.head?.ref !== branch) return `Pull request branch is ${found.head?.ref ?? 'unknown'}, expected ${branch}.`
  if (found.head?.sha !== head) {
    return `Pull request head commit ${String(found.head?.sha ?? 'unknown').slice(0, 12)} does not match checked task revision ${head.slice(0, 12)}.`
  }
  return null
}

async function fetchDeliverySnapshot (db, config, accountId, { slug, number, head, requiredChecks, linkedIssueNumber }) {
  const [pr, reviewRes, checkRes] = await Promise.all([
    github.pullRequest(db, config, accountId, slug, number),
    github.pullRequestReviews(db, config, accountId, slug, number),
    github.commitChecks(db, config, accountId, slug, head)
  ])
  const evaluated = evaluateGitHubChecks(checkRes.checkRuns, checkRes.statuses, requiredChecks, checkRes)
  const closingIssues = pr ? github.parseClosingIssues(pr.body, slug) : []
  const closesIssueNumber = linkedIssueNumber ?? closingIssues[0] ?? null
  let issueClosed = null
  if (pr && closesIssueNumber) {
    const issueObj = await github.issue(db, config, accountId, slug, closesIssueNumber).catch(() => null)
    if (issueObj && typeof issueObj.state === 'string') issueClosed = issueObj.state.toLowerCase() === 'closed'
  }
  return {
    pr,
    reviews: summarizeReviews(reviewRes.reviews, pr?.head?.sha ?? head),
    ...evaluated,
    closesIssueNumber,
    issueClosed
  }
}

async function loadDeliveryRow (db, taskId) {
  const { rows: [row] } = await db.query(
    `SELECT pd.*,
       CASE WHEN pd.second_reviewer_account IS NOT NULL THEN (SELECT name FROM account WHERE id = pd.second_reviewer_account) END AS second_reviewer_name
     FROM pull_request_delivery pd WHERE pd.task_id = $1`, [taskId])
  return row ? formatDelivery(row) : null
}

export function formatDelivery (row) {
  if (!row) return null
  const confirmationValid = Boolean(row.second_reviewer_account && row.second_reviewer_head_sha === row.head_sha && !row.mismatch_reason)
  return {
    taskId: row.task_id,
    repositorySlug: row.repository_slug,
    number: Number(row.pr_number),
    url: row.pr_url,
    headRepo: row.head_repo,
    branch: row.head_branch,
    headSha: row.head_sha,
    baseRepo: row.base_repo,
    baseBranch: row.base_branch,
    state: row.pr_state,
    draft: Boolean(row.draft),
    githubAuthor: row.github_author,
    reviews: Array.isArray(row.reviews) ? row.reviews : [],
    ciState: row.ci_state,
    ciChecks: Array.isArray(row.ci_checks) ? row.ci_checks : [],
    requiredChecks: row.required_checks ?? [],
    ciHeadSha: row.ci_head_sha,
    ciError: row.ci_error,
    mergedAt: row.merged_at,
    mergeCommitSha: row.merge_commit_sha,
    mergedBy: row.merged_by,
    closesIssueNumber: row.closes_issue_number ? Number(row.closes_issue_number) : null,
    issueClosed: row.issue_closed,
    mismatchReason: row.mismatch_reason,
    secondReviewer: confirmationValid ? {
      accountId: row.second_reviewer_account,
      name: row.second_reviewer_name ?? null,
      headSha: row.second_reviewer_head_sha,
      note: row.second_reviewer_note ?? '',
      at: row.second_reviewer_at
    } : null,
    syncedAt: row.synced_at
  }
}

async function reconcileGitHubMerge (db, accountId, task, mergeCommitSha, mergedAt) {
  if (!mergeCommitSha) return
  if (!task.integrated_commit) {
    await db.query(
      `UPDATE task SET integrated_commit = $2, integrated_at = coalesce($3::timestamptz, now()), updated_at = now()
       WHERE id = $1 AND integrated_commit IS NULL`,
      [task.id, mergeCommitSha, mergedAt ?? null])
    await record(db, {
      owner: task.account_id, by: person(accountId), subject: 'task', id: task.id,
      action: 'github_merge_observed', detail: { mergeCommitSha }
    })
  }
  if (task.work_item_id) {
    const { rows: [item] } = await db.query('SELECT * FROM work_item WHERE id = $1 FOR UPDATE', [task.work_item_id])
    if (item && !['done', 'dropped'].includes(item.state)) {
      await move(db, item, 'done', accountId)
    }
  }
}

/** Post a GitHub pull request to the shared task only when it delivers this exact task revision. */
export async function attachPullRequest (pool, config, accountId, taskId, input) {
  const match = /^https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+)\/pull\/([1-9]\d{0,9})\/?$/i.exec(String(input?.url ?? '').trim())
  if (!match) throw new HttpError(400, 'Enter a GitHub pull request URL.')
  const repoUrl = githubCloneAddress(`https://github.com/${match[1]}`)
  const slug = match[1].toLowerCase()
  const number = Number(match[2])
  return transaction(pool, async db => {
    const { task, attempt, head } = await change(db, accountId, taskId)
    if (task.status !== 'succeeded' || attempt.result.test?.exitCode !== 0 || !attempt.branch) {
      throw new HttpError(409, 'Attach a pull request after the task checks have passed.')
    }
    if (repoUrl !== task.git_address) throw new HttpError(409, 'The pull request must target this task’s GitHub repository.')
    const existing = task.data?.pullRequest
    const url = `https://github.com/${slug}/pull/${number}`
    const { rows: [source] } = task.work_item_id
      ? await db.query('SELECT issue_number FROM work_item_source WHERE work_item_id = $1', [task.work_item_id])
      : { rows: [] }
    const requiredChecks = Array.isArray(task.ci?.required) ? task.ci.required : []
    const snap = await fetchDeliverySnapshot(db, config, accountId, {
      slug, number, head, requiredChecks, linkedIssueNumber: source?.issue_number ?? null
    })
    const mismatch = checkPullRequestIdentity(snap.pr, {
      slug, defaultBranch: task.default_branch, branch: attempt.branch, head
    })
    if (mismatch) throw new HttpError(409, mismatch)
    const link = { url, head, number }
    const pr = snap.pr
    const prState = pr.merged ? 'merged' : String(pr.state ?? 'open').toLowerCase()
    await db.query(
      `INSERT INTO pull_request_delivery (
         task_id, project_id, project_repository_id, work_item_id, repository_slug, pr_number, pr_url,
         head_repo, head_branch, head_sha, base_repo, base_branch, pr_state, draft, github_author,
         reviews, ci_state, ci_checks, required_checks, ci_head_sha, ci_error,
         merged_at, merge_commit_sha, merged_by, closes_issue_number, issue_closed, mismatch_reason, synced_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,NULL,now(),now()
       )
       ON CONFLICT (task_id) DO UPDATE SET
         repository_slug = EXCLUDED.repository_slug, pr_number = EXCLUDED.pr_number, pr_url = EXCLUDED.pr_url,
         head_repo = EXCLUDED.head_repo, head_branch = EXCLUDED.head_branch, head_sha = EXCLUDED.head_sha,
         base_repo = EXCLUDED.base_repo, base_branch = EXCLUDED.base_branch, pr_state = EXCLUDED.pr_state,
         draft = EXCLUDED.draft, github_author = EXCLUDED.github_author, reviews = EXCLUDED.reviews,
         ci_state = EXCLUDED.ci_state, ci_checks = EXCLUDED.ci_checks, required_checks = EXCLUDED.required_checks,
         ci_head_sha = EXCLUDED.ci_head_sha, ci_error = EXCLUDED.ci_error,
         merged_at = EXCLUDED.merged_at, merge_commit_sha = EXCLUDED.merge_commit_sha, merged_by = EXCLUDED.merged_by,
         closes_issue_number = EXCLUDED.closes_issue_number, issue_closed = EXCLUDED.issue_closed,
         mismatch_reason = NULL, synced_at = now(), updated_at = now()`,
      [task.id, task.project_id ?? task.shared_project_id, task.project_repository_id, task.work_item_id,
        slug, number, url, pr.head?.repo?.full_name?.toLowerCase() ?? slug, pr.head.ref, pr.head.sha,
        pr.base.repo.full_name.toLowerCase(), pr.base.ref, prState, Boolean(pr.draft), pr.user?.login ?? null,
        JSON.stringify(snap.reviews), snap.ciState, JSON.stringify(snap.ciChecks), requiredChecks, head, snap.ciError,
        pr.merged_at ? new Date(pr.merged_at) : null, pr.merge_commit_sha ?? null, pr.merged_by?.login ?? null,
        snap.closesIssueNumber, snap.issueClosed])
    if (pr.merged && pr.merge_commit_sha) {
      await reconcileGitHubMerge(db, accountId, task, pr.merge_commit_sha, pr.merged_at)
    }
    if (existing?.url === url && existing.head === head) return link
    await db.query(`UPDATE task SET data = data || jsonb_build_object('pullRequest', $2::jsonb), updated_at = now() WHERE id = $1`, [task.id, link])
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'link_pull_request', detail: link })
    return link
  })
}

/** Refresh live GitHub PR state, reviews, required CI and merge reconciliation for a linked task (F92). */
export async function syncPullRequest (pool, config, accountId, taskId) {
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query(
      `SELECT t.*, r.head_commit, r.default_branch, r.git_address, r.ci,
              CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END AS project_id
       FROM task t JOIN repository r ON r.id = t.repository_id
       LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
       WHERE t.id = $1 AND (t.account_id = $2 OR
         ${projectMembership('coalesce(t.shared_project_id, CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END)', '$2')})
       FOR UPDATE OF t`, [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    const { rows: [existing] } = await db.query('SELECT * FROM pull_request_delivery WHERE task_id = $1 FOR UPDATE', [taskId])
    const link = task.data?.pullRequest
    if (!existing && !link?.url) throw new HttpError(409, 'Attach a pull request first.')
    const match = /^https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+)\/pull\/([1-9]\d{0,9})\/?$/i.exec(existing?.pr_url ?? link.url)
    if (!match) throw new HttpError(409, 'The linked pull request URL is invalid.')
    const slug = (existing?.repository_slug ?? match[1]).toLowerCase()
    const number = existing?.pr_number ?? Number(match[2])
    const { rows: [attempt] } = await db.query(
      `SELECT * FROM attempt WHERE task_id = $1 AND mode IN ('change','refresh') AND result->>'headCommit' IS NOT NULL
       ORDER BY generation DESC LIMIT 1`, [taskId])
    const expectedHead = attempt?.result?.headCommit ?? existing?.head_sha ?? link?.head
    const expectedBranch = attempt?.branch ?? existing?.head_branch
    const { rows: [source] } = task.work_item_id
      ? await db.query('SELECT issue_number FROM work_item_source WHERE work_item_id = $1', [task.work_item_id])
      : { rows: [] }
    const requiredChecks = existing?.required_checks?.length ? existing.required_checks : (Array.isArray(task.ci?.required) ? task.ci.required : [])
    const snap = await fetchDeliverySnapshot(db, config, accountId, {
      slug, number, head: expectedHead, requiredChecks, linkedIssueNumber: source?.issue_number ?? existing?.closes_issue_number ?? null
    })
    if (!snap.pr) throw new HttpError(502, 'GitHub did not return that pull request. Try again.')
    const pr = snap.pr
    const mismatch = checkPullRequestIdentity(pr, {
      slug, defaultBranch: task.default_branch, branch: expectedBranch, head: expectedHead
    })
    // Re-evaluate checks on the actual PR head if it drifted so red CI is still shown truthfully.
    let ciState = snap.ciState
    let ciChecks = snap.ciChecks
    let ciError = snap.ciError
    const prHeadSha = pr.head?.sha ?? expectedHead
    if (prHeadSha && prHeadSha !== expectedHead) {
      const headChecks = await github.commitChecks(db, config, accountId, slug, prHeadSha)
      const evalHead = evaluateGitHubChecks(headChecks.checkRuns, headChecks.statuses, requiredChecks, headChecks)
      ciState = evalHead.ciState
      ciChecks = evalHead.ciChecks
      ciError = evalHead.ciError
    }
    const prState = pr.merged ? 'merged' : String(pr.state ?? 'open').toLowerCase()
    const headChanged = Boolean(existing && existing.head_sha !== prHeadSha)
    await db.query(
      `INSERT INTO pull_request_delivery (
         task_id, project_id, project_repository_id, work_item_id, repository_slug, pr_number, pr_url,
         head_repo, head_branch, head_sha, base_repo, base_branch, pr_state, draft, github_author,
         reviews, ci_state, ci_checks, required_checks, ci_head_sha, ci_error,
         merged_at, merge_commit_sha, merged_by, closes_issue_number, issue_closed, mismatch_reason, synced_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,now(),now()
       )
       ON CONFLICT (task_id) DO UPDATE SET
         head_repo = EXCLUDED.head_repo, head_branch = EXCLUDED.head_branch, head_sha = EXCLUDED.head_sha,
         base_repo = EXCLUDED.base_repo, base_branch = EXCLUDED.base_branch, pr_state = EXCLUDED.pr_state,
         draft = EXCLUDED.draft, github_author = EXCLUDED.github_author, reviews = EXCLUDED.reviews,
         ci_state = EXCLUDED.ci_state, ci_checks = EXCLUDED.ci_checks, required_checks = EXCLUDED.required_checks,
         ci_head_sha = EXCLUDED.ci_head_sha, ci_error = EXCLUDED.ci_error,
         merged_at = EXCLUDED.merged_at, merge_commit_sha = EXCLUDED.merge_commit_sha, merged_by = EXCLUDED.merged_by,
         closes_issue_number = EXCLUDED.closes_issue_number, issue_closed = EXCLUDED.issue_closed,
         mismatch_reason = EXCLUDED.mismatch_reason,
         second_reviewer_account = CASE WHEN $28 THEN NULL ELSE pull_request_delivery.second_reviewer_account END,
         second_reviewer_head_sha = CASE WHEN $28 THEN NULL ELSE pull_request_delivery.second_reviewer_head_sha END,
         second_reviewer_note = CASE WHEN $28 THEN NULL ELSE pull_request_delivery.second_reviewer_note END,
         second_reviewer_at = CASE WHEN $28 THEN NULL ELSE pull_request_delivery.second_reviewer_at END,
         synced_at = now(), updated_at = now()`,
      [task.id, task.project_id ?? task.shared_project_id, task.project_repository_id, task.work_item_id,
        slug, number, `https://github.com/${slug}/pull/${number}`,
        pr.head?.repo?.full_name?.toLowerCase() ?? slug, pr.head?.ref ?? expectedBranch, prHeadSha,
        pr.base?.repo?.full_name?.toLowerCase() ?? slug, pr.base?.ref ?? task.default_branch,
        prState, Boolean(pr.draft), pr.user?.login ?? null,
        JSON.stringify(snap.reviews), ciState, JSON.stringify(ciChecks), requiredChecks, prHeadSha, ciError,
        pr.merged_at ? new Date(pr.merged_at) : null, pr.merge_commit_sha ?? null, pr.merged_by?.login ?? null,
        snap.closesIssueNumber, snap.issueClosed, mismatch, headChanged || Boolean(mismatch)])
    if (headChanged && prHeadSha) {
      await db.query(
        `UPDATE xray_review_mark SET stale = true, updated_at = now()
         WHERE task_id = $1 AND head_sha <> $2 AND stale = false`,
        [task.id, prHeadSha.toLowerCase()])
    }
    if (!mismatch && pr.merged && pr.merge_commit_sha) {
      await reconcileGitHubMerge(db, accountId, task, pr.merge_commit_sha, pr.merged_at)
    }
    return loadDeliveryRow(db, taskId)
  })
}

/**
 * Record a second project member's confirmation for merge, bound to green required CI and the exact head SHA (F92).
 */
export async function confirmMerge (pool, accountId, taskId, input = {}) {
  const note = String(input?.note ?? '').trim().slice(0, 2000)
  return transaction(pool, async db => {
    const { rows: [task] } = await db.query(
      `SELECT t.*, ${starterAccount('t.generation')} AS initiator_account,
              CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END AS project_id
       FROM task t JOIN repository r ON r.id = t.repository_id
       LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
       WHERE t.id = $1 AND (t.account_id = $2 OR
         ${projectMembership('coalesce(t.shared_project_id, CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END)', '$2')})
       FOR UPDATE OF t`, [taskId, accountId])
    if (!task) throw new HttpError(404, 'Unknown task')
    if (accountId === task.account_id || accountId === task.initiator_account) {
      throw new HttpError(403, 'A second project member must confirm merge readiness.')
    }
    const { rows: [delivery] } = await db.query('SELECT * FROM pull_request_delivery WHERE task_id = $1 FOR UPDATE', [taskId])
    if (!delivery) throw new HttpError(409, 'Attach and sync a pull request before confirming merge.')
    if (delivery.mismatch_reason) throw new HttpError(409, `Cannot confirm merge while PR has a mismatch: ${delivery.mismatch_reason}`)
    if (delivery.pr_state !== 'open') throw new HttpError(409, `Pull request is already ${delivery.pr_state}.`)
    if (input?.headCommit && input.headCommit !== delivery.head_sha) {
      throw new HttpError(409, 'The pull request head SHA changed. Reload and confirm the current revision.')
    }
    if (delivery.ci_state !== 'passed') {
      throw new HttpError(409, `Required CI checks must pass on ${delivery.head_sha.slice(0, 12)} before confirming merge (currently ${delivery.ci_state}).`)
    }
    await db.query(
      `UPDATE pull_request_delivery
       SET second_reviewer_account = $2, second_reviewer_head_sha = $3, second_reviewer_note = $4,
           second_reviewer_at = now(), updated_at = now()
       WHERE task_id = $1`,
      [taskId, accountId, delivery.head_sha, note])
    await record(db, {
      owner: task.account_id, by: person(accountId), subject: 'task', id: taskId,
      action: 'confirm_merge', detail: { headSha: delivery.head_sha, prNumber: delivery.pr_number }
    })
    return loadDeliveryRow(db, taskId)
  })
}

export async function review (pool, accountId, taskId, input) {
  const verdict = input?.verdict
  if (verdict !== 'approved' && verdict !== 'changes_requested') throw new HttpError(400, 'A verdict is required')
  const note = String(input?.note ?? '').trim().slice(0, 4000)
  return transaction(pool, async db => {
    const { task, attempt, head, base } = await change(db, accountId, taskId)
    // The verdict is about what the reviewer saw, not about whatever is newest now.
    if (input?.headCommit !== head) throw new HttpError(409, 'The change was amended. Reload and review it again')
    if (task.integrated_commit) throw new HttpError(409, 'This change is already integrated')
    const risk = assessRisk(attempt.result)
    if (verdict === 'approved') {
      if (attempt.result.test?.exitCode !== 0) throw new HttpError(409, 'The check did not pass on this revision')
      requireCurrentBase(task, base)
      if (risk.level === 'high' && !note) throw new HttpError(400, 'A high risk change needs a note on what you checked')
    }
    await db.query(
      `INSERT INTO review (id, task_id, attempt_id, head_commit, base_commit, verdict, note, risk, reviewer_account)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [newId('rev'), taskId, attempt.id, head, base, verdict, note, risk, accountId])
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'review', detail: { verdict, headCommit: head } })
    return { verdict, risk }
  })
}

/** Bring the moved base into the task branch and run the check again. The old review no longer applies. */
export async function refresh (pool, accountId, taskId) {
  return transaction(pool, async db => {
    const { task, head, base } = await change(db, accountId, taskId)
    if (task.integrated_commit) throw new HttpError(409, 'This change is already integrated')
    if (task.head_commit === base) throw new HttpError(409, 'The base has not moved')
    const by = person(accountId)
    await queueAttempt(db, task, {
      requestKey: `refresh-${head.slice(0, 20)}-${task.generation}`,
      body: `Bring ${task.default_branch} into the task branch`,
      mode: 'refresh',
      data: {},
      by
    })
    await record(db, { owner: accountId, by, subject: 'task', id: taskId, action: 'refresh', detail: { head, base } })
    return {}
  })
}

/** Ask the computer what CI says about the reviewed revision, or to start its failed runs again. */
export async function ci (pool, accountId, taskId, input) {
  const rerun = input?.rerun === true
  return transaction(pool, async db => {
    const { task, head } = await change(db, accountId, taskId)
    if (!task.ci) throw new HttpError(409, 'No CI checks are required for this folder')
    if (rerun && !task.ci.rerun) throw new HttpError(403, 'The computer only allows CI to be read')
    // Reading CI must not turn a failed task into a successful one.
    if (task.status !== 'succeeded') throw new HttpError(409, 'CI is read for a task that succeeded')
    const by = person(accountId)
    await queueAttempt(db, task, {
      requestKey: `ci-${head.slice(0, 20)}-${task.generation}`,
      body: rerun ? 'Start the failed CI runs again' : 'Read the CI checks',
      mode: 'ci',
      data: { head, ...(rerun ? { rerun } : {}) },
      by
    })
    await record(db, { owner: accountId, by, subject: 'task', id: taskId, action: 'ci', detail: { head, rerun } })
    return {}
  })
}

/** Squash the approved revision onto the reviewed base. The computer checks both again before writing. */
export async function merge (pool, accountId, taskId) {
  return transaction(pool, async db => {
    const { task, head, base, attempt } = await change(db, accountId, taskId)
    if (task.integrated_commit) return { integratedCommit: task.integrated_commit }
    const { rows: [latest] } = await db.query(
      'SELECT verdict, head_commit, base_commit FROM review WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1', [taskId])
    if (!latest || latest.verdict !== 'approved' || latest.head_commit !== head || latest.base_commit !== base) {
      throw new HttpError(409, 'This revision has no approved review')
    }
    requireCurrentBase(task, base)
    if (task.ci) {
      const { rows } = await db.query(`SELECT mode, result FROM attempt WHERE task_id = $1 ORDER BY generation`, [taskId])
      if (!latestCi(rows, head)?.ok) throw new HttpError(409, 'The required CI checks have not passed on this revision')
    }
    if (!attempt.result.files?.length) throw new HttpError(409, 'There is nothing to merge')
    const subject = task.instruction.split('\n')[0].slice(0, 70)
    const by = person(accountId)
    await queueAttempt(db, task, {
      requestKey: `merge-${head.slice(0, 20)}-${task.generation}`,
      body: `Merge into ${task.default_branch}`,
      mode: 'merge',
      data: {
        head,
        base,
        branch: attempt.branch,
        message: `${subject}\n\nNightShift task ${task.number}, reviewed at ${head}.\n`
      },
      by
    })
    await record(db, { owner: accountId, by, subject: 'task', id: taskId, action: 'merge', detail: { head, base } })
    return {}
  })
}
