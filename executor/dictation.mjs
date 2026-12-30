// Dictation at the computer: speak into its microphone and get text back. Nothing is queued, uploaded or kept: the
// sound is turned into text with the local speech model and erased as soon as the text exists.
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { captureProgram, recording, speech } from './recordings.mjs'
import { readJson, writeJson } from './state.mjs'

/** A dictation nobody finished is erased after this long. */
const FORGOTTEN_MS = 60 * 60 * 1000

const folder = home => join(home, 'dictation')
const stateFile = home => join(folder(home), 'current.json')
const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function discard (home, current) {
  if (current?.pid && alive(current.pid)) process.kill(current.pid, 'SIGKILL')
  rmSync(folder(home), { recursive: true, force: true })
}

export const dictating = home => {
  const current = readJson(stateFile(home), null)
  return current?.pid && alive(current.pid) ? current : null
}

/** Start listening. Resolves once sound is being captured; the first time, macOS asks the owner for the microphone. */
export async function startDictation (home) {
  if (recording(home)) throw new Error('A recording is running. The microphone is busy until it is stopped')
  const before = readJson(stateFile(home), null)
  if (before) {
    if (dictating(home) && Date.now() - before.at < FORGOTTEN_MS) throw new Error('Already listening')
    discard(home, before)
  }
  const program = await captureProgram(home)
  const media = join(folder(home), 'media')
  mkdirSync(media, { recursive: true, mode: 0o700 })
  const log = join(folder(home), 'capture.log')
  const out = openSync(log, 'w')
  // Its own process group: it listens on until stopped, whoever started it.
  const child = spawn(program, [media], { detached: true, stdio: ['ignore', out, out] })
  closeSync(out)
  child.unref()
  let exited = false
  child.on('exit', () => { exited = true })
  child.on('error', () => { exited = true })
  writeJson(stateFile(home), { pid: child.pid, at: Date.now() })
  // The permission question waits for the owner.
  for (let waited = 0; waited < 60000; waited += 100) {
    if (readFileSync(log, 'utf8').includes('started')) return
    if (exited) break
    await new Promise(next => setTimeout(next, 100))
  }
  const reason = readFileSync(log, 'utf8').trim() || 'The microphone did not start'
  discard(home, { pid: child.pid })
  throw new Error(reason)
}

/** Stop listening and say what was heard. The sound is erased whatever happens. */
export async function stopDictation (home) {
  const current = readJson(stateFile(home), null)
  if (!current) throw new Error('Not listening')
  try {
    if (current.pid && alive(current.pid)) process.kill(current.pid, 'SIGINT')
    for (let waited = 0; current.pid && alive(current.pid) && waited < 10000; waited += 100) {
      await new Promise(next => setTimeout(next, 100))
    }
    if (current.pid && alive(current.pid)) process.kill(current.pid, 'SIGKILL')
    const source = join(folder(home), 'media', 'mic.m4a')
    if (!existsSync(source) || statSync(source).size === 0) return ''
    return (await speech(home, source, join(folder(home), 'media'))).map(s => s.text).join(' ').trim()
  } finally {
    rmSync(folder(home), { recursive: true, force: true })
  }
}
