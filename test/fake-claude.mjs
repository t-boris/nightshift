#!/usr/bin/env node
// Stand-in for `claude -p` with stream-JSON input and output. Behaviour follows words in the instruction.
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

if (process.argv.includes('--version')) {
  console.log('0.0.0-fake (Claude Code)')
  process.exit(0)
}

const send = message => process.stdout.write(JSON.stringify(message) + '\n')
const session = 'claude-session-fake'
const usage = { input_tokens: 100, cache_read_input_tokens: 20, cache_creation_input_tokens: 0, output_tokens: 30 }
const result = (subtype, text) => send({ type: 'result', subtype, is_error: subtype !== 'success', result: text, session_id: session, usage, total_cost_usd: 0.01 })
let marker = false

createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line)
  if (message.type === 'control_request') {
    send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: {} } })
    if (message.request.subtype === 'interrupt') result('error_during_execution', 'Interrupted')
  } else if (message.type === 'control_response') {
    const allowed = message.response.response.behavior === 'allow'
    if (allowed) writeFileSync(marker ? 'executed.marker' : 'sum.mjs', 'export const sum = (a, b) => a + b\n')
    send({ type: 'assistant', message: { content: [{ type: 'text', text: allowed ? 'Done' : 'Declined' }] } })
    result('success', 'ok')
  } else if (message.type === 'user') {
    const text = message.message.content
    send({ type: 'system', subtype: 'init', session_id: session })
    // Waits to be interrupted.
    if (text.startsWith('slow') || text.startsWith('Count')) return
    marker = text.includes('executed.marker')
    send({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'node --test' } } })
  }
})
process.stdin.on('end', () => process.exit(0))
