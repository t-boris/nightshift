// Cockpit (F55): one screen to launch, answer approvals, cancel and inspect. State lives in the service.
import { rolesPage, rolePicker } from './roles.js'
import * as nav from './navigation.js'
import * as discovery from './discovery.js'
import * as flow from './flow.js'
import * as spend from './spend.js'
import * as computers from './computers.js'
import * as health from './health.js'
import * as inbox from './inbox.js'
import * as outage from './outage.js'
import { pollDelay } from './pace.js'
import * as projects from './projects.js'
import * as work from './work.js'
import * as workspace from './workspace.js'
import * as xray from './xray.js'
import * as cockpit from './cockpit.js'
import * as qa from './qa.js'
import * as discussions from './discussions.js'
import * as files from './files.js'
import * as deployments from './deployments.js'
import { agentInherited, workerAgents, workerFields, launchDetails } from './worker-settings.js'
import { setupAppearance } from './appearance.js'
import { icon } from './icons.js'
import { PLACES, listHead, pageHead, sectionOf } from './layout.js'

const $ = id => document.getElementById(id)
const POLL_MS = 1500
const ACTIVE = ['waiting', 'assigned', 'running']
const PENDING_PREFIX = 'nightshift.request.'
// Clean up obsolete localStorage navigation/draft keys left over from before F33.
for (const legacy of ['nightshift.project', 'nightshift.facet', 'nightshift.computer', 'nightshift.calls-mode', 'nightshift.draft']) {
  localStorage.removeItem(legacy)
}
let overview = null
let taskRole = null
let taskWorker = null
let taskWorkerAgent = ''
let rawOverview = null
let timer = null
let pairRequest = null
let view = 'work', project = '', facet = '', selected = null
let route = null
let currentHash = location.hash
let tabs, panel
let rendering = false, again = ''
let loading = true
// The form of a new task is beside the list only while it is asked for.
let composing = false, askedToCompose = false

const rendered = {}

// Values that arrive in the address are read once and removed, so they are not kept in history.
const query = new URLSearchParams(location.search)
let arrived = query.get('pair')
let arrivedDesktopAuth = query.get('desktop_auth')
const arrivedError = query.get('error')
if (location.search) history.replaceState(null, '', location.pathname + location.hash)
if (arrived) sessionStorage.setItem('nightshift.pair', arrived)
arrived = sessionStorage.getItem('nightshift.pair')
if (arrivedDesktopAuth) sessionStorage.setItem('nightshift.desktop_auth', arrivedDesktopAuth)
arrivedDesktopAuth = sessionStorage.getItem('nightshift.desktop_auth')

const PROJECT_INVITATION = 'nightshift.project-invitation'
const PROJECT_OAUTH = 'nightshift.project-oauth'
function captureProjectInvitation () {
  const invite = /^#join-project=([A-Za-z0-9_-]{32,100})$/.exec(location.hash)
  if (!invite) return false
  sessionStorage.setItem(PROJECT_INVITATION, invite[1])
  history.replaceState(null, '', location.pathname)
  return true
}
if (sessionStorage.getItem(PROJECT_OAUTH)) {
  if (location.hash === '#/projects' && !arrivedError) sessionStorage.removeItem(PROJECT_INVITATION)
  sessionStorage.removeItem(PROJECT_OAUTH)
}
captureProjectInvitation()
currentHash = location.hash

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
  let response
  try {
    response = await fetch(path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(outage.TIMEOUT_MS)
    })
  } catch (error) {
    // No answer at all: the cause is which part of the way is missing.
    const cause = outage.causeOfSilence(error, navigator.onLine !== false)
    throw Object.assign(new Error(error.message), { outage: true, cause })
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw Object.assign(new Error(result.error || `Request failed (${response.status})`), {
      status: response.status,
      outage: response.status >= 500,
      cause: response.status >= 500 ? outage.causeOfAnswer(response.status, result.cause) : undefined,
      correlationId: result.correlationId
    })
  }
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
  if (held) document.querySelector(`[data-focus="${CSS.escape(held)}"]`)?.focus({ preventScroll: true })
  for (const { name, value, focused } of kept) {
    const node = document.querySelector(`[data-keep="${CSS.escape(name)}"]`)
    if (!node || !value) continue
    node.value = value
    // Whatever sizes itself to its text does so again.
    node.dispatchEvent(new Event('input', { bubbles: true }))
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
  const inside = view === 'projects' ? project : ''
  const repositories = result.repositories.filter(r => !inside || r.project_id === inside)
  const projectRepositories = (result.projectRepositories ?? []).filter(r => !inside || r.project_id === inside)
  const ids = new Set(repositories.map(r => r.id))
  const within = list => inside ? list.filter(entry => entry.project_id !== undefined ? entry.project_id === inside : ids.has(entry.repository_id)) : list
  // `allActive` and `allTasks` are kept whole, so that the list of projects can say what each one is doing.
  return { ...result, everything: result.repositories, repositories, projectRepositories, tasks: within(result.tasks), active: within(result.active),
    allActive: result.active, allTasks: result.tasks, project: inside, within }
}

/** The screen on show. A project's workspace borrows the screens of some of its sections. */
const screen = () => view === 'projects' && project ? workspace.BORROWED[facet] ?? 'projects' : view

/** The colour of the project that is open tints its workspace. */
function renderProjectColor () {
  const current = overview.projects.find(p => p.id === overview.project)
  const color = current?.color
  if (color) document.documentElement.style.setProperty('--project', color)
  else document.documentElement.style.removeProperty('--project')
}

function navigate (hash) {
  if (location.hash !== hash) history.pushState(null, '', hash)
  visit()
}

// pushState, direct links, Back and Forward all take the same path. A pending
// refresh must finish before a new one can draw into the same DOM.
function visit ({ fresh = false } = {}) {
  saveInputs()
  if (captureProjectInvitation()) loginMode = 'invitation'
  currentHash = location.hash
  loading = true
  const fromMissing = view === 'missing'
  if (fromMissing) view = 'work'
  clearTimeout(searching)
  inbox.toggle(false)
  $('account-menu').hidePopover?.()
  pageError(null)
  alertLine('')
  // Only show "Opening…" on initial load or when leaving Not found; in-app moves keep the stage visible and preserve focus.
  if (!rawOverview || fromMissing) {
    $('destination').hidden = false
    $('destination').textContent = 'Opening…'
    $('stage').hidden = true
  }
  refresh({ fresh: fresh || !rawOverview || fromMissing })
}

function chooseProject (id, next = 'overview') {
  navigate(id ? nav.address({ project: id, facet: next }) : '#/projects')
}

function setFacet (next, section) {
  navigate(nav.address({ project, facet: next, section }))
}

function openComputer (device, id) {
  const origin = route?.project ? route : route?.origin
  navigate(nav.address({ view: 'computers', device, id, origin }))
}

function openObject (kind, id, scope = project, device) {
  if (kind === 'conversation') return openComputer(device, id)
  navigate(nav.objectLink(kind, id, scope, device))
}

// Only unfinished text from an object's editor. Never save account, login,
// invitation or pairing fields. A submitted form has already cleared its input.
function inputs () {
  return [...document.querySelectorAll('#stage main:not([hidden]) textarea[data-keep]')]
}
function saveInputs () {
  if (loading || !route?.id) return
  const values = inputs().filter(n => n.value && n.value !== n.defaultValue).map(n => [n.dataset.keep, n.value])
  panel.put('inputs.' + nav.address(route), values.length ? values : null)
}
function restoreInputs () {
  if (!route.id) return
  const values = new Map(panel.get('inputs.' + nav.address(route)))
  for (const node of inputs()) {
    if (values.has(node.dataset.keep)) node.value = values.get(node.dataset.keep)
  }
}
addEventListener('pagehide', saveInputs)
addEventListener('online', () => {
  if ($('login').hidden && view !== 'missing') refresh({ fresh: true })
})

function enterRoute (page, owner) {
  if (project !== page.project) workspace.reset()
  for (const key of Object.keys(rendered)) delete rendered[key]
  flow.reset()
  computers.choose(page.device, page.kind === 'conversation' ? page.id : null)
  workspace.section(page.section || 'general')
  view = page.view
  project = page.project
  facet = page.facet
  selected = page.kind === 'task' ? page.id : null
  tabs = nav.tabs(sessionStorage, owner)
  panel = nav.session(sessionStorage, owner, project)
  discovery.reset()
  spend.reset()
  // A redraw may carry fields over within one screen, never into another.
  for (const node of document.querySelectorAll('#stage [data-keep]')) node.value = ''
  $('detail').replaceChildren()
  $('task-form').reset()
  taskRole = null
  taskWorkerAgent = ''
  taskWorker = null
  $('task-worker-settings').replaceChildren()
  $('repository').replaceChildren()
  $('agent').replaceChildren()
  $('task-error').textContent = ''
  $('task-search').value = panel.get('filter') ?? ''
  found = null
  $('now').hidden = Boolean(selected)
  $('detail').hidden = !selected
}

function show (signedIn) {
  const here = screen()
  $('login').hidden = signedIn
  $('tabs').hidden = !signedIn || !tabs?.list().length
  $('waiting-page').hidden = !signedIn || view !== 'inbox'
  $('app').hidden = !signedIn || here !== 'work'
  $('account').hidden = !signedIn || view !== 'account'
  $('pair-approval').hidden = !signedIn || view !== 'pair'
  $('open-menu').hidden = !signedIn
  $('items').hidden = !signedIn || here !== 'items'
  $('usage').hidden = !signedIn || here !== 'usage'
  $('views').hidden = !signedIn
  $('open-inbox').hidden = !signedIn
  if (!signedIn) { inbox.hide(); $('account-menu').hidePopover?.() }
  if (!signedIn || ['missing', 'pair'].includes(view)) $('breadcrumbs').hidden = true
  $('project-nav').hidden = !signedIn || !(view === 'projects' && project)
  $('projects').hidden = !signedIn || here !== 'projects'
  $('computers').hidden = !signedIn || here !== 'computers'
  if ($('computers').hidden) computers.closeComputerSetup()
  $('flows').hidden = !signedIn || here !== 'flows'
  $('discovery').hidden = !signedIn || here !== 'discovery'
  $('spending').hidden = !signedIn || here !== 'spending'
  $('open-menu').setAttribute('aria-pressed', String(view === 'account'))
  $('status-bar').hidden = !signedIn
  for (const button of $('views').querySelectorAll('button')) {
    button.setAttribute('aria-current', button.dataset.view === (view === 'spending' ? 'usage' : view) ? 'page' : 'false')
  }
}

const symbols = {
  task: 'list-checks', item: 'clipboard-list', run: 'workflow', workflow: 'workflow', call: 'calendar-days',
  conversation: 'messages-square', xrayRun: 'compass', cockpitBatch: 'workflow', discussionThread: 'messages-square',
  qaRun: 'shield', prototype: 'code', environmentObservation: 'activity'
}

function destinationTitle (hash) {
  try {
    const p = nav.parse(hash)
    if (p.project && p.facet) {
      return sectionOf(p.facet)?.title ?? 'Project page'
    }
    return PLACES[p.view]?.title ?? 'This page'
  } catch {
    return 'This page'
  }
}

function renderBreadcrumbs (page) {
  const trail = []
  const add = (name, target) => trail.push({ name, href: nav.address(target) })
  const current = overview.projects.find(p => p.id === page.project)
  const origin = overview.projects.find(p => p.id === page.origin?.project)
  const facetTitle = id => sectionOf(id)?.title
  const sectionTitle = section => section && section[0].toUpperCase() + section.slice(1)
  if (current) {
    add('Projects', { view: 'projects' })
    add(current.name, { project: current.id, facet: 'overview' })
    if (page.facet !== 'overview') add(facetTitle(page.facet), { project: current.id, facet: page.facet })
    if (page.section) add(sectionTitle(page.section), page)
  } else {
    add(PLACES[page.view].title, { view: page.view, origin: origin && page.origin })
    if (page.device) {
      const computer = overview.devices.find(d => d.id === page.device)
      if (computer) add(computer.name, { view: 'computers', device: computer.id, origin: origin && page.origin })
    }
  }
  if (page.detail && page.kind !== 'notice') {
    const name = {
      task: 'Task', conversation: 'Chat', item: 'Item', run: 'Run', workflow: 'Workflow', call: 'Call',
      xrayRun: 'X-Ray', cockpitBatch: 'Cockpit', discussionThread: 'Discussion', qaRun: 'QA',
      prototype: 'Prototype', environmentObservation: 'Environment'
    }[page.kind]
    add(page.detail.title || page.detail.scenarioName || page.detail.environmentName || page.detail.name || (page.detail.number ? `${name} #${page.detail.number}` : name), page)
  }
  const from = origin && {
    href: nav.address(page.origin), label: [origin.name, page.origin.facet !== 'overview' && facetTitle(page.origin.facet),
      sectionTitle(page.origin.section)].filter(Boolean).join(' / ')
  }
  // A page of the top level says where it is by its title; a trail of one step would only repeat it.
  $('breadcrumbs').hidden = trail.length < 2 && !from
  draw('breadcrumbs', [trail, from], () => $('breadcrumbs').replaceChildren(
    el('ol', {}, trail.map(({ name, href }, index) => el('li', {}, index > 0 && icon('chevron-right', 12),
      index === trail.length - 1 ? el('span', { 'aria-current': 'page', title: name }, name) : el('a', { href, title: name }, name)))),
    ...[from && el('a', { class: 'breadcrumb-return', href: from.href, title: `Return to ${from.label}` },
      icon('chevron-left', 14), el('span', {}, `Back to ${from.label}`))].filter(Boolean)))
}

function renderTabs () {
  const entries = tabs.list()
  $('tabs').hidden = entries.length === 0
  const current = nav.address(route)
  draw('tabs', [entries, current], () => {
    const strip = $('tabs')
    strip.replaceChildren(...entries.map(({ href, kind, title, label }) => {
      const name = title + ' · ' + label
      return el('span', { class: 'tab', 'data-kind': kind, 'data-selected': String(href === current) },
        el('a', { href, title: name, 'aria-current': href === current ? 'page' : null },
          icon(symbols[kind], 16), el('strong', {}, title), el('span', {}, label)),
        el('button', { class: 'close', title: 'Close tab', 'aria-label': 'Close ' + name, onclick: () => {
          const index = entries.findIndex(t => t.href === href)
          tabs.close(href)
          const rest = tabs.list()
          const next = rest[Math.min(index, rest.length - 1)]
          if (href === current) navigate(next?.href ?? nav.address({ view, project, facet, device: route.device, origin: route.origin }))
          else {
            renderTabs()
            strip.querySelector('[aria-current]')?.focus()
          }
        } }, icon('x', 14)))
    }))
    const active = strip.querySelector('[aria-current]')
    if (active) active.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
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

function focusHeading (container) {
  const heading = container?.querySelector('h1, h2, h3')
  if (!heading) return
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
  heading.focus({ preventScroll: true })
}

function placeFocus (page) {
  if (page.id) {
    if (page.kind === 'notice') focusHeading($('waiting-page'))
    else $('tabs').querySelector('[aria-current]')?.focus({ preventScroll: true })
    return
  }
  if (page.section) {
    document.querySelector('.ws-tabs [aria-selected="true"]')?.focus({ preventScroll: true })
    return
  }
  const active = document.activeElement
  if (active && active !== document.body && active.isConnected && !active.closest('[hidden]')) return
  focusHeading(document.querySelector('#stage main:not([hidden])'))
}

// Requests of the page that failed one after another, so that a site in trouble is asked less often.
let failures = 0
const nextPoll = () => pollDelay(POLL_MS, { hidden: document.hidden, failures })

async function refresh ({ fresh = true } = {}) {
  clearTimeout(timer)
  if (rendering) {
    again = fresh || again === 'fresh' ? 'fresh' : 'nav'
    return
  }
  rendering = true
  const hash = currentHash
  try {
    let parsed = null
    let result = null
    if (!fresh && rawOverview) {
      parsed = nav.parse(hash)
      const hasProject = !parsed.project || rawOverview.projects.some(p => p.id === parsed.project)
      const hasDevice = !parsed.device || rawOverview.devices.some(d => d.id === parsed.device && !d.revoked_at)
      if (hasProject && hasDevice) result = rawOverview
    }
    if (!result) {
      result = await api('/api/overview')
      rawOverview = result
    }
    const invitation = sessionStorage.getItem(PROJECT_INVITATION)
    if (invitation) {
      try {
        const joined = await api('/api/project-invitations/accept', { method: 'POST', body: { code: invitation } })
        sessionStorage.removeItem(PROJECT_INVITATION)
        return navigate(nav.address({ view: 'projects', project: joined.projectId }))
      } catch (error) {
        if (error.status === 401) throw error
        sessionStorage.removeItem(PROJECT_INVITATION)
        alertLine(error.message)
      }
    }
    if (overview && result.accountId !== overview.accountId) {
      loading = true
      clearWindow()
      return location.reload()
    }
    parsed ??= nav.parse(hash)
    const page = await nav.resolve(parsed, result, api)
    if (hash !== currentHash) return
    const entering = loading
    if (entering && page.view === 'computers' && !page.device) {
      const first = result.devices.find(d => !d.revoked_at)
      if (first) {
        history.replaceState(null, '', nav.address({ view: page.view, device: first.id, origin: page.origin }))
        return visit({ fresh: false })
      }
    }
    const nextScreen = page.view === 'projects' && page.project ? workspace.BORROWED[page.facet] ?? 'projects' : page.view
    const taskItems = nextScreen === 'work' && page.kind === 'task' ? (await api('/api/items')).items : null
    if (hash !== currentHash) return
    const prev = route
    const sectionOnly = entering && Boolean(
      prev && prev.view === page.view && prev.project === page.project &&
      prev.facet === 'settings' && page.facet === 'settings' && !prev.id && !page.id
    )
    if (entering) enterRoute(page, result.accountId)
    route = page
    overview = narrow(result)
    if (arrived && view !== 'pair') await showPairing(arrived)
    if (arrivedDesktopAuth && view !== 'pair') await showDesktopAuth(arrivedDesktopAuth)
    if (entering && screen() === 'work') await search()
    if (hash !== currentHash) return
    renderProjectColor()
    renderOverview()
    if (entering && screen() === 'work') {
      restoreDraft()
      // What was typed and not sent, or a list with nothing in it, shows the form without asking.
      compose(askedToCompose || Boolean(!selected && ($('instruction').value || !overview.tasks.length)))
    }
    const here = screen()
    if (here === 'computers') await computers.renderComputers(page.detail)
    if (view === 'projects') {
      const toolDetail = ['xrayRun', 'cockpitBatch', 'discussionThread', 'qaRun', 'prototype', 'environmentObservation'].includes(page.kind) ? page.detail : null
      await workspace.render(toolDetail)
    }
    if (view === 'account' && entering) await showAccount()
    if (here === 'items') await work.renderItems(page.detail)
    if (here === 'usage') await work.renderUsage(project)
    if (here === 'flows') await flow.renderFlows(page)
    if (here === 'discovery') await discovery.renderDiscovery(page.detail)
    if (here === 'spending') await spend.renderSpending()
    if (here === 'inbox') inbox.renderNotice(page.detail)
    if (here === 'work' && selected) renderTask(page.detail, taskItems)
    if (hash !== currentHash) return
    tabs.open(page)
    show(true)
    renderBreadcrumbs(page)
    $('destination').hidden = true
    $('stage').hidden = false
    renderTabs()
    loading = false
    if (entering) {
      restoreInputs()
      if (askedToCompose && screen() === 'work') $('instruction').focus({ preventScroll: true })
      else placeFocus(page)
      askedToCompose = false
      if (!sectionOnly) window.scrollTo(0, 0)
      if (query.has('inbox')) { inbox.toggle(true); query.delete('inbox') }
    }
    await inbox.render()
    $('connection').textContent = ''
    failures = 0
  } catch (error) {
    failures = error.outage ? failures + 1 : 0
    if (hash !== currentHash) return
    if (error.status === 401) {
      if (overview) {
        loading = true
        clearWindow()
        return location.reload()
      }
      $('stage').hidden = false
      $('destination').hidden = true
      return await showLogin()
    }
    if (error.status === 404) {
      if (!loading) saveInputs()
      tabs?.close(hash)
      document.documentElement.style.removeProperty('--project')
      view = 'missing'
      project = ''
      $('status-computers').textContent = ''
      $('status-agents').hidden = true
      $('inbox-count').hidden = true
      inbox.hide()
      show(true)
      $('tabs').hidden = true
      $('stage').hidden = true
      $('destination').hidden = false
      $('destination').replaceChildren(el('h2', { tabindex: '-1' }, 'Not found'),
        el('p', {}, 'This address is unavailable for this account.'),
        el('a', { href: '#/projects' }, 'View my projects'))
      $('destination').querySelector('h2')?.focus({ preventScroll: true })
      $('connection').textContent = ''
      loading = true
      return
    }
    if (!error.outage) console.error(error)
    const message = outage.banner(error)
    if (loading) {
      const destLabel = destinationTitle(hash)
      const heading = error.cause === 'offline' ? `${destLabel} is unavailable offline` : `${destLabel} could not be loaded`
      $('stage').hidden = true
      $('destination').hidden = false
      $('destination').replaceChildren(
        el('h2', { tabindex: '-1' }, heading),
        el('p', {}, outage.reason(error)),
        el('div', { class: 'actions' },
          el('button', { type: 'button', onclick: () => visit({ fresh: true }) }, 'Try again'),
          el('button', { type: 'button', class: 'plain', onclick: () => history.back() }, 'Go back')))
      $('connection').textContent = outage.reason(error)
    } else {
      $('connection').textContent = message
    }
  } finally {
    rendering = false
    if (again) {
      const next = again
      again = ''
      timer = setTimeout(() => refresh({ fresh: next === 'fresh' }), 0)
    } else if ($('login').hidden && view !== 'missing') timer = setTimeout(() => refresh({ fresh: true }), nextPoll())
  }
}

const AGENT_NAMES = { codex: 'Codex', claude: 'Claude Code', copilot: 'GitHub Copilot', antigravity: 'Antigravity', cline: 'Cline' }
const agentName = id => AGENT_NAMES[id] ?? id ?? 'The agent'

function clonesOf (id) {
  return overview.projectRepositories?.find(r => r.id === id)?.clones ?? overview.repositories.filter(r => r.id === id)
}

function cloneComputers (id) {
  const devices = new Set(clonesOf(id).map(c => c.device_id))
  return overview.devices.filter(d => devices.has(d.id))
}

function routingChoices (id) {
  return [el('option', { value: '' }, 'Any of my computers that fits'), ...cloneComputers(id).map(d =>
    el('option', { value: d.id }, `${d.name}${d.online ? '' : ' (offline)'}`))]
}

const routingInput = (device, labels) => ({
  computer: device ? 'named' : 'any', ...(device ? { device } : {}),
  labels: labels.split(',').map(label => label.trim().toLowerCase()).filter(Boolean)
})

/** Combine the agents offered by the permitted clones, or show those on the named computer. */
function agentChoices (repositoryId, target = '') {
  const choices = new Map()
  for (const clone of clonesOf(repositoryId)) {
    if (target && clone.device_id !== target) continue
    const agents = overview.devices.find(d => d.id === clone.device_id)?.agents ?? []
    for (const agent of agents.filter(a => a.found)) {
      const blocked = !agent.available ? (agent.reason || 'the agent is unavailable')
        : clone.destinations.includes(agent.destination) ? null : `the folder does not permit "${agent.destination}"`
      if (!choices.has(agent.id) || !blocked) choices.set(agent.id, { ...agent, blocked })
    }
  }
  return [...choices.values()]
}

function renderRouting () {
  const id = $('repository').value
  const computers = cloneComputers(id)
  draw('task-computers', [id, computers.map(d => [d.id, d.name, d.online])], () => {
    const previous = $('task-computer').value
    $('task-computer').replaceChildren(...routingChoices(id))
    if (computers.some(d => d.id === previous)) $('task-computer').value = previous
  })
}

function renderAgents () {
  renderRouting()
  const choices = agentChoices($('repository').value, $('task-computer').value)
  draw('agents', [$('repository').value, $('task-computer').value, choices], () => {
    const current = $('agent').value
    $('agent').replaceChildren(...(choices.length ? choices : [{ id: 'codex', name: 'Codex' }]).map(a =>
      el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
    const usable = choices.find(a => !a.blocked)?.id
    $('agent').value = choices.some(a => a.id === current) ? current : usable ?? $('agent').options[0]?.value
    agentNote()
  })
  renderTaskWorker()
}

function renderTaskWorker () {
  const repo = $('repository').value
  const clones = clonesOf(repo)
  const agentId = $('agent').value
  const projectId = overview.projectRepositories?.find(r => r.id === repo)?.project_id ?? clones[0]?.project_id
  const defaults = overview.projects.find(p => p.id === projectId)?.settings?.worker ?? {}
  const inherited = agentInherited(defaults, agentId)
  const profiles = workerAgents(overview, clones, { device: $('task-computer').value, ids: [agentId] })
  draw('task-worker', [repo, inherited, profiles, $('task-computer').value, agentId], () => {
    const draft = panel.get('draft')
    const switched = Boolean(taskWorkerAgent && agentId !== taskWorkerAgent)
    const previous = taskWorker?.value() ?? (draft?.agent === agentId ? draft?.settings : undefined)
    // Switching agent keeps permission, drops the earlier agent's model and skills.
    const saved = switched
      ? (previous && Object.hasOwn(previous, 'permission') ? { permission: previous.permission } : {})
      : (previous ?? {})
    taskWorkerAgent = agentId
    taskWorker = workerFields(el, { id: 'task-launch', inherited })
    taskWorker.setAgents(profiles, saved, inherited)
    const roleId = taskRole ? taskRole.value() : draft?.roleId
    taskRole = rolePicker({ el, api }, projectId, roleId, (values, initial) => {
      taskWorker.setAgents(profiles, taskWorker.value(), { ...inherited, ...values })
      if (!initial) saveDraft()
    })
    $('task-worker-settings').replaceChildren(taskRole.node, taskWorker.node)
  })
}

function agentNote () {
  const chosen = agentChoices($('repository').value, $('task-computer').value).find(a => a.id === $('agent').value)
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
    el('small', {}, `${agentName(item.agent)} on ${item.device} · ${item.repository}${item.branch ? ` · ${item.branch}` : ''} · ${work.starterLabel(item.started_by)} · ${new Date(item.started_at).toLocaleTimeString()}`),
    outputLine(item.output),
    ...item.approvals.map(a => inbox.card(a, agentName(item.agent), 'now')),
    item.status !== 'cancelling' && el('div', { class: 'actions' },
      el('button', { class: 'danger', onclick: () => act(() => api(`/api/tasks/${item.id}/cancel`, { method: 'POST' })) }, 'Stop')))
}

function renderOverview () {
  const { projectRepositories, tasks, active } = overview
  const repositories = projectRepositories.filter(r => r.clones.length)
  draw('now', [active, overview.projects.map(p => p.scope_label)], () => {
    $('now').replaceChildren(
      el('h2', {}, 'Running now'),
      ...(active.length ? active.map(activityCard) : [el('p', { class: 'hint' }, 'No agent is working.')]))
  })
  draw('repositories', repositories, () => {
    const current = $('repository').value
    $('repository').replaceChildren(...repositories.map(r =>
      el('option', { value: r.id }, r.git_address ? r.git_address.replace(/^https:\/\//, '').replace(/\.git$/, '') : r.name)))
    if (current && !loading && !repositories.some(r => r.id === current)) {
      $('repository').value = ''
      $('task-error').textContent = 'That repository is no longer available. Choose another repository.'
    } else if (repositories.some(r => r.id === current)) $('repository').value = current
    $('no-repositories').hidden = repositories.length > 0
  })
  renderAgents()
  renderStatus()

  const listed = found ? overview.within(found) : tasks
  draw('tasks', [listed, selected], () => {
    $('tasks').replaceChildren(...listed.map(t => el('li', { class: t.id === selected ? 'selected' : '' },
      el('button', { class: 'plain', onclick: () => select(t.id) },
        `#${t.number} ${t.instruction.slice(0, 70)}`),
      el('span', { class: `badge ${t.status}` }, t.pending_approvals ? 'needs you' : t.status),
      el('small', { class: 'block' }, work.starterLabel(t.started_by)),
      t.status === 'waiting' && el('small', { class: 'block' }, [t.priority ? ['', 'high priority', 'urgent'][t.priority] : null, t.status_reason].filter(Boolean).join(' · ')))))
  })
}

function select (id) {
  if (id) openObject('task', id)
  else navigate(nav.address({ view: 'work', project, facet: 'tasks' }))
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

function waitingNote (task) {
  if (task.status !== 'waiting') return null
  if (task.routing === 'any') return task.status_reason ? null : el('p', { class: 'note' }, 'Waiting for a matching computer with a free slot.')
  if (!task.computer.online) return el('p', { class: 'note offline', role: 'status' }, `${task.computer.name} is offline. This task is waiting.`)
  return task.status_reason ? null : el('p', { class: 'note' }, `Waiting for a free slot on ${task.computer.name}.`)
}

function moveOffer (task) {
  if (!task.moveOptions?.length) return null
  return el('section', { class: 'move-offer', 'aria-label': 'Move waiting task' },
    el('h3', {}, 'Move this task'),
    el('p', { class: 'hint' }, 'The task will start when the new computer has a free slot.'),
    el('div', { class: 'actions' }, task.moveOptions.map(target =>
      el('button', { type: 'button', class: 'plain', onclick: async event => {
        const button = event.currentTarget
        $('detail').querySelector('h2')?.focus({ preventScroll: true })
        button.disabled = true
        await act(async () => {
          await api(`/api/tasks/${task.id}/move`, { method: 'POST', body: { device: target.id } })
          alertLine(`Task moved to ${target.name}`)
        })
        if (button.isConnected) button.disabled = false
      } }, `Move to ${target.name}`))))
}

function resend (task) {
  act(async () => {
    const result = await api('/api/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': task.request_key },
      body: task.routing_request ?? {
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
    progress: d.text === undefined ? 'Output cleared' : d.type === 'command' ? `Command (exit ${d.exitCode ?? '?'}): ${d.text}`
      : d.type === 'file_change' ? `Changed: ${d.text}` : d.text,
    approval_requested: 'Approval requested',
    approval_resolved: d.applied ? 'Decision delivered to the agent' : 'Decision or question was no longer valid',
    test_started: `Running: ${d.command}`,
    checkpoint: `Checkpoint ${d.commit?.slice(0, 10)}${d.pushed ? d.pushed.ok ? `, pushed to ${d.pushed.remote}` : `, push failed: ${d.pushed.error}` : ''}`,
    test_finished: d.refused ? 'The test was not run: this computer cannot isolate it' : `Test exited with code ${d.exitCode}`,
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

function resultView (attempt, task = null) {
  const result = attempt?.result
  if (!result) return null
  const secs = attempt?.finished_at && (attempt?.launch_granted_at || attempt?.created_at)
    ? Math.max(0, Math.round((new Date(attempt.finished_at) - new Date(attempt.launch_granted_at || attempt.created_at)) / 1000))
    : null
  return el('section', {},
    el('h3', {}, 'Result'),
    result.summary && el('p', { class: 'summary' }, result.summary),
    el('dl', {},
      task?.started_by && [el('dt', {}, 'Initiator'), el('dd', {}, task.started_by)],
      task?.computer?.name && [el('dt', {}, 'Computer'), el('dd', {}, task.computer.name)],
      secs != null && [el('dt', {}, 'Duration'), el('dd', {}, secs < 60 ? `${secs} s` : `${Math.round(secs / 60)} min`)],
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

const STALE_OFFLINE = /^(Paused on the (site|computer)|Outside working hours |Waiting for a free slot )/

function renderTask (task, items) {
  draw('detail', [task, items, overview.devices.map(d => [d.online, d.accepting]), overview.projects.map(p => p.scope_label)], () => {
    const attempt = task.attempts.at(-1)
    const pending = task.approvals.filter(a => a.status === 'pending')
    const hideOfflineReason = task.status === 'waiting' && task.routing !== 'any' && !task.computer.online &&
      (!task.status_reason || STALE_OFFLINE.test(task.status_reason))
    $('detail').replaceChildren(
      el('button', { class: 'plain', onclick: () => select(null) }, icon('chevron-left', 14), ' Running now'),
      el('h2', { tabindex: '-1', 'data-focus': `task-heading.${task.id}` }, `Task #${task.number} `, el('span', { class: `badge ${task.status}` }, task.status)),
      el('p', { class: 'hint' }, work.starterLabel(task.started_by)),
      ...[task.role && el('p', { class: 'role-stamp' }, task.role.name + ', version ' + task.role.version)].filter(Boolean),
      el('p', { class: 'instruction' }, task.instruction),
      el('p', {}, `${task.repository} · `, task.test_command
        ? ['test: ', el('code', {}, task.test_command)]
        : task.mode === 'investigate' ? 'investigation' : 'publishes a decision'),
      el('p', {}, el('small', {}, `Request ID ${task.request_key} · ${new Date(task.created_at).toLocaleString()}`)),
      ...[
        task.status_reason && !hideOfflineReason && el('p', { class: 'note' }, task.status_reason),
        !task.computer.online && ['assigned', 'running', 'cancelling'].includes(task.status) &&
          el('p', { class: 'note offline', role: 'status' }, `${task.computer.name} is offline. This is the last status it confirmed` +
            `${task.computer.last_seen_at ? `, ${new Date(task.computer.last_seen_at).toLocaleString()}` : ''}. It may be out of date.`),
        waitingNote(task),
        moveOffer(task),
        ...pending.map(a => inbox.card(a, agentName(task.agent), 'task')),
        el('div', { class: 'actions' },
          ACTIVE.includes(task.status) && el('button', {
            class: 'danger', onclick: () => act(() => api(`/api/tasks/${task.id}/cancel`, { method: 'POST' }))
          }, 'Cancel task'),
          !task.work_item_id && el('button', { class: 'plain', onclick: () => resend(task) }, 'Resend same request'),
          attempt && el('button', {
            class: 'plain danger', onclick: () => {
              if (window.confirm('Erase stored output for this task? Its result, diff and costs stay.')) {
                act(() => api('/api/tasks/' + task.id + '/output', { method: 'DELETE' }))
              }
            }
          }, 'Erase stored output')),
        work.linkSection(task, items),
        work.changeSection(task),
        followUpForm(task),
        resultView(attempt, task),
        task.events.length > 0 && historyView(task)
      ].filter(Boolean))
  })
}

// Which way in the signed-out screen offers: sign in, the first account, or an invitation.
let loginMode = sessionStorage.getItem(PROJECT_INVITATION) ? 'invitation' : 'signin'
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
    failures = error.outage ? failures + 1 : 0
    timer = setTimeout(refresh, nextPoll())
  }
}

// The marks of the sign-in providers, in the colours their owners ask for.
const PROVIDER_MARKS = {
  github: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38l-.01-1.49c-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48l-.01 2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z"/></svg>',
  google: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.96 10.71a5.4 5.4 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A8.99 8.99 0 0 0 9 0 9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z"/></svg>'
}

function providerButton (provider) {
  const mark = el('span', { class: 'mark' })
  mark.innerHTML = PROVIDER_MARKS[provider.id] ?? ''
  return el('button', { type: 'button', class: `provider ${provider.id}`, onclick: () => withProvider(provider) },
    mark, el('span', {}, `Continue with ${provider.name}`))
}

function renderLogin () {
  const creating = loginMode !== 'signin'
  $('login').classList.toggle('creating', creating)
  $('login-title').textContent = loginMode === 'setup' ? 'Create the first account'
    : creating ? 'Create your account' : 'Sign in to NightShift'
  $('login-lead').hidden = creating
  $('setup-intro').hidden = loginMode !== 'setup'
  $('invite-intro').hidden = loginMode !== 'invitation'
  $('signin-form').hidden = creating
  $('register-form').hidden = !creating
  $('grant-name').textContent = loginMode === 'setup' ? 'Setup secret' : 'Invitation'
  $('grant-label').hidden = !creating
  if (loginMode === 'invitation' && !$('grant').value) $('grant').value = sessionStorage.getItem(PROJECT_INVITATION) ?? ''
  $('login-or-text').textContent = creating ? 'or with a password' : 'or'
  $('have-invitation').hidden = loginMode === 'setup'
  $('have-invitation').textContent = loginMode === 'signin' ? 'I have an invitation' : 'Back to sign in'
  $('login-or').hidden = !providers.length
  $('providers').replaceChildren(...providers.map(providerButton))
}

/** The grant travels in a request body, never in an address. */
/** The secret or invitation stands above both ways in, so each of them asks for it by itself. */
function grantMissing () {
  $('login-error').textContent = `Enter the ${loginMode === 'setup' ? 'setup secret' : 'invitation'} first`
  $('grant').focus()
}

async function withProvider (provider, purpose) {
  const grant = $('grant').value.trim()
  const joining = purpose !== 'link' && loginMode === 'invitation' && grant === sessionStorage.getItem(PROJECT_INVITATION)
  const returnTo = joining ? '#/projects' : location.hash
  const body = purpose === 'link'
    ? { purpose, returnTo }
    : loginMode === 'setup' ? { setupSecret: grant, returnTo }
      : loginMode === 'invitation' ? { invitation: grant, returnTo }
        : { returnTo }
  if (purpose !== 'link' && loginMode !== 'signin' && !grant) return grantMissing()
  try {
    const { url } = await api(`/api/auth/${provider.id}/start`, { method: 'POST', body })
    if (joining) sessionStorage.setItem(PROJECT_OAUTH, 'pending')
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
    if (path === '/api/register' && body.invitation && body.invitation === sessionStorage.getItem(PROJECT_INVITATION)) {
      sessionStorage.removeItem(PROJECT_INVITATION)
      navigate('#/projects')
    }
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
  if (!grant) return grantMissing()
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
  const identity = task.project_repository_id ?? task.repository_id
  const choices = agentChoices(identity)
  const agent = el('select', { id: 'follow-up-agent' }, choices.map(a =>
    el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
  agent.value = task.agent
  const projectDefaults = overview.projects.find(p => p.id === task.project_id)?.settings?.worker ?? {}
  const inheritedFor = selectedAgent => selectedAgent === task.agent
    ? agentInherited(task.worker_settings, task.agent)
    : {
        ...agentInherited(projectDefaults, selectedAgent),
        ...(task.worker_settings?.permission ? { permission: task.worker_settings.permission } : {})
      }
  const followWorker = workerFields(el, { id: `follow-up-launch-${task.id}`, inherited: inheritedFor(agent.value) })
  const syncFollowWorker = (resetValues = false) => {
    const nextAgent = choices.length > 1 ? agent.value : task.agent
    const profiles = workerAgents(overview, clonesOf(identity), {
      device: task.routing === 'any' ? '' : task.computer?.id ?? '',
      ids: [nextAgent]
    })
    followWorker.setAgents(profiles, resetValues ? {} : followWorker.value(), inheritedFor(nextAgent))
  }
  syncFollowWorker(true)
  agent.addEventListener('change', () => syncFollowWorker(true))
  const settingsPanel = el('details', { class: 'follow-up-settings' },
    el('summary', {}, 'Agent settings (optional)'), followWorker.node)
  const form = el('form', { id: 'follow-up', 'data-task': task.id },
    el('label', {}, 'Follow-up on the same branch', input),
    choices.length > 1 && el('label', {}, 'Agent', agent),
    settingsPanel,
    el('button', {}, 'Continue task'))
  let key = null
  form.addEventListener('submit', event => {
    event.preventDefault()
    key ??= crypto.randomUUID()
    const chosenSettings = followWorker.value()
    act(async () => {
      await api(`/api/tasks/${task.id}/follow-ups`,
        {
          method: 'POST',
          body: {
            instruction: input.value.trim(),
            ...(choices.length > 1 ? { agent: agent.value } : {}),
            ...(Object.keys(chosenSettings).length ? { settings: chosenSettings } : {})
          },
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
          attempt.role && el('small', {}, attempt.role.name + ', version ' + attempt.role.version),
          launchDetails(el, attempt.launch),
          el('p', {}, el('small', {}, used
            ? `Tokens: ${used.totalTokens?.toLocaleString()} (input ${used.input ?? '?'}, cached ${used.cacheRead ?? '?'}, output ${used.output ?? '?'})`
            : 'Tokens: not reported')),
          el('ol', {}, events.map(eventLine)),
          answered.length > 0 && el('p', {}, el('small', {}, `Your answers: ${answered.map(a => a.answers ? Object.values(a.answers).join('; ') : a.decision === 'accept' && a.detail.granted ? `allowed${inbox.reach(a.detail.granted)}` : a.decision).join('; ')}`)),
          !open && test && el('pre', {}, test.output || '(no output)'))
      })))
  }
  return el('section', {}, el('h3', {}, 'History'), el('ol', { class: 'history' }, sections))
}

let found = null
let searching = null
async function search () {
  const words = $('task-search').value.trim()
  const scope = panel
  const result = words ? (await api('/api/tasks?q=' + encodeURIComponent(words))).tasks : null
  if (scope === panel && words === $('task-search').value.trim()) found = result
}

$('task-search').addEventListener('input', () => {
  panel.put('filter', $('task-search').value)
  clearTimeout(searching)
  searching = setTimeout(() => search().then(renderOverview).catch(error => pageError(error.message)), 300)
})

$('sign-out').addEventListener('click', async () => {
  try {
    await inbox.forget().catch(() => {})
    await api('/api/session', { method: 'DELETE' })
    clearWindow()
    loading = true
    history.replaceState(null, '', location.pathname)
    location.reload()
  } catch (error) { pageError(error.message) }
})

function clearWindow () {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith('nightshift.window.')) sessionStorage.removeItem(key)
  }
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PENDING_PREFIX)) localStorage.removeItem(key)
  }
}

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

/** Explicit browser sign-in approval for the Mac Tauri project workspace (separate from device pairing). */
async function showDesktopAuth (id) {
  view = 'pair'
  const done = () => {
    arrivedDesktopAuth = null
    sessionStorage.removeItem('nightshift.desktop_auth')
    view = 'work'
    refresh()
  }
  let req
  try {
    req = await api(`/api/desktop-auth/${encodeURIComponent(id)}`)
  } catch (error) {
    arrivedDesktopAuth = null
    sessionStorage.removeItem('nightshift.desktop_auth')
    view = 'work'
    return pageError(error.message)
  }
  $('pair-approval').replaceChildren(el('section', {},
    el('h2', {}, 'Sign in to NightShift Mac workspace'),
    el('p', {}, 'The NightShift Mac app asks for a personal sign-in session to display your projects inside its window.'),
    el('p', {}, 'Approve only if the Mac app shows this code: ', el('strong', { class: 'code' }, req.userCode)),
    el('div', { class: 'actions' },
      el('button', {
        onclick: async () => {
          try {
            await api(`/api/desktop-auth/${req.id}/approve`, { method: 'POST' })
            pageError(null)
          } catch (error) {
            pageError(error.message)
          }
          done()
        }
      }, 'Approve Mac sign-in'),
      el('button', { class: 'plain', onclick: done }, 'Cancel'))))
}

async function showAccount () {
  const [account, config, github] = await Promise.all([api('/api/account'), api('/api/auth/config'), api('/api/account/github')])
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
  const connectGitHub = async () => {
    pageError(null)
    try {
      const { url } = await api('/api/account/github/start', { method: 'POST' })
      location.assign(url)
    } catch (error) { pageError(error.message) }
  }
  $('account').replaceChildren(
    pageHead({ el }, PLACES.account),
    el('section', {},
      el('h2', {}, 'Name and email'),
      el('form', { id: 'profile-form' },
        field('Name', 'profile-name', { value: account.name, required: true, maxlength: 100 }),
        field('Email', 'profile-email', { type: 'email', value: account.email ?? '' }),
        field(account.hasPassword ? 'New password (leave empty to keep it)' : 'Set a password', 'profile-password',
          { type: 'password', minlength: 10, autocomplete: 'new-password' }),
        account.hasPassword && field('Current password, needed to change email or password', 'profile-current',
          { type: 'password', autocomplete: 'current-password' }),
        el('button', {}, 'Save'))),
    el('section', {},
      el('h2', {}, 'GitHub for projects'),
      el('p', { class: 'hint' }, !github.configured ? 'GitHub repository access is unavailable on this NightShift site.'
        : github.connection?.expired ? `Reconnect @${github.connection.login} to use private repositories.`
          : github.connection ? `Connected as @${github.connection.login}. Only repositories granted to the NightShift GitHub App are available.`
            : 'Connect the GitHub account NightShift should use to access your project repositories.'),
      el('div', { class: 'actions' },
        github.configured && el('button', { type: 'button', onclick: connectGitHub }, github.connection ? 'Reconnect GitHub' : 'Connect GitHub'),
        github.configured && github.connection && el('button', { type: 'button', class: 'plain',
          onclick: () => save(() => api('/api/account/github/check', { method: 'POST' }), 'GitHub connection verified') }, 'Check connection'),
        github.configured && el('a', { href: github.install, target: '_blank', rel: 'noopener noreferrer' }, 'Grant repository access'),
        github.connection && el('button', { type: 'button', class: 'plain danger',
          onclick: () => save(() => api('/api/account/github', { method: 'DELETE' }), 'GitHub disconnected') }, 'Disconnect GitHub'))),
    rolesPage({ el, api }, null, overview.projects),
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

$('open-account').addEventListener('click', () => open('account'))

/** Show or close the form of a new task beside the list. */
function compose (shown) {
  composing = shown
  $('app').classList.toggle('composing', shown)
  $('task-head').replaceChildren(listHead({ el }, { ...(project ? sectionOf('tasks') : PLACES.work), actions: [
    el('button', { type: 'button', 'data-focus': 'new-task', 'aria-expanded': String(shown), 'aria-controls': 'new-task', onclick: () => {
      compose(!composing)
      if (composing) $('instruction').focus()
      else $('task-head').querySelector('button').focus()
    } }, icon('plus', 14), ' New task')] }))
}
$('close-task').addEventListener('click', () => {
  compose(false)
  $('task-head').querySelector('button').focus()
})

/** Open the form of a new task of the project that is open, from any of its sections. */
function newTask () {
  if (screen() === 'work' && !selected) {
    compose(true)
    return $('instruction').focus()
  }
  askedToCompose = true
  setFacet('tasks')
}

const draftFields = ['repository', 'task-computer', 'task-labels', 'agent', 'instruction', 'investigate', 'test-command', 'base-ref', 'priority']
function saveDraft () {
  const fields = Object.fromEntries(draftFields.map(id => [id, id === 'investigate' ? $(id).checked : $(id).value]))
  panel.put('draft', { ...fields, roleId: taskRole?.value(), settings: taskWorker?.value() })
}

function restoreDraft () {
  const draft = panel.get('draft')
  if (draft) {
    for (const id of draftFields) {
      if (id === 'investigate') $(id).checked = draft[id]
      else if (id === 'repository') $(id).value = overview.repositories.find(r => r.id === draft[id])?.project_repository_id ?? draft[id] ?? ''
      else if (draft[id] !== undefined) $(id).value = draft[id]
      if (id === 'repository') {
        if (draft[id] && !$(id).value) $('task-error').textContent = 'That repository is no longer available. Choose another repository.'
        renderRouting()
      }
    }
    renderAgents()
    agentNote()
  }
  $('investigate').dispatchEvent(new Event('change'))
}

$('task-computer').addEventListener('change', renderAgents)
$('task-form').addEventListener('input', saveDraft)
$('task-form').addEventListener('change', saveDraft)


// Unconfirmed request idempotency keys live in localStorage per account + request signature so a retry
// after "Not confirmed" and a closed window or crash reuses the same key instead of starting a second agent.
function loadPending (owner) {
  try { return JSON.parse(localStorage.getItem(PENDING_PREFIX + owner)) ?? {} } catch { return {} }
}
function savePending (owner, entries) {
  const keys = Object.keys(entries)
  if (!keys.length) return localStorage.removeItem(PENDING_PREFIX + owner)
  localStorage.setItem(PENDING_PREFIX + owner, JSON.stringify(Object.fromEntries(keys.slice(-10).map(k => [k, entries[k]]))))
}
function pendingRequestKey (owner, signature) {
  const entries = loadPending(owner)
  if (typeof entries[signature] === 'string') return entries[signature]
  const key = crypto.randomUUID()
  entries[signature] = key
  savePending(owner, entries)
  return key
}
function clearPendingRequest (owner, signature, key) {
  const entries = loadPending(owner)
  if (entries[signature] !== key) return
  delete entries[signature]
  savePending(owner, entries)
}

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
    routing: routingInput($('task-computer').value, $('task-labels').value),
    roleId: taskRole?.value(), settings: taskWorker?.value(),
    ...($('investigate').checked ? { mode: 'investigate', testCommand: null } : {})
  }
  const signature = JSON.stringify(body)
  const owner = overview.accountId
  const scope = panel
  const saved = JSON.stringify(scope.get('draft'))
  const key = pendingRequestKey(owner, signature)
  try {
    const task = await api('/api/tasks', { method: 'POST', body, headers: { 'Idempotency-Key': key } })
    clearPendingRequest(owner, signature, key)
    if (JSON.stringify(scope.get('draft')) === saved) {
      scope.put('draft', null)
      if (scope === panel) {
        $('instruction').value = ''
        taskRole = null
        taskWorker = null
        taskWorkerAgent = ''
      }
    }
    if (scope === panel && !loading) select(task.id)
  } catch (error) {
    if (error.status && error.status < 500) clearPendingRequest(owner, signature, key)
    if (scope === panel) $('task-error').textContent = error.status
      ? error.message
      : 'Not confirmed. Submit again: the same request ID is reused'
  }
})

$('investigate').addEventListener('change', () => {
  $('test-label').hidden = $('investigate').checked
  $('test-command').required = !$('investigate').checked
})

function open (view) {
  if (view === 'computers') return openComputer()
  navigate(nav.address({ view }))
}

for (const button of $('views').querySelectorAll('button')) button.addEventListener('click', () => open(button.dataset.view))

const helpers = {
  el, api, act, draw, refresh, open, agentChoices, routingChoices, routingInput, agentName, activityCard, notice: message => alertLine(message),
  overview: () => overview,
  project: () => project,
  facet: () => facet,
  chooseProject,
  setFacet,
  newTask,
  openObject, navigate,
  forget: (kind, id) => tabs.close({ kind, id }),
  panel: () => panel,
  openProjectTask: select,
  openTask: id => {
    const task = overview.allTasks.find(t => t.id === id)
    const owner = task?.project_id ?? overview.everything.find(r => r.id === task?.repository_id)?.project_id
    openObject('task', id, owner ?? project)
  },
  openComputer
}

for (const module of [work, flow, spend, health, discovery, projects, workspace, xray, cockpit, qa, discussions, files, deployments]) module.setup(helpers)
computers.setup({ ...helpers, agentName })
inbox.setup(helpers)

$('repository').addEventListener('change', renderAgents)
$('agent').addEventListener('change', () => { agentNote(); renderTaskWorker() })

$('status-agents').addEventListener('click', () => open('work'))
$('gallery-link').hidden = !['localhost', '127.0.0.1'].includes(location.hostname)

setupAppearance()
pageError(arrivedError)

addEventListener('hashchange', () => visit())
// A page that comes back into view is brought up to date at once.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && $('login').hidden && view !== 'missing') refresh()
})
addEventListener('pageshow', event => { if (event.persisted) visit({ fresh: true }) })
refresh()
