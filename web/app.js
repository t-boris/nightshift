// Cockpit (F55): one screen to launch, answer approvals, cancel and inspect. State lives in the service.
import * as discovery from './discovery.js'
import * as flow from './flow.js'
import * as spend from './spend.js'
import * as computers from './computers.js'
import * as health from './health.js'
import * as inbox from './inbox.js'
import * as projects from './projects.js'
import * as work from './work.js'
import * as workspace from './workspace.js'
import { setupAppearance } from './appearance.js'
import { icon } from './icons.js'

const $ = id => document.getElementById(id)
const DRAFT = 'nightshift.draft'
const POLL_MS = 1500
const ACTIVE = ['waiting', 'assigned', 'running']
const TABS = 'nightshift.tabs'
const MAX_TABS = 8
const PROJECT = 'nightshift.project'
const FACET = 'nightshift.facet'
let selected = location.hash.slice(1) || null
let overview = null
let timer = null
// With a project open the page opens in its workspace.
let view = localStorage.getItem('nightshift.project') ? 'projects' : 'work'
let pairRequest = null
// The project that is open in its workspace, or '' (Projects then shows the list). Remembered in this browser. Every
// other screen is about the whole account, whatever this is.
let project = localStorage.getItem(PROJECT) ?? ''
// The section of the chosen project that is open in its workspace.
let facet = workspace.isFacet(localStorage.getItem(FACET)) ? localStorage.getItem(FACET) : 'overview'
const rendered = {}

// Values that arrive in the address are read once and removed, so they are not kept in history.
const query = new URLSearchParams(location.search)
let arrived = query.get('pair')
const arrivedError = query.get('error')
if (location.search) history.replaceState(null, '', location.pathname + location.hash)
if (arrived) sessionStorage.setItem('nightshift.pair', arrived)
arrived = sessionStorage.getItem('nightshift.pair')

/** Build an element. Text is always inserted as text, never as markup. */
function el (tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'onclick') node.addEventListener('click', value)
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value)
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false))
  return node
}

async function api (path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || `Request failed (${response.status})`), { status: response.status })
  return result
}

/** Redraw a region only when its data changed, so selection, scrolling and open details survive polling. */
function draw (key, data, build) {
  const signature = JSON.stringify(data)
  if (rendered[key] === signature) return
  // What the owner is typing survives a redraw.
  const kept = [...document.querySelectorAll('[data-keep]')]
    .map(node => ({ name: node.dataset.keep, value: node.value, focused: node === document.activeElement }))
  // A control marked `data-focus` that was in focus is in focus again when its redraw is done.
  const held = document.activeElement?.dataset?.focus
  build()
  if (held) document.querySelector(`[data-focus="${CSS.escape(held)}"]`)?.focus()
  for (const { name, value, focused } of kept) {
    const node = document.querySelector(`[data-keep="${CSS.escape(name)}"]`)
    if (!node || !value) continue
    node.value = value
    // Whatever sizes itself to its text does so again.
    node.dispatchEvent(new Event('input'))
    if (focused) node.focus()
  }
  // Remembered only after it succeeded, so that a failed redraw is tried again.
  rendered[key] = signature
}

/**
 * What the service said, narrowed to the project that is open in its workspace, and whole everywhere else. Every
 * repository stays reachable as \`everything\`.
 */
function narrow (result) {
  if (project && !result.projects.some(p => p.id === project)) project = ''
  const inside = view === 'projects' ? project : ''
  const repositories = result.repositories.filter(r => !inside || r.project_id === inside)
  const ids = new Set(repositories.map(r => r.id))
  const within = list => inside ? list.filter(entry => ids.has(entry.repository_id)) : list
  // `allActive` and `allTasks` are kept whole, so that the list of projects can say what each one is doing.
  return { ...result, everything: result.repositories, repositories, tasks: within(result.tasks), active: within(result.active),
    allActive: result.active, allTasks: result.tasks, project: inside, within }
}

/** The screen on show. A project's workspace borrows the screens of some of its sections. */
const screen = () => view === 'projects' && project ? workspace.BORROWED[facet] ?? 'projects' : view

/** The colour of the project that is open tints its workspace. */
function renderProjectColor () {
  const color = overview.projects.find(p => p.id === overview.project)?.color
  if (color) document.documentElement.style.setProperty('--project', color)
  else document.documentElement.style.removeProperty('--project')
}

/** Open a project's workspace (at the section `next`), or with no id the list of projects. */
function chooseProject (id, next) {
  project = id
  localStorage.setItem(PROJECT, id)
  view = 'projects'
  if (next && id) {
    facet = next
    localStorage.setItem(FACET, next)
  }
  // Lists built for the earlier project are rebuilt, and nothing of it stays selected.
  for (const key of Object.keys(rendered)) delete rendered[key]
  work.reset()
  flow.reset()
  workspace.reset()
  discovery.reset()
  refresh()
}

function setFacet (next) {
  facet = next
  localStorage.setItem(FACET, next)
  for (const key of Object.keys(rendered)) delete rendered[key]
  refresh()
}

function show (signedIn) {
  const here = screen()
  $('login').hidden = signedIn
  $('app').hidden = !signedIn || here !== 'work'
  $('account').hidden = !signedIn || view !== 'account'
  $('pair-approval').hidden = !signedIn || view !== 'pair'
  $('sign-out').hidden = !signedIn
  $('open-account').hidden = !signedIn
  $('items').hidden = !signedIn || here !== 'items'
  $('usage').hidden = !signedIn || here !== 'usage'
  $('views').hidden = !signedIn
  $('open-inbox').hidden = !signedIn
  if (!signedIn) inbox.hide()
  $('project-nav').hidden = !signedIn || !(view === 'projects' && project)
  $('projects').hidden = !signedIn || here !== 'projects'
  $('computers').hidden = !signedIn || here !== 'computers'
  $('flows').hidden = !signedIn || here !== 'flows'
  $('discovery').hidden = !signedIn || here !== 'discovery'
  $('spending').hidden = !signedIn || here !== 'spending'
  $('open-account').setAttribute('aria-pressed', String(view === 'account'))
  $('status-bar').hidden = !signedIn
  for (const button of $('views').querySelectorAll('button')) {
    button.setAttribute('aria-current', button.dataset.view === view ? 'page' : 'false')
  }
}

/** Tasks opened in this browser tab, newest last. Home shows what is running now. */
let tabs = JSON.parse(sessionStorage.getItem(TABS) ?? '[]')

function renderTabs () {
  if (selected && !tabs.includes(selected)) tabs = [...tabs, selected].slice(-MAX_TABS)
  sessionStorage.setItem(TABS, JSON.stringify(tabs))
  // A tab of another project keeps its title.
  const listed = overview.tasks
  const title = id => {
    const task = listed.find(t => t.id === id)
    return task ? `#${task.number} ${task.instruction.slice(0, 28)}` : 'Task'
  }
  const state = id => listed.find(t => t.id === id)?.status ?? ''
  draw('tabs', [selected, tabs.map(id => [id, title(id), state(id)])], () => {
    $('tabs').replaceChildren(
      el('button', { class: 'tab home', role: 'tab', 'aria-selected': String(!selected), title: 'Running now', onclick: () => select(null) },
        icon('house', 12)),
      ...tabs.map(id => el('span', { class: 'tab', role: 'presentation', 'data-selected': String(id === selected) },
        el('button', { role: 'tab', 'aria-selected': String(id === selected), onclick: () => select(id) },
          el('i', { class: `dot ${state(id)}` }), title(id)),
        el('button', { class: 'close', title: 'Close tab', 'aria-label': `Close ${title(id)}`, onclick: () => closeTab(id) }, icon('x', 10)))))
  })
  $('now').hidden = Boolean(selected)
  $('detail').hidden = !selected
}

function closeTab (id) {
  tabs = tabs.filter(t => t !== id)
  if (id === selected) select(tabs.at(-1) ?? null)
  else { sessionStorage.setItem(TABS, JSON.stringify(tabs)); renderTabs() }
}

function renderStatus () {
  const paired = overview.devices.filter(d => !d.revoked_at)
  const online = paired.filter(d => d.online).length
  $('status-computers').textContent = paired.length ? `${online} of ${paired.length} computers online` : 'No computer paired'
  const waiting = overview.active.filter(a => a.approvals.some(p => !p.routed_to)).length
  $('status-agents').hidden = !overview.active.length
  $('status-agents').textContent = waiting
    ? `${waiting} waiting for your decision`
    : `${overview.active.length} agent${overview.active.length === 1 ? '' : 's'} working`
  $('status-agents').dataset.waiting = String(Boolean(waiting))
}

function pageError (text) {
  $('page-error').hidden = !text
  $('page-error').textContent = text ?? ''
}

async function refresh () {
  clearTimeout(timer)
  try {
    overview = narrow(await api('/api/overview'))
    if (arrived && view !== 'pair') await showPairing(arrived)
    show(true)
    renderProjectColor()
    renderOverview()
    const here = screen()
    if (here === 'computers') await computers.renderComputers()
    if (view === 'projects') await workspace.render()
    if (here === 'items') await work.renderItems()
    if (here === 'usage') await work.renderUsage()
    if (here === 'flows') await flow.renderFlows()
    if (here === 'discovery') await discovery.renderDiscovery()
    if (here === 'spending') await spend.renderSpending()
    if (here === 'work' && selected) {
      const [task, { items }] = await Promise.all([api(`/api/tasks/${selected}`), api('/api/items')])
      renderTask(task, items)
    }
    // Last, so that it knows what the view already shows.
    await inbox.render()
    $('connection').textContent = ''
  } catch (error) {
    if (error.status === 401) return showLogin()
    if (!error.status) console.error(`${error.name}: ${error.message}\n${error.stack}`)
    // Keep the last confirmed view and say that it may be stale.
    $('connection').textContent = error.status === 404 ? error.message : 'Service unreachable. Showing the last saved view'
    if (error.status === 404) {
      tabs = tabs.filter(t => t !== selected)
      selected = null
    }
  }
  timer = setTimeout(refresh, POLL_MS)
}

const AGENT_NAMES = { codex: 'Codex', claude: 'Claude Code', copilot: 'GitHub Copilot', antigravity: 'Antigravity', cline: 'Cline' }
const agentName = id => AGENT_NAMES[id] ?? id ?? 'The agent'

/** The agents of the computer that holds the chosen folder, with why one cannot be used there. */
function agentChoices (repositoryId) {
  const repository = overview.repositories.find(r => r.id === repositoryId)
  const agents = overview.devices.find(d => d.id === repository?.device_id)?.agents ?? []
  return agents.filter(a => a.found).map(a => ({
    ...a,
    blocked: !a.available
      ? a.reason
      : repository.destinations.includes(a.destination) ? null : `the folder does not permit "${a.destination}"`
  }))
}

function renderAgents () {
  const choices = agentChoices($('repository').value)
  draw('agents', [$('repository').value, choices], () => {
    const current = $('agent').value
    $('agent').replaceChildren(...(choices.length ? choices : [{ id: 'codex', name: 'Codex' }]).map(a =>
      el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
    const usable = choices.find(a => !a.blocked)?.id
    $('agent').value = choices.some(a => a.id === current) ? current : usable ?? $('agent').options[0]?.value
    agentNote()
  })
}

function agentNote () {
  const chosen = agentChoices($('repository').value).find(a => a.id === $('agent').value)
  const text = chosen && (chosen.blocked
    ? `${chosen.name} cannot start here: ${chosen.blocked}. A task stays queued until that changes.`
    : `${chosen.name} sends project material to ${chosen.destination}.${chosen.limited ? ` ${chosen.limited}.` : ''}`)
  $('agent-note').hidden = !text
  $('agent-note').textContent = text ?? ''
}

/** What the agent is doing, from the last step the computer confirmed. */
function stepLabel (item) {
  if (item.status === 'cancelling') return 'Stopping'
  if (item.approvals.some(a => !a.routed_to)) return 'Waiting for your decision'
  if (item.approvals.length) return 'Asked the project manager'
  return {
    started: 'Preparing the worktree',
    turn_started: `${agentName(item.agent)} is working`,
    approval_requested: `${agentName(item.agent)} is working`,
    approval_resolved: `${agentName(item.agent)} is working`,
    test_started: 'Running the test command',
    test_finished: 'Saving the result'
  }[item.step] ?? 'Waiting for the computer to start'
}

function outputLine (output) {
  if (!output?.text) return null
  const raw = String(output.text)
  const text = output.type === 'command' ? `$ ${raw}` : output.type === 'file_change' ? `Changed ${raw}` : raw
  return el('pre', { class: 'last-output' }, text.length > 600 ? `${text.slice(0, 600)}…` : text)
}

/** One card per running agent: step, last output, open question and a stop action. */
function activityCard (item) {
  return el('div', { class: 'activity' },
    el('div', { class: 'activity-head' },
      el('button', { class: 'plain', onclick: () => select(item.id) }, `#${item.number} ${item.instruction.slice(0, 80)}`),
      el('span', { class: `badge ${item.approvals.some(a => !a.routed_to) ? 'waiting' : item.status}` }, stepLabel(item))),
    el('small', {}, `${agentName(item.agent)} on ${item.device} · ${item.repository}${item.branch ? ` · ${item.branch}` : ''} · started ${new Date(item.started_at).toLocaleTimeString()}`),
    outputLine(item.output),
    ...item.approvals.map(a => inbox.card(a, agentName(item.agent), 'now')),
    item.status !== 'cancelling' && el('div', { class: 'actions' },
      el('button', { class: 'danger', onclick: () => act(() => api(`/api/tasks/${item.id}/cancel`, { method: 'POST' })) }, 'Stop')))
}

function renderOverview () {
  const { devices, repositories, tasks, active } = overview
  const paired = devices.filter(d => !d.revoked_at)
  draw('now', active, () => {
    $('now').replaceChildren(
      el('h2', {}, 'Running now'),
      ...(active.length ? active.map(activityCard) : [el('p', { class: 'hint' }, 'No agent is working.')]))
  })
  draw('devices', [paired, repositories], () => {
    // A computer's folders are listed whatever project is chosen.
    const folders = overview.everything
    $('devices').replaceChildren(...(paired.length
      ? paired.map(device => el('div', { class: 'device' },
          el('strong', {}, device.name),
          el('span', { class: `badge ${device.online ? 'succeeded' : 'waiting'}` }, device.online ? 'online' : 'offline'),
          device.online && !device.accepting && el('span', { class: 'badge waiting' }, 'paused'),
          el('small', {}, `${device.platform}${device.online && device.transport === 'https' ? ' · HTTPS requests' : ''} · ${device.load} of ${device.slots} slots busy` +
            (device.hours_from ? ` · works ${device.hours_from.slice(0, 5)}–${device.hours_to.slice(0, 5)} ${device.hours_zone}` : '')),
          el('small', {}, `Repositories: ${folders.filter(r => r.device_id === device.id).map(r => r.name).join(', ') || 'none'}`),
          device.paused && el('span', { class: 'badge waiting' }, 'paused here'),
          el('button', { class: 'plain danger', onclick: () => revoke(device) }, 'Revoke'),
          device.agents && el('details', {}, el('summary', {}, `Agents: ${device.agents.filter(a => a.available).length} ready`),
            el('ul', { class: 'agents' }, device.agents.map(a => el('li', {},
              el('strong', {}, a.name), ' ',
              el('span', { class: `badge ${a.available ? 'succeeded' : 'waiting'}` }, a.available ? 'ready' : 'blocked'),
              el('small', {}, a.found
                ? `${a.version ?? 'unknown version'} · sends to ${a.destination}${a.reason ? ` · ${a.reason}` : ''}${a.limited ? ` · ${a.limited}` : ''}`
                : 'not installed'))))),
          limitsForm(device)))
      : [el('p', { class: 'hint' }, 'No computer is paired.')]))
  })

  draw('repositories', repositories, () => {
    const current = $('repository').value
    $('repository').replaceChildren(...repositories.map(r =>
      el('option', { value: r.id }, `${r.name} (${r.default_branch}) on ${r.device} — ${r.path}`)))
    if (repositories.some(r => r.id === current)) $('repository').value = current
    $('no-repositories').hidden = repositories.length > 0
  })
  renderAgents()
  renderTabs()
  renderStatus()

  const listed = found ? overview.within(found) : tasks
  draw('tasks', [listed, selected], () => {
    $('tasks').replaceChildren(...listed.map(t => el('li', { class: t.id === selected ? 'selected' : '' },
      el('button', { class: 'plain', onclick: () => select(t.id) },
        `#${t.number} ${t.instruction.slice(0, 70)}`),
      el('span', { class: `badge ${t.status}` }, t.pending_approvals ? 'needs you' : t.status),
      t.status === 'waiting' && el('small', { class: 'block' }, [t.priority ? ['', 'high priority', 'urgent'][t.priority] : null, t.status_reason].filter(Boolean).join(' · ')))))
  })
}

/** What the owner lets a computer run (F19). It applies before the next assignment. */
function limitsForm (device) {
  const patch = body => api(`/api/devices/${device.id}/limits`, { method: 'PATCH', body })
  const found = (device.agents ?? []).filter(a => a.found)
  const zone = device.hours_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const node = work.form(`limits-${device.id}`, 'Save limits', [
    work.field('Tasks at once', el('input', { name: 'slots', type: 'number', min: 1, max: 8, value: device.slots, required: true })),
    work.field('Work from', el('input', { name: 'from', type: 'time', value: device.hours_from?.slice(0, 5) })),
    work.field(`Work to (${zone}; empty means any time)`, el('input', { name: 'to', type: 'time', value: device.hours_to?.slice(0, 5) })),
    el('fieldset', {}, el('legend', {}, 'Agents allowed here'), found.map(a => el('label', { class: 'check' },
      el('input', { type: 'checkbox', name: `agent-${a.id}`, checked: !device.allowed_agents || device.allowed_agents.includes(a.id) }), ` ${a.name}`)))
  ], values => {
    const chosen = found.filter(a => values[`agent-${a.id}`]).map(a => a.id)
    return patch({
      slots: Number(values.slots),
      hours: values.from && values.to ? { from: values.from, to: values.to, zone } : null,
      allowedAgents: chosen.length === found.length ? null : chosen
    })
  })
  return el('details', { class: 'limits' }, el('summary', {}, 'Limits'),
    el('button', { class: 'plain', onclick: () => act(() => patch({ paused: !device.paused })) },
      device.paused ? 'Accept new work' : 'Pause new work'),
    node)
}

function select (id) {
  selected = id
  // A task opened from a project's workspace is shown in its Tasks section.
  if (id && view === 'projects' && project && facet !== 'tasks') { facet = 'tasks'; localStorage.setItem(FACET, facet) }
  if (id) location.hash = id
  else history.replaceState(null, '', location.pathname)
  // Another task must not keep the previous one on screen while it loads.
  $('detail').replaceChildren()
  delete rendered.detail
  refresh()
}

async function act (work) {
  alertLine('')
  try {
    await work()
  } catch (error) {
    alertLine(error.message)
  }
  await refresh()
}

// Outcome of the last action. Polling leaves it in place; only the next action replaces it.
const alertLine = message => { $('notice').textContent = message }

function revoke (device) {
  if (!confirm(`Revoke "${device.name}"? Running work loses its authority.`)) return
  act(() => api(`/api/devices/${device.id}/revoke`, { method: 'POST' }))
}

function waitingNote (task) {
  if (task.status !== 'waiting') return null
  const online = overview.devices.some(d => d.online)
  const paused = overview.devices.some(d => d.online && !d.accepting)
  return el('p', { class: 'note' }, paused
    ? 'Waiting: new work is paused on the computer. Resume it in the NightShift menu.'
    : online
    ? 'Queued. It starts when the executor slot is free.'
    : 'Waiting for the paired computer. Nothing has been sent to any model.')
}

function resend (task) {
  act(async () => {
    const result = await api('/api/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': task.request_key },
      body: {
        repositoryId: task.repository_id, instruction: task.instruction,
        testCommand: task.test_command, baseRef: task.base_ref,
        ...(task.mode === 'investigate' ? { mode: 'investigate' } : {}),
        ...(task.agent === 'codex' ? {} : { agent: task.agent })
      }
    })
    alertLine(result.existing ? 'Same request key: the original task was returned, nothing new was created' : 'Task created')
  })
}

function eventLine ({ kind, body, disposition }) {
  const d = body.data ?? {}
  const text = {
    started: `Worktree created on ${d.branch}`,
    turn_started: 'Agent session started',
    progress: d.type === 'command' ? `Command (exit ${d.exitCode ?? '?'}): ${d.text}`
      : d.type === 'file_change' ? `Changed: ${d.text}` : d.text,
    approval_requested: 'Approval requested',
    approval_resolved: d.applied ? 'Decision delivered to the agent' : 'Decision or question was no longer valid',
    test_started: `Running: ${d.command}`,
    checkpoint: `Checkpoint ${d.commit?.slice(0, 10)}${d.pushed ? d.pushed.ok ? `, pushed to ${d.pushed.remote}` : `, push failed: ${d.pushed.error}` : ''}`,
    test_finished: `Test exited with code ${d.exitCode}`,
    worktree_removed: 'The worktree was removed from the computer. The task branch is kept'
  }[kind] ?? kind
  return el('li', { class: disposition === 'stale' ? 'stale' : '' }, disposition === 'stale' ? `(late) ${text}` : text)
}

function diffView (diff) {
  return el('pre', { class: 'diff' }, diff.split('\n').map(line => el('span', {
    class: line.startsWith('+') && !line.startsWith('+++') ? 'add'
      : line.startsWith('-') && !line.startsWith('---') ? 'remove'
        : line.startsWith('@@') ? 'hunk' : null
  }, line + '\n')))
}

function resultView (attempt) {
  const result = attempt?.result
  if (!result) return null
  return el('section', {},
    el('h3', {}, 'Result'),
    result.summary && el('p', { class: 'summary' }, result.summary),
    el('dl', {},
      el('dt', {}, 'Branch'), el('dd', {}, el('code', {}, result.branch ?? '—')),
      el('dt', {}, 'Base commit'), el('dd', {}, el('code', {}, result.baseCommit ?? '—')),
      el('dt', {}, 'Result commit'), el('dd', {}, el('code', {}, result.headCommit ?? '—')),
      el('dt', {}, 'Worktree'), el('dd', {}, result.worktreeRemoved
        ? 'removed, the branch holds the change'
        : el('code', {}, result.worktree ?? '—')),
      el('dt', {}, 'Test command'), el('dd', {}, el('code', {}, result.test?.command ?? 'not run')),
      el('dt', {}, 'Exit status'), el('dd', {}, result.test ? String(result.test.exitCode) : '—'),
      el('dt', {}, 'Tokens'), el('dd', {}, result.usage?.totalTokens?.toLocaleString() ?? 'not reported'),
      attempt.cost && [el('dt', {}, 'API equivalent'),
        el('dd', {}, attempt.cost.usd === null ? `no estimate: ${attempt.cost.missing.join('; ')}` : `$${attempt.cost.usd.toFixed(4)} (estimate)`)],
      attempt.reason && [el('dt', {}, 'Why here'), el('dd', {}, attempt.reason)]),
    result.test?.output && el('details', {}, el('summary', {}, 'Test output'), el('pre', {}, result.test.output)),
    el('h3', {}, `Changed files (${result.files?.length ?? 0})`),
    el('ul', { class: 'files' }, (result.files ?? []).map(f => el('li', {}, el('code', {}, f.status), ' ', f.path))),
    result.diff && el('details', { open: true }, el('summary', {}, 'Diff'), diffView(result.diff)),
    result.diffTruncated && el('p', { class: 'note' }, 'The diff is truncated. Inspect the branch for the rest.'))
}

function renderTask (task, items) {
  draw('detail', [task, items, overview.devices.map(d => [d.online, d.accepting])], () => {
    const attempt = task.attempts.at(-1)
    const pending = task.approvals.filter(a => a.status === 'pending')
    $('detail').replaceChildren(
      el('h2', {}, `Task #${task.number} `, el('span', { class: `badge ${task.status}` }, task.status)),
      el('p', { class: 'instruction' }, task.instruction),
      el('p', {}, `${task.repository} · `, task.test_command
        ? ['test: ', el('code', {}, task.test_command)]
        : task.mode === 'investigate' ? 'investigation' : 'publishes a decision'),
      el('p', {}, el('small', {}, `Request ID ${task.request_key} · ${new Date(task.created_at).toLocaleString()}`)),
      ...[
        task.status_reason && el('p', { class: 'note' }, task.status_reason),
        !task.computer.online && ['assigned', 'running', 'cancelling'].includes(task.status) &&
          el('p', { class: 'note' }, `${task.computer.name} is offline. This is the last status it confirmed` +
            `${task.computer.last_seen_at ? `, ${new Date(task.computer.last_seen_at).toLocaleString()}` : ''}. It may be out of date.`),
        waitingNote(task),
        ...pending.map(a => inbox.card(a, agentName(task.agent), 'task')),
        el('div', { class: 'actions' },
          ACTIVE.includes(task.status) && el('button', {
            class: 'danger', onclick: () => act(() => api(`/api/tasks/${task.id}/cancel`, { method: 'POST' }))
          }, 'Cancel task'),
          el('button', { class: 'plain', onclick: () => resend(task) }, 'Resend same request')),
        work.linkSection(task, items),
        work.changeSection(task),
        followUpForm(task),
        resultView(attempt),
        task.events.length > 0 && historyView(task)
      ].filter(Boolean))
  })
}

// Which way in the signed-out screen offers: sign in, the first account, or an invitation.
let loginMode = 'signin'
let providers = []

async function showLogin () {
  show(false)
  try {
    const config = await api('/api/auth/config')
    providers = config.providers
    if (config.needsSetup) loginMode = 'setup'
    else if (loginMode === 'setup') loginMode = 'signin'
    renderLogin()
  } catch (error) {
    $('login-error').textContent = error.message
    timer = setTimeout(refresh, POLL_MS)
  }
}

function renderLogin () {
  const creating = loginMode !== 'signin'
  $('setup-intro').hidden = loginMode !== 'setup'
  $('invite-intro').hidden = loginMode !== 'invitation'
  $('signin-form').hidden = creating
  $('register-form').hidden = !creating
  $('grant-name').textContent = loginMode === 'setup' ? 'Setup secret' : 'Invitation'
  $('have-invitation').hidden = loginMode === 'setup'
  $('have-invitation').textContent = loginMode === 'signin' ? 'I have an invitation' : 'Back to sign in'
  $('providers').replaceChildren(...providers.map(p => el('button', {
    type: 'button', class: 'plain', onclick: () => withProvider(p)
  }, creating ? `Create with ${p.name}` : `Sign in with ${p.name}`)))
}

/** The grant travels in a request body, never in an address. */
async function withProvider (provider, purpose) {
  const grant = $('grant').value.trim()
  const body = purpose === 'link'
    ? { purpose }
    : loginMode === 'setup' ? { setupSecret: grant } : loginMode === 'invitation' ? { invitation: grant } : {}
  if (purpose !== 'link' && loginMode !== 'signin' && !grant) {
    $('login-error').textContent = `Enter the ${loginMode === 'setup' ? 'setup secret' : 'invitation'} first`
    return
  }
  try {
    const { url } = await api(`/api/auth/${provider.id}/start`, { method: 'POST', body })
    location.assign(url)
  } catch (error) {
    $('login-error').textContent = error.message
    pageError(purpose === 'link' ? error.message : null)
  }
}

async function enter (path, body) {
  $('login-error').textContent = ''
  pageError(null)
  try {
    await api(path, { method: 'POST', body })
    for (const id of ['signin-password', 'register-password', 'grant']) $(id).value = ''
    loginMode = 'signin'
    refresh()
  } catch (error) {
    $('login-error').textContent = error.message
  }
}

$('signin-form').addEventListener('submit', event => {
  event.preventDefault()
  enter('/api/session', { email: $('signin-email').value.trim(), password: $('signin-password').value })
})

$('register-form').addEventListener('submit', event => {
  event.preventDefault()
  const grant = $('grant').value.trim()
  enter('/api/register', {
    ...(loginMode === 'setup' ? { setupSecret: grant } : { invitation: grant }),
    name: $('register-name').value.trim(),
    email: $('register-email').value.trim(),
    password: $('register-password').value
  })
})

$('have-invitation').addEventListener('click', () => {
  loginMode = loginMode === 'signin' ? 'invitation' : 'signin'
  $('login-error').textContent = ''
  renderLogin()
})

function followUpForm (task) {
  if (ACTIVE.includes(task.status) || task.status === 'cancelling' || !task.attempts.length) return null
  if (task.integrated_commit || (task.mode !== 'change' && task.mode !== 'investigate')) return null
  const input = el('textarea', { id: 'follow-up-text', rows: 3, required: true, maxlength: 20000,
    'data-keep': `follow-up.${task.id}`,
    placeholder: task.status === 'succeeded' ? 'Ask for a change to this result' : 'Say what to correct' })
  const choices = agentChoices(task.repository_id)
  const agent = el('select', { id: 'follow-up-agent' }, choices.map(a =>
    el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
  agent.value = task.agent
  const form = el('form', { id: 'follow-up', 'data-task': task.id },
    el('label', {}, 'Follow-up on the same branch', input),
    choices.length > 1 && el('label', {}, 'Agent', agent),
    el('button', {}, 'Continue task'))
  let key = null
  form.addEventListener('submit', event => {
    event.preventDefault()
    key ??= crypto.randomUUID()
    act(async () => {
      await api(`/api/tasks/${task.id}/follow-ups`,
        {
          method: 'POST',
          body: { instruction: input.value.trim(), ...(choices.length > 1 ? { agent: agent.value } : {}) },
          headers: { 'Idempotency-Key': key }
        })
      input.value = ''
    })
  })
  return form
}

/** The whole story in order: each instruction, what happened in its attempt and how the check ended. */
function historyView (task) {
  const sections = []
  let generation = 0
  const instructions = [{ body: task.instruction, after_generation: 0, created_at: task.created_at }, ...task.messages]
  const LABELS = { refresh: 'Refresh from the base', merge: 'Merge', ci: 'CI' }
  for (const [index, instruction] of instructions.entries()) {
    const until = instructions[index + 1]?.after_generation ?? Infinity
    const attempts = task.attempts.filter(a => a.generation > instruction.after_generation && a.generation <= until)
    sections.push(el('li', { class: 'instruction-entry' },
      el('strong', {}, index ? LABELS[instruction.mode] ?? 'Follow-up' : 'Instruction'),
      el('small', {}, new Date(instruction.created_at).toLocaleString()),
      el('p', { class: 'instruction' }, instruction.body),
      attempts.map(attempt => {
        generation += 1
        const events = task.events.filter(e => e.body.attempt === attempt.id)
        const answered = task.approvals.filter(a => a.status === 'answered' && events.some(e => e.body.data?.question === a.question))
        const test = attempt.result?.test
        const used = attempt.result?.usage
        const open = attempt === task.attempts.at(-1)
        return el('details', { open },
          el('summary', {}, `Attempt ${generation}, ${agentName(attempt.agent)}: ${attempt.result?.status ?? attempt.state}` +
            (test ? ` · check exited ${test.exitCode}` : '')),
          el('p', {}, el('small', {}, used
            ? `Tokens: ${used.totalTokens?.toLocaleString()} (input ${used.input ?? '?'}, cached ${used.cacheRead ?? '?'}, output ${used.output ?? '?'})`
            : 'Tokens: not reported')),
          el('ol', {}, events.map(eventLine)),
          answered.length > 0 && el('p', {}, el('small', {}, `Your answers: ${answered.map(a => a.answers ? Object.values(a.answers).join('; ') : a.decision).join(', ')}`)),
          !open && test && el('pre', {}, test.output || '(no output)'))
      })))
  }
  return el('section', {}, el('h3', {}, 'History'), el('ol', { class: 'history' }, sections))
}

let found = null
let searching = null
$('task-search').addEventListener('input', () => {
  clearTimeout(searching)
  searching = setTimeout(async () => {
    const words = $('task-search').value.trim()
    try {
      found = words ? (await api(`/api/tasks?q=${encodeURIComponent(words)}`)).tasks : null
      renderOverview()
    } catch (error) {
      pageError(error.message)
    }
  }, 300)
})

$('sign-out').addEventListener('click', () => {
  view = 'work'
  delete rendered.account
  // The next person on this browser must not inherit the open tasks.
  tabs = []
  select(null)
  sessionStorage.removeItem(TABS)
  // The subscription is withdrawn while the session still allows it.
  act(async () => { await inbox.forget().catch(() => {}); await api('/api/session', { method: 'DELETE' }) })
})

/** A computer asked to be paired. Its owner compares the code and approves. */
async function showPairing (id) {
  view = 'pair'
  const done = () => {
    arrived = null
    sessionStorage.removeItem('nightshift.pair')
    view = 'work'
    refresh()
  }
  try {
    pairRequest = await api(`/api/pair-requests/${encodeURIComponent(id)}`)
  } catch (error) {
    arrived = null
    sessionStorage.removeItem('nightshift.pair')
    view = 'work'
    return pageError(error.message)
  }
  $('pair-approval').replaceChildren(el('section', {},
    el('h2', {}, 'Pair a computer'),
    el('p', {}, el('strong', {}, pairRequest.name), ` (${pairRequest.platform}) asks to run work for your account.`),
    el('p', {}, 'Approve only if the computer shows this code: ', el('strong', { class: 'code' }, pairRequest.userCode)),
    el('div', { class: 'actions' },
      el('button', {
        onclick: async () => {
          try {
            await api(`/api/pair-requests/${pairRequest.id}/approve`, { method: 'POST' })
            pageError(null)
          } catch (error) {
            pageError(error.message)
          }
          done()
        }
      }, 'Approve'),
      el('button', { class: 'plain', onclick: done }, 'Not now'))))
}

async function showAccount () {
  const [account, config] = await Promise.all([api('/api/account'), api('/api/auth/config')])
  const field = (label, id, attributes) => el('label', {}, label, el('input', { id, ...attributes }))
  const value = id => $(id).value
  const save = async (run, done) => {
    pageError(null)
    try {
      await run()
      await showAccount()
      if (done) $('notice').textContent = done
    } catch (error) {
      pageError(error.message)
    }
  }
  $('account').replaceChildren(
    el('section', {},
      el('h2', {}, 'Profile'),
      el('form', { id: 'profile-form' },
        field('Name', 'profile-name', { value: account.name, required: true, maxlength: 100 }),
        field('Email', 'profile-email', { type: 'email', value: account.email ?? '' }),
        field(account.hasPassword ? 'New password (leave empty to keep it)' : 'Set a password', 'profile-password',
          { type: 'password', minlength: 10, autocomplete: 'new-password' }),
        account.hasPassword && field('Current password, needed to change email or password', 'profile-current',
          { type: 'password', autocomplete: 'current-password' }),
        el('button', {}, 'Save'))),
    el('section', {},
      el('h2', {}, 'Sign-in methods'),
      el('ul', {},
        el('li', {}, account.hasPassword ? 'Email and password' : 'No password is set'),
        account.identities.map(identity => el('li', {}, `${identity.provider === 'github' ? 'GitHub' : 'Google'}: ${identity.label} `,
          el('button', {
            class: 'plain danger',
            onclick: () => save(() => api(`/api/account/identities/${identity.provider}`, { method: 'DELETE' }))
          }, 'Unlink')))),
      el('div', { class: 'actions' }, config.providers
        .filter(p => !account.identities.some(i => i.provider === p.id))
        .map(p => el('button', { class: 'plain', onclick: () => withProvider(p, 'link') }, `Link ${p.name}`)))),
    el('section', {},
      el('h2', {}, 'Sessions'),
      el('ul', {}, account.sessions.map(s => el('li', {},
        `${s.label}${s.current ? ' (this browser)' : ''} · last used ${new Date(s.last_seen_at).toLocaleString()} `,
        !s.current && el('button', {
          class: 'plain danger',
          onclick: () => save(() => api(`/api/account/sessions/${s.id}/revoke`, { method: 'POST' }), 'Session revoked')
        }, 'Revoke'))))),
    el('section', {},
      el('h2', {}, 'Invite another person'),
      el('p', { class: 'hint' }, 'They get their own computers and tasks. They do not see yours.'),
      el('button', {
        class: 'plain',
        onclick: async () => {
          const { code, expiresAt } = await api('/api/invitations', { method: 'POST' })
          $('invitation').replaceChildren(
            el('p', {}, `Give them this invitation. Valid until ${new Date(expiresAt).toLocaleString()}.`),
            el('pre', {}, code))
        }
      }, 'Create invitation'),
      el('div', { id: 'invitation' })))
  $('profile-form').addEventListener('submit', event => {
    event.preventDefault()
    save(() => api('/api/account', {
      method: 'PATCH',
      body: {
        name: value('profile-name').trim(),
        ...(value('profile-email') ? { email: value('profile-email').trim() } : {}),
        ...(value('profile-password') ? { password: value('profile-password') } : {}),
        ...($('profile-current') ? { currentPassword: value('profile-current') } : {})
      }
    }), 'Saved')
  })
}

$('open-account').addEventListener('click', async () => {
  view = view === 'account' ? 'work' : 'account'
  pageError(null)
  $('notice').textContent = ''
  show(true)
  if (view === 'account') await showAccount().catch(error => pageError(error.message))
})

$('pair').addEventListener('click', () => act(async () => {
  const { code, expiresAt } = await api('/api/pairing-codes', { method: 'POST' })
  $('pairing').hidden = false
  $('pairing').replaceChildren(
    el('p', {}, `Valid until ${new Date(expiresAt).toLocaleTimeString()}.`),
    el('p', {}, 'Code: ', el('strong', { class: 'code' }, code)),
    el('p', {}, `Enter it in the NightShift menu under Settings with the site ${location.origin}, or run:`),
    el('pre', {}, `npm run executor -- pair ${location.origin} ${code}\nnpm run executor -- start`))
}))

// The request key stays with the draft until the service confirms it, so a retry cannot create a second task.
$('task-form').addEventListener('submit', async event => {
  event.preventDefault()
  $('task-error').textContent = ''
  const body = {
    repositoryId: $('repository').value,
    instruction: $('instruction').value.trim(),
    testCommand: $('test-command').value.trim(),
    baseRef: $('base-ref').value.trim() || null,
    agent: $('agent').value,
    priority: $('priority').value,
    ...($('investigate').checked ? { mode: 'investigate', testCommand: null } : {})
  }
  const signature = JSON.stringify(body)
  let draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null')
  if (draft?.signature !== signature) draft = { signature, key: crypto.randomUUID() }
  localStorage.setItem(DRAFT, JSON.stringify(draft))
  try {
    const task = await api('/api/tasks', { method: 'POST', body, headers: { 'Idempotency-Key': draft.key } })
    localStorage.removeItem(DRAFT)
    $('instruction').value = ''
    select(task.id)
  } catch (error) {
    $('task-error').textContent = error.status
      ? error.message
      : 'Not confirmed. Submit again: the same request ID is reused'
  }
})

$('investigate').addEventListener('change', () => {
  $('test-label').hidden = $('investigate').checked
  $('test-command').required = !$('investigate').checked
})

/** Leave the project's workspace: the screens that follow are about the whole account. */
function leaveProject () {
  project = ''
  localStorage.setItem(PROJECT, '')
}

function open (next) {
  view = next
  // Projects shows the list; any other screen closes the project that was open.
  if (project) leaveProject()
  // Each view redraws when it is shown again.
  for (const key of Object.keys(rendered)) if (key.startsWith('ws-')) delete rendered[key]
  for (const key of ['computer-list', 'computer-agents', 'computer-talk', 'projects', 'item-list', 'item-detail', 'usage', 'detail', 'flow-list', 'flow-detail', 'spending', 'discovery-page']) delete rendered[key]
  refresh()
}
for (const button of $('views').querySelectorAll('button')) button.addEventListener('click', () => open(button.dataset.view))

const helpers = {
  el, api, act, draw, refresh, open, agentChoices, agentName, activityCard, notice: message => alertLine(message),
  overview: () => overview,
  project: () => project,
  facet: () => facet,
  chooseProject,
  setFacet,
  // A task opened from a project stays in the project's workspace.
  openProjectTask: id => select(id),
  // A task of the project that is open is shown in its workspace; any other one in Tasks, which is about every project.
  openTask: id => {
    delete rendered.detail
    inbox.toggle(false)
    const task = overview.allTasks.find(t => t.id === id)
    const owner = overview.everything.find(r => r.id === task?.repository_id)?.project_id
    if (!(view === 'projects' && project && owner === project)) { view = 'work'; leaveProject() }
    select(id)
  },
  // A run is shown in the project it belongs to, because that is where runs are started and followed.
  openRun: async id => {
    inbox.toggle(false)
    const { runs } = await api('/api/workflows')
    const projectId = overview.everything.find(r => r.id === runs.find(run => run.id === id)?.repository_id)?.project_id
    if (projectId) chooseProject(projectId, 'flows')
    else { leaveProject(); open('flows') }
    flow.openRun(id)
  },
  openComputer: id => { computers.choose(id); view = 'computers'; delete rendered['computer-talk']; inbox.toggle(false); refresh() }
}
for (const module of [work, flow, spend, health, discovery, projects, workspace]) module.setup(helpers)
computers.setup({ ...helpers, agentName })
inbox.setup({
  ...helpers,
  refresh,
  agentName,
  openRun: helpers.openRun
})
navigator.serviceWorker?.addEventListener('message', event => { if (event.data === 'inbox') inbox.toggle(true) })
if (new URLSearchParams(location.search).has('inbox')) inbox.toggle(true)

$('repository').addEventListener('change', renderAgents)
$('agent').addEventListener('change', agentNote)

$('status-agents').addEventListener('click', () => { view = 'work'; leaveProject(); select(null) })
$('gallery-link').hidden = !['localhost', '127.0.0.1'].includes(location.hostname)

setupAppearance()
pageError(arrivedError)

addEventListener('hashchange', () => {
  if (location.hash.slice(1) && location.hash.slice(1) !== selected) select(location.hash.slice(1))
})

refresh()
