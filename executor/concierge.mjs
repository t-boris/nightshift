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

/**
 * Agents work without asking everywhere (the owner's decision of 2026-12-30). A computer can still forbid it for an
 * agent: only this file says so, the site cannot change it.
 */
export const noFullAccess = home => settings(home).noFullAccess ?? []
export const fullAccessAllowed = (home, agent) => !noFullAccess(home).includes(agent)
export const setFullAccess = (home, agent, on) =>
  change(home, { noFullAccess: [...noFullAccess(home).filter(a => a !== agent), ...(on ? [] : [agent])], fullAccess: undefined })

/** What it is given in place of a repository. */
export function desk (home) {
  const path = join(home, 'concierge')
  mkdirSync(path, { recursive: true, mode: 0o700 })
  return { name: 'Concierge', path, branch: '-', auto: true, concierge: true }
}

export { PROMPT, CALL_PROMPT, MANAGER_PROMPT } from '../shared/roles.mjs'
