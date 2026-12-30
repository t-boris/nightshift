// Noticing a call. A small program lists which programs use a microphone. When a call program holds it for a while, the
// owner is asked on the site whether to record. Nothing is recorded before the owner says yes, and the watching is
// off until the owner turns it on for this computer.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { recording, settings, startCapture, stopCapture } from './recordings.mjs'
import { readJson, writeJson } from './state.mjs'

/** Programs that are used for calls. The key is the start of a bundle identifier. */
const CALL_APPS = [
  ['us.zoom.xos', 'Zoom', 'zoom'], ['com.microsoft.teams', 'Microsoft Teams', 'teams'], ['com.tinyspeck.slackmacgap', 'Slack', ''],
  ['com.apple.FaceTime', 'FaceTime', ''], ['com.hnc.Discord', 'Discord', ''], ['net.whatsapp.WhatsApp', 'WhatsApp', ''],
  ['com.cisco.webexmeetingsapp', 'Webex', ''], ['com.skype.skype', 'Skype', ''],
  // A browser holds the microphone for a call in a tab. Which service it is cannot be seen from outside.
  ['com.google.Chrome', 'Chrome', ''], ['com.apple.Safari', 'Safari', ''], ['company.thebrowser.Browser', 'Arc', ''],
  ['org.mozilla.firefox', 'Firefox', ''], ['com.microsoft.edgemac', 'Edge', ''], ['com.brave.Browser', 'Brave', '']
]
/** What is never a call: NightShift itself, and tools that hold the microphone for a moment to type what is said. */
const IGNORED = /nightshift|^capture$|wispr|superwhisper|dictation|siri|corespeech|speechrecognition/i

const number = (name, fallback) => Number(process.env[name]) || fallback
const HOLD_KNOWN_MS = () => number('NIGHTSHIFT_CALL_HOLD_MS', 8000)
const HOLD_OTHER_MS = () => number('NIGHTSHIFT_CALL_HOLD_OTHER_MS', 20000)
/** How long without any call program on the microphone ends an episode (the next call is asked about again). */
const GONE_MS = () => number('NIGHTSHIFT_CALL_GONE_MS', 30000)
/** A recording that was started for a call stops by itself this long after the call program let go of the microphone. */
const STOP_MS = () => number('NIGHTSHIFT_CALL_STOP_MS', 90000)

export const watching = home => settings(home).watch === true

/**
 * The questions this computer asked. It records only for an answer to one of these: a service that invented a yes would
 * otherwise be able to start a recording here.
 */
const asked = home => join(home, 'call-questions.json')
const remember = (home, id) => writeJson(asked(home), [...readJson(asked(home), []).slice(-20), id])
const mine = (home, id) => readJson(asked(home), []).includes(id)

/** The program that lists microphone users. On macOS it is compiled from the source beside this file when first needed. */
async function program (home) {
  if (process.env.NIGHTSHIFT_MICWATCH_BIN) return process.env.NIGHTSHIFT_MICWATCH_BIN
  if (process.platform !== 'darwin') throw new Error('Noticing calls is available on macOS only')
  const source = fileURLToPath(new URL('./capture/micwatch.swift', import.meta.url))
  const binary = join(home, 'bin', 'nightshift-micwatch')
  if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(source).mtimeMs) return binary
  mkdirSync(join(home, 'bin'), { recursive: true, mode: 0o700 })
  await new Promise((done, fail) => execFile('swiftc', ['-O', '-o', binary, source], { timeout: 300000 }, error => error ? fail(error) : done()))
  return binary
}

/** Which of the programs on the microphone count as a call, and what is known about them. */
export function callPrograms (programs, ownPids = []) {
  return programs.filter(p => !ownPids.includes(p.pid) && !IGNORED.test(`${p.name ?? ''} ${p.bundle ?? ''}`)).map(p => {
    const known = CALL_APPS.find(([prefix]) => (p.bundle ?? '').startsWith(prefix))
    return { key: p.bundle || p.name, name: known?.[1] ?? p.name ?? p.bundle, venue: known?.[2] ?? '', known: Boolean(known) }
  })
}

export class CallWatcher {
  #child
  #programs = []
  #since = new Map()
  #asked = false
  #goneSince = null
  #noticeId = null
  #stopping = false
  #busy = false
  #timer

  constructor ({ home, call, log }) {
    Object.assign(this, { home, call, log })
  }

  /** Start listening when the owner has turned it on. Safe to call at any time. */
  async sync () {
    const on = watching(this.home)
    if (on && !this.#child) await this.#open()
    if (!on && this.#child) this.stop()
    if (on && !this.#timer) {
      this.#timer = setInterval(() => this.tick().catch(error => this.log(`Calls: ${error.message}`)), 1000)
      this.#timer.unref()
    }
  }

  async #open () {
    let binary
    try {
      binary = await program(this.home)
    } catch (error) {
      if (!this.reportedMissing) this.log(`Calls cannot be noticed: ${error.message}`)
      this.reportedMissing = true
      return
    }
    this.reportedMissing = false
    const child = spawn(binary, [], { stdio: ['ignore', 'pipe', 'ignore'] })
    child.unref()
    child.stdout.unref()
    this.#child = child
    let pending = ''
    child.stdout.on('data', chunk => {
      pending += chunk
      for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
        const line = pending.slice(0, end)
        pending = pending.slice(end + 1)
        try {
          this.#programs = JSON.parse(line).input ?? []
        } catch {}
      }
    })
    const closed = () => { if (this.#child === child) { this.#child = null; this.#programs = [] } }
    child.on('exit', closed)
    child.on('error', closed)
  }

  stop () {
    clearInterval(this.#timer)
    this.#timer = null
    this.#child?.kill()
    this.#child = null
    this.#programs = []
    this.#since.clear()
  }

  /** One look at the microphone: ask about a call, start what the owner agreed to, stop what has ended. */
  async tick () {
    if (this.#busy) return
    this.#busy = true
    try {
      const now = Date.now()
      const running = recording(this.home)
      const own = running?.pid ? [running.pid] : []
      const found = callPrograms(this.#programs, own)
      for (const p of found) if (!this.#since.has(p.key)) this.#since.set(p.key, now)
      for (const key of [...this.#since.keys()]) if (!found.some(p => p.key === key)) this.#since.delete(key)

      this.#goneSince = found.length ? null : (this.#goneSince ?? now)
      if (this.#goneSince !== null && now - this.#goneSince >= GONE_MS()) this.#asked = false

      // Ask once per call, and never while a recording is already running.
      if (!this.#asked && !running) {
        const holding = found.filter(p => now - this.#since.get(p.key) >= (p.known ? HOLD_KNOWN_MS() : HOLD_OTHER_MS()))
        if (holding.length) {
          const venue = holding.find(p => p.venue)?.venue ?? ''
          const made = await this.call('/api/executor/call-notices', { body: { apps: holding.map(p => p.name), venue } })
          remember(this.home, made.id)
          this.#asked = true
          this.log(`A call was noticed (${holding.map(p => p.name).join(', ')}). The owner is asked on the site`)
        }
      }

      await this.#answers(running)
      const going = recording(this.home)
      // The recording that was started for a call ends with the call.
      if (this.#noticeId && going && !this.#stopping && this.#goneSince !== null && now - this.#goneSince >= STOP_MS()) {
        this.#stopping = true
        this.log('The call has ended. Stopping the recording')
        await stopCapture(this.home).catch(error => this.log(`Stopping the recording: ${error.message}`))
        this.#stopping = false
      }
      if (this.#noticeId && !going) {
        await this.call(`/api/executor/call-notices/${this.#noticeId}`, { method: 'PUT', body: { state: 'ended' } }).catch(() => {})
        this.#noticeId = null
      }
    } finally {
      this.#busy = false
    }
  }

  /** The owner said yes on the site: record this call. */
  async #answers (running) {
    if (running || this.#noticeId) return
    const { notices } = await this.call('/api/executor/call-notices', { method: 'GET' })
    const [notice] = notices.filter(n => mine(this.home, n.id))
    if (!notice) return
    try {
      // Saying yes on the site is the owner's word that everyone in the call was told.
      await startCapture(this.home, { id: notice.space_id, title: notice.title }, { call: true, title: notice.title })
      this.#noticeId = notice.id
      await this.call(`/api/executor/call-notices/${notice.id}`, { method: 'PUT', body: { state: 'recording' } })
      this.log(`Recording the call "${notice.title}"`)
    } catch (error) {
      this.log(`The call could not be recorded: ${error.message}`)
      await this.call(`/api/executor/call-notices/${notice.id}`, { method: 'PUT', body: { state: 'failed', note: error.message } }).catch(() => {})
    }
  }
}
