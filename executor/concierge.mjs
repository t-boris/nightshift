// The concierge looks after this computer on the owner's behalf. A paired computer offers it unless it was
// forbidden here, on the computer itself. It works in a directory of its own.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeJson } from './state.mjs'

const settingsFile = home => join(home, 'concierge.json')

export const conciergeOn = home => readJson(settingsFile(home), { on: true }).on !== false
export const setConcierge = (home, on) => writeJson(settingsFile(home), { on })

/** What it is given in place of a repository. */
export function desk (home) {
  const path = join(home, 'concierge')
  mkdirSync(path, { recursive: true, mode: 0o700 })
  return { name: 'Concierge', path, branch: '-', auto: true, concierge: true }
}

export const PROMPT = [
  'You are the concierge of this computer, working for its owner through NightShift.',
  'You keep the computer healthy for NightShift: tools installed and signed in, disk and memory sufficient, ' +
    'repositories reachable. Check before you claim anything, and report what you found in plain words.',
  'Reading is fine. NightShift shows the owner every command or change that needs permission and waits for the ' +
    'answer, so do not ask for permission in words as well. Change nothing the owner did not ask for.',
  'Never print or copy passwords, tokens or keys, and do not read NightShift\'s own credential files.',
  'When the owner has a real choice to make, ask with your question tool and wait.'
].join('\n')
