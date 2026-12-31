// Work items with their evidence (F35, F52, F62, F63), review and merge (F60, F61) and usage (F27).
import { agentInherited, workerAgents, workerFields } from './worker-settings.js'
const $ = id => document.getElementById(id)
let ui = null
let usageGroup = 'project'
let usageKey = null

export function setup (helpers) { ui = helpers }

/** Forget what was selected, when another project is chosen. */
export function reset () {
  usageKey = ui.panel().get('usageKey')
  usageGroup = ui.panel().get('usageGroup') ?? 'project'
}

function filterUsage (group, key) {
  usageGroup = group
  usageKey = key
  ui.panel().put('usageGroup', group)
  ui.panel().put('usageKey', key)
  ui.refresh()
}

const newKey = () => crypto.randomUUID()
const post = (path, body = {}, key) => ui.api(path,
  { method: 'POST', body, headers: key ? { 'Idempotency-Key': key } : {} })
const short = commit => commit?.slice(0, 10) ?? '—'
export const field = (label, control) => ui.el('label', {}, label, control)

/** A form whose values survive redraws, sent once per click. */
export function form (name, label, fields, send) {
  const { el, act } = ui
  const button = el('button', {}, label)
  const node = el('form', {}, fields, button)
  let key = newKey()
  for (const control of node.querySelectorAll('input, textarea, select')) control.dataset.keep = `${name}.${control.name}`
  node.addEventListener('submit', event => {
    event.preventDefault()
    button.disabled = true
    const values = Object.fromEntries(new FormData(node))
    act(async () => {
      try {
        await send(values, key)
        node.reset()
        key = newKey()
      } finally {
        button.disabled = false
      }
    })
  })
  return node
}

const PROOF = {
  passed: ['succeeded', 'passed'],
  failed: ['failed', 'failed'],
  stale: ['waiting', 'stale: the change was amended'],
  blocked: ['waiting', 'could not run'],
  uncovered: ['cancelled', 'not checked']
}

const NEXT = {
  ready: 'Mark ready',
  implementing: 'Back to implementing',
  checking: 'Move to checking',
  review: 'Move to review',
  done: 'Close as done',
  draft: 'Back to draft',
  dropped: 'Drop'
}

function criterionRow (item, criterion) {
  const { el, act } = ui
  const [tone, text] = PROOF[criterion.proof]
  const latest = criterion.latest
  return el('li', {},
    el('div', {}, `${criterion.position}. ${criterion.body} `, el('span', { class: `badge ${tone}` }, text)),
    criterion.check_command && el('small', {}, 'check: ', el('code', {}, criterion.check_command)),
    latest && el('small', {}, ' · last run on ', el('code', {}, short(latest.revision)), `, exit ${latest.exit_code} `,
      el('button', { class: 'plain', onclick: () => ui.openTask(latest.task_id) }, 'open the run')),
    el('div', { class: 'actions' },
      criterion.check_command && el('button', {
        class: 'plain', onclick: () => act(() => post(`/api/items/${item.id}/checks`, { criterionId: criterion.id }, newKey()))
      }, 'Run check'),
      latest?.outcome === 'failed' && el('button', {
        class: 'plain',
        onclick: () => act(async () => { ui.openObject('item', (await post(`/api/evidence/${latest.id}/bug`)).id) })
      }, 'Make a bug'),
      !['done', 'dropped'].includes(item.state) && el('button', {
        class: 'plain danger',
        onclick: () => act(() => ui.api(`/api/items/${item.id}`, { method: 'PATCH', body: { removeCriterion: criterion.id } }))
      }, 'Remove')))
}

function noteRow (note) {
  const { el } = ui
  const published = note.kind === 'decision' && note.status === 'accepted'
    ? note.commit ? `in Git as ${short(note.commit)}`
      : note.sync_status === 'failed' ? `not in Git: ${note.sync_reason}` : 'saved here, waiting for a computer to write it to Git'
    : null
  return el('li', {},
    el('strong', {}, note.kind), ` ${note.body}`,
    note.answer && el('p', {}, `Answer: ${note.answer}`),
    published && el('small', {}, ` · ${published}`),
    note.status === 'open' && note.kind !== 'note' && form(`accept-${note.id}`,
      note.kind === 'question' ? 'Answer' : 'Accept decision',
      [field(note.kind === 'question' ? 'Answer' : 'Reason (optional)',
        el('input', { name: 'answer', maxlength: 10000, required: note.kind === 'question' }))],
      values => post(`/api/notes/${note.id}/accept`, values)))
}

function itemView (item) {
  const { el, act } = ui
  const open = !['done', 'dropped'].includes(item.state)
  const repository = item.project_repository_id ?? item.repository_id
  const agents = ui.agentChoices(repository)
  return [
    el('h2', {}, `${item.kind} ${item.number}: ${item.title} `, el('span', { class: 'badge' }, item.state)),
    item.description && el('p', { class: 'instruction' }, item.description),
    el('div', { class: 'actions' }, Object.entries(item.next).map(([state, missing]) => el('button', {
      class: state === 'dropped' ? 'plain danger' : 'plain',
      disabled: missing.length > 0,
      title: missing.join('; '),
      onclick: () => act(() => post(`/api/items/${item.id}/state`, { state }))
    }, NEXT[state]))),
    Object.entries(item.next).filter(([, m]) => m.length).map(([state, missing]) =>
      el('small', { class: 'block' }, `${NEXT[state]} needs: ${missing.join('; ')}`)),
    el('h3', {}, 'Acceptance criteria'),
    item.revision && el('small', {}, 'Current revision ', el('code', {}, short(item.revision))),
    el('ul', { class: 'criteria' }, item.criteria.map(c => criterionRow(item, c))),
    open && form(`criterion-${item.id}`, 'Add criterion', [
      field('Criterion', el('input', { name: 'body', required: true, maxlength: 2000 })),
      field('Check command (optional)', el('input', { name: 'checkCommand', maxlength: 2000 }))
    ], values => ui.api(`/api/items/${item.id}`, { method: 'PATCH', body: { addCriterion: values } })),
    ['ready', 'implementing', 'checking', 'review'].includes(item.state) && (() => {
      const overview = ui.overview()
      const clones = overview.repositories.filter(r =>
        item.project_repository_id ? r.project_repository_id === item.project_repository_id : r.id === item.repository_id)
      const defaults = overview.projects.find(p => p.id === item.project_id)?.settings?.worker ?? {}
      const agentSelect = el('select', { name: 'agent' }, agents.map(a =>
        el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
      const computerSelect = el('select', { name: 'computer' }, ui.routingChoices(repository))
      const implWorker = workerFields(el, { id: `implement-launch-${item.id}`, inherited: agentInherited(defaults, agentSelect.value) })
      let lastAgent = agentSelect.value
      const syncImplWorker = () => {
        const agentId = agentSelect.value
        const switched = Boolean(lastAgent && agentId !== lastAgent)
        const prev = implWorker.value()
        const saved = switched
          ? (Object.hasOwn(prev, 'permission') ? { permission: prev.permission } : {})
          : prev
        lastAgent = agentId
        const profiles = workerAgents(overview, clones, { device: computerSelect.value, ids: [agentId] })
        implWorker.setAgents(profiles, saved, agentInherited(defaults, agentId))
      }
      syncImplWorker()
      agentSelect.addEventListener('change', syncImplWorker)
      computerSelect.addEventListener('change', syncImplWorker)
      return el('details', { open: item.state === 'ready' },
        el('summary', {}, 'Start an implementation task'),
        form(`implement-${item.id}`, 'Start', [
          field('Agent', agentSelect),
          field('Computer', computerSelect),
          field('Required labels', el('input', { name: 'labels', maxlength: 800, placeholder: 'os:linux, tool:docker' })),
          implWorker.node,
          field('Test command', el('input', {
            name: 'testCommand', required: true, value: item.criteria.find(c => c.check_command)?.check_command
          })),
          field('Extra instruction (optional)', el('textarea', { name: 'instruction', rows: 2 }))
        ], async ({ computer, labels, agent, testCommand, instruction }, key) => {
          const chosen = implWorker.value()
          ui.openTask((await post(`/api/items/${item.id}/implement`, {
            agent, testCommand, instruction, routing: ui.routingInput(computer, labels),
            ...(Object.keys(chosen).length ? { settings: chosen } : {})
          }, key)).id)
        }))
    })(),
    item.origin?.length > 0 && el('h3', {}, 'Where it came from'),
    item.origin?.length > 0 && el('ul', {}, item.origin.map(line => el('li', {},
      el('strong', {}, line.body), el('small', {}, ` · ${line.kind} from discovery "${line.space}"`),
      el('ul', { class: 'citations' }, line.citations.map(c => el('li', {},
        el('small', {}, [c.startMs === null ? `§${c.position}` : `${Math.floor(c.startMs / 60000)}:${String(Math.floor(c.startMs / 1000) % 60).padStart(2, '0')}`, c.speaker].filter(Boolean).join(' · ')),
        ' ', el('q', {}, c.quote))))))),
    el('h3', {}, 'Tasks'),
    el('ul', {}, item.tasks.map(t => el('li', {},
      el('button', { class: 'plain', onclick: () => ui.openTask(t.id) }, `#${t.number} ${t.mode}: ${t.instruction.split('\n')[0].slice(0, 80)}`),
      ' ', el('span', { class: `badge ${t.status}` }, t.integrated_commit ? 'merged' : t.status)))),
    el('h3', {}, 'Decisions, questions and notes'),
    el('ul', {}, item.notes.map(noteRow)),
    form(`note-${item.id}`, 'Add', [
      field('Kind', el('select', { name: 'kind' }, ['decision', 'question', 'note'].map(k => el('option', {}, k)))),
      field('Text', el('textarea', { name: 'body', rows: 2, required: true, maxlength: 10000 }))
    ], values => post(`/api/items/${item.id}/notes`, values)),
    el('h3', {}, 'History'),
    el('ul', {}, item.events.map(e => el('li', {},
      `${e.from_state} → ${e.to_state} `, el('small', {}, new Date(e.created_at).toLocaleString()))))
  ].flat().filter(Boolean)
}

export async function renderItems (item) {
  const selectedItem = item?.id
  const { el, api, draw } = ui
  const overview = ui.overview()
  const address = overview.project ? `/api/items?project=${encodeURIComponent(overview.project)}` : '/api/items'
  const items = overview.within((await api(address)).items)
  const repositories = overview.projectRepositories.filter(r => r.clones.length)
  draw('item-list', [items, selectedItem, repositories.map(r => r.id)], () => {
    $('item-list').replaceChildren(
      el('h2', {}, 'Work items'),
      el('p', { class: 'hint' }, 'A work item is something to build or fix, with what must be true when it is done. A workflow takes it through its steps; each agent step is a task.'),
      el('ul', { class: 'item-list' }, items.map(i => el('li', { class: i.id === selectedItem ? 'selected' : '' },
        el('button', { class: 'plain', onclick: () => ui.openObject('item', i.id) },
          `${i.kind} ${i.number}: ${i.title}`),
        el('span', { class: 'badge' }, i.state)))),
      el('h3', {}, 'New item'),
      form('new-item', 'Create', [
        field('Repository', el('select', { name: 'repositoryId', required: true }, repositories.map(r =>
          el('option', { value: r.id }, r.git_address ? r.git_address.replace(/^https:\/\//, '').replace(/\.git$/, '') : r.name)))),
        field('Kind', el('select', { name: 'kind' }, el('option', {}, 'feature'), el('option', {}, 'bug'))),
        field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
        field('Description', el('textarea', { name: 'description', rows: 3, maxlength: 20000 })),
        field('First acceptance criterion', el('input', { name: 'criterion', maxlength: 2000 })),
        field('Its check command (optional)', el('input', { name: 'checkCommand', maxlength: 2000 }))
      ], async ({ criterion, checkCommand, ...values }) => {
        const criteria = criterion ? [{ body: criterion, checkCommand }] : []
        ui.openObject('item', (await post('/api/items', { ...values, criteria })).id)
      }))
  })
  const identity = item?.project_repository_id ?? item?.repository_id
  const projectDefaults = item && overview.projects.find(p => p.id === item.project_id)?.settings?.worker
  draw('item-detail', [item, projectDefaults, item && ui.agentChoices(identity), item && ui.routingChoices(identity).map(o => o.textContent)], () => {
    $('item-detail').replaceChildren(...(item ? itemView(item) : [el('p', { class: 'hint' }, 'Select a work item.')]))
  })
}

/** Review and merge of the newest changed revision of a task. */
export function changeSection (task) {
  const { el, act } = ui
  const change = task.change
  if (!change || (!change.risk.files && !task.integrated_commit)) return null
  if (task.integrated_commit) {
    return el('section', {}, el('h3', {}, 'Merged'),
      el('p', {}, `Into ${task.default_branch} as `, el('code', {}, short(task.integrated_commit)),
        ` on ${new Date(task.integrated_at).toLocaleString()}, after your approval.`))
  }
  const idle = ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status)
  const latest = task.reviews.at(-1)
  const current = latest && latest.head_commit === change.head && latest.base_commit === change.base
  const verdict = (value, note) => post(`/api/tasks/${task.id}/review`, { verdict: value, note, headCommit: change.head })
  const note = el('textarea', { rows: 2, maxlength: 4000, 'data-keep': `review.${task.id}` })
  const ci = task.ci
  const said = change.ci
  return el('section', { class: 'review' },
    el('h3', {}, 'Review and merge'),
    el('p', {}, 'Revision ', el('code', {}, short(change.head)), ' on base ', el('code', {}, short(change.base)), ' · ',
      el('span', { class: `badge ${change.risk.level === 'low' ? 'succeeded' : change.risk.level === 'high' ? 'failed' : 'waiting'}` },
        `${change.risk.level} risk`)),
    el('ul', {}, change.risk.reasons.map(r => el('li', {}, r))),
    ci && el('div', {},
      el('p', {}, `Required CI checks on ${ci.repository}: ` + (said
        ? said.checks.map(c => `${c.name} ${c.state}`).join(', ')
        : `${ci.required.join(', ')} — not read for this revision`)),
      said?.error && el('p', { class: 'note' }, `CI could not be read: ${said.error}`),
      idle && task.status === 'succeeded' && el('div', { class: 'actions' },
        el('button', { class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/ci`)) }, 'Read CI checks'),
        ci.rerun && said?.checks.some(c => c.state === 'failed') && el('button', {
          class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/ci`, { rerun: true }))
        }, 'Start failed runs again'))),
    change.baseMoved && el('p', { class: 'note' }, `${task.default_branch} has moved. Refresh the task, then review it again.`),
    latest && el('p', {}, current ? `Your verdict on this revision: ${latest.verdict}. ${latest.note}`
      : `An earlier ${latest.verdict} verdict no longer applies: the revision or its base changed.`),
    idle && [
      field(change.risk.level === 'high' ? 'What you checked (required)' : 'Review note (optional)', note),
      el('div', { class: 'actions' },
        el('button', { onclick: () => act(() => verdict('approved', note.value)) }, 'Approve this revision'),
        el('button', { class: 'plain', onclick: () => act(() => verdict('changes_requested', note.value)) }, 'Request changes'),
        change.baseMoved && el('button', {
          class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/refresh`))
        }, 'Refresh from the base'),
        current && latest.verdict === 'approved' && !change.baseMoved && (!ci || said?.ok) && el('button', {
          onclick: () => act(() => post(`/api/tasks/${task.id}/merge`))
        }, `Squash and merge into ${task.default_branch}`))
    ])
}

/** Which work item a task belongs to, or a way to link one later. */
export function linkSection (task, items) {
  const { el } = ui
  const linked = items.find(i => i.id === task.work_item_id)
  if (linked) {
    return el('p', {}, 'Part of ', el('button', {
      class: 'plain', onclick: () => ui.openObject('item', linked.id)
    }, `${linked.kind} ${linked.number}: ${linked.title}`))
  }
  const candidates = items.filter(i => i.repository_id === task.repository_id ||
    (task.project_repository_id && i.project_repository_id === task.project_repository_id))
  if (!candidates.length || task.mode === 'decision') return null
  return form(`link-${task.id}`, 'Link', [field('Link to a work item',
    el('select', { name: 'itemId' }, candidates.map(i => el('option', { value: i.id }, `${i.kind} ${i.number}: ${i.title}`))))],
  ({ itemId }) => post(`/api/items/${itemId}/tasks`, { taskId: task.id }))
}

export const dollars = value => value === null || value === undefined ? 'no estimate' : `$${Number(value).toFixed(value && value < 1 ? 4 : 2)}`

/** An estimate with the rates and sources it was computed from. */
function costView (cost) {
  const { el } = ui
  return el('details', {}, el('summary', {}, dollars(cost.usd)),
    cost.missing.map(text => el('small', { class: 'block' }, text)),
    cost.lines.map(line => el('small', { class: 'block' },
      `${line.model}: ${count(line.units.input)} in × $${line.rate.input}, ${count(line.units.cacheRead)} cached × $${line.rate.cache_read}, ` +
      `${count(line.units.output)} out × $${line.rate.output} per 1M. Rate of ${line.rate.effective_from}, ${line.rate.source}`)))
}

const count = value => value === null || value === undefined ? 'unknown' : value.toLocaleString()
const duration = seconds => seconds === null || seconds === undefined ? '—'
  : seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`

export async function renderUsage () {
  const { el, api, draw } = ui
  const { project } = ui.overview()
  const query = new URLSearchParams({ group: usageGroup, ...(usageKey === null ? {} : { key: usageKey }), ...(project ? { project } : {}) })
  const report = await api(`/api/usage?${query}`)
  draw('usage', [report, usageKey], () => {
    const select = el('select', {}, ['project', 'item', 'task', 'agent', 'computer'].map(g => el('option', { value: g }, g === 'project' ? 'repository' : g)))
    select.value = usageGroup
    select.addEventListener('change', () => filterUsage(select.value, null))
    $('usage').replaceChildren(...[
      el('h2', {}, 'Usage'),
      field('Totals by', select),
      el('table', {},
        el('tr', {}, ['', 'Attempts', 'API equivalent (estimate)', 'Tokens', 'Input', 'Cached', 'Output', 'Run time', 'Waited for you', 'Unknown'].map(h => el('th', {}, h))),
        report.totals.map(t => el('tr', {},
          el('td', {}, el('button', { class: 'plain', onclick: () => filterUsage(usageGroup, t.key) }, t.key)),
          [t.attempts, `${dollars(t.usd)}${t.unpriced ? ` (${t.unpriced} unpriced)` : ''}`, count(t.totalTokens), count(t.input), count(t.cacheRead), count(t.output),
            duration(t.seconds), duration(t.waitingSeconds), t.unknown].map(v => el('td', {}, String(v)))))),
      el('p', { class: 'hint' }, 'A total counts only attempts that reported a reading. "Unknown" says how many did not.'),
      usageKey !== null && el('section', {},
        el('h3', {}, `Attempts: ${usageKey}`),
        el('table', {},
          el('tr', {}, ['Task', 'Attempt', 'Agent', 'Computer', 'Outcome', 'API equivalent', 'Tokens', 'Requests', 'Time'].map(h => el('th', {}, h))),
          report.attempts.map(a => el('tr', {},
            el('td', {}, a.task_id ? el('button', { class: 'plain', onclick: () => ui.openTask(a.task_id) }, `#${a.task_number}`) : 'Transcript reading'),
            [a.generation, a.agent, a.computer, a.outcome].map(v => el('td', {}, String(v))),
            el('td', {}, a.cost ? costView(a.cost) : '—'),
            [count(a.usage?.totalTokens), count(a.usage?.requests), duration(a.seconds)].map(v => el('td', {}, v))))))
    ].filter(Boolean))
  })
}
