import { rolesPage, rolePicker } from './roles.js'
import { multiWorkerFields, workerAgents } from './worker-settings.js'
// The workspace of a project: the project chosen in the header shows everything about it, with what can be started
// from it and its settings. Tasks, Discovery and Costs are the screens of the site, drawn inside the workspace.
import { icon } from './icons.js'
import { createProjectScope } from './project-scope.js'
import * as projects from './projects.js'
import * as work from './work.js'
import * as xray from './xray.js'
import * as cockpit from './cockpit.js'
import * as qa from './qa.js'
import * as discussions from './discussions.js'
import * as files from './files.js'
import * as deployments from './deployments.js'
import { activePlanLimit } from './spend.js'

let ui
const $ = id => document.getElementById(id)
const scope = createProjectScope()

// What is configured (repositories, computers, costs and limits) is in Settings, so the list holds what is worked in.
export const FACETS = [
  ['overview', 'house', 'Overview'], ['cockpit', 'workflow', 'Cockpit'], ['xray', 'compass', 'X-Ray'],
  ['qa', 'shield', 'E2E QA'], ['discussions', 'messages-square', 'Discussions'], ['files', 'file-text', 'Files & Preview'],
  ['deployments', 'activity', 'Deployments'], ['usage', 'chart-column', 'AI Usage'],
  ['agents', 'bot', 'Agents'], ['tasks', 'list-checks', 'Tasks'], ['items', 'clipboard-list', 'Work items'],
  ['flows', 'workflow', 'Workflows'], ['discovery', 'calendar-days', 'Calls'], ['settings', 'sliders-horizontal', 'Settings']
]
/** The sections that are drawn by a screen of the site, and which one. */
export const BORROWED = { tasks: 'work', items: 'items', flows: 'flows', discovery: 'discovery', usage: 'usage' }
/** The sections of Settings, the page where the project is configured. */
const SECTIONS = [['general', 'sliders-horizontal', 'General'], ['roles', 'bot', 'Roles'], ['repositories', 'git-branch', 'Repositories'], ['computers', 'monitor', 'Computers'], ['costs', 'wallet', 'Costs'], ['activity', 'list', 'Activity']]
/** Sections that moved into Settings: a choice saved in this browser, or an old link, goes there. */
const MOVED = { repositories: 'repositories', computers: 'computers', costs: 'costs' }
/** The section of the list that a saved name stands for. */
export const facetOf = name => FACETS.some(([id]) => id === name) ? name : name in MOVED ? 'settings' : 'overview'
export const isFacet = name => FACETS.some(([id]) => id === name) || name in MOVED

const SPEND_MS = 30000
const BUDGET_MS = 4000
const UNITS = { usd: 'USD (API equivalent)', tokens: 'tokens', requests: 'requests', seconds: 'seconds' }
const MODES = [['ask', 'Ask: every command and change'], ['auto', 'Auto: only risky ones'], ['full', 'Full access: never ask']]
const DAY = 86400000

// What is open: the Start menu, the form that starts a manager, the add forms, workbench state.
const state = {
  start: false, manager: false, adding: false, addDevice: null, preparation: null, deleting: null, section: 'general',
  importing: false, importReturnFocus: '', readinessLog: false, rechecking: false, selectedDeviceId: '', selectedRowId: '',
  checkedItemIds: [],
  detailTab: 'details', narrowDetail: false, rowMenu: null, tableScrollTop: 0, actionError: '', actionNotice: ''
}
// When the delete button of a project was pressed once; a second press counts only after a moment, so a double click does not delete.
let armedAt = 0
// What the manager form is set to, kept while the page is redrawn.
const draft = { deviceId: null, agent: null, model: null, permission: null, remember: false }
// What is typed in the settings of a project and not saved yet, kept while the page is redrawn.
const edit = { projectId: null, deviceId: '', agent: '', model: '', permission: null }
const spend = new Map()
let budgets = { at: 0, list: [] }

const post = (path, body) => ui.api(path, { method: 'POST', body, headers: { 'idempotency-key': crypto.randomUUID() } })
const patch = (id, body) => ui.api(`/api/projects/${id}`, { method: 'PATCH', body })

export function setup (helpers) {
  ui = helpers
  // A click inside a menu may replace the very element that was clicked, so where it came from is read from its path.
  const within = (event, test) => event.composedPath().some(node => node instanceof Element && test(node))
  document.addEventListener('click', event => {
    let changed = false
    if (state.start && !within(event, node => node.classList.contains('ws-start-wrap'))) { state.start = false; changed = true }
    if (state.rowMenu && !within(event, node => node.classList.contains('wb-more-wrap'))) { state.rowMenu = null; changed = true }
    if (changed) render()
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    // Said, so that a screen under the menu does not also treat the key as its own.
    if (state.start) { event.preventDefault(); state.start = false; render(); return }
    if (state.rowMenu) { event.preventDefault(); state.rowMenu = null; render(); return }
    if (state.importing) { event.preventDefault(); setImporting(false); return }
    if (state.narrowDetail) { event.preventDefault(); returnToRowList() }
  })
}

function setImporting (open, triggerFocus = '') {
  if (open) {
    state.importReturnFocus = triggerFocus || document.activeElement?.dataset?.focus || ''
    state.importing = true
    render().then(() => {
      const panel = document.querySelector('.gh-import')
      const target = panel?.querySelector('[data-gh-focus="search"]')
        || panel?.querySelector('[data-gh-focus="url"]')
        || panel?.querySelector('select:not([disabled])')
        || panel?.querySelector('button')
      target?.focus({ preventScroll: true })
    })
  } else {
    const back = state.importReturnFocus
    state.importReturnFocus = ''
    state.importing = false
    render().then(() => {
      if (back) document.querySelector(`[data-focus="${CSS.escape(back)}"]`)?.focus({ preventScroll: true })
    })
  }
}

function returnToRowList () {
  const targetRow = state.selectedRowId
  state.narrowDetail = false
  scope.remember(ui?.panel?.(), 'narrowDetail', false)
  render().then(() => {
    const wrap = document.querySelector('.ws-table-wrap')
    if (wrap && state.tableScrollTop) wrap.scrollTop = state.tableScrollTop
    if (targetRow) {
      const btn = document.querySelector(`[data-row-id="${CSS.escape(targetRow)}"]`)
      btn?.focus({ preventScroll: true })
    }
  })
}

/** Another project was chosen: what was open or typed for the earlier one stays behind. */
export function reset () {
  scope.reset('')
  xray.reset()
  cockpit.reset()
  qa.reset()
  discussions.reset()
  files.reset()
  deployments.reset()
  Object.assign(state, {
    start: false, manager: false, adding: false, addDevice: null, preparation: null, deleting: null, section: 'general',
    importing: false, importReturnFocus: '', readinessLog: false, rechecking: false, selectedDeviceId: '', selectedRowId: '',
    checkedItemIds: [],
    detailTab: 'details', narrowDetail: false, rowMenu: null, tableScrollTop: 0, actionError: '', actionNotice: ''
  })
  Object.assign(draft, { deviceId: null, agent: null, model: null, permission: null, remember: false })
  Object.assign(edit, { projectId: null, deviceId: '', agent: '', model: '', permission: null })
  armedAt = 0
}

const agoOf = when => {
  const seconds = Math.max(0, (Date.now() - new Date(when).getTime()) / 1000)
  return seconds < 90 ? 'just now' : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : seconds < 129600 ? `${Math.round(seconds / 3600)} h ago` : `${Math.round(seconds / 86400)} days ago`
}
const dollars = value => value === null || value === undefined ? '—' : `$${Number(value).toFixed(value && value < 1 ? 4 : 2)}`

// The left list ------------------------------------------------------------------------------------------------

const NAV = 'nightshift.nav-open'
/** The list is icons until the owner opens it into words; the choice is kept in this browser. */
let navOpen = localStorage.getItem(NAV) === '1'

function renderNav (project, summary, overview) {
  const { el, draw } = ui
  const counts = { agents: summary.working, tasks: overview.tasks.length }
  const repoCount = (summary.projectRepositories ?? []).filter(r => r.clones.length).length
  draw('ws-nav', [project?.id, project?.name, project?.color, project?.folder, counts, ui.facet(), repoCount, summary.computers.length, navOpen], () => {
    const nav = $('project-nav')
    if (!project) return nav.replaceChildren()
    nav.classList.toggle('collapsed', !navOpen)
    const link = ([id, name, label]) => el('a', {
      href: '#/projects/' + project.id + '/' + id, 'aria-current': String(ui.facet() === id), 'data-facet': id, 'data-label': label, 'data-focus': `facet-${id}`,
      // The name read aloud keeps the count that is only drawn when the list is open.
      'aria-label': id === 'agents' ? `${label}, ${counts.agents} working` : counts[id] !== undefined ? `${label}, ${counts[id]}` : label
    }, icon(name, 17), el('span', { class: 'label' }, label),
    counts[id] !== undefined && el('em', { class: id === 'agents' && counts[id] ? 'hot' : '' },
      id === 'agents' ? (counts[id] ? [el('span', { class: 'n' }, String(counts[id])), el('span', { class: 'w' }, 'working')] : null) : String(counts[id])))
    const letter = projects.swatch(el('span', { class: 'ws-letter', 'aria-hidden': 'true' }, [...project.name][0]?.toUpperCase() ?? '?'), project.color)
    const label = navOpen ? 'Show icons only' : 'Show names'
    nav.setAttribute('aria-label', `${project.name}, sections`)
    nav.replaceChildren(
      el('a', {
        href: '#/projects', class: 'back', 'data-label': 'All projects', 'data-focus': 'all-projects', 'aria-label': 'All projects'
      }, icon('chevron-left', 17), el('span', { class: 'label' }, 'All projects')),
      el('div', { class: 'title', title: project.name }, letter, el('span', { class: 'name' }, project.name)),
      el('div', { class: 'sub' }, `folder ${project.folder} · ${summary.computers.length} ${summary.computers.length === 1 ? 'computer' : 'computers'} · ${repoCount} ${repoCount === 1 ? 'repository' : 'repositories'}`),
      ...FACETS.filter(([id]) => id !== 'settings').map(link),
      el('h4', {}, 'Project'),
      el('hr'),
      link(FACETS.find(([id]) => id === 'settings')),
      el('span', { class: 'grow' }),
      el('button', {
        // One name, and aria-pressed says whether the names are shown.
        type: 'button', class: 'nav-toggle', 'data-label': label, 'data-focus': 'nav-toggle', 'aria-label': 'Show section names', 'aria-pressed': String(navOpen),
        onclick: () => { navOpen = !navOpen; localStorage.setItem(NAV, navOpen ? '1' : '0'); ui.refresh() }
      }, icon(navOpen ? 'panel-left-close' : 'panel-left-open', 17), el('span', { class: 'label' }, label)))
  })
}

// Shared pieces ------------------------------------------------------------------------------------------------

/** The bar over a section: where we are, quick workbench icon actions and Start. */
function topBar (project, title, summary, { start = true, overviewActions = false } = {}) {
  const { el } = ui
  const startItem = (name, text, note, run) => el('button', { type: 'button', class: 'row', role: 'menuitem', onclick: () => { state.start = false; run() } },
    icon(name, 16), el('div', {}, el('b', {}, text), el('span', { class: 'sub' }, note)))
  const cmdIcon = (iconName, label, onclick, { active = false, busy = false, focusKey } = {}) => el('button', {
    type: 'button',
    class: `ib${active ? ' on' : ''}${busy ? ' busy' : ''}`,
    title: label,
    'aria-label': label,
    'aria-pressed': active ? 'true' : null,
    'data-focus': focusKey ?? null,
    onclick
  }, icon(iconName, 15))
  return el('div', { class: 'ws-top' },
    el('h1', {}, el('span', { class: 'crumb' }, `${project.name} /`), ` ${title}`), el('span', { class: 'grow' }),
    overviewActions && el('div', { class: 'ws-cmd-bar', role: 'toolbar', 'aria-label': 'Workbench commands' },
      cmdIcon('download', 'Import GitHub issue', () => setImporting(!state.importing, 'wb-cmd-import'), { active: state.importing, focusKey: 'wb-cmd-import' }),
      cmdIcon('workflow', 'Open Copilot Cockpit queue', () => ui.setFacet('cockpit'), { focusKey: 'wb-cmd-cockpit' }),
      cmdIcon('compass', 'Open Code X-Ray', () => ui.setFacet('xray'), { focusKey: 'wb-cmd-xray' }),
      cmdIcon('shield', 'Open End-to-End QA', () => ui.setFacet('qa'), { focusKey: 'wb-cmd-qa' }),
      cmdIcon('messages-square', 'Open Discussions', () => ui.setFacet('discussions'), { focusKey: 'wb-cmd-discussions' }),
      cmdIcon('file-text', 'Open Files, Docs & Preview', () => ui.setFacet('files'), { focusKey: 'wb-cmd-files' }),
      cmdIcon('activity', 'Open Deployments & CI', () => ui.setFacet('deployments'), { focusKey: 'wb-cmd-deployments' }),
      cmdIcon('chart-column', 'Open Project AI Usage', () => ui.setFacet('usage'), { focusKey: 'wb-cmd-usage' }),
      cmdIcon('refresh-cw', 'Recheck project readiness', () => recheckProject(project.id), { busy: state.rechecking, focusKey: 'wb-cmd-recheck' }),
      cmdIcon('terminal', 'Toggle readiness and preparation log', () => { state.readinessLog = !state.readinessLog; render() }, { active: state.readinessLog, focusKey: 'wb-cmd-log' }),
      cmdIcon('folder', 'Repositories and computer setup', () => openSection('repositories'), { focusKey: 'wb-cmd-repos' })),
    start && el('span', { class: 'ws-start-wrap' },
      el('button', { type: 'button', class: 'ws-start', 'aria-haspopup': 'true', 'aria-expanded': String(state.start),
        onclick: () => { state.start = !state.start; render() } }, icon('play', 14), ' Start ', icon('chevron-down', 12)),
      state.start && el('div', { class: 'menu ws-start-menu', role: 'menu' },
        summary.manager
          ? startItem('bot', 'Project manager', `${projects.managerState(summary.manager)} — open it`, () => ui.setFacet('agents'))
          : startItem('bot', 'Project manager…', "answers the questions of this project's agents", () => { state.manager = true; ui.setFacet('overview') }),
        startItem('download', 'Import GitHub issue…', 'pick an open issue or paste its URL', () => { state.importing = true; state.importReturnFocus = 'wb-cmd-import'; ui.setFacet('overview') }),
        startItem('play', 'New task…', 'on a repository of this project', () => { ui.setFacet('tasks'); setTimeout(() => $('instruction')?.focus(), 500) }),
        startItem('calendar-days', 'Call…', 'plan, record or write down a call or a note', () => ui.setFacet('discovery')),
        el('hr'),
        startItem('folder', 'Prepare on this computer…', 'get this project’s GitHub repositories', () => openSection('repositories')),
        startItem('git-branch', 'Add repository…', 'clone an address or start a new one', () => { state.adding = true; openSection('repositories') }))))
}

async function recheckProject (projectId) {
  state.rechecking = true
  state.actionError = ''
  render()
  try {
    await scope.open(ui.api, projectId, { force: true })
    await ui.refresh({ fresh: true })
  } finally {
    state.rechecking = false
    render()
  }
}

const chip = (text, kind = '') => ui.el('span', { class: `ws-chip ${kind}`.trim() }, text)

/** Open one section of Settings. */
export function section (name) { state.section = name }

function openSection (name) {
  ui.setFacet('settings', name)
}

function repositoryList (project, summary, { editable = false } = {}) {
  const { el, act } = ui
  const groups = summary.projectRepositories ?? []
  if (!groups.length) return el('p', { class: 'hint' }, 'No repository yet. Start → Add repository.')
  return el('ul', { class: 'ws-list repository-list' }, groups.map(({ id, name, clones, git_address: address }) => el('li', {},
    icon('git-branch', 16),
    el('div', { class: 'g' }, el('b', {}, name),
      address && el('small', { class: 'repository-address' }, address),
      clones.length ? el('ul', { class: 'clone-list', 'aria-label': 'Clones' }, clones.map(r => {
        const device = ui.overview().devices.find(d => d.id === r.device_id)
        return el('li', {}, el('span', {}, r.device), el('small', {},
          [r.owner, ...(device?.labels ?? []).map(label => label.replace(/^(os|cpu|tool):/, '')), device?.online ? '' : 'Offline']
            .filter(Boolean).join(' · ')), el('small', {}, `Agent destinations: ${r.destinations.join(', ') || 'none'}`))
      })) : el('small', {}, 'No permitted clones')),
    editable && clones.length > 0 && el('button', { class: 'ib', title: `Take ${name} out of the project`, 'aria-label': `Take ${name} out of the project`,
      onclick: () => act(() => ui.api(`/api/repositories/${id}/project`, { method: 'PUT', body: { projectId: '' } })) }, icon('trash-2', 14)))))
}

function chipFor (item) {
  if (item.approvals?.some(a => !a.routed_to) || item.pending_approvals) return chip('needs you', 'wait')
  return chip({ running: 'working', assigned: 'starting', cancelling: 'stopping', succeeded: 'done' }[item.status] ?? item.status,
    { running: 'run', assigned: 'run', cancelling: 'run', succeeded: 'ok', failed: 'bad', interrupted: 'bad' }[item.status] ?? '')
}

/** Running agents first, then the latest tasks. */
function taskList (summary, overview, limit = 6) {
  const { el } = ui
  const running = new Set(summary.active.map(a => a.id))
  const lately = overview.tasks.filter(t => !running.has(t.id)).slice(0, Math.max(0, limit - summary.active.length))
  const rows = [...summary.active.map(a => ({ ...a, where: `${ui.agentName(a.agent)} · ${a.device}` })),
    ...lately.map(t => ({ ...t, where: `${t.repository} · ${agoOf(t.created_at)}` }))]
  if (!rows.length) return el('p', { class: 'hint' }, 'No task yet. Start → New task.')
  return el('ul', { class: 'ws-list' }, rows.map(t => el('li', { class: 'link', onclick: () => ui.openProjectTask(t.id) },
    chipFor(t), el('div', { class: 'g' }, el('b', {}, `#${t.number} ${t.instruction.slice(0, 70)}`), el('small', {}, `${t.where} · ${work.starterLabel(t.started_by)}`)))))
}

// The project manager --------------------------------------------------------------------------------------------

/** The live manager of the project, with what can be done to it, or the way to start one. */
function managerCard (summary, overview) {
  const { el, act } = ui
  const manager = summary.manager ?? summary.failedManager
  const failed = Boolean(summary.failedManager)
  const start = () => { state.manager = true; render() }
  if (!manager) {
    return el('section', { class: 'ws-card ws-manager none' }, icon('bot', 22),
      el('div', { class: 'who' }, el('b', {}, 'No project manager'),
        el('p', {}, "A manager answers the questions and plain requests of this project's agents, and passes on what it cannot decide.")),
      el('button', { class: 'plain', onclick: start }, icon('play', 13), ' Start one'))
  }
  const computer = overview.devices.find(d => d.id === manager.device_id)
  const live = ['assigned', 'running', 'waiting'].includes(manager.status)
  const last = (manager.tail ?? []).at(-1)
  return el('section', { class: 'ws-card ws-manager' }, icon('bot', 22),
    el('div', { class: 'who' },
      el('div', {}, el('b', {}, 'Project manager'), ' ', chip(projects.managerState(manager), failed ? 'bad' : manager.status === 'running' ? 'run' : 'ok')),
      el('p', {}, `${ui.agentName(manager.agent)} on ${computer?.name ?? 'a computer'} · ${manager.works_as ?? 'ask'}${manager.role ? ` · ${manager.role.name}, v${manager.role.version}` : ''}${manager.started_at ? ` · started ${agoOf(manager.started_at)}` : ''}`),
      el('p', {}, work.starterLabel(manager.started_by)),
      failed && manager.status_reason && el('p', { class: 'failure' }, manager.status_reason),
      last && el('p', { class: 'last' }, last.replace(/\s+/g, ' ').slice(0, 200)),
      el('div', { class: 'ws-row wrap' },
        el('button', { class: 'plain', onclick: () => ui.openComputer(manager.device_id, manager.id) }, icon('maximize-2', 14), ' Open log'),
        failed ? el('button', { class: 'plain', onclick: start }, icon('play', 13), ' Start again')
          : el('button', { class: 'ib stop', title: 'Stop the project manager', 'aria-label': 'Stop the project manager',
            // A working manager is stopped; an idle one is taken off the list.
            onclick: () => act(() => live
              ? ui.api(`/api/tasks/${manager.id}/cancel`, { method: 'POST' })
              : ui.api(`/api/computers/${manager.device_id}/agents/${manager.id}`, { method: 'DELETE' })) }, icon('square', 14)))))
}

/** The agents of a computer that are ready, with the models each offers. */
const readyAgents = device => (device?.agents ?? []).filter(a => a.available)

/** The form that starts a project manager with what the project is set up to use. */
function managerForm (project, summary, overview) {
  const { el, act } = ui
  const online = overview.devices.filter(d => !d.revoked_at && d.online)
  const here = id => summary.repositories.filter(r => r.device_id === id).length
  const settings = project.settings ?? {}
  const preferred = [draft.deviceId, settings.deviceId].map(id => online.find(d => d.id === id)).find(Boolean)
    ?? [...online].sort((a, b) => here(b.id) - here(a.id))[0]
  const computer = el('select', { 'aria-label': 'Computer' }, online.map(d => el('option', { value: d.id }, `${d.name}${here(d.id) ? ` (${here(d.id)} of the repositories)` : ''}`)))
  const agent = el('select', { 'aria-label': 'Agent' })
  const model = el('select', { 'aria-label': 'Model' })
  const mode = el('select', { 'aria-label': 'Mode' }, MODES.map(([id, text]) => el('option', { value: id }, text)))
  const remember = el('input', { type: 'checkbox', 'aria-label': 'Remember these for the project' })
  if (preferred) computer.value = preferred.id
  const fill = () => {
    const device = online.find(d => d.id === computer.value)
    const agents = readyAgents(device).filter(a => !settings.projectOnly || a.projectScope)
    // What was chosen here comes first, then what the project is set to, then what the computer's own concierge uses.
    const own = device?.concierge_settings ?? {}
    agent.replaceChildren(...agents.map(a => el('option', { value: a.id }, ui.agentName(a.id))))
    agent.value = [draft.agent, settings.agent, own.agent].find(id => agents.some(a => a.id === id)) ?? agents[0]?.id ?? ''
    const found = agents.find(a => a.id === agent.value)
    const models = found?.models ?? []
    model.replaceChildren(el('option', { value: '' }, 'Default model'), ...models.map(m => el('option', { value: m }, m)))
    model.value = [draft.model, settings.model, own.models?.[found?.id]].find(m => models.includes(m)) ?? ''
    const full = [...mode.options].find(o => o.value === 'full')
    if (full) full.disabled = !found?.fullAccess
    mode.value = [draft.permission, settings.permission, own.modes?.[found?.id], 'full', 'ask']
      .find(m => (m !== 'full' || found?.fullAccess) && MODES.some(([id]) => id === m))
  }
  computer.addEventListener('change', () => { draft.deviceId = computer.value; draft.agent = null; draft.model = null; fill() })
  agent.addEventListener('change', () => { draft.agent = agent.value; draft.model = null; fill() })
  model.addEventListener('change', () => { draft.model = model.value })
  mode.addEventListener('change', () => { draft.permission = mode.value })
  remember.checked = draft.remember
  remember.addEventListener('change', () => { draft.remember = remember.checked })
  fill()
  const skills = el('input', { placeholder: 'Comma-separated names', value: (draft.skills ?? settings.skills ?? []).join(', ') })
  skills.addEventListener('input', () => { draft.skills = skills.value.split(',').map(s => s.trim()).filter(Boolean) })
  const profile = rolePicker(ui, project.id, draft.roleId ?? settings.roleId ?? null, (values, initial) => {
    if (initial) return
    draft.roleId = profile.value() ?? ''
    draft.model = values.model
    draft.permission = values.permission
    draft.skills = values.skills ?? []
    skills.value = draft.skills.join(', ')
    fill()
    if (values.model && model.value !== values.model) {
      model.append(el('option', { value: values.model }, values.model + ' · unavailable'))
      model.value = values.model
    }
  }, 'Project manager')
  const ready = Boolean(online.length && agent.value)
  const form = el('form', { class: 'ws-panel ws-form' },
    el('div', { class: 'ws-row' }, el('b', {}, 'Start the project manager'), el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'ib', title: 'Close', 'aria-label': 'Close', onclick: () => { state.manager = false; render() } }, icon('x', 14))),
    el('p', { class: 'hint' }, `It works in the folder "${project.folder}" of that computer and uses the permissions allowed on that computer.`),
    profile.node, el('label', {}, 'Skills', skills),
    !online.length && el('p', { class: 'note' }, 'No computer of yours is online. Start the NightShift app on one.'),
    online.length > 0 && settings.projectOnly && !agent.value && el('p', { class: 'note' }, 'Project-only access requires an updated macOS executor with Codex.'),
    el('div', { class: 'ws-fields' }, el('label', {}, 'Computer', computer), el('label', {}, 'Agent', agent), el('label', {}, 'Model', model), el('label', {}, 'Mode', mode)),
    el('div', { class: 'ws-row' }, el('label', { class: 'check' }, remember, ' Remember these for the project'), el('span', { class: 'grow' }),
      el('button', { class: 'ib go', title: 'Start the project manager', 'aria-label': 'Start the project manager', disabled: !ready }, icon('play', 16))))
  form.addEventListener('submit', event => {
    event.preventDefault()
    act(async () => {
      const chosenSkills = skills.value.split(',').map(s => s.trim()).filter(Boolean)
      await post(`/api/computers/${computer.value}/concierge`, {
        manager: { project: project.id }, fresh: true, agent: agent.value, roleId: profile.value(),
        skills: chosenSkills.length || profile.value() ? chosenSkills : undefined,
        model: model.value || (profile.value() ? null : undefined), permission: mode.value
      })
      if (remember.checked) {
        await patch(project.id, {
          settings: {
            deviceId: computer.value, agent: agent.value, model: model.value, permission: mode.value,
            roleId: profile.value() ?? '', skills: chosenSkills
          }
        })
      }
      state.manager = false
      draft.remember = false
    })
  })
  return form
}

// Overview -----------------------------------------------------------------------------------------------------

function spendOf (project) {
  const known = spend.get(project.id)
  if (!known || Date.now() - known.at > SPEND_MS) {
    spend.set(project.id, { at: Date.now(), usd: known?.usd ?? null })
    // Only attempts that reported a price are added up; the Costs section lists the rest.
    ui.api(`/api/usage?project=${encodeURIComponent(project.id)}`).then(({ totals }) => {
      const priced = totals.filter(t => t.usd !== null)
      spend.set(project.id, { at: Date.now(), usd: priced.length ? priced.reduce((sum, t) => sum + t.usd, 0) : null })
      ui.refresh()
    }).catch(() => {})
  }
  return spend.get(project.id)
}

function tiles (project, summary, overview) {
  const { el } = ui
  const week = overview.tasks.filter(t => Date.now() - new Date(t.created_at).getTime() < 7 * DAY)
  const done = week.filter(t => t.status === 'succeeded').length
  const failed = week.filter(t => ['failed', 'interrupted'].includes(t.status)).length
  const money = spendOf(project)
  const tile = (name, label, value, note, hot) => el('div', { class: `ws-tile${hot ? ' hot' : ''}` },
    el('small', {}, icon(name, 13), label), el('strong', {}, value), el('span', {}, note))
  return el('div', { class: 'ws-tiles' },
    tile('bell', 'Waiting for you', String(summary.waiting), summary.waiting ? 'a request of an agent' : 'nothing', summary.waiting > 0),
    tile('bot', 'Agents working', String(summary.working), `on ${new Set(summary.active.map(a => a.device)).size} computers`),
    tile('list-checks', 'Tasks this week', String(week.length), `${done} done · ${failed} failed`),
    tile('wallet', 'Spend so far', dollars(money.usd), 'API equivalent, all of the project'),
    tile('git-branch', 'Repositories', String(summary.projectRepositories.filter(r => r.clones.length).length), `on ${summary.computers.length} computers`))
}

function sharedTaskCard (tasks) {
  if (!tasks.length) return null
  const { el, act } = ui
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Team tasks'),
    el('ul', { class: 'ws-list' }, tasks.map(task => el('li', {},
      el('div', { class: 'g' }, el('b', {}, task.instruction),
        el('small', {}, `${task.author} · ${task.status}`),
        task.summary && el('p', {}, task.summary),
        task.revision && el('code', {}, task.revision.slice(0, 12)),
        task.pull_request && el('p', {}, el('a', { href: task.pull_request.url, target: '_blank', rel: 'noopener noreferrer' },
          `Pull request #${task.pull_request.number}`), el('small', {}, ` · ${task.pull_request.head.slice(0, 12)}`))),
      ['waiting', 'assigned', 'running'].includes(task.status) && el('button', {
        type: 'button', class: 'plain danger', 'aria-label': `Stop ${task.instruction}`,
        onclick: () => act(() => ui.api(`/api/tasks/${task.id}/cancel`, { method: 'POST' }))
      }, 'Stop')))))
}

function selectedDeviceOf (readiness) {
  const list = readiness?.computers ?? []
  if (!list.length) return null
  const remembered = state.selectedDeviceId || scope.recall(ui.panel?.(), 'deviceId', '')
  return list.find(d => d.id === remembered) ?? list.find(d => d.id === readiness.recommendedDeviceId) ?? list[0]
}

function nextActionForDevice (readiness, device) {
  const repos = readiness?.repositories ?? []
  if (!device) return { code: 'pair_computer', label: 'Pair a computer', reason: 'Pair a Mac to clone and run work.', tone: 'wait' }
  if (!repos.length) return { code: 'add_repository', label: 'Add repository', reason: 'Connect a GitHub repository to this project first.', tone: 'wait' }
  if (!device.online) return { code: 'computer_offline', label: 'Open computer', reason: `${device.name} is offline. Start NightShift on that Mac.`, tone: 'bad' }
  if (device.missingRepositories.length) {
    if (device.workspacePending) return { code: 'folder_pending', label: 'Recheck', reason: `Waiting for ${device.name} to confirm its working folder.`, tone: 'wait' }
    if (!device.workspacePath) return { code: 'choose_folder', label: 'Choose folder', reason: `Set a working folder on ${device.name}.`, tone: 'wait' }
    return { code: 'prepare_project', label: 'Prepare on this computer', reason: `Clone ${device.missingRepositories.join(', ')} into ${device.projectFolder}.`, tone: 'run' }
  }
  if (!device.agents.ready.length) {
    const blocked = device.agents.blocked[0]
    return {
      code: 'no_agent', label: 'Open computer',
      reason: blocked ? `${blocked.name} blocked on ${device.name}: ${blocked.reason}` : `No coding agent ready on ${device.name} (static checks remain separate).`,
      tone: 'wait'
    }
  }
  if (device.paused) return { code: 'computer_paused', label: 'Open computer', reason: `${device.name} is paused.`, tone: 'wait' }
  return { code: 'ready', label: 'Import GitHub issue', reason: `Ready on ${device.name} with ${device.agents.ready.map(a => a.name).join(', ')}.`, tone: 'ok' }
}

/** Project entry & readiness strip (Wave 1 REQ-001, Step 1). */
function readinessStrip (project, workbench) {
  const { el, act } = ui
  const r = workbench?.readiness
  if (!r) {
    return el('section', { class: 'ws-card ws-readiness', role: 'status' },
      el('p', { class: 'hint' }, scope.error() || 'Checking project readiness…'))
  }
  const device = selectedDeviceOf(r)
  const next = nextActionForDevice(r, device)
  const deviceSelect = r.computers.length
    ? el('select', { 'aria-label': 'Selected computer', class: 'wb-device-select' },
      r.computers.map(d => el('option', { value: d.id, selected: d.id === device?.id || null },
        `${d.name}${d.online ? ' (online)' : ' (offline)'}`)))
    : null
  if (deviceSelect && device) deviceSelect.value = device.id
  deviceSelect?.addEventListener('change', () => {
    state.selectedDeviceId = deviceSelect.value
    scope.remember(ui.panel?.(), 'deviceId', deviceSelect.value)
    render()
  })

  const runNext = () => {
    if (next.code === 'pair_computer') return ui.openComputer()
    if (next.code === 'add_repository') return openSection('repositories')
    if (['computer_offline', 'choose_folder', 'no_agent', 'computer_paused'].includes(next.code)) return ui.openComputer(device?.id)
    if (next.code === 'folder_pending') return recheckProject(project.id)
    if (next.code === 'prepare_project' && device) {
      return act(async () => {
        state.preparation = await post(`/api/projects/${project.id}/prepare`, { deviceId: device.id })
        state.readinessLog = true
        await scope.open(ui.api, project.id, { force: true })
      })
    }
    setImporting(true, 'wb-next-action')
  }

  const repoText = r.repositories.length
    ? r.repositories.map(repo => repo.slug || repo.name).join(', ')
    : 'No repository connected'
  const folderText = !device ? 'No Mac paired'
    : device.workspacePending ? `Pending folder: ${device.workspacePending.path}`
      : device.projectFolder || 'Working folder not set'
  const agentSummary = !device ? 'No paired computer'
    : !device.online ? `Offline · ${device.agents.ready.length} agent(s) last ready`
      : device.agents.ready.length
        ? `Executor ready · ${device.agents.ready.map(a => a.name).join(', ')}`
        : device.agents.blocked.length
          ? `Executor online · ${device.agents.blocked[0].name} blocked`
          : 'Executor online · No coding agent installed'

  const requests = r.requests ?? []
  const logPanel = state.readinessLog && el('div', { class: 'ws-readiness-log', role: 'region', 'aria-label': 'Readiness and preparation log' },
    el('div', { class: 'ws-row wrap' },
      el('strong', {}, 'Readiness & preparation log'),
      el('small', {}, `Checked ${new Date(r.checkedAt).toLocaleTimeString()}`),
      el('span', { class: 'grow' }),
      device && el('button', { type: 'button', class: 'plain', onclick: () => ui.openComputer(device.id) }, icon('monitor', 13), ` Open ${device.name}`)),
    device?.workspaceError && el('p', { class: 'error', role: 'alert' }, `Folder error on ${device.name}: ${device.workspaceError}`),
    !device?.online && device && el('p', { class: 'note offline' }, `${device.name} is offline (last seen ${device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'never'}).`),
    state.preparation && el('div', { class: 'note', role: 'status' },
      el('p', {}, 'Prepared folder ', el('code', {}, state.preparation.folder)),
      state.preparation.ready.length > 0 && el('small', { class: 'block' }, `Already here: ${state.preparation.ready.join(', ')}`),
      state.preparation.waiting.length > 0 && el('small', { class: 'block' }, `Queued: ${state.preparation.waiting.join(', ')}`),
      state.preparation.needsAttention.length > 0 && el('small', { class: 'block' }, `Needs individual setup: ${state.preparation.needsAttention.join(', ')}`)),
    requests.length
      ? el('ul', { class: 'ws-list' }, requests.map(q => el('li', {},
        el('div', { class: 'g' }, el('b', {}, `${q.name} (${q.kind}) · ${q.device}`),
          q.error && el('small', { class: 'error' }, q.error),
          el('small', {}, new Date(q.created_at).toLocaleString())),
        el('span', { class: `ws-chip ${q.status === 'done' ? 'ok' : q.status === 'failed' ? 'bad' : 'wait'}` }, q.status))))
      : el('p', { class: 'hint' }, 'No repository preparation requests recorded for this project yet.'))

  return el('section', { class: 'ws-card ws-readiness', 'aria-label': 'Project readiness' },
    el('div', { class: 'ws-readiness-grid' },
      el('div', { class: 'ws-readiness-cell' },
        el('small', {}, icon('git-branch', 12), ' Connected repository'),
        el('b', { title: repoText }, repoText),
        el('span', { class: 'hint' }, r.repositories.length
          ? `${r.repositories.reduce((n, x) => n + x.totalClones, 0)} permitted ${r.repositories.reduce((n, x) => n + x.totalClones, 0) === 1 ? 'clone' : 'clones'}`
          : 'Bind a repository in Settings')),
      el('div', { class: 'ws-readiness-cell' },
        el('small', {}, icon('monitor', 12), ' Computer & folder'),
        deviceSelect || el('b', {}, 'No computer paired'),
        el('code', { class: 'wb-folder', title: folderText }, folderText)),
      el('div', { class: 'ws-readiness-cell' },
        el('small', {}, icon('shield', 12), ' Sign-in & executor'),
        el('b', {}, `${workbench.viewer?.name ?? 'Signed in'}${r.github?.connection ? ` · @${r.github.connection.login}` : ''}`),
        el('span', { class: `hint${device && !device.online ? ' error' : ''}` }, agentSummary)),
      el('div', { class: 'ws-readiness-cta' },
        el('div', { class: 'ws-row wrap' },
          el('button', { type: 'button', 'data-focus': 'wb-next-action', onclick: runNext }, next.label),
          el('button', {
            type: 'button', class: `ib${state.rechecking ? ' busy' : ''}`, title: 'Recheck readiness', 'aria-label': 'Recheck readiness',
            onclick: () => recheckProject(project.id)
          }, icon('refresh-cw', 14)),
          el('button', {
            type: 'button', class: `ib${state.readinessLog ? ' on' : ''}`, title: 'Open readiness log', 'aria-label': 'Open readiness log',
            'aria-pressed': String(state.readinessLog),
            onclick: () => { state.readinessLog = !state.readinessLog; render() }
          }, icon('terminal', 14))),
        el('small', { class: `wb-next-reason ${next.tone}` }, next.reason))),
    logPanel)
}

function selectRow (row, { tab = 'details', openNarrow = true } = {}) {
  const wrap = document.querySelector('.ws-table-wrap')
  if (wrap) state.tableScrollTop = wrap.scrollTop
  state.selectedRowId = row.id
  state.detailTab = tab
  state.rowMenu = null
  state.actionError = ''
  state.actionNotice = ''
  if (openNarrow) state.narrowDetail = true
  scope.remember(ui.panel?.(), 'selectedRowId', row.id)
  scope.remember(ui.panel?.(), 'detailTab', tab)
  scope.remember(ui.panel?.(), 'narrowDetail', state.narrowDetail)
  if (tab === 'log' && row.task?.id && row.canOpenTask) {
    scope.loadTaskLog(ui.api, row.task.id, { force: true }).then(() => render())
  }
  render()
}

function workbenchDetailPane (project, row, environments = []) {
  const { el } = ui
  if (!row) {
    return el('aside', { class: 'ws-card wb-detail empty', 'aria-label': 'Selected item details' },
      el('h2', {}, 'Details'),
      el('p', { class: 'hint' }, 'Select a row in the queue to inspect its full title, linked PR, required CI checks, environments, usage, identities and execution log.'))
  }
  const task = row.task
  const delivery = task?.delivery
  const prUrl = delivery?.url ?? task?.pullRequest?.url ?? null
  const prNumber = delivery?.number ?? task?.pullRequest?.number ?? null
  const durationText = task?.durationSeconds != null
    ? (task.durationSeconds < 60 ? `${Math.round(task.durationSeconds)} s` : `${Math.round(task.durationSeconds / 60)} min`)
    : '—'
  const usageText = task?.usage?.totalTokens != null
    ? `${Number(task.usage.totalTokens).toLocaleString()} tokens${task.cost?.usd != null ? ` · ${dollars(task.cost.usd)}` : ''}`
    : task?.cost?.usd != null ? dollars(task.cost.usd) : 'Not reported'

  const runDeliveryAction = async (fn, successMsg) => {
    state.actionError = ''
    state.actionNotice = ''
    render()
    try {
      await fn()
      await scope.open(ui.api, project.id, { force: true })
      state.actionNotice = successMsg
    } catch (err) {
      state.actionError = err.message
    }
    render()
  }

  const attachForm = row.canAttachPr && (!delivery || delivery.headSha !== task.headCommit) && (() => {
    const input = el('input', { type: 'url', name: 'url', required: true, placeholder: 'https://github.com/owner/repo/pull/123', 'aria-label': 'GitHub pull request URL' })
    const btn = el('button', { type: 'submit', class: 'plain' }, 'Attach verified PR')
    const f = el('form', { class: 'wb-inline-form' }, input, btn)
    f.addEventListener('submit', event => {
      event.preventDefault()
      if (!input.value.trim()) return
      runDeliveryAction(() => ui.api(`/api/tasks/${task.id}/pull-request`, { method: 'POST', body: { url: input.value.trim() } }), 'Pull request verified and linked.')
    })
    return el('div', { class: 'wb-block' },
      el('small', { class: 'block' }, `Publish branch ${task.branch} from NightShift Mac → Worktrees${row.issue ? ` (include Closes #${row.issue.number})` : ''}, then link its PR:`),
      f)
  })()

  const confirmForm = row.canConfirmMerge && delivery && (() => {
    const noteInput = el('input', { type: 'text', name: 'note', maxlength: 500, placeholder: 'Verification note (optional)', 'aria-label': 'Merge confirmation note' })
    const disabled = delivery.ciState !== 'passed' || Boolean(delivery.mismatchReason)
    const btn = el('button', {
      type: 'submit', disabled,
      title: disabled ? 'Required CI must be green on the current SHA before confirming merge.' : 'Confirm merge readiness as second participant'
    }, 'Confirm merge')
    const f = el('form', { class: 'wb-inline-form' }, noteInput, btn)
    f.addEventListener('submit', event => {
      event.preventDefault()
      runDeliveryAction(() => ui.api(`/api/tasks/${task.id}/confirm-merge`, {
        method: 'POST', body: { headCommit: delivery.headSha, note: noteInput.value.trim() }
      }), 'Second-participant merge confirmation recorded.')
    })
    return el('div', { class: 'wb-block' },
      el('strong', {}, 'Second-participant confirmation'),
      disabled && el('small', { class: 'block error' }, `Blocked until required CI passes on ${delivery.headSha.slice(0, 12)} (now ${delivery.ciState}).`),
      f)
  })()

  const renderLogTab = () => {
    if (!task) {
      return el('div', { class: 'wb-block' },
        el('p', { class: 'hint' }, 'No task has run for this work item yet.'),
        row.itemId && el('button', { type: 'button', class: 'plain', onclick: () => ui.openObject('item', row.itemId) }, 'Open work item to start'))
    }
    if (!row.canOpenTask) {
      return el('div', { class: 'wb-block' },
        el('p', { class: 'hint' }, `Teammate task #${task.number} (${task.status}) on ${task.computer.name}. Private raw terminal output stays with its owner.`),
        task.statusReason && el('p', { class: 'note' }, task.statusReason),
        task.summary && el('pre', { class: 'wb-log' }, task.summary))
    }
    const ls = scope.logState()
    if (!ls || ls.taskId !== task.id) {
      scope.loadTaskLog(ui.api, task.id).then(() => render())
      return el('p', { class: 'hint', role: 'status' }, 'Loading task log…')
    }
    if (ls.loading) return el('p', { class: 'hint', role: 'status' }, 'Loading task log…')
    if (ls.error) return el('p', { class: 'error', role: 'alert' }, ls.error)
    const lines = (ls.task?.events ?? []).map(ev => {
      const d = ev.body?.data ?? {}
      const label = ev.kind === 'progress' ? (d.type === 'command' ? `$ ${d.text}` : d.text || 'progress')
        : ev.kind === 'test_finished' ? `Test exit ${d.exitCode}`
          : ev.kind === 'checkpoint' ? `Checkpoint ${d.commit?.slice(0, 10) ?? ''}`
            : `${ev.kind}${d.branch ? ` (${d.branch})` : ''}`
      return `[${ev.seq}] ${label}`
    })
    const testOut = ls.task?.attempts?.at(-1)?.result?.test?.output
    const rawOut = (ls.outputs ?? []).map(o => o.output).join('\n')
    const combined = [lines.join('\n'), testOut ? `\n--- Test output ---\n${testOut}` : '', rawOut ? `\n--- Output ---\n${rawOut}` : '']
      .filter(Boolean).join('\n').trim() || 'No log lines recorded yet.'
    return el('div', { class: 'wb-block' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, `Task #${task.number} log`),
        el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'plain', onclick: () => scope.loadTaskLog(ui.api, task.id, { force: true }).then(() => render()) }, icon('refresh-cw', 12), ' Reload'),
        el('button', { type: 'button', class: 'plain', onclick: () => ui.openProjectTask(task.id) }, icon('maximize-2', 12), ' Full task')),
      el('pre', { class: 'wb-log', tabindex: '0', 'aria-label': `Execution log for task ${task.number}` }, combined))
  }

  const renderDetailsTab = () => [
    row.issue && el('div', { class: 'wb-block' },
      el('div', { class: 'ws-row wrap' },
        el('a', { href: row.issue.url, target: '_blank', rel: 'noopener noreferrer' }, `${row.issue.repository}#${row.issue.number}`),
        el('span', { class: `ws-chip ${row.issue.state === 'closed' ? 'ok' : 'run'}` }, `Issue ${row.issue.state}`),
        ...(row.labels ?? []).map(l => el('span', { class: 'ws-chip' }, l)))),
    row.description && el('p', { class: 'wb-desc' }, row.description.slice(0, 500) + (row.description.length > 500 ? '…' : '')),
    el('dl', { class: 'identity-grid' },
      el('dt', {}, 'Initiator'), el('dd', {}, row.initiator || 'Not recorded'),
      el('dt', {}, 'Computer'), el('dd', {}, row.computer
        ? el('button', { type: 'button', class: 'link wb-inline-link', onclick: () => ui.openComputer(row.computer.id) },
            `${row.computer.name}${row.computer.online ? '' : ' (offline)'}`)
        : '—'),
      el('dt', {}, 'Agent'), el('dd', {}, row.agent ? `${ui.agentName(row.agent)}${task?.model ? ` (${task.model})` : ''}` : '—'),
      el('dt', {}, 'GitHub PR author'), el('dd', {}, delivery?.githubAuthor ? `@${delivery.githubAuthor}` : '—'),
      el('dt', {}, 'Duration & usage'), el('dd', {}, `${durationText} · ${usageText}`),
      task?.branch && [el('dt', {}, 'Branch'), el('dd', {}, el('code', {}, task.branch))],
      task?.headCommit && [el('dt', {}, 'Checked SHA'), el('dd', {}, el('code', {}, task.headCommit.slice(0, 12)))]),
    environments.length > 0 && el('div', { class: 'wb-block' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, 'Environments & served revision'),
        el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('deployments') }, icon('activity', 12), ' Deployments')),
      el('ul', { class: 'ci-check-list' }, environments.map(env => {
        const obs = env.latest
        const tone = obs?.qualifiesGate ? 'ok' : obs ? 'bad' : 'wait'
        const detail = obs
          ? `${obs.observedSha ? obs.observedSha.slice(0, 10) : 'unknown'} (${obs.comparison}) · health ${obs.healthReady === true ? 'ready' : obs.healthReady === false ? 'fail' : 'unknown'}`
          : 'Not probed yet'
        return el('li', {},
          el('span', {}, el('strong', {}, env.name), ` · ${detail}`),
          el('span', { class: `ws-chip ${tone}` }, obs?.qualifiesGate ? 'Verified' : obs?.smokeOutcome || 'Pending'))
      }))),
    task?.statusReason && el('p', { class: 'note' }, task.statusReason),
    delivery && el('div', { class: `wb-block delivery-status ci-${delivery.ciState}` },
      el('div', { class: 'ws-row wrap' },
        el('a', { href: delivery.url, target: '_blank', rel: 'noopener noreferrer' }, icon('git-pull-request', 13), ` PR #${delivery.number}`),
        el('span', { class: `ws-chip ${delivery.state === 'merged' ? 'ok' : delivery.state === 'closed' ? 'bad' : 'run'}` }, delivery.draft ? 'draft' : delivery.state),
        el('span', { class: `ws-chip ${row.ci.tone}` }, row.ci.label),
        el('span', { class: 'grow' }),
        el('button', {
          type: 'button', class: 'ib', title: 'Sync PR, reviews and CI from GitHub', 'aria-label': 'Sync PR and CI from GitHub',
          onclick: () => runDeliveryAction(() => ui.api(`/api/tasks/${task.id}/pull-request/sync`, { method: 'POST' }), 'PR, reviews and CI synced.')
        }, icon('refresh-cw', 13))),
      delivery.mismatchReason && el('p', { class: 'error', role: 'alert' }, `Mismatch: ${delivery.mismatchReason}`),
      delivery.ciError && el('p', { class: 'error', role: 'alert' }, `CI error: ${delivery.ciError}`),
      delivery.ciChecks?.length > 0 && el('ul', { class: 'ci-check-list' }, delivery.ciChecks.map(c => el('li', {},
        c.htmlUrl ? el('a', { href: c.htmlUrl, target: '_blank', rel: 'noopener noreferrer' }, c.name) : el('span', {}, c.name),
        ' ', el('span', { class: `ws-chip ${c.state === 'passed' ? 'ok' : c.state === 'failed' || c.state === 'unavailable' ? 'bad' : 'wait'}` },
          `${c.rawState || c.state}${c.required ? ' (required)' : ''}`)))),
      delivery.reviews?.length > 0 && el('ul', { class: 'ci-check-list' }, delivery.reviews.map(r => el('li', {},
        `@${r.author}: `, el('strong', {}, r.state), r.stale ? ' (stale SHA)' : ''))),
      delivery.secondReviewer && el('p', { class: 'note' },
        `Confirmed for merge by ${delivery.secondReviewer.name} on `, el('code', {}, delivery.secondReviewer.headSha.slice(0, 12))),
      delivery.mergeCommitSha && el('p', {}, 'Merged as ', el('code', {}, delivery.mergeCommitSha.slice(0, 12)),
        delivery.mergedBy ? ` by @${delivery.mergedBy}` : '',
        delivery.closesIssueNumber ? (delivery.issueClosed === true ? ` · Issue #${delivery.closesIssueNumber} closed` : ` · Issue #${delivery.closesIssueNumber} still open`) : '')),
    attachForm,
    confirmForm,
    el('div', { class: 'actions' },
      row.itemId && el('button', { type: 'button', class: 'plain', onclick: () => ui.openObject('item', row.itemId) }, icon('clipboard-list', 13), ` Open Item #${row.itemNumber}`),
      row.canOpenTask && el('button', { type: 'button', class: 'plain', onclick: () => ui.openProjectTask(task.id) }, icon('list-checks', 13), ` Open Task #${task.number}`),
      row.itemId && ['ready', 'implementing'].includes(row.state) && el('button', {
        type: 'button', class: 'plain',
        onclick: () => { cockpit.preselectWorkItems([row.itemId]); ui.setFacet('cockpit') }
      }, icon('workflow', 13), ' Cockpit'),
      row.itemId && el('button', {
        type: 'button', class: 'plain',
        onclick: () => { discussions.openForWorkItem(row.itemId); ui.setFacet('discussions') }
      }, icon('messages-square', 13), ' Discuss'),
      el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('qa') }, icon('shield', 13), ' QA'),
      el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('files') }, icon('file-text', 13), ' Files'),
      el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('usage') }, icon('chart-column', 13), ' Usage'),
      prUrl && el('a', { class: 'button-link', href: prUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('external-link', 13), ` PR #${prNumber}`),
      row.canSyncPr && !delivery && el('button', {
        type: 'button', class: 'plain',
        onclick: () => runDeliveryAction(() => ui.api(`/api/tasks/${task.id}/pull-request/sync`, { method: 'POST' }), 'PR synced from GitHub.')
      }, icon('refresh-cw', 13), ' Sync PR & CI'))
  ].filter(Boolean)

  return el('aside', { class: 'ws-card wb-detail', 'aria-label': `Details for ${row.title}` },
    el('div', { class: 'wb-detail-head' },
      el('button', {
        type: 'button', class: 'plain wb-back-btn',
        onclick: returnToRowList
      }, icon('chevron-left', 14), ' Back to queue'),
      el('div', { class: 'wb-detail-tabs', role: 'tablist', 'aria-label': 'Detail view' },
        el('button', {
          type: 'button', role: 'tab', class: 'plain', 'data-tab': 'details', 'aria-selected': String(state.detailTab === 'details'),
          onclick: () => selectRow(row, { tab: 'details', openNarrow: state.narrowDetail })
        }, 'Details'),
        el('button', {
          type: 'button', role: 'tab', class: 'plain', 'data-tab': 'log', 'aria-selected': String(state.detailTab === 'log'),
          onclick: () => selectRow(row, { tab: 'log', openNarrow: state.narrowDetail })
        }, icon('terminal', 12), ' Log'))),
    el('h2', { class: 'wb-full-title' }, `${row.issueRef} · ${row.title} `, el('span', { class: `ws-chip ${row.stateTone}` }, row.state)),
    state.actionError && el('p', { class: 'error', role: 'alert' }, state.actionError),
    state.actionNotice && el('p', { class: 'note', role: 'status' }, state.actionNotice),
    ...(state.detailTab === 'log' ? [renderLogTab()] : renderDetailsTab()))
}

/** Compact IDE-like project workbench: sticky-header table + adjacent detail/log pane (Wave REQ-001). */
function workbenchSection (project, workbench) {
  const { el } = ui
  const rows = workbench?.rows ?? []
  const remembered = state.selectedRowId || scope.recall(ui.panel?.(), 'selectedRowId', '')
  if (!state.selectedRowId && remembered && rows.some(r => r.id === remembered)) {
    state.selectedRowId = remembered
    state.detailTab = scope.recall(ui.panel?.(), 'detailTab', 'details')
    state.narrowDetail = Boolean(scope.recall(ui.panel?.(), 'narrowDetail', false))
  }
  const selected = rows.find(r => r.id === state.selectedRowId) ?? rows[0] ?? null
  if (selected && !state.selectedRowId) state.selectedRowId = selected.id

  const tableContent = scope.loading() && !workbench
    ? el('p', { class: 'hint wb-empty', role: 'status' }, 'Loading project queue…')
    : scope.error() && !workbench
      ? el('div', { class: 'wb-empty', role: 'alert' },
        el('p', { class: 'error' }, scope.error()),
        el('button', { type: 'button', class: 'plain', onclick: () => recheckProject(project.id) }, 'Retry'))
      : !rows.length
        ? el('div', { class: 'wb-empty' },
          el('p', { class: 'hint' }, 'No work items or tasks in this project yet.'),
          el('div', { class: 'actions' },
            el('button', { type: 'button', 'data-focus': 'wb-empty-import', onclick: () => setImporting(true, 'wb-empty-import') }, icon('download', 13), ' Import GitHub issue'),
            el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('tasks') }, icon('play', 13), ' New task')))
        : el('div', { class: 'ws-table-wrap', role: 'region', 'aria-label': 'Project queue', tabindex: '0' },
          el('table', { class: 'wb-table' },
            el('colgroup', {},
              el('col', { class: 'col-issue' }), el('col', { class: 'col-title' }), el('col', { class: 'col-state' }),
              el('col', { class: 'col-person' }), el('col', { class: 'col-computer' }), el('col', { class: 'col-ci' }),
              el('col', { class: 'col-actions' })),
            el('thead', {}, el('tr', {},
              el('th', { scope: 'col', class: 'wb-num col-issue' }, 'Issue'),
              el('th', { scope: 'col', class: 'col-title' }, 'Title'),
              el('th', { scope: 'col', class: 'col-state' }, 'State'),
              el('th', { scope: 'col', class: 'col-person' }, 'Person'),
              el('th', { scope: 'col', class: 'col-computer' }, 'Computer'),
              el('th', { scope: 'col', class: 'col-ci' }, 'CI / PR'),
              el('th', { scope: 'col', class: 'wb-actions-col col-actions' }, 'Actions'))),
            el('tbody', {}, rows.map(row => {
              const isSelected = selected?.id === row.id
              const prUrl = row.task?.delivery?.url ?? row.task?.pullRequest?.url ?? null
              const prNum = row.task?.delivery?.number ?? row.task?.pullRequest?.number ?? null
              const personTitle = row.githubAuthor && row.initiator && row.githubAuthor !== row.initiator
                ? `Initiator: ${row.initiator} · GitHub PR author: @${row.githubAuthor}`
                : (row.initiator || row.githubAuthor || '—')
              const ciText = prNum ? `#${prNum} · ${row.ci.label}` : row.ci.label
              const menuOpen = state.rowMenu === row.id
              return el('tr', {
                class: isSelected ? 'selected' : '',
                'aria-selected': String(isSelected),
                onclick: event => {
                  if (event.target.closest('a, button, .wb-more-wrap')) return
                  selectRow(row, { tab: state.detailTab, openNarrow: true })
                }
              },
              el('td', { class: 'wb-num col-issue', 'data-label': 'Issue' }, row.issueRef),
              el('td', { class: 'wb-title-cell col-title', 'data-label': 'Title' },
                el('button', {
                  type: 'button', class: 'wb-row-btn', title: row.title,
                  'data-row-id': row.id, 'data-focus': `wb-row-${row.id}`, 'aria-current': isSelected ? 'true' : null,
                  onclick: () => selectRow(row, { tab: 'details', openNarrow: true })
                }, row.title)),
              el('td', { class: 'col-state', 'data-label': 'State', title: row.state }, el('span', { class: `ws-chip ${row.stateTone}`, title: row.state }, row.state)),
              el('td', { class: 'col-person', 'data-label': 'Person', title: personTitle },
                el('span', { class: 'wb-ellipsis' }, row.initiator || (row.githubAuthor ? `@${row.githubAuthor}` : '—'))),
              el('td', { class: 'col-computer', 'data-label': 'Computer', title: row.computer ? `${row.computer.name}${row.computer.online ? ' (online)' : ' (offline)'}` : 'No computer assigned' },
                el('span', { class: `wb-ellipsis${row.computer && !row.computer.online ? ' wb-offline' : ''}` },
                  row.computer ? `${row.computer.name}${row.computer.online ? '' : ' (off)'}` : '—')),
              el('td', { class: 'col-ci', 'data-label': 'CI / PR', title: row.ci.error || ciText },
                el('span', { class: `ws-chip ${row.ci.tone}`, title: row.ci.error || ciText }, ciText)),
              el('td', { class: 'wb-actions-cell col-actions', 'data-label': 'Actions' },
                el('div', { class: 'wb-row-actions' },
                  el('button', {
                    type: 'button', class: 'ib', title: `Open log for ${row.issueRef}`, 'aria-label': `Open log for ${row.issueRef}`,
                    onclick: () => selectRow(row, { tab: 'log', openNarrow: true })
                  }, icon('terminal', 13)),
                  prUrl && el('a', {
                    class: 'ib', href: prUrl, target: '_blank', rel: 'noopener noreferrer',
                    title: `Open PR #${prNum} on GitHub`, 'aria-label': `Open PR #${prNum} on GitHub`
                  }, icon('git-pull-request', 13)),
                  el('span', { class: 'wb-more-wrap' },
                    el('button', {
                      type: 'button', class: 'ib', title: `More actions for ${row.issueRef}`, 'aria-label': `More actions for ${row.issueRef}`,
                      'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen),
                      onclick: () => { state.rowMenu = menuOpen ? null : row.id; render() }
                    }, icon('ellipsis', 13)),
                    menuOpen && el('div', { class: 'menu wb-row-menu', role: 'menu' },
                      row.itemId && el('button', { type: 'button', class: 'row', role: 'menuitem', onclick: () => { state.rowMenu = null; ui.openObject('item', row.itemId) } }, icon('clipboard-list', 14), el('b', {}, `Open Item #${row.itemNumber}`)),
                      row.canOpenTask && el('button', { type: 'button', class: 'row', role: 'menuitem', onclick: () => { state.rowMenu = null; ui.openProjectTask(row.task.id) } }, icon('list-checks', 14), el('b', {}, `Open Task #${row.task.number}`)),
                      row.computer && el('button', { type: 'button', class: 'row', role: 'menuitem', onclick: () => { state.rowMenu = null; ui.openComputer(row.computer.id) } }, icon('monitor', 14), el('b', {}, `Open ${row.computer.name}`)),
                      row.issue && el('a', { class: 'row', role: 'menuitem', href: row.issue.url, target: '_blank', rel: 'noopener noreferrer', onclick: () => { state.rowMenu = null } }, icon('external-link', 14), el('b', {}, `GitHub Issue #${row.issue.number}`)),
                      row.canSyncPr && el('button', {
                        type: 'button', class: 'row', role: 'menuitem',
                        onclick: async () => {
                          state.rowMenu = null
                          await ui.api(`/api/tasks/${row.task.id}/pull-request/sync`, { method: 'POST' }).catch(err => { state.actionError = err.message })
                          await scope.open(ui.api, project.id, { force: true })
                          render()
                        }
                      }, icon('refresh-cw', 14), el('b', {}, 'Sync PR & CI')))))))
            }))))

  return el('section', { class: `ws-workbench${state.narrowDetail ? ' narrow-detail' : ''}`, 'aria-label': 'Project workbench' },
    el('div', { class: 'ws-card wb-list-pane' },
      el('div', { class: 'ws-row wrap wb-list-head' },
        el('h2', {}, 'Queue'),
        el('small', { class: 'hint' }, `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`),
        el('span', { class: 'grow' }),
        el('button', {
          type: 'button', class: 'plain',
          onclick: () => {
            const readyIds = state.checkedItemIds.length
              ? state.checkedItemIds
              : rows.filter(r => r.itemId && ['ready', 'implementing'].includes(r.state)).map(r => r.itemId)
            cockpit.preselectWorkItems(readyIds)
            ui.setFacet('cockpit')
          }
        }, icon('workflow', 13), state.checkedItemIds.length ? ` Launch ${state.checkedItemIds.length} in Cockpit` : ' Pilot queue'),
        el('button', {
          type: 'button', class: 'plain', 'data-focus': 'wb-btn-import',
          onclick: () => setImporting(!state.importing, 'wb-btn-import')
        }, icon('download', 13), ' Import issue'),
        el('button', {
          type: 'button', class: 'plain',
          onclick: () => { ui.setFacet('tasks'); setTimeout(() => $('instruction')?.focus(), 500) }
        }, icon('plus', 13), ' New task')),
      tableContent),
    workbenchDetailPane(project, selected, workbench?.environments ?? []))
}

function overviewPage (project, summary, overview, { sharedTasks, workbench }) {
  const { el } = ui
  return [
    state.manager && !summary.manager && managerForm(project, summary, overview),
    readinessStrip(project, workbench),
    state.importing && work.githubImportPanel(project.id, {
      compact: true,
      autoFocus: true,
      onClose: () => setImporting(false),
      onImported: async res => {
        state.importing = false
        state.importReturnFocus = ''
        await scope.open(ui.api, project.id, { force: true })
        state.selectedRowId = `item-${res.id}`
        state.detailTab = 'details'
        scope.remember(ui.panel?.(), 'selectedRowId', state.selectedRowId)
        render()
      }
    }),
    workbenchSection(project, workbench),
    tiles(project, summary, overview),
    managerCard(summary, overview),
    sharedTaskCard(sharedTasks),
    el('div', { class: 'ws-cols' },
      el('section', { class: 'ws-card' }, el('h3', {}, 'Agents and tasks', el('span', { class: 'grow' }),
        el('button', { class: 'ib go', title: 'New task', 'aria-label': 'New task', onclick: () => { ui.setFacet('tasks'); setTimeout(() => $('instruction')?.focus(), 500) } }, icon('plus', 14))),
        taskList(summary, overview)),
      el('section', { class: 'ws-card' }, el('h3', {}, 'Repositories', el('span', { class: 'grow' }),
        el('button', { class: 'ib go', title: 'Add a repository', 'aria-label': 'Add a repository', onclick: () => openSection('repositories') }, icon('plus', 14))),
        repositoryList(project, summary)))
  ]
}

// Repositories, computers, agents ----------------------------------------------------------------------------------

function repositoriesSection (project, summary, overview) {
  const { el } = ui
  const computers = overview.devices.filter(d => !d.revoked_at)
  const spare = overview.everything.filter(r => !r.project_id)
  const existing = spare.length
    ? el('select', { 'aria-label': 'Add an existing repository' },
      el('option', { value: '' }, 'Add an existing repository…'), spare.map(r => el('option', { value: r.id }, `${r.name} on ${r.device}`)))
    : null
  existing?.addEventListener('change', () => existing.value &&
    ui.act(() => ui.api(`/api/repositories/${existing.value}/project`, { method: 'PUT', body: { projectId: project.id } })))
  const asked = overview.requests.filter(q => q.project_id === project.id)
  const preparation = state.preparation
  const prepare = computers.length && summary.projectRepositories.length
    ? work.form(`prepare-${project.id}`, 'Prepare on this computer', [
        work.field('Computer', el('select', { name: 'deviceId' }, computers.map(d => el('option', { value: d.id }, d.name))))
      ], async ({ deviceId }) => { state.preparation = await post(`/api/projects/${project.id}/prepare`, { deviceId }) })
    : el('p', { class: 'hint' }, computers.length ? 'Add a repository to this project first.' : 'Pair your computer first.')
  return [
    el('section', { class: 'ws-card' }, el('h3', {}, 'Prepare project'), prepare,
      preparation && el('div', { role: 'status' }, el('p', {}, 'Project folder ', el('code', {}, preparation.folder)),
        preparation.ready.length > 0 && el('p', {}, `Already here: ${preparation.ready.join(', ')}`),
        preparation.waiting.length > 0 && el('p', {}, `Queued: ${preparation.waiting.join(', ')}. See the latest results below.`),
        preparation.needsAttention.length > 0 && el('p', { class: 'hint' },
          `Add these repositories individually: ${preparation.needsAttention.join(', ')}`))),
    el('section', { class: 'ws-card' }, repositoryList(project, summary, { editable: true }), existing),
    el('section', { class: 'ws-card' }, el('h3', {}, 'Add a repository'), projects.addForm(project.id, computers, { open: true, deviceId: state.addDevice })),
    asked.length > 0 && el('section', { class: 'ws-card' }, el('h3', {}, 'Recently requested'), projects.requestsList(asked))
  ]
}

function analyzerGrantsCard (project, grantsData) {
  const { el, act } = ui
  const grants = grantsData?.grants ?? []
  const prepares = grantsData?.prepareRequests ?? []
  const members = (grantsData?.members ?? []).filter(m => m.id !== ui.overview().accountId)
  const ownDevices = grantsData?.ownDevices ?? []
  const repos = grantsData?.repositories ?? []
  const deviceRuns = grantsData?.deviceRuns ?? []

  const devSel = el('select', { name: 'deviceId', 'aria-label': 'Computer to lend' }, ownDevices.map(d => el('option', { value: d.id }, `${d.name}${d.online ? '' : ' (offline)'}`)))
  const repoSel = el('select', { name: 'projectRepositoryId', 'aria-label': 'Repository to allow' }, repos.map(r => el('option', { value: r.id }, r.name)))
  const memSel = el('select', { name: 'grantee', 'aria-label': 'Project member' }, members.map(m => el('option', { value: m.id }, m.name)))

  const grantForm = ownDevices.length && repos.length && members.length
    ? el('form', { class: 'ws-form' },
        el('div', { class: 'ws-fields' },
          el('label', {}, 'Your Mac', devSel),
          el('label', {}, 'Repository', repoSel),
          el('label', {}, 'Project member', memSel)),
        el('div', { class: 'actions' }, el('button', { type: 'submit' }, 'Grant Code Analyzer access (code.analyze.read)')))
    : el('p', { class: 'hint' }, !members.length ? 'Invite a project member to grant read-only Code Analyzer access.' : 'Pair a Mac and add a repository to grant access.')

  grantForm.addEventListener?.('submit', event => {
    event.preventDefault()
    act(async () => {
      await ui.api(`/api/projects/${project.id}/xray/grants`, {
        method: 'POST',
        body: { deviceId: devSel.value, projectRepositoryId: repoSel.value, grantee: memSel.value }
      })
      ui.notice('Code Analyzer grant saved')
    })
  })

  return el('section', { class: 'ws-card', 'aria-label': 'Code Analyzer access grants' },
    el('h3', {}, icon('shield', 14), ' Code Analyzer access (F06 / F23)'),
    el('p', { class: 'hint' }, 'Lend strictly read-only static code analysis (code.analyze.read) on one of your Macs for a single bound repository. Never grants shell, AI model, subscription or GitHub write access.'),
    grantForm,
    grants.length > 0 && el('ul', { class: 'ws-list' }, grants.map(g => el('li', {},
      el('div', { class: 'g' },
        el('b', {}, `${g.deviceName} → ${g.granteeName} · ${g.repositoryName}`),
        el('small', {}, `Owner: ${g.ownerName} · Copy: ${g.copyLabel || 'not prepared'} · ${g.capability} v${g.version}${g.revokedAt ? ` · revoked (${g.revokedReason || 'revoked'})` : ' · active'}`)),
      g.active && g.ownerAccountId === ui.overview().accountId && el('button', {
        type: 'button', class: 'plain danger',
        onclick: () => act(() => ui.api(`/api/xray/grants/${g.id}/revoke`, { method: 'POST', body: { reason: 'Revoked from Settings' } }))
      }, 'Revoke')))),
    prepares.filter(p => p.status === 'pending').length > 0 && el('div', { class: 'wb-block' },
      el('strong', {}, 'Pending repository preparation requests'),
      el('ul', { class: 'ws-list' }, prepares.filter(p => p.status === 'pending').map(p => el('li', {},
        el('div', { class: 'g' },
          el('b', {}, `${p.requesterName} requested ${p.repositoryName} on ${p.deviceName}`),
          el('small', {}, `Selection: ${p.selection?.selectorKind || 'branch'} ${p.selection?.selectorValue || ''}`)),
        p.ownerAccountId === ui.overview().accountId && el('div', { class: 'actions' },
          el('button', { type: 'button', onclick: () => act(() => ui.api(`/api/xray/prepare-requests/${p.id}/answer`, { method: 'POST', body: { approve: true } })) }, 'Approve & prepare'),
          el('button', { type: 'button', class: 'plain danger', onclick: () => act(() => ui.api(`/api/xray/prepare-requests/${p.id}/answer`, { method: 'POST', body: { approve: false } })) }, 'Decline')))))),
    deviceRuns.length > 0 && el('div', { class: 'wb-block' },
      el('strong', {}, 'Guest analysis runs on your Macs (metadata only)'),
      el('ul', { class: 'ws-list' }, deviceRuns.map(r => el('li', {},
        el('div', { class: 'g' },
          el('b', {}, `${r.initiatorName} · ${r.repositoryName} @ ${String(r.resolvedSha).slice(0, 12)}`),
          el('small', {}, `${r.deviceName} · ${r.status}${r.grantVersion ? ` · grant v${r.grantVersion}` : ''}`)),
        ['queued', 'running'].includes(r.status) && el('button', {
          type: 'button', class: 'plain danger',
          onclick: () => act(() => ui.api(`/api/xray/runs/${r.id}/cancel`, { method: 'POST' }))
        }, 'Stop'))))))
}

function computersSection (project, summary, overview, { grantsData } = {}) {
  const { el } = ui
  const holding = overview.devices.filter(d => !d.revoked_at && (summary.computers.includes(d.id) || summary.manager?.device_id === d.id))
  const grantsCard = analyzerGrantsCard(project, grantsData)
  if (!holding.length) {
    return [grantsCard, el('p', { class: 'hint' }, 'No computer holds this project yet. Add a repository and choose the computer. Computers are paired and removed on the Computers page of the site.')]
  }
  return [
    grantsCard,
    el('p', { class: 'hint' }, 'A project lives in a folder of each computer that works on it: the manager runs there and new repositories are cloned into it.'),
    ...holding.map(device => {
      const mine = {
        ...summary,
        repositories: summary.repositories.filter(r => r.device_id === device.id),
        projectRepositories: (summary.projectRepositories ?? [])
          .map(r => ({ ...r, clones: r.clones.filter(c => c.device_id === device.id) }))
          .filter(r => r.clones.length > 0)
      }
      return el('section', { class: 'ws-card' },
        el('h3', {}, el('i', { class: `ws-state ${device.online ? 'on' : ''}` }), device.name, chip(device.online ? 'online' : `offline since ${new Date(device.last_seen_at ?? Date.now()).toLocaleTimeString()}`, device.online ? 'ok' : ''),
          el('span', { class: 'grow' }),
          el('button', { class: 'ib', title: 'Open the computer', 'aria-label': `Open ${device.name}`, onclick: () => ui.openComputer(device.id) }, icon('monitor', 14))),
        el('div', { class: 'ws-folder' }, el('span', {}, 'Project folder'), el('code', {}, `<working folder>/${project.folder}`)),
        mine.repositories.length ? repositoryList(project, mine) : el('p', { class: 'hint' }, 'No repository of the project here.'),
        el('div', { class: 'ws-row wrap' },
          summary.manager?.device_id === device.id && chip('holds the project manager'),
          el('span', { class: 'grow' }),
          el('button', { class: 'plain', onclick: () => { state.adding = true; state.addDevice = device.id; openSection('repositories') } }, icon('git-branch', 13), ' Add repository here')))
    })
  ]
}

function agentsPage (project, summary, overview) {
  const { el } = ui
  const running = new Set(summary.active.map(a => a.id))
  const finished = overview.tasks.filter(t => !running.has(t.id) && ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(t.status)).slice(0, 8)
  return [
    state.manager && !summary.manager && managerForm(project, summary, overview),
    managerCard(summary, overview),
    el('section', {}, el('h2', {}, 'Working now'),
      ...(summary.active.length ? summary.active.map(ui.activityCard) : [el('p', { class: 'hint' }, 'No agent of this project is working.')])),
    finished.length > 0 && el('section', {}, el('h2', {}, 'Finished lately'),
      el('ul', { class: 'ws-list' }, finished.map(t => el('li', { class: 'link', onclick: () => ui.openProjectTask(t.id) },
        chipFor(t), el('div', { class: 'g' }, el('b', {}, `#${t.number} ${t.instruction.slice(0, 70)}`), el('small', {}, `${t.repository} · ${agoOf(t.updated_at ?? t.created_at)}`))))))
  ]
}

// Settings ---------------------------------------------------------------------------------------------------------

async function loadBudgets () {
  if (Date.now() - budgets.at < BUDGET_MS) return
  budgets = { at: Date.now(), list: budgets.list }
  budgets = { at: Date.now(), list: (await ui.api('/api/budgets')).budgets }
}

const changed = promise => promise.finally(() => { budgets.at = 0 })

const costs = { projectId: null, at: 0, totals: [], plans: [], people: [] }

async function loadCosts (project) {
  if (costs.projectId === project.id && Date.now() - costs.at < BUDGET_MS) return
  const [{ totals }, { plans }, { members: people }] = await Promise.all([
    project.joined ? { totals: [] } : ui.api(`/api/usage?${new URLSearchParams({ project: project.id, group: 'project' })}`),
    project.joined ? { plans: [] } : ui.api(`/api/projects/${project.id}/subscription-limits`),
    ui.api(`/api/projects/${project.id}/member-usage`)
  ])
  Object.assign(costs, { projectId: project.id, at: Date.now(), totals, plans, people })
}

const tokens = value => value === null || value === undefined ? 'unknown' : value.toLocaleString()
const runTime = seconds => !seconds ? '—' : seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`

/** What the repositories of the project have cost so far, by repository. */
function spendCard (project) {
  const { el } = ui
  const rows = costs.projectId === project.id ? costs.totals : []
  const priced = rows.filter(t => t.usd !== null)
  const sum = key => rows.reduce((total, t) => total + (t[key] ?? 0), 0)
  const columns = ['Repository', 'Attempts', 'API equivalent (estimate)', 'Tokens', 'Run time']
  const cells = values => values.map((value, i) => el('td', { 'data-label': columns[i] }, String(value)))
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Spend so far'),
    rows.length ? el('table', { class: 'ws-costs' },
      el('tr', {}, columns.map(h => el('th', { scope: 'col' }, h))),
      rows.map(t => el('tr', {}, cells([t.key, t.attempts, `${dollars(t.usd)}${t.unpriced ? ` (${t.unpriced} unpriced)` : ''}`, tokens(t.totalTokens), runTime(t.seconds)]))),
      el('tr', { class: 'total' }, cells(['All', sum('attempts'), dollars(priced.length ? priced.reduce((total, t) => total + t.usd, 0) : null), tokens(sum('totalTokens')), runTime(sum('seconds'))])))
      : el('p', { class: 'hint' }, 'Nothing has been spent on this project yet.'),
    el('p', { class: 'hint' }, 'A total counts only attempts that reported a reading. The costs of every project together are under Usage at the top of the site.'))
}

function memberCostsCard (project) {
  const { el } = ui
  const rows = costs.projectId === project.id ? costs.people : []
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Spend by member'),
    rows.length ? el('ul', { class: 'ws-list' }, rows.map(row => el('li', {},
      el('div', { class: 'g' }, el('b', {}, row.name), el('small', {},
        `${row.attempts} attempts${row.unpriced ? ` · ${row.unpriced} unpriced` : ''}`)),
      el('small', {}, dollars(row.usd))))) : el('p', { class: 'hint' }, 'No completed shared attempts yet.'))
}

function subscriptionsCard (project) {
  const { el } = ui
  const rows = costs.projectId === project.id ? costs.plans : []
  if (!rows.length) return null
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Subscriptions'),
    el('ul', { class: 'ws-list' }, rows.map(plan => el('li', {},
      el('div', { class: 'g' }, el('b', {}, plan.name),
        el('small', {}, `${ui.agentName(plan.agent)} on ${plan.computer}`)),
      el('small', {}, activePlanLimit(plan) ?? 'No active plan limit reported')))))
}

function limitsCard (project) {
  const { el, act } = ui
  const mine = budgets.list.filter(b => b.scope === 'project_total' && (b.scope_key === project.id || !b.scope_key))
  const items = mine.map(b => {
    const bucket = b.buckets.find(x => x.bucket === project.id)
    const used = bucket?.used ?? 0
    const held = bucket?.held ?? 0
    const round = n => Number(n.toFixed(6))
    return el('li', {},
      el('div', { class: 'g' },
        el('b', {}, `${b.amount} ${UNITS[b.metric]} in total${b.scope_key ? '' : ' (every project)'}`),
        el('small', {}, `${round(used)} used · ${round(held)} held · ${round(b.amount - used - held)} left · holds ${b.per_step} per step`)),
      work.form(`limit-${b.id}`, 'Change', [el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true, 'aria-label': 'New limit', placeholder: 'New limit' })],
        values => changed(ui.api(`/api/budgets/${b.id}`, { method: 'PATCH', body: values }))),
      el('button', { class: 'ib stop', title: 'Remove the limit', 'aria-label': 'Remove the limit', onclick: () => act(() => changed(ui.api(`/api/budgets/${b.id}`, { method: 'PATCH', body: { remove: true } }))) }, icon('trash-2', 14)))
  })
  const metric = el('select', { name: 'metric' }, Object.entries(UNITS).map(([id, text]) => el('option', { value: id }, text)))
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Limits'),
    items.length ? el('ul', { class: 'ws-list' }, items) : el('p', { class: 'hint' }, 'No limit on this project.'),
    el('p', { class: 'hint' }, 'A total for every repository of the project together. It does not reset: raise it or remove it when the project should go on. A task that would pass it waits and says so.'),
    work.form(`new-limit-${project.id}`, 'Add limit', [
      work.field('Measured in', metric),
      work.field('Total', el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true })),
      work.field('Hold per step', el('input', { name: 'perStep', type: 'number', min: 0, step: 'any', required: true }))
    ], values => changed(ui.api('/api/budgets', { method: 'POST', body: { ...values, scope: 'project_total', scopeKey: project.id } }))))
}

function defaultsCard (project, overview) {
  const { el, act } = ui
  const computers = overview.devices.filter(d => !d.revoked_at)
  // What is typed here and not saved yet comes first; then what the project has saved.
  const saved = edit.projectId === project.id
    ? { deviceId: edit.deviceId, agent: edit.agent, model: edit.model, permission: edit.permission, projectOnly: edit.projectOnly }
    : project.settings ?? {}
  const computer = el('select', { 'aria-label': 'Computer' }, el('option', { value: '' }, 'The computer with most of the project'),
    computers.map(d => el('option', { value: d.id }, d.name)))
  const agent = el('select', { 'aria-label': 'Agent' })
  const model = el('select', { 'aria-label': 'Model' })
  const mode = el('select', { 'aria-label': 'Mode' }, MODES.map(([id, text]) => el('option', { value: id }, text)))
  const projectOnly = el('input', { type: 'checkbox', checked: Boolean(saved.projectOnly ?? project.settings?.projectOnly) })
  computer.value = computers.some(d => d.id === saved.deviceId) ? saved.deviceId : ''
  mode.value = saved.permission ?? 'full'
  const remember = () => Object.assign(edit, { projectId: project.id, deviceId: computer.value, agent: agent.value, model: model.value, permission: mode.value, projectOnly: projectOnly.checked })
  // Options are built from the computer chosen; what was chosen before stays when it is still offered.
  const fill = (keep = agent.value, wanted = model.value) => {
    const pool = computer.value ? readyAgents(computers.find(d => d.id === computer.value)) : computers.flatMap(readyAgents)
    const ids = [...new Set(pool.map(a => a.id))]
    agent.replaceChildren(el('option', { value: '' }, 'The first one that is ready'), ...ids.map(id => el('option', { value: id }, ui.agentName(id))))
    agent.value = ids.includes(keep) ? keep : ''
    const models = [...new Set(pool.filter(a => a.id === agent.value).flatMap(a => a.models ?? []))]
    model.replaceChildren(el('option', { value: '' }, 'Default model'), ...models.map(m => el('option', { value: m }, m)))
    model.value = models.includes(wanted) ? wanted : ''
  }
  // The agent and model options depend on what is chosen before them.
  computer.addEventListener('change', () => { agent.value = ''; model.value = ''; fill(); remember() })
  agent.addEventListener('change', () => { model.value = ''; fill(); remember() })
  model.addEventListener('change', remember)
  mode.addEventListener('change', remember)
  projectOnly.addEventListener('change', remember)
  fill(saved.agent ?? '', saved.model ?? '')
  const form = el('form', { class: 'ws-form' },
    el('div', { class: 'ws-fields' }, el('label', {}, 'Computer', computer), el('label', {}, 'Agent', agent), el('label', {}, 'Model', model), el('label', {}, 'Mode', mode)),
    el('label', { class: 'check' }, projectOnly, ' Restrict the manager to this project folder (Codex on macOS)'),
    el('p', { class: 'hint' }, 'The project manager uses these preferences. Configure task and workflow defaults separately.'),
    el('div', { class: 'actions' }, el('button', {}, 'Save manager defaults')))
  form.addEventListener('submit', event => {
    event.preventDefault()
    act(async () => {
      await patch(project.id, { settings: { deviceId: computer.value, agent: agent.value, model: model.value, permission: mode.value, projectOnly: projectOnly.checked } })
      edit.projectId = null
    })
  })
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Project manager defaults'), form)
}

function workerDefaultsCard (project, overview) {
  const { el, act } = ui
  const clones = overview.repositories.filter(r => r.project_id === project.id)
  const options = multiWorkerFields(el, { id: `project-worker-${project.id}`, defaults: true, agentName: ui.agentName })
  options.setAgents(workerAgents(overview, clones), project.settings?.worker ?? {})
  const form = el('form', { class: 'ws-form' }, options.node,
    el('p', { class: 'hint' }, 'New tasks, work item implementations, MCP tasks and workflow steps in this project inherit these settings. A task or step can override each one.'),
    el('div', { class: 'actions' }, el('button', {}, 'Save task defaults')))
  for (const control of form.querySelectorAll('input, select')) {
    if (control.name) control.dataset.keep = `project-worker-${project.id}.${control.name}`
  }
  form.addEventListener('submit', event => {
    event.preventDefault()
    act(async () => {
      await patch(project.id, { settings: { worker: options.value() } })
      ui.notice('Task defaults saved')
    })
  })
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Task and workflow defaults'), form)
}

function outputPrivacy (project) {
  const { el } = ui
  const policy = project.output_policy ?? {}
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Agent output'),
    work.form('output-policy-' + project.id, 'Save output settings', [
      work.field('Keep output for (days)', el('input', {
        name: 'days', type: 'number', min: 1, max: 3650, value: policy.days ?? '', placeholder: 'Keep indefinitely'
      })),
      work.field('Secret files (one relative path per line)', el('textarea', { name: 'files', rows: 3 }, (policy.secretFiles ?? []).join('\n')))
    ], values => ui.api('/api/projects/' + project.id + '/output-policy', {
      method: 'PATCH', body: { days: values.days ? Number(values.days) : null, secretFiles: values.files.split('\n').map(path => path.trim()).filter(Boolean) }
    })))
}

function sectionTabs () {
  const { el } = ui
  return el('div', { class: 'ws-tabs', role: 'tablist', 'aria-label': 'Settings sections' }, SECTIONS.map(([id, name, label]) => el('button', {
    type: 'button', role: 'tab', class: 'plain', 'aria-selected': String(state.section === id), 'data-focus': `section-${id}`,
    onclick: () => openSection(id)
  }, icon(name, 14), ` ${label}`)))
}

function peopleCard (project, members) {
  const { el, act } = ui
  const address = el('input', { type: 'url', readOnly: true, hidden: true, 'aria-label': 'Invitation link' })
  const message = el('output', { 'aria-live': 'polite' })
  const copy = el('button', { class: 'plain', type: 'button', hidden: true, onclick: async () => {
    try {
      await navigator.clipboard.writeText(address.value)
      message.textContent = 'Invitation link copied'
    } catch {
      address.select()
    }
  } }, 'Copy link')
  return el('section', { class: 'ws-card' }, el('h3', {}, 'People'),
    el('ul', { class: 'ws-list' }, members.map(member => el('li', {}, member.name))),
    el('div', { class: 'ws-row' },
      el('button', { type: 'button', onclick: () => act(async () => {
        const invitation = await ui.api(`/api/projects/${project.id}/invitations`, { method: 'POST' })
        address.value = new URL(`#join-project=${invitation.code}`, location.origin).href
        address.hidden = false
        copy.hidden = false
        message.textContent = `One use · expires ${new Date(invitation.expiresAt).toLocaleString()}`
      }) }, 'Create invitation link'),
      address, copy, message),
    project.joined && el('button', { class: 'plain danger', type: 'button', onclick: () => act(async () => {
      await ui.api(`/api/projects/${project.id}/membership`, { method: 'DELETE' })
      ui.chooseProject('')
    }) }, 'Leave project'))
}

function workflowDefault (project, workflows) {
  const { el, act } = ui
  const choice = el('select', { 'aria-label': 'Default workflow' }, el('option', { value: '' }, 'No default workflow'),
    workflows.map(w => el('option', { value: w.id }, w.name)))
  choice.value = workflows.some(w => w.id === project.default_workflow_id) ? project.default_workflow_id : ''
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Default workflow'),
    el('div', { class: 'ws-row' }, choice,
      el('button', { type: 'button', onclick: () => act(async () => {
        await ui.api(`/api/projects/${project.id}/default-workflow`, {
          method: 'PATCH', body: { defaultWorkflowId: choice.value || null }
        })
        ui.notice('Default workflow saved')
      }) }, 'Save')))
}

function activityPage (changes) {
  const { el } = ui
  const labels = {
    default_workflow: 'Changed the default workflow', cancel_task: 'Stopped a task',
    answer_workflow_gate: 'Answered a workflow gate', stop_workflow_run: 'Stopped a workflow run',
    grant_code_analyzer: 'Granted Code Analyzer access', revoke_code_analyzer: 'Revoked Code Analyzer access',
    start_xray_run: 'Started static X-Ray analysis', cancel_xray_run: 'Stopped X-Ray analysis',
    attach_xray_finding: 'Recorded a cited X-Ray finding',
    change: 'Edited project settings', create: 'Created the project', invite_member: 'Created an invitation',
    join_project: 'Joined the project', leave_project: 'Left the project'
  }
  return el('section', { class: 'ws-card' }, el('h3', {}, 'Project activity'),
    el('ul', { class: 'ws-list' }, changes.map(c => el('li', {},
      el('div', { class: 'g' }, el('b', {}, labels[c.action] ?? c.action), el('small', {}, c.author ?? 'NightShift')),
      el('time', { datetime: c.created_at }, new Date(c.created_at).toLocaleString())))))
}

function settingsPage (project, summary, overview, { members, workflows, changes, grantsData }) {
  const { el, act } = ui
  const tabs = sectionTabs()
  if (state.section === 'activity') return [tabs, activityPage(changes)]
  if (state.section === 'roles') return [tabs, rolesPage(ui, project.id, overview.projects)]
  if (state.section === 'repositories') return [tabs, ...repositoriesSection(project, summary, overview)]
  if (state.section === 'computers') return [tabs, ...computersSection(project, summary, overview, { grantsData })]
  if (state.section === 'costs') return project.joined
    ? [tabs, memberCostsCard(project)]
    : [tabs, spendCard(project), memberCostsCard(project), subscriptionsCard(project), limitsCard(project)]
  if (project.joined) return [tabs, workflowDefault(project, workflows), peopleCard(project, members)]
  const armed = state.deleting === project.id
  const name = el('input', { value: project.name, maxlength: 80, 'aria-label': 'Project name', 'data-keep': `name-${project.id}` })
  name.addEventListener('change', () => name.value.trim() && act(() => patch(project.id, { name: name.value })))
  return [
    tabs,
    el('section', { class: 'ws-card' }, el('h3', {}, 'General'),
      el('div', { class: 'ws-field' }, el('label', {}, 'Name'), name),
      el('div', { class: 'ws-field' }, el('label', {}, 'Colour'), el('span', { class: 'swatches' }, projects.COLORS.map(color => projects.swatch(el('button', {
        type: 'button', class: 'swatch', title: color, 'aria-label': `Colour ${color}`, 'aria-pressed': String(color === project.color),
        onclick: () => act(() => patch(project.id, { color }))
      }), color)))),
      el('div', { class: 'ws-field' }, el('label', {}, 'Folder'), el('code', {}, project.folder)),
      el('p', { class: 'hint' }, 'Made from the name, in the working folder of each computer. A renamed project moves new work to the new folder; the old folders stay where they are.')),
    workflowDefault(project, workflows),
    workerDefaultsCard(project, overview),
    defaultsCard(project, overview),
    outputPrivacy(project),
    peopleCard(project, members),
    el('section', { class: 'ws-card danger' }, el('h3', {}, 'Danger zone'),
      el('div', { class: 'ws-row' },
        el('button', { class: armed ? 'danger' : 'plain danger', onclick: () => {
          if (!armed) { state.deleting = project.id; armedAt = Date.now(); return render() }
          if (Date.now() - armedAt < 700) return
          state.deleting = null
          act(async () => { await ui.api(`/api/projects/${project.id}`, { method: 'DELETE' }); ui.chooseProject('') })
        } }, icon('trash-2', 14), armed ? ' Press again to delete' : ' Delete project'),
        armed && el('button', { class: 'plain', onclick: () => { state.deleting = null; render() } }, 'Cancel'),
        el('span', { class: 'hint' }, 'Repositories, tasks and costs stay; they only stop belonging to a project.')))
  ]
}

// The page ---------------------------------------------------------------------------------------------------------

const PAGES = {
  overview: overviewPage,
  cockpit: project => cockpit.renderPage(project, () => render()),
  xray: project => xray.renderPage(project, () => render()),
  qa: project => qa.renderPage(project, () => render()),
  discussions: project => discussions.renderPage(project, () => render()),
  files: project => files.renderPage(project, () => render()),
  deployments: project => deployments.renderPage(project, () => render()),
  agents: agentsPage,
  settings: settingsPage
}
const TITLES = Object.fromEntries(FACETS.map(([id, , title]) => [id, title]))

/** The cards of all projects, or the section of the chosen project that is drawn here. */
export async function render (routeDetail = null) {
  const overview = ui.overview()
  const project = overview.projects.find(p => p.id === ui.project())
  const summary = project ? projects.summaryOf(project, overview) : null
  renderNav(project, summary ?? { repositories: [], computers: [], working: 0 }, overview)
  if (!project) return projects.renderProjects()
  const facet = ui.facet()
  if (BORROWED[facet]) return
  // A card asked for the form that starts a manager.
  if (projects.wanted.manager) { projects.wanted.manager = false; state.manager = true }
  const section = state.section
  const sharedTasks = facet === 'overview'
    ? (await ui.api(`/api/projects/${project.id}/shared-tasks`).catch(() => ({}))).tasks ?? [] : []
  const workbench = facet === 'overview'
    ? (await scope.open(ui.api, project.id, { force: true })).data ?? scope.snapshot() : null
  if (facet === 'xray') {
    await xray.load(project.id, { routeRun: routeDetail, force: Boolean(routeDetail) || xray.shouldRefresh() })
  } else if (facet === 'cockpit') {
    await cockpit.load(project.id, { routeBatch: routeDetail, force: true })
  } else if (facet === 'qa') {
    await qa.load(project.id, { routeRun: routeDetail, force: true })
  } else if (facet === 'discussions') {
    await discussions.load(project.id, { routeThread: routeDetail, force: true })
  } else if (facet === 'files') {
    await files.load(project.id, { routeProto: routeDetail, force: Boolean(routeDetail) })
  } else if (facet === 'deployments') {
    await deployments.load(project.id, { routeObs: routeDetail, force: true })
  }
  const [people, flow, history, grantsData] = await Promise.all([
    facet === 'settings' && section === 'general' ? ui.api(`/api/projects/${project.id}/members`) : {},
    facet === 'settings' && section === 'general' ? ui.api(`/api/workflows?project=${encodeURIComponent(project.id)}`) : {},
    facet === 'settings' && section === 'activity' ? ui.api(`/api/projects/${project.id}/history`) : {},
    facet === 'settings' && section === 'computers'
      ? Promise.all([
          ui.api(`/api/projects/${project.id}/xray/grants`),
          ui.api(`/api/projects/${project.id}/xray`).catch(() => ({ deviceRuns: [] }))
        ]).then(([g, x]) => ({ ...g, deviceRuns: x.deviceRuns ?? [] }))
      : null
  ]).catch(() => [{}, {}, {}, null])
  const { members = [] } = people
  const { workflows = [] } = flow
  const { changes = [] } = history
  if (facet === 'settings' && section === 'costs') {
    await Promise.all([project.joined ? null : loadBudgets(), loadCosts(project)]).catch(() => {})
  }
  // Another project or section may have been chosen while the limits were fetched; that render draws it.
  if (ui.project() !== project.id || ui.facet() !== facet || state.section !== section) return
  const { el, draw } = ui
  const pick = ({ id, name, color, folder, settings, output_policy }) => [id, name, color, folder, settings, output_policy]
  const base = [pick(project), project.joined, project.default_workflow_id, state, facet, draft, edit, members, sharedTasks, workflows, changes]
  // While a form is open the page is not redrawn for the output lines of working agents, so a menu stays open.
  const quiet = state.manager || state.importing
  const lively = quiet ? summary.active.map(a => [a.id, a.status, a.approvals.map(p => p.id)]) : summary.active
  const manager = summary.manager ?? summary.failedManager
  const managerDisplay = quiet ? [manager?.id, manager?.status, manager?.status_reason] : manager
  const workbenchKey = workbench ? {
    repos: workbench.readiness?.repositories,
    computers: workbench.readiness?.computers,
    requests: workbench.readiness?.requests,
    rows: workbench.rows,
    log: scope.logState()
  } : [scope.loading(), scope.error()]
  const shape = {
    overview: [lively, managerDisplay, overview.tasks.slice(0, 8).map(t => [t.id, t.status, t.pending_approvals]), summary.repositories, summary.projectRepositories, spend.get(project.id), workbenchKey],
    cockpit: cockpit.signature(),
    xray: xray.signature(),
    qa: qa.signature(),
    discussions: discussions.signature(),
    files: files.signature(),
    deployments: deployments.signature(),
    agents: [lively, managerDisplay, overview.tasks.slice(0, 12).map(t => [t.id, t.status])],
    settings: [state.section, project.settings, overview.devices.map(d => [d.id, d.name, d.online, d.revoked_at, d.labels, (d.agents ?? []).map(a => [a.id, a.available, a.models, a.fullAccess, a.skillNames, a.workerSettings])]),
      summary.repositories, summary.projectRepositories, overview.everything.filter(r => !r.project_id).map(r => r.id), overview.requests, summary.manager?.device_id, grantsData,
      budgets.list.filter(b => b.scope === 'project_total').map(b => [b.id, b.scope_key, b.amount, b.per_step, b.buckets.map(x => [x.bucket, x.used, x.held])]),
      costs.projectId === project.id
        ? [costs.totals.map(t => [t.key, t.attempts, t.usd, t.totalTokens]), costs.plans.map(p => [p.id, p.computer, p.agent, activePlanLimit(p)]), costs.people]
        : null]
  }[facet]
  const signature = facet === 'settings' && section === 'roles' ? [project.id, section, overview.projects.map(p => [p.id, p.name])]
    : [base, shape, overview.devices.map(d => [d.id, d.online])]
  draw(`ws-${facet}`, signature, () => {
    const page = PAGES[facet](project, summary, overview, { members, sharedTasks, workbench, workflows, changes, grantsData }).filter(Boolean)
    $('projects').replaceChildren(topBar(project, TITLES[facet], summary, { start: facet !== 'settings', overviewActions: facet === 'overview' }), ...page)
    // The form for a repository is shown for one computer once, when asked for.
    if (facet === 'settings' && state.section === 'repositories') { state.adding = false; state.addDevice = null }
  })
}
