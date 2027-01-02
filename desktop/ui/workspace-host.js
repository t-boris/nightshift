// Embedded Project Workspace for the NightShift Mac Tauri app.
// Reuses the exact shared web project surfaces (`shared/*.js`) over typed native IPC (`site_api`),
// backed by a separate browser-approved user session (`desktop-session.json`) and never by device pairing.
import * as nav from './shared/navigation.js'
import * as workspace from './shared/workspace.js'
import { pageHead, sectionOf } from './shared/layout.js'
import * as projects from './shared/projects.js'
import * as work from './shared/work.js'
import * as flow from './shared/flow.js'
import * as spend from './shared/spend.js'
import * as health from './shared/health.js'
import * as discovery from './shared/discovery.js'
import * as xray from './shared/xray.js'
import * as cockpit from './shared/cockpit.js'
import * as qa from './shared/qa.js'
import * as discussions from './shared/discussions.js'
import * as files from './shared/files.js'
import * as deployments from './shared/deployments.js'
import { icon } from './shared/icons.js'
import { pollDelay } from './shared/pace.js'

const $ = id => document.getElementById(id)
const invoke = (...args) => window.__TAURI__.core.invoke(...args)
const POLL_MS = 2500

let active = false
let authState = null
let authPollTimer = null
let pollTimer = null
let rendering = false
let again = false
let rawOverview = null
let overview = null
let currentHash = '#/projects'
let view = 'projects'
let project = ''
let facet = ''
let route = null
let panel = null
let selectedTaskId = null
let autoOpenedSingleProject = false
const rendered = {}

const AGENT_NAMES = { codex: 'Codex', claude: 'Claude Code', copilot: 'GitHub Copilot', antigravity: 'Antigravity', cline: 'Cline' }
const agentName = id => AGENT_NAMES[id] ?? id ?? 'The agent'

function el (tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'onclick') node.addEventListener('click', value)
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value)
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false))
  return node
}

function setNotice (text = '') {
  const node = $('ws-notice')
  if (!node) return
  node.hidden = !text
  node.textContent = text
}

function setError (text = '') {
  const node = $('ws-error')
  if (!node) return
  node.hidden = !text
  node.textContent = text
}

/** Member API proxy strictly through native Tauri IPC (never direct fetch, never pairing credentials). */
async function api (path, { method = 'GET', body, headers = {} } = {}) {
  const idempotencyKey = headers['Idempotency-Key'] ?? headers['idempotency-key'] ?? undefined
  const response = await invoke('site_api', {
    request: {
      method: String(method || 'GET').toUpperCase(),
      path,
      ...(body !== undefined ? { body } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {})
    }
  })
  if (!response || !response.ok) {
    const status = response?.status ?? 503
    const err = new Error(response?.body?.error || `Request failed (${status})`)
    err.status = status
    err.outage = status >= 500
    throw err
  }
  return response.body ?? {}
}

function draw (key, data, build) {
  const signature = JSON.stringify(data)
  if (rendered[key] === signature) return
  const kept = [...document.querySelectorAll('#ws-shell [data-keep]')]
    .map(node => ({ name: node.dataset.keep, value: node.value, focused: node === document.activeElement }))
  const held = document.activeElement?.dataset?.focus
  build()
  if (held) document.querySelector(`#ws-shell [data-focus="${CSS.escape(held)}"]`)?.focus({ preventScroll: true })
  for (const { name, value, focused } of kept) {
    const node = document.querySelector(`#ws-shell [data-keep="${CSS.escape(name)}"]`)
    if (!node || !value) continue
    node.value = value
    node.dispatchEvent(new Event('input', { bubbles: true }))
    if (focused) node.focus()
  }
  rendered[key] = signature
}

function narrow (result) {
  const inside = view === 'projects' ? project : ''
  const repositories = result.repositories.filter(r => !inside || r.project_id === inside)
  const projectRepositories = (result.projectRepositories ?? []).filter(r => !inside || r.project_id === inside)
  const ids = new Set(repositories.map(r => r.id))
  const within = list => inside ? list.filter(entry => entry.project_id !== undefined ? entry.project_id === inside : ids.has(entry.repository_id)) : list
  return {
    ...result,
    everything: result.repositories,
    repositories,
    projectRepositories,
    tasks: within(result.tasks),
    active: within(result.active),
    allActive: result.active,
    allTasks: result.tasks,
    project: inside,
    within
  }
}

const screen = () => view === 'projects' && project ? workspace.BORROWED[facet] ?? 'projects' : view

function clonesOf (id) {
  return overview?.projectRepositories?.find(r => r.id === id)?.clones
    ?? overview?.repositories?.filter(r => r.id === id) ?? []
}

function cloneComputers (id) {
  const devices = new Set(clonesOf(id).map(c => c.device_id))
  return (overview?.devices ?? []).filter(d => devices.has(d.id))
}

function routingChoices (id) {
  return [el('option', { value: '' }, 'Any of my computers that fits'), ...cloneComputers(id).map(d =>
    el('option', { value: d.id }, `${d.name}${d.online ? '' : ' (offline)'}`))]
}

const routingInput = (device, labels) => ({
  computer: device ? 'named' : 'any',
  ...(device ? { device } : {}),
  labels: String(labels ?? '').split(',').map(label => label.trim().toLowerCase()).filter(Boolean)
})

function agentChoices (repositoryId, target = '') {
  const choices = new Map()
  for (const clone of clonesOf(repositoryId)) {
    if (target && clone.device_id !== target) continue
    const agents = (overview?.devices ?? []).find(d => d.id === clone.device_id)?.agents ?? []
    for (const agent of agents.filter(a => a.found)) {
      const blocked = !agent.available ? (agent.reason || 'the agent is unavailable')
        : clone.destinations.includes(agent.destination) ? null : `the folder does not permit "${agent.destination}"`
      if (!choices.has(agent.id) || !blocked) choices.set(agent.id, { ...agent, blocked })
    }
  }
  return [...choices.values()]
}

function activityCard (item) {
  return el('div', { class: 'activity' },
    el('div', { class: 'activity-head' },
      el('button', { type: 'button', class: 'plain', onclick: () => openTask(item.id) }, `#${item.number} ${item.instruction.slice(0, 80)}`),
      el('span', { class: `badge ${item.status}` }, item.status)),
    el('small', {}, `${agentName(item.agent)} on ${item.device} · ${item.repository} · ${work.starterLabel(item.started_by)}`),
    item.status !== 'cancelling' && el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'danger', onclick: () => act(() => api(`/api/tasks/${item.id}/cancel`, { method: 'POST' })) }, 'Stop')))
}

async function act (fn) {
  setError('')
  try {
    await fn()
    await refreshWorkspace({ fresh: true })
  } catch (error) {
    setError(error.message)
  }
}

function navigate (hash) {
  currentHash = hash || '#/projects'
  selectedTaskId = null
  setError('')
  setNotice('')
  return refreshWorkspace({ fresh: false })
}

function chooseProject (id, next = 'overview') {
  return navigate(id ? nav.address({ project: id, facet: next }) : '#/projects')
}

function setFacet (next, section) {
  return navigate(nav.address({ project, facet: next, section }))
}

function openObject (kind, id, scope = project, device) {
  if (kind === 'conversation') {
    document.querySelector('[data-show="live"]')?.click()
    return
  }
  return navigate(nav.objectLink(kind, id, scope, device))
}

function openTask (id) {
  const task = overview?.allTasks?.find(t => t.id === id)
  const owner = task?.project_id ?? overview?.everything?.find(r => r.id === task?.repository_id)?.project_id
  return navigate(nav.objectLink('task', id, owner ?? project))
}

function openComputer () {
  document.querySelector('[data-show="computer"]')?.click()
}

function renderProjectTasks (taskDetail) {
  const container = $('ws-task')
  if (!container) return
  if (taskDetail) {
    const u = taskDetail.usage ?? null
    const usageLine = u
      ? `${u.tokens?.toLocaleString?.() ?? u.tokens ?? 0} tokens${u.cost != null ? ` · $${Number(u.cost).toFixed(4)}` : ''}`
      : 'No measured model usage recorded'
    const duration = taskDetail.started_at && taskDetail.finished_at
      ? `${Math.max(0, Math.round((new Date(taskDetail.finished_at) - new Date(taskDetail.started_at)) / 1000))} s`
      : taskDetail.started_at ? 'Running' : 'Queued'
    container.replaceChildren(
      el('div', { class: 'ws-row wrap' },
        el('button', { type: 'button', class: 'plain', onclick: () => setFacet('overview') }, icon('chevron-left', 14), ' Back to project'),
        el('h2', {}, `Task #${taskDetail.number} · ${taskDetail.status}`)),
      el('p', {}, taskDetail.instruction),
      el('div', { class: 'ws-card' },
        el('dl', { class: 'ws-kv' },
          el('dt', {}, 'Initiator'), el('dd', {}, taskDetail.started_by || 'Account owner'),
          el('dt', {}, 'Mac'), el('dd', {}, taskDetail.device_name || taskDetail.device_id || 'Unassigned'),
          el('dt', {}, 'Agent / Model'), el('dd', {}, `${agentName(taskDetail.agent)}${taskDetail.model ? ` · ${taskDetail.model}` : ''}`),
          el('dt', {}, 'Duration'), el('dd', {}, duration),
          el('dt', {}, 'Usage'), el('dd', {}, usageLine),
          taskDetail.pull_request?.url && el('dt', {}, 'Pull request'),
          taskDetail.pull_request?.url && el('dd', {}, el('a', { href: taskDetail.pull_request.url, target: '_blank', rel: 'noreferrer' }, taskDetail.pull_request.url)))),
      taskDetail.output?.length > 0 && el('section', { class: 'ws-card' },
        el('h3', {}, 'Output log'),
        el('pre', { class: 'wb-log', tabindex: '0' },
          taskDetail.output.map(line => line.text || JSON.stringify(line)).join('\n'))))
    return
  }
  const list = overview?.tasks ?? []
  container.replaceChildren(
    pageHead({ el }, { ...sectionOf('tasks'), actions: [
      el('button', { type: 'button', class: 'plain', onclick: () => setFacet('cockpit') }, icon('play', 13), ' Open Cockpit')] }),
    el('section', { class: 'ws-card' },
      list.length
        ? el('ul', { class: 'ws-list' }, list.slice(0, 50).map(t => el('li', {},
            el('div', { class: 'g' },
              el('button', { type: 'button', class: 'plain', onclick: () => openTask(t.id) }, `#${t.number} ${t.instruction.slice(0, 90)}`),
              el('small', {}, `${t.status} · ${agentName(t.agent)} · ${work.starterLabel(t.started_by)}`)))))
        : el('p', { class: 'hint' }, 'No tasks recorded for this project yet.')))
}

function showWorkspaceScreen () {
  const here = screen()
  const hasProject = view === 'projects' && Boolean(project)
  $('project-nav').hidden = !hasProject
  $('projects').hidden = here !== 'projects'
  $('items').hidden = here !== 'items'
  $('usage').hidden = here !== 'usage'
  $('flows').hidden = here !== 'flows'
  $('discovery').hidden = here !== 'discovery'
  $('spending').hidden = here !== 'spending'
  $('ws-task').hidden = !(here === 'work' || Boolean(selectedTaskId))
}

function renderTopBar (page) {
  const current = overview?.projects?.find(p => p.id === page.project)
  const facetTitle = sectionOf(page.facet)?.title
  const crumbs = ['Projects']
  if (current) crumbs.push(current.name)
  if (current && page.facet && page.facet !== 'overview') crumbs.push(facetTitle || page.facet)
  $('ws-breadcrumbs').textContent = crumbs.join(' / ')
  $('ws-account').textContent = authState?.account
    ? `${authState.account.name || authState.account.email || 'Signed in'}`
    : 'Signed in'
  if (current?.color) document.documentElement.style.setProperty('--project', current.color)
  else document.documentElement.style.removeProperty('--project')
}

function showAuthGate (errorText = '') {
  $('ws-auth-gate').hidden = false
  $('ws-shell').hidden = true
  const siteInput = $('ws-site')
  if (siteInput && !siteInput.value && authState?.site) siteInput.value = authState.site
  if (authState?.pending) {
    $('ws-signin-waiting').hidden = false
    $('ws-signin-code').textContent = authState.pending.userCode || ''
  } else {
    $('ws-signin-waiting').hidden = true
  }
  const errNode = $('ws-auth-error')
  if (errNode) {
    errNode.hidden = !errorText
    errNode.textContent = errorText
  }
}

function stopAuthPolling () {
  clearInterval(authPollTimer)
  authPollTimer = null
}

async function checkAuthStatus () {
  try {
    authState = await invoke('site_auth_status')
  } catch (error) {
    authState = { signedIn: false, site: null }
    showAuthGate(String(error))
    return false
  }
  if (!authState.signedIn) {
    showAuthGate()
    return false
  }
  $('ws-auth-gate').hidden = true
  $('ws-shell').hidden = false
  return true
}

// Requests that failed one after another, so that a site in trouble is asked less often.
let failures = 0

// A window that comes back into view is brought up to date at once.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && active && authState?.signedIn) refreshWorkspace()
})

export async function refreshWorkspace ({ fresh = true } = {}) {
  clearTimeout(pollTimer)
  if (!active) return
  if (rendering) {
    again = true
    return
  }
  rendering = true
  try {
    if (!authState?.signedIn) {
      const ok = await checkAuthStatus()
      if (!ok) return
    }
    const parsed = nav.parse(currentHash)
    let result = null
    if (!fresh && rawOverview) {
      const hasProject = !parsed.project || rawOverview.projects.some(p => p.id === parsed.project)
      if (hasProject) result = rawOverview
    }
    if (!result) {
      result = await api('/api/overview')
      rawOverview = result
    }
    let targetParsed = parsed
    if (currentHash === '#/projects' && !autoOpenedSingleProject && Array.isArray(result.projects) && result.projects.length === 1) {
      autoOpenedSingleProject = true
      currentHash = nav.address({ project: result.projects[0].id, facet: 'overview' })
      targetParsed = nav.parse(currentHash)
    }
    const page = await nav.resolve(targetParsed, result, api)
    const prevProject = project
    view = page.view
    project = page.project
    facet = page.facet
    selectedTaskId = page.kind === 'task' ? page.id : null
    route = page
    panel = nav.session(sessionStorage, result.accountId, project)
    overview = narrow(result)
    if (prevProject !== page.project) workspace.reset()
    for (const key of Object.keys(rendered)) delete rendered[key]
    flow.reset()
    discovery.reset()
    spend.reset()
    workspace.section(page.section || 'general')

    renderTopBar(page)
    const here = screen()
    if (view === 'projects') {
      const toolDetail = ['xrayRun', 'cockpitBatch', 'discussionThread', 'qaRun', 'prototype', 'environmentObservation'].includes(page.kind) ? page.detail : null
      await workspace.render(toolDetail)
    }
    if (here === 'items') await work.renderItems(page.detail)
    if (here === 'usage') await work.renderUsage(project)
    if (here === 'flows') await flow.renderFlows(page)
    if (here === 'discovery') await discovery.renderDiscovery(page.detail)
    if (here === 'spending') await spend.renderSpending()
    if (here === 'work' || selectedTaskId) renderProjectTasks(page.kind === 'task' ? page.detail : null)

    showWorkspaceScreen()
    failures = 0
  } catch (error) {
    failures = error.status >= 400 && error.status < 500 ? 0 : failures + 1
    if (error.status === 401) {
      rawOverview = null
      overview = null
      authState = { ...(authState ?? {}), signedIn: false }
      showAuthGate('Your desktop workspace session expired. Sign in again in your browser.')
      return
    }
    if (error.status === 404) {
      setError('This address is unavailable for this account.')
      return
    }
    setError(error.message || 'Could not load project workspace.')
  } finally {
    rendering = false
    if (again) {
      again = false
      pollTimer = setTimeout(() => refreshWorkspace({ fresh: true }), 0)
    } else if (active && authState?.signedIn) {
      pollTimer = setTimeout(() => refreshWorkspace({ fresh: true }), pollDelay(POLL_MS, { hidden: document.hidden, failures }))
    }
  }
}

export async function activate ({ hash } = {}) {
  active = true
  if (hash) currentHash = hash
  const signedIn = await checkAuthStatus()
  if (signedIn) await refreshWorkspace({ fresh: true })
}

export function deactivate () {
  active = false
  clearTimeout(pollTimer)
  pollTimer = null
}

export function openHash (hash) {
  currentHash = hash || '#/projects'
  if (active) return refreshWorkspace({ fresh: false })
}

const helpers = {
  el,
  api,
  act,
  draw,
  refresh: () => refreshWorkspace({ fresh: true }),
  open: nextView => navigate(nav.address({ view: nextView })),
  agentChoices,
  routingChoices,
  routingInput,
  agentName,
  activityCard,
  notice: message => setNotice(message),
  overview: () => overview,
  project: () => project,
  facet: () => facet,
  chooseProject,
  setFacet,
  // A task is written on the site; this window shows the tasks of the project and its Cockpit.
  newTask: () => setFacet('tasks'),
  openObject,
  navigate,
  forget: () => {},
  panel: () => panel,
  openProjectTask: openTask,
  openTask,
  openComputer
}

for (const mod of [work, flow, spend, health, discovery, projects, workspace, xray, cockpit, qa, discussions, files, deployments]) {
  mod.setup(helpers)
}

export function mountWorkspaceHost () {
  const form = $('ws-signin-form')
  form?.addEventListener('submit', async event => {
    event.preventDefault()
    stopAuthPolling()
    setError('')
    const site = $('ws-site')?.value.trim() || undefined
    try {
      const started = await invoke('site_auth_start', { site })
      authState = { ...(authState ?? {}), site: started.site, signedIn: false, pending: started }
      showAuthGate()
      if (started.approveUrl) {
        await invoke('open_site', { url: started.approveUrl }).catch(() => {})
      }
      authPollTimer = setInterval(async () => {
        try {
          const polled = await invoke('site_auth_poll')
          if (polled.signedIn) {
            stopAuthPolling()
            authState = { ...polled, signedIn: true, pending: null }
            $('ws-auth-gate').hidden = true
            $('ws-shell').hidden = false
            await refreshWorkspace({ fresh: true })
          } else if (!polled.pending) {
            stopAuthPolling()
            authState = { ...(authState ?? {}), signedIn: false, pending: null }
            showAuthGate(polled.error || 'Desktop sign-in did not complete.')
          }
        } catch (err) {
          stopAuthPolling()
          showAuthGate(String(err))
        }
      }, 1500)
    } catch (error) {
      showAuthGate(String(error))
    }
  })

  $('ws-refresh')?.addEventListener('click', () => refreshWorkspace({ fresh: true }))
  $('ws-open-browser')?.addEventListener('click', () => {
    if (authState?.site) {
      const target = `${authState.site}/${currentHash || '#/projects'}`
      invoke('open_site', { url: target }).catch(e => setError(String(e)))
    }
  })
  $('ws-sign-out')?.addEventListener('click', async () => {
    stopAuthPolling()
    clearTimeout(pollTimer)
    await invoke('site_sign_out').catch(() => {})
    rawOverview = null
    overview = null
    project = ''
    facet = ''
    autoOpenedSingleProject = false
    authState = { ...(authState ?? {}), signedIn: false, account: null, pending: null }
    showAuthGate()
  })

  // Handle internal hash links and external http(s) links cleanly inside the Mac workspace.
  $('ws-shell')?.addEventListener('click', event => {
    const link = event.target?.closest?.('a[href]')
    if (!link) return
    const href = link.getAttribute('href') || ''
    if (href.startsWith('#/')) {
      event.preventDefault()
      // Asking for the list of projects shows it, even when there is only one.
      if (href === '#/projects') autoOpenedSingleProject = true
      navigate(href)
    } else if (href.startsWith('http://') || href.startsWith('https://')) {
      event.preventDefault()
      invoke('open_site', { url: href }).catch(e => setError(String(e)))
    }
  })

  document.addEventListener('nightshift:page', event => {
    if (event.detail?.page === 'workspace') activate()
    else deactivate()
  })

  // Tray "Open Cockpit" opens the embedded Project Workspace right inside the Mac window.
  window.__TAURI__?.event?.listen?.('open-project-workspace', () => {
    document.querySelector('[data-show="workspace"]')?.click()
  })

  // Launch flag `--open-workspace` opens the embedded Project Workspace directly on startup.
  invoke('initial_page').then(page => {
    if (page === 'workspace') document.querySelector('[data-show="workspace"]')?.click()
  }).catch(() => {})
}

if (typeof document !== 'undefined' && $('ws-signin-form')) {
  mountWorkspaceHost()
}
