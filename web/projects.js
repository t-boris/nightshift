// Projects: groups of repositories. New repositories are cloned or created by a paired computer.
import * as work from './work.js'

let ui
const $ = id => document.getElementById(id)
export function setup (helpers) { ui = helpers }

const COLORS = ['#E5484D', '#F76B15', '#F5C518', '#30A46C', '#12A594', '#3E63DD', '#8E4EC6', '#D6409F']
const send = (path, body, method = 'POST') => ui.api(path, { method, body })

/** A colour set from code: the page's policy allows no style attributes. */
function swatch (node, color) {
  node.style.setProperty('--project', color)
  return node
}

function repositoryRow (repository, projects) {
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
function addForm (projectId, computers) {
  const { el } = ui
  if (!computers.length) return el('p', { class: 'hint' }, 'Pair a computer to add repositories.')
  return el('details', {}, el('summary', {}, 'Add a repository'),
    work.form(`add-${projectId ?? 'none'}`, 'Add', [
      work.field('Computer', el('select', { name: 'deviceId' }, computers.map(d => el('option', { value: d.id }, d.name)))),
      work.field('Git address to clone (leave empty to start a new repository)',
        el('input', { name: 'url', maxlength: 500, placeholder: 'https://github.com/owner/name.git' })),
      work.field('Folder name (needed for a new repository)', el('input', { name: 'name', maxlength: 64 }))
    ], values => send('/api/repository-requests',
      { ...values, projectId, kind: values.url.trim() ? 'clone' : 'create' })))
}

function projectCard (project, overview) {
  const { el, act } = ui
  const own = overview.everything.filter(r => r.project_id === project.id)
  const unassigned = overview.everything.filter(r => !r.project_id)
  const computers = overview.devices.filter(d => !d.revoked_at)
  const rename = el('input', { value: project.name, maxlength: 80, 'aria-label': 'Project name', 'data-keep': `name-${project.id}` })
  rename.addEventListener('change', () => act(() => send(`/api/projects/${project.id}`, { name: rename.value }, 'PATCH')))
  const existing = unassigned.length && el('select', { 'aria-label': 'Add an existing repository' },
    el('option', { value: '' }, 'Add an existing repository…'), unassigned.map(r => el('option', { value: r.id }, `${r.name} on ${r.device}`)))
  if (existing) {
    existing.addEventListener('change', () => existing.value &&
      act(() => send(`/api/repositories/${existing.value}/project`, { projectId: project.id }, 'PUT')))
  }
  return swatch(el('section', { class: 'project-card' },
    el('div', { class: 'project-head' }, rename,
      el('span', { class: 'swatches' }, COLORS.map(color => {
        const button = swatch(el('button', {
          class: 'swatch', title: color, 'aria-label': `Colour ${color}`, 'aria-pressed': String(color === project.color),
          onclick: () => act(() => send(`/api/projects/${project.id}`, { color }, 'PATCH'))
        }), color)
        return button
      })),
      el('button', {
        class: 'plain danger',
        onclick: () => act(() => send(`/api/projects/${project.id}`, undefined, 'DELETE'))
      }, 'Delete project')),
    el('ul', { class: 'item-list' }, own.length
      ? own.map(r => repositoryRow(r, overview.projects))
      : el('li', { class: 'hint' }, 'No repository yet.')),
    existing,
    addForm(project.id, computers)), project.color)
}

export async function renderProjects () {
  const { el, draw } = ui
  const overview = ui.overview()
  const { projects, requests, everything, devices } = overview
  draw('projects', [projects, requests, everything, devices.map(d => [d.id, d.name, Boolean(d.revoked_at)])], () => {
    const unassigned = everything.filter(r => !r.project_id)
    $('projects').replaceChildren(
      el('section', {}, el('h2', {}, 'New project'),
        el('p', { class: 'hint' }, 'A project holds the repositories that belong together. Choose it in the header to see only its work.'),
        work.form('new-project', 'Create project', [
          work.field('Name', el('input', { name: 'name', required: true, maxlength: 80 }))
        ], values => send('/api/projects', values))),
      ...projects.map(p => projectCard(p, overview)),
      unassigned.length
        ? el('section', {}, el('h2', {}, 'Repositories without a project'),
          el('ul', { class: 'item-list' }, unassigned.map(r => repositoryRow(r, projects))))
        : '',
      requests.length
        ? el('section', {}, el('h2', {}, 'Recently requested'),
          el('ul', { class: 'item-list' }, requests.map(q => el('li', {},
            el('div', {}, el('strong', {}, q.name), ` ${q.kind === 'clone' ? q.url : 'new repository'} · ${q.device}`,
              q.error && el('small', { class: 'block error' }, q.error)),
            el('span', { class: `badge ${q.status === 'done' ? 'succeeded' : q.status === 'failed' ? 'failed' : 'waiting'}` },
              q.status === 'pending' ? 'waiting for the computer' : q.status)))))
        : '')
  })
}
