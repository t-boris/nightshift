// Projects: what the owner has of each, drawn as cards when no project is chosen. The pieces that the workspace of a
// chosen project shares with the cards (what a project is doing, the add forms) live here too.
import { icon } from './icons.js'
import * as work from './work.js'

let ui
const $ = id => document.getElementById(id)
export function setup (helpers) { ui = helpers }

/** Set by what asks the workspace to open with the form that starts a project manager. */
export const wanted = { manager: false }
export const COLORS = ['#E5484D', '#F76B15', '#F5C518', '#30A46C', '#12A594', '#3E63DD', '#8E4EC6', '#D6409F']
const send = (path, body, method = 'POST') => ui.api(path, { method, body })
// A manager in one of these states can hear its agents; `succeeded` means it has finished a turn and is idle.
const LIVE = ['assigned', 'running', 'waiting', 'succeeded']
const STATE = { running: 'working', succeeded: 'idle', assigned: 'starting', waiting: 'starting' }

/** A colour set from code: the page's policy allows no style attributes. */
export function swatch (node, color) {
  node.style.setProperty('--c', color)
  return node
}

/** What a project is doing now, from what the service said about everything. */
export function summaryOf (project, overview) {
  const repositories = overview.everything.filter(r => r.project_id === project.id)
  const ids = new Set(repositories.map(r => r.id))
  const active = overview.allActive.filter(a => ids.has(a.repository_id))
  const managers = overview.conversations.filter(c => c.manager_project === project.id)
  const manager = managers.find(c => LIVE.includes(c.status)) ?? null
  const latest = managers[0]
  const failedManager = !manager && ['failed', 'interrupted'].includes(latest?.status) ? latest : null
  return {
    repositories, active, manager, failedManager,
    projectRepositories: (overview.projectRepositories ?? []).filter(r => r.project_id === project.id),
    computers: [...new Set(repositories.map(r => r.device_id))],
    working: active.length,
    waiting: active.filter(a => a.approvals.some(p => !p.routed_to)).length
  }
}

export const managerState = manager => manager ? STATE[manager.status] ?? manager.status : null

/** One line about the manager of a project. */
export function managerLine (summary, overview) {
  const manager = summary.manager ?? summary.failedManager
  if (!manager) return 'No manager'
  const computer = overview.devices.find(d => d.id === manager.device_id)?.name
  return `Manager ${managerState(manager)}${computer ? ` on ${computer}` : ''}`
}

/** A small form that makes a project, and then says so. */
export function addProjectForm (done) {
  const { el, act } = ui
  const name = el('input', { name: 'name', required: true, maxlength: 80, placeholder: 'Name of the project', 'aria-label': 'Name of the project', 'data-keep': 'new-project' })
  const form = el('form', { class: 'ws-add' }, name,
    el('button', { title: 'Create project' }, icon('plus', 14), ' Create'))
  form.addEventListener('submit', event => {
    event.preventDefault()
    act(async () => {
      const { id } = await send('/api/projects', { name: name.value })
      name.value = ''
      done(id)
    })
  })
  return form
}

export function repositoryRow (repository, projects) {
  const { el, act } = ui
  const move = el('select', { 'aria-label': `Project of ${repository.name}`, 'data-repository': repository.id },
    el('option', { value: '' }, 'No project'), projects.map(p => el('option', { value: p.id }, p.name)))
  move.value = repository.project_id ?? ''
  move.addEventListener('change', () => act(() => send(`/api/repositories/${repository.id}/project`, { projectId: move.value }, 'PUT')))
  return el('li', {},
    el('div', {}, el('strong', {}, repository.name), el('small', { class: 'block' }, `${repository.device} · ${repository.path}`)),
    move)
}

/** Clone an address or start a new repository on a computer, straight into a project. */
export function addForm (projectId, computers, { open = false, deviceId = null } = {}) {
  const { el } = ui
  if (!computers.length) return el('p', { class: 'hint' }, 'Pair a computer to add repositories.')
  const computer = el('select', { name: 'deviceId' }, computers.map(d => el('option', { value: d.id }, d.name)))
  if (deviceId && computers.some(d => d.id === deviceId)) computer.value = deviceId
  const body = work.form(`add-${projectId ?? 'none'}`, 'Add', [
      work.field('Computer', computer),
      work.field('Git address to clone (leave empty to start a new repository)',
        el('input', { name: 'url', maxlength: 500, placeholder: 'https://github.com/owner/name.git' })),
      work.field('Folder name (needed for a new repository)', el('input', { name: 'name', maxlength: 64 }))
    ], values => send('/api/repository-requests',
      { ...values, projectId, kind: values.url.trim() ? 'clone' : 'create' }))
  return open ? el('div', { class: 'ws-add-repository' }, body)
    : el('details', { class: 'ws-add-repository' }, el('summary', {}, 'Add a repository'), body)
}

/** The requests to clone or create a repository that were made lately, and how they went. */
export function requestsList (requests) {
  const { el } = ui
  return el('ul', { class: 'item-list' }, requests.map(q => el('li', {},
    el('div', {}, el('strong', {}, q.name), ` ${q.kind === 'clone' ? q.url : 'new repository'} · ${q.device}`,
      q.error && el('small', { class: 'block error' }, q.error)),
    el('span', { class: `badge ${q.status === 'done' ? 'succeeded' : q.status === 'failed' ? 'failed' : 'waiting'}` },
      q.status === 'pending' ? 'waiting for the computer' : q.status))))
}

function projectCard (project, overview) {
  const { el } = ui
  const summary = summaryOf(project, overview)
  const count = (n, one, many) => el('div', {}, el('b', {}, String(n)), el('span', {}, n === 1 ? one : many))
  const open = next => () => ui.chooseProject(project.id, next)
  return swatch(el('section', { class: 'ws-project-card' },
    el('h2', {}, swatch(el('span', { class: 'ws-dot' }), project.color), project.name),
    el('div', { class: 'ws-meta' }, managerLine(summary, overview)),
    el('div', { class: 'ws-counts' },
      count(summary.projectRepositories.filter(r => r.clones.length).length, 'repository', 'repositories'), count(summary.computers.length, 'computer', 'computers'),
      count(summary.working, 'working', 'working'), count(summary.waiting, 'waiting', 'waiting')),
    el('div', { class: 'ws-actions' },
      el('button', { class: 'plain', onclick: open('overview') }, 'Open'),
      el('button', { class: 'plain', title: 'Start a project manager', onclick: () => { wanted.manager = true; open('overview')() } }, icon('bot', 13), ' Manager'),
      el('button', { class: 'plain', title: 'Start a task', onclick: open('tasks') }, icon('play', 13), ' Task'))), project.color)
}

let adding = false

/** The projects as cards, with what belongs to none of them. */
export async function renderProjects () {
  const { el, draw } = ui
  const overview = ui.overview()
  const { projects, requests, everything, devices } = overview
  const cards = projects.map(p => [p.id, p.name, p.color, summaryOf(p, overview).working, summaryOf(p, overview).waiting,
    summaryOf(p, overview).manager?.status, summaryOf(p, overview).projectRepositories.filter(r => r.clones.length).length, summaryOf(p, overview).computers.length])
  draw('ws-cards', [cards, requests, everything.filter(r => !r.project_id).map(r => r.id), adding, devices.map(d => [d.id, d.name])], () => {
    const unassigned = everything.filter(r => !r.project_id)
    $('projects').replaceChildren(...[
      el('div', { class: 'ws-top' }, el('h1', {}, 'Projects'), el('span', { class: 'grow' }),
        el('button', { class: 'plain', onclick: () => { adding = !adding; ui.refresh() } }, icon('plus', 14), ' Add project')),
      adding && el('section', { class: 'ws-panel' }, el('b', {}, 'Add a project'),
        el('p', { class: 'hint' }, 'A project holds the repositories that belong together, and the computers, agents and costs that go with them.'),
        addProjectForm(id => { adding = false; ui.chooseProject(id, 'overview') })),
      el('div', { class: 'ws-grid' }, ...projects.map(p => projectCard(p, overview)),
        el('button', { class: 'ws-project-card add', onclick: () => { adding = true; ui.refresh() } },
          icon('plus', 22), el('span', {}, 'Add project'))),
      el('p', { class: 'hint' }, 'Open a project to work inside it: its repositories, computers, agents, tasks, work items, workflows, calls and costs.'),
      unassigned.length
        ? el('section', {}, el('h2', {}, 'Repositories without a project'),
          el('ul', { class: 'item-list' }, unassigned.map(r => repositoryRow(r, projects))))
        : null,
      requests.length ? el('section', {}, el('h2', {}, 'Recently requested'), requestsList(requests)) : null].filter(Boolean))
  })
}
