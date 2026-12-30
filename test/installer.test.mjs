// Setting up an empty computer from the site: the script the site serves, the checkout it makes at exactly the commit
// the site runs, pairing with a one-time code, updating, and the files that start the executor at login.
// Git, the shell and the real service are used; the repository is a small copy made here, so it needs no network.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { update, servicePlan } from '../executor/install.mjs'
import { createDatabase, root, Service } from './helpers.mjs'

const git = (directory, ...args) => {
  const done = spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8' })
  assert.equal(done.status, 0, done.stderr)
  return done.stdout.trim()
}

let service, withoutCommit, source, first, second, scratch

/** A repository holding the executor as it is in this working tree, with two commits. */
before(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'ns-install-'))
  source = join(scratch, 'source')
  mkdirSync(source)
  for (const part of ['executor', 'shared']) cpSync(join(root, part), join(source, part), { recursive: true })
  cpSync(join(root, 'package.json'), join(source, 'package.json'))
  git(source, 'init', '--quiet', '-b', 'main')
  git(source, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'add', '-A')
  git(source, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '--quiet', '-m', 'first')
  first = git(source, 'rev-parse', 'HEAD')
  writeFileSync(join(source, 'CHANGELOG.md'), 'second\n')
  git(source, 'add', '-A')
  git(source, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '--quiet', '-m', 'second')
  second = git(source, 'rev-parse', 'HEAD')
  git(source, 'checkout', '--quiet', first)

  service = new Service(await createDatabase('ns_installer'), { commit: first })
  await service.start()
  await service.signIn()
  withoutCommit = new Service(await createDatabase('ns_installer_plain'))
  await withoutCommit.start()
})

after(async () => {
  await service.stop()
  await withoutCommit.stop()
})

/** Run the script the way the site's one line does: the text goes to `sh` on its standard input. */
function install (site, args, { home, text } = {}) {
  const script = text ?? readFileSync(join(root, 'web/install.sh'), 'utf8')
  return new Promise(resolve => {
    const child = spawn('sh', ['-s', '--', '--site', site, ...args], {
      env: { ...process.env, NIGHTSHIFT_HOME: home, NIGHTSHIFT_REPO: source, HOME: scratch },
      cwd: scratch
    })
    let output = ''
    child.stdout.on('data', d => { output += d })
    child.stderr.on('data', d => { output += d })
    child.on('close', code => resolve({ code, output }))
    child.stdin.end(script)
  })
}

// Asynchronous: the service runs in this very process, and a blocked process cannot answer the command.
const launcher = (home, ...args) => new Promise(resolve => {
  const child = spawn(join(home, 'bin/nightshift'), args, { env: { ...process.env, HOME: scratch } })
  let stdout = ''
  child.stdout.on('data', d => { stdout += d })
  child.on('close', status => resolve({ status, stdout }))
})

test('the site says which commit it runs, and serves the script as plain text', async () => {
  assert.equal((await service.call('/api/version')).body.commit, first)
  assert.equal((await withoutCommit.call('/api/version')).body.commit, null)
  const answer = await fetch(`${service.url}/install.sh`)
  assert.equal(answer.status, 200)
  assert.match(answer.headers.get('content-type'), /^text\/plain/)
  assert.equal(await answer.text(), readFileSync(join(root, 'web/install.sh'), 'utf8'))
})

test('an empty computer is set up with one line: the exact commit, the launcher, and a pairing that works once', async () => {
  const home = join(scratch, 'fresh')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const done = await install(service.url, ['--code', code, '--name', 'Fresh box'], { home })
  assert.equal(done.code, 0, done.output)

  assert.equal(git(join(home, 'app'), 'rev-parse', 'HEAD'), first, 'the checkout is the commit the site runs')
  assert.ok(statSync(join(home, 'bin/nightshift')).mode & 0o100, 'the launcher can be run')
  const computers = (await service.overview()).devices
  assert.ok(computers.some(c => c.name === 'Fresh box'), 'the computer is paired')

  const version = JSON.parse((await launcher(home, 'version', '--json')).stdout)
  assert.equal(version.commit, first)
  assert.equal(version.installed, true)
  assert.equal(version.site, first)

  // The code is spent: the same one pairs nothing a second time.
  const again = await install(service.url, ['--code', code, '--name', 'Second use'], { home: join(scratch, 'again') })
  assert.notEqual(again.code, 0)
  assert.match(again.output, /Pairing failed/)
  assert.ok(!(await service.overview()).devices.some(c => c.name === 'Second use'))
})

test('running it again on a computer that has it changes nothing, and it never touches changes of its own', async () => {
  const home = join(scratch, 'fresh')
  const same = await install(service.url, [], { home })
  assert.equal(same.code, 0, same.output)
  assert.equal(git(join(home, 'app'), 'rev-parse', 'HEAD'), first)

  writeFileSync(join(home, 'app/executor/own.txt'), 'mine\n')
  git(join(home, 'app'), 'add', '-N', 'executor/own.txt')
  const refused = await install(service.url, [], { home })
  assert.notEqual(refused.code, 0)
  assert.match(refused.output, /changes of its own/)
  assert.equal(readFileSync(join(home, 'app/executor/own.txt'), 'utf8'), 'mine\n')
})

test('a site that does not name its commit gets nothing installed', async () => {
  const home = join(scratch, 'plain')
  const done = await install(withoutCommit.url, [], { home })
  assert.notEqual(done.code, 0)
  assert.match(done.output, /does not say which commit/)
  assert.ok(!existsSync(join(home, 'app')), 'nothing was downloaded')
})

test('a script that stops half way does nothing, and an address that is not https is refused', async () => {
  const text = readFileSync(join(root, 'web/install.sh'), 'utf8')
  const home = join(scratch, 'cut')
  await install(service.url, [], { home, text: text.slice(0, Math.floor(text.length / 2)) })
  assert.ok(!existsSync(home), 'a cut download ran nothing')
  const plain = await install('http://example.test', [], { home })
  assert.notEqual(plain.code, 0)
  assert.match(plain.output, /https/)
})

test('update moves a checkout to the commit named, and only that one, and only when it has no changes of its own', async () => {
  const home = join(scratch, 'fresh')
  const app = join(home, 'app')
  rmOwn(app)
  assert.deepEqual(await update(app, first), { before: first, after: first, changed: false })

  await assert.rejects(update(app, 'not-a-commit'), /does not say which version/)
  await assert.rejects(update(app, 'f'.repeat(40)), /does not have the commit/)
  assert.equal(git(app, 'rev-parse', 'HEAD'), first, 'a commit that is not there changes nothing')

  const moved = await update(app, second)
  assert.deepEqual(moved, { before: first, after: second, changed: true })
  assert.equal(git(app, 'rev-parse', 'HEAD'), second)
  assert.ok(existsSync(join(app, 'CHANGELOG.md')))

  writeFileSync(join(app, 'executor/cli.mjs'), '// edited\n', { flag: 'a' })
  await assert.rejects(update(app, first), /changes of its own/)
  assert.equal(git(app, 'rev-parse', 'HEAD'), second)
  git(app, 'checkout', '--quiet', '--', 'executor/cli.mjs')
})

test('a copy that is not the installer\'s is not moved by the command, and the service command shows before it does', () => {
  // The developer's own checkout, with a computer that is paired: the command refuses before it reaches for the network.
  const env = { ...process.env, NIGHTSHIFT_HOME: join(scratch, 'fresh'), HOME: scratch }
  const refused = spawnSync(process.execPath, ['executor/cli.mjs', 'update'], { cwd: root, encoding: 'utf8', env })
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /not the one the installer made/)

  const shown = spawnSync(process.execPath, ['executor/cli.mjs', 'service', 'install', '--dry-run'], { cwd: root, encoding: 'utf8', env })
  assert.equal(shown.status, 0, shown.stderr)
  const file = /^File: (.+)$/m.exec(shown.stdout)[1]
  assert.ok(shown.stdout.includes(' start'.trim()) && shown.stdout.length > 200)
  assert.ok(!existsSync(file), 'a dry run writes nothing')
})

test('the files that start the executor at login can be read before they are used', () => {
  const home = '/home/me/.nightshift'
  const mac = servicePlan({ system: 'darwin', home, node: '/opt/a&b/node', cli: '/x/cli.mjs', path: '/usr/bin:/usr/bin:/bin:/missing/dir', user: '/home/me', uid: 501 })
  assert.match(mac.file, /Library\/LaunchAgents\/ai\.nightshift\.executor\.plist$/)
  assert.ok(mac.content.includes('/opt/a&amp;b/node'), 'markup characters are escaped')
  assert.ok(mac.content.includes('<string>/usr/bin:/bin</string>'), 'the PATH has no repeats and no missing folders')
  assert.ok(!mac.content.includes('NIGHTSHIFT_HOME'), 'the usual home needs no setting')
  assert.deepEqual(mac.install.at(-1), ['launchctl', 'bootstrap', 'gui/501', mac.file])

  const linux = servicePlan({ system: 'linux', home: '/data/ns', node: '/usr/bin/node', cli: '/x/my dir/cli.mjs', path: '/usr/bin', user: '/home/me', uid: 1000 })
  assert.match(linux.file, /\.config\/systemd\/user\/nightshift-executor\.service$/)
  assert.ok(linux.content.includes('ExecStart="/usr/bin/node" "/x/my dir/cli.mjs" start'))
  assert.ok(linux.content.includes('NIGHTSHIFT_HOME=/data/ns'), 'a home of its own is passed on')
  assert.ok(linux.content.includes('Restart=on-failure'))

  assert.throws(() => servicePlan({ system: 'win32', home, cli: 'x' }), /macOS and Linux only/)
})

/** Undo what the earlier test left, so this one starts from the commit the site runs. */
function rmOwn (app) {
  spawnSync('git', ['-C', app, 'checkout', '--quiet', '--', '.'])
  spawnSync('git', ['-C', app, 'reset', '--quiet'])
  spawnSync('rm', ['-f', join(app, 'executor/own.txt')])
}
