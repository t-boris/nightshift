// The working folder: every Git repository directly inside it, or directly inside one of its project folders
// (`<working folder>/<project>/<repository>`), is offered to the site, and new ones are cloned or created there.
// Repositories permitted one by one outside it are left alone.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { githubCloneAddress, isFolderName, isRepositoryAddress } from '../shared/address.mjs'
import { DEFAULT_DESTINATIONS } from '../shared/agents.mjs'
import { git, inspectRepository } from './git.mjs'
import { readJson, writeJson } from './state.mjs'

const run = promisify(execFile)
const CLONE_MS = 10 * 60 * 1000
const settingsFile = home => join(home, 'workspace.json')
const repositoriesFile = home => join(home, 'repositories.json')

export const workspaceOf = home => readJson(settingsFile(home), { path: null, excluded: [] })

export function setWorkspace (home, path) {
  if (path !== null) {
    if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error(`${path} is not a folder`)
    path = realpathSync(path)
  }
  writeJson(settingsFile(home), { ...workspaceOf(home), path })
  return path
}

/** A repository the owner removed by hand is not picked up again until it is added again. */
export function exclude (home, path, excluded) {
  const settings = workspaceOf(home)
  const others = settings.excluded.filter(p => p !== path)
  writeJson(settingsFile(home), { ...settings, excluded: excluded ? [...others, path] : others })
}

/**
 * Where a repository's material may be sent. One found in the working folder follows the agents that
 * are ready on this computer, unless the owner narrowed it.
 */
export function destinationsOf (repository, agents = []) {
  if (repository.destinations) return repository.destinations
  if (!repository.auto) return DEFAULT_DESTINATIONS
  return [...new Set(agents.filter(a => a.available).map(a => a.destination))]
}

/** The folders directly inside one, without hidden ones and without what cannot be read. */
function folders (path) {
  try {
    return readdirSync(path, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.'))
  } catch {
    return []
  }
}

/** The folder a project's manager works in: the folder of the project in the working folder, created when needed. */
export function projectDirectory (home, folder) {
  return ensureProjectDirectory(workspaceOf(home).path, folder).directory
}

function ensureProjectDirectory (path, folder) {
  if (!path) throw new Error('No working folder is set on this computer. Choose one in the NightShift app')
  if (!isFolderName(folder)) throw new Error('That folder name is not allowed')
  const directory = join(path, folder)
  if (lstatSync(directory, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('The project folder points to another folder. Choose a real folder inside the working folder')
  // A repository that happens to be named like the project is not its folder.
  if (existsSync(join(directory, '.git'))) throw new Error(`${folder} is a repository itself, so it cannot be the folder of a project`)
  const created = Boolean(mkdirSync(directory, { recursive: true }))
  return { directory, created }
}

/** Readiness evidence comes from the manager’s own folder, without following links or running project code. */
export function projectReadiness (directory) {
  const repositories = folders(directory).flatMap(entry => {
    const path = join(directory, entry.name)
    const files = readdirSync(path, { withFileTypes: true })
    if (!files.some(file => file.name === '.git' && (file.isDirectory() || file.isFile()))) return []
    const names = files.filter(file => file.isFile()).map(file => file.name)
    const docs = names.some(name => /^readme(?:\.|$)/i.test(name))
    const build = names.filter(name => /^(package\.json|Makefile|pyproject\.toml|Cargo\.toml|go\.mod|Package\.swift|pom\.xml|build\.gradle(?:\.kts)?)$/.test(name))
    const github = files.some(file => file.name === '.github' && file.isDirectory())
    const actions = github && lstatSync(join(path, '.github', 'workflows'), { throwIfNoEntry: false })?.isDirectory()
    return [`${entry.name}: ${docs ? 'README found' : 'README missing'}, ${build.join(', ') || 'no usual build file found'}, ${actions ? 'GitHub Actions files found' : 'no GitHub Actions folder found'}`]
  })
  return ['### Project readiness', '', `- Working folder: ${directory}`, ...(repositories.length ? repositories.slice(0, 8).map(info => `- ${info}`)
    : ['- No Git repository in this folder. Add one in the project’s Repositories settings.']),
  ...(repositories.length > 8 ? [`- ${repositories.length - 8} more repositories`] : []), '- Local tests and CI were not run.'].join('\n')
}

/** Bring the permitted repositories in line with the folder. Returns those that are no longer there. */
export async function reconcile (home) {
  const { path, excluded } = workspaceOf(home)
  const found = []
  const consider = async (child, name) => {
    const repository = await inspectRepository(child).catch(() => null)
    if (repository && !excluded.includes(repository.path)) found.push({ ...repository, name })
  }
  if (path && existsSync(path)) {
    for (const entry of folders(path)) {
      const child = join(path, entry.name)
      // Only a folder with its own .git. Git would otherwise report a repository that merely contains it.
      if (existsSync(join(child, '.git'))) { await consider(child, entry.name); continue }
      // Any other folder is a project folder: the repositories directly in it belong to the workspace too.
      for (const inner of folders(child)) {
        if (existsSync(join(child, inner.name, '.git'))) await consider(join(child, inner.name), `${entry.name}/${inner.name}`)
      }
    }
  }
  // Read and written without waiting in between, so that a command run meanwhile is not lost.
  const known = readJson(repositoriesFile(home), [])
  const there = new Set(found.map(r => r.path))
  const gone = known.filter(r => r.auto && !there.has(r.path))
  const added = found.filter(r => !known.some(k => k.path === r.path))
    .map(r => ({ name: r.name, path: r.path, branch: r.branch, auto: true }))
  if (gone.length || added.length) writeJson(repositoriesFile(home), [...known.filter(r => !gone.includes(r)), ...added])
  return gone
}

const environment = () => ({
  ...process.env,
  // No prompts: the owner's stored Git access is used, or the clone fails and says so.
  GIT_TERMINAL_PROMPT: '0',
  GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes',
  GIT_ALLOW_PROTOCOL: process.env.NIGHTSHIFT_GIT_PROTOCOLS ?? 'https:ssh'
})

async function cloneGitHub (url, target, { token }) {
  if (token != null && !/^ghu_[\w]+$/.test(token)) throw new Error('NightShift received invalid GitHub authorization. Reconnect GitHub in your profile.')
  const origin = 'https://github.com/'
  const rules = [
    ['credential.helper', ''], ['http.followRedirects', 'false'], ['core.hooksPath', '/dev/null'],
    ...(token ? [[`http.${origin}.extraheader`, `Authorization: Basic ${Buffer.from('x-access-token:' + token).toString('base64')}`]] : [])
  ]
  const env = {
    PATH: process.env.PATH, LANG: process.env.LANG, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: String(rules.length),
    ...Object.fromEntries(rules.flatMap(([key, value], n) => [[`GIT_CONFIG_KEY_${n}`, key], [`GIT_CONFIG_VALUE_${n}`, value]]))
  }
  try {
    await run('git', ['clone', '--no-recurse-submodules', '--', url, target], { env, timeout: CLONE_MS, maxBuffer: 8 * 1024 * 1024 })
  } catch {
    throw new Error(token ? 'GitHub could not clone this repository. Check that the NightShift GitHub App can read it and that your connected GitHub account has access.'
      : 'GitHub could not clone this repository anonymously. For a private repository, connect GitHub in your NightShift profile and grant repository access.')
  }
}

/** Clone or create one repository inside the working folder. Returns its path. */
export async function addToWorkspace (home, { kind, url, name, folder }, github = null) {
  const { path: workspace } = workspaceOf(home)
  if (!workspace) throw new Error('No working folder is set on this computer. Choose one in the NightShift app')
  if (!isFolderName(name) || (folder !== undefined && !isFolderName(folder))) throw new Error('That folder name is not allowed')
  if (kind === 'clone' && !isRepositoryAddress(url)) throw new Error('That is not an https or ssh Git address')
  const gitHubUrl = github && githubCloneAddress(url)
  if (github && (!gitHubUrl || gitHubUrl !== github.url)) throw new Error('GitHub did not authorize this repository address.')
  // A project's repositories live together in the folder of the project.
  const { directory: parent, created } = folder ? ensureProjectDirectory(workspace, folder) : { directory: workspace }
  const target = join(parent, name)
  if (dirname(target) !== parent || dirname(parent) !== workspace && parent !== workspace) throw new Error('That folder name is not allowed')

  const existing = lstatSync(target, { throwIfNoEntry: false })
  if (existing) {
    if (!existing.isDirectory()) throw new Error(`${name} exists and is not an ordinary folder in this project`)
    // A request answered twice, for example after a restart, finds its own earlier clone.
    const origin = kind === 'clone' && await git(target, ['config', '--get', 'remote.origin.url']).catch(() => null)
    if (origin !== url && (!gitHubUrl || githubCloneAddress(origin) !== gitHubUrl)) throw new Error(`${name} already exists in the working folder. Nothing was changed`)
  } else {
    mkdirSync(target)
    try {
      if (kind === 'clone') {
        if (gitHubUrl) await cloneGitHub(gitHubUrl, target, github)
        else await run('git', ['-c', 'core.hooksPath=/dev/null', 'clone', '--no-recurse-submodules', '--', url, target],
          { env: environment(), timeout: CLONE_MS, maxBuffer: 8 * 1024 * 1024 })
      } else {
        writeFileSync(join(target, 'README.md'), `# ${name}\n`)
        await git(target, ['init', '-b', 'main'])
        await git(target, ['add', 'README.md'])
        await git(target, ['commit', '-m', 'Start the project'])
      }
    } catch (error) {
      // The folder did not exist before, so what is there now is only the unfinished attempt.
      rmSync(target, { recursive: true, force: true })
      if (created) {
        // Only remove the directory we created, and only if nothing else was added there.
        try { rmdirSync(parent) } catch {}
      }
      if (madeParent) rmSync(parent, { recursive: true, force: true })
      throw new Error((error.stderr || error.message).trim().split('\n').slice(-3).join(' '))
    }
  }
  const { path } = await inspectRepository(target)
  exclude(home, path, false)
  await reconcile(home)
  return path
}
