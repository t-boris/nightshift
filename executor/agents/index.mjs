// The common interface to the installed agents (F16). An adapter is `createSession({cwd, resume, hooks})` with
// `run(prompt)`, `cancel()` and `close()`. Hooks: `started(session, turn)`, `progress(item)`,
// `approve(kind, detail)` which resolves to 'accept' or 'decline'.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isLoopbackHost } from '../../shared/protocol.mjs'
import * as acp from './acp.mjs'
import * as claude from './claude.mjs'
import * as codex from './codex.mjs'

/** Raised when the behaviour of an adapter changes, so that recorded probes are repeated. */
export const ADAPTER_VERSION = 1

const local = url => {
  try { return isLoopbackHost(new URL(url).hostname) } catch { return false }
}

/** Where Codex sends project material, from its own configuration. */
function codexDestination () {
  let config = ''
  try {
    config = readFileSync(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'), 'utf8')
  } catch {}
  const top = config.split(/^\s*\[/m)[0]
  const provider = top.match(/^\s*model_provider\s*=\s*"([^"]+)"/m)?.[1] ?? 'openai'
  if (provider === 'openai') {
    const base = process.env.OPENAI_BASE_URL
    return !base ? 'openai' : local(base) ? 'local' : 'unknown'
  }
  if (['oss', 'ollama', 'lmstudio'].includes(provider)) return 'local'
  const section = config.split(new RegExp(`^\\s*\\[model_providers\\.${provider.replace(/[^\w-]/g, '')}\\]`, 'm'))[1]
  const base = section?.split(/^\s*\[/m)[0].match(/^\s*base_url\s*=\s*"([^"]+)"/m)?.[1]
  return base && local(base) ? 'local' : 'unknown'
}

function claudeDestination () {
  if (process.env.CLAUDE_CODE_USE_BEDROCK) return 'aws-bedrock'
  if (process.env.CLAUDE_CODE_USE_VERTEX) return 'google-vertex'
  const base = process.env.ANTHROPIC_BASE_URL
  if (!base) return 'anthropic'
  return local(base) ? 'local' : /^https:\/\/api\.anthropic\.com/.test(base) ? 'anthropic' : 'unknown'
}

const acpAgent = (binary, args) => ({
  binary,
  session: options => acp.createSession({ ...options, binary: binary(), args: args() })
})

export const AGENTS = {
  codex: {
    name: 'Codex',
    binary: () => process.env.NIGHTSHIFT_CODEX_BIN || 'codex',
    session: codex.createSession,
    destination: codexDestination,
    // Qualified with this release by its acceptance run; a probe is optional.
    baseline: true
  },
  claude: {
    name: 'Claude Code', binary: claude.claudeBinary, session: claude.createSession, destination: claudeDestination
  },
  copilot: {
    name: 'GitHub Copilot',
    ...acpAgent(() => process.env.NIGHTSHIFT_COPILOT_BIN || 'copilot',
      () => ['--acp', '--model', process.env.NIGHTSHIFT_COPILOT_MODEL || 'auto']),
    destination: () => 'github'
  },
  antigravity: {
    name: 'Antigravity',
    ...acpAgent(() => process.env.NIGHTSHIFT_ANTIGRAVITY_BIN || 'agy', () => ['acp']),
    destination: () => 'google'
  },
  cline: {
    name: 'Cline',
    ...acpAgent(() => process.env.NIGHTSHIFT_CLINE_BIN || 'cline', () => ['--acp', '--auto-approve', 'false']),
    // The provider is chosen inside Cline and not reported, so it cannot be named here.
    destination: () => process.env.NIGHTSHIFT_CLINE_DESTINATION || 'unknown'
  }
}
