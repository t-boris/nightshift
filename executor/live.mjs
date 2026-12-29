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

export function read (home, attempt, last = 80) {
  if (!/^att_[A-Za-z0-9_-]+$/.test(attempt) || !existsSync(transcript(home, attempt))) return []
  return readFileSync(transcript(home, attempt), 'utf8').trim().split('\n').slice(-last).map(line => JSON.parse(line))
}

export function leave (home, attempt, text) {
  mkdirSync(inbox(home), { recursive: true, mode: 0o700 })
  writeJson(join(inbox(home), `${Date.now()}-${randomUUID().slice(0, 8)}.json`), { attempt, text })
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
