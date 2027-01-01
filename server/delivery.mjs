// Review of an exact revision, refresh after a moved base and integration (F36, F60, F61).
import { newId } from '../shared/protocol.mjs'
import { githubCloneAddress } from '../shared/address.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { assessRisk } from './risk.mjs'
import { FINISHED, latestCi, queueAttempt } from './tasks.mjs'
import * as github from './github.mjs'

/** The task with its newest changed revision, locked, when nothing is running for it. */
async function change (db, accountId, taskId) {
  const { rows: [task] } = await db.query(
    `SELECT t.*, r.head_commit, r.default_branch, r.git_address, r.ci, r.removed_at, d.revoked_at FROM task t
     JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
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
    if (existing?.url === url && existing.head === head) return existing
    const found = await github.pullRequest(db, config, accountId, slug, number)
    if (found?.head?.sha !== head || found.head.ref !== attempt.branch || found.base?.repo?.full_name?.toLowerCase() !== slug ||
        found.base?.ref !== task.default_branch) {
      throw new HttpError(409, 'GitHub did not confirm a pull request from this checked task branch into the repository’s default branch.')
    }
    const link = { url, head, number }
    await db.query(`UPDATE task SET data = data || jsonb_build_object('pullRequest', $2::jsonb), updated_at = now() WHERE id = $1`, [task.id, link])
    await record(db, { owner: accountId, by: person(accountId), subject: 'task', id: taskId, action: 'link_pull_request', detail: link })
    return link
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
