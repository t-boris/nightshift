// The computers and the agents on them: the concierge of each one and whoever is working there. Each agent
// can be followed and spoken to.
import * as inbox from './inbox.js'

let ui
const $ = id => document.getElementById(id)
const REMEMBERED = 'nightshift.computer'
const ACTIVE = ['assigned', 'running', 'cancelling', 'waiting']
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

function agentRow (id, title, note, badge) {
  const { el } = ui
  return el('li', { class: chosen === id ? 'selected' : '' },
    el('button', { class: 'plain', onclick: () => { chosen = id; fresh = false; ui.refresh() } },
      el('strong', {}, title), note && el('small', { class: 'block' }, note)),
    badge && el('span', { class: 'badge' }, badge))
}

/** What was said and done, oldest first. */
function transcript (task) {
  const { el, agentName } = ui
  const lines = []
  const add = (who, text, kind) => text && lines.push(el('li', { class: kind }, el('small', {}, who), el('p', {}, text)))
  const instructions = [{ body: task.instruction, after_generation: 0 }, ...task.messages]
  for (const [i, instruction] of instructions.entries()) {
    add('You', instruction.body, 'mine')
    const until = instructions[i + 1]?.after_generation ?? Infinity
    for (const attempt of task.attempts.filter(a => a.generation > instruction.after_generation && a.generation <= until)) {
      for (const { body } of task.events.filter(e => e.body.attempt === attempt.id)) {
        const d = body.data ?? {}
        const who = agentName(attempt.agent)
        if (body.kind === 'progress' && d.type === 'message') add(who, d.text, 'theirs')
        else if (body.kind === 'progress') add(who, d.type === 'command' ? `$ ${d.text}` : d.type === 'file_change' ? `Changed ${d.text}` : d.text, 'did')
        else if (body.kind === 'said') add('You', d.text, 'mine')
        else if (body.kind === 'approval_requested') {
          const asked = task.approvals.find(a => a.question === d.question)
          if (asked?.kind === 'question') {
            add(who, asked.detail.questions.map(q => q.question).join('\n'), 'theirs')
            if (asked.answers) add('You', Object.values(asked.answers).join('\n'), 'mine')
          } else if (asked) {
            add(who, `Asked to ${asked.kind === 'command' ? `run: ${asked.detail.command}` : 'change files'}` +
              (asked.decision ? ` (${asked.decision === 'accept' ? 'allowed' : 'declined'})` : ''), 'did')
          }
        }
      }
      if (attempt.result && attempt.result.status !== 'succeeded') add('NightShift', attempt.result.reason ?? attempt.result.status, 'did')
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
  if (concierge && task && !running && !ended && !fresh) return el('p', { class: 'hint' }, 'Your message is on its way to the computer.')

  const input = el('textarea', {
    rows: 3, maxlength: 20000, required: true, 'data-keep': `say.${computer.id}.${chosen}`,
    'aria-label': 'Message', placeholder: running ? 'Tell it something while it works' : concierge ? 'Ask about this computer, or ask it to do something' : 'Ask for a change to this result'
  })
  const starting = concierge && !running
  const agents = (computer.agents ?? []).filter(a => a.available)
  const agent = starting && el('select', { 'aria-label': 'Agent', 'data-keep': `agent.${computer.id}` }, agents.map(a => el('option', { value: a.id }, agentName(a.id))))
  if (agent && task) agent.value = fresh ? agents[0]?.id : task.agent
  const model = starting && el('input', { 'aria-label': 'Model', placeholder: 'model (optional)', maxlength: 80, 'data-keep': `model.${computer.id}` })
  const send = text => act(async () => {
    if (concierge) {
      await post(`/api/computers/${computer.id}/concierge`,
        { text, agent: agent ? agent.value : undefined, model: model?.value || undefined, fresh })
      fresh = false
    } else if (running) await post(`/api/tasks/${task.id}/say`, { text })
    else await post(`/api/tasks/${task.id}/follow-ups`, { instruction: text })
    // Cleared only once it was accepted, so that a refused message is not lost.
    if (text === input.value) input.value = ''
  })
  const form = el('form', { class: 'composer' }, input,
    el('div', { class: 'actions' }, agent, model, el('button', {}, 'Send'),
      starting && el('button', {
        type: 'button', class: 'plain',
        onclick: () => send('Check that this computer has everything NightShift needs: Node 22 or later, Git with a user name and ' +
          'email, and the coding agents (Codex, Claude Code) installed and signed in. Report free disk space and memory. ' +
          'Offer to install what is missing, and do it only after I agree.')
      }, 'Check this computer'),
      concierge && task && ended && !fresh && el('button', { type: 'button', class: 'plain', onclick: () => { fresh = true; ui.refresh() } }, 'New conversation'),
      running && el('button', { type: 'button', class: 'danger', onclick: () => act(() => post(`/api/tasks/${task.id}/cancel`)) }, 'Stop')))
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
  draw('computer-agents', [device, chosen, computer?.concierge, desk && state(desk), tasks.map(t => [t.id, state(t)])], () => {
    $('computer-agents').replaceChildren(...(!computer ? [] : [
      el('h2', {}, `Agents on ${computer.name}`),
      el('ul', { class: 'item-list' },
        agentRow('concierge', 'Concierge', 'looks after this computer', !computer.concierge ? 'off' : desk ? state(desk) : 'ready'),
        tasks.map(t => agentRow(t.id, `#${t.number} ${agentName(t.agent)}`, `${t.repository}: ${t.instruction.slice(0, 60)}`, state(t))))
    ]))
  })

  const detail = current && !(chosen === 'concierge' && fresh) ? await api(`/api/tasks/${current.id}`) : null
  draw('computer-talk', [device, chosen, fresh, computer?.concierge, computer?.online, computer?.agents, detail?.status,
    detail?.events.length, detail?.messages.length, detail?.approvals.map(a => [a.id, a.status])], () => {
    if (!computer) return $('computer-talk').replaceChildren()
    const off = chosen === 'concierge' && !computer.concierge
    const pending = detail?.approvals.filter(a => a.status === 'pending') ?? []
    const log = el('ol', { class: 'chat' }, detail ? transcript(detail) : [])
    $('computer-talk').replaceChildren(...[
      el('h2', {}, chosen === 'concierge' ? `Concierge of ${computer.name}` : `Task #${current.number}: ${agentName(current.agent)}`),
      !computer.online && el('p', { class: 'error' }, 'This computer is offline. Messages wait until it is back.'),
      off && el('p', { class: 'hint' }, 'The concierge is off. In the NightShift app on that computer, open This computer and allow it.'),
      !off && !detail && el('p', { class: 'hint' }, 'Nothing has been said yet.'),
      log,
      pending.map(a => inbox.card(a, agentName(detail.agent), 'computer')),
      !off && composer(computer, current)
    ].flat().filter(Boolean))
    log.scrollTop = log.scrollHeight
  })
}
