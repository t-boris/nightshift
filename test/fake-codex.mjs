#!/usr/bin/env node
// Stand-in for `codex app-server`. Behaviour is selected by a word in the task instruction.
import { appendFileSync, existsSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'

if (process.argv.includes('--version')) {
  console.log('codex-cli 0.0.0-fake')
  process.exit(0)
}

const send = message => process.stdout.write(JSON.stringify(message) + '\n')
const notify = (method, params) => send({ method, params })
let cwd = process.cwd()
let turnCount = 0
let approvalHandler = null
let steered = null
let received = { model: null, approvalPolicy: null, sandbox: null }
let turnModel = null
const threadId = 'thread-fake'

const complete = (turnId, status) => notify('turn/completed', { threadId, turn: { id: turnId, status, error: null } })
const fix = () => writeFileSync(join(cwd, 'sum.mjs'), 'export const sum = (a, b) => a + b\n')

function turn (turnId, text, skills = []) {
  if (text.startsWith('[review]')) {
    notify('item/completed', { threadId, item: { id: 'rev1', type: 'agentMessage', text: 'Looks good.\nVERDICT: approve' } })
    return complete(turnId, 'completed')
  }
  if (text.startsWith('mode')) {
    const usedSkills = skills.map(s => s.name).join(',') || 'none'
    notify('item/completed', {
      threadId,
      item: {
        id: 'm1', type: 'agentMessage',
        text: `Approval: ${received.approvalPolicy ?? 'none'}. Sandbox: ${received.sandbox ?? 'none'}. Model: ${turnModel ?? received.model ?? 'default'}. Skills: ${usedSkills}`
      }
    })
    return complete(turnId, 'completed')
  }
  // What the turn was told to use, and what is lent in the working folder.
  if (text.startsWith('skills')) {
    const lent = existsSync(join(cwd, '.agents/skills')) ? readdirSync(join(cwd, '.agents/skills')).join(',') : 'none'
    notify('item/completed', { threadId, item: { id: 'k1', type: 'agentMessage', text: `Codex skills: ${skills.map(s => s.name).join(',') || 'none'}. Lent: ${lent}` } })
    return complete(turnId, 'completed')
  }
  if (process.env.NIGHTSHIFT_FAKE_LOG) appendFileSync(process.env.NIGHTSHIFT_FAKE_LOG, `${turnId}\n`)
  if (text.startsWith('slow')) {
    writeFileSync(join(cwd, 'partial.txt'), 'work in progress\n')
    return
  }
  if (text.startsWith('crash')) return process.exit(7)
  const limitMarker = process.env.NIGHTSHIFT_FAKE_CODEX_LIMIT_MARKER
  if (text.startsWith('limit plan') && limitMarker && !existsSync(limitMarker)) {
    writeFileSync(limitMarker, '')
    const resetsAt = Math.ceil(Date.now() / 1000) + 3600
    notify('account/rateLimits/updated', { rateLimits: { primary: { usedPercent: 100, resetsAt } } })
    return notify('turn/completed', { threadId, turn: { id: turnId, status: 'failed',
      error: { message: 'Ongoing plan window has been exhausted', codexErrorInfo: 'usageLimitExceeded' } } })
  }
  // `[usage N]` reports N input tokens, so that estimates and limits can be checked.
  const counted = Number(/\[usage (\d+)\]/.exec(text)?.[1])
  if (counted) {
    const total = { inputTokens: counted, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0, totalTokens: counted }
    notify('thread/tokenUsage/updated', { threadId, turnId, tokenUsage: { total, last: total } })
    if (!text.startsWith('privacy fixture change')) return complete(turnId, 'completed')
  }
  // A further change with no question, so that a reviewed revision can be amended.
  if (text.startsWith('amend')) {
    writeFileSync(join(cwd, 'notes.txt'), `${text.split('\n')[0]}\n`)
    return complete(turnId, 'completed')
  }
  // Works until it is told something.
  if (text.startsWith('chat')) {
    steered = input => {
      notify('item/completed', { threadId, item: { id: 'i4', type: 'agentMessage', text: `Heard: ${input}` } })
      complete(turnId, 'completed')
    }
    return notify('item/completed', { threadId, turnId, item: { id: 'c1', type: 'agentMessage', text: 'Listening' } })
  }
  if (text.startsWith('question')) {
    steered = input => {
      notify('item/completed', { threadId, item: { id: 'i3', type: 'agentMessage', text: `Received: ${input}` } })
      complete(turnId, 'completed')
    }
    notify('item/completed', {
      threadId, turnId,
      item: { id: 'q1', type: 'agentMessage', text: 'Which colour?', delivery: 'async', questions: [{ title: 'Which colour?', options: ['Red', 'Blue'] }] }
    })
    return
  }
  approvalHandler = decision => {
    if (decision === 'accept') fix()
    if (text.startsWith('check')) {
      notify('item/completed', { threadId, item: { id: 'i5', type: 'commandExecution', command: 'node --test', exitCode: 0, status: 'completed', aggregatedOutput: 'printed by the command' } })
    }
    notify('item/completed', { threadId, item: { id: 'i2', type: 'agentMessage', text: `Decision was ${decision}` } })
    complete(turnId, 'completed')
  }
  // File change requests in the real codex app-server FileChangeRequestApprovalParams shape (no cwd field).
  if (text.startsWith('scope file ')) {
    const mode = text.slice(11).split(/\s/)[0]
    const link = (name, target) => {
      const full = join(cwd, name)
      try { unlinkSync(full) } catch {}
      symlinkSync(target, full)
      return full
    }
    const changes = mode === 'rel' ? [{ path: 'sum.mjs', kind: { type: 'update' }, diff: '' }]
      : mode === 'outside' ? [{ path: '../outside.txt', kind: { type: 'update' }, diff: '' }]
        : mode === 'symlink' ? [{ path: link('codex-escape.txt', '/etc/hosts'), kind: { type: 'update' }, diff: '' }]
          : mode === 'dangling' ? [{ path: link('codex-dangling.txt', join(dirname(cwd), 'nonexistent-outside.txt')), kind: { type: 'update' }, diff: '' }]
            : mode === 'move-outside' ? [{ path: join(cwd, 'sum.mjs'), kind: { type: 'update', move_path: '../outside.txt' }, diff: '' }]
              : [{ path: join(cwd, 'sum.mjs'), kind: { type: 'update' }, diff: '' }]
    notify('item/started', { threadId, turnId, item: { id: 'f1', type: 'fileChange', status: 'inProgress', changes } })
    return send({ id: 900 + turnCount, method: 'item/fileChange/requestApproval',
      params: { threadId, turnId, itemId: 'f1', reason: null, startedAtMs: Date.now(), ...(mode === 'grantroot' ? { grantRoot: dirname(cwd) } : {}) } })
  }
  send({ id: 900 + turnCount, method: 'item/commandExecution/requestApproval',
    params: { threadId, turnId, itemId: 'i1', command: text.startsWith('scope missing') ? null : text.startsWith('scope npm') ? "/bin/zsh -lc 'npm test'" : text.startsWith('install') ? 'brew install gh' : 'node --test', cwd, reason: 'Run the tests' } })
}

createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line)
  if (!method) {
    if (result?.decision) approvalHandler?.(result.decision)
    approvalHandler = null
    return
  }
  if (method === 'initialize') send({ id, result: {} })
  else if (method === 'account/read') send({ id, result: { account: { type: process.argv.includes('-c') ? 'chatgpt' : 'apiKey' } } })
  else if (method === 'skills/list') send({ id, result: { data: [{ cwd: params.cwds?.[0], errors: [], skills: [
    { name: 'fake:docs', description: 'Read documents', path: '/nowhere/docs/SKILL.md', enabled: true, scope: 'user' },
    { name: 'fake:off', description: 'Switched off', path: '/nowhere/off/SKILL.md', enabled: false, scope: 'user' }] }] } })
  else if (method === 'model/list') send({ id, result: { data: [{ id: 'gpt-5.4', isDefault: true }, { id: 'gpt-5.4-mini' }] } })
  else if (method === 'thread/start' || method === 'thread/resume') {
    if (process.env.ROLE_LOG) appendFileSync(process.env.ROLE_LOG, JSON.stringify({ method, system: params.developerInstructions }) + '\n')
    cwd = params.cwd
    received = { model: params.model ?? null, approvalPolicy: params.approvalPolicy ?? null, sandbox: params.sandbox ?? null }
    const effectiveSandbox = process.env.NIGHTSHIFT_FAKE_CODEX_SANDBOX || params.sandbox || 'workspace-write'
    send({
      id,
      result: {
        thread: { id: threadId },
        model: process.env.NIGHTSHIFT_FAKE_CODEX_MODEL || params.model || 'gpt-5.4',
        approvalPolicy: process.env.NIGHTSHIFT_FAKE_CODEX_POLICY || params.approvalPolicy || 'untrusted',
        sandbox: { type: effectiveSandbox === 'danger-full-access' ? 'dangerFullAccess' : 'workspaceWrite' }
      }
    })
  } else if (method === 'turn/start') {
    turnModel = params.model ?? null
    const turnId = `turn-${++turnCount}`
    send({ id, result: { turn: { id: turnId } } })
    const full = params.input[0].text
    // The concierge is introduced before what was asked of it.
    const skills = params.input.filter(i => i.type === 'skill')
    setTimeout(() => turn(turnId, full.startsWith('You are the concierge') ? full.split('\n\n').at(-1) : full, skills), 20)
  } else if (method === 'turn/steer') {
    send({ id, result: {} })
    steered?.(params.input[0].text)
  } else if (method === 'turn/interrupt') { send({ id, result: {} }); complete(params.turnId, 'interrupted') }
  else if (method === 'command/exec') {
    const child = spawn(params.command[0], params.command.slice(1), { cwd: params.cwd })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.on('close', code => send({ id, result: { exitCode: code ?? 1, stdout, stderr } }))
  } else if (id !== undefined) send({ id, result: {} })
})
process.stdin.on('end', () => process.exit(0))
