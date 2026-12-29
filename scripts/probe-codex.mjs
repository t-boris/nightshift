// Local protocol check only. No turn/start, no project files, no model credentials.
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

const dir = await mkdtemp(join(tmpdir(), 'nightshift-probe-'))
const app = spawn('codex', ['app-server', '--listen', 'stdio://'], {
  cwd: dir, env: { PATH: process.env.PATH, HOME: dir, CODEX_HOME: dir, TEMP: dir, TMPDIR: dir,
    ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) },
  stdio: ['pipe', 'pipe', 'ignore']
})
const done = once(app, 'close').catch(() => [1])
const timer = setTimeout(() => app.kill('SIGKILL'), 15000)
const send = (method, params, id) => app.stdin.write(JSON.stringify({method, params, id}) + '\n')
let ok = false
try {
  await once(app, 'spawn')
  const lines = createInterface({ input: app.stdout })
  send('initialize', { clientInfo: {name:'nightshift_probe', title:'NightShift', version:'0.1.0'} }, 1)
  for await (const line of lines) {
    const msg = JSON.parse(line)
    if (msg.error) throw new Error('Request rejected, code ' + msg.error.code)
    if (msg.id === 1 && msg.result) {
      console.log('initialize OK')
      send('initialized', {})
      send('thread/start', {cwd:dir, ephemeral:true, sandbox:'read-only', approvalPolicy:'never'}, 2)
    }
    if (msg.id === 2 && msg.result?.thread?.id) {
      console.log('thread/start OK (ephemeral, no model turn)')
      ok = true
      break
    }
  }
  if (!ok) throw new Error('No thread response')
} finally {
  app.stdin.end()
  await done
  clearTimeout(timer)
  await rm(dir, {force:true,recursive:true})
}
