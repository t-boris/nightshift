// Everything the executor keeps on this computer: its single pairing, the permitted repositories,
// the durable journal of commands and unacknowledged events (F14) and the single-process lock (F11).
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { newId } from '../shared/protocol.mjs'

export const homeDirectory = () => process.env.NIGHTSHIFT_HOME || join(homedir(), '.nightshift')

export function ensureHome (home = homeDirectory()) {
  mkdirSync(join(home, 'worktrees'), { recursive: true, mode: 0o700 })
  chmodSync(home, 0o700)
  return home
}

export function readJson (path, fallback) {
  if (!existsSync(path)) return fallback
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** Atomic and durable replace, readable by the owner only. */
export function writeJson (path, value) {
  const temporary = `${path}.tmp`
  const file = openSync(temporary, 'w', 0o600)
  try {
    writeSync(file, JSON.stringify(value, null, 2))
    fsyncSync(file)
  } finally {
    closeSync(file)
  }
  renameSync(temporary, path)
}

/** PostgreSQL rejects NUL and unpaired surrogates, which would stall every later event. */
export function storable (value) {
  if (typeof value === 'string') return value.toWellFormed().replaceAll('\0', '\uFFFD')
  if (Array.isArray(value)) return value.map(storable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [storable(key), storable(item)]))
  }
  return value
}

export class Journal {
  #path
  #data
  #waiters = new Set()

  constructor (home, deviceId) {
    this.#path = join(home, 'journal.json')
    const stored = readJson(this.#path, null)
    this.#data = stored?.deviceId === deviceId
      ? stored
      : { deviceId, commandsThrough: 0, nextSeq: 1, outbox: [], invocations: {}, commands: [] }
    this.#save()
  }

  #save () { writeJson(this.#path, this.#data) }

  get commandsThrough () { return this.#data.commandsThrough }
  get pending () { return this.#data.outbox }
  /** The oldest event this computer can still send. Anything before it was acknowledged and dropped. */
  get eventsFrom () { return this.#data.outbox[0]?.seq ?? this.#data.nextSeq }
  invocation (attempt) { return this.#data.invocations[attempt] }
  invocations () { return Object.values(this.#data.invocations) }

  /**
   * Persist a delivered command together with its invocation handle, before it is acknowledged.
   * Returns false for a redelivery, which must not create a second invocation.
   */
  acceptCommand (command) {
    const known = this.#data.commands.includes(command.id)
    this.#data.commandsThrough = Math.max(this.#data.commandsThrough, command.seq)
    if (!known) {
      this.#data.commands = [...this.#data.commands, command.id].slice(-500)
      if (command.op === 'start' && !this.#data.invocations[command.attempt]) {
        this.#data.invocations[command.attempt] = {
          attempt: command.attempt, generation: command.generation, invocation: newId('inv'),
          state: 'accepted', command
        }
      }
    }
    this.#save()
    return !known
  }

  update (attempt, changes) {
    Object.assign(this.#data.invocations[attempt], changes)
    this.#save()
  }

  /** Append an event locally. It is kept until the service acknowledges its sequence. */
  append (attempt, generation, kind, data = {}) {
    const seq = this.#data.nextSeq++
    const event = { id: `${this.#data.deviceId}-${seq}`, seq, attempt, generation, kind, data: storable(data) }
    this.#data.outbox.push(event)
    this.#save()
    for (const wake of this.#waiters) wake()
    return event
  }

  acknowledge (through) {
    const before = this.#data.outbox.length
    this.#data.outbox = this.#data.outbox.filter(e => e.seq > through)
    if (this.#data.outbox.length !== before) this.#save()
  }

  onAppend (wake) {
    this.#waiters.add(wake)
    return () => this.#waiters.delete(wake)
  }
}

/** One executor process per computer profile. Returns a release function. */
export function acquireLock (home) {
  const path = join(home, 'executor.pid')
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid, started: startedAt(process.pid) }), { flag: 'wx', mode: 0o600 })
      return () => { if (runningPid(home) === process.pid) rmSync(path, { force: true }) }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const pid = runningPid(home)
      if (pid) throw new Error(`The executor is already running (process ${pid})`)
      rmSync(path, { force: true })
    }
  }
  throw new Error('Could not take the executor lock')
}

/** Start time of a process, to tell it apart from a later one that reuses its PID. Null on Windows. */
function startedAt (pid) {
  if (process.platform === 'win32') return null
  try {
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

export function runningPid (home) {
  const path = join(home, 'executor.pid')
  if (!existsSync(path)) return null
  let lock
  try { lock = JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
  if (!lock?.pid) return null
  try {
    process.kill(lock.pid, 0)
  } catch (error) {
    if (error.code !== 'EPERM') return null
  }
  return startedAt(lock.pid) === lock.started ? lock.pid : null
}
