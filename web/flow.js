// Workflows and their runs (F53).
import { field, form, dollars } from './work.js'

const $ = id => document.getElementById(id)
let ui = null
let selected = { workflow: null, run: null }
let editing = null

export function setup (helpers) { ui = helpers }
export function openRun (id) { selected = { workflow: null, run: id }; editing = null }
export function reset () { selected = { workflow: null, run: null }; editing = null }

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
function graph (steps, statuses = {}) {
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
    return svg('g', {},
      svg('rect', { x, y, width: 150, height: 50, rx: step.kind === 'approval' ? 25 : 6, fill: 'none', stroke: COLORS[status] ?? 'var(--line)', 'stroke-width': status ? 2.5 : 1.5 }),
      svg('text', { x: x + 75, y: y + 21, 'text-anchor': 'middle', 'font-size': 13, fill: 'currentColor' }, step.name.slice(0, 22)),
      svg('text', { x: x + 75, y: y + 38, 'text-anchor': 'middle', 'font-size': 11, fill: COLORS[status] ?? 'var(--muted)' }, (status ?? detail ?? '').slice(0, 24)))
  })
  const marker = svg('defs', {}, svg('marker', { id: 'arrow', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' },
    svg('path', { d: 'M0 0L8 4L0 8z', fill: 'var(--muted)' })))
  return ui.el('div', { class: 'graph' }, svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Workflow graph' }, marker, ...lines, ...nodes))
}

function stepEditor (workflow, step) {
  const { el, act } = ui
  const steps = workflow.draft.steps
  const others = steps.filter(s => s.id !== step?.id)
  const agents = ui.agentChoices(ui.overview().repositories[0]?.id)
  const after = new Map((step?.after ?? []).map(e => [e.step, e.on]))
  const save = next => send(`/api/workflows/${workflow.id}`, { definition: { steps: next } }, 'PUT')
  const select = (name, options, value) => {
    const node = el('select', { name }, options.map(([v, text]) => el('option', { value: v }, text)))
    if (value !== undefined) node.value = value
    return node
  }
  const node = form(`step-${workflow.id}-${step?.id ?? 'new'}`, step ? 'Save step' : 'Add step', [
    !step && field('Step id', el('input', { name: 'id', required: true, pattern: '[a-z][a-z0-9-]{0,30}', placeholder: 'tests' })),
    field('Name', el('input', { name: 'name', value: step?.name, maxlength: 100 })),
    field('Kind', select('kind', [['agent', 'agent'], ['check', 'check'], ['approval', 'approval']], step?.kind)),
    field('Agent role', select('role', [['plan', 'plan'], ['implement', 'implement'], ['review', 'review']], step?.role)),
    el('fieldset', {}, el('legend', {}, 'Eligible agents, first preferred'), agents.map(a => el('label', { class: 'check' },
      el('input', { type: 'checkbox', name: 'agents', value: a.id, checked: step?.agents?.includes(a.id) }), ` ${a.name}`))),
    field('Instruction', el('textarea', { name: 'instruction', rows: 2 }, step?.instruction ?? '')),
    field('Command (check or implement)', el('input', { name: 'command', value: step?.command, maxlength: 2000 })),
    el('fieldset', {}, el('legend', {}, 'Runs after'), others.map(o => el('div', {},
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `after-${o.id}`, checked: after.has(o.id) }), ` ${o.name}`),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `failed-${o.id}`, checked: after.get(o.id) === 'failed' }), ' only if it fails')))),
    field('If it fails, repair', select('retry', [['', 'no repair'], ...others.filter(o => o.role === 'implement').map(o => [o.id, o.name])], step?.retry?.step ?? '')),
    field('At most this many times', el('input', { name: 'max', type: 'number', min: 1, max: 5, value: step?.retry?.max ?? 2 }))
  ], async values => {
    const chosen = [...node.querySelectorAll('input[name=agents]:checked')].map(b => b.value)
    const next = {
      id: step?.id ?? values.id,
      name: values.name || values.id,
      kind: values.kind,
      role: values.role,
      agents: chosen,
      instruction: values.instruction,
      command: values.command,
      after: others.filter(o => values[`after-${o.id}`]).map(o => ({ step: o.id, on: values[`failed-${o.id}`] ? 'failed' : 'passed' })),
      retry: values.retry ? { step: values.retry, max: Number(values.max) } : undefined
    }
    await save(step ? steps.map(s => s.id === step.id ? next : s) : [...steps, next])
    editing = null
  })
  return el('div', { class: 'editor' }, node, step && el('button', {
    class: 'plain danger',
    onclick: () => act(async () => {
      await save(steps.filter(s => s.id !== step.id))
      editing = null
    })
  }, 'Remove step'))
}

/** At the top a workflow is a template that is edited. In a project it is chosen and run on a work item. */
function workflowView (workflow, items, inProject) {
  const { el, act } = ui
  const ready = items.filter(i => ['ready', 'implementing'].includes(i.state))
  return [
    el('h2', {}, workflow.name, ' ', el('span', { class: 'badge' }, workflow.versions.length ? `published version ${workflow.versions[0].number}` : 'draft')),
    graph(workflow.draft.steps),
    !inProject && (workflow.problems.length
      ? el('ul', { class: 'error' }, workflow.problems.map(p => el('li', {}, p.message)))
      : el('p', { class: 'hint' }, 'Every path is bounded and keeps its checks.')),
    !inProject && el('div', { class: 'actions' },
      el('button', { disabled: workflow.problems.length > 0, onclick: () => act(() => send(`/api/workflows/${workflow.id}/publish`)) }, 'Publish'),
      workflow.draft.steps.map(s => el('button', { class: 'plain', onclick: () => { editing = s.id; ui.refresh() } }, `Edit ${s.name}`)),
      el('button', { class: 'plain', onclick: () => { editing = 'new'; ui.refresh() } }, 'New step')),
    !inProject && editing && stepEditor(workflow, workflow.draft.steps.find(s => s.id === editing)),
    !inProject && el('p', { class: 'hint' }, 'A run is started from a project, on one of its work items.'),
    inProject && !workflow.versions.length && el('p', { class: 'hint' }, 'This workflow is not published yet. Publish it under Workflows.'),
    inProject && workflow.versions.length > 0 && el('section', {}, el('h3', {}, 'Run a work item'),
      ready.length
        ? form(`run-${workflow.id}`, 'Start run', [
          field('Work item', el('select', { name: 'workItemId' }, ready.map(i => el('option', { value: i.id }, `${i.kind} ${i.number}: ${i.title}`)))),
          field('Priority', el('select', { name: 'priority' }, ['normal', 'high', 'urgent'].map(p => el('option', {}, p))))
        ], async (values, key) => {
          selected = { workflow: null, run: (await send('/api/runs', { workflowId: workflow.id, ...values }, 'POST', key)).id }
        })
        : el('p', { class: 'hint' }, 'Mark a work item ready first.'))
  ].filter(Boolean)
}

function runView (run) {
  const { el, act } = ui
  const steps = run.definition.steps
  const current = Object.fromEntries(run.steps.filter(s => s.current).map(s => [s.step_id, s]))
  const stepOf = id => steps.find(s => s.id === id)
  return [
    el('h2', {}, `Run ${run.number}: ${run.name} v${run.version} `, el('span', { class: `badge ${run.status}` }, run.status)),
    el('p', {}, `Work item ${run.item_number}: ${run.item}`),
    run.reason && el('p', { class: 'note' }, run.reason),
    graph(steps, Object.fromEntries(Object.entries(current).map(([id, s]) => [id, s.status]))),
    run.status === 'running' && el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/runs/${run.id}/stop`)) }, 'Stop the run'),
    el('ul', { class: 'steps' }, run.steps.map(s => el('li', { class: s.current ? '' : 'stale' },
      el('div', {}, el('strong', {}, stepOf(s.step_id).name), s.iteration > 1 && ` · round ${s.iteration}`, !s.current && ' · replaced', ' ',
        el('span', { class: `badge ${s.status === 'passed' ? 'succeeded' : s.status === 'failed' ? 'failed' : 'waiting'}` }, s.status)),
      s.task_id && el('small', { class: 'block' }, [s.agent ?? '—', s.computer, s.tokens && `${Number(s.tokens).toLocaleString()} tokens`, s.usd && dollars(Number(s.usd)), s.status === 'active' && s.task_status, s.status === 'active' && s.status_reason].filter(Boolean).join(' · ')),
      s.task_id && el('div', { class: 'actions' },
        el('button', { class: 'plain', onclick: () => ui.openTask(s.task_id) }, s.questions ? `Task #${s.task_number}: answer ${s.questions} question` : `Watch task #${s.task_number}`)),
      s.input && el('details', {}, el('summary', {}, 'Input'), el('pre', {}, s.input)),
      s.output && el('details', {}, el('summary', {}, 'Result'), el('pre', {}, s.output)),
      s.current && s.status === 'waiting' && el('div', { class: 'actions' },
        el('button', { onclick: () => act(() => send(`/api/runs/${run.id}/steps/${s.step_id}`, { approve: true })) }, 'Approve'),
        el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/runs/${run.id}/steps/${s.step_id}`, { approve: false })) }, 'Refuse')))))
  ].filter(Boolean)
}

export async function renderFlows () {
  const { el, api, draw } = ui
  const [{ workflows, runs }, listed] = await Promise.all([api('/api/workflows'), api('/api/items')])
  const overview = ui.overview()
  const inProject = Boolean(overview.project)
  const items = overview.within(listed.items)
  // Workflow definitions are shared. Inside a project: its runs, and the items they start on. At the top level a run
  // can only be one of a repository that belongs to no project.
  const shown = inProject ? overview.within(runs)
    : runs.filter(r => !overview.everything.find(x => x.id === r.repository_id)?.project_id)
  draw('flow-list', [workflows, shown, selected, inProject], () => {
    const row = (kind, id, text, badge) => el('li', { class: selected[kind] === id ? 'selected' : '' },
      el('button', { class: 'plain', onclick: () => { selected = { workflow: null, run: null, [kind]: id }; editing = null; ui.refresh() } }, text),
      badge && el('span', { class: 'badge' }, badge))
    $('flow-list').replaceChildren(...[
      (inProject || shown.length > 0) && el('h2', {}, inProject ? 'Runs' : 'Runs outside projects'),
      (inProject || shown.length > 0) && el('ul', { class: 'item-list' }, shown.map(r => row('run', r.id, `${r.number}: ${r.item}`, r.awaits_owner ? 'needs you' : r.status))),
      inProject && !shown.length && el('p', { class: 'hint' }, 'No run in this project yet.'),
      el('h2', {}, inProject ? 'Workflows to run' : 'Workflows'),
      el('ul', { class: 'item-list' }, workflows.map(w => row('workflow', w.id, w.name, w.version ? `v${w.version}` : 'draft'))),
      !workflows.length && el('p', { class: 'hint' }, inProject ? 'No workflow yet. Templates are made under Workflows at the top.' : 'No workflow yet.'),
      !inProject && form('new-workflow', 'Create', [
        field('Name', el('input', { name: 'name', required: true, maxlength: 100 })),
        field('Start from', el('select', { name: 'from' }, el('option', { value: 'example' }, 'plan, implement, test, review, two approvals'), el('option', { value: 'empty' }, 'empty')))
      ], async ({ name, from }) => {
        const { id } = await send('/api/workflows', { name, definition: from === 'example' ? EXAMPLE : { steps: [] } })
        selected = { workflow: id, run: null }
      })].filter(Boolean))
  })
  const detail = selected.run ? await api(`/api/runs/${selected.run}`) : selected.workflow ? await api(`/api/workflows/${selected.workflow}`) : null
  draw('flow-detail', [detail, editing, inProject, selected.workflow && items.map(i => [i.id, i.state])], () => {
    $('flow-detail').replaceChildren(...(!detail ? [el('p', { class: 'hint' }, inProject ? 'Select a run, or a workflow to run.' : 'Select a workflow.')]
      : selected.run ? runView(detail) : workflowView(detail, items, inProject)))
  })
}
