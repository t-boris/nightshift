#!/usr/bin/env node
// Stand-in for an agent speaking the Agent Client Protocol on stdio.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

if (process.argv.includes('--version')) {
  console.log('0.0.0-fake')
  process.exit(0)
}

const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const usage = { inputTokens: 120, outputTokens: 30, cachedReadTokens: 20, totalTokens: 150 }
let cwd = process.cwd()
let prompt = null
let marker = false

createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line)
  if (method === 'initialize') send({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } })
  else if (method === 'session/new') { cwd = params.cwd; send({ id, result: { sessionId: 'acp-session-fake' } }) }
  else if (method === 'session/load') send({ id, result: {} })
  else if (method === 'session/cancel') { send({ id: prompt, result: { stopReason: 'cancelled' } }) }
  else if (method === 'session/prompt') {
    prompt = id
    const text = params.prompt[0].text
    if (process.env.ROLE_LOG) appendFileSync(process.env.ROLE_LOG, JSON.stringify({ given: text }) + '\n')
    if (text.startsWith('slow') || text.startsWith('Count')) return
    marker = text.includes('executed.marker')
    const input = text.startsWith('scope missing') ? {} : text.startsWith('scope args') ? { args: { CommandLine: 'npm test' } }
      : text.startsWith('scope upper') ? { rawInput: { CommandLine: 'npm test' } }
        : { rawInput: { command: text.startsWith('scope npm') ? 'npm test' : 'node --test' } }
    send({
      id: 'q1',
      method: 'session/request_permission',
      params: {
        sessionId: params.sessionId,
        toolCall: { toolCallId: 't1', kind: 'execute', title: 'Run tests', ...input },
        options: [{ optionId: 'yes', kind: 'allow_once', name: 'Allow' }, { optionId: 'no', kind: 'reject_once', name: 'Deny' }]
      }
    })
  } else if (!method && result) {
    const allowed = result.outcome.optionId === 'yes'
    if (allowed) writeFileSync(join(cwd, marker ? 'executed.marker' : 'sum.mjs'), 'export const sum = (a, b) => a + b\n')
    send({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: allowed ? 'Done' : 'Declined' } } } })
    send({ id: prompt, result: { stopReason: 'end_turn', usage } })
  }
})
process.stdin.on('end', () => process.exit(0))
