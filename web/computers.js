// The computers and the agents on them: the concierge of each one and whoever is working there. Each agent
// can be followed and spoken to.
import * as inbox from './inbox.js'

let ui
const $ = id => document.getElementById(id)
const REMEMBERED = 'nightshift.computer'
const ACTIVE = ['assigned', 'running', 'cancelling', 'waiting']
const CHECK = 'Check that this computer has everything NightShift needs: Node 22 or later, Git with a user name and ' +
  'email, and the coding agents (Codex, Claude Code) installed and signed in. Report free disk space and memory. ' +
  'Offer to install what is missing.'
// What the commands of each task printed, fetched once and kept.
const printed = new Map()
const MODES = [['ask', 'Ask: every command and change'], ['auto', 'Auto: only risky ones'], ['full', 'Full access: never']]
let settingsOpen = false

/** Which agent is the concierge, how each one works in that role, and what no longer needs asking. */
function settings (computer) {
  const { el, act, api, agentName } = ui
  const saved = computer.concierge_settings ?? {}
  const agents = (computer.agents ?? []).filter(a => a.available)
  const save = body => act(() => api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body }))
  const change = (key, id, value) =>
    save({ concierge: { ...saved, [key]: { ...saved[key], [id]: value } } })
  const select = (label, value, options, onchange) => {
    const node = el('select', { 'aria-label': label },
      options.map(([id, text, disabled]) => el('option', { value: id, disabled }, text)))
    node.value = value
    node.addEventListener('change', () => onchange(node.value))
    return node
  }
  const block = el('details', { class: 'settings', open: settingsOpen },
    el('summary', {}, 'Concierge settings'),
    el('label', {}, 'Who is the concierge',
      select('Concierge agent', saved.agent ?? 'codex', agents.map(a => [a.id, agentName(a.id)]),
        agent => save({ concierge: { ...saved, agent } }))),
    agents.map(a => el('fieldset', {},
      el('legend', {}, agentName(a.id)),
      a.models?.length
        ? select(`Model of ${agentName(a.id)}`, saved.models?.[a.id] ?? '',
          [['', 'Default model'], ...a.models.map(m => [m, m])], model => change('models', a.id, model))
        : el('small', {}, 'Its own default model'),
      select(`Mode of ${agentName(a.id)}`, saved.modes?.[a.id] ?? 'ask',
        MODES.map(([id, text]) => [id, text, id === 'full' && !a.fullAccess]), mode => change('modes', a.id, mode)),
      !a.fullAccess && el('small', { class: 'block' }, 'Full access is first allowed on the computer: NightShift app → This computer.'))),
    computer.allow_rules?.length > 0 && el('div', {},
      el('h3', {}, 'Always allowed'),
      el('ul', {}, computer.allow_rules.map(rule => el('li', {},
        el('code', {}, rule.files ? 'file changes' : `${rule.command}${rule.exact ? '' : ' …'}`),
        el('button', { class: 'plain', onclick: () => save({ allowRules: computer.allow_rules.filter(r => r !== rule) }) }, 'Remove'))))),
    el('small', { class: 'block' }, 'A change applies from the next message to an idle concierge.'))
  block.addEventListener('toggle', () => { settingsOpen = block.open })
  return block
}
let device = localStorage.getItem(REMEMBERED)
/** 'concierge', or the id of a task on the chosen computer. */
let chosen = 'concierge'
let fresh = false

export function setup (helpers) { ui = helpers }

/** Show the concierge of one computer. */
export function choose (id) {
  device = id
  chosen = 'concierge'
  fresh = false
  localStorage.setItem(REMEMBERED, id)
}

const post = (path, body) => ui.api(path, { method: 'POST', body, headers: { 'idempotency-key': crypto.randomUUID() } })

// A concierge that finished its answer is waiting for the next message, not "succeeded".
const state = entry => entry.pending_approvals ? 'needs you'
  : entry.status === 'succeeded' && entry.mode === 'concierge' ? 'ready' : entry.status

function deviceRow (d, working) {
  const { el } = ui
  return el('li', { class: d.id === device ? 'selected' : '' },
    el('button', {
      class: 'plain',
      onclick: () => { device = d.id; chosen = 'concierge'; fresh = false; localStorage.setItem(REMEMBERED, device); ui.refresh() }
    }, el('i', { class: `dot ${d.online ? 'succeeded' : ''}` }), d.name),
    el('span', { class: 'badge' }, working ? `${working} working` : d.online ? 'online' : 'offline'))
}

const stop = task => ui.api(`/api/tasks/${task.id}/cancel`, { method: 'POST' })

function agentRow (id, title, note, badge, task) {
  const { el } = ui
  return el('li', { class: chosen === id ? 'selected' : '' },
    el('button', { class: 'plain', onclick: () => { chosen = id; fresh = false; ui.refresh() } },
      el('strong', {}, title), note && el('small', { class: 'block' }, note)),
    badge && el('span', { class: 'badge' }, badge),
    task && ACTIVE.includes(task.status) && task.status !== 'cancelling' &&
      el('button', { class: 'plain danger', onclick: () => ui.act(() => stop(task)) }, 'Stop'))
}

/** What can be done to the whole computer. */
function operations (computer, desk, here) {
  const { el, act, api } = ui
  const active = here.filter(c => ACTIVE.includes(c.status) && c.status !== 'cancelling')
  const select = () => {
    chosen = 'concierge'
    return ui.refresh().then(() => document.querySelector('#computer-talk textarea')?.focus())
  }
  return el('div', { class: 'operations' },
    computer.concierge && !(desk && ACTIVE.includes(desk.status)) && el('button', {
      onclick: () => act(async () => {
        chosen = 'concierge'
        await post(`/api/computers/${computer.id}/concierge`, { text: CHECK })
      })
    }, 'Start concierge'),
    computer.concierge && el('button', { class: 'plain', onclick: select }, 'Write to concierge'),
    active.length > 0 && el('button', {
      class: 'plain danger',
      onclick: () => act(() => Promise.all(active.map(stop)))
    }, 'Stop all agents'),
    el('button', {
      class: 'plain',
      onclick: () => act(() => api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body: { paused: !computer.paused } }))
    }, computer.paused ? 'Resume computer' : 'Pause computer'))
}

/** Add what the commands printed since the last look. */
async function outputsOf (task) {
  const known = printed.get(task.id) ?? { after: 0, bySeq: new Map() }
  printed.set(task.id, known)
  for (let more = true; more;) {
    const page = await ui.api(`/api/tasks/${task.id}/output?after=${known.after}`)
    for (const { seq, output } of page.outputs) {
      known.bySeq.set(seq, output)
      known.after = seq
    }
    more = page.more && page.outputs.length > 0
  }
  return known.bySeq
}

/** Everything that was said and done, as it would read in a terminal. */
function transcript (task, outputs) {
  const { el, agentName } = ui
  const lines = []
  const add = (kind, text, output) => text && lines.push(el('div', { class: `step ${kind}` },
    el('span', {}, text), output && el('pre', {}, output)))
  const instructions = [{ body: task.instruction, after_generation: 0 }, ...task.messages]
  for (const [i, instruction] of instructions.entries()) {
    add('mine', `› ${instruction.body}`)
    const until = instructions[i + 1]?.after_generation ?? Infinity
    for (const attempt of task.attempts.filter(a => a.generation > instruction.after_generation && a.generation <= until)) {
      add('who', `── ${agentName(attempt.agent)}, ${new Date(attempt.created_at).toLocaleString()} ──`)
      for (const { seq, body } of task.events.filter(e => e.body.attempt === attempt.id)) {
        const d = body.data ?? {}
        const output = outputs.get(Number(seq))
        if (body.kind === 'progress') {
          const mark = d.type === 'command' ? '$ ' : d.type === 'file_change' ? '± ' : d.type === 'tool' ? '⚙ ' : ''
          add(d.type, `${mark}${d.text}${d.status === 'failed' ? '  (failed)' : ''}`, output)
        } else if (body.kind === 'said') add('mine', `› ${d.text}`)
        else if (body.kind === 'test_started') add('command', `$ ${d.command}`)
        else if (body.kind === 'test_finished') add('who', `The check exited with code ${d.exitCode}`)
        else if (body.kind === 'approval_requested') {
          const asked = task.approvals.find(a => a.question === d.question)
          if (asked?.kind === 'question') {
            add('asks', `? ${asked.detail.questions.map(q => q.question).join('\n? ')}`)
            if (asked.answers) add('mine', `› ${Object.values(asked.answers).join('\n› ')}`)
          } else if (asked) {
            add('asks', `? Permission to ${asked.kind === 'command' ? `run: ${asked.detail.command}` : 'change files'}` +
              (asked.detail.byRule ? ' — allowed by your rule'
                : asked.decision ? ` — ${asked.decision === 'accept' ? 'allowed' : 'declined'}` : ' — waiting for you'))
          }
        }
      }
      if (attempt.result && attempt.result.status !== 'succeeded') add('asks', attempt.result.reason ?? attempt.result.status)
    }
  }
  return lines
}

/** The field under a conversation. What it does depends on whether the agent is working. */
function composer (computer, task) {
  const { el, act, agentName } = ui
  const concierge = chosen === 'concierge'
  const running = task && task.status === 'running' && !fresh
  const ended = task && !ACTIVE.includes(task.status)
  if (!concierge && !task) return null
  if (!concierge && !running && !(ended && ['change', 'investigate'].includes(task.mode))) {
    return el('p', { class: 'hint' }, task.status === 'waiting' ? 'It has not started yet.' : 'This agent has finished.')
  }
  if (concierge && task && !running && !ended && !fresh) {
    return el('div', {},
      el('p', { class: 'hint' }, task.status_reason ?? 'Your message is on its way to the computer.'),
      el('button', { class: 'plain danger', onclick: () => act(() => stop(task)) }, 'Stop'))
  }

  const input = el('textarea', {
    rows: 3, maxlength: 20000, required: true, 'data-keep': `say.${computer.id}.${chosen}`,
    'aria-label': 'Message', placeholder: running ? 'Tell it something while it works' : concierge ? 'Ask about this computer, or ask it to do something' : 'Ask for a change to this result'
  })
  const who = computer.concierge_settings?.agent ?? task?.agent ?? 'codex'
  const how = concierge && el('small', {}, `${agentName(who)} · ${computer.concierge_settings?.models?.[who] ?? 'default model'} · ` +
    `${computer.concierge_settings?.modes?.[who] ?? 'ask'}`)
  const send = text => act(async () => {
    if (concierge) {
      await post(`/api/computers/${computer.id}/concierge`, { text, fresh })
      fresh = false
    } else if (running) await post(`/api/tasks/${task.id}/say`, { text })
    else await post(`/api/tasks/${task.id}/follow-ups`, { instruction: text })
    // Cleared only once it was accepted, so that a refused message is not lost.
    if (text === input.value) input.value = ''
  })
  const form = el('form', { class: 'composer' }, input,
    el('div', { class: 'actions' }, el('button', {}, 'Send'),
      concierge && task && ended && !fresh && el('button', { type: 'button', class: 'plain', onclick: () => { fresh = true; ui.refresh() } }, 'New conversation'),
      running && el('button', { type: 'button', class: 'danger', onclick: () => act(() => stop(task)) }, 'Stop agent'), how))
  form.addEventListener('submit', event => {
    event.preventDefault()
    send(input.value)
  })
  return form
}

export async function renderComputers () {
  const { el, api, draw, agentName } = ui
  const { devices, conversations } = ui.overview()
  const paired = devices.filter(d => !d.revoked_at)
  if (!paired.some(d => d.id === device)) device = paired[0]?.id ?? null
  const computer = paired.find(d => d.id === device)
  const here = conversations.filter(c => c.device_id === device)
  const desk = here.find(c => c.mode === 'concierge')
  const tasks = here.filter(c => c.mode !== 'concierge')
  if (chosen !== 'concierge' && !tasks.some(t => t.id === chosen)) chosen = 'concierge'
  const current = chosen === 'concierge' ? desk : tasks.find(t => t.id === chosen)

  draw('computer-list', [paired.map(d => [d.id, d.name, d.online]), device, conversations.map(c => [c.device_id, c.status])], () => {
    $('computer-list').replaceChildren(el('h2', {}, 'Computers'),
      paired.length
        ? el('ul', { class: 'item-list' }, paired.map(d =>
          deviceRow(d, conversations.filter(c => c.device_id === d.id && c.status === 'running').length)))
        : el('p', { class: 'hint' }, 'No computer is paired. Pair one under Tasks.'))
  })
  draw('computer-agents', [device, chosen, computer?.concierge, computer?.paused, computer?.concierge_settings, computer?.allow_rules,
    computer?.agents, desk && state(desk), tasks.map(t => [t.id, state(t)])], () => {
    $('computer-agents').replaceChildren(...(!computer ? [] : [
      el('h2', {}, computer.name),
      operations(computer, desk, here),
      settings(computer),
      el('h2', {}, 'Agents'),
      el('ul', { class: 'item-list' },
        agentRow('concierge', 'Concierge', 'looks after this computer',
          !computer.concierge ? 'unavailable' : desk ? state(desk) : 'ready', desk),
        tasks.map(t => agentRow(t.id, `#${t.number} ${agentName(t.agent)}`, `${t.repository}: ${t.instruction.slice(0, 60)}`, state(t), t)))
    ]))
  })

  const detail = current && !(chosen === 'concierge' && fresh) ? await api(`/api/tasks/${current.id}`) : null
  const outputs = detail ? await outputsOf(detail) : new Map()
  draw('computer-talk', [device, chosen, fresh, computer?.concierge, computer?.paused, computer?.online, computer?.agents, computer?.concierge_settings, detail?.status,
    detail?.events.length, outputs.size, detail?.messages.length, detail?.approvals.map(a => [a.id, a.status])], () => {
    if (!computer) return $('computer-talk').replaceChildren()
    const off = chosen === 'concierge' && !computer.concierge
    const pending = detail?.approvals.filter(a => a.status === 'pending') ?? []
    const before = document.querySelector('#computer-talk .terminal')
    // Someone reading further up is left where they are.
    const from = before && before.dataset.of === String(detail?.id) &&
      before.scrollHeight - before.scrollTop - before.clientHeight > 40 ? before.scrollTop : null
    const log = el('div', { class: 'terminal', 'data-of': String(detail?.id) }, detail ? transcript(detail, outputs) : [])
    $('computer-talk').replaceChildren(...[
      el('h2', {}, chosen === 'concierge' ? `Concierge of ${computer.name}` : `Task #${current.number}: ${agentName(current.agent)}`),
      !computer.online && el('p', { class: 'error' }, 'This computer is offline. Messages wait until it is back.'),
      off && el('p', { class: 'hint' }, 'This computer offers no concierge. NightShift there must be up to date and running, ' +
        'and the concierge not forbidden under This computer.'),
      !off && !detail && el('p', { class: 'hint' }, 'Not started. Press Start concierge, or write to it below.'),
      computer.paused && el('p', { class: 'error' }, 'This computer is paused. Nothing new starts until you resume it.'),
      log,
      pending.map(a => inbox.card(a, agentName(detail.agent), 'computer')),
      !off && composer(computer, current)
    ].flat().filter(Boolean))
    log.scrollTop = from ?? log.scrollHeight
  })
}
