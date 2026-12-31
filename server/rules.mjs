// "Always allow": what a computer's agents may do from now on without asking.
import { posix } from 'node:path'
import { sha256 } from '../shared/protocol.mjs'

const SHOWN = 200
// A rule for one exact command keeps its fingerprint, so that any length can be allowed, and its beginning to show.
const exactly = command => ({
  command: command.length > SHOWN ? `${command.slice(0, SHOWN)}…` : command, exact: true, sha: sha256(command)
})

// Programs that run whatever they are given. A rule for one of them would allow everything.
export const ANYTHING = new Set(['sudo', 'su', 'sh', 'bash', 'zsh', 'fish', 'python', 'python3', 'node', 'deno', 'bun', 'ruby',
  'perl', 'env', 'xargs', 'eval', 'exec', 'ssh', 'curl', 'wget', 'rm', 'npx', 'osascript', 'open', 'find', 'awk'])

/** The command inside the shell that Codex wraps it in, or null when it is more than one plain command. */
export function plain (command) {
  const wrapped = /^(?:\S*\/)?(?:zsh|bash|sh) -l?c '([^']*)'$/.exec(command) ??
    /^(?:\S*\/)?(?:zsh|bash|sh) -l?c "([^"\\$`]*)"$/.exec(command)
  const inner = (wrapped?.[1] ?? command).trim()
  return !inner || /[;&|<>`$()\n\\]/.test(inner) ? null : inner
}

/** The rule that would cover this request again, or null when none can be offered safely. */
export function ruleFor (kind, detail) {
  if (detail?.network || detail?.grantRoot) return null
  if (kind === 'file_change') {
    // Unknown tools (including an ACP execute without a command) must never inherit file permission.
    if (!Array.isArray(detail?.files) || !detail.files.length || typeof detail.cwd !== 'string' ||
        !posix.isAbsolute(detail.cwd) || (detail.tool && !['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'edit'].includes(detail.tool))) return null
    const normal = path => path.replace(/^\/private\//, '/')
    const root = posix.resolve(normal(detail.cwd))
    const inside = detail.files.every(f => typeof f === 'string' && f && !f.includes('\\') &&
      posix.resolve(root, normal(f)).startsWith(`${root}/`))
    return inside ? { files: true } : null
  }
  if (kind !== 'command' || typeof detail?.command !== 'string' || !detail.command.trim()) return null
  // Anything else can still be allowed word for word: such a rule covers that command and no other.
  const command = plain(detail.command)
  if (!command) return exactly(detail.command)
  const words = command.split(/\s+/)
  if (words[0].includes('=') || ANYTHING.has(words[0].split('/').at(-1))) return exactly(command)
  const named = word => /^[a-z][\w:-]*$/.test(word ?? '')
  if (!named(words[1])) return exactly(command)
  // "npm run" or "docker exec" alone would again allow anything: the script or target belongs to the rule.
  const length = ['run', 'exec'].includes(words[1]) && words[2] ? 3 : 2
  return { command: words.slice(0, length).join(' ') }
}

// Keep the command/files nested. A pre-F94 matcher must never interpret a scoped grant as global.
export const scopedRule = (rule, projectId, ownerId) => ({ rule, projectId, ownerId })

/** The service supplies the dispatch snapshot and identities. A guest cannot use a blanket grant. */
export function covered (rules, kind, detail, { projectId, owner, actor } = {}) {
  const asked = ruleFor(kind, detail)
  if (!asked) return false
  const command = !asked.files && plain(detail.command)
  const fingerprint = !asked.files && sha256(command ?? detail.command)
  return rules.some(entry => {
    const scoped = Object.hasOwn(entry, 'projectId') || Object.hasOwn(entry, 'rule')
    if (scoped ? !projectId || !owner || entry.projectId !== projectId || entry.ownerId !== owner : actor !== owner) return false
    const rule = scoped ? entry.rule : entry
    if (asked.files) return rule?.files === true
    return rule?.exact
      ? rule.sha === fingerprint
      : Boolean(rule?.command && command) && (command === rule.command || command.startsWith(`${rule.command} `))
  })
}
