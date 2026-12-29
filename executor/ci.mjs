// The repository's own CI, read through the owner's `gh` sign-in on this computer (F64). Reading is all it
// does, unless the owner also allowed failed runs to be started again.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const PAGE = 'per_page=100'

async function gh (...args) {
  const { stdout } = await run(process.env.NIGHTSHIFT_GH_BIN || 'gh', args, { timeout: 30000, maxBuffer: 8 * 1024 * 1024 })
  return stdout
}

/** `owner/name` of a GitHub remote address, or null. */
export const githubRepository = url =>
  url?.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? null

const RANK = { passed: 0, pending: 1, failed: 2 }

/** The state of each check reported for a commit. A name reported twice keeps its worst state. */
async function reported (repository, commit) {
  const runs = JSON.parse(await gh('api', `repos/${repository}/commits/${commit}/check-runs?${PAGE}`)).check_runs
  const statuses = JSON.parse(await gh('api', `repos/${repository}/commits/${commit}/status?${PAGE}`)).statuses
  const states = new Map()
  const add = (name, state) => {
    if (!(RANK[states.get(name)] >= RANK[state])) states.set(name, state)
  }
  for (const check of runs) {
    add(check.name, check.status !== 'completed' ? 'pending'
      : ['success', 'neutral', 'skipped'].includes(check.conclusion) ? 'passed' : 'failed')
  }
  for (const status of statuses) {
    add(status.context, status.state === 'success' ? 'passed' : status.state === 'pending' ? 'pending' : 'failed')
  }
  return states
}

/**
 * The required checks of a commit. A check nobody reported is `missing` and a service that cannot be
 * asked leaves all of them `unavailable`: neither counts as passed.
 */
export async function readChecks (ci, commit) {
  let states = null
  let error
  try {
    states = await reported(ci.repository, commit)
  } catch (failure) {
    error = String(failure.stderr || failure.message).trim().slice(0, 300)
  }
  const checks = ci.required.map(name => ({ name, state: states ? states.get(name) ?? 'missing' : 'unavailable' }))
  return { commit, checks, ok: checks.every(c => c.state === 'passed'), ...(error ? { error } : {}) }
}

/** Start the failed workflow runs of a commit again. Returns how many were started. */
export async function rerunFailed (ci, commit) {
  const runs = JSON.parse(await gh('run', 'list', '--repo', ci.repository, '--commit', commit,
    '--json', 'databaseId,conclusion'))
  const failed = runs.filter(r => r.conclusion && !['success', 'neutral', 'skipped'].includes(r.conclusion))
  for (const { databaseId } of failed) await gh('run', 'rerun', String(databaseId), '--repo', ci.repository, '--failed')
  return failed.length
}
