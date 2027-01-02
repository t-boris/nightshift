// Build an exact revision, prove what it serves in an environment of its own, then put it in place
// of the local installation with a way back (F65). The database volume is never removed here.
//   node scripts/release.mjs verify [revision] [--check "<command>"] [--package <NightShift.app>]
//   node scripts/release.mjs check-package <NightShift.app> [revision]
//   node scripts/release.mjs promote [revision] [--check "<command>"]
//   node scripts/release.mjs rollback
// The command of --check runs against the candidate, with its address in NIGHTSHIFT_URL.
// --package and check-package fail when the Mac package was not built from that commit and a clean tree (#103).
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALWAYS_SERVED, manifestAssets, moduleImports, pageAssets } from './page-assets.mjs'
import { checkPackage } from './package-revision.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const PROJECT = process.env.NIGHTSHIFT_PROJECT || 'nightshift'
const PORT = process.env.NIGHTSHIFT_PORT || '4317'
const CANDIDATE_PORT = process.env.NIGHTSHIFT_CANDIDATE_PORT || '4398'
const image = tag => `${PROJECT}-web:${tag}`

const out = (command, args, options) => execFileSync(command, args, { cwd: root, encoding: 'utf8', ...options }).trim()
const git = (...args) => out('git', args)
const fullCommit = revision => git('rev-parse', `${revision}^{commit}`)

function compose (project, directory, args, env) {
  const result = spawnSync('docker', ['compose', '-p', project, ...args],
    { cwd: directory, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } })
  if (result.status !== 0) throw new Error(`docker compose ${args[0]} failed`)
}

/** Health, the revision actually served and the page itself. A wrong version is a failed release. */
async function served (port, revision, check) {
  const url = `http://127.0.0.1:${port}`
  for (let attempt = 0; ; attempt++) {
    const health = await fetch(`${url}/api/health`).then(r => r.ok).catch(() => false)
    if (health) break
    if (attempt > 120) throw new Error('The service did not become ready')
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  const answer = await fetch(`${url}/api/version`).then(r => r.ok ? r.json() : {}).catch(() => ({}))
  if (revision && answer.revision !== revision) {
    throw new Error(`Serves revision ${answer.revision ?? 'unknown'}, not ${revision}`)
  }
  const page = await fetch(url)
  if (!page.ok) throw new Error('The page is not served')
  // Everything the page loads, what those modules import (also from subfolders) and what the manifest names must be
  // in the image too. A page that cannot load its modules stays empty while the service reports that it is ready.
  const wanted = [...new Set([...pageAssets(await page.text()), ...ALWAYS_SERVED])]
  for (const file of wanted) {
    const response = await fetch(url + file)
    if (!response.ok) throw new Error(`${file} is not served`)
    const more = file.endsWith('.js') ? moduleImports(file, await response.text())
      : file.endsWith('.webmanifest') ? manifestAssets(await response.text()) : []
    for (const path of more) if (!wanted.includes(path)) wanted.push(path)
  }
  if (check) {
    const result = spawnSync(check, { shell: true, stdio: 'inherit', env: { ...process.env, NIGHTSHIFT_URL: url } })
    if (result.status !== 0) throw new Error(`The feature check exited with code ${result.status}`)
  }
}

/** Build the committed revision, never the working tree, and run it beside the installation on an empty database. */
async function verify (revision, check, app) {
  // The package is checked first: it needs no container and a wrong one is the quickest failure.
  if (app) console.log(`Package built from ${checkPackage(app, fullCommit(revision)).commit}`)
  const directory = mkdtempSync(join(tmpdir(), 'ns-release-'))
  const project = `${PROJECT}-candidate`
  const env = { NIGHTSHIFT_PORT: CANDIDATE_PORT, NIGHTSHIFT_REVISION: revision, NIGHTSHIFT_IMAGE: image(revision) }
  try {
    git('worktree', 'add', '--detach', '--quiet', directory, revision)
    compose(project, directory, ['up', '-d', '--build'], env)
    await served(CANDIDATE_PORT, revision, check)
    console.log(`Verified ${revision}`)
  } finally {
    try { compose(project, directory, ['down', '-v'], env) } catch {}
    try { git('worktree', 'remove', '--force', directory) } catch {}
    rmSync(directory, { recursive: true, force: true })
  }
}

const exists = tag => spawnSync('docker', ['image', 'inspect', image(tag)], { stdio: 'ignore' }).status === 0

/** Serve the image with this tag. An older build is told that the database may be ahead of it. */
function start (tag, revision, allowNewer) {
  compose(PROJECT, root, ['up', '-d', '--no-build'], {
    NIGHTSHIFT_PORT: PORT,
    NIGHTSHIFT_IMAGE: image(tag),
    NIGHTSHIFT_REVISION: revision ?? '',
    NIGHTSHIFT_ALLOW_NEWER_SCHEMA: allowNewer ? '1' : ''
  })
}

/** Remember the image that serves now, before anything replaces it. */
function keepPrevious () {
  const container = out('docker', ['compose', '-p', PROJECT, 'ps', '-q', 'web'])
  if (!container) return false
  out('docker', ['tag', out('docker', ['inspect', '-f', '{{.Image}}', container]), image('previous')])
  return true
}

async function rollback () {
  if (!exists('previous')) throw new Error('There is no previous build to return to')
  start('previous', null, true)
  await served(PORT)
  console.log('The previous build serves again. Saved records are unchanged')
}

async function promote (revision, check) {
  await verify(revision, check)
  const kept = keepPrevious()
  try {
    start(revision, revision, false)
    await served(PORT, revision)
    console.log(`Promoted ${revision}`)
  } catch (error) {
    if (kept) await rollback()
    throw new Error(`Promotion failed: ${error.message}`)
  }
}

const args = process.argv.slice(2)
const at = args.indexOf('--check')
const check = at >= 0 ? args.splice(at, 2)[1] : null
const packageAt = args.indexOf('--package')
const app = packageAt >= 0 ? args.splice(packageAt, 2)[1] : null
const [command, named] = args
try {
  const revision = () => git('rev-parse', '--short=12', `${named ?? 'HEAD'}^{commit}`)
  if (command === 'verify') await verify(revision(), check, app)
  else if (command === 'promote') await promote(revision(), check)
  else if (command === 'rollback') await rollback()
  else if (command === 'check-package' && named) {
    const info = checkPackage(named, fullCommit(args[2] ?? 'HEAD'))
    console.log(`Package built from ${info.commit}`)
  } else throw new Error('Use: release.mjs verify [revision] [--check "<command>"] [--package <app>], check-package <app> [revision], promote [revision], or rollback')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
