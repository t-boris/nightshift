#!/usr/bin/env node
// Stand-in for an agent speaking the Agent Client Protocol on stdio.
import { appendFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
    let toolCall
    if (text.startsWith('scope acp ')) {
      const mode = text.slice(10).split(/\s/)[0]
      const link = (name, target) => {
        const full = join(cwd, name)
        try { unlinkSync(full) } catch {}
        symlinkSync(target, full)
        return full
      }
      const cases = {
        edit: { kind: 'edit', title: 'Edit file', locations: [{ path: join(cwd, 'sum.mjs') }] },
        'edit-rel': { kind: 'edit', title: 'Edit relative', rawInput: { file_path: 'sum.mjs' } },
        'edit-outside': { kind: 'edit', title: 'Edit outside', locations: [{ path: '../outside.txt' }] },
        delete: { kind: 'delete', title: 'Delete file', locations: [{ path: join(cwd, 'sum.mjs') }] },
        'delete-outside': { kind: 'delete', title: 'Delete outside', locations: [{ path: '../outside.txt' }] },
        'delete-root': { kind: 'delete', title: 'Delete worktree', locations: [{ path: cwd }] },
        move: { kind: 'move', title: 'Move file', locations: [{ path: join(cwd, 'sum.mjs') }, { path: join(cwd, 'moved.mjs') }] },
        'move-raw': { kind: 'move', title: 'Move via rawInput', rawInput: { from: 'sum.mjs', to: 'sub/moved.mjs' } },
        'move-dst-outside': { kind: 'move', title: 'Move dst outside', rawInput: { from: 'sum.mjs', to: '../outside.txt' } },
        'move-src-outside': { kind: 'move', title: 'Move src outside', locations: [{ path: '../outside.txt' }, { path: join(cwd, 'moved.mjs') }] },
        'move-one': { kind: 'move', title: 'Move missing dest', locations: [{ path: join(cwd, 'sum.mjs') }] },
        'symlink-edit': () => ({ kind: 'edit', title: 'Edit symlink', locations: [{ path: link('acp-link-edit.txt', '/etc/hosts') }] }),
        'symlink-delete': () => ({ kind: 'delete', title: 'Delete symlink', locations: [{ path: link('acp-link-del.txt', '/etc/hosts') }] }),
        'symlink-move-dst': () => ({ kind: 'move', title: 'Move into symlink dir', rawInput: { from: 'sum.mjs', to: join(link('acp-link-dir', dirname(cwd)), 'escaped.mjs') } }),
        'symlink-move-src': () => ({ kind: 'move', title: 'Move from symlink', rawInput: { from: link('acp-link-src.txt', '/etc/hosts'), to: 'inside.mjs' } }),
        'dangling-edit': () => ({ kind: 'edit', title: 'Edit dangling symlink', locations: [{ path: link('acp-dangling.txt', join(dirname(cwd), 'nonexistent-outside.txt')) }] }),
        'symlink-dotdot': () => ({ kind: 'edit', title: 'Traverse via symlink', locations: [{ path: link('acp-dotdot-dir', dirname(cwd)) + '/../sum.mjs' }] }),
        'symlink-inside': () => ({ kind: 'edit', title: 'Edit inside symlink', locations: [{ path: link('acp-alias.mjs', 'sum.mjs') }] })
      }
      const chosen = typeof cases[mode] === 'function' ? cases[mode]() : cases[mode]
      toolCall = { toolCallId: 't1', ...chosen }
    } else {
      const input = text.startsWith('scope missing') ? {} : text.startsWith('scope args') ? { args: { CommandLine: 'npm test' } }
        : text.startsWith('scope upper') ? { rawInput: { CommandLine: 'npm test' } }
          : { rawInput: { command: text.startsWith('scope npm') ? 'npm test' : 'node --test' } }
      toolCall = { toolCallId: 't1', kind: 'execute', title: 'Run tests', ...input }
    }
    send({
      id: 'q1',
      method: 'session/request_permission',
      params: {
        sessionId: params.sessionId,
        toolCall,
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
