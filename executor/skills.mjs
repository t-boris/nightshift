// The skills an agent can be given on this computer: those NightShift ships (the `skills` folder of this repository),
// and those the agent already has. A skill is a folder with a SKILL.md whose header names and describes it.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { codexSkills } from './codex.mjs'

const OWN = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills')
const LIMIT = 100
const FRESH_MS = 5 * 60 * 1000
const WORD = /^[\w:.-]{1,80}$/
// Only these agents can be handed a skill.
export const SKILLED = ['claude', 'codex']

/** Name and description from the header of a SKILL.md, whether the description is on one line or folded. */
export function header (path) {
  let text
  try { text = readFileSync(path, 'utf8').slice(0, 4000) } catch { return null }
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
  if (!block) return null
  const lines = block.split(/\r?\n/)
  const field = key => {
    const at = lines.findIndex(l => l.startsWith(`${key}:`))
    if (at < 0) return ''
    let value = lines[at].slice(key.length + 1).trim()
    if (/^[>|][+-]?$/.test(value)) {
      value = ''
      for (let i = at + 1; i < lines.length && /^\s/.test(lines[i]); i++) value += `${lines[i].trim()} `
    }
    return value.replace(/^["']|["']$/g, '').trim()
  }
  return { name: field('name'), description: field('description') }
}

const entry = (path, fallback, source) => {
  const found = header(path)
  const name = found?.name || fallback
  return WORD.test(name) ? { name, description: (found?.description ?? '').slice(0, 140), source, path } : null
}

const children = directory => existsSync(directory) ? readdirSync(directory, { withFileTypes: true }).filter(d => d.isDirectory() || d.isSymbolicLink()) : []

function skillsIn (directory, source) {
  return children(directory).map(d => {
    const path = join(directory, d.name, 'SKILL.md')
    return existsSync(path) ? entry(path, d.name, source) : null
  }).filter(Boolean)
}

/** What NightShift itself ships. */
export const ownSkills = () => skillsIn(OWN, 'nightshift')

/** Claude Code's own skills: the owner's folder and the installed plugins, newest version of each plugin only. */
function claudeSkills () {
  const root = join(homedir(), '.claude')
  const found = skillsIn(join(root, 'skills'), 'user')
  const cache = join(root, 'plugins', 'cache')
  for (const market of children(cache)) {
    for (const plugin of children(join(cache, market.name))) {
      const versions = children(join(cache, market.name, plugin.name)).map(d => d.name).sort()
      const newest = versions.at(-1)
      if (newest) found.push(...skillsIn(join(cache, market.name, plugin.name, newest, 'skills'), 'plugin'))
    }
  }
  return found
}

const remembered = new Map()

/** The skills offered for one agent: NightShift's own first, then the agent's. Names are unique. */
export async function skillsOf (agent, { fresh = false } = {}) {
  if (!SKILLED.includes(agent)) return []
  const hit = remembered.get(agent)
  if (!fresh && hit && Date.now() - hit.at < FRESH_MS) return hit.list
  const own = ownSkills()
  let theirs = []
  try {
    theirs = agent === 'claude' ? claudeSkills()
      : (await codexSkills(process.cwd())).filter(s => WORD.test(s.name))
          .map(s => ({ name: s.name, description: String(s.description ?? '').slice(0, 140), source: 'agent', path: s.path }))
  } catch {
    // An agent that cannot say what it has still gets NightShift's own.
  }
  const seen = new Set()
  const list = [...own, ...theirs.sort((a, b) => a.name.localeCompare(b.name))]
    .filter(s => !seen.has(s.name) && seen.add(s.name)).slice(0, LIMIT)
  remembered.set(agent, { at: Date.now(), list })
  return list
}

/** What the service is told: no paths. */
export const described = list => list.map(({ name, description, source }) => ({ name, description, source }))

/** The chosen names as skills of this computer, and the names that are not there. */
export async function chosen (agent, names, options) {
  const wanted = [...new Set(Array.isArray(names) ? names.filter(n => typeof n === 'string' && WORD.test(n)) : [])].slice(0, 30)
  const known = new Map((await skillsOf(agent, options)).map(s => [s.name, s]))
  return { skills: wanted.filter(n => known.has(n)).map(n => known.get(n)), missing: wanted.filter(n => !known.has(n)) }
}

/** A plugin folder with just these skills, for Claude Code to load. */
export function claudePlugin (home, skills) {
  const key = createHash('sha256').update(JSON.stringify(skills.map(s => [s.name, s.path]))).digest('hex').slice(0, 16)
  const directory = join(home, 'skill-plugins', key)
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(join(directory, '.claude-plugin'), { recursive: true })
  mkdirSync(join(directory, 'skills'), { recursive: true })
  writeFileSync(join(directory, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'nightshift-skills', version: '1.0.0', description: 'Skills chosen for this agent' }))
  for (const skill of skills) symlinkSync(dirname(skill.path), join(directory, 'skills', skill.name.replace(/[^\w.-]/g, '_')))
  return directory
}

/**
 * Codex finds skills in the `.agents/skills` folder of its working folder. NightShift's own skills are put there, and
 * only the chosen ones: what an earlier launch left is removed. Returns what the turn is told to use.
 */
export function lendToCodex (cwd, skills) {
  const folder = join(cwd, '.agents', 'skills')
  rmSync(folder, { recursive: true, force: true })
  if (!skills.length) return []
  mkdirSync(folder, { recursive: true })
  return skills.map(skill => {
    if (skill.source !== 'nightshift') return { name: skill.name, path: skill.path }
    const link = join(folder, skill.name.replace(/[^\w.-]/g, '_'))
    symlinkSync(dirname(skill.path), link)
    return { name: skill.name, path: realpathSync(join(link, 'SKILL.md')) }
  })
}
