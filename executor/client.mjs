// The outbound connection to the paired service: cursors, lease renewal and the one local slot.
// It runs over a WebSocket, or over authenticated HTTPS requests with the same frames when the upgrade is blocked.
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { EXCHANGE_FRAMES_MAX, CHANNEL_PATH, CLOSE_REVOKED, PROTOCOL_VERSION, assertSafeSite, sha256 } from '../shared/protocol.mjs'
import { repositoryAddress } from '../shared/address.mjs'
import { blockReason, workerBlock } from '../shared/agents.mjs'
import { processAnalysis } from './analysis.mjs'
import { processXRayRun } from './xray/worker.mjs'
import { processQARun } from './qa-worker.mjs'
import { processRepoReadJob } from './files-worker.mjs'
import { processDeploymentObservation } from './deployments-worker.mjs'
import { capabilities, computerLabels } from './capabilities.mjs'
import { sandboxStatus } from './check.mjs'
import { branchHead, git, gitAddress } from './git.mjs'
import { syncCallFiles } from './callfiles.mjs'
import { CallWatcher } from './callwatch.mjs'
import { processRecordings, speechReadiness } from './recordings.mjs'
import { holdsSound, serveVoice } from './voice.mjs'
import { recoverInvocation, Runner } from './runner.mjs'
import { conciergeOn, desk } from './concierge.mjs'
import { takeSaid } from './live.mjs'
import { describeFailure } from './outage.mjs'
import { Journal, readJson, writeJson } from './state.mjs'
import { measure } from './stats.mjs'
import { describeSystem } from './system.mjs'
import { addToWorkspace, destinationsOf, reconcile, setWorkspace, workspaceOf } from './workspace.mjs'

const BATCH_EVENTS = 20
const BATCH_BYTES = 1024 * 1024
const POLL_WAIT_SECONDS = 20
// After this many refused upgrades in a row the executor polls, and tries the socket again later.
const UPGRADE_ATTEMPTS = 2
const FALLBACK_MS = 5 * 60 * 1000
const HOUSEKEEPING_MS = 5000
// Installed tools change under a running executor, so what it offers is looked at again.
const CAPABILITY_MS = 60000
const STATS_MS = Number(process.env.NIGHTSHIFT_STATS_MS) || 30000
const BRANCH_MS = Number(process.env.NIGHTSHIFT_BRANCH_MS) || 15000
const SAY_MS = 500
const REQUEST_MS = Number(process.env.NIGHTSHIFT_REQUEST_MS) || 10000
const VOICE_MS = Number(process.env.NIGHTSHIFT_VOICE_MS) || 2000
const XRAY_MS = Number(process.env.NIGHTSHIFT_XRAY_MS) || 1500
const TOOLS_MS = Number(process.env.NIGHTSHIFT_TOOLS_MS) || 1000
// Over WebSocket the service says when there is work of these kinds. This look is for a message that was lost.
const SWEEP_MS = Number(process.env.NIGHTSHIFT_SWEEP_MS) || 30000
const RECORDING_MS = Number(process.env.NIGHTSHIFT_RECORDING_MS) || 3000

/** The owner's pause switch: a file, so the menu app and the command line share it with a running executor. */
export const pauseFile = home => join(home, 'paused')

export const repositoryId = (deviceId, path) => `repo_${sha256(`${deviceId}\n${path}`).slice(0, 16)}`

export class ServiceError extends Error {
  constructor (status, message, reason) {
    super(message)
    this.status = status
    if (reason) this.reason = reason
  }
}

export async function callService (site, path, { method = 'POST', credential, body, headers, timeoutMs = 10000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const response = await fetch(assertSafeSite(site) + path, {
    method,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new ServiceError(response.status, result.error || `The service answered ${response.status}`, result.cause)
  return result
}

export class ExecutorClient {
  #socket = null
  #welcomed = false
  #sentThrough = 0
  #stopped = false
  // Attempts in progress, by id. The service decides how many there are (F19).
  #running = new Map()
  #leaseSeconds = 60
  #leaseRequests = new Map()
  #leaseRequestId = 0
  #timers = []
  #asking = false
  #syncing = null
  #voiceLater = null
  #failures = 0
  #wakeReconnect = null
  // HTTPS fallback state
  #polling = false
  #outgoing = []
  #pumping = false
  #pollAbort = null
  #refusedUpgrades = 0
  #fallbackUntil = 0
  #transport = null
  #hearing = false
  #hearAgain = false
  #analyzingXray = false
  #analyzeXrayAgain = false
  #runningTools = false
  #runToolsAgain = false
  #accepting = null
  #agents = []
  #transcribing = false
  #callWatcher = null
  #sendingFiles = false
  #reading = false
  #reportedAgents = null

  constructor ({ home, pairing, log = console.log }) {
    this.home = home
    this.pairing = pairing
    this.log = log
    this.journal = new Journal(home, pairing.deviceId)
    this.journal.onAppend(() => this.#flush())
  }

  #repositories () { return readJson(join(this.home, 'repositories.json'), []) }

  /** Tell the service which agents this computer offers, when that changed or a connection is new. */
  async #reportAgents ({ always = false, fresh = false } = {}) {
    this.#agents = await capabilities(this.home, { fresh })
    const agents = this.#agents.map(({ command, controls, ...rest }) => rest)
    const labels = computerLabels(agents)
    const report = JSON.stringify({ agents, labels })
    if (!always && report === this.#reportedAgents) return
    await callService(this.pairing.site, '/api/executor/agents',
      { method: 'PUT', credential: this.pairing.credential, body: { agents, labels } })
    this.#reportedAgents = report
  }

  /** Take the sound of what the owner is saying and turn it into text. One look at a time; a nudge during one asks for another. */
  async #voice () {
    if (this.#hearing) { this.#hearAgain = true; return }
    this.#hearing = true
    const call = (path, options) => callService(this.pairing.site, path, { credential: this.pairing.credential, method: 'POST', ...options })
    try {
      do {
        this.#hearAgain = false
        // A run that fails (a piece of a session that was given up meanwhile is gone) must not drop the nudge that came
        // during it: that nudge is the one that tells this computer to forget the session.
        await serveVoice(this.home, call, { log: message => this.log(message) })
          .catch(error => this.log(`Voice: ${error.message}`))
      } while (this.#hearAgain)
    } finally {
      this.#hearing = false
    }
    // The service says when it sees a change, but a session that comes and goes between two of its looks is never
    // seen, and the sound of one that was given up while this computer was connecting is never mentioned. While any
    // sound is kept here, look again until nothing is.
    if (!this.#stopped && holdsSound(this.home) && !this.#voiceLater) {
      this.#voiceLater = setTimeout(() => { this.#voiceLater = null; if (!this.#stopped) this.#voice() }, VOICE_MS)
      this.#voiceLater.unref()
    }
  }

  /** Run queued static Code X-Ray / PR Impact / Audit jobs (separate from agent runner, zero model spend). */
  async #xray () {
    if (!this.#welcomed || this.#stopped || this.#paused()) return
    if (this.#analyzingXray) { this.#analyzeXrayAgain = true; return }
    this.#analyzingXray = true
    const call = (path, options) => callService(this.pairing.site, path, { credential: this.pairing.credential, method: 'POST', ...options })
    try {
      do {
        this.#analyzeXrayAgain = false
        while (!this.#stopped && this.#welcomed && !this.#paused()) {
          const ran = await processXRayRun({
            home: this.home,
            pairing: this.pairing,
            call,
            log: message => this.log(message),
            repositories: this.#repositories()
          }).catch(error => { this.log(`X-Ray: ${error.message}`); return false })
          if (!ran) break
        }
      } while (this.#analyzeXrayAgain && !this.#stopped && this.#welcomed && !this.#paused())
    } finally {
      this.#analyzingXray = false
    }
  }

  /** Run queued Wave 1 non-agent tool jobs: Files/Docs SHA reads, Deployment probes, and End-to-End QA. */
  async #tools () {
    if (!this.#welcomed || this.#stopped) return
    if (this.#runningTools) { this.#runToolsAgain = true; return }
    this.#runningTools = true
    const call = (path, options) => callService(this.pairing.site, path, { credential: this.pairing.credential, method: 'POST', ...options })
    const log = message => this.log(message)
    try {
      do {
        this.#runToolsAgain = false
        while (!this.#stopped && this.#welcomed) {
          let worked = false
          if (await processRepoReadJob({ pairing: this.pairing, call, log, repositories: this.#repositories() }).catch(err => { log(`Files/Preview: ${err.message}`); return false })) worked = true
          if (await processDeploymentObservation({ call, log }).catch(err => { log(`Deployments: ${err.message}`); return false })) worked = true
          if (!this.#paused() && await processQARun({ call, log }).catch(err => { log(`QA: ${err.message}`); return false })) worked = true
          if (!worked) break
        }
      } while (this.#runToolsAgain && !this.#stopped && this.#welcomed)
    } finally {
      this.#runningTools = false
    }
  }

  /** What this computer measures about itself, so the site can show it. A miss is not worth a message. */
  async #reportStats () {
    const stats = {
      ...await measure(this.home), voice: speechReadiness(this.home), system: describeSystem({ sandbox: await sandboxStatus() }),
      workspace: workspaceOf(this.home).path, outputRedaction: true, billingControl: true
    }
    await callService(this.pairing.site, '/api/executor/stats',
      { method: 'PUT', credential: this.pairing.credential, body: stats })
  }

  #status (changes = {}) {
    writeJson(join(this.home, 'status.json'), {
      pid: process.pid,
      connected: this.#welcomed,
      // Why it is not connected, while it is not: the part that failed, and since when.
      outage: this.#welcomed ? null : this.#outage,
      transport: this.#welcomed ? this.#transport : null,
      paused: this.#paused(),
      active: this.#tasksRunning()[0] ?? null,
      running: this.#tasksRunning(),
      updatedAt: new Date().toISOString(),
      ...changes
    })
  }

  /** Transcribe what waits and read what was asked for. One of each at a time. */
  async #recordings () {
    const call = (path, options) => callService(this.pairing.site, path, { credential: this.pairing.credential, ...options })
    const log = message => this.log(message)
    // What the assistant of a call has written is sent to the call.
    if (this.#welcomed && !this.#sendingFiles) {
      this.#sendingFiles = true
      syncCallFiles(this.home, call, { log }).catch(error => log(`Files of a call: ${error.message}`)).finally(() => { this.#sendingFiles = false })
    }
    // Noticing a call is on only when the owner turned it on for this computer, and only with a service to ask.
    if (this.#welcomed && !this.#stopped) {
      this.#callWatcher ??= new CallWatcher({ home: this.home, call, log })
      this.#callWatcher.sync().catch(error => log(`Calls: ${error.message}`))
    }
    if (!this.#transcribing) {
      this.#transcribing = true
      processRecordings(this.home, call, { log })
        .catch(error => log(`Recordings: ${error.message}`))
        .finally(() => { this.#transcribing = false })
    }
    // A paused computer starts no new model use.
    if (!this.#reading && this.#welcomed && !this.#paused()) {
      this.#reading = true
      processAnalysis(this.home, call, { log })
        .catch(error => log(`Reading a transcript: ${error.message}`))
        .finally(() => { this.#reading = false })
    }
  }

  /** Connect and serve until stopped or revoked. */
  async run () {
    // Invocations launched by a previous process are reported, never relaunched.
    for (const invocation of this.journal.invocations()) {
      if (invocation.state === 'launched') await recoverInvocation(this.journal, invocation)
    }
    this.#status()
    this.#timers.push(setInterval(() => this.#watch(), 250))
    this.#timers.push(setInterval(() => this.#hear(), SAY_MS))
    this.#timers.push(setInterval(() => this.#housekeeping(), HOUSEKEEPING_MS))
    this.#timers.push(setInterval(() => this.#reportAgents().catch(() => {}), CAPABILITY_MS))
    this.#timers.push(setInterval(() => { if (this.#welcomed) this.#reportStats().catch(() => {}) }, STATS_MS))
    // Branches move under the executor's feet; the site decides about stale work from what is reported here.
    this.#timers.push(setInterval(() => { if (this.#welcomed) this.#syncRepositories().catch(() => {}) }, BRANCH_MS))
    this.#timers.push(setInterval(() => { if (this.#welcomed) this.#requests().catch(() => {}) }, REQUEST_MS))
    // Over WebSocket the service says when there is sound to take. Over plain requests it has to be asked.
    this.#timers.push(setInterval(() => { if (this.#welcomed && this.#transport === 'https') this.#voice() }, VOICE_MS))
    this.#timers.push(setInterval(() => { if (this.#welcomed && this.#transport === 'https') this.#xray() }, XRAY_MS))
    this.#timers.push(setInterval(() => { if (this.#welcomed && this.#transport === 'https') this.#tools() }, TOOLS_MS))
    this.#timers.push(setInterval(() => { if (this.#welcomed) { this.#xray(); this.#tools() } }, SWEEP_MS))
    // Recordings are expired and erased whether or not the service can be reached.
    this.#timers.push(setInterval(() => this.#recordings(), RECORDING_MS))
    while (!this.#stopped) {
      try {
        await this.#session()
      } catch (error) {
        if (error.status === 403) this.#revoked()
        else if (error.status === 401) {
          this.log('The service does not know this device. Unpair and pair again')
          this.stop()
        } else this.#failed(error)
      }
      if (this.#stopped) break
      const delay = Math.min(15000, 500 * 2 ** Math.min(this.#failures++, 5)) * (0.5 + Math.random())
      await new Promise(resolve => {
        const timer = setTimeout(resolve, delay)
        this.#wakeReconnect = () => { clearTimeout(timer); resolve() }
      })
    }
    this.#stopAll('shutdown')
    await this.#allDone()
    this.#timers.forEach(clearInterval)
    this.#callWatcher?.stop()
    this.#disconnect()
    this.#welcomed = false
    this.#status({ pid: null })
  }

  stop () {
    if (this.#stopped) return
    this.#stopped = true
    // Withdraw the slot first, so that nothing new is assigned while the last events go out.
    if (this.#welcomed && this.#accepting) {
      this.#accepting = false
      this.#send({ type: 'availability', accepting: false })
    }
    this.#callWatcher?.stop()
    this.#stopAll('shutdown')
    // Give the last events a chance to reach the service before closing.
    const close = () => { this.#disconnect(); this.#wakeReconnect?.() }
    this.#allDone().then(() => setTimeout(close, 500))
  }

  #isRevoked = false
  #outage = null

  /** Remember why the site could not be reached, and tell the owner once for each change of cause. */
  #failed (error, prefix = 'Connection failed') {
    const failure = describeFailure(error)
    if (failure.cause === 'other' || failure.cause === 'refused_request') return this.log(`${prefix}: ${failure.text}`)
    if (this.#outage?.cause !== failure.cause) this.log(`${prefix}: ${failure.text}`)
    this.#outage = { cause: failure.cause, text: failure.text, since: this.#outage?.cause === failure.cause ? this.#outage.since : new Date().toISOString() }
    this.#status()
  }

  #revoked () {
    if (this.#isRevoked) return
    this.#isRevoked = true
    this.log('This device has been revoked. Stopping')
    writeJson(join(this.home, 'pairing.json'), { ...this.pairing, revoked: true })
    this.#stopAll('revoked')
    this.#stopped = true
    this.#disconnect()
    this.#wakeReconnect?.()
  }

  #disconnect () {
    this.#socket?.close()
    this.#pollAbort?.abort()
  }

  #paused () { return existsSync(pauseFile(this.home)) }

  /** `websocket`, `https` or `auto`: try the socket and poll only while it is refused. */
  #mode () {
    const forced = process.env.NIGHTSHIFT_TRANSPORT
    if (forced === 'websocket' || forced === 'https') return forced
    return performance.now() < this.#fallbackUntil ? 'https' : 'websocket'
  }

  async #session () {
    const { site, credential } = this.pairing
    // The credential is checked first. An authentication failure never leads to another transport.
    const { token } = await callService(site, '/api/executor/token', { credential })
    await this.#syncRepositories()
    await this.#reportAgents({ always: true })
    this.#reportStats().catch(() => {})
    if (this.#stopped) return
    if (this.#mode() === 'https') return this.#pollSession()
    const welcomed = await this.#socketSession(token)
    if (welcomed) {
      this.#refusedUpgrades = 0
    } else if (!this.#stopped && process.env.NIGHTSHIFT_TRANSPORT !== 'websocket' &&
        ++this.#refusedUpgrades >= UPGRADE_ATTEMPTS) {
      this.log('The WebSocket upgrade is blocked. Using HTTPS requests instead')
      this.#refusedUpgrades = 0
      this.#fallbackUntil = performance.now() + FALLBACK_MS
      this.#failures = 0
    }
  }

  /** Serve one WebSocket connection until it closes. Resolves to whether the service welcomed it. */
  #socketSession (token) {
    const socket = new WebSocket(assertSafeSite(this.pairing.site).replace(/^http/, 'ws') + CHANNEL_PATH,
      { headers: { authorization: `Bearer ${token}` } })
    this.#socket = socket
    this.#transport = 'websocket'
    let welcomed = false
    return new Promise(resolve => {
      socket.addEventListener('open', () => {
        if (this.#stopped) return socket.close()
        this.#accepting = !this.#paused()
        this.#send({
          type: 'hello', version: PROTOCOL_VERSION, commandsThrough: this.journal.commandsThrough,
          eventsFrom: this.journal.eventsFrom,
          accepting: this.#accepting
        })
      })
      socket.addEventListener('message', event => {
        try {
          this.#receive(JSON.parse(event.data))
          welcomed ||= this.#welcomed
        } catch (error) {
          this.log(`Could not handle a message: ${error.message}`)
          socket.close()
        }
      })
      let finished = false
      const finish = code => {
        if (finished) return
        finished = true
        if (this.#socket === socket) this.#socket = null
        this.#ended()
        if (code === CLOSE_REVOKED) this.#revoked()
        resolve(welcomed)
      }
      // A refused upgrade is reported as an error only, with no close event.
      socket.addEventListener('error', () => { if (socket.readyState !== WebSocket.OPEN) finish() })
      socket.addEventListener('close', event => finish(event.code))
    })
  }

  /** The end of a connection of either kind. Unanswered lease requests fail closed. */
  #ended () {
    if (this.#welcomed) this.log('Disconnected from the service')
    this.#welcomed = false
    this.#leaseRequests.forEach(({ resolve }) => resolve(null))
    this.#leaseRequests.clear()
    this.#status()
  }

  /**
   * The HTTPS fallback. Reports, acknowledgments and renewals go out as they arise.
   * A second request waits for commands. Both carry the device credential and the command cursor.
   */
  async #pollSession () {
    const abort = new AbortController()
    this.#pollAbort = abort
    this.#polling = true
    this.#outgoing = []
    this.#transport = 'https'
    const forced = process.env.NIGHTSHIFT_TRANSPORT === 'https'
    try {
      this.#accepting = !this.#paused()
      await this.#exchange('/api/executor/events', { hello: true, accepting: this.#accepting }, [], abort.signal)
      while (!this.#stopped && this.#welcomed && (forced || performance.now() < this.#fallbackUntil)) {
        await this.#exchange('/api/executor/poll', { wait: POLL_WAIT_SECONDS }, [], abort.signal)
      }
    } catch (error) {
      if (!abort.signal.aborted) throw error
    } finally {
      this.#polling = false
      this.#pollAbort = null
      abort.abort()
      // Best effort: without it the service notices the absence when the last poll expires.
      await this.#exchange('/api/executor/events', {}, [{ type: 'bye' }]).catch(() => {})
      this.#ended()
    }
  }

  async #exchange (path, extra, frames, signal) {
    const reply = await callService(this.pairing.site, path, {
      credential: this.pairing.credential,
      signal,
      timeoutMs: ((extra.wait ?? 0) + 15) * 1000,
      body: {
        version: PROTOCOL_VERSION, commandsThrough: this.journal.commandsThrough, eventsFrom: this.journal.eventsFrom,
        ...extra, frames
      }
    })
    for (const frame of reply.frames ?? []) this.#receive(frame)
  }

  /** Post queued frames in order, one request at a time. A failure ends the session; the cursors recover the rest. */
  async #pump () {
    if (this.#pumping) return
    this.#pumping = true
    const abort = this.#pollAbort
    try {
      while (this.#polling && this.#outgoing.length && abort === this.#pollAbort) {
        const frames = []
        let bytes = 0
        while (this.#outgoing.length) {
          const size = Buffer.byteLength(JSON.stringify(this.#outgoing[0]))
          if (frames.length && (bytes + size > BATCH_BYTES || frames.length >= EXCHANGE_FRAMES_MAX)) break
          frames.push(this.#outgoing.shift())
          bytes += size
        }
        await this.#exchange('/api/executor/events', {}, frames, abort.signal)
      }
    } catch (error) {
      if (error.status === 403) this.#revoked()
      else if (!abort?.signal.aborted) this.#failed(error)
      abort?.abort()
    } finally {
      this.#pumping = false
    }
  }

  /** Repositories the owner asked for on the site, cloned or created one at a time. */
  async #requests () {
    if (this.#asking) return
    this.#asking = true
    const service = { credential: this.pairing.credential }
    try {
      const { requests, workingFolder } = await callService(this.pairing.site, '/api/executor/repository-requests',
        { ...service, method: 'GET' })
      if (workingFolder) {
        let body
        try {
          if (!isAbsolute(workingFolder.path)) throw new Error('Use an absolute path on this computer')
          body = { path: setWorkspace(this.home, workingFolder.path) }
        } catch (error) {
          body = { error: error.message }
        }
        await callService(this.pairing.site, `/api/executor/working-folder/${workingFolder.id}`, { ...service, body })
        if (body.path) await this.#syncRepositories()
        return
      }
      for (const request of requests) {
        let answer
        try {
          const github = request.githubProfile ? await callService(this.pairing.site, `/api/executor/repository-requests/${request.id}/github`, { ...service, body: {} }) : null
          const path = await addToWorkspace(this.home, request, github)
          await this.#syncRepositories()
          answer = { repositoryId: repositoryId(this.pairing.deviceId, path) }
          this.log(`Added ${path}`)
        } catch (error) {
          answer = { error: error.message }
          this.log(`Could not add ${request.name}: ${error.message}`)
        }
        await callService(this.pairing.site, `/api/executor/repository-requests/${request.id}`, { ...service, body: answer })
      }
    } finally {
      this.#asking = false
    }
  }

  /** One run at a time: two runs side by side could post what the other had just withdrawn. */
  #syncRepositories () {
    const run = (this.#syncing ?? Promise.resolve()).then(() => this.#syncRepositoriesOnce())
    this.#syncing = run.catch(() => {})
    return run
  }

  async #syncRepositoriesOnce () {
    if (!this.#agents.length) await this.#reportAgents().catch(() => {})
    // What disappeared from the working folder is withdrawn.
    for (const gone of await reconcile(this.home)) {
      await callService(this.pairing.site, `/api/executor/repositories/${repositoryId(this.pairing.deviceId, gone.path)}`,
        { method: 'DELETE', credential: this.pairing.credential }).catch(() => {})
    }
    const posted = []
    for (const repository of [...this.#repositories(), ...(conciergeOn(this.home) ? [desk(this.home)] : [])]) {
      try {
        posted.push(repository)
        await callService(this.pairing.site, '/api/executor/repositories', {
          credential: this.pairing.credential,
          body: {
            id: repositoryId(this.pairing.deviceId, repository.path),
            name: repository.name,
            path: repository.path,
            defaultBranch: repository.branch,
            destinations: destinationsOf(repository, this.#agents),
            ci: repository.ci ?? null,
            ...(repository.concierge
              ? { kind: 'concierge' }
              : { gitAddress: await gitAddress(repository.path), headCommit: await branchHead(repository.path, repository.branch).catch(() => null) })
          }
        })
      } catch (error) {
        if (error.status !== 400 && error.status !== 409) throw error
        this.log(`The service refused repository ${repository.path}: ${error.message}`)
      }
    }
    // A command run meanwhile (`repo remove` from a terminal) is another process: what it removed after this run took its
    // list is withdrawn again here, or the service would keep it until the computer restarts.
    const still = new Set(this.#repositories().map(r => r.path))
    for (const repository of posted.filter(r => !r.concierge && !still.has(r.path))) {
      await callService(this.pairing.site, `/api/executor/repositories/${repositoryId(this.pairing.deviceId, repository.path)}`,
        { method: 'DELETE', credential: this.pairing.credential }).catch(() => {})
    }
  }

  #send (frame) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(frame))
    else if (this.#polling) {
      this.#outgoing.push(frame)
      this.#pump()
    }
  }

  #flush () {
    if (!this.#welcomed) return
    const unsent = this.journal.pending.filter(e => e.seq > this.#sentThrough)
    let events = []
    let bytes = 0
    const sendBatch = () => {
      if (!events.length) return
      this.#send({ type: 'events', events })
      this.#sentThrough = events.at(-1).seq
      events = []
      bytes = 0
    }
    for (const event of unsent) {
      const size = Buffer.byteLength(JSON.stringify(event))
      if (events.length >= BATCH_EVENTS || bytes + size > BATCH_BYTES) sendBatch()
      events.push(event)
      bytes += size
    }
    sendBatch()
  }

  #receive (frame) {
    switch (frame.type) {
      case 'welcome':
        this.#welcomed = true
        this.#failures = 0
        this.#outage = null
        this.#leaseSeconds = frame.leaseSeconds
        this.#sentThrough = frame.eventsAckedThrough
        this.journal.acknowledge(frame.eventsAckedThrough)
        this.log(`Connected to ${this.pairing.site}${this.#transport === 'https' ? ' over HTTPS requests' : ''}`)
        this.#flush()
        this.#status()
        // What was kept before this connection (a restart, a recording given up while the socket was down) is looked at once.
        this.#voice()
        this.#xray()
        this.#tools()
        for (const slot of this.#running.values()) this.#renew(slot)
        this.#next()
        break
      case 'command': {
        const fresh = this.journal.acceptCommand(frame)
        this.#send({ type: 'ack', stream: 'commands', through: this.journal.commandsThrough })
        if (fresh) this.#command(frame)
        break
      }
      case 'ack':
        if (frame.stream === 'events') this.journal.acknowledge(frame.through)
        break
      case 'replay':
        this.#sentThrough = frame.from - 1
        this.#flush()
        break
      case 'lease': {
        const request = this.#leaseRequests.get(frame.request)
        this.#leaseRequests.delete(frame.request)
        request?.resolve(frame)
        break
      }
      case 'conflict':
        this.log(`The service reported a conflicting event ${frame.id}`)
        break
      case 'voice':
        this.#voice()
        break
      case 'xray':
        this.#xray()
        break
      case 'tools':
        this.#tools()
        break
      case 'revoked':
        this.#revoked()
        break
    }
  }

  #command (command) {
    const invocation = this.journal.invocation(command.attempt)
    if (!invocation) return
    const current = this.#running.get(command.attempt)?.runner
    if (command.op === 'start') {
      this.#next()
    } else if (command.generation !== invocation.generation) {
      return
    } else if (command.op === 'cancel') {
      this.journal.update(command.attempt, { cancelRequested: true })
      if (current) current.stop('cancel')
      else if (invocation.state === 'accepted') this.#decline(invocation, 'cancelled', 'Cancelled before it started')
    } else if (command.op === 'say') {
      current?.say(command.text)
    } else if (command.op === 'answer') {
      if (current) current.answer(command)
      else this.journal.append(command.attempt, command.generation, 'approval_resolved', { question: command.question, applied: false })
    }
  }

  #decline (invocation, status, reason) {
    this.journal.append(invocation.attempt, invocation.generation, 'finished',
      { status, reason, invocation: invocation.invocation })
    this.journal.update(invocation.attempt, { state: 'finished' })
  }

  /** Ask the service to extend authority. The deadline is measured from when the request was sent. */
  async #requestLease (invocation) {
    const request = ++this.#leaseRequestId
    const sentAt = performance.now()
    const reply = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 10000)
      this.#leaseRequests.set(request, { resolve: value => { clearTimeout(timer); resolve(value) } })
      this.#send({ type: 'renew', attempt: invocation.attempt, generation: invocation.generation, request })
    })
    return reply && { ok: reply.ok, deadline: sentAt + reply.ttlSeconds * 1000 }
  }

  async #renew (slot) {
    if (!slot.runner || !this.#welcomed) return
    slot.lastRenewal = performance.now()
    const lease = await this.#requestLease(slot.invocation)
    if (!lease || this.#running.get(slot.invocation.attempt) !== slot) return
    if (!lease.ok) slot.runner.stop('lease')
    else slot.deadline = Math.max(slot.deadline, lease.deadline)
  }

  /** Whether the lease of a running attempt is still good, with a margin for the answer to travel. */
  #authorized (slot) { return performance.now() < slot.deadline - Math.min(2000, this.#leaseSeconds * 100) }

  #watch () {
    const accepting = !this.#paused()
    if (this.#welcomed && !this.#stopped && accepting !== this.#accepting) {
      this.#accepting = accepting
      this.#send({ type: 'availability', accepting })
      this.log(accepting ? 'Accepting new work again' : 'Paused: running work continues, nothing new starts')
      this.#status()
      // What was announced during the pause was not taken, and is not announced again.
      if (accepting) { this.#xray(); this.#tools() }
    }
    for (const slot of this.#running.values()) {
      if (!slot.runner) continue
      if (!this.#authorized(slot)) slot.runner.stop('lease')
      else if (performance.now() - slot.lastRenewal >= this.#leaseSeconds * 250) this.#renew(slot)
    }
  }

  #tasksRunning () {
    return [...this.#running.values()].filter(s => s.runner)
      .map(({ invocation: { attempt, command }, startedAt }) => ({
        attempt, task: command.number, agent: command.agent ?? 'codex', concierge: command.mode === 'concierge',
        // What the menu app shows on the card of an agent.
        model: command.model ?? null, permission: command.permission ?? null, skills: command.skills ?? [], startedAt, startedBy: command.startedBy ?? null
      }))
  }

  /** What the owner said to an agent from this computer, left as files for the running executor. */
  #hear () {
    for (const [name, { attempt, text, stop }] of takeSaid(this.home)) {
      const runner = this.#running.get(attempt)?.runner
      if (runner && stop) runner.stop('cancel')
      else if (runner) runner.say(text)
      else this.log(`No agent is working on ${attempt}. Message ${name} was not delivered`)
    }
  }

  #stopAll (reason) {
    for (const slot of this.#running.values()) slot.runner?.stop(reason)
  }

  #allDone () { return Promise.all([...this.#running.values()].map(slot => slot.done)) }

  /** Report task worktrees that no longer exist, so the site stops pointing at them. */
  #housekeeping () {
    for (const invocation of this.journal.invocations()) {
      const directory = invocation.worktree?.directory
      if (invocation.state !== 'finished' || !directory || invocation.worktreeGone || existsSync(directory)) continue
      this.journal.append(invocation.attempt, invocation.generation, 'worktree_removed', {})
      this.journal.update(invocation.attempt, { worktreeGone: true })
    }
  }

  /** Start every accepted invocation that is not already in progress, each after its own authority check. */
  #next () {
    if (this.#stopped || !this.#welcomed) return
    for (const invocation of this.journal.invocations()) {
      if (invocation.state !== 'accepted' || this.#running.has(invocation.attempt)) continue
      const slot = { invocation, runner: null, deadline: 0, lastRenewal: 0, startedAt: Date.now() }
      this.#running.set(invocation.attempt, slot)
      slot.done = this.#execute(slot)
        .catch(error => this.log(`Task failed unexpectedly: ${error.message}`))
        .finally(() => {
          this.#running.delete(invocation.attempt)
          this.#status()
          this.#next()
        })
    }
  }

  async #execute (slot) {
    const { invocation } = slot
    const lease = await this.#requestLease(invocation)
    if (!lease) return new Promise(resolve => setTimeout(resolve, 1000))
    // Re-read: a cancellation may have arrived while waiting.
    if (this.journal.invocation(invocation.attempt).state !== 'accepted') return
    if (!lease.ok) return this.#decline(invocation, 'interrupted', 'The lease expired before the task could start')
    if (this.#stopped) return this.#decline(invocation, 'interrupted', 'The executor was stopped before the task started')
    const asked = invocation.command.mode === 'concierge'
    // The concierge is used only while it is turned on here.
    const repository = (asked ? (conciergeOn(this.home) ? [desk(this.home)] : []) : this.#repositories())
      .find(r => repositoryId(this.pairing.deviceId, r.path) === invocation.command.repository)
    // The local list is the authority on what may be touched. Paths sent by the service are never used.
    if (!repository) return this.#decline(invocation, 'failed', 'This computer does not permit that repository')
    const { gitAddress: expectedAddress, requiredCommit } = invocation.command
    if (expectedAddress && repositoryAddress(await gitAddress(repository.path)) !== expectedAddress) {
      await this.#syncRepositories().catch(() => {})
      return this.#decline(invocation, 'failed', 'The clone now has a different Git address')
    }
    if (requiredCommit && (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(requiredCommit) ||
        await git(repository.path, ['cat-file', '-t', requiredCommit]).catch(() => null) !== 'commit')) {
      return this.#decline(invocation, 'failed', 'The exact revision is no longer available in this clone')
    }

    // Checked here as well: the program, skills or local full-access toggle may have changed since the service last heard.
    const agentId = invocation.command.agent ?? 'codex'
    await this.#reportAgents({ fresh: Boolean(invocation.command.workerSettings) }).catch(() => {})
    // Only work done by an agent needs one.
    if (['change', 'investigate', 'concierge'].includes(invocation.command.mode ?? 'change')) {
      const blocked = blockReason(this.#agents, agentId, destinationsOf(repository, this.#agents), this.pairing.name)
      if (blocked) return this.#decline(invocation, 'failed', blocked)
      const reason = workerBlock(this.#agents.find(a => a.id === agentId), invocation.command.workerSettings, this.pairing.name)
      if (reason) {
        // Force a fresh capability report so a stale server never re-dispatches this attempt in a loop.
        await this.#reportAgents({ always: true, fresh: true }).catch(() => {})
        this.journal.append(invocation.attempt, invocation.generation, 'launch_blocked', { reason })
        this.journal.update(invocation.attempt, { state: 'finished' })
        return
      }
    }
    // A cancellation may have arrived while the agent was looked at.
    if (this.journal.invocation(invocation.attempt).state !== 'accepted') return

    // The attempt id names a directory, so only the expected form is accepted.
    if (!/^att_[A-Za-z0-9_-]+$/.test(invocation.attempt)) {
      return this.#decline(invocation, 'failed', 'Malformed attempt id')
    }

    slot.deadline = lease.deadline
    slot.lastRenewal = performance.now()
    slot.runner = new Runner({
      journal: this.journal, invocation, repository, home: this.home, authorized: () => this.#authorized(slot)
    })
    this.#status()
    this.log(`Starting task ${invocation.command.number} in ${repository.path}`)
    await slot.runner.run()
    // Stop advertising this agent immediately. Repository synchronization can outlive its final event.
    slot.runner = null
    this.#status()
    // A merge or a publication moved a branch.
    await this.#syncRepositories().catch(() => {})
    this.log(`Task ${invocation.command.number} ended`)
  }
}
