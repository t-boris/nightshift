#!/usr/bin/env node
// Stand-in for `claude -p` with stream-JSON input and output. Behaviour follows words in the instruction.
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'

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
// What the worker asked, so that the answer is looked up under the same words.
let asked = 'Which colour?'
// A manager decides by the words of each request it is told about: (hold), (silent), (escalate), --both, --decline.
function manage (given) {
  const parts = given.split(/(?=A worker asks for your)/).filter(part => part.startsWith('A worker asks for your'))
  if (!parts.length) return false
  const lines = []
  let held = false
  for (const part of parts) {
    const id = /\[#(\S+?)\]/.exec(part)?.[1]
    if (!id) continue
    const question = part.startsWith('A worker asks for your decision')
    // (hold) keeps the manager busy with the request; (silent) answers nothing that decides it.
    if (part.includes('(hold)')) held = true
    else if (part.includes('(silent)')) continue
    else if (part.includes('--both')) lines.push(`ACCEPT [#${id}]`, `DECLINE [#${id}]: or maybe not`)
    else if (part.includes('(escalate)') || part.includes('deploy')) lines.push(`ESCALATE [#${id}]: this is the owner's choice`)
    else if (question) lines.push(`ANSWER [#${id}] q1: Green, said the manager`)
    else if (part.includes('--decline')) lines.push(`DECLINE [#${id}]: not needed for this work`)
    else lines.push(`ACCEPT [#${id}]`)
  }
  say(lines.length ? `I know these.\n${lines.join('\n')}` : held ? 'Thinking about it' : 'I will look into it and come back')
  return held ? 'hold' : true
}

createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line)
  if (message.type === 'control_request') {
    send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: {} } })
    if (message.request.subtype === 'interrupt') result('error_during_execution', 'Interrupted')
  } else if (message.type === 'control_response' && message.response.request_id === 'ask') {
    const given = message.response.response.updatedInput?.answers
    say(`Received: ${given ? given[asked] : 'nothing'}`)
    result('success', 'ok')
  } else if (message.type === 'control_response') {
    const allowed = message.response.response.behavior === 'allow'
    if (allowed) writeFileSync(marker ? 'executed.marker' : 'sum.mjs', 'export const sum = (a, b) => a + b\n')
    send({ type: 'assistant', message: { content: [{ type: 'text', text: allowed ? 'Done' : 'Declined' }] } })
    result('success', 'ok')
  } else if (message.type === 'user') {
    const given = message.message.content
    send({ type: 'user', isReplay: true, message: message.message })
    if (listening && given.startsWith('A worker asks for your')) {
      const decided = manage(given)
      if (decided) return decided === 'hold' ? undefined : result('success', 'ok')
    }
    if (listening) {
      say(`Heard: ${given}`)
      return result('success', 'ok')
    }
    // The concierge is introduced before what was asked of it.
    const introduced = given.startsWith('You are the concierge') || given.startsWith('You are the manager') || given.startsWith('You are the assistant of a call')
    const text = introduced ? given.split('\n\n').at(-1) : given

    const arg = flag => {
      const prefixed = process.argv.find(a => a.startsWith(flag + '='))
      if (prefixed !== undefined) return prefixed.slice(flag.length + 1)
      const i = process.argv.indexOf(flag)
      return i > 0 ? process.argv[i + 1] : null
    }
    // The role text arrives in a private file; a prompt on the command line is reported so tests can refuse it.
    const promptFile = arg('--append-system-prompt-file')
    const promptStat = promptFile && existsSync(promptFile) ? statSync(promptFile) : null
    if (process.env.ROLE_LOG) appendFileSync(process.env.ROLE_LOG, JSON.stringify({
      system: promptStat ? readFileSync(promptFile, 'utf8') : arg('--append-system-prompt'),
      argvPrompt: arg('--append-system-prompt') !== null,
      ...(promptFile ? { systemFile: promptFile, systemFileMode: promptStat ? promptStat.mode & 0o777 : null } : {}),
      resume: arg('--resume'), given
    }) + '\n')
    const initModel = /\[init-model:(\S+)\](?=\s|$)/.exec(text)?.[1] ?? arg('--model')
    const initMode = /\[init-mode:(\S+)\](?=\s|$)/.exec(text)?.[1] ?? arg('--permission-mode')
    const pluginDir = arg('--plugin-dir')
    const initSkills = pluginDir && existsSync(join(pluginDir, 'skills'))
      ? readdirSync(join(pluginDir, 'skills')).sort().map(name => `nightshift-skills:${name}`)
      : []
    send({
      type: 'system', subtype: 'init', session_id: session,
      ...(initModel ? { model: initModel } : {}),
      ...(initMode ? { permissionMode: initMode } : {}),
      skills: initSkills
    })
    if (text.startsWith('limit claude')) {
      send({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } })
      return result('error_during_execution', 'Claude plan limit reached')
    }
    // A manager ends its turn at once, as a real one does, and is woken by each request of its workers.
    if (text.startsWith('You are now the manager')) {
      say(`Managing in ${process.cwd()}`)
      return result('success', 'ok')
    }
    if (text.startsWith('Show the formatted project status')) {
      if (!text.includes('Keep replies to the owner concise')) return result('error_during_execution', 'Missing reply guidance')
      send({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'check', name: 'Bash', input: { command: 'git status --short' } }] } })
      send({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'check', content: 'Clean checkout' }] } })
      const reply = '## Project status\n\n**Ready** to work.\n\n- Run `npm test`.\n- Read the [guide](https://example.test/).\n' +
        '\n[Local file](file:///example.md) and <b>literal HTML</b>.'
      say(reply)
      return result('success', reply)
    }
    // A request that reaches a manager that is not listening yet: it decides and ends its turn.
    if (text.startsWith('A worker asks for your')) {
      const decided = manage(text)
      if (decided) return decided === 'hold' ? undefined : result('success', 'ok')
    }
    // The assistant of a call: it says where it works, notes what it hears, makes a page when asked, and writes the summary.
    if (text.startsWith('You are the assistant of this call')) {
      say(`Ready in ${process.cwd()}`)
      return result('success', 'ok')
    }
    if (text.startsWith('Heard in the call')) {
      say(`Noted: ${text.split('\n').slice(1).join(' | ')}`)
      return result('success', 'ok')
    }
    if (text.startsWith('The call has ended')) {
      const [name] = /summary\.html/.exec(text) ?? ['summary.html']
      writeFileSync(name, `<h1>Summary</h1><p>${text.split('\n\n').slice(1).join(' ').replaceAll('\n', ' ')}</p><script>document.title = 'done'</script>`)
      say('The summary is ready')
      return result('success', 'ok')
    }
    // `page name.html <html>` writes a page into the folder of the call.
    if (text.startsWith('page ')) {
      const [, name, html] = /^page (\S+) (.*)$/s.exec(text)
      writeFileSync(name, html)
      say(`Wrote ${name}`)
      return result('success', 'ok')
    }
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
      : text.startsWith('[review-md]') ? 'It adds now.\n**VERDICT: approve**'
        : text.startsWith('[review-conflict]') ? 'Needs work.\nVERDICT: changes\nOn reflection it is fine.\nVERDICT: approve'
          : text.startsWith('[review-dup]') ? 'VERDICT: approve\nIt adds now.\nVERDICT: approve'
            : text.startsWith('[review]') ? 'It adds now.\nVERDICT: approve' : null
    if (answer) {
      say(answer)
      return result('success', answer)
    }
    if (text.startsWith('question')) {
      // `question (escalate)` asks a question a manager passes on, and so on.
      const suffix = /\((escalate|silent|hold)\)/.exec(text)?.[0]
      asked = suffix ? `Which colour? ${suffix}` : 'Which colour?'
      return send({ type: 'control_request', request_id: 'ask', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion',
        input: { questions: [{ question: asked, header: 'Colour', options: [{ label: 'Red', description: '' }] }] } } })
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
    // Ends in an error, as a refused or broken session does.
    if (text.startsWith('break session')) return result('error_during_execution', 'Broken on purpose')
    // Waits to be interrupted.
    if (text.startsWith('slow') || text.startsWith('Count')) return
    marker = text.includes('executed.marker')
    // `run: <command>` names the command the agent asks to run.
    if (text.startsWith('scope edit-symlink')) {
      const full = join(process.cwd(), 'claude-escape.txt')
      try { unlinkSync(full) } catch {}
      symlinkSync('/etc/hosts', full)
      return send({ type: 'control_request', request_id: 'q1',
        request: { subtype: 'can_use_tool', tool_name: 'Edit', input: { file_path: full } } })
    }
    if (text.startsWith('scope tool ')) {
      const toolName = text.slice(11).split(/\s/)[0]
      const input = toolName === 'WebFetch' ? { url: 'https://example.test' } : { file_path: 'sum.mjs' }
      return send({ type: 'control_request', request_id: 'q1',
        request: { subtype: 'can_use_tool', tool_name: toolName, input } })
    }
    if (text.startsWith('scope edit')) return send({ type: 'control_request', request_id: 'q1',
      request: { subtype: 'can_use_tool', tool_name: 'Edit', input: { file_path: text.slice(11).split('\n')[0] } } })
    const command = text.startsWith('scope missing') ? undefined : /run: (.+)$/m.exec(text)?.[1] ?? 'node --test'
    const ask = () => send({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command } } })
    // `[after:<file>]` holds the request until that file exists, so a test can act between the start and the request.
    const gate = /\[after:(\S+)\]/.exec(text)?.[1]
    if (!gate) return ask()
    const timer = setInterval(() => {
      if (!existsSync(gate)) return
      clearInterval(timer)
      ask()
    }, 50)
  }
})
process.stdin.on('end', () => process.exit(0))
