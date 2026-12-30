// Speaking to agents, on this computer's side. The browser sends the sound to the service in small pieces while the
// owner talks; this computer takes them as they come, and when the owner has stopped it turns them into text with the
// local speech model. The sound is erased here as soon as the text has been handed back.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { speech } from './recordings.mjs'

const root = home => join(home, 'voice')
const EXTENSIONS = [[/webm/, 'webm'], [/ogg/, 'ogg'], [/mp4/, 'mp4'], [/mpeg/, 'mp3'], [/wav/, 'wav']]
const TRANSCRIBE_MS = 30 * 60 * 1000
const piece = n => `piece-${String(n).padStart(6, '0')}`

// Sessions being turned into text. A long recording must not hold up the taking of another one.
const transcribing = new Set()

/** Whether sound of some session is still kept here: a recording being taken, or one waiting to be turned into text. */
export const holdsSound = home => existsSync(root(home)) && readdirSync(root(home)).length > 0

const pieces = directory => existsSync(directory) ? readdirSync(directory).filter(name => name.startsWith('piece-')).sort() : []

async function transcribe (home, call, session, directory, log) {
  const abort = AbortSignal.timeout(TRANSCRIBE_MS)
  let answer
  try {
    const extension = EXTENSIONS.find(([pattern]) => pattern.test(session.mime))?.[1] ?? 'webm'
    const input = join(directory, `input.${extension}`)
    writeFileSync(input, Buffer.concat(pieces(directory).map(name => readFileSync(join(directory, name)))))
    const text = (await speech(home, input, directory, abort)).map(s => s.text).join(' ').trim()
    answer = text ? { text } : { error: 'No speech was found' }
  } catch (error) {
    log(`Speech to text failed: ${error.message}`)
    answer = { error: error.message }
  }
  try {
    await call(`/api/executor/voice/${session.id}`, { method: 'PUT', body: answer })
    rmSync(directory, { recursive: true, force: true })
  } catch (error) {
    // The sound stays until the service can be told; the next look finds the session still waiting.
    log(`The text of a recording waits to be sent: ${error.message}`)
  }
}

/** One look at what the service wants heard. Safe to repeat as often as it is called. */
export async function serveVoice (home, call, { log = () => {} } = {}) {
  const { sessions } = await call('/api/executor/voice', { method: 'GET' })
  mkdirSync(root(home), { recursive: true, mode: 0o700 })
  chmodSync(root(home), 0o700)
  const wanted = new Set(sessions.map(s => s.id))
  // What the owner gave up, or the service forgot, is not kept.
  for (const name of readdirSync(root(home))) {
    if (!wanted.has(name) && !transcribing.has(name)) rmSync(join(root(home), name), { recursive: true, force: true })
  }
  for (const session of sessions) {
    if (transcribing.has(session.id)) continue
    const directory = join(root(home), session.id)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    let next = pieces(directory).length
    while (next < session.received) {
      const { chunks } = await call(`/api/executor/voice/${session.id}/chunks?from=${next}`, { method: 'GET', timeoutMs: 30000 })
      if (!chunks.length) break
      for (const chunk of chunks) {
        if (chunk.n !== next) throw new Error('A piece of sound is missing')
        writeFileSync(join(directory, piece(next)), Buffer.from(chunk.data, 'base64'))
        next++
      }
      await call(`/api/executor/voice/${session.id}/taken`, { body: { through: next } })
    }
    if (session.ended && next >= session.total) {
      transcribing.add(session.id)
      transcribe(home, call, session, directory, log).finally(() => transcribing.delete(session.id))
    }
  }
}
