// Claude Code through its stream-JSON protocol, with every permission question sent to the owner.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { jsonLines } from './process.mjs'
import { claudePlanLimit } from './plan-limits.mjs'

// No web access, no sub-agents and no scheduling: only reading, editing and shell inside the worktree.
const TOOLS = 'Bash,Read,Edit,Write,Glob,Grep,NotebookEdit,AskUserQuestion'
// Variables of a surrounding Claude Code session must not leak into the task's session.
const METERED_AUTH = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY))$/
const SESSION_VARIABLES = /^(CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD|MESSAGING|BRIDGE|EXECPATH))/

export function claudeBinary () { return process.env.NIGHTSHIFT_CLAUDE_BIN || 'claude' }

// The role and the fixed rules reach Claude Code in a file only this user can read, never on the command line,
// where every local process listing would show them. The folder is removed when the agent's process ends, and
// when NightShift itself exits while an agent still runs.
const promptFolders = new Set()
process.on('exit', () => { for (const folder of promptFolders) rmSync(folder, { recursive: true, force: true }) })

function privatePrompt (text) {
  const folder = mkdtempSync(join(tmpdir(), 'ns-prompt-'))
  promptFolders.add(folder)
  const remove = () => {
    rmSync(folder, { recursive: true, force: true })
    promptFolders.delete(folder)
  }
  try {
    const file = join(folder, 'system-prompt.txt')
    writeFileSync(file, text, { mode: 0o600, flag: 'wx' })
    return { file, remove }
  } catch (error) {
    remove()
    throw error
  }
}

const usageOf = result => result?.usage && {
  input: result.usage.input_tokens ?? 0,
  cacheRead: result.usage.cache_read_input_tokens ?? 0,
  cacheWrite: result.usage.cache_creation_input_tokens ?? 0,
  output: result.usage.output_tokens ?? 0,
  reasoning: result.usage.output_tokens_details?.thinking_tokens ?? 0,
  ...(typeof result.num_turns === 'number' ? { requests: result.num_turns } : {}),
  totalTokens: (result.usage.input_tokens ?? 0) + (result.usage.cache_read_input_tokens ?? 0) +
    (result.usage.cache_creation_input_tokens ?? 0) + (result.usage.output_tokens ?? 0),
  ...(typeof result.total_cost_usd === 'number' ? { reportedCostUsd: result.total_cost_usd } : {}),
  // Priced per model: one session may use a smaller model for side work.
  ...(result.modelUsage
    ? {
        models: Object.keys(result.modelUsage),
        byModel: Object.fromEntries(Object.entries(result.modelUsage).map(([model, use]) => [model, {
          input: use.inputTokens ?? 0,
          cacheRead: use.cacheReadInputTokens ?? 0,
          cacheWrite: use.cacheCreationInputTokens ?? 0,
          output: use.outputTokens ?? 0
        }]))
      }
    : {})
}

// How much Claude Code may do without the owner. Its questions reach the owner in every mode.
const PERMISSIONS = { ask: 'default', auto: 'auto', full: 'bypassPermissions' }

export function createSession ({ cwd, resume, systemPrompt, model, permission = 'ask', plugin, skillNames = [], billingMethod, hooks }) {
  let child
  let session = resume ?? null
  let summary = ''
  let cancelled = false
  let resolveRun
  let result = null
  let planLimit = null
  const commands = new Map()
  const unheard = new Set()
  const user = content => child.write({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: '' })

  const finish = outcome => {
    resolveRun?.({ ...outcome, session, usage: usageOf(result), summary, planLimit: outcome.status === 'failed' ? planLimit : null })
    resolveRun = null
  }

  async function decide ({ request_id: id, request }) {
    const input = request.input ?? {}
    const respond = response => child.write({
      type: 'control_response', response: { subtype: 'success', request_id: id, response }
    })
    if (request.tool_name === 'AskUserQuestion') {
      const asked = input.questions ?? []
      const answers = await hooks.ask(asked.map((q, i) => ({
        id: String(i), header: q.header ?? '', question: q.question, options: q.options ?? []
      })))
      return respond(answers
        // Claude Code reads the answers by the text of each question.
        ? { behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(asked.map((q, i) => [q.question, answers[String(i)]])) } }
        : { behavior: 'deny', message: 'The owner did not answer. Continue with your best judgement or stop' })
    }
    const command = request.tool_name === 'Bash' ? String(input.command ?? '') : null
    const path = input.file_path ?? input.notebook_path ?? input.path ?? null
    const decision = await hooks.approve(command === null ? 'file_change' : 'command', {
      command,
      cwd,
      reason: request.description ?? input.description ?? request.decision_reason ?? `${request.tool_name} tool`,
      files: path ? [path] : null,
      grantRoot: request.blocked_path ?? null,
      network: null,
      // A change the owner approves is shown whole.
      ...(command === null ? { tool: request.tool_name, input } : {})
    })
    respond(decision === 'accept'
      ? { behavior: 'allow', updatedInput: input }
      : { behavior: 'deny', message: 'The owner declined this action' })
  }

  const requested = model || process.env.NIGHTSHIFT_CLAUDE_MODEL
  const mode = PERMISSIONS[permission] ?? 'default'

  function message (m) {
    if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') return decide(m)
    if (billingMethod === 'plan' && m.type === 'rate_limit_event') planLimit = claudePlanLimit(m)
    if (m.type === 'system' && m.subtype === 'init') {
      session = m.session_id
      const reportedModel = typeof m.model === 'string' && m.model ? m.model : null
      const reportedPermission = Object.keys(PERMISSIONS).find(key => PERMISSIONS[key] === m.permissionMode) ?? null
      const initSkills = [
        ...(Array.isArray(m.skills) ? m.skills : []),
        ...(Array.isArray(m.slash_commands) ? m.slash_commands : [])
      ].map(s => typeof s === 'string' ? s : s?.name).filter(Boolean)
      const confirmedSkills = plugin
        ? skillNames.filter(name => initSkills.some(id => id === name || id.endsWith(`:${name}`)))
        : []
      const skillsObserved = !plugin
        ? Array.isArray(m.skills)
        : confirmedSkills.length === skillNames.length && skillNames.length > 0
      hooks.started(session, session, {
        model: reportedModel ?? requested ?? null,
        permission: reportedPermission ?? permission,
        skills: skillsObserved ? confirmedSkills : (plugin ? skillNames : []),
        source: {
          model: reportedModel ? 'agent' : (requested ? 'requested' : 'default'),
          permission: reportedPermission ? 'agent' : 'requested',
          skills: skillsObserved ? 'agent' : (plugin ? 'requested' : 'default')
        }
      })
    } else if (m.type === 'assistant') {
      for (const part of m.message?.content ?? []) {
        if (part.type === 'text' && part.text?.trim()) {
          summary = part.text
          hooks.progress({ type: 'message', text: part.text })
        } else if (part.type === 'tool_use') commands.set(part.id, part)
      }
    } else if (m.type === 'user' && m.isReplay) {
      unheard.delete(m.message?.content)
    } else if (m.type === 'user' && Array.isArray(m.message?.content)) {
      for (const part of m.message.content) {
        const call = part.type === 'tool_result' && commands.get(part.tool_use_id)
        if (!call) continue
        const status = part.is_error ? 'failed' : 'completed'
        const output = typeof part.content === 'string'
          ? part.content
          : (part.content ?? []).map(c => c.text ?? '').join('')
        const file = call.input.file_path ?? call.input.notebook_path
        if (call.name === 'Bash') {
          hooks.progress({ type: 'command', text: call.input.command, exitCode: null, status, output })
        } else if (['Edit', 'Write', 'NotebookEdit'].includes(call.name)) {
          const { old_string: before, new_string: after, content } = call.input
          hooks.progress({
            type: 'file_change', status, text: String(file ?? ''),
            output: content ?? (after === undefined ? output : `- ${before}\n+ ${after}`)
          })
        } else if (call.name !== 'AskUserQuestion') {
          hooks.progress({ type: 'tool', status, output, text: `${call.name} ${file ?? call.input.pattern ?? call.input.path ?? ''}`.trim() })
        }
      }
    } else if (m.type === 'result') {
      result = m
      session = m.session_id ?? session
      // A message said after the last step gets a turn of its own, which ends with another result.
      if (unheard.size && !cancelled) return
      finish(m.subtype === 'success' && !m.is_error
        ? { status: 'completed' }
        : { status: cancelled ? 'interrupted' : 'failed', reason: m.result || `Claude Code ended with ${m.subtype}` })
    }
  }

  return {
    run (prompt) {
      if (billingMethod === 'api' && !process.env.ANTHROPIC_API_KEY) {
        return Promise.resolve({ status: 'failed', reason: 'Set ANTHROPIC_API_KEY for the executor on this computer' })
      }
      return new Promise(resolve => {
        resolveRun = resolve
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
          !SESSION_VARIABLES.test(name) && (billingMethod !== 'plan' || !METERED_AUTH.test(name))))
        const rules = systemPrompt ? privatePrompt(systemPrompt) : null
        child = jsonLines(claudeBinary(), [
          '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
          '--permission-prompt-tool', 'stdio', '--permission-mode', mode,
          // No settings file may pre-approve actions, and no MCP server is inherited.
          '--setting-sources', '', '--strict-mcp-config', '--tools', plugin ? `${TOOLS},Skill` : TOOLS,
          // The skills the owner chose, and only those.
          ...(plugin ? ['--plugin-dir', plugin] : []),
          ...(resume ? ['--resume', resume] : []),
          // Sent on a resumed session too, so that the role and the fixed rules survive compaction without repeating.
          ...(rules ? [`--append-system-prompt-file=${rules.file}`] : []),
          // Each message is echoed when the agent takes it up, so that none is left behind.
          '--replay-user-messages',
          ...(requested ? ['--model', requested] : [])
        ], { cwd, env, onMessage: message, onExit: reason => { rules?.remove(); finish({ status: 'interrupted', reason }) } })
        child.write({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'initialize' } })
        user(prompt)
      })
    },
    say (text) {
      if (!child || !resolveRun) throw new Error('The agent has already finished')
      unheard.add(text)
      user(text)
    },
    cancel () {
      cancelled = true
      child?.write({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } })
    },
    close: () => child?.close()
  }
}
