// Noticing a call. A small program lists which programs use a microphone. When a call program holds it for a while, the
// owner is asked on the site whether to record. Nothing is recorded before the owner says yes, and the watching is
// off until the owner turns it on for this computer.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { recording, settings, startCapture, stopCapture } from './recordings.mjs'
import { readJson, writeJson } from './state.mjs'
import { featureAvailable, unavailableWords } from './system.mjs'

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
/** What the owner added with `record watch ignore <name>`: part of a program's name or bundle identifier. */
const ignoredBy = (list, p) => list.some(word => `${p.name ?? ''} ${p.bundle ?? ''}`.toLowerCase().includes(String(word).toLowerCase()))

const number = (name, fallback) => Number(process.env[name]) || fallback
const HOLD_KNOWN_MS = () => number('NIGHTSHIFT_CALL_HOLD_MS', 8000)
const HOLD_OTHER_MS = () => number('NIGHTSHIFT_CALL_HOLD_OTHER_MS', 20000)
/** How long without any call program on the microphone ends an episode (the next call is asked about again). */
const GONE_MS = () => number('NIGHTSHIFT_CALL_GONE_MS', 30000)
/** A recording that was started for a call stops by itself this long after the call program let go of the microphone. */
const STOP_MS = () => number('NIGHTSHIFT_CALL_STOP_MS', 90000)

// A system that cannot notice calls never watches, whatever an old setting says: it is not a fault to report every time.
export const watching = home => settings(home).watch === true && featureAvailable('call-notice')

/** What the watcher sees and asks, for the menu app and for `record watch`. Written only when it changes. */
export const stateFile = home => join(home, 'calls.json')
/** Null when the watcher is not running: a file that is not renewed every few seconds is left over from one that ended. */
export const callState = home => {
  const state = readJson(stateFile(home), null)
  return state && Date.now() - Date.parse(state.at) < 20000 ? state : null
}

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
  if (process.platform !== 'darwin') throw new Error(unavailableWords('call-notice'))
  const source = fileURLToPath(new URL('./capture/micwatch.swift', import.meta.url))
  const binary = join(home, 'bin', 'nightshift-micwatch')
  if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(source).mtimeMs) return binary
  mkdirSync(join(home, 'bin'), { recursive: true, mode: 0o700 })
  await new Promise((done, fail) => execFile('swiftc', ['-O', '-o', binary, source], { timeout: 300000 }, error => error ? fail(error) : done()))
  return binary
}

/** Which of the programs on the microphone count as a call, and what is known about them. */
export function callPrograms (programs, ownPids = [], ignore = []) {
  return programs.filter(p => !ownPids.includes(p.pid) && !IGNORED.test(`${p.name ?? ''} ${p.bundle ?? ''}`) && !ignoredBy(ignore, p)).map(p => {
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
  #opening = null
  #question = null
  #written = ''
  #writtenAt = 0
  #lastPoll = 0
  #timer

  constructor ({ home, call, log }) {
    Object.assign(this, { home, call, log })
  }

  /** Start listening when the owner has turned it on. Safe to call at any time. */
  async sync () {
    const on = watching(this.home)
    // Two calls at once must not start two helpers: the first one is still being found or compiled.
    if (on && !this.#child) await (this.#opening ??= this.#open().finally(() => { this.#opening = null }))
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
    this.#asked = false
    this.#question = null
    this.#written = ''
    rmSync(stateFile(this.home), { force: true })
  }

  /** Tell the menu app, which reads this file, what is seen and whether the owner is being asked. */
  #show (asking, seeing = []) {
    const state = watching(this.home)
      ? { watching: true, seeing: seeing.map(p => ({ name: p.name, known: p.known })), asking }
      : null
    const text = JSON.stringify(state)
    // Written when it changes, and every few seconds otherwise, so that the file shows the watcher is alive.
    if (text === this.#written && Date.now() - this.#writtenAt < 5000) return
    this.#written = text
    this.#writtenAt = Date.now()
    if (state) writeJson(stateFile(this.home), { ...state, at: new Date().toISOString() })
    else rmSync(stateFile(this.home), { force: true })
  }

  /** A note on the computer itself, for a call that was just noticed. The menu bar changes too: this is the surer sign. */
  #tell (apps) {
    if (process.platform !== 'darwin' || process.env.NIGHTSHIFT_NO_LOCAL_NOTICE) return
    const text = `${apps.join(', ')} uses the microphone. Open the NightShift menu to record it or not.`.replaceAll('"', '')
    execFile('osascript', ['-e', `display notification "${text}" with title "A call is on" sound name "Glass"`], () => {})
  }

  /** One look at the microphone: ask about a call, start what the owner agreed to, stop what has ended. */
  async tick () {
    if (this.#busy) return
    this.#busy = true
    try {
      const now = Date.now()
      const running = recording(this.home)
      const own = running?.pid ? [running.pid] : []
      const found = callPrograms(this.#programs, own, settings(this.home).watchIgnore ?? [])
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
          this.#asked = true
          const apps = holding.map(p => p.name)
          // The service answers with the question that is open already, when there is one. It counts as ours only if this
          // computer asked it: an open question of another origin must never make this computer record.
          if (made.existing && !mine(this.home, made.id)) {
            this.log(`A call was noticed (${apps.join(', ')}), but a question that this computer did not ask is open. Nothing is recorded`)
          } else {
            if (!made.existing) remember(this.home, made.id)
            if (made.state === 'asking') {
              this.#question = { id: made.id, apps, since: new Date().toISOString() }
              this.log(`A call was noticed (${apps.join(', ')}). The owner is asked on the site and in the menu`)
              if (!made.existing) this.#tell(apps)
            }
          }
        }
      }

      await this.#answers(running, now)
      // The question stays on this computer's menu until it is answered, here or on the site, or has run out.
      if (this.#question && this.#noticeId === this.#question.id) this.#question = null
      this.#show(this.#question, found)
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
  async #answers (running, now) {
    if (running || this.#noticeId) return
    // While a question is open, look every two seconds; otherwise rarely (an answer that was given while this computer restarted).
    if (now - this.#lastPoll < (this.#question ? 2000 : 15000)) return
    this.#lastPoll = now
    const { notices, asking = [] } = await this.call('/api/executor/call-notices', { method: 'GET' })
    // Answered on the site (no), or run out: the menu stops asking.
    if (this.#question && !asking.includes(this.#question.id) && !notices.some(n => n.id === this.#question.id)) this.#question = null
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
