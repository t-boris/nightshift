// "Always allow": what a computer's agents may do from now on without asking.
import { posix } from 'node:path'
import { canonical, sha256 } from '../shared/protocol.mjs'

const SHOWN = 200
export const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'edit', 'delete', 'move'])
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
  if (detail?.network || detail?.grantRoot || detail?.outsideWorktree) return null
  if (kind === 'file_change') {
    // Unknown tools (including an ACP execute without a command) must never inherit file permission.
    if (!Array.isArray(detail?.files) || !detail.files.length || typeof detail.cwd !== 'string' ||
        !posix.isAbsolute(detail.cwd) || (detail.tool !== undefined && !FILE_TOOLS.has(detail.tool))) return null
    // A move must name both source and destination so neither side can escape the worktree unchecked.
    if (detail.tool === 'move' && detail.files.length < 2) return null
    const normal = path => path.replace(/^\/private\//, '/')
    const root = posix.resolve(normal(detail.cwd))
    const inside = detail.files.every(f => typeof f === 'string' && f && !f.includes('\\') && !f.includes('\0') &&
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

/** Hide a stored "Always allow" offer on a pending request when the current matcher no longer accepts it,
 *  and drop or refresh its project offer when the attempt's project was deleted or renamed. */
export function sanitizeApprovalDetail (kind, detail, status = 'pending', project = undefined) {
  if (status !== 'pending' || !detail?.always) return detail
  const rule = ruleFor(kind, detail)
  if (!rule || canonical(rule) !== canonical(detail.always)) {
    const { always, ruleProject, ruleComputer, ...rest } = detail
    return rest
  }
  if (project !== undefined && detail.ruleProject) {
    if (!project || project.id !== detail.ruleProject.id) {
      const { ruleProject, ...rest } = detail
      return rest
    }
    if (project.name && project.name !== detail.ruleProject.name) {
      return { ...detail, ruleProject: { id: project.id, name: project.name } }
    }
  }
  return detail
}

export const WHOLE_COMPUTER = 'Everything on this computer'
// What the list of rules already calls something else.
const TAKEN = [WHOLE_COMPUTER, 'All rules']

/**
 * A label for each project wherever the scope of a rule is named: its name, and for a name that another project or
 * another scope also has, the name with the end of its id. No two labels are the same, and a label keeps to its project.
 */
export function scopeLabels (projects) {
  const times = new Map()
  for (const { name } of projects) times.set(name, (times.get(name) ?? 0) + 1)
  const plain = p => times.get(p.name) === 1 && !TAKEN.includes(p.name)
  const used = new Set([...TAKEN, ...projects.filter(plain).map(p => p.name)])
  const labels = new Map(projects.filter(plain).map(p => [p.id, p.name]))
  for (const p of projects.filter(p => !plain(p)).sort((a, b) => a.id < b.id ? -1 : 1)) {
    let length = Math.min(4, p.id.length)
    let label = `${p.name} · ${p.id.slice(-length)}`
    while (used.has(label) && length < p.id.length) label = `${p.name} · ${p.id.slice(-++length)}`
    // Another project may be named exactly like this label.
    while (used.has(label)) label += '′'
    used.add(label)
    labels.set(p.id, label)
  }
  return labels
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
