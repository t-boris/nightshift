import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { createApp } from '../server/app.mjs'

export const root = fileURLToPath(new URL('..', import.meta.url))

export async function createDatabase (name) {
  const admin = new pg.Client({ connectionString: process.env.NIGHTSHIFT_TEST_DATABASE_URL })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  await admin.query(`CREATE DATABASE ${name}`)
  await admin.end()
  const url = new URL(process.env.NIGHTSHIFT_TEST_DATABASE_URL)
  url.pathname = `/${name}`
  return url.href
}

export async function until (check, what, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = await check().catch(() => null)
    if (value) return value
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

/** A service instance that can be stopped and started again on the same address. */
export class Service {
  constructor (databaseUrl, options = {}) {
    this.databaseUrl = databaseUrl
    // NIGHTSHIFT_TEST_LOG=1 prints what the service logs, e.g. the reason of a 503 that a test saw.
    this.options = { tickMs: 100, log: process.env.NIGHTSHIFT_TEST_LOG ? console.error : () => {}, ...options }
    this.port = 0
    this.cookie = ''
  }

  async start () {
    this.app = await createApp({ databaseUrl: this.databaseUrl, ...this.options })
    this.port = await this.app.listen(this.port, '127.0.0.1')
    this.url = `http://127.0.0.1:${this.port}`
  }

  async stop () { await this.app?.close(); this.app = null }

  async call (path, { method = 'GET', body, headers = {}, cookie = this.cookie } = {}) {
    const response = await fetch(this.url + path, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    })
    return { status: response.status, body: await response.json().catch(() => null), headers: response.headers }
  }

  /** Sign in as the owner, creating the first account with a setup secret when there is none. */
  async signIn () {
    const owner = { email: 'owner@example.test', password: 'owner-password-1' }
    let response = await this.call('/api/session', { method: 'POST', body: owner })
    let secret = null
    if (response.status !== 201) {
      secret = await this.app.createSetupSecret()
      response = await this.call('/api/register', { method: 'POST', body: { ...owner, name: 'Owner', setupSecret: secret } })
    }
    this.cookie = response.headers.get('set-cookie').split(';')[0]
    return secret
  }

  task = async id => (await this.call(`/api/tasks/${id}`)).body
  overview = async () => (await this.call('/api/overview')).body

  submit (key, body) {
    return this.call('/api/tasks', { method: 'POST', body, headers: { 'idempotency-key': key } })
  }
}

export function fixtureRepository () {
  const directory = mkdtempSync(join(tmpdir(), 'ns-repo-'))
  const git = (...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  writeFileSync(join(directory, 'sum.mjs'), 'export const sum = (a, b) => a - b\n')
  writeFileSync(join(directory, 'sum.test.mjs'),
    "import test from 'node:test'\nimport assert from 'node:assert'\nimport { sum } from './sum.mjs'\ntest('adds', () => assert.equal(sum(2, 2), 4))\n")
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'fixture')
  return { directory, git, remove: () => rmSync(directory, { recursive: true, force: true }) }
}

export class Executor {
  constructor () {
    this.home = mkdtempSync(join(tmpdir(), 'ns-home-'))
    this.log = join(this.home, 'turns.log')
    this.output = ''
    this.env = {
      ...process.env,
      NIGHTSHIFT_HOME: this.home,
      NIGHTSHIFT_CODEX_BIN: join(root, 'test/fake-codex.mjs'),
      CODEX_HOME: join(this.home, 'codex'),
      // The tests never touch the agents installed on this computer.
      ...Object.fromEntries(['CLAUDE', 'COPILOT', 'ANTIGRAVITY', 'CLINE']
        .map(name => [`NIGHTSHIFT_${name}_BIN`, join(this.home, 'not-installed')])),
      NIGHTSHIFT_FAKE_LOG: this.log,
      // A test must not put a note on the screen of the person who runs it.
      NIGHTSHIFT_NO_LOCAL_NOTICE: '1'
    }
    delete this.env.NODE_TEST_CONTEXT
  }

  cli (...args) {
    return new Promise(resolve => {
      const child = spawn(process.execPath, ['executor/cli.mjs', ...args], { cwd: root, env: this.env })
      let output = ''
      child.stdout.on('data', d => { output += d })
      child.stderr.on('data', d => { output += d })
      child.on('close', code => resolve({ code, output }))
    })
  }

  start () {
    this.child = spawn(process.execPath, ['executor/cli.mjs', 'start'], { cwd: root, env: this.env })
    this.child.stdout.on('data', d => { this.output += d })
    this.child.stderr.on('data', d => { this.output += d })
    this.exited = new Promise(resolve => this.child.once('close', resolve))
  }

  async stop (signal = 'SIGTERM') {
    if (!this.child) return
    this.child.kill(signal)
    await this.exited
    this.child = null
  }

  /** Number of model turns ever started on this computer. */
  turns () { return existsSync(this.log) ? readFileSync(this.log, 'utf8').trim().split('\n').length : 0 }

  remove () { rmSync(this.home, { recursive: true, force: true }) }
}
