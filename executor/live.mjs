// What the agents on this computer are saying, kept here so that the owner can follow and answer them without
// the site.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { readJson, writeJson } from './state.mjs'

const transcript = (home, attempt) => join(home, 'transcripts', `${attempt}.jsonl`)
const inbox = home => join(home, 'say')

export function record (home, attempt, kind, data) {
  mkdirSync(join(home, 'transcripts'), { recursive: true, mode: 0o700 })
  appendFileSync(transcript(home, attempt), JSON.stringify({ at: new Date().toISOString(), kind, data }) + '\n', { mode: 0o600 })
}

const READ_BYTES = 512 * 1024

/** The latest steps of an attempt, as many as fit in one reading. */
export function read (home, attempt) {
  if (!/^att_[A-Za-z0-9_-]+$/.test(attempt) || !existsSync(transcript(home, attempt))) return []
  const lines = readFileSync(transcript(home, attempt), 'utf8').trim().split('\n')
  let from = lines.length
  for (let bytes = 0; from > 0 && (from === lines.length || bytes + lines[from - 1].length < READ_BYTES); from--) {
    bytes += lines[from - 1].length
  }
  return lines.slice(from).map(line => JSON.parse(line))
}

/** The last few things an agent said or did, for its card. */
export function tail (home, attempt, count = 3) {
  return read(home, attempt).filter(step => step.kind === 'progress' && step.data?.text)
    .slice(-count).map(({ data }) => data.type === 'command' ? `$ ${data.text}` : data.text)
}

/** Something for the running executor to pass on: words for an agent, or the order to stop it. */
export function leave (home, attempt, message) {
  mkdirSync(inbox(home), { recursive: true, mode: 0o700 })
  writeJson(join(inbox(home), `${Date.now()}-${randomUUID().slice(0, 8)}.json`), { attempt, ...message })
}

export function takeSaid (home) {
  if (!existsSync(inbox(home))) return []
  return readdirSync(inbox(home)).filter(name => name.endsWith('.json')).sort().map(name => {
    const file = join(inbox(home), name)
    const said = readJson(file, {})
    rmSync(file, { force: true })
    return [name, said]
  })
}
