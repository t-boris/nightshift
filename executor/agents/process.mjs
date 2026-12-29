// A child agent speaking JSON lines on stdio. Shared by the adapters that are not Codex.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export function jsonLines (binary, args, { cwd, env, onMessage, onExit }) {
  const child = spawn(binary, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let exited = false
  let stderr = ''
  const finish = reason => {
    if (exited) return
    exited = true
    // stderr stays on this computer and is only quoted when the process fails.
    onExit(stderr.trim() ? `${reason}: ${stderr.trim().slice(-500)}` : reason)
  }
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
  child.stdin.on('error', () => {})
  child.on('error', error => finish(`${binary} could not start: ${error.message}`))
  child.on('close', code => finish(`${binary} exited with code ${code}`))
  createInterface({ input: child.stdout }).on('line', line => {
    let message
    try { message = JSON.parse(line) } catch { return }
    onMessage(message)
  })
  return {
    write (message) { if (!exited) child.stdin.write(JSON.stringify(message) + '\n') },
    async close () {
      if (exited) return
      const done = new Promise(resolve => child.once('close', resolve))
      child.stdin.end()
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
      await done
      clearTimeout(timer)
    }
  }
}
