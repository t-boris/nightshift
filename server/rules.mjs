// "Always allow": what a computer's agents may do from now on without asking.

// Programs that run whatever they are given. A rule for one of them would allow everything.
const ANYTHING = new Set(['sudo', 'su', 'sh', 'bash', 'zsh', 'fish', 'python', 'python3', 'node', 'deno', 'bun', 'ruby',
  'perl', 'env', 'xargs', 'eval', 'exec', 'ssh', 'curl', 'wget', 'rm', 'npx', 'osascript', 'open', 'find', 'awk'])

/** The command inside the shell that Codex wraps it in, or null when it is more than one plain command. */
function plain (command) {
  const wrapped = /^(?:\S*\/)?(?:zsh|bash|sh) -l?c '([^']*)'$/.exec(command) ??
    /^(?:\S*\/)?(?:zsh|bash|sh) -l?c "([^"\\$`]*)"$/.exec(command)
  const inner = (wrapped?.[1] ?? command).trim()
  return !inner || /[;&|<>`$()\n\\]/.test(inner) ? null : inner
}

/** The rule that would cover this request again, or null when none can be offered safely. */
export function ruleFor (kind, detail) {
  if (detail?.network || detail?.grantRoot) return null
  if (kind === 'file_change') {
    const inside = !detail.cwd || (detail.files ?? []).every(f => !f.startsWith('/') || f.replace(/^\/private/, '')
      .startsWith(`${detail.cwd.replace(/^\/private/, '')}/`))
    return inside ? { files: true } : null
  }
  if (kind !== 'command' || typeof detail?.command !== 'string' || !detail.command) return null
  // Anything else can still be allowed word for word: such a rule covers that command and no other.
  const whole = detail.command.length <= 500 ? { command: detail.command, exact: true } : null
  const command = plain(detail.command)
  if (!command) return whole
  const words = command.split(/\s+/)
  if (words[0].includes('=') || ANYTHING.has(words[0].split('/').at(-1))) return whole
  const named = word => /^[a-z][\w:-]*$/.test(word ?? '')
  if (!named(words[1])) return { command, exact: true }
  // "npm run" or "docker exec" alone would again allow anything: the script or target belongs to the rule.
  const length = ['run', 'exec'].includes(words[1]) && words[2] ? 3 : 2
  return { command: words.slice(0, length).join(' ') }
}

/** Whether one of the rules of a computer covers this request. */
export function covered (rules, kind, detail) {
  const asked = ruleFor(kind, detail)
  if (!asked) return false
  if (asked.files) return rules.some(r => r.files)
  const command = plain(detail.command)
  return rules.some(r => r.command && (r.exact
    ? r.command === detail.command || r.command === command
    : command?.startsWith(`${r.command} `) || r.command === command))
}
