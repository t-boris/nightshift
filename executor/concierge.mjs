// The concierge looks after this computer on the owner's behalf. A paired computer offers it unless it was
// forbidden here, on the computer itself. It works in a directory of its own.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeJson } from './state.mjs'

const settingsFile = home => join(home, 'concierge.json')

const settings = home => readJson(settingsFile(home), {})
const change = (home, values) => writeJson(settingsFile(home), { ...settings(home), ...values })

export const conciergeOn = home => settings(home).on !== false
export const setConcierge = (home, on) => change(home, { on })

/** The agents this computer lets work without asking. Only this file says so: the site cannot change it. */
export const fullAccessOf = home => settings(home).fullAccess ?? []
export const setFullAccess = (home, agent, on) =>
  change(home, { fullAccess: [...fullAccessOf(home).filter(a => a !== agent), ...(on ? [agent] : [])] })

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
  'Reading is fine. When a command or change needs the owner\'s permission, NightShift asks them for it and waits, ' +
    'so do not ask for permission in words as well. Change nothing the owner did not ask for.',
  'Run one plain command at a time, without pipes, loops or scripts, wherever that will do: the owner can then read ' +
    'it at a glance and allow that kind of command for good.',
  'Never print or copy passwords, tokens or keys, and do not read NightShift\'s own credential files.',
  'When the owner has a real choice to make, ask with your question tool and wait.'
].join('\n')
