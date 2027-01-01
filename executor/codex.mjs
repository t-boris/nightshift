// Bridge to one managed `codex app-server` child over JSON lines on stdio (F25).
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const REQUEST_TIMEOUT_MS = 60000

/** Run the provider's browser flow on this Mac. Neither a terminal nor a model turn is needed. */
export async function browserCodexLogin (profile, open = url => new Promise((resolve, reject) =>
  execFile('/usr/bin/open', [url], error => error ? reject(error) : resolve()))) {
  let attempt
  let finish
  const completed = new Promise(resolve => { finish = resolve })
  const app = new CodexAppServer({ cwd: profile.directory, scope: profile,
    onNotification: (method, data) => {
      if (method === 'account/login/completed' && data.loginId === attempt) finish(data.success)
    },
    onRequest: (id, method) => app.refuse(id, `Unexpected login request: ${method}`),
    onExit: () => finish(false)
  })
  const timer = setTimeout(() => finish(false), 5 * 60_000)
  try {
    await app.initialize()
    const response = await app.request('account/login/start', { type: 'chatgpt', useHostedLoginSuccessPage: true, appBrand: 'codex' })
    attempt = response.loginId
    const url = new URL(response.authUrl)
    if (!attempt || url.protocol !== 'https:' || url.username || url.password || url.port || !['auth.openai.com', 'chatgpt.com'].includes(url.hostname)) {
      throw new Error('Codex did not return a valid ChatGPT sign-in address.')
    }
    await open(url.href)
    if (!await completed) throw new Error('Codex sign-in was cancelled, expired, or failed. Try Sign in to Codex again.')
  } finally {
    clearTimeout(timer)
    app.close()
  }
}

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
    this.#child = spawn(binary, [...(scope?.prefix ?? []), ...args, ...(scope?.args ?? []), 'app-server', '--listen', 'stdio://'], {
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

  async initialize ({ experimental = false } = {}) {
    await this.request('initialize', { clientInfo: { name: 'nightshift', title: 'NightShift', version: '0.1.0' },
      ...(experimental && { capabilities: { experimentalApi: true } }) })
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
