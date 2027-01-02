// Workflows and their runs (F53).
import { rolePicker } from './roles.js'
import { icon } from './icons.js'
import { PLACES, listHead, sectionOf } from './layout.js'
import { agentInherited, launchDetails, multiWorkerFields, summarizeStepSettings, workerAgents, workerFields } from './worker-settings.js'
import { field, form, dollars } from './work.js'

const $ = id => document.getElementById(id)
let ui = null
// The workflow whose steps are being edited, and the step that is open in the editor ('new' for one to be added).
let editMode = null
let editing = null
// A delete is asked for by two presses; the first one is remembered here for a few seconds.
let armed = { id: null, at: 0 }
// A v2 workflow file carrying step settings waits for the owner's confirmation before import.
let pendingImport = null
let pendingExport = null

export function setup (helpers) { ui = helpers }
export function reset () { editMode = null; editing = null; armed = { id: null, at: 0 }; pendingImport = null; pendingExport = null }

const newKey = () => crypto.randomUUID()
const send = (path, body = {}, method = 'POST', key) => ui.api(path,
  { method, body, headers: key ? { 'Idempotency-Key': key } : {} })

/** Plan, approve, implement, then tests and a second agent's review side by side, then approve. */
const EXAMPLE = {
  steps: [
    { id: 'plan', name: 'Plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'Plan how to do this work item.' },
    { id: 'approve-plan', name: 'Approve the plan', kind: 'approval', after: ['plan'] },
    { id: 'implement', name: 'Implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'Implement the approved plan.', after: ['approve-plan'] },
    { id: 'tests', name: 'Tests', kind: 'check', command: 'npm test', after: ['implement'], retry: { step: 'implement', max: 2 } },
    { id: 'review', name: 'Review', kind: 'agent', role: 'review', agents: ['claude'], instruction: 'Review the change against the criteria.', after: ['implement'], retry: { step: 'implement', max: 1 } },
    { id: 'approve-result', name: 'Approve the result', kind: 'approval', after: ['tests', 'review'] }
  ]
}

const COLORS = { passed: 'var(--good)', failed: 'var(--bad)', active: 'var(--accent)', waiting: 'var(--warn)', stopped: 'var(--bad)', skipped: 'var(--muted)' }

function svg (tag, attributes, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  node.append(...children)
  return node
}

/** Steps in columns by how far they are from the start, with their edges and repair loops. */
function graph (steps, statuses = {}, pick = null) {
  const depth = new Map()
  const of = (id, seen = new Set()) => {
    if (depth.has(id)) return depth.get(id)
    if (seen.has(id)) return 0
    seen.add(id)
    const after = steps.find(s => s.id === id)?.after ?? []
    const value = after.length ? 1 + Math.max(...after.map(e => of(e.step, seen))) : 0
    depth.set(id, value)
    return value
  }
  const at = new Map()
  const rows = []
  for (const step of steps) {
    const column = of(step.id)
    rows[column] = (rows[column] ?? 0) + 1
    at.set(step.id, { x: 10 + column * 180, y: 10 + (rows[column] - 1) * 74 })
  }
  const width = 10 + rows.length * 180
  const height = 40 + Math.max(1, ...rows.filter(Boolean)) * 74
  const lines = []
  for (const step of steps) {
    const to = at.get(step.id)
    for (const edge of step.after) {
      const from = at.get(edge.step)
      if (from) {
        lines.push(svg('path', {
          d: `M${from.x + 150} ${from.y + 25} C${from.x + 170} ${from.y + 25} ${to.x - 20} ${to.y + 25} ${to.x} ${to.y + 25}`,
          fill: 'none', stroke: edge.on === 'failed' ? 'var(--bad)' : 'var(--muted)', 'marker-end': 'url(#arrow)',
          'stroke-dasharray': edge.on === 'failed' ? '4 3' : 'none'
        }))
      }
    }
    const back = step.retry && at.get(step.retry.step)
    if (back) {
      const low = height - 8
      lines.push(svg('path', { d: `M${to.x + 60} ${to.y + 50} C${to.x + 40} ${low} ${back.x + 120} ${low} ${back.x + 90} ${back.y + 50}`, fill: 'none', stroke: 'var(--warn)', 'stroke-dasharray': '3 3', 'marker-end': 'url(#arrow)' }),
        svg('text', { x: (to.x + back.x) / 2 + 75, y: low - 6, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--warn)' }, `repair ≤ ${step.retry.max}`))
    }
  }
  const nodes = steps.map(step => {
    const { x, y } = at.get(step.id)
    const status = statuses[step.id]
    const detail = step.kind === 'agent' ? `${step.role}: ${step.agents.join(', ')}` : step.kind === 'check' ? step.command : 'owner'
    const node = svg('g', pick ? { class: `pick${pick.open === step.id ? ' open' : ''}`, role: 'button', tabindex: 0, 'aria-label': `Edit ${step.name}` } : {},
      svg('rect', { x, y, width: 150, height: 50, rx: step.kind === 'approval' ? 25 : 6, fill: 'none', stroke: COLORS[status] ?? 'var(--line)', 'stroke-width': status ? 2.5 : 1.5 }),
      svg('text', { x: x + 75, y: y + 21, 'text-anchor': 'middle', 'font-size': 13, fill: 'currentColor' }, step.name.slice(0, 22)),
      svg('text', { x: x + 75, y: y + 38, 'text-anchor': 'middle', 'font-size': 11, fill: COLORS[status] ?? 'var(--muted)' }, (status ?? detail ?? '').slice(0, 24)))
    if (pick) {
      node.addEventListener('click', () => pick.on(step.id))
      node.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick.on(step.id) } })
    }
    return node
  })
  const marker = svg('defs', {}, svg('marker', { id: 'arrow', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' },
    svg('path', { d: 'M0 0L8 4L0 8z', fill: 'var(--muted)' })))
  return ui.el('div', { class: 'graph' }, svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Workflow graph' }, marker, ...lines, ...nodes))
}

function stepEditor (workflow, step) {
  const { el, act } = ui
  const steps = workflow.draft.steps
  const others = steps.filter(s => s.id !== step?.id)
  const overview = ui.overview()
  const clones = overview.repositories.filter(r => !workflow.projectId || r.project_id === workflow.projectId)
  const agents = [...new Set([...(step?.agents ?? []), ...clones.flatMap(r => ui.agentChoices(r.id).map(a => a.id))])]
  const inherited = overview.projects.find(p => p.id === workflow.projectId)?.settings?.worker ?? {}
  const optionsWrap = el('div', { class: 'step-worker-wrap' })
  let options = null
  let optionsMode = null
  const selected = () => [...node.querySelectorAll('input[name=agents]:checked')].map(b => b.value)
  const after = new Map((step?.after ?? []).map(e => [e.step, e.on]))
  const save = next => send(`/api/workflows/${workflow.id}`, { definition: { steps: next } }, 'PUT')
  const select = (name, options, value) => {
    const node = el('select', { name }, options.map(([v, text]) => el('option', { value: v }, text)))
    if (value !== undefined) node.value = value
    return node
  }
  let roleDefaults = {}
  const profile = rolePicker(ui, workflow.projectId, step?.roleId, values => {
    roleDefaults = values ?? {}
    updateOptions()
  })
  const node = form(`step-${workflow.id}-${step?.id ?? 'new'}`, step ? 'Save step' : 'Add step', [
    !step && field('Step id', el('input', { name: 'id', required: true, pattern: '[a-z][a-z0-9-]{0,30}', placeholder: 'tests' })),
    field('Name', el('input', { name: 'name', value: step?.name, maxlength: 100 })),
    field('Kind', select('kind', [['agent', 'agent'], ['check', 'check'], ['approval', 'approval']], step?.kind)),
    profile.node,
    field('Step purpose', select('role', [['plan', 'plan'], ['implement', 'implement'], ['review', 'review']], step?.role)),
    el('fieldset', {}, el('legend', {}, 'Eligible agents, first preferred'), agents.map(a => el('label', { class: 'check' },
      el('input', { type: 'checkbox', name: 'agents', value: a, checked: step?.agents?.includes(a) }), ` ${ui.agentName(a)}`))),
    optionsWrap,
    field('Instruction', el('textarea', { name: 'instruction', rows: 2 }, step?.instruction ?? '')),
    field('Required labels', el('input', { name: 'labels', value: step?.labels?.join(', '), maxlength: 800, placeholder: 'os:linux, tool:docker' })),
    field('Command (check or implement)', el('input', { name: 'command', value: step?.command, maxlength: 2000 })),
    el('fieldset', {}, el('legend', {}, 'Runs after'), others.map(o => el('div', {},
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `after-${o.id}`, checked: after.has(o.id) }), ` ${o.name}`),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `failed-${o.id}`, checked: after.get(o.id) === 'failed' }), ' only if it fails')))),
    field('If it fails, repair', select('retry', [['', 'no repair'], ...others.filter(o => o.role === 'implement').map(o => [o.id, o.name])], step?.retry?.step ?? '')),
    field('At most this many times', el('input', { name: 'max', type: 'number', min: 1, max: 5, value: step?.retry?.max ?? 2 }))
  ], async values => {
    const chosen = selected()
    const next = {
      id: step?.id ?? values.id,
      name: values.name || values.id,
      kind: values.kind,
      role: values.role,
      agents: chosen,
      ...(values.kind === 'agent' ? { roleId: profile.value(), settings: options?.value() ?? {} } : {}),
      instruction: values.instruction,
      command: values.command,
      ...(values.kind !== 'approval' && values.labels?.trim() ? { labels: values.labels.split(',').map(label => label.trim().toLowerCase()).filter(Boolean) } : {}),
      after: others.filter(o => values[`after-${o.id}`]).map(o => ({ step: o.id, on: values[`failed-${o.id}`] ? 'failed' : 'passed' })),
      retry: values.retry ? { step: values.retry, max: Number(values.max) } : undefined
    }
    await save(step ? steps.map(s => s.id === step.id ? next : s) : [...steps, next])
    editing = null
  })
  const toSingle = (vals, id) => {
    const scoped = id && vals?.agents?.[id]
    return {
      ...(vals?.permission !== undefined ? { permission: vals.permission } : {}),
      ...(scoped && Object.hasOwn(scoped, 'model') ? { model: scoped.model } : Object.hasOwn(vals ?? {}, 'model') ? { model: vals.model } : {}),
      ...(scoped && Object.hasOwn(scoped, 'skills') ? { skills: scoped.skills } : Object.hasOwn(vals ?? {}, 'skills') ? { skills: vals.skills } : {})
    }
  }
  const toMulti = (vals, ids) => {
    const perAgent = { ...(vals?.agents ?? {}) }
    const first = ids[0]
    if (first && !perAgent[first] && (Object.hasOwn(vals ?? {}, 'model') || Object.hasOwn(vals ?? {}, 'skills'))) {
      perAgent[first] = {
        ...(Object.hasOwn(vals, 'model') ? { model: vals.model } : {}),
        ...(Object.hasOwn(vals, 'skills') ? { skills: vals.skills } : {})
      }
    }
    return {
      ...(vals?.permission !== undefined ? { permission: vals.permission } : {}),
      ...(Object.keys(perAgent).length ? { agents: perAgent } : {})
    }
  }
  const effectiveInherited = (ids, multi) => {
    if (!multi) return { ...agentInherited(inherited, ids[0]), ...roleDefaults }
    const agentsMap = { ...(inherited.agents ?? {}) }
    const first = ids[0]
    if (first && (roleDefaults.model || roleDefaults.skills?.length)) {
      agentsMap[first] = {
        ...agentInherited(inherited, first),
        ...(roleDefaults.model ? { model: roleDefaults.model } : {}),
        ...(roleDefaults.skills?.length ? { skills: roleDefaults.skills } : {})
      }
    }
    return {
      ...inherited,
      ...(roleDefaults.permission ? { permission: roleDefaults.permission } : {}),
      ...(Object.keys(agentsMap).length ? { agents: agentsMap } : {})
    }
  }
  const updateOptions = (saved = options?.value() ?? {}) => {
    const isAgent = node.querySelector('[name=kind]').value === 'agent'
    const ids = selected()
    const multi = ids.length > 1 || Boolean(saved?.agents && Object.keys(saved.agents).length > 1)
    const mode = multi ? 'multi' : 'single'
    const nextInherited = effectiveInherited(ids, multi)
    if (mode !== optionsMode) {
      optionsMode = mode
      options = multi
        ? multiWorkerFields(el, { id: `step-launch-${workflow.id}`, inherited: nextInherited, agentName: ui.agentName })
        : workerFields(el, { id: `step-launch-${workflow.id}`, inherited: nextInherited })
      optionsWrap.replaceChildren(options.node)
    }
    profile.node.hidden = !isAgent
    optionsWrap.hidden = !isAgent
    options.node.hidden = !isAgent
    options.node.disabled = !isAgent
    const profiles = workerAgents(overview, clones, { ids })
    if (multi) options.setAgents(profiles, toMulti(saved, ids), { order: ids, inherited: nextInherited })
    else options.setAgents(profiles, toSingle(saved, ids[0]), nextInherited)
  }
  updateOptions(step?.settings ?? {})
  for (const control of node.querySelectorAll('[name=kind], [name=agents]')) {
    control.addEventListener('change', () => updateOptions())
  }
  return el('div', { class: 'editor' },
    el('div', { class: 'actions' }, el('b', {}, step ? `Step: ${step.name}` : 'New step'), el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'ib', title: 'Close the step', 'aria-label': 'Close the step', onclick: () => { editing = null; ui.refresh() } }, icon('x', 14))),
    node,
    step && el('button', {
      class: 'plain danger',
      onclick: () => act(async () => {
        await save(steps.filter(s => s.id !== step.id))
        editing = null
      })
    }, 'Remove step'))
}

/** Hand the exported file to the browser to save. */
function save (workflow, file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: 'application/json' }))
  link.download = `${workflow.name.replace(/[^\w.-]+/g, '-').slice(0, 60) || 'workflow'}.nightshift-workflow.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

/**
 * The file of a workflow, saved by the browser so it can be sent to someone. A file that carries the full text of
 * roles is shown first: which roles, and which of them are personal, so nothing private leaves unnoticed.
 */
async function download (workflow) {
  const file = await ui.api(`/api/workflows/${workflow.id}/export`)
  if (!Array.isArray(file.roles) || !file.roles.length) return save(workflow, file)
  const personal = new Set((await ui.api('/api/roles')).roles.map(role => role.id))
  const steps = workflow.draft?.steps ?? []
  const roles = file.roles.map((role, index) => ({
    name: role.name,
    personal: file.definition.steps.some(step => step.roleIndex === index && personal.has(steps.find(own => own.id === step.id)?.roleId)),
    full: role.settings?.permission === 'full'
  }))
  pendingExport = { id: workflow.id, file, roles }
  ui.refresh()
}

/** What an export will contain, with the choice to save it or not. */
function exportPreview (workflow) {
  const { el } = ui
  if (pendingExport?.id !== workflow.id) return null
  const close = () => { pendingExport = null; ui.refresh() }
  const section = el('section', { class: 'import-preview export-preview', role: 'region', 'aria-label': 'Review roles before exporting' },
    el('h3', { tabindex: '-1' }, `Review before exporting: ${workflow.name}`),
    el('p', {}, 'The file will contain the full text and default settings of these roles. Anyone you send it to can read them.'),
    el('ul', {}, pendingExport.roles.map(role => el('li', {},
      ...[el('strong', {}, role.name), role.personal && ' ', role.personal && el('span', { class: 'badge waiting' }, 'Personal role'),
        role.full && ' ', role.full && el('span', { class: 'badge failed' }, 'Full access')].filter(Boolean)))),
    el('p', { class: 'hint' }, 'Role history and local identifiers are not included.'),
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'confirm-export', onclick: () => { save(workflow, pendingExport.file); close() } }, 'Download file'),
      el('button', { type: 'button', class: 'plain cancel-export', onclick: close }, 'Cancel')))
  queueMicrotask(() => { if (section.isConnected && !section.contains(document.activeElement)) section.querySelector('h3').focus() })
  return section
}

/** The controls of the workflow itself: edit it, publish it, take it out of use, save it as a file, delete it. */
function workflowHead (workflow) {
  const { el, act } = ui
  const on = editMode === workflow.id
  const live = workflow.versions.length > 0 && !workflow.unpublished
  const sure = armed.id === workflow.id
  const state = !workflow.versions.length ? 'draft' : workflow.unpublished ? `unpublished (was v${workflow.versions[0].number})` : `published v${workflow.versions[0].number}`
  return el('div', { class: 'flow-head' },
    el('h2', {}, workflow.name, ' ', el('span', { class: `badge ${live ? 'succeeded' : 'waiting'}` }, state)),
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: on ? '' : 'plain', 'aria-pressed': String(on), title: on ? 'Stop editing' : 'Edit the steps of this workflow',
        onclick: () => { editMode = on ? null : workflow.id; editing = null; ui.refresh() } }, icon(on ? 'check' : 'pencil', 14), on ? ' Done' : ' Edit'),
      el('button', { type: 'button', disabled: workflow.problems.length > 0, title: workflow.problems.length ? 'Fix the problems first' : 'Make the draft the version that new runs use',
        onclick: () => act(() => send(`/api/workflows/${workflow.id}/publish`)) }, icon('send', 14), ' Publish'),
      live && el('button', { type: 'button', class: 'plain', title: 'No new run starts from it. Runs that are going finish.',
        onclick: () => act(() => send(`/api/workflows/${workflow.id}/unpublish`)) }, icon('eye-off', 14), ' Unpublish'),
      el('button', { type: 'button', class: 'plain', title: 'Save the workflow as a file that can be sent and imported',
        onclick: () => act(() => download(workflow)) }, icon('download', 14), ' Export'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', class: sure ? 'danger' : 'plain danger', title: 'Delete the workflow. Runs that finished keep its name.', onclick: () => {
        if (!sure) {
          armed = { id: workflow.id, at: Date.now() }
          setTimeout(() => { if (armed.id === workflow.id) { armed = { id: null, at: 0 }; ui.refresh() } }, 5000)
          return ui.refresh()
        }
        // A second press right after the first is a double click.
        if (Date.now() - armed.at < 700) return
        armed = { id: null, at: 0 }
        act(async () => {
          await send(`/api/workflows/${workflow.id}`, undefined, 'DELETE')
          ui.forget('workflow', workflow.id)
          ui.openObject('workflow', null)
          editMode = null
          editing = null
        })
      } }, icon('trash-2', 14), sure ? ' Press again to delete' : ' Delete')))
}

/** What the library workflow this copy came from has that the copy does not, and the way to take it over. */
function differenceNote (workflow) {
  const { el, act } = ui
  const d = workflow.difference
  if (!d) return null
  const changes = [d.added.length && `adds ${d.added.join(', ')}`, d.removed.length && `leaves out ${d.removed.join(', ')}`, d.changed.length && `changes ${d.changed.join(', ')}`].filter(Boolean)
  if (!changes.length) return el('p', { class: 'hint' }, `A copy of "${d.library}" in the library. Both are the same now; changes to either stay with it.`)
  return el('div', { class: 'note' },
    el('p', {}, `This is a copy of "${d.library}" in the library, and it differs. The library one ${changes.join('; ')}.`),
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'plain', title: 'Replace the draft of this copy with the draft of the library workflow. Nothing is published.',
        onclick: () => act(() => send(`/api/workflows/${workflow.id}/library`)) }, 'Take the library version into the draft')))
}

/** A work item that is ready goes through a published workflow of the project: the page that starts it. */
function runPanel (workflow, items) {
  const { el } = ui
  const ready = items.filter(i => ['ready', 'implementing'].includes(i.state))
  const drafts = items.filter(i => i.state === 'draft').length
  const explain = el('p', { class: 'hint' }, 'A run takes one work item through the steps of this workflow. Each agent step becomes a task that you can watch, and an approval step waits for you.')
  if (!workflow.versions.length) {
    return el('section', {}, el('h3', {}, 'Run this workflow'), explain, el('p', { class: 'note' }, 'It is not published yet. Press Publish above: a run uses a published version.'))
  }
  if (workflow.unpublished) {
    return el('section', {}, el('h3', {}, 'Run this workflow'), explain, el('p', { class: 'note' }, 'It is unpublished, so no run can start from it. Press Publish above to bring it back.'))
  }
  return el('section', {}, el('h3', {}, 'Run this workflow'), explain,
    ready.length
      ? form(`run-${workflow.id}`, 'Start the run', [
        field('Work item', el('select', { name: 'workItemId' }, ready.map(i => el('option', { value: i.id }, `${i.kind} ${i.number}: ${i.title}`)))),
        field('Priority', el('select', { name: 'priority' }, ['normal', 'high', 'urgent'].map(p => el('option', {}, p))))
      ], async (values, key) => {
        ui.openObject('run', (await send('/api/runs', { workflowId: workflow.id, ...values }, 'POST', key)).id)
      })
      : el('div', { class: 'note' },
        el('p', {}, drafts
          ? `No work item is ready. ${drafts} ${drafts === 1 ? 'is' : 'are'} still a draft: open it and mark it ready.`
          : 'This project has no work item to run yet. Write one down with what must be true when it is done, then mark it ready.'),
        el('div', { class: 'actions' }, el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('items') }, icon('clipboard-list', 14), ' Open work items'))))
}

/** At the top a workflow is a template that is edited. In a project it is a copy that is edited and run on a work item. */
function workflowView (workflow, { items, inProject, projects }) {
  const { el, act } = ui
  const on = editMode === workflow.id
  const open = on && editing ? workflow.draft.steps.find(s => s.id === editing) : undefined
  const rename = el('input', { value: workflow.name, maxlength: 100, 'aria-label': 'Name of the workflow', 'data-keep': `flow-name-${workflow.id}` })
  rename.addEventListener('change', () => rename.value.trim() && act(() => send(`/api/workflows/${workflow.id}`, { name: rename.value, definition: workflow.draft }, 'PUT')))
  const add = !inProject && !on && projects.length > 0
    ? el('select', { 'aria-label': 'Add this workflow to a project' }, el('option', { value: '' }, 'Add to a project…'), projects.map(p => el('option', { value: p.id }, p.name)))
    : null
  add?.addEventListener('change', () => add.value && act(async () => {
    await send(`/api/workflows/${workflow.id}/copy`, { projectId: add.value })
    ui.notice(`Added to the project. Open the project's Workflows to edit and run it.`)
  }))
  const configured = workflow.draft.steps
    .map(step => ({ step, ...summarizeStepSettings(step, ui.agentName) }))
    .filter(entry => entry.items.length > 0)
  return [
    workflowHead(workflow),
    exportPreview(workflow),
    inProject && differenceNote(workflow),
    on && el('div', { class: 'ws-field' }, el('label', {}, 'Name'), rename),
    workflow.problems.length > 0 && el('ul', { class: 'error' }, workflow.problems.map(p => el('li', {}, p.message))),
    graph(workflow.draft.steps, {}, on ? { open: editing, on: id => { editing = editing === id ? null : id; ui.refresh() } } : null),
    configured.length > 0 && el('section', { class: 'step-settings-summary' },
      el('h3', {}, 'Step agent settings'),
      el('ul', {}, configured.map(({ step, hasFull, items }) => el('li', {},
        ...[el('strong', {}, step.name || step.id), hasFull && ' ', hasFull && el('span', { class: 'badge failed' }, 'Full access'),
          ' · ', items.join(' · ')].filter(Boolean))))),
    on && !editing && el('p', { class: 'hint' }, 'Click a step to change it.'),
    on && el('div', { class: 'actions' }, el('button', { type: 'button', class: 'plain', onclick: () => { editing = 'new'; ui.refresh() } }, icon('plus', 14), ' Add a step')),
    on && editing && stepEditor(workflow, open),
    !on && !workflow.problems.length && !inProject && el('p', { class: 'hint' }, 'Every path is bounded and keeps its checks. A run is started from a project, on one of its work items.'),
    add && el('div', { class: 'actions' }, add),
    !on && inProject && runPanel(workflow, items)
  ].filter(Boolean)
}

function runView (run) {
  const { el, act } = ui
  const steps = run.definition.steps
  const current = Object.fromEntries(run.steps.filter(s => s.current).map(s => [s.step_id, s]))
  const stepOf = id => steps.find(s => s.id === id)
  const displayedStatus = step => step.status === 'active' && step.task_status === 'waiting' ? 'waiting' : step.status
  const renderStep = s => {
    const status = displayedStatus(s)
    const info = [s.agent && ui.agentName(s.agent), s.computer,
      s.tokens && `${Number(s.tokens).toLocaleString()} tokens`, s.usd && dollars(Number(s.usd))].filter(Boolean)
    return el('li', { class: s.current ? '' : 'stale' },
      el('div', {}, el('strong', {}, stepOf(s.step_id).name), s.iteration > 1 && ` · round ${s.iteration}`, !s.current && ' · replaced', ' ',
        el('span', { class: `badge ${status === 'passed' ? 'succeeded' : status === 'failed' ? 'failed' : 'waiting'}` }, status)),
      info.length > 0 && el('small', { class: 'block' }, info.join(' · ')),
      s.status === 'active' && s.status_reason && el('p', { class: 'note', role: 'status' }, s.status_reason),
      launchDetails(el, s.launch),
      s.task_id && el('div', { class: 'actions' },
        el('button', { class: 'plain', onclick: () => ui.openTask(s.task_id) }, s.questions ? `Task #${s.task_number}: answer ${s.questions} question` : `Watch task #${s.task_number}`)),
      s.input && el('details', {}, el('summary', {}, 'Input'), el('pre', {}, s.input)),
      s.output && el('details', {}, el('summary', {}, 'Result'), el('pre', {}, s.output)),
      s.current && s.status === 'waiting' && el('div', { class: 'actions' },
        el('button', { onclick: () => act(() => send(`/api/runs/${run.id}/steps/${s.step_id}`, { approve: true })) }, 'Approve'),
        el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/runs/${run.id}/steps/${s.step_id}`, { approve: false })) }, 'Refuse')))
  }
  return [
    el('h2', {}, `Run ${run.number}: ${run.name} v${run.version} `, el('span', { class: `badge ${run.status}` }, run.status)),
    el('p', {}, `Work item ${run.item_number}: ${run.item}`),
    run.reason && el('p', { class: 'note' }, run.reason),
    graph(steps, Object.fromEntries(Object.entries(current).map(([id, s]) => [id, displayedStatus(s)]))),
    run.status === 'running' && el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/runs/${run.id}/stop`)) }, 'Stop the run'),
    el('ul', { class: 'steps' }, run.steps.map(renderStep))
  ].filter(Boolean)
}

/** A file chosen by the owner becomes a draft workflow, at the top or in the project that is open. */
function importer (projectId) {
  const { el, act } = ui
  const input = el('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Workflow file' })
  const finishImport = async (document, targetProject) => {
    const { id } = await send('/api/workflows/import', { document, projectId: targetProject || undefined, confirmRoles: pendingImport?.document === document })
    pendingImport = null
    ui.openObject('workflow', id)
    editMode = null
    editing = null
  }
  input.addEventListener('change', () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    act(async () => {
      let document
      try {
        document = JSON.parse(await file.text())
      } catch {
        throw new Error('That file is not a NightShift workflow: it is not JSON.')
      }
      const steps = Array.isArray(document?.definition?.steps) ? document.definition.steps : []
      const configured = document?.format === 'nightshift-workflow' && document.version >= 2
        ? steps.map(step => ({ step, ...summarizeStepSettings(step, ui.agentName) })).filter(e => e.items.length > 0)
        : []
      if (configured.length || document?.version === 3) {
        pendingImport = { document, projectId: projectId || undefined, configured }
        return
      }
      await finishImport(document, projectId)
    })
  })
  const preview = pendingImport && el('section', { class: 'import-preview', role: 'region', 'aria-label': 'Review workflow settings before import' },
    el('h3', { tabindex: '-1' }, `Review before importing: ${pendingImport.document.name || 'Workflow'}`),
    pendingImport.document.version === 3 && el('div', { class: 'role-import' },
      el('b', {}, 'Import these roles as new copies?'),
      (Array.isArray(pendingImport.document.roles) ? pendingImport.document.roles : []).map(r => {
        const s = summarizeStepSettings({ settings: r?.settings }, ui.agentName)
        return el('details', {},
          el('summary', {}, ...[String(r?.name || 'Unnamed role'), s.hasFull && ' ', s.hasFull && el('span', { class: 'badge failed' }, 'Full access')].filter(Boolean)),
          s.items.length > 0 && el('p', { class: 'hint' }, s.items.join(' · ')),
          el('pre', {}, String(r?.prompt ?? '')))
      })),
    (pendingImport.configured.some(e => e.hasFull) || (Array.isArray(pendingImport.document.roles) &&
      pendingImport.document.roles.some(r => r?.settings?.permission === 'full'))) && el('p', { class: 'import-warning', role: 'status' },
      el('span', { class: 'badge failed' }, 'Full access'),
      ' One or more steps request full access. The workflow is imported as a draft, and full access runs only where your computer allows it.'),
    pendingImport.configured.length > 0 && el('p', { class: 'hint' }, 'This file includes step agent settings (models, permission modes or skills):'),
    el('ul', {}, pendingImport.configured.map(({ step, hasFull, items }) => el('li', {},
      ...[el('strong', {}, step.name || step.id), hasFull && ' ', hasFull && el('span', { class: 'badge failed' }, 'Full access'),
        ' · ', items.join(' · ')].filter(Boolean)))),
    el('div', { class: 'actions' },
      el('button', {
        type: 'button', class: 'confirm-import',
        onclick: () => act(() => finishImport(pendingImport.document, pendingImport.projectId))
      }, 'Import as draft'),
      el('button', {
        type: 'button', class: 'plain cancel-import',
        onclick: () => { pendingImport = null; ui.refresh() }
      }, 'Cancel')))
  return el('div', { class: 'importer' },
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'plain', title: 'Add a workflow that was exported from NightShift', onclick: () => input.click() }, icon('upload', 14), ' Import a file'), input),
    preview)
}

/** Whether the form of a new workflow is open over the list. */
let adding = false

export async function renderFlows ({ kind, id, detail }) {
  const selected = { [kind]: id }
  const { el, api, draw } = ui
  const overview = ui.overview()
  const inProject = Boolean(overview.project)
  const [{ workflows: library, runs }, listed, own] = await Promise.all([
    api('/api/workflows'),
    api(inProject ? `/api/items?project=${encodeURIComponent(overview.project)}` : '/api/items'),
    inProject ? api(`/api/workflows?project=${encodeURIComponent(overview.project)}`) : null])
  const workflows = inProject ? own.workflows : library
  const items = overview.within(listed.items)
  // Workflow definitions are shared. Inside a project: its runs, and the items they start on. At the top level a run
  // can only be one of a repository that belongs to no project.
  const shown = inProject ? overview.within(own.runs)
    : runs.filter(r => !overview.everything.find(x => x.id === r.repository_id)?.project_id)
  const defaultId = overview.projects.find(p => p.id === overview.project)?.default_workflow_id
  const stateOf = w => w.unpublished ? 'unpublished' : w.version ? `v${w.version}` : 'draft'
  draw('flow-list', [workflows, library, shown, selected, inProject, defaultId, pendingImport, adding], () => {
    const row = (kind, id, text, badge) => el('li', { class: selected[kind] === id ? 'selected' : '' },
      el('button', { class: 'plain', onclick: () => ui.openObject(kind, id) }, text),
      badge && el('span', { class: 'badge' }, badge))
    const fromLibrary = inProject && library.length > 0
      ? el('select', { 'aria-label': 'Add a workflow from the library' }, el('option', { value: '' }, 'Add from the library…'), library.map(w => el('option', { value: w.id }, `${w.name} (${stateOf(w)})`)))
      : null
    fromLibrary?.addEventListener('change', () => fromLibrary.value && ui.act(async () => {
      const { id } = await send(`/api/workflows/${fromLibrary.value}/copy`, { projectId: overview.project })
      ui.openObject('workflow', id)
      editMode = null
      editing = null
    }))
    $('flow-list').replaceChildren(...[
      listHead(ui, { ...(inProject ? sectionOf('flows') : PLACES.flows), actions: [!inProject && el('button', {
        type: 'button', 'aria-pressed': String(adding), 'data-focus': 'new-workflow', onclick: () => {
          adding = !adding
          ui.refresh()
        }
      }, icon('plus', 14), ' New')] }),
      adding && !inProject && form('new-workflow', 'Create', [
        field('Name', el('input', { name: 'name', required: true, maxlength: 100 })),
        field('Start from', el('select', { name: 'from' }, el('option', { value: 'example' }, 'plan, implement, test, review, two approvals'), el('option', { value: 'empty' }, 'empty')))
      ], async ({ name, from }) => {
        const { id } = await send('/api/workflows', { name, definition: from === 'example' ? EXAMPLE : { steps: [] } })
        adding = false
        ui.openObject('workflow', id)
      }),
      (inProject || shown.length > 0) && el('h2', {}, inProject ? 'Runs' : 'Runs outside projects'),
      (inProject || shown.length > 0) && el('ul', { class: 'item-list' }, shown.map(r => row('run', r.id, `${r.number}: ${r.item}`, r.awaits_owner ? 'needs you' : r.status))),
      inProject && !shown.length && el('p', { class: 'hint' }, 'No run in this project yet.'),
      (inProject || shown.length > 0) && el('h2', {}, inProject ? 'Workflows of the project' : 'Workflows'),
      el('ul', { class: 'item-list' }, workflows.map(w => row('workflow', w.id, w.name, w.id === defaultId ? `Default · ${stateOf(w)}` : stateOf(w)))),
      !workflows.length && el('p', { class: 'hint' }, inProject
        ? 'No workflow in this project yet. Add one from the library below, or import a file.'
        : 'No workflow yet.'),
      fromLibrary,
      inProject && !library.length && el('p', { class: 'hint' }, 'The library is empty. Templates are made under Workflows at the top of the site.'),
      importer(inProject ? overview.project : null)].filter(Boolean))
  })
  draw('flow-detail', [detail, editMode, editing, armed.id, pendingExport, inProject, overview.projects.map(p => p.id), selected.workflow && items.map(i => [i.id, i.state])], () => {
    $('flow-detail').replaceChildren(...(!detail ? [el('p', { class: 'hint' }, inProject ? 'Select a run, or a workflow of the project.' : 'Select a workflow.')]
      : selected.run ? runView(detail) : workflowView(detail, { items, inProject, projects: overview.projects })))
  })
}
