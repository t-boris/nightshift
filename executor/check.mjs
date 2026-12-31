// Run the owner's test command in a sandbox: writes stay in the task worktree and temporary
// directories, and there is no network unless the owner allows it.
//   macOS    Seatbelt (sandbox-exec)
//   Linux    bubblewrap, a program of the system that NightShift never installs. Without it, or on a computer that does
//            not let a user make the namespaces it needs, the test is refused and not run: never the Codex sandbox, and
//            never without isolation.
//   others   the Codex sandbox
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CodexAppServer } from './codex.mjs'

const OUTPUT_CAP = 1024 * 1024
/** The exit code of a test that was not run because the sandbox could not be made (the shell's "cannot execute"). */
export const REFUSED = 126
const quoted = path => `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

function seatbelt (directory, network) {
  const writable = [...new Set([directory, realpathSync(tmpdir()), '/private/tmp', '/dev'])]
  return '(version 1)(allow default)' +
    `(deny file-write*)(allow file-write* ${writable.map(p => `(subpath ${quoted(p)})`).join(' ')})` +
    // The Git link of the worktree decides which configuration Git applies. A test may not change it.
    `(deny file-write* (literal ${quoted(`${directory}/.git`)}))` +
    (network ? '' : '(deny network*)')
}

/** Start the command in a group of its own, keep the last megabyte of its output, and end the whole group on stop or timeout. */
function spawnCheck (file, args, { directory, timeoutMs, env }) {
  const child = spawn(file, args, { cwd: directory, detached: true, stdio: ['ignore', 'pipe', 'pipe'], ...(env ? { env } : {}) })
  let output = ''
  const collect = chunk => { output = (output + chunk).slice(-OUTPUT_CAP) }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  // The whole process group, so that nothing the command started is left running.
  const stop = () => { try { process.kill(-child.pid, 'SIGKILL') } catch {} }
  const timer = setTimeout(() => { output += '\nThe check exceeded its time limit'; stop() }, timeoutMs)
  const promise = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('exit', () => setTimeout(stop, 200))
    child.on('close', code => { clearTimeout(timer); resolve({ exitCode: code ?? 137, output }) })
  })
  return { promise, stop }
}

// ---- Linux: bubblewrap

const bubblewrapBinary = env => env.NIGHTSHIFT_BWRAP_BIN || 'bwrap'

/** The folders Git needs to read when the test runs in a linked worktree: its link file, its own folder and the common one. */
function gitFolders (directory) {
  const link = join(directory, '.git')
  if (!existsSync(link)) return []
  const folders = [link]
  if (statSync(link).isFile()) {
    const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(link, 'utf8'))?.[1]
    const own = gitdir && resolve(directory, gitdir)
    if (own && existsSync(own)) {
      folders.push(own)
      const common = existsSync(join(own, 'commondir')) && resolve(own, readFileSync(join(own, 'commondir'), 'utf8').trim())
      if (common && existsSync(common)) folders.push(common)
    }
  }
  return [...new Set(folders)]
}

/**
 * The isolation that does not depend on the worktree. Every namespace is new, so the network one too: there is no network
 * unless the owner allowed it. The whole disk is readable and not writable, and memory is the only temporary space, so a
 * test never leaves a file in /tmp.
 */
const isolation = network => [
  '--unshare-all', ...(network ? ['--share-net'] : []), '--die-with-parent', '--cap-drop', 'ALL',
  '--ro-bind', '/', '/', '--dev', '/dev',
  // A fresh /proc, never the real one: the real one would let a test reach the files of the executor through /proc/<pid>/root.
  '--proc', '/proc', '--tmpfs', '/tmp', ...(existsSync('/var/tmp') ? ['--tmpfs', '/var/tmp'] : [])
]

/**
 * The arguments for bubblewrap (the command follows them after `--`). The worktree is the one place a test writes,
 * except for the Git link that decides which configuration Git applies.
 */
export function contour ({ directory, network }) {
  return [
    ...isolation(network),
    // Mounted after the temporary folders: a worktree that lies under /tmp stays where it is.
    '--bind', directory, directory,
    ...gitFolders(directory).flatMap(folder => ['--ro-bind', folder, folder]),
    '--chdir', directory, '--setenv', 'TMPDIR', '/tmp'
  ]
}

const INSTALL = 'Install it with the package manager of this computer, then run the task again: ' +
  'sudo apt install bubblewrap (Debian, Ubuntu), sudo dnf install bubblewrap (Fedora, RHEL), ' +
  'sudo pacman -S bubblewrap (Arch), apk add bubblewrap (Alpine). NightShift does not install it for you and never runs a test without it'

/** Does bubblewrap work here? A success is remembered for ten minutes, a failure never: the owner may fix it any moment. */
const worked = new Map()
async function probe (bin, env) {
  const known = worked.get(bin)
  if (known && Date.now() - known < 10 * 60 * 1000) return { ready: true }
  const trial = [...isolation(false), '--', 'true']
  const failed = await new Promise(done => execFile(bin, trial, { env, timeout: 15000 }, (error, _out, stderr) => done(error ? { error, stderr: String(stderr).trim() } : null)))
  if (!failed) {
    worked.set(bin, Date.now())
    return { ready: true }
  }
  if (failed.error.code === 'ENOENT') return { ready: false, missing: true, why: `bubblewrap is not installed, so the test was not run. ${INSTALL}` }
  const said = failed.stderr.split('\n').find(line => line.trim()) ?? failed.error.message
  return {
    ready: false,
    why: `bubblewrap is installed, but this computer does not let it isolate a test (${said}). ` +
      'A user must be allowed to make namespaces: on Ubuntu 24.04 see kernel.apparmor_restrict_unprivileged_userns, ' +
      'in a container the seccomp profile and the masked /proc are the usual cause. NightShift never runs a test without isolation'
  }
}

/** Run the command in the bubblewrap contour. Where one cannot be made, the test is refused: `{ exitCode: 126, refused: true }`. */
export function bubblewrapCheck ({ command, directory, timeoutMs, network, env = process.env }) {
  let running = null
  let stopped = false
  const stop = () => { stopped = true; running?.stop() }
  const promise = probe(bubblewrapBinary(env), env).then(state => {
    if (!state.ready) return { exitCode: REFUSED, refused: true, output: `The test was not run. ${state.why}` }
    if (stopped) return { exitCode: 137, output: '' }
    running = spawnCheck(bubblewrapBinary(env), [...contour({ directory, network }), '--', '/bin/sh', '-c', command], { directory, timeoutMs, env })
    return running.promise
  })
  return { promise, stop }
}

/**
 * Which sandbox this computer has for the owner's tests, and whether it works: `{ kind, ready, why? }`.
 * It is shown on Computers, so that a computer that would refuse a test says so before a task meets it.
 */
export async function sandboxStatus ({ env = process.env } = {}) {
  if (process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')) return { kind: 'seatbelt', ready: true }
  if (process.platform === 'linux') {
    const state = await probe(bubblewrapBinary(env), env)
    return state.ready ? { kind: 'bubblewrap', ready: true } : { kind: 'none', ready: false, why: state.why }
  }
  return { kind: 'codex', ready: true }
}

/** Returns `{ promise, stop() }`. The promise resolves to `{ exitCode, output }`, and `refused: true` when the test was not run. */
export function runCheck ({ command, directory, timeoutMs, network, env }) {
  if (process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')) {
    return spawnCheck('/usr/bin/sandbox-exec', ['-p', seatbelt(directory, network), '/bin/sh', '-c', command], { directory, timeoutMs })
  }
  if (process.platform === 'linux') return bubblewrapCheck({ command, directory, timeoutMs, network, env })
  return codexCheck({ command, directory, timeoutMs, network })
}

/** Elsewhere the Codex sandbox runs the command. Without Codex the check cannot run safely and fails. */
function codexCheck ({ command, directory, timeoutMs, network }) {
  const codex = new CodexAppServer({ cwd: directory, onRequest: (id) => codex.refuse(id, 'Not supported') })
  const processId = `check-${process.pid}`
  const shell = process.platform === 'win32' ? ['cmd.exe', '/d', '/s', '/c'] : ['/bin/sh', '-c']
  const promise = codex.initialize().then(() => codex.request('command/exec', {
    command: [...shell, command],
    processId,
    cwd: directory,
    timeoutMs,
    outputBytesCap: OUTPUT_CAP,
    sandboxPolicy: {
      type: 'workspaceWrite', writableRoots: [directory], networkAccess: network,
      excludeTmpdirEnvVar: false, excludeSlashTmp: false
    }
  }, timeoutMs + 30000)).then(result => ({
    exitCode: result.exitCode, output: [result.stdout, result.stderr].filter(Boolean).join('\n')
  })).finally(() => codex.close())
  return { promise, stop: () => { codex.request('command/exec/terminate', { processId }).catch(() => {}) } }
}
