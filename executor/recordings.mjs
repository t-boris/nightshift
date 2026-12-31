// Recordings on the owner's computer (F44, F46, F43). Every copy NightShift makes lives in one directory per
// recording. It is transcribed with a local model, and removed once the transcript is stored or at its deadline.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson, writeJson } from './state.mjs'
import { unavailableWords } from './system.mjs'

const DEFAULT_RETENTION_HOURS = 72
const ATTEMPTS = 3
/** How long a start or a stop may take before the recording is treated as lost. */
const HANDOVER_MS = 2 * 60 * 1000
const MEDIA = new Set(['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.mp4', '.mov', '.mkv', '.webm'])
/** A call is two tracks, so that who spoke is known without guessing. */
const TRACKS = { call: [['mic.m4a', 'Me'], ['system.m4a', 'Others']], microphone: [['mic.m4a', '']] }

const store = home => join(home, 'recordings')
const directory = (home, id) => join(store(home), id)
const mediaDirectory = (home, id) => join(directory(home, id), 'media')
const recordFile = (home, id) => join(directory(home, id), 'recording.json')
const transcriptFile = (home, id) => join(directory(home, id), 'transcript.json')
const settingsFile = home => join(home, 'recording-settings.json')

const ffmpeg = () => process.env.NIGHTSHIFT_FFMPEG_BIN || 'ffmpeg'
const whisper = () => process.env.NIGHTSHIFT_WHISPER_BIN || 'whisper-cli'

export const settings = home => readJson(settingsFile(home), {})
export const saveSettings = (home, changes) => writeJson(settingsFile(home), { ...settings(home), ...changes })

export function modelPath (home) {
  return process.env.NIGHTSHIFT_WHISPER_MODEL || settings(home).model || null
}

export function list (home) {
  if (!existsSync(store(home))) return []
  return readdirSync(store(home)).map(id => readJson(recordFile(home, id), null)).filter(Boolean)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

function save (home, record) {
  writeJson(recordFile(home, record.id), { ...record, updatedAt: new Date().toISOString() })
  return record
}

function create (home, { space, title, origin, state, live = false }) {
  const id = `rec_${randomUUID().replaceAll('-', '')}`
  mkdirSync(mediaDirectory(home, id), { recursive: true, mode: 0o700 })
  chmodSync(store(home), 0o700)
  // A backup of this computer must not keep what is about to be erased.
  if (process.platform === 'darwin') execFile('tmutil', ['addexclusion', store(home)], () => {})
  const seconds = Math.min((space.retentionHours ?? DEFAULT_RETENTION_HOURS) * 3600,
    Number(process.env.NIGHTSHIFT_TEST_RETENTION_SECONDS) || Infinity)
  return save(home, {
    id,
    spaceId: space.id,
    spaceTitle: space.title,
    title,
    origin,
    state,
    live,
    note: '',
    erasure: 'pending',
    attempts: 0,
    createdAt: new Date().toISOString(),
    // Set once. Neither a retry nor a reconnection moves it.
    deadline: new Date(Date.now() + seconds * 1000).toISOString()
  })
}

const run = (command, args, { signal, timeout } = {}) => new Promise((done, fail) => {
  execFile(command, args, { maxBuffer: 16 * 1024 * 1024, signal, timeout }, (error, stdout, stderr) => {
    if (!error) return done(stdout)
    fail(new Error(error.code === 'ENOENT'
      ? `${command} is not installed`
      : (stderr || error.message).trim().split('\n').at(-1).slice(0, 300)))
  })
})

/** Take a copy of a file into NightShift's store. The owner's own file is not managed and stays where it is. */
export async function addFile (home, path, space, title) {
  const source = resolve(path.replace(/^~(?=\/)/, homedir()))
  if (!existsSync(source) || !statSync(source).isFile()) throw new Error(`No such file: ${source}`)
  const extension = extname(source).toLowerCase()
  if (!MEDIA.has(extension)) throw new Error(`Not an audio or video file: ${extension || 'no extension'}`)
  // Decodes one second: a renamed document is refused before it is accepted.
  await run(ffmpeg(), ['-v', 'error', '-t', '1', '-i', source, '-vn', '-f', 'null', '-'])
    .catch(error => { throw new Error(`There is no readable audio in ${source}: ${error.message}`) })
  const record = create(home, { space, title: title || source.split('/').at(-1), origin: 'file', state: 'queued' })
  copyFileSync(source, join(mediaDirectory(home, record.id), `input${extension}`))
  return record
}

/** The program that records. On macOS it is compiled from the source beside this file when first needed. */
export async function captureProgram (home) {
  if (process.env.NIGHTSHIFT_CAPTURE_BIN) return process.env.NIGHTSHIFT_CAPTURE_BIN
  if (process.platform !== 'darwin') throw new Error(`${unavailableWords('call-capture')}. Add a recording file instead`)
  const source = fileURLToPath(new URL('./capture/capture.swift', import.meta.url))
  const plist = fileURLToPath(new URL('./capture/Info.plist', import.meta.url))
  const binary = join(home, 'bin', 'nightshift-capture')
  if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(source).mtimeMs) return binary
  mkdirSync(join(home, 'bin'), { recursive: true, mode: 0o700 })
  await run('swiftc', ['-O', '-o', binary, source, '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT',
    '-Xlinker', '__info_plist', '-Xlinker', plist], { timeout: 300000 })
    .catch(error => { throw new Error(`The recording program could not be built (install the Xcode command line tools): ${error.message}`) })
  return binary
}

const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export const recording = home => list(home).find(r => r.state === 'recording')

/** Start recording the microphone, and for a call the computer's sound too. Resolves once sound is captured. */
export async function startCapture (home, space, { call, title }) {
  if (recording(home)) throw new Error('A recording is already running. Stop it first')
  const program = await captureProgram(home)
  const origin = call ? 'call' : 'microphone'
  // The words of a call are sent while it goes on when this computer can turn speech into text and the owner has not turned it off.
  const live = Boolean(call && settings(home).live !== false && speechReadiness(home).ready)
  const record = create(home, {
    space, origin, state: 'recording', live,
    title: title || `${call ? 'Call' : 'Dictation'} ${new Date().toLocaleString('sv-SE').slice(0, 16)}`
  })
  const media = mediaDirectory(home, record.id)
  const log = join(directory(home, record.id), 'capture.log')
  const out = openSync(log, 'w')
  // Its own process group: it records on until stopped, whoever started it.
  const child = spawn(program, [media, ...(call ? ['--system'] : []), ...(live ? ['--live'] : [])], { detached: true, stdio: ['ignore', out, out] })
  closeSync(out)
  child.unref()
  let exited = false
  child.on('exit', () => { exited = true })
  child.on('error', () => { exited = true })
  save(home, { ...record, pid: child.pid })
  // The first permission question waits for the owner.
  for (let waited = 0; waited < 60000; waited += 100) {
    const said = readFileSync(log, 'utf8')
    if (said.includes('started')) return save(home, { ...record, pid: child.pid, started: true })
    if (exited) break
    await new Promise(next => setTimeout(next, 100))
  }
  if (child.pid && !exited) process.kill(child.pid, 'SIGKILL')
  const reason = readFileSync(log, 'utf8').trim() || 'Capture did not start'
  rmSync(directory(home, record.id), { recursive: true, force: true })
  throw new Error(reason)
}

export async function stopCapture (home) {
  const record = recording(home)
  if (!record) throw new Error('Nothing is being recorded')
  // While this command finishes the recording, the running executor leaves it alone.
  save(home, { ...record, stopping: Date.now() })
  if (record.pid && alive(record.pid)) process.kill(record.pid, 'SIGINT')
  for (let waited = 0; record.pid && alive(record.pid) && waited < 10000; waited += 100) {
    await new Promise(next => setTimeout(next, 100))
  }
  if (record.pid && alive(record.pid)) process.kill(record.pid, 'SIGKILL')
  return captured(home, record)
}

/** What a finished or lost capture left behind decides what happens next. */
function captured (home, record, note = '') {
  const media = mediaDirectory(home, record.id)
  const usable = existsSync(media) && readdirSync(media).some(name => statSync(join(media, name)).size > 0)
  const { pid, started, stopping, ...rest } = record
  return save(home, { ...rest, state: usable ? 'queued' : 'failed', note: usable ? note : 'Nothing was recorded' })
}

/** Queue a failed recording again. Its deadline does not move. */
export function retry (home, id) {
  const record = list(home).find(r => r.id === id)
  if (!record || record.state !== 'failed' || record.erasure === 'verified') throw new Error('Nothing to retry')
  return save(home, { ...record, state: 'queued', attempts: 0, note: '' })
}

/** Remove every copy and look again. Success is what is no longer there, not what was asked. */
function erase (home, record) {
  const media = mediaDirectory(home, record.id)
  let problem = ''
  try {
    rmSync(media, { recursive: true, force: true })
  } catch (error) {
    problem = error.message
  }
  const gone = !existsSync(media)
  return save(home, {
    ...record,
    erasure: gone ? 'verified' : 'failed',
    note: gone ? record.note.replace(/ ?Removal failed.*$/, '') : `${record.note.replace(/ ?Removal failed.*$/, '')} Removal failed: ${problem}`.trim()
  })
}

const onPath = binary => binary.includes('/')
  ? existsSync(binary)
  : (process.env.PATH ?? '').split(':').some(directory => directory && existsSync(join(directory, binary)))

/** Whether this computer can turn speech into text, and if not, what is missing. */
export function speechReadiness (home) {
  const model = modelPath(home)
  if (!model || !existsSync(model)) return { ready: false, why: 'no speech model is set (record model download)' }
  if (!onPath(ffmpeg())) return { ready: false, why: 'ffmpeg is not installed' }
  if (!onPath(whisper())) return { ready: false, why: 'whisper-cli is not installed' }
  return { ready: true }
}

/** Speech in one sound file as passages of text. Converted copies are written to `work`, which the caller erases. */
export async function speech (home, source, work, signal) {
  const model = modelPath(home)
  if (!model || !existsSync(model)) throw new Error('No speech model is set. Run: record model <path to a ggml model>')
  const vad = process.env.NIGHTSHIFT_WHISPER_VAD || settings(home).vad
  const name = basename(source)
  const wave = join(work, `${name}.16k.wav`)
  await run(ffmpeg(), ['-v', 'error', '-y', '-i', source, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wave], { signal })
  const prefix = join(work, `${name}.out`)
  await run(whisper(), ['-m', model, '-l', 'auto', '-oj', '-of', prefix, '-np',
    ...(vad ? ['--vad', '--vad-model', vad] : []), '-f', wave], { signal })
  const found = JSON.parse(readFileSync(`${prefix}.json`, 'utf8')).transcription ?? []
  return found.map(s => ({ startMs: s.offsets?.from ?? null, endMs: s.offsets?.to ?? null, text: s.text.trim() }))
    // Markers such as [BLANK_AUDIO] are not speech.
    .filter(s => s.text && !/^[[(].*[\])]$/.test(s.text))
}

async function transcribe (home, record, signal) {
  const model = modelPath(home)
  if (!model || !existsSync(model)) throw new Error('No speech model is set. Run: record model <path to a ggml model>')
  const media = mediaDirectory(home, record.id)
  const tracks = TRACKS[record.origin] ?? readdirSync(media).filter(n => n.startsWith('input.')).map(n => [n, ''])
  const segments = []
  const silent = []
  let durationMs = 0
  for (const [name, speaker] of tracks) {
    const source = join(media, name)
    if (!existsSync(source) || statSync(source).size === 0) {
      silent.push(speaker)
      continue
    }
    // The converted copy stays inside the directory that is erased.
    const heard = (await speech(home, source, media, signal)).map(s => ({ ...s, speaker }))
    if (!heard.length) silent.push(speaker)
    durationMs = Math.max(durationMs, ...heard.map(s => s.endMs ?? 0))
    segments.push(...heard)
  }
  if (!segments.length) throw new Error('No speech was found')
  segments.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
  const note = record.origin === 'call' && silent.includes('Others')
    ? 'No sound from the other side was captured'
    : record.origin === 'call' && silent.includes('Me') ? 'Your microphone captured no speech' : record.note
  writeJson(transcriptFile(home, record.id), { title: record.title, segments })
  return { note, durationMs }
}

/**
 * One pass over every recording: expire, transcribe, deliver, erase and report. Safe to repeat.
 * `call` reaches the service; while it fails everything local still happens.
 */
export async function processRecordings (home, call, { log = () => {} } = {}) {
  for (let record of list(home)) {
    // The call was deleted on the site: nobody wants this sound or its text any more.
    if (record.deleted) {
      wipe(home, record, log)
      continue
    }
    if (record.state === 'recording') {
      // A command is starting or stopping it. Until sound is captured nobody is told of it.
      const busy = !record.started
        ? Date.now() - Date.parse(record.createdAt) < HANDOVER_MS
        : record.stopping && Date.now() - record.stopping < HANDOVER_MS
      if (busy) continue
      if (record.pid && alive(record.pid) && Date.parse(record.deadline) > Date.now()) {
        await report(home, record, call)
        if (record.live && !record.stopping) await hearLive(home, record, call, log)
        continue
      }
      if (record.pid && alive(record.pid)) process.kill(record.pid, 'SIGINT')
      record = captured(home, record, 'Capture ended unexpectedly. The transcript may be incomplete')
    }
    const overdue = () => Date.parse(record.deadline) <= Date.now()
    const transcribed = () => existsSync(transcriptFile(home, record.id))

    if (overdue() && !transcribed() && record.state !== 'expired' && record.state !== 'transcribed') {
      record = save(home, { ...record, state: 'expired', note: 'Not transcribed before its deadline' })
      log(`"${record.title}" reached its deadline and is being removed`)
    }
    if (record.state === 'queued' || record.state === 'transcribing') {
      if (!transcribed()) {
        record = save(home, { ...record, state: 'transcribing' })
        await report(home, record, call)
        if (record.deleted) {
          wipe(home, record, log)
          continue
        }
        const abort = new AbortController()
        const timer = setTimeout(() => abort.abort(), Math.max(0, Date.parse(record.deadline) - Date.now()))
        try {
          const done = await transcribe(home, record, abort.signal)
          record = save(home, { ...record, ...done })
        } catch (error) {
          const attempts = record.attempts + 1
          record = save(home, abort.signal.aborted
            ? { ...record, state: 'expired', note: 'Transcription was still running at the deadline' }
            : { ...record, attempts, state: attempts >= ATTEMPTS ? 'failed' : 'queued', note: error.message })
          log(`Transcription of "${record.title}" failed: ${record.note}`)
        } finally {
          clearTimeout(timer)
        }
      }
    }
    // Only a stored transcript counts as success.
    if (transcribed() && record.state !== 'transcribed') {
      try {
        await report(home, record, call, { strict: true })
        if (record.deleted) {
          wipe(home, record, log)
          continue
        }
        await call(`/api/executor/recordings/${record.id}/transcript`,
          { body: readJson(transcriptFile(home, record.id)), timeoutMs: 30000 })
        record = save(home, { ...record, state: 'transcribed' })
        log(`Stored the transcript of "${record.title}"`)
      } catch (error) {
        log(`The transcript of "${record.title}" waits to be sent: ${error.message}`)
      }
    }
    // Erase once the transcript is stored, or at the deadline whatever happened.
    if (record.erasure !== 'verified' && (record.state === 'transcribed' || overdue())) record = erase(home, record)
    if (record.state === 'transcribed') rmSync(transcriptFile(home, record.id), { force: true })
    await report(home, record, call)
  }
}

const CHUNK = /^(mic|system)-(\d+)\.m4a$/
const LIVE_SPEAKERS = { mic: 'Me', system: 'Others' }
// A computer that cannot keep up drops the oldest pieces: the transcript of the whole recording is the one that counts.
const LIVE_BACKLOG = 6
const LIVE_PIECE_MS = 60000

/** Turn the pieces of sound written so far into words and send them to the site. Nothing here can fail the recording. */
async function hearLive (home, record, call, log) {
  const folder = join(mediaDirectory(home, record.id), 'live')
  if (!existsSync(folder)) return
  const pieces = readdirSync(folder).map(name => ({ name, found: CHUNK.exec(name) })).filter(p => p.found)
    .map(({ name, found }) => ({ name, track: found[1], startMs: Number(found[2]) }))
    .sort((a, b) => a.startMs - b.startMs || a.track.localeCompare(b.track))
  const late = Math.max(0, pieces.length - LIVE_BACKLOG * 2)
  for (const [index, piece] of pieces.entries()) {
    const source = join(folder, piece.name)
    try {
      if (index < late) continue
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), LIVE_PIECE_MS)
      let heard
      try {
        heard = await speech(home, source, folder, abort.signal)
      } finally {
        clearTimeout(timer)
      }
      const segments = heard.map(s => ({
        speaker: LIVE_SPEAKERS[piece.track], text: s.text,
        startMs: piece.startMs + (s.startMs ?? 0), endMs: s.endMs === null ? null : piece.startMs + s.endMs
      }))
      if (segments.length) await call(`/api/executor/recordings/${record.id}/live`, { body: { segments }, timeoutMs: 10000 })
    } catch (error) {
      // The service does not know the call any more: it was deleted.
      if (error.status === 404) {
        const current = readJson(recordFile(home, record.id), null)
        if (current) writeJson(recordFile(home, record.id), { ...current, deleted: true })
        return
      }
      log(`The words of "${record.title}" could not be sent live: ${error.message}`)
    } finally {
      // The piece and its converted copies are removed whatever happened.
      for (const name of readdirSync(folder)) if (name === piece.name || name.startsWith(`${piece.name}.`)) rmSync(join(folder, name), { force: true })
    }
  }
}

/** Everything this computer holds of a recording: the sound, the text and the record itself. */
function wipe (home, record, log) {
  rmSync(directory(home, record.id), { recursive: true, force: true })
  log(`"${record.title}" was removed: its call was deleted`)
}

/** Tell the site at once that a recording waits, so it shows there even while the executor is stopped. */
export async function announce (home, id, call) {
  const record = list(home).find(r => r.id === id)
  if (record) await report(home, record, call)
}

/** Tell the service what changed. */
async function report (home, record, call, { strict = false } = {}) {
  const body = {
    id: record.id, spaceId: record.spaceId, title: record.title, origin: record.origin, state: record.state,
    note: record.note, erasure: record.erasure, deadline: record.deadline, durationMs: record.durationMs ?? null
  }
  const signature = JSON.stringify(body)
  if (!strict && record.reported === signature) return
  try {
    await call('/api/executor/recordings', { method: 'PUT', body })
    const current = readJson(recordFile(home, record.id), null)
    if (current) writeJson(recordFile(home, record.id), { ...current, reported: signature })
    record.reported = signature
  } catch (error) {
    // The service does not know the call any more: it was deleted.
    if (error.status === 404) {
      record.deleted = true
      const current = readJson(recordFile(home, record.id), null)
      if (current) writeJson(recordFile(home, record.id), { ...current, deleted: true })
      return
    }
    if (strict) throw error
  }
}
