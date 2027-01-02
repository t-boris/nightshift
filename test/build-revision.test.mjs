// The revision a packaged Mac app was built from (#103): written into the package at build time, reported by the
// executor inside it with no Git and no environment, compared with the site, marked when the tree was not clean,
// checked by the release, and shown by the window. The package is a copy of the executor in a folder laid out like
// Contents/Resources of the .app, so no Rust or model is needed. Git, the CLI and a real site are used.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BUILD_INFO_FILE, describeBuild, parseBuildInfo, readBuildInfo, serializeBuildInfo } from '../executor/build-info.mjs'
import { describeTree, writeBuildInfo } from '../desktop/build-info.mjs'
import { checkPackage } from '../scripts/package-revision.mjs'
import { buildView, copyBuild } from '../desktop/ui/build.js'
import { createDatabase, root, Service } from './helpers.mjs'

const GIT = ['-c', 'user.name=t', '-c', 'user.email=t@example.test']
const git = (directory, ...args) => {
  const done = spawnSync('git', ['-C', directory, ...GIT, ...args], { encoding: 'utf8' })
  assert.equal(done.status, 0, done.stderr)
  return done.stdout.trim()
}

let scratch, site, otherSite

/** A small repository with the folders the package copies, one commit. */
function repository (name, { commits = 1 } = {}) {
  const directory = join(scratch, name)
  for (const folder of ['executor', 'shared', 'skills', 'desktop']) mkdirSync(join(directory, folder), { recursive: true })
  writeFileSync(join(directory, 'executor/cli.mjs'), '// program\n')
  writeFileSync(join(directory, 'shared/a.mjs'), '// shared\n')
  writeFileSync(join(directory, 'skills/a.md'), 'skill\n')
  writeFileSync(join(directory, '.gitignore'), 'node_modules/\n*.log\n')
  git(directory, 'init', '--quiet', '-b', 'main')
  git(directory, 'add', '-A')
  for (let i = 0; i < commits; i++) {
    writeFileSync(join(directory, 'CHANGELOG.md'), `change ${i}\n`)
    git(directory, 'add', '-A')
    git(directory, 'commit', '--quiet', '-m', `commit ${i}`)
  }
  return directory
}

/** The folder of a package: what Contents/Resources holds, with the build file the build wrote. Git is never there. */
function packageOf (name, info) {
  const resources = join(scratch, name, 'NightShift.app', 'Contents', 'Resources')
  mkdirSync(resources, { recursive: true })
  for (const part of ['executor', 'shared']) cpSync(join(root, part), join(resources, part), { recursive: true })
  cpSync(join(root, 'package.json'), join(resources, 'package.json'))
  if (info) writeFileSync(join(resources, BUILD_INFO_FILE), serializeBuildInfo(info))
  return { app: join(scratch, name, 'NightShift.app'), resources, cli: join(resources, 'executor', 'cli.mjs') }
}

/**
 * Run the executor program of a package, with a home of its own. `env` may add to the environment, never to the files.
 * Not synchronous: the site of these tests runs in this process, and a blocked process cannot answer its own program.
 */
function run (cli, home, args, env = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [cli, ...args], { env: { ...process.env, NIGHTSHIFT_HOME: home, ...env } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('close', status => resolve({ status, stdout, stderr }))
  })
}
const version = (cli, home, ...args) => run(cli, home, ['version', ...args])

const COMMIT = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)

before(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'ns-build-revision-'))
  site = new Service(await createDatabase('ns_build_revision'), { commit: COMMIT })
  await site.start()
  otherSite = new Service(await createDatabase('ns_build_revision_other'), { commit: OTHER })
  await otherSite.start()
})
after(async () => {
  await site.stop()
  await otherSite.stop()
  rmSync(scratch, { recursive: true, force: true })
})

async function pair (cli, home, service) {
  await service.signIn()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const done = await run(cli, home, ['pair', service.url, code, '--name', 'Test Mac'])
  assert.equal(done.status, 0, done.stdout + done.stderr)
}

// ─── the value written at build time (criteria 3, 4, 5) ─────────────────────────────────────────────────────────

test('a clean tree is written as its full commit, and two builds of one commit write the same bytes', () => {
  const repo = repository('clean')
  const head = git(repo, 'rev-parse', 'HEAD')
  assert.deepEqual(describeTree(repo), { commit: head, dirty: false })
  const first = join(scratch, 'first.json')
  const second = join(scratch, 'second.json')
  writeBuildInfo(repo, first)
  writeBuildInfo(repo, second)
  assert.equal(readFileSync(first, 'utf8'), readFileSync(second, 'utf8'), 'no time, path or machine in the file')
  assert.deepEqual(parseBuildInfo(readFileSync(first, 'utf8')), { commit: head, dirty: false })
  assert.match(head, /^[0-9a-f]{40}$/)
})

test('two different commits give two different values', () => {
  const one = repository('commit-one')
  const two = repository('commit-two', { commits: 2 })
  assert.notEqual(describeTree(one).commit, describeTree(two).commit)
  const before = describeTree(two).commit
  writeFileSync(join(two, 'CHANGELOG.md'), 'a later change\n')
  git(two, 'add', '-A')
  git(two, 'commit', '--quiet', '-m', 'later')
  assert.notEqual(describeTree(two).commit, before)
  assert.equal(describeTree(two).dirty, false, 'a new commit is clean again')
})

test('anything that is not committed marks the build dirty: edits, new files, staged changes, ignored files in the package', () => {
  const repo = repository('dirty')
  const cases = [
    ['an edited tracked file', () => writeFileSync(join(repo, 'executor/cli.mjs'), '// changed\n'), () => git(repo, 'checkout', '--', 'executor/cli.mjs')],
    ['a new file Git does not know', () => writeFileSync(join(repo, 'new.txt'), 'x\n'), () => rmSync(join(repo, 'new.txt'))],
    ['a staged change', () => { writeFileSync(join(repo, 'shared/a.mjs'), '// staged\n'); git(repo, 'add', 'shared/a.mjs') }, () => { git(repo, 'reset', '--quiet', '--hard') }],
    ['a deleted file', () => rmSync(join(repo, 'skills/a.md')), () => git(repo, 'checkout', '--', 'skills/a.md')],
    // An ignored file inside a folder the package copies still ends up in the package.
    ['an ignored file inside the executor folder', () => writeFileSync(join(repo, 'executor/notes.log'), 'x\n'), () => rmSync(join(repo, 'executor/notes.log'))]
  ]
  assert.equal(describeTree(repo).dirty, false, 'the starting point is clean')
  for (const [what, make, undo] of cases) {
    make()
    assert.equal(describeTree(repo).dirty, true, `${what} makes the build dirty`)
    undo()
    assert.equal(describeTree(repo).dirty, false, `${what} is undone`)
  }
  // What a build generates and Git ignores outside the package is not a change of the commit.
  mkdirSync(join(repo, 'node_modules/x'), { recursive: true })
  writeFileSync(join(repo, 'node_modules/x/index.js'), 'x\n')
  writeFileSync(join(repo, 'desktop/build.log'), 'x\n')
  assert.equal(describeTree(repo).dirty, false)
})

test('a tree without Git has no honest value, so the build stops instead of writing one', () => {
  const plain = join(scratch, 'plain')
  mkdirSync(plain)
  assert.throws(() => describeTree(plain), /not a Git checkout/)
  // The real entry point, run the way tauri runs it, fails with a message and writes nothing.
  const copy = join(scratch, 'no-git-copy')
  mkdirSync(join(copy, 'desktop'), { recursive: true })
  mkdirSync(join(copy, 'executor'))
  cpSync(join(root, 'desktop/build-info.mjs'), join(copy, 'desktop/build-info.mjs'))
  cpSync(join(root, 'executor/build-info.mjs'), join(copy, 'executor/build-info.mjs'))
  const done = spawnSync(process.execPath, [join(copy, 'desktop/build-info.mjs')], { encoding: 'utf8', cwd: join(copy, 'desktop') })
  assert.equal(done.status, 1)
  assert.match(done.stderr, /not a Git checkout/)
  assert.equal(existsSync(join(copy, 'desktop/src-tauri/build-info.json')), false)
})

test('the build script writes the file the package takes, and its environment cannot change the value', () => {
  const repo = repository('entry')
  mkdirSync(join(repo, 'desktop'), { recursive: true })
  cpSync(join(root, 'desktop/build-info.mjs'), join(repo, 'desktop/build-info.mjs'))
  cpSync(join(root, 'executor/build-info.mjs'), join(repo, 'executor/build-info.mjs'))
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\n*.log\ndesktop/src-tauri/build-info.json\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '--quiet', '-m', 'script')
  const head = git(repo, 'rev-parse', 'HEAD')
  const done = spawnSync(process.execPath, ['build-info.mjs'], {
    encoding: 'utf8', cwd: join(repo, 'desktop'),
    env: { ...process.env, NIGHTSHIFT_BUILD_COMMIT: COMMIT, NIGHTSHIFT_COMMIT: COMMIT, NIGHTSHIFT_REVISION: COMMIT }
  })
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(parseBuildInfo(readFileSync(join(repo, 'desktop/src-tauri/build-info.json'), 'utf8')), { commit: head, dirty: false })
  assert.match(done.stdout, new RegExp(head))
  assert.equal(git(repo, 'status', '--porcelain'), '', 'the written file is not a change the next build would see (it is ignored)')
})

test('the build configuration carries the file into the package and writes it before every build', () => {
  const config = JSON.parse(readFileSync(join(root, 'desktop/src-tauri/tauri.conf.json'), 'utf8'))
  assert.equal(config.bundle.resources['build-info.json'], 'build-info.json', 'Contents/Resources/build-info.json, next to executor/')
  for (const key of ['beforeBuildCommand', 'beforeDevCommand']) {
    assert.match(config.build[key], /node build-info\.mjs/, `${key} writes the file`)
    assert.match(config.build[key], /^node share\.mjs && /, 'the shared modules come first, as before')
  }
  const ignored = spawnSync('git', ['-C', root, 'check-ignore', '-q', 'desktop/src-tauri/build-info.json'])
  assert.equal(ignored.status, 0, 'the generated file is ignored by Git, so writing it never makes the next build dirty')
})

// ─── what the executor inside a package says (criteria 2, 3, 4) ─────────────────────────────────────────────────

test('a copy without .git reports the commit written into it, not "not a Git checkout", and never asks Git or the environment', async () => {
  // The package sits inside a checkout of some other commit: a program that asked Git would find that one.
  const enclosing = repository('enclosing')
  const pack = packageOf('enclosing/inner', { commit: COMMIT, dirty: false })
  const home = join(scratch, 'home-plain')
  const other = repository('elsewhere', { commits: 2 })
  const trap = { GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other, NIGHTSHIFT_COMMIT: OTHER, NIGHTSHIFT_REVISION: OTHER }

  const json = JSON.parse((await run(pack.cli, home, ['version', '--json'], trap)).stdout)
  assert.equal(json.commit, COMMIT)
  assert.equal(json.source, 'package')
  assert.equal(json.dirty, false)
  assert.equal(json.sameAsSite, null, 'not paired: there is no site to compare with')
  assert.notEqual(git(enclosing, 'rev-parse', 'HEAD'), COMMIT)

  const text = await version(pack.cli, home)
  assert.equal(text.status, 0, text.stderr)
  assert.ok(text.stdout.includes(COMMIT.slice(0, 7)))
  assert.doesNotMatch(text.stdout, /not a Git checkout/)
  assert.ok(!text.stdout.includes('dirty'))
})

test('the program says whether the package is the same as the site, and a different site is not the same', async () => {
  const pack = packageOf('compare', { commit: COMMIT, dirty: false })
  const sameHome = join(scratch, 'home-same')
  await pair(pack.cli, sameHome, site)
  const same = JSON.parse((await version(pack.cli, sameHome, '--json')).stdout)
  assert.deepEqual([same.commit, same.site, same.sameAsSite], [COMMIT, COMMIT, true])
  assert.match((await version(pack.cli, sameHome)).stdout, /The site: .* - the same/)

  const differentHome = join(scratch, 'home-different')
  await pair(pack.cli, differentHome, otherSite)
  const different = JSON.parse((await version(pack.cli, differentHome, '--json')).stdout)
  assert.deepEqual([different.commit, different.site, different.sameAsSite], [COMMIT, OTHER, false])
  const text = (await version(pack.cli, differentHome)).stdout
  assert.doesNotMatch(text, /the same/)
  assert.match(text, /Install the app that was built from the revision the site runs/)
})

test('a build of uncommitted changes says so and is never the same as the commit the site runs', async () => {
  const pack = packageOf('dirty-package', { commit: COMMIT, dirty: true })
  const home = join(scratch, 'home-dirty')
  await pair(pack.cli, home, site)
  const json = JSON.parse((await version(pack.cli, home, '--json')).stdout)
  assert.equal(json.commit, COMMIT, 'the commit it was made on is still named')
  assert.equal(json.dirty, true)
  assert.equal(json.sameAsSite, false, 'the site runs that commit, and this is not that commit')
  const text = (await version(pack.cli, home)).stdout
  assert.ok(text.includes(`${COMMIT.slice(0, 7)}-dirty`))
  assert.match(text, /changes that were not committed/)
  assert.doesNotMatch(text, /the same/)
})

test('a damaged build file is an error, not a quiet return to Git', async () => {
  const pack = packageOf('damaged', null)
  writeFileSync(join(pack.resources, BUILD_INFO_FILE), '{"schema":1,"commit":"abc","dirty":false}')
  const home = join(scratch, 'home-damaged')
  const done = await version(pack.cli, home, '--json')
  assert.notEqual(done.status, 0)
  assert.match(done.stderr, /40-character commit/)
  const status = JSON.parse((await run(pack.cli, home, ['status', '--json'])).stdout)
  assert.match(status.build.damaged, /40-character commit/, 'the status still answers and says what is wrong')
  for (const bad of [{ schema: 2, commit: COMMIT, dirty: false }, { schema: 1, commit: COMMIT }, { schema: 1, commit: COMMIT.toUpperCase(), dirty: false }]) {
    assert.throws(() => parseBuildInfo(JSON.stringify(bad)))
  }
  assert.throws(() => parseBuildInfo('not json'), /not valid JSON/)
})

test('a checkout still asks Git, as before', async () => {
  const checkout = repository('checkout-copy')
  for (const part of ['executor', 'shared']) cpSync(join(root, part), join(checkout, part), { recursive: true })
  cpSync(join(root, 'package.json'), join(checkout, 'package.json'))
  git(checkout, 'add', '-A')
  git(checkout, 'commit', '--quiet', '-m', 'executor')
  const json = JSON.parse((await version(join(checkout, 'executor/cli.mjs'), join(scratch, 'home-checkout'), '--json')).stdout)
  assert.deepEqual([json.commit, json.source, json.dirty], [git(checkout, 'rev-parse', 'HEAD'), 'git', null])
  assert.equal(readBuildInfo(checkout), null)
  const status = JSON.parse((await run(join(checkout, 'executor/cli.mjs'), join(scratch, 'home-checkout'), ['status', '--json'])).stdout)
  assert.equal(status.build, null, 'a checkout is not a package: the window shows nothing for it')
})

test('the status of a package carries what the window and the menu bar show', async () => {
  const pack = packageOf('status', { commit: COMMIT, dirty: false })
  const status = JSON.parse((await run(pack.cli, join(scratch, 'home-status'), ['status', '--json'])).stdout)
  assert.deepEqual(status.build, { commit: COMMIT, short: COMMIT.slice(0, 7), dirty: false, label: COMMIT.slice(0, 7), full: COMMIT })
  const dirty = packageOf('status-dirty', { commit: COMMIT, dirty: true })
  assert.deepEqual(JSON.parse((await run(dirty.cli, join(scratch, 'home-status'), ['status', '--json'])).stdout).build,
    { commit: COMMIT, short: COMMIT.slice(0, 7), dirty: true, label: `${COMMIT.slice(0, 7)}-dirty`, full: `${COMMIT}-dirty` })
  assert.deepEqual(describeBuild({ commit: COMMIT, dirty: false }), status.build)
})

// ─── the release check (criterion 6) ────────────────────────────────────────────────────────────────────────────

test('the release check passes for the commit inside the package and fails for anything else', () => {
  const head = git(root, 'rev-parse', 'HEAD')
  const good = packageOf('release-good', { commit: head, dirty: false })
  assert.deepEqual(checkPackage(good.app, head), { commit: head, dirty: false })

  assert.throws(() => checkPackage(good.app, OTHER), new RegExp(`built from ${head}, not from ${OTHER}`))
  const dirty = packageOf('release-dirty', { commit: head, dirty: true })
  assert.throws(() => checkPackage(dirty.app, head), /uncommitted changes/)
  const none = packageOf('release-none', null)
  assert.throws(() => checkPackage(none.app, head), /does not say which commit/)
  assert.throws(() => checkPackage(good.app, 'abc'), /full 40-character commit/)

  const broken = packageOf('release-broken', { commit: head, dirty: false })
  writeFileSync(join(broken.resources, 'executor', 'cli.mjs'), 'throw new Error("no")\n')
  assert.throws(() => checkPackage(broken.app, head), /could not report its version/)
})

test('release.mjs check-package exits 1 with the reason when the package is another commit', () => {
  const head = git(root, 'rev-parse', 'HEAD')
  const good = packageOf('cli-good', { commit: head, dirty: false })
  const passed = spawnSync(process.execPath, ['scripts/release.mjs', 'check-package', good.app], { cwd: root, encoding: 'utf8' })
  assert.equal(passed.status, 0, passed.stderr)
  assert.ok(passed.stdout.includes(head))

  const stale = packageOf('cli-stale', { commit: OTHER, dirty: false })
  const failed = spawnSync(process.execPath, ['scripts/release.mjs', 'check-package', stale.app], { cwd: root, encoding: 'utf8' })
  assert.equal(failed.status, 1)
  assert.ok(failed.stderr.includes(`built from ${OTHER}`), failed.stderr)
  assert.ok(failed.stderr.includes(head))
})

// ─── the window (criteria 1, 8) ─────────────────────────────────────────────────────────────────────────────────

test('the window draws the short form, copies the full value, and marks a dirty build', async () => {
  assert.equal(buildView(null), null, 'a copy that is not a package draws nothing')
  const clean = buildView(describeBuild({ commit: COMMIT, dirty: false }))
  assert.equal(clean.text, COMMIT.slice(0, 7))
  assert.equal(clean.copy, COMMIT)
  assert.ok(clean.title.includes(COMMIT), 'the full value is in the tooltip')
  const dirty = buildView(describeBuild({ commit: COMMIT, dirty: true }))
  assert.equal(dirty.text, `${COMMIT.slice(0, 7)}-dirty`)
  assert.equal(dirty.copy, `${COMMIT}-dirty`)
  assert.equal(dirty.dirty, true)
  const damaged = buildView({ damaged: 'no commit' })
  assert.equal(damaged.damaged, true)
  assert.equal(damaged.copy, null)

  let written
  assert.equal(await copyBuild(clean, { writeText: async text => { written = text } }), 'copied')
  assert.equal(written, COMMIT)
  assert.equal(await copyBuild(clean, { writeText: async () => { throw new Error('not allowed') } }), 'manual')
  assert.equal(await copyBuild(damaged, { writeText: async () => {} }), 'none')

  const html = readFileSync(join(root, 'desktop/ui/index.html'), 'utf8')
  const bar = html.slice(html.indexOf('<footer id="status-bar">'), html.indexOf('</footer>'))
  for (const id of ['home', 'build', 'build-chip', 'build-full', 'build-note']) assert.ok(bar.includes(`id="${id}"`), `${id} is in the status bar, not in the header`)
  const css = readFileSync(join(root, 'desktop/ui/style.css'), 'utf8')
  assert.match(css, /#build \{[^}]*flex: none/, 'the revision never shrinks or pushes a control')
  assert.match(css, /#home \{[^}]*min-width: 0/, 'the path before it is the part that gives way')
})
