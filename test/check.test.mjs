// The sandbox of the owner's test command (F79). A test may write only in its worktree and in a private temporary
// folder, and has no network unless the owner allows it. macOS uses Seatbelt and Linux uses bubblewrap. Where a
// sandbox works the tests run real commands in it; where the system cannot make one the test is refused, not run.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { bubblewrapCheck, contour, REFUSED, runCheck, sandboxStatus } from '../executor/check.mjs'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

// Real paths: Seatbelt compares them, and a worktree never lies behind a link.
const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'ns-check-'))
const outside = join(homedir(), `.ns-check-outside-${process.pid}`)
const options = (command, directory, extra = {}) => ({ command, directory, timeoutMs: 20000, network: false, ...extra })
const status = await sandboxStatus()
const real = { skip: status.ready ? false : `this computer cannot make a sandbox: ${status.why}` }

const roots = []
/** A real linked worktree: its `.git` is a link file that points at a Git folder that stays out of reach of the test. */
function worktree (parent = scratch) {
  const main = mkdtempSync(join(parent, 'main-'))
  roots.push(main)
  execFileSync('git', ['init', '-q', '-b', 'main', main])
  execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'one'])
  const holder = mkdtempSync(join(parent, 'tree-'))
  roots.push(holder)
  const directory = join(holder, 'work')
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', '-b', `t${process.hrtime.bigint()}`, directory])
  return { main, directory }
}

/** A stand-in for bubblewrap: records how it was called, then runs the command that follows `--` without isolation. */
function fakeBubblewrap (name, body) {
  const path = join(scratch, name)
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}
const running = bin => ({ ...process.env, NIGHTSHIFT_BWRAP_BIN: bin })

before(() => { rmSync(outside, { force: true }) })
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
  rmSync(outside, { force: true })
})

test('the Linux contour makes the root read-only and gives the test its worktree and a private temporary folder only', () => {
  const { directory } = worktree('/tmp')
  const args = contour({ directory, network: false })
  assert.ok(!args.includes('--'), 'the contour holds the isolation only: the caller adds the command')
  const at = (...words) => args.findIndex((_, i) => words.every((w, k) => args[i + k] === w))
  assert.ok(args.includes('--unshare-all'), 'every namespace is new, the network one too')
  assert.ok(!args.includes('--share-net'), 'no network by default')
  assert.ok(args.includes('--die-with-parent'), 'nothing outlives the executor')
  assert.ok(at('--ro-bind', '/', '/') >= 0, 'the whole disk is readable and not writable')
  const writable = args.flatMap((a, i) => a === '--bind' ? [args[i + 2]] : [])
  assert.deepEqual(writable, [directory], 'the only writable bind is the worktree')
  const private_ = args.flatMap((a, i) => a === '--tmpfs' ? [args[i + 1]] : [])
  assert.ok(private_.includes('/tmp') && private_.every(p => ['/tmp', '/var/tmp'].includes(p)), 'temporary folders are private memory')
  assert.ok(at('--ro-bind', '/', '/') < at('--tmpfs', '/tmp') && at('--tmpfs', '/tmp') < at('--bind', directory, directory),
    'the worktree is mounted after the temporary folder, so one inside /tmp stays visible')
  assert.ok(at('--bind', directory, directory) < at('--ro-bind', join(directory, '.git'), join(directory, '.git')),
    'the Git link of the worktree decides which configuration Git applies: the test may not change it')
  const gitdir = readFileSync(join(directory, '.git'), 'utf8').match(/^gitdir: (.+)$/m)[1]
  assert.ok(at('--ro-bind', gitdir, gitdir) >= 0, 'Git can still read the worktree\'s own folder when it lies under /tmp')
  assert.ok(contour({ directory, network: true }).includes('--share-net'), 'the owner may allow the network')
})

test('without bubblewrap the test is not run, and the words say what to install', async () => {
  const { directory } = worktree()
  const done = await bubblewrapCheck(options('touch ran.marker', directory, { env: running(join(scratch, 'not-installed')) })).promise
  assert.equal(done.exitCode, REFUSED)
  assert.equal(done.refused, true)
  assert.match(done.output, /bubblewrap is not installed/)
  assert.match(done.output, /apt install bubblewrap/)
  assert.match(done.output, /dnf install bubblewrap/)
  assert.match(done.output, /The test was not run/)
  assert.ok(!existsSync(join(directory, 'ran.marker')), 'nothing ran')
})

test('bubblewrap that cannot make a namespace refuses the test with the reason it gave', async () => {
  const { directory } = worktree()
  const bin = fakeBubblewrap('bwrap-denied',
    'echo "bwrap: No permissions to create new namespace, likely because the kernel does not allow non-privileged user namespaces." >&2; exit 1')
  const done = await bubblewrapCheck(options('touch ran.marker', directory, { env: running(bin) })).promise
  assert.equal(done.exitCode, REFUSED)
  assert.equal(done.refused, true)
  assert.match(done.output, /No permissions to create new namespace/)
  assert.match(done.output, /does not let/)
  assert.doesNotMatch(done.output, /not installed/, 'it is installed, so it is not told to install it')
  assert.ok(!existsSync(join(directory, 'ran.marker')))
})

test('a working bubblewrap runs the command in the contour, and stop ends everything the command started', async () => {
  const { directory } = worktree()
  const log = join(scratch, 'bwrap-args.txt')
  const bin = fakeBubblewrap('bwrap-fake',
    `printf '%s\\n' "$@" >> ${log}\nwhile [ "$1" != -- ]; do shift; done; shift\nexec "$@"`)
  const env = running(bin)
  const done = await bubblewrapCheck(options('echo "inside $(pwd)"', directory, { env })).promise
  assert.equal(done.exitCode, 0)
  assert.match(done.output, new RegExp(`inside ${directory.replace(/[/.]/g, '\\$&')}`))
  assert.match(readFileSync(log, 'utf8'), /--unshare-all/)

  // The group is killed whole: the sleeping child of the command does not stay behind.
  const marker = `7${Date.now() % 100000}`
  const slow = bubblewrapCheck(options(`sleep ${marker} & wait`, directory, { env }))
  await until(async () => execFileSync('pgrep', ['-f', `sleep ${marker}`], { encoding: 'utf8' }).trim(), 'the command to start')
  slow.stop()
  assert.equal((await slow.promise).exitCode, 137)
  await until(async () => { try { execFileSync('pgrep', ['-f', `sleep ${marker}`]); return false } catch { return true } }, 'the child to end')
})

test('this computer says which sandbox it has, and whether it works', async () => {
  assert.ok(['seatbelt', 'bubblewrap', 'codex', 'none'].includes(status.kind), status.kind)
  assert.equal(typeof status.ready, 'boolean')
  if (process.platform === 'darwin') assert.deepEqual({ kind: status.kind, ready: status.ready }, { kind: 'seatbelt', ready: true })
  if (process.platform === 'linux') {
    assert.equal(status.kind, status.ready ? 'bubblewrap' : 'none', 'Linux uses bubblewrap or nothing: never the Codex sandbox')
    if (!status.ready) assert.match(status.why, /bubblewrap/)
  }
})

test('a test that writes outside its worktree fails, and one that writes inside it passes', real, async () => {
  const { directory } = worktree()
  const inside = await runCheck(options('echo kept > inside.txt && cat inside.txt', directory)).promise
  assert.equal(inside.exitCode, 0, inside.output)
  assert.equal(readFileSync(join(directory, 'inside.txt'), 'utf8'), 'kept\n')

  const elsewhere = await runCheck(options(`echo leaked > ${outside}`, directory)).promise
  assert.notEqual(elsewhere.exitCode, 0, 'a write outside is refused')
  assert.ok(!existsSync(outside), 'and nothing was written')
})

test('the Git folders of the worktree are read-only, so a test cannot rewrite the history of the owner\'s checkout', { skip: real.skip || (status.kind !== 'bubblewrap' && 'Seatbelt protects the link of the worktree only') }, async () => {
  const { main, directory } = worktree()
  const gitdir = readFileSync(join(directory, '.git'), 'utf8').match(/^gitdir: (.+)$/m)[1]
  const head = readFileSync(join(main, '.git', 'HEAD'), 'utf8')
  for (const target of [join(gitdir, 'HEAD'), join(main, '.git', 'HEAD'), join(main, '.git', 'config')]) {
    const hit = await runCheck(options(`echo corrupt >> ${target}`, directory)).promise
    assert.notEqual(hit.exitCode, 0, target)
  }
  assert.equal(readFileSync(join(main, '.git', 'HEAD'), 'utf8'), head)
  assert.ok(!readFileSync(join(main, '.git', 'config'), 'utf8').includes('corrupt'))
})

test('the Git link of the worktree cannot be changed by a test, and Git can still read it', real, async () => {
  const { main, directory } = worktree()
  const before = readFileSync(join(directory, '.git'), 'utf8')
  const hit = await runCheck(options('echo "gitdir: /elsewhere" > .git', directory)).promise
  assert.notEqual(hit.exitCode, 0)
  assert.equal(readFileSync(join(directory, '.git'), 'utf8'), before)
  const read = await runCheck(options('git rev-parse --abbrev-ref HEAD', directory)).promise
  assert.equal(read.exitCode, 0, read.output)
  assert.match(read.output, /^t\d+/)
  assert.equal(execFileSync('git', ['-C', main, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }).includes(directory), true)
})

test('a test that reaches for the network fails unless the owner allowed it', real, async () => {
  const { directory } = worktree()
  const seen = []
  const listener = createServer(socket => { seen.push(socket.remoteAddress); socket.end() })
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  const { port } = listener.address()
  const connect = `node -e "require('net').connect(${port},'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(3))"`
  try {
    const denied = await runCheck(options(connect, directory)).promise
    assert.equal(denied.exitCode, 3, 'the connection was refused')
    assert.deepEqual(seen, [], 'and the listener never saw it')
    const allowed = await runCheck(options(connect, directory, { network: true })).promise
    assert.equal(allowed.exitCode, 0, allowed.output)
    await until(async () => seen.length === 1, 'the allowed connection')
  } finally {
    listener.close()
  }
})

test('the temporary folder of a test is private memory and the list of processes is its own', { skip: real.skip || (status.kind !== 'bubblewrap' && 'macOS shares /private/tmp by design') }, async () => {
  const { directory } = worktree()
  rmSync('/tmp/mark', { force: true })
  const done = await runCheck(options(`echo here > /tmp/mark && cat /tmp/mark && ls /proc | grep -c '^[0-9]'`, directory)).promise
  assert.equal(done.exitCode, 0, done.output)
  assert.match(done.output, /^here$/m)
  assert.ok(Number(done.output.trim().split('\n').at(-1)) < 30, 'only the processes of the sandbox are listed')
  assert.ok(!existsSync('/tmp/mark'), 'the file never reached the real /tmp')
})

test('a test that runs too long is ended with its children', real, async () => {
  const { directory } = worktree()
  const done = await runCheck(options('sleep 60', directory, { timeoutMs: 700 })).promise
  assert.notEqual(done.exitCode, 0)
  assert.match(done.output, /time limit/)
})

// The whole path of a task: the service, the executor, an agent and the test of the owner's repository.
let service, executor, repository, repositoryId
const terminal = task => ['succeeded', 'failed', 'cancelled'].includes(task.status)
/** Accept what the agent asks, until the task is over. */
const settled = id => until(async () => {
  const task = await service.task(id)
  const asked = task.approvals.find(a => a.status === 'pending')
  if (asked) await service.call(`/api/approvals/${asked.id}`, { method: 'POST', body: { decision: 'accept', revision: asked.revision } })
  return terminal(task) && task
}, `task ${id} to end`, 90000)
const submit = async (key, testCommand) => (await service.submit(key, { repositoryId, instruction: 'fix the sum', testCommand })).body.id

test('a task runs the owner\'s test in the sandbox, and a test that breaks out fails the task with the reason', async () => {
  service = new Service(await createDatabase('ns_check'), { leaseSeconds: 20 })
  await service.start()
  await service.signIn()
  executor = new Executor()
  repository = fixtureRepository()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repository.directory)).code, 0)
  repositoryId = (await service.overview()).repositories[0].id
  executor.start()

  const good = await settled(await submit('check-key-000001', 'node --test'))
  const attempt = good.attempts[0]
  if (!status.ready) {
    assert.equal(good.status, 'failed')
    assert.equal(attempt.result.test.exitCode, REFUSED)
    assert.match(attempt.result.test.output, /The test was not run/)
    assert.match(attempt.result.reason ?? good.reason ?? '', /sandbox|was not run/i)
    return
  }
  assert.equal(good.status, 'succeeded', JSON.stringify(attempt.result.test))
  assert.equal(attempt.result.test.exitCode, 0)

  const leaking = await settled(await submit('check-key-000002', `echo leaked > ${outside}`))
  assert.equal(leaking.status, 'failed')
  assert.notEqual(leaking.attempts[0].result.test.exitCode, 0)
  assert.ok(!existsSync(outside), 'nothing reached the disk outside the worktree')

  const hits = []
  const listener = createServer(socket => { hits.push(socket.remotePort); socket.end() })
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  const net = `node -e "require('net').connect(${listener.address().port},'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(3))"`
  try {
    const reaching = await settled(await submit('check-key-000003', net))
    assert.equal(reaching.status, 'failed')
    assert.equal(reaching.attempts[0].result.test.exitCode, 3)
    assert.deepEqual(hits, [])
  } finally {
    listener.close()
  }
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repository?.remove()
})
