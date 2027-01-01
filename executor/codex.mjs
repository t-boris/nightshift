// Bridge to one managed `codex app-server` child over JSON lines on stdio (F25).
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const REQUEST_TIMEOUT_MS = 60000

export class CodexAppServer {
  #child
  #pending = new Map()
  #nextId = 1
  #exited = false
  #stderr = ''

  /**
   * @param {object} options
   * @param {string} options.cwd        task worktree
   * @param {Function} options.onNotification  (method, params)
   * @param {Function} options.onRequest       (id, method, params), a request initiated by Codex
   * @param {Function} options.onExit          (reason)
   */
  constructor ({ cwd, args = [], env = process.env, scope, onNotification = () => {}, onRequest, onExit = () => {} }) {
    const binary = scope?.binary ?? (process.env.NIGHTSHIFT_CODEX_BIN || 'codex')
    this.#child = spawn(binary, [...(scope?.prefix ?? []), ...args, 'app-server', '--listen', 'stdio://'], {
      cwd, env: scope?.env ?? env, stdio: ['pipe', 'pipe', 'pipe']
    })
    // stderr stays on this computer and is only quoted if the process fails.
    this.#child.stderr.on('data', chunk => { this.#stderr = (this.#stderr + chunk).slice(-2000) })
    this.#child.stdin.on('error', () => {})
    this.#child.on('error', error => this.#finish(`Codex could not start: ${error.message}`, onExit))
    this.#child.on('close', code => this.#finish(`Codex exited with code ${code}`, onExit))
    createInterface({ input: this.#child.stdout }).on('line', line => {
      let message
      try { message = JSON.parse(line) } catch { return }
      if (message.method && message.id !== undefined) onRequest(message.id, message.method, message.params ?? {})
      else if (message.method) onNotification(message.method, message.params ?? {})
      else this.#settle(message)
    })
  }

  #finish (reason, onExit) {
    if (this.#exited) return
    this.#exited = true
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer)
      reject(new Error(reason))
    }
    this.#pending.clear()
    onExit(reason)
  }

  #settle ({ id, result, error }) {
    const pending = this.#pending.get(id)
    if (!pending) return
    this.#pending.delete(id)
    clearTimeout(pending.timer)
    if (error) pending.reject(new Error(error.message || `Codex error ${error.code}`))
    else pending.resolve(result)
  }

  #write (message) {
    if (!this.#exited) this.#child.stdin.write(JSON.stringify(message) + '\n')
  }

  request (method, params, timeoutMs = REQUEST_TIMEOUT_MS) {
    if (this.#exited) return Promise.reject(new Error('Codex is not running'))
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`Codex did not answer ${method}`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      this.#write({ id, method, params })
    })
  }

  notify (method, params = {}) { this.#write({ method, params }) }
  respond (id, result) { this.#write({ id, result }) }
  refuse (id, message) { this.#write({ id, error: { code: -32601, message } }) }

  async initialize () {
    await this.request('initialize', { clientInfo: { name: 'nightshift', title: 'NightShift', version: '0.1.0' } })
    this.notify('initialized')
  }

  async close () {
    if (this.#exited) return
    const done = new Promise(resolve => this.#child.once('close', resolve))
    this.#child.stdin.end()
    const timer = setTimeout(() => this.#child.kill('SIGKILL'), 3000)
    await done
    clearTimeout(timer)
  }

  get diagnostics () { return this.#stderr }
}

/** The skills Codex has for a folder: name, description and where its SKILL.md is. */
export async function codexSkills (cwd) {
  const codex = new CodexAppServer({ cwd, onNotification () {}, onRequest () {}, onExit () {} })
  try {
    await codex.initialize()
    const { data } = await codex.request('skills/list', { cwds: [cwd] }, 20000)
    return (data ?? []).flatMap(d => d.skills ?? []).filter(s => s.enabled !== false && s.name && s.path)
  } finally {
    await codex.close()
  }
}

/** The models this account may use, as Codex lists them. */
export async function codexModels () {
  const codex = new CodexAppServer({ cwd: process.cwd(), onNotification () {}, onRequest () {}, onExit () {} })
  try {
    await codex.initialize()
    const { data } = await codex.request('model/list', {}, 15000)
    return (data ?? []).filter(m => !m.hidden).map(m => m.id)
  } finally {
    await codex.close()
  }
}
