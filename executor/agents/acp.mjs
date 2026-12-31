// Agents that speak the Agent Client Protocol on stdio: GitHub Copilot, Antigravity and Cline.
import { jsonLines } from './process.mjs'

const commandOf = call => call?.rawInput?.command ?? call?.rawInput?.CommandLine ?? call?.args?.CommandLine ?? null
const PATH_FIELDS = [
  'path', 'file_path', 'TargetFile',
  'source', 'src', 'from', 'old_path', 'oldPath', 'sourcePath', 'source_path',
  'destination', 'dest', 'dst', 'to', 'new_path', 'newPath', 'destinationPath', 'destination_path',
  'target', 'targetPath', 'target_path'
]
const pathsOf = call => [...new Set([
  ...(call?.locations ?? []).map(l => l?.path),
  ...(call?.content ?? []).filter(c => c?.type === 'diff').map(c => c.path),
  ...PATH_FIELDS.map(key => call?.rawInput?.[key]),
  ...(Array.isArray(call?.rawInput?.files) ? call.rawInput.files : []),
  ...(Array.isArray(call?.rawInput?.paths) ? call.rawInput.paths : [])
].filter(value => typeof value === 'string' && value))]

/** Counters differ in whether cached input is part of the input. The total settles which it is. */
export function usageOf (usage) {
  if (!usage || typeof usage.totalTokens !== 'number') return null
  const cacheRead = usage.cachedReadTokens ?? 0
  const cacheWrite = usage.cachedWriteTokens ?? 0
  const output = usage.outputTokens ?? 0
  const input = usage.inputTokens ?? 0
  const separate = usage.totalTokens >= input + output + cacheRead
  return {
    input: separate ? input : Math.max(input - cacheRead - cacheWrite, 0),
    cacheRead,
    cacheWrite,
    output,
    reasoning: usage.thoughtTokens ?? 0,
    totalTokens: usage.totalTokens
  }
}

export function createSession ({ binary, args, cwd, resume, systemPrompt, permission = 'ask', hooks }) {
  let child
  let session = null
  let cancelled = false
  let nextId = 1
  let text = ''
  let summary = ''
  let loading = false
  let exitReason = null
  const pending = new Map()
  const calls = new Map()
  const asked = new Set()

  const flush = () => {
    if (!text.trim()) return
    summary = text
    hooks.progress({ type: 'message', text })
    text = ''
  }

  const request = (method, params) => new Promise((resolve, reject) => {
    if (exitReason) return reject(new Error(exitReason))
    const id = nextId++
    pending.set(id, { resolve, reject })
    child.write({ jsonrpc: '2.0', id, method, params })
  })

  function update (u) {
    if (loading) return
    if (u.sessionUpdate === 'agent_message_chunk') text += u.content?.text ?? ''
    else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      flush()
      const call = { ...calls.get(u.toolCallId), ...u }
      calls.set(u.toolCallId, call)
      if (u.status !== 'completed' && u.status !== 'failed') return
      const output = (call.content ?? []).map(c => c.content?.text ?? '').join('')
      if (commandOf(call)) hooks.progress({ type: 'command', text: commandOf(call), exitCode: null, status: u.status, output })
      else if (['edit', 'delete', 'move'].includes(call.kind)) {
        hooks.progress({ type: 'file_change', status: u.status, text: pathsOf(call).join('\n') })
      }
    }
  }

  async function decide (id, params) {
    const call = { ...calls.get(params.toolCall?.toolCallId), ...params.toolCall }
    const command = commandOf(call)
    asked.add(id)
    const decision = permission === 'full' ? 'accept' : await hooks.approve(command ? 'command' : 'file_change', {
      command,
      cwd,
      reason: call.title ?? null,
      files: pathsOf(call).length ? pathsOf(call) : null,
      grantRoot: null,
      network: null,
      ...(command ? {} : { tool: call.kind ?? 'tool', input: call.rawInput ?? null })
    })
    if (!asked.delete(id)) return
    const wanted = decision === 'accept' ? 'allow_once' : 'reject_once'
    // Never an "always" option: each action is asked about again.
    const option = params.options?.find(o => o.kind === wanted)
    child.write({
      jsonrpc: '2.0',
      id,
      result: { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
    })
  }

  function message (m) {
    if (m.method === 'session/update') return update(m.params?.update ?? {})
    if (m.method === 'session/request_permission') return decide(m.id, m.params ?? {})
    if (m.method) {
      if (m.id !== undefined) child.write({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Not supported' } })
      return
    }
    const waiting = pending.get(m.id)
    if (!waiting) return
    pending.delete(m.id)
    if (m.error) waiting.reject(new Error(m.error.message || `Agent error ${m.error.code}`))
    else waiting.resolve(m.result ?? {})
  }

  function exited (reason) {
    exitReason = reason
    for (const { reject } of pending.values()) reject(new Error(reason))
    pending.clear()
  }

  return {
    async run (prompt) {
      child = jsonLines(binary, args, { cwd, env: process.env, onMessage: message, onExit: exited })
      try {
        const agent = await request('initialize', {
          protocolVersion: 1,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }
        })
        if (resume && agent.agentCapabilities?.loadSession) {
          // Loading replays the conversation; that history is already recorded.
          loading = true
          if (await request('session/load', { sessionId: resume, cwd, mcpServers: [] }).then(() => true, () => false)) {
            session = resume
          }
          loading = false
        }
        if (resume && !session) {
          hooks.progress({ type: 'blocked', text: 'The earlier session could not be resumed. Starting a new one' })
        }
        if (!session && systemPrompt) prompt = systemPrompt + '\n\n' + prompt
        session ??= (await request('session/new', { cwd, mcpServers: [] })).sessionId
        hooks.started(session, session, {
          model: null,
          permission: permission === 'full' ? 'full' : 'ask',
          skills: [],
          source: { model: 'default', permission: 'requested', skills: 'default' }
        })
        if (cancelled) return { status: 'interrupted', session, usage: null, summary }
        const done = await request('session/prompt', { sessionId: session, prompt: [{ type: 'text', text: prompt }] })
        flush()
        const completed = done.stopReason === 'end_turn'
        return {
          status: completed ? 'completed' : done.stopReason === 'cancelled' ? 'interrupted' : 'failed',
          reason: completed ? undefined : `The agent stopped: ${done.stopReason}`,
          session,
          usage: usageOf(done.usage),
          summary
        }
      } catch (error) {
        flush()
        return { status: cancelled ? 'interrupted' : 'failed', reason: error.message, session, usage: null, summary }
      }
    },
    cancel () {
      cancelled = true
      // Questions still open are withdrawn, as the protocol requires on cancel.
      for (const id of asked) child.write({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'cancelled' } } })
      asked.clear()
      if (session) child?.write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: session } })
    },
    close: () => child?.close()
  }
}
