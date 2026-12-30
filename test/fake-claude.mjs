#!/usr/bin/env node
// Stand-in for `claude -p` with stream-JSON input and output. Behaviour follows words in the instruction.
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'

if (process.argv.includes('--version')) {
  console.log('0.0.0-fake (Claude Code)')
  process.exit(0)
}

const send = message => process.stdout.write(JSON.stringify(message) + '\n')
const session = 'claude-session-fake'
const usage = { input_tokens: 100, cache_read_input_tokens: 20, cache_creation_input_tokens: 0, output_tokens: 30 }
// `[usage N]` in the instruction makes the session report N input tokens of a priced model.
let counted = null
const result = (subtype, text) => send({
  type: 'result', subtype, is_error: subtype !== 'success', result: text, session_id: session, total_cost_usd: 0.01,
  usage: counted ? { input_tokens: counted, output_tokens: 0 } : usage,
  ...(counted ? { modelUsage: { 'claude-sonnet-5-6': { inputTokens: counted, outputTokens: 0 } } } : {})
})
const say = text => send({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
let marker = false
let listening = false

createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line)
  if (message.type === 'control_request') {
    send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: {} } })
    if (message.request.subtype === 'interrupt') result('error_during_execution', 'Interrupted')
  } else if (message.type === 'control_response' && message.response.request_id === 'ask') {
    const given = message.response.response.updatedInput?.answers
    say(`Received: ${given ? given['Which colour?'] : 'nothing'}`)
    result('success', 'ok')
  } else if (message.type === 'control_response') {
    const allowed = message.response.response.behavior === 'allow'
    if (allowed) writeFileSync(marker ? 'executed.marker' : 'sum.mjs', 'export const sum = (a, b) => a + b\n')
    send({ type: 'assistant', message: { content: [{ type: 'text', text: allowed ? 'Done' : 'Declined' }] } })
    result('success', 'ok')
  } else if (message.type === 'user') {
    const given = message.message.content
    send({ type: 'user', isReplay: true, message: message.message })
    if (listening) {
      say(`Heard: ${given}`)
      return result('success', 'ok')
    }
    // The concierge is introduced before what was asked of it.
    const text = given.startsWith('You are the concierge') ? given.split('\n\n').at(-1) : given
    send({ type: 'system', subtype: 'init', session_id: session })
    // Works until it is told something.
    if (text.startsWith('chat')) {
      listening = true
      return say('Listening')
    }
    counted = Number(/\[usage (\d+)\]/.exec(text)?.[1]) || null
    // A transcript reading: passages are `[n] ...` lines between the conversation tags.
    if (text.includes('<conversation>')) {
      const passages = [...text.split('<conversation>')[1].matchAll(/^\[(\d+)\] (.*)$/gm)].map(([, n, line]) => ({ n: Number(n), line }))
      const list = passages.filter(p => /need|must/.test(p.line)).map(p => ({ kind: 'requirement', text: p.line.replace(/^.*?: /, ''), passages: [p.n] }))
      const yes = passages.find(p => p.line.includes('must include emails'))
      const no = passages.find(p => p.line.includes('must not include emails'))
      if (yes && no) list.push({ kind: 'contradiction', text: 'Emails are both required and forbidden', passages: [yes.n, no.n] })
      list.push({ kind: 'requirement', text: 'Invented without a source', passages: [999] })
      const reply = JSON.stringify(list)
      say(reply)
      return result('success', reply)
    }
    const answer = text.startsWith('[plan]') ? 'Plan: make sum add.'
      : text.startsWith('[review]') ? 'It adds now.\nVERDICT: approve' : null
    if (answer) {
      say(answer)
      return result('success', answer)
    }
    if (text.startsWith('question')) {
      return send({ type: 'control_request', request_id: 'ask', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion',
        input: { questions: [{ question: 'Which colour?', header: 'Colour', options: [{ label: 'Red', description: '' }] }] } } })
    }
    // Which skills it was given: the folder of skills, the tool to use them, and the introduction.
    if (text.startsWith('skills')) {
      const at = process.argv.indexOf('--plugin-dir')
      const folder = at > 0 ? join(process.argv[at + 1], 'skills') : null
      const names = folder && existsSync(folder) ? readdirSync(folder).sort().join(',') : 'none'
      const tools = process.argv[process.argv.indexOf('--tools') + 1]
      say(`Plugin skills: ${names}. Skill tool: ${tools.includes('Skill')}. Told: ${/Skills given to you: ([^.]*)\./.exec(given)?.[1] ?? 'nothing'}`)
      return result('success', 'ok')
    }
    if (text.startsWith('mode')) {
      const mode = process.argv[process.argv.indexOf('--permission-mode') + 1]
      const at = process.argv.indexOf('--model')
      say(`Permission mode: ${mode}. Model: ${at > 0 ? process.argv[at + 1] : 'none'}`)
      return result('success', 'ok')
    }
    // A request for the computer's comment: the answer is what the owner will read.
    if (text.startsWith('Write a short comment')) {
      say('All is well. Nothing needs attention.')
      return result('success', 'All is well. Nothing needs attention.')
    }
    // Waits to be interrupted.
    if (text.startsWith('slow') || text.startsWith('Count')) return
    marker = text.includes('executed.marker')
    send({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'node --test' } } })
  }
})
process.stdin.on('end', () => process.exit(0))
