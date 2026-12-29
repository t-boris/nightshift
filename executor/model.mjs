// The speech model NightShift offers to download. A download survives an interruption, and the file is used
// only when it is exactly the published one.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { saveSettings } from './recordings.mjs'
import { readJson, writeJson } from './state.mjs'

const NAME = 'ggml-large-v3-turbo-q5_0.bin'
/** Without any data for this long, the connection is given up. The next attempt continues where it stopped. */
const STALL_MS = 60000
const PROGRESS_MS = 500

export const published = () => ({
  url: process.env.NIGHTSHIFT_MODEL_URL || `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${NAME}`,
  sha256: process.env.NIGHTSHIFT_MODEL_SHA256 || '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  size: Number(process.env.NIGHTSHIFT_MODEL_SIZE) || 574041195
})

const stateFile = home => join(home, 'model-download.json')
const sizeOf = path => existsSync(path) ? statSync(path).size : 0
const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** What the last download is doing, or why it ended early. Null when there is nothing to say. */
export function downloadState (home) {
  const state = readJson(stateFile(home), null)
  if (!state || state.error || alive(state.pid)) return state
  return { ...state, error: 'The download was interrupted. Start it again to continue' }
}

export const noteDownload = (home, pid) => writeJson(stateFile(home),
  { pid, received: sizeOf(join(home, 'models', `${NAME}.part`)), total: published().size })

async function digest (path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function fetchInto (part, { url, size }, report) {
  const have = sizeOf(part)
  const abort = new AbortController()
  let timer
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => abort.abort(new Error('The server stopped sending data')), STALL_MS)
  }
  try {
    wait()
    const response = await fetch(url, { signal: abort.signal, headers: have ? { range: `bytes=${have}-` } : {} })
    if (!response.ok) throw new Error(`The server answered ${response.status}`)
    // A server that ignores the range sends the whole file again.
    const resumed = response.status === 206
    let received = resumed ? have : 0
    await pipeline(Readable.fromWeb(response.body), async function * (source) {
      for await (const chunk of source) {
        wait()
        received += chunk.length
        if (received > size) throw new Error('The server sent more than the model holds')
        report(received)
        yield chunk
      }
    }, createWriteStream(part, { flags: resumed ? 'a' : 'w' }))
  } finally {
    clearTimeout(timer)
  }
}

/** Download the model into NightShift's own directory and use it from then on. Returns its path. */
export async function download (home, onProgress = () => {}) {
  const running = readJson(stateFile(home), null)
  if (running && !running.error && running.pid !== process.pid && alive(running.pid)) {
    throw new Error('The model is already being downloaded')
  }
  const model = published()
  const directory = join(home, 'models')
  const target = join(directory, NAME)
  const part = `${target}.part`
  let written = 0
  let received = sizeOf(part)
  const state = changes => writeJson(stateFile(home), { pid: process.pid, received, total: model.size, ...changes })
  try {
    state()
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!existsSync(target)) {
      if (sizeOf(part) > model.size) rmSync(part)
      if (sizeOf(part) < model.size) {
        await fetchInto(part, model, bytes => {
          received = bytes
          if (Date.now() - written < PROGRESS_MS) return
          written = Date.now()
          state()
          onProgress(bytes, model.size)
        })
      }
      if (sizeOf(part) < model.size) throw new Error('The connection closed before the whole model arrived. Start it again to continue')
      if (await digest(part) !== model.sha256) {
        rmSync(part)
        throw new Error('The downloaded file is not the published model, so it was removed')
      }
      renameSync(part, target)
    }
    saveSettings(home, { model: target })
    rmSync(stateFile(home), { force: true })
    return target
  } catch (error) {
    const reason = error.cause?.message ? `${error.message}: ${error.cause.message}` : error.message
    state({ error: reason })
    throw new Error(reason)
  }
}
