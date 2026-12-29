// Run the owner's test command in a sandbox: writes stay in the task worktree and temporary
// directories, and there is no network unless the owner allows it.
import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { CodexAppServer } from './codex.mjs'

const OUTPUT_CAP = 1024 * 1024
const quoted = path => `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

function seatbelt (directory, network) {
  const writable = [...new Set([directory, realpathSync(tmpdir()), '/private/tmp', '/dev'])]
  return '(version 1)(allow default)' +
    `(deny file-write*)(allow file-write* ${writable.map(p => `(subpath ${quoted(p)})`).join(' ')})` +
    // The Git link of the worktree decides which configuration Git applies. A test may not change it.
    `(deny file-write* (literal ${quoted(`${directory}/.git`)}))` +
    (network ? '' : '(deny network*)')
}

/** Returns `{ promise, stop() }`. The promise resolves to `{ exitCode, output }`. */
export function runCheck ({ command, directory, timeoutMs, network }) {
  if (process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')) {
    const child = spawn('/usr/bin/sandbox-exec', ['-p', seatbelt(directory, network), '/bin/sh', '-c', command],
      { cwd: directory, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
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
