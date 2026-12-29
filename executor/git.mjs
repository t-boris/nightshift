// Task worktrees (F58). The owner's checkout, branch and uncommitted files are never modified.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const DIFF_LIMIT = 400 * 1024
const FILES_LIMIT = 2000
// Repository code must not run as a side effect of NightShift's own Git operations.
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false']

export async function git (cwd, args) {
  const { stdout } = await run('git', [...SAFE, '-C', cwd, ...args], { maxBuffer: 32 * 1024 * 1024 })
  return stdout.trim()
}

/** Resolve a path chosen by the owner to the root of a repository with at least one commit. */
export async function inspectRepository (path) {
  const root = realpathSync(await git(path, ['rev-parse', '--show-toplevel']))
  await git(root, ['rev-parse', '--verify', 'HEAD^{commit}'])
  const branch = await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return { path: root, branch }
}

export async function createWorktree ({ repository, directory, branch, baseRef }) {
  const baseCommit = await git(repository, ['rev-parse', '--verify', '--end-of-options', `${baseRef || 'HEAD'}^{commit}`])
  await git(repository, ['worktree', 'add', '-b', branch, directory, baseCommit])
  return { directory: realpathSync(directory), branch, baseCommit, link: readLink(directory) }
}

const readLink = directory => readFileSync(join(directory, '.git'), 'utf8')

/**
 * The worktree for a follow-up: the earlier one when it is still intact, otherwise a new one on the same branch.
 * Only NightShift's own task branches are continued.
 */
export async function continueWorktree ({ repository, directory, branch, baseCommit, previous }) {
  if (!/^nightshift\/task-[a-z0-9-]+$/.test(branch) || !/^[0-9a-f]{40,64}$/.test(baseCommit)) {
    throw new Error('The earlier task branch is not one NightShift created')
  }
  if (previous && previous.branch === branch && existsSync(previous.directory)) {
    assertIntact(previous)
    const current = await git(previous.directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (current !== branch) throw new Error(`The earlier worktree is no longer on ${branch}`)
    return previous
  }
  await git(repository, ['rev-parse', '--verify', '--end-of-options', `refs/heads/${branch}`])
  await git(repository, ['worktree', 'add', directory, branch])
  return { directory: realpathSync(directory), branch, baseCommit, link: readLink(directory) }
}

/** The worktree link decides which Git configuration applies. Refuse to use it if the task changed it. */
function assertIntact (worktree) {
  if (!existsSync(worktree.directory) || readLink(worktree.directory) !== worktree.link) {
    throw new Error('The worktree Git link changed. Inspect the task directory by hand')
  }
  const nested = findNestedRepository(worktree.directory)
  if (nested) {
    throw new Error(`The task created a Git repository inside the worktree (${nested}). ` +
      'Git would apply its configuration, so inspect the task directory by hand')
  }
}

/** A nested `.git` carries its own configuration, which may name programs for Git to run. */
function findNestedRepository (root) {
  const queue = ['']
  while (queue.length) {
    const relative = queue.pop()
    for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
      const path = join(relative, entry.name)
      if (entry.name.toLowerCase() === '.git') {
        if (relative) return path
      } else if (entry.isDirectory()) queue.push(path)
    }
  }
  return null
}

/** Keep the changes recoverable on the task branch and describe them against the recorded base. */
export async function checkpoint (worktree, message) {
  assertIntact(worktree)
  const cwd = worktree.directory
  await git(cwd, ['add', '-A'])
  if (await git(cwd, ['status', '--porcelain', '--ignore-submodules=all'])) {
    await git(cwd, ['-c', 'user.name=NightShift', '-c', 'user.email=nightshift@localhost',
      'commit', '--no-verify', '-m', message])
  }
  const head = await git(cwd, ['rev-parse', 'HEAD'])
  const range = `${worktree.baseCommit}..${head}`
  const names = await git(cwd, ['diff', '--name-status', '--no-renames', '--ignore-submodules=all', range])
  const diff = await git(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all', range])
  return {
    headCommit: head,
    files: (names ? names.split('\n') : []).slice(0, FILES_LIMIT).map(line => {
      const [status, ...path] = line.split('\t')
      return { status, path: path.join('\t') }
    }),
    diff: diff.slice(0, DIFF_LIMIT),
    diffTruncated: diff.length > DIFF_LIMIT || names.split('\n').length > FILES_LIMIT
  }
}

/**
 * Remove a finished task worktree. The task branch stays in the owner's repository.
 * Refuses when the directory holds anything that is not on that branch, and reports success only once it is gone.
 * Files the repository ignores, such as build output and installed dependencies, go with the directory.
 */
export async function removeWorktree (worktree) {
  const { directory, branch } = worktree
  if (!existsSync(directory)) return
  assertIntact(worktree)
  if (await git(directory, ['status', '--porcelain', '--ignore-submodules=all'])) {
    throw new Error('It holds changes that are not on the task branch. Inspect it by hand')
  }
  const common = await git(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const head = await git(directory, ['rev-parse', 'HEAD'])
  const tip = await git(common, ['rev-parse', '--verify', '--end-of-options', `refs/heads/${branch}`])
  if (head !== tip) throw new Error(`Its commit is not the tip of ${branch}. Inspect it by hand`)
  // No prune here: it would also drop the owner's other worktrees whose directories are missing for now.
  await git(common, ['worktree', 'remove', directory])
  const listed = await git(common, ['worktree', 'list', '--porcelain'])
  if (existsSync(directory) || listed.split('\n').includes(`worktree ${directory}`)) {
    throw new Error('Git did not remove it')
  }
}
