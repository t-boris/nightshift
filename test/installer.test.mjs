// Setting up an empty computer from the site: the script the site serves, the checkout it makes at exactly the commit
// the site runs, pairing with a one-time code, updating, and the files that start the executor at login.
// Git, the shell and the real service are used; the repository is a small copy made here, so it needs no network.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installService, lingerNote, removeService, servicePlan, serviceRunning, update } from '../executor/install.mjs'
import { createBrowser } from './dom-harness.mjs'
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
function install (site, args, { home, text, env = {} } = {}) {
  const script = text ?? readFileSync(join(root, 'web/install.sh'), 'utf8')
  return new Promise(resolve => {
    const child = spawn('sh', ['-s', '--', '--site', site, ...args], {
      env: { ...process.env, NIGHTSHIFT_HOME: home, NIGHTSHIFT_REPO: source, HOME: scratch, ...env },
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

test('computer setup opens outside the list and keeps the same code across both methods', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/computers', cookie: service.cookie })
    await win.waitFor("return !!document.querySelector('[data-focus=add-computer]')", 'Add a computer')
    await win.eval("document.querySelector('[data-focus=add-computer]').click()")
    await win.waitFor("return !!document.querySelector('dialog[open] .install-line')", 'the installation command')
    const opened = await win.eval(`const dialog = document.querySelector('dialog[open]')
      return {outside: !document.querySelector('#computer-list dialog'), first: dialog.querySelector('.install-line').textContent,
        explanation: dialog.querySelector('.setup-pane p').textContent}`)
    assert.ok(opened.outside)
    assert.match(opened.explanation, /pairs new computers.*updates computers already paired here without changing their pairing/)
    assert.match(opened.first, /--code [A-Z0-9]+$/)
    await win.eval("const option = document.querySelector('.setup-login input'); option.checked = true; option.dispatchEvent(new Event('change'))")
    assert.equal(await win.eval("return document.querySelector('.install-line').textContent"), opened.first + ' --service')

    await win.eval("document.querySelector('[data-method=code]').click()")
    const code = await win.eval("return document.querySelector('.setup-code').textContent")
    assert.ok(opened.first.endsWith(' ' + code))
    assert.ok(await win.eval("return !document.querySelector('.install-line') && document.querySelector('.setup-terminal pre').textContent.includes(document.querySelector('.setup-code').textContent)"))
    await win.eval("document.querySelector('[data-method=install]').click()")
    assert.equal(await win.eval("return document.querySelector('.install-line').textContent"), opened.first + ' --service')
    await win.eval(`const event = new Event('keydown', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'key', { value: 'Escape' })
      document.activeElement.dispatchEvent(event)`)
    assert.ok(await win.eval("return !document.querySelector('dialog') && document.activeElement.dataset.focus === 'add-computer'"))
  } finally {
    await browser.close()
  }
})

test('an empty computer is set up with one line: the exact commit, the launcher, and a pairing that works once', async () => {
  const home = join(scratch, 'fresh')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const done = await install(service.url, ['--code', code, '--name', 'Fresh box'], { home })
  assert.equal(done.code, 0, done.output)
  assert.ok(done.output.includes(`Start in this terminal: '${home}/bin/nightshift' start`))
  assert.ok(done.output.includes(`Check status: '${home}/bin/nightshift' status`))
  assert.ok(done.output.includes(`${service.url}/#/computers`))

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

test('the installer reports a revocation discovered on startup and shows how to reconnect', async t => {
  const home = join(scratch, 'service-revoked')
  const bin = mkdtempSync(join(scratch, 'service-manager-'))
  const env = { HOME: mkdtempSync(join(scratch, 'service-user-')), PATH: `${bin}:${process.env.PATH}` }
  const manager = `#!/bin/sh
case "$1:$2" in
  bootstrap:*|--user:enable) "$NIGHTSHIFT_HOME/bin/nightshift" start </dev/null >>"$NIGHTSHIFT_HOME/executor.log" 2>&1 & ;;
esac
exit 0
`
  for (const name of ['launchctl', 'systemctl']) writeFileSync(join(bin, name), manager, { mode: 0o755 })
  writeFileSync(join(bin, 'loginctl'), '#!/bin/sh\necho yes\n', { mode: 0o755 })
  t.after(() => launcher(home, 'stop'))

  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const firstRun = await install(service.url, ['--code', code, '--name', 'Service box'], { home })
  assert.equal(firstRun.code, 0, firstRun.output)
  const computer = (await service.overview()).devices.find(row => row.name === 'Service box')
  assert.equal((await service.call(`/api/devices/${computer.id}/revoke`, { method: 'POST' })).status, 200)

  const revoked = await install(service.url, ['--service'], { home, env })
  assert.equal(revoked.code, 1, revoked.output)
  assert.match(revoked.output, /The site revoked this computer's previous pairing/)
  assert.ok(revoked.output.includes(`'${home}/bin/nightshift' pair ${service.url}`))
  assert.ok(revoked.output.includes(`'${home}/bin/nightshift' service restart`))
  assert.doesNotMatch(revoked.output, /running and connected/)

  const { body: { code: fresh } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const reconnected = await install(service.url, ['--code', fresh, '--service'], { home, env })
  assert.equal(reconnected.code, 0, reconnected.output)
  assert.match(reconnected.output, /NightShift is running and connected/)
  assert.ok(reconnected.output.includes(`'${home}/bin/nightshift' service restart`))
  if (process.platform === 'darwin') assert.match(reconnected.output, /open -a NightShift/)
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

test('repeating the one line updates the installed copy and preserves the existing pairing', async () => {
  const home = join(scratch, 'repeat')
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  const firstInstall = await install(service.url, ['--code', code, '--name', 'Repeat box'], { home })
  assert.equal(firstInstall.code, 0, firstInstall.output)
  const computer = (await service.overview()).devices.find(row => row.name === 'Repeat box')

  await service.stop()
  service.options.commit = second
  await service.start()
  try {
    const { body: { code: unused } } = await service.call('/api/pairing-codes', { method: 'POST' })
    const repeated = await install(service.url, ['--code', unused, '--name', 'Repeat box'], { home })
    assert.equal(repeated.code, 0, repeated.output)
    assert.match(repeated.output, /kept the existing pairing/i)
    assert.equal(git(join(home, 'app'), 'rev-parse', 'HEAD'), second)
    const computers = (await service.overview()).devices.filter(row => row.name === 'Repeat box')
    assert.deepEqual(computers.map(row => row.id), [computer.id])
    const fresh = await install(service.url, ['--code', unused, '--name', 'Other box'], { home: join(scratch, 'other') })
    assert.equal(fresh.code, 0, 'the second code was not consumed')
  } finally {
    await service.stop()
    service.options.commit = first
    await service.start()
  }

  const foreign = await install(withoutCommit.url, ['--code', code], { home })
  assert.notEqual(foreign.code, 0)
  assert.match(foreign.output, /paired with a different site/)
  assert.equal(git(join(home, 'app'), 'rev-parse', 'HEAD'), second)
})

test('a noninteractive machine without Git and Node gets install instructions before any checkout', async () => {
  const bin = mkdtempSync(join(scratch, 'missing-prerequisites-'))
  symlinkSync('/bin/sh', join(bin, 'sh'))
  writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho Linux\n', { mode: 0o755 })
  writeFileSync(join(bin, 'apt-get'), '#!/bin/sh\nexit 42\n', { mode: 0o755 })
  const home = join(scratch, 'missing-prerequisites')
  const result = await install(service.url, [], { home, env: { PATH: bin } })
  assert.notEqual(result.code, 0)
  assert.match(result.output, /sudo apt-get update && sudo apt-get install git/)
  assert.match(result.output, /nodejs\.org\/en\/download/)
  assert.match(result.output, /node --version/)
  assert.ok(!existsSync(home))
})

test('the installer can launch NightShift from a home path containing spaces and an apostrophe', async () => {
  const home = join(scratch, "Boris's Linux")
  const result = await install(service.url, [], { home })
  assert.equal(result.code, 0, result.output)
  assert.equal((await launcher(home, 'version', '--json')).status, 0)
})

test('on Linux the script says that bubblewrap is missing, and still installs: it installs nothing itself', async () => {
  const system = name => {
    const bin = mkdtempSync(join(scratch, 'uname-'))
    writeFileSync(join(bin, 'uname'), `#!/bin/sh\necho ${name}\n`)
    chmodSync(join(bin, 'uname'), 0o755)
    return { PATH: `${bin}:${process.env.PATH}` }
  }
  const missing = join(scratch, 'no-such-bwrap')
  const without = await install(service.url, [], { home: join(scratch, 'linux-without'), env: { ...system('Linux'), NIGHTSHIFT_BWRAP_BIN: missing } })
  assert.equal(without.code, 0, without.output)
  assert.match(without.output, /bubblewrap is not installed/)
  assert.match(without.output, /apt install bubblewrap/)
  assert.match(without.output, /refuses to run a test without it/)
  assert.ok(existsSync(join(scratch, 'linux-without', 'bin/nightshift')), 'the installation itself is done')

  const present = await install(service.url, [], { home: join(scratch, 'linux-with'), env: { ...system('Linux'), NIGHTSHIFT_BWRAP_BIN: '/bin/sh' } })
  assert.equal(present.code, 0, present.output)
  assert.doesNotMatch(present.output, /bubblewrap/)

  const mac = await install(service.url, [], { home: join(scratch, 'mac-without'), env: { ...system('Darwin'), NIGHTSHIFT_BWRAP_BIN: missing } })
  assert.equal(mac.code, 0, mac.output)
  assert.doesNotMatch(mac.output, /bubblewrap/, 'macOS has its own sandbox')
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
  assert.match(plain.output, /https/i)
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

/** Stand-ins for `systemctl` and `loginctl`, found first on the PATH given to the installer: nothing real is touched. */
function fakeSystemd (state = 'no') {
  const dir = mkdtempSync(join(scratch, 'systemd-'))
  const memory = join(dir, 'linger')
  writeFileSync(memory, `${state}\n`)
  for (const [name, body] of Object.entries({
    systemctl: `echo "$@" >> "${dir}/systemctl.log"`,
    loginctl: `case "$1" in
  show-user) cat "${memory}" ;;
  enable-linger) if [ -n "$FAKE_REFUSE" ]; then echo "Could not enable linger: Access denied" >&2; exit 1; fi; echo yes > "${memory}"; echo "$@" >> "${dir}/loginctl.log" ;;
  disable-linger) [ -z "$FAKE_REFUSE_DISABLE" ] || exit 1; echo no > "${memory}"; echo "$@" >> "${dir}/loginctl.log" ;;
esac`
  })) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  const read = file => existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : ''
  return {
    env: { ...process.env, PATH: `${dir}:/usr/bin:/bin` },
    linger: () => readFileSync(memory, 'utf8').trim(),
    systemctl: () => read('systemctl.log'),
    loginctl: () => read('loginctl.log')
  }
}

function linuxPlan (name) {
  const user = mkdtempSync(join(scratch, `${name}-`))
  const home = join(user, '.nightshift')
  mkdirSync(home, { recursive: true })
  return servicePlan({ system: 'linux', home, node: '/usr/bin/node', cli: '/x/cli.mjs', path: '/usr/bin', user, uid: 1000, account: 'me' })
}

test('on Linux the service also starts at boot, which needs lingering: set once, and only what the installer set is taken back', async () => {
  const plan = linuxPlan('linger-set')
  assert.deepEqual(plan.linger.enable, ['loginctl', 'enable-linger', 'me'])
  assert.equal(plan.linger.command, 'sudo loginctl enable-linger me')
  const systemd = fakeSystemd('no')

  const done = await installService(plan, { env: systemd.env })
  assert.equal(done.linger.state, 'enabled')
  assert.equal(systemd.linger(), 'yes')
  assert.match(systemd.systemctl(), /--user enable --now nightshift-executor\.service/)
  assert.ok(existsSync(plan.file), 'the unit file is written')
  assert.match(lingerNote(plan, done.linger), /starts at boot/)
  assert.match(lingerNote(plan, done.linger), /service uninstall/, 'it says how it is taken back')

  await removeService(plan, { env: systemd.env })
  assert.equal(systemd.linger(), 'no', 'what the installer set, it takes back')
  assert.ok(!existsSync(plan.file))
  assert.match(systemd.systemctl(), /--user disable --now nightshift-executor\.service/)
})

test('systemd WorkingDirectory and output paths use literal absolute paths with escaped specifiers', () => {
  const home = '/home/me/NightShift 100%'
  const plan = servicePlan({ system: 'linux', home, node: '/usr/bin/node', cli: '/x/cli.mjs', path: '/usr/bin', user: '/home/me' })
  assert.ok(plan.content.includes('\nWorkingDirectory=/home/me/NightShift 100%%\n'))
  assert.ok(plan.content.includes('\nStandardOutput=append:/home/me/NightShift 100%%/executor.log\n'))
  assert.throws(() => servicePlan({ system: 'linux', home: '/home/me/bad\nOverride=value', cli: '/x/cli.mjs' }), /absolute path/i)
})

test('lingering that was on already is not the installer\'s to turn off', async () => {
  const plan = linuxPlan('linger-own')
  const systemd = fakeSystemd('yes')
  const done = await installService(plan, { env: systemd.env })
  assert.equal(done.linger.state, 'on')
  assert.equal(systemd.loginctl(), '', 'nothing was asked of loginctl but the state')
  await removeService(plan, { env: systemd.env })
  assert.equal(systemd.linger(), 'yes', 'the owner\'s setting stays')
  assert.equal(systemd.loginctl(), '')
})

test('a failed linger removal retains the record so the owner can retry', async () => {
  const plan = linuxPlan('linger-retry')
  const systemd = fakeSystemd('no')
  await installService(plan, { env: systemd.env })
  await assert.rejects(removeService(plan, { env: { ...systemd.env, FAKE_REFUSE_DISABLE: '1' } }), /could not turn off lingering/i)
  assert.equal(systemd.linger(), 'yes')
  assert.ok(existsSync(plan.linger.marker))
  await removeService(plan, { env: systemd.env })
  assert.equal(systemd.linger(), 'no')
  assert.ok(!existsSync(plan.linger.marker))
})

test('when lingering is refused the service still starts at login, and the owner gets the exact line to run', async () => {
  const plan = linuxPlan('linger-refused')
  const systemd = fakeSystemd('no')
  const done = await installService(plan, { env: { ...systemd.env, FAKE_REFUSE: '1' } })
  assert.equal(done.linger.state, 'refused')
  assert.equal(done.linger.command, 'sudo loginctl enable-linger me')
  assert.match(systemd.systemctl(), /enable --now/, 'the service itself is installed')
  const note = lingerNote(plan, done.linger)
  assert.match(note, /starts when you log in, not at boot/)
  assert.ok(note.includes('sudo loginctl enable-linger me'), note)
  assert.ok(!existsSync(plan.linger.marker), 'nothing is recorded as set')
  await removeService(plan, { env: systemd.env })
  assert.equal(systemd.loginctl(), '', 'nothing is taken back')
})

test('a computer without logind says it could not check, and macOS has no lingering at all', async () => {
  const plan = linuxPlan('linger-none')
  const bare = mkdtempSync(join(scratch, 'bare-'))
  writeFileSync(join(bare, 'systemctl'), '#!/bin/sh\nexit 0\n')
  chmodSync(join(bare, 'systemctl'), 0o755)
  const done = await installService(plan, { env: { ...process.env, PATH: bare } })
  assert.equal(done.linger.state, 'unknown')
  assert.match(lingerNote(plan, done.linger), /could not check/i)
  assert.ok(lingerNote(plan, done.linger).includes('sudo loginctl enable-linger me'))

  const mac = servicePlan({ system: 'darwin', home: '/h/.nightshift', node: '/n', cli: '/c', path: '/usr/bin', user: '/h', uid: 501 })
  assert.equal(mac.linger, undefined)
  assert.equal(lingerNote(mac, undefined), '')
})

test('checks a macOS LaunchAgent by passing all launchctl arguments as one list', async () => {
  const plan = servicePlan({ system: 'darwin', home: '/h/.nightshift', node: '/n', cli: '/c', path: '/usr/bin', user: '/h', uid: 501 })
  const bin = mkdtempSync(join(scratch, 'launchctl-'))
  const mock = join(bin, 'launchctl')
  writeFileSync(mock, '#!/bin/sh\n[ "$1" = print ] && [ "$2" = gui/501/ai.nightshift.executor ]\n')
  chmodSync(mock, 0o755)
  const env = { ...process.env, PATH: bin }
  assert.equal(await serviceRunning(plan, { env }), true)
  assert.equal(await serviceRunning({ ...plan, status: ['launchctl', 'print', 'wrong-target'] }, { env }), false)
})
