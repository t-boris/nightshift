import { githubCloneAddress, isRepositoryAddress } from '../shared/address.mjs'
// Task worktrees (F58). The owner's checkout, branch and uncommitted files are never modified.
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

/** Read the configured origin before local Git URL rewrites, without exposing embedded credentials.
 * Returns undefined when Git could not be read so a transient error never wipes a known address. */
export async function gitAddress (path) {
  try {
    const address = await git(path, ['config', '--local', '--get', 'remote.origin.url'])
    return isRepositoryAddress(address) ? address : null
  } catch (error) {
    // Exit code 1 means remote.origin.url is absent; anything else is an unreadable/transient failure.
    return error?.code === 1 ? null : undefined
  }
}

/** Resolve a path chosen by the owner to the root of a repository with at least one commit. */
export async function inspectRepository (path) {
  const top = await git(path, ['rev-parse', '--show-toplevel']).catch(error => {
    if (/not a git repository|must be run in a work tree|cannot change to/i.test(error.stderr ?? '')) {
      throw new Error(`${path} is not a folder with a Git repository`)
    }
    throw error
  })
  const root = realpathSync(top)
  await git(root, ['rev-parse', '--verify', 'HEAD^{commit}']).catch(() => {
    throw new Error(`The repository in ${root} has no commits yet. Make a first commit, then add it`)
  })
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
export async function continueWorktree ({ repository, directory, branch, baseCommit, previous, transferredHead }) {
  if (!/^nightshift\/task-[a-z0-9-]+$/.test(branch) || !/^[0-9a-f]{40,64}$/.test(baseCommit)) {
    throw new Error('The earlier task branch is not one NightShift created')
  }
  if (previous && previous.branch === branch && existsSync(previous.directory)) {
    assertIntact(previous)
    const current = await git(previous.directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (current !== branch) throw new Error(`The earlier worktree is no longer on ${branch}`)
    return previous
  }
  if (transferredHead) {
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(transferredHead)) throw new Error('Invalid revision of the transferred branch')
    const local = await branchHead(repository, branch).catch(() => null)
    if (local && local !== transferredHead) throw new Error('The transferred branch differs from its recorded revision')
    if (!local) await git(repository, ['worktree', 'add', '-b', branch, directory, transferredHead])
    else await git(repository, ['worktree', 'add', directory, branch])
  } else {
    await git(repository, ['rev-parse', '--verify', '--end-of-options', `refs/heads/${branch}`])
    await git(repository, ['worktree', 'add', directory, branch])
  }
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
  if (!branch) {
    // A detached worktree was made to run a check. It holds nothing that is kept.
    const main = await git(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    await git(main, ['worktree', 'remove', '--force', directory])
    return
  }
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

const IDENTITY = ['-c', 'user.name=NightShift', '-c', 'user.email=nightshift@localhost']
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
const COMMIT = /^[0-9a-f]{40,64}$/

/** The commit a local branch points at. */
export async function branchHead (repository, branch) {
  if (!BRANCH.test(branch ?? '')) throw new Error(`Not a branch name: ${branch}`)
  return git(repository, ['rev-parse', '--verify', '--end-of-options', `refs/heads/${branch}^{commit}`])
}

/** A worktree on an exact revision with no branch, for running a check. */
export async function createDetached ({ repository, directory, revision }) {
  const commit = await git(repository, ['rev-parse', '--verify', '--end-of-options', `${revision || 'HEAD'}^{commit}`])
  await git(repository, ['worktree', 'add', '--detach', directory, commit])
  return { directory: realpathSync(directory), branch: null, baseCommit: commit, link: readLink(directory) }
}

/**
 * Save the current files as a commit under a private ref, without touching the branch or the index
 * the agent is using. Returns null when nothing changed since `previous`.
 */
export async function snapshot (worktree, ref, previous) {
  assertIntact(worktree)
  const directory = mkdtempSync(join(tmpdir(), 'ns-index-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') }
  const indexed = async args =>
    (await run('git', [...SAFE, ...IDENTITY, '-C', worktree.directory, ...args], { env })).stdout.trim()
  try {
    await indexed(['read-tree', 'HEAD'])
    await indexed(['add', '-A'])
    const tree = await indexed(['write-tree'])
    const head = await indexed(['rev-parse', 'HEAD'])
    if (tree === await indexed(['rev-parse', `${previous ?? head}^{tree}`])) return null
    const commit = await indexed(['commit-tree', tree, '-p', head, '-m', 'NightShift checkpoint'])
    await indexed(['update-ref', ref, commit])
    return commit
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * Push to the one destination the owner authorized, and confirm it by reading the remote.
 * A remote whose address changed since it was authorized is not written to.
 */
export async function push (repository, { remote, url }, commit, ref) {
  try {
    const current = await git(repository, ['remote', 'get-url', '--push', remote])
    if (current !== url) throw new Error(`Remote "${remote}" now points elsewhere. Authorize it again`)
    let failure = null
    await git(repository, ['push', '--no-verify', remote, `${commit}:${ref}`]).catch(error => { failure = error })
    // An acknowledgment may be lost. What the remote holds is the answer.
    const listed = await git(repository, ['ls-remote', remote, ref])
    if (listed.split('\t')[0] !== commit) throw failure ?? new Error('The remote does not hold the commit')
    return { remote, commit, ok: true }
  } catch (error) {
    return { remote, commit, ok: false, error: String(error.stderr || error.message).trim().slice(0, 300) }
  }
}

/** Publish only a task branch, and send the person to GitHub to review and submit the pull request. */
export async function publishTaskBranch (repository, { number, branch, commit, base, forkOwner }) {
  const upstream = githubCloneAddress(await gitAddress(repository))
  if (!upstream) throw new Error('This repository does not have a GitHub origin.')
  const [owner, name] = new URL(upstream).pathname.slice(1, -4).split('/')
  if (forkOwner && !/^[a-z0-9][a-z0-9-]{0,38}$/i.test(forkOwner)) throw new Error('Enter your GitHub username for a fork.')
  if (!Number.isSafeInteger(number) || !new RegExp(`^nightshift/task-${number}-[a-z0-9]+$`).test(branch ?? '') ||
      !/^[0-9a-f]{40,64}$/.test(commit ?? '')) throw new Error('There is no checked NightShift task branch to publish.')
  await git(repository, ['check-ref-format', `refs/heads/${base}`])
  const ref = `refs/heads/${branch}`
  if (await git(repository, ['rev-parse', '--verify', ref]) !== commit) throw new Error('The branch changed since the task checked it. Run its checks again first.')
  const destination = forkOwner && forkOwner.toLowerCase() !== owner ? `https://github.com/${forkOwner}/${name}.git` : upstream
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https' }
  const remote = args => run('git', [...SAFE, '-c', 'http.followRedirects=false', '-C', repository, ...args], { env, timeout: 60_000 })
  try {
    // An interrupted response is harmless when the expected commit actually reached the branch.
    await remote(['push', '--no-verify', '--', destination, `${commit}:${ref}`]).catch(() => {})
    const { stdout } = await remote(['ls-remote', '--', destination, ref])
    if (stdout.trim().split('\t')[0] !== commit) throw new Error('The GitHub branch does not contain the checked commit')
  } catch {
    throw new Error('GitHub could not confirm the branch. Check that Git is signed in on this Mac and that you can write to the repository or fork.')
  }
  const head = destination === upstream ? encodeURIComponent(branch) : `${encodeURIComponent(forkOwner)}:${encodeURIComponent(branch)}`
  return { url: `https://github.com/${owner}/${name}/compare/${encodeURIComponent(base)}...${head}?expand=1` }
}

/** Where a branch is checked out, if anywhere. */
async function checkoutOf (repository, branch) {
  const listed = await git(repository, ['worktree', 'list', '--porcelain'])
  for (const block of listed.split('\n\n')) {
    const lines = block.split('\n')
    if (lines.includes(`branch refs/heads/${branch}`)) return lines[0].slice('worktree '.length)
  }
  return null
}

/**
 * Move a branch forward from `from` to `to`. In a checkout this is a fast-forward merge, which Git
 * refuses rather than overwrite the owner's uncommitted files.
 */
async function advance (repository, branch, from, to) {
  const checkout = await checkoutOf(repository, branch)
  if (!checkout) {
    await git(repository, ['update-ref', `refs/heads/${branch}`, to, from])
  } else {
    if (await git(checkout, ['rev-parse', 'HEAD']) !== from) throw new Error(`${branch} moved while being updated`)
    try {
      await git(checkout, ['merge', '--ff-only', '--quiet', to])
    } catch (error) {
      throw new Error(`Your checkout of ${branch} has changes this would overwrite. Commit or move them first. ` +
        String(error.stderr || '').trim().slice(0, 300))
    }
  }
}

async function commitTree (repository, tree, parent, message) {
  const configured = await git(repository, ['config', 'user.email']).catch(() => '')
  return git(repository, [...(configured ? [] : IDENTITY), 'commit-tree', tree, '-p', parent, '-m', message])
}

/**
 * Squash a reviewed revision onto the reviewed base. Refuses when the task branch or the base branch
 * is not where the review saw it. A merge that already happened is reported, not repeated.
 */
export async function integrate (repository, { into, branch, head, base, message }) {
  if (!COMMIT.test(head ?? '') || !COMMIT.test(base ?? '')) throw new Error('The reviewed revisions are not named')
  const current = await branchHead(repository, into)
  const trailer = `reviewed at ${head}`
  const found = await git(repository, ['log', '--format=%H', '--fixed-strings', `--grep=${trailer}`, `${base}..${current}`])
  if (found) return found.split('\n').at(-1)
  if (await branchHead(repository, branch) !== head) throw new Error('The task branch changed after the review')
  if (current !== base) throw new Error(`${into} moved after the review. Refresh the task and review it again`)
  // The head descends from the base, so its tree is exactly what was reviewed and tested.
  await git(repository, ['merge-base', '--is-ancestor', base, head])
  const commit = await commitTree(repository, `${head}^{tree}`, base, message)
  await advance(repository, into, base, commit)
  return commit
}

/** Bring the current base into a task branch. A conflict leaves the branch as it was. */
export async function mergeBase (worktree, into) {
  assertIntact(worktree)
  const base = await branchHead(worktree.directory, into)
  try {
    await git(worktree.directory, [...IDENTITY, 'merge', '--no-edit', '--no-verify', base])
  } catch (error) {
    const files = await git(worktree.directory, ['diff', '--name-only', '--diff-filter=U']).catch(() => '')
    await git(worktree.directory, ['merge', '--abort']).catch(() => {})
    throw new Error(files
      ? `${into} conflicts with this change in: ${files.split('\n').join(', ')}`
      : `Could not merge ${into}: ${String(error.stderr || error.message).trim()}`)
  }
  return base
}

/**
 * Commit one documentation file onto a branch. The same content already there counts as published.
 * Different content at that path is a conflict and nothing is written.
 */
export async function publishFile (repository, { into, path, content, message }) {
  if (!/^docs\/decisions\/[A-Za-z0-9._-]+\.md$/.test(path ?? '')) throw new Error('Decisions are written under docs/decisions')
  const head = await branchHead(repository, into)
  const directory = mkdtempSync(join(tmpdir(), 'ns-index-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') }
  const indexed = async args => (await run('git', [...SAFE, '-C', repository, ...args], { env })).stdout.trim()
  try {
    const file = join(directory, 'content')
    writeFileSync(file, content)
    const blob = await indexed(['hash-object', '-w', '--no-filters', file])
    const existing = await git(repository, ['rev-parse', '--verify', '--quiet', `${head}:${path}`]).catch(() => '')
    if (existing === blob) return git(repository, ['log', '-1', '--format=%H', head, '--', path])
    if (existing) throw new Error(`${path} already has different content. Nothing was overwritten`)
    await indexed(['read-tree', head])
    await indexed(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`])
    const commit = await commitTree(repository, await indexed(['write-tree']), head, message)
    await advance(repository, into, head, commit)
    return commit
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
