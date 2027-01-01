import { rolePicker } from './roles.js'
// The computers and the agents on them, as a control centre: every computer, all of its agents at once with their
// state, the measurements of the computer with the concierge's comment, and a terminal for the agent chosen.
import * as inbox from './inbox.js'
import { healthCard } from './health.js'
import { icon } from './icons.js'
import { markdown } from './markdown.js'
import * as voice from './voice.js'
import * as work from './work.js'

let ui
const $ = id => document.getElementById(id)
const ACTIVE = ['assigned', 'running', 'cancelling', 'waiting']
const CHECK = 'Check that this computer has everything NightShift needs: Node 22 or later, Git with a user name and ' +
  'email, and the coding agents (Codex, Claude Code) installed and signed in. Report free disk space and memory. ' +
  'Offer to install what is missing.'
const MODES = [['ask', 'Ask: every command and change'], ['auto', 'Auto: only risky ones'], ['full', 'Full access: never']]
const MODE_NAMES = { ask: 'ask', auto: 'auto', full: 'full access' }
// Said after an answer that was not the owner's own.
const BY = { manager: '  (answered by the project manager)', rule: '  (by your rule)' }
// What the commands of each task printed, fetched once and kept.
const printed = new Map()
let device = null
/** The id of the agent whose terminal is open, or null. */
let chosen = null
let launching = false
let configuring = false
let ruleFilter = ''
// The first press on "delete all stopped" asks to be pressed again.
let clearing = false
// The first press on "remove this computer" asks to be pressed again.
let removing = false
let setupDialog = null
// What the site says about its own version (the commit an installer fetches), and whether the new computer starts at login.
let siteVersion = null
let startAtLogin = false
// What is being chosen in the launch form survives the redraws that measurements and polling cause.
const draft = { role: 'concierge', project: null, agent: null, model: null, mode: null, skills: new Set() }
// The skills of each computer's agents, fetched when a launch is being prepared.
const skillLists = new Map()
const fetching = new Set()
const SKILLED = ['claude', 'codex']

export function setup (helpers) {
  ui = helpers
  voice.setup(helpers)
  // Escape leaves the full-screen terminal, unless something else is being closed first.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || setupDialog?.open || !chosen || $('computers').hidden) return
    ui.openComputer(device)
  })
}

/** Show one computer. */
export function choose (id, conversation) {
  closeComputerSetup()
  if (device !== id) ruleFilter = ''
  device = id
  chosen = conversation
  configuring = launching = clearing = removing = false
}

const post = (path, body) => ui.api(path, { method: 'POST', body, headers: { 'idempotency-key': crypto.randomUUID() } })
const stop = task => ui.api(`/api/tasks/${task.id}/cancel`, { method: 'POST' })

/** An icon-only button. The title is also its name for those who cannot see it. */
function tool (name, title, onclick, kind = '') {
  return ui.el('button', { type: 'button', class: `ib ${kind}`.trim(), title, 'aria-label': title, onclick }, icon(name, 16))
}

/** A meter's fill. The width is set on the element: the page does not allow style attributes. */
function bar (fraction) {
  const fill = ui.el('i')
  fill.style.width = `${Math.min(100, Math.max(2, fraction * 100))}%`
  return fill
}

/** The icon button that sends the form it is in. */
const submit = (name, title) => ui.el('button', { class: 'ib', title, 'aria-label': title }, icon(name, 16))

const gigabytes = bytes => `${(bytes / 2 ** 30).toFixed(bytes >= 10 * 2 ** 30 ? 0 : 1)} GB`
function lasting (ms) {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return `${Math.max(0, Math.round(ms / 1000))} s`
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} d ${hours % 24} h`
}
const ago = at => `${lasting(Date.now() - new Date(at).getTime())} ago`

// How an agent is doing, in words, and the colour of its dot.
function stateOf (task) {
  if (task.pending_approvals) return ['needs you', 'warn']
  if (task.with_manager) return ['asked the manager', 'busy']
  switch (task.status) {
    case 'assigned': case 'running': return ['working', 'busy']
    case 'waiting': return ['queued', 'warn']
    case 'cancelling': return ['stopping', 'warn']
    case 'succeeded': return task.mode === 'concierge' ? ['idle', 'ok'] : ['done', 'ok']
    case 'failed': return ['failed', 'bad']
    case 'interrupted': return ['interrupted', 'bad']
    default: return ['stopped', 'off']
  }
}
/** What an agent is called: a manager by its project, the computer's concierge, or a task by number. */
const titleOf = task => task.manager_project ? `Manager · ${task.manager_project_name ?? 'project'}`
  : task.call_title ? `Call · ${task.call_title}`
  : task.mode === 'concierge' ? 'Concierge' : `#${task.number} ${task.repository}`
const isLive = task => ACTIVE.includes(task.status) || (task.mode === 'concierge' && task.status === 'succeeded')

/** Add what the commands printed since the last look. */
async function outputsOf (task) {
  const prior = printed.get(task.id)
  const cleared = task.output_purged_at ?? null
  const known = prior?.cleared === cleared ? prior : { after: 0, bySeq: new Map(), cleared }
  printed.set(task.id, known)
  for (let more = true; more;) {
    const page = await ui.api(`/api/tasks/${task.id}/output?after=${known.after}`)
    for (const { seq, output } of page.outputs) {
      known.bySeq.set(seq, output)
      known.after = seq
    }
    more = page.more && page.outputs.length > 0
  }
  return known.bySeq
}

/** Messages stay in the conversation. Technical activity can be expanded where it happened. */
function transcript (task, outputs, openActivity) {
  const { el, agentName } = ui
  const lines = []
  const activity = []
  let activityStart = null
  const flush = () => {
    if (!activity.length) return
    const key = String(activityStart)
    lines.push(el('details', { class: 'chat-activity', 'data-activity': key, open: openActivity.has(key) },
      el('summary', {}, `Activity log · ${activity.length} ${activity.length === 1 ? 'event' : 'events'}`), ...activity.splice(0)))
  }
  const add = (kind, text, output, logSeq) => {
    if (!text) return
    const row = el('div', { class: `step ${kind}` }, kind === 'message' ? markdown(el, text) : el('span', {}, text),
      output && el('pre', {}, output))
    if (logSeq !== undefined) {
      if (!activity.length) activityStart = logSeq
      activity.push(row)
    } else {
      flush()
      lines.push(row)
    }
  }
  const instructions = [{ body: task.instruction, after_generation: 0 }, ...task.messages]
  for (const [i, instruction] of instructions.entries()) {
    add('mine', `› ${instruction.body}`)
    const until = instructions[i + 1]?.after_generation ?? Infinity
    for (const attempt of task.attempts.filter(a => a.generation > instruction.after_generation && a.generation <= until)) {
      add('who', `${agentName(attempt.agent)} · ${work.starterLabel(attempt.started_by)} · ${new Date(attempt.created_at).toLocaleString()}`)
      for (const { seq, body } of task.events.filter(e => e.body.attempt === attempt.id)) {
        const d = body.data ?? {}
        const output = outputs.get(Number(seq))
        if (body.kind === 'progress') {
          const mark = d.type === 'command' ? '$ ' : d.type === 'file_change' ? '± ' : d.type === 'tool' ? '⚙ ' : ''
          const technical = ['command', 'file_change', 'tool', 'skill'].includes(d.type)
          add(d.type, d.text && `${mark}${d.text}${d.status === 'failed' ? '  (failed)' : ''}`, output, technical ? seq : undefined)
        } else if (body.kind === 'said') add('mine', `› ${d.text}`)
        else if (body.kind === 'test_started') add('command', `$ ${d.command}`, null, seq)
        else if (body.kind === 'test_finished') add('who', d.refused ? 'The test was not run: this computer cannot isolate it' : `The check exited with code ${d.exitCode}`, null, seq)
        else if (body.kind === 'approval_requested') {
          const asked = task.approvals.find(a => a.question === d.question)
          if (asked?.kind === 'question') {
            add('asks', `? ${asked.detail.questions.map(q => q.question).join('\n? ')}`)
            if (asked.answers) add('mine', `› ${Object.values(asked.answers).join('\n› ')}${BY[asked.answered_by] ?? ''}`)
            else if (asked.routed_to && asked.status === 'pending') add('asks', '— with the project manager')
          } else if (asked) {
            add('asks', `? Permission to ${asked.kind === 'command' ? `run: ${asked.detail.command}` : 'change files'}` +
              (asked.detail.byRule ? ' — allowed by your rule'
                : asked.decision ? ` — ${asked.decision === 'accept' ? `allowed${inbox.reach(asked.detail.granted)}` : 'declined'}${BY[asked.answered_by] ?? ''}`
                  : asked.routed_to && asked.status === 'pending' ? ' — with the project manager' : ' — waiting for you'))
          }
        }
      }
      if (attempt.result && attempt.result.status !== 'succeeded') add('asks', attempt.result.reason ?? attempt.result.status)
    }
  }
  flush()
  return lines
}

/** Whether a message can be given to this agent now, and how. */
function sender (computer, task) {
  if (task.status === 'running') return text => post(`/api/tasks/${task.id}/say`, { text })
  if (ACTIVE.includes(task.status)) return null
  if (task.mode === 'concierge') return text => post(`/api/computers/${computer.id}/concierge`, { text, task: task.id })
  if (['change', 'investigate'].includes(task.mode)) return text => post(`/api/tasks/${task.id}/follow-ups`, { instruction: text })
  return null
}

function openLaunch (open, computer) {
  launching = open
  configuring = false
  if (open) {
    Object.assign(draft, { agent: null, model: null, mode: null, profile: null })
    draft.skills.clear()
    skillLists.delete(computer.id)
  }
  ui.refresh()
}

function fetchSkills (id) {
  if (fetching.has(id)) return
  fetching.add(id)
  ui.api(`/api/computers/${id}/skills`)
    .then(found => skillLists.set(id, { ...found, at: Date.now() }))
    .catch(() => skillLists.set(id, { agents: {}, at: Date.now() }))
    .finally(() => { fetching.delete(id); ui.refresh() })
}

/** The skills this agent can be given on this computer: NightShift's own in plain sight, the agent's own behind a filter. */
function skillPicker (computer, agentId) {
  const { el } = ui
  if (!SKILLED.includes(agentId)) return null
  const known = skillLists.get(computer.id)?.agents?.[agentId]
  if (!known) {
    fetchSkills(computer.id)
    return el('p', { class: 'hint' }, 'Loading skills…')
  }
  const choice = skill => {
    const box = el('input', { type: 'checkbox', 'aria-label': skill.name, checked: draft.skills.has(skill.name) })
    box.addEventListener('change', () => box.checked ? draft.skills.add(skill.name) : draft.skills.delete(skill.name))
    return el('label', { class: 'skill', title: skill.description || skill.name, 'data-skill': skill.name }, box, el('span', {}, skill.name))
  }
  const own = known.filter(s => s.source === 'nightshift')
  const others = known.filter(s => s.source !== 'nightshift')
  const filter = el('input', { type: 'search', placeholder: 'Find a skill', 'aria-label': 'Find a skill' })
  const list = el('div', { class: 'skill-list' }, others.map(choice))
  filter.addEventListener('input', () => {
    const word = filter.value.trim().toLowerCase()
    for (const label of list.children) {
      label.hidden = Boolean(word) && !`${label.dataset.skill} ${label.title}`.toLowerCase().includes(word)
    }
  })
  return el('div', { class: 'skills' },
    el('span', { class: 'hint' }, own.length || others.length ? 'Skills: what this agent can do, beyond what it knows' : 'This agent has no skills on this computer.'),
    [...draft.skills].filter(n => !known.some(s => s.name === n)).map(n => choice({ name: n, description: 'Unavailable on this computer' })),
    own.length > 0 && el('div', { class: 'skill-own' }, own.map(choice)),
    others.length > 0 && el('details', { open: [...draft.skills].some(n => others.some(s => s.name === n)) },
      el('summary', {}, `More skills of ${ui.agentName(agentId)} (${others.length})`), filter, list))
}

/** A launch starts a new agent of the chosen kind. The computer's own settings give the defaults. */
function launchForm (computer, projects) {
  const { el, act, agentName } = ui
  const saved = computer.concierge_settings ?? {}
  const agents = (computer.agents ?? []).filter(a => a.available)
  const agent = el('select', { 'aria-label': 'Agent' }, agents.map(a => el('option', { value: a.id }, agentName(a.id))))
  agent.value = agents.some(a => a.id === draft.agent) ? draft.agent : agents.some(a => a.id === saved.agent) ? saved.agent : agents[0]?.id ?? ''
  const model = el('select', { 'aria-label': 'Model' })
  const mode = el('select', { 'aria-label': 'Mode' })
  const picker = el('div', {})
  const fill = () => {
    const found = agents.find(a => a.id === agent.value)
    model.replaceChildren(el('option', { value: '' }, 'Default model'), ...(found?.models ?? []).map(m => el('option', { value: m }, m)))
    if (draft.model && !found?.models?.includes(draft.model)) model.append(el('option', { value: draft.model }, draft.model + ' · unavailable'))
    model.value = draft.model ?? saved.models?.[found?.id] ?? ''
    mode.replaceChildren(...MODES.map(([id, text]) => el('option', { value: id, disabled: id === 'full' && !found?.fullAccess }, text)))
    const wanted = draft.mode ?? saved.modes?.[found?.id] ?? (found?.fullAccess ? 'full' : 'ask')
    mode.value = wanted === 'full' && !found?.fullAccess ? 'ask' : wanted
    picker.replaceChildren(...[skillPicker(computer, found?.id)].filter(Boolean))
  }
  agent.addEventListener('change', () => {
    // Another agent has other models and other skills.
    Object.assign(draft, { agent: agent.value, model: null, mode: null })
    draft.skills.clear()
    fill()
    arrange()
  })
  model.addEventListener('change', () => { draft.model = model.value })
  mode.addEventListener('change', () => { draft.mode = mode.value })
  fill()
  const text = el('textarea', { rows: 3, maxlength: 20000, required: true, 'aria-label': 'First message', 'data-keep': `launch.${computer.id}` })
  text.value = CHECK
  // A manager looks after one project and is given nothing to do: the questions of its agents are its work.
  const role = el('select', { 'aria-label': 'Role' }, el('option', { value: 'concierge' }, 'Concierge: looks after this computer'),
    projects.length > 0 && el('option', { value: 'manager' }, 'Project manager: answers the questions of its agents'))
  const project = el('select', { 'aria-label': 'Project' }, projects.map(p => el('option', { value: p.id }, p.name)))
  const projectField = el('label', {}, 'Project', project)
  const message = el('label', {}, 'First message', text)
  role.value = draft.role === 'manager' && projects.length ? 'manager' : 'concierge'
  project.value = projects.some(p => p.id === draft.project) ? draft.project : projects[0]?.id ?? ''
  const manager = () => role.value === 'manager'
  const profiles = el('div')
  function setProfile (reset = true) {
    const apply = (values, initial) => {
      if (initial) return
      draft.profile = field.value()
      draft.model = values.model
      draft.mode = values.permission
      draft.skills = new Set(values.skills)
      fill()
    }
    const field = rolePicker(ui, manager() ? project.value : null, reset ? null : draft.profile, apply, manager() ? 'Project manager' : 'Concierge')
    profiles.replaceChildren(field.node)
    if (reset) apply({}, false)
  }
  setProfile(false)
  const arrange = () => {
    projectField.hidden = !manager(); message.hidden = manager(); text.required = !manager()
    for (const option of mode.options) if (option.value === 'full') option.disabled = !agents.find(a => a.id === agent.value)?.fullAccess
  }
  role.addEventListener('change', () => { draft.role = role.value; arrange(); setProfile() })
  project.addEventListener('change', () => { draft.project = project.value; setProfile() })
  arrange()
  const form = el('form', { class: 'panel launch' },
    el('div', { class: 'row' }, el('b', {}, 'Launch an agent'), tool('x', 'Close', () => { launching = false; ui.refresh() })),
    el('label', {}, 'Conversation', role),
    projectField, profiles,
    el('div', { class: 'fields' }, el('label', {}, 'Agent', agent), el('label', {}, 'Model', model), el('label', {}, 'Mode', mode)),
    picker,
    message,
    el('div', { class: 'row' }, !agents.length && el('span', { class: 'hint' }, 'No agent is ready on this computer.'),
      voice.microphone(computer, `launch.${computer.id}`),
      el('button', { class: 'ib go', title: 'Launch', 'aria-label': 'Launch', disabled: !agents.length }, icon('play', 16))))
  form.addEventListener('submit', event => {
    event.preventDefault()
    act(async () => {
      const { id } = await post(`/api/computers/${computer.id}/concierge`, {
        ...(manager() ? { manager: { project: project.value } } : { text: text.value }), fresh: true, roleId: draft.profile, agent: agent.value, model: model.value || (draft.profile ? null : undefined), permission: mode.value,
        skills: draft.profile || skillLists.get(computer.id)?.agents?.[agent.value]?.length ? [...draft.skills] : undefined
      })
      launching = false
      draft.skills.clear()
      ui.openComputer(computer.id, id)
    })
  })
  return form
}

function rulesPanel (computer) {
  const { el, act } = ui
  const projects = ui.overview().projects
  const all = 'Everything on this computer'
  // Projects go under labels that no two of them share, and that the whole computer does not share either.
  const label = p => p.scope_label ?? p.name
  const options = () => projects.map(p => el('option', { value: p.id }, label(p)))
  const rules = computer.allow_rules
  const list = el('div', { class: 'rule-list', 'aria-live': 'polite' })
  const filter = el('select', { class: 'rule-filter', 'aria-label': 'Filter rules by scope', 'data-focus': 'rule-filter' },
    el('option', { value: '' }, 'All rules'), el('option', { value: 'global' }, all), options())
  if (!rules.length || (ruleFilter !== 'global' && !projects.some(p => p.id === ruleFilter))) ruleFilter = ''
  filter.value = ruleFilter
  const render = () => {
    const rows = []
    rules.forEach((entry, index) => {
      if (ruleFilter && ruleFilter !== (entry.projectId ?? 'global')) return
      const rule = entry.rule ?? entry
      const what = rule.files ? 'File changes' : rule.command + (rule.exact ? '' : ' …')
      const owner = entry.projectId && projects.find(p => p.id === entry.projectId)
      const scope = entry.projectId ? owner ? label(owner) : 'Deleted project · inactive' : all
      const change = (action, projectId) => act(async () => {
        await ui.api(`/api/devices/${computer.id}/rules`, {
          method: 'PATCH', body: { action, index, revision: computer.rules_revision, projectId }
        })
        filter.focus({ preventScroll: true })
      })
      const key = `rule-target-${computer.id}-${computer.rules_revision}-${index}`
      const target = el('select', { class: 'rule-target', 'aria-label': `Limit ${what} to project`, 'data-keep': key },
        el('option', { value: '' }, 'Choose a project'), options())
      const narrow = el('button', { class: 'plain rule-narrow', disabled: true, 'data-focus': key + '-action',
        onclick: () => change('narrow', target.value) }, 'Limit to project')
      const update = () => { narrow.disabled = !target.value }
      target.addEventListener('change', update)
      target.addEventListener('input', update)
      rows.push(el('div', { class: 'rule-entry' },
        el('div', { class: 'rule-title' }, el('code', {}, what),
          el('span', { class: entry.projectId ? 'rule-local' : 'rule-global' }, scope)),
        !entry.projectId && projects.length > 0 && el('div', { class: 'rule-restrict' }, target, narrow),
        el('button', { class: 'plain rule-remove', 'aria-label': `Remove ${what} · ${scope}`,
          'data-focus': key + '-remove', onclick: () => change('remove') }, 'Remove')))
    })
    list.replaceChildren(...(rows.length ? rows : [el('span', {}, rules.length ? 'No rules in this scope.' : 'No saved rules on this computer.')]))
  }
  filter.addEventListener('change', () => { ruleFilter = filter.value; render() })
  render()
  return el('div', { class: 'rule-panel' },
    el('div', { class: 'rule-heading' }, el('h3', {}, 'Always allowed'), filter), list)
}

/** Which agent is the concierge by default, and each agent's model and mode there, and what no longer needs asking. */
function settingsPanel (computer) {
  const { el, act, agentName } = ui
  const saved = computer.concierge_settings ?? {}
  const agents = (computer.agents ?? []).filter(a => a.available)
  const save = body => act(() => ui.api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body }))
  const change = (key, id, value) => save({ concierge: { ...saved, [key]: { ...saved[key], [id]: value } } })
  const select = (label, value, options, onchange) => {
    const node = el('select', { 'aria-label': label },
      options.map(([id, text, disabled]) => el('option', { value: id, disabled }, text)))
    node.value = value
    node.addEventListener('change', () => onchange(node.value))
    return node
  }
  return el('div', { class: 'panel settings' },
    el('div', { class: 'row' }, el('b', {}, 'Settings of this computer'),
      tool('x', 'Close', () => { configuring = false; ui.refresh() })),
    nameForm(computer),
    softwareRow(computer),
    workingFolderForm(computer),
    rulesPanel(computer),
    el('h3', {}, 'Defaults for the agents launched here'),
    el('label', {}, 'Concierge by default',
      select('Concierge agent', saved.agent ?? 'codex', agents.map(a => [a.id, agentName(a.id)]),
        agent => save({ concierge: { ...saved, agent } }))),
    agents.map(a => el('fieldset', {},
      el('legend', {}, agentName(a.id)),
      a.models?.length
        ? select(`Model of ${agentName(a.id)}`, saved.models?.[a.id] ?? '',
          [['', 'Default model'], ...a.models.map(m => [m, m])], model => change('models', a.id, model))
        : el('small', {}, 'Its own default model'),
      select(`Mode of ${agentName(a.id)}`, saved.modes?.[a.id] ?? (a.fullAccess ? 'full' : 'ask'),
        MODES.map(([id, text]) => [id, text, id === 'full' && !a.fullAccess]), mode => change('modes', a.id, mode)),
      !a.fullAccess && el('small', { class: 'block' }, 'Full access is turned off for this agent on the computer: NightShift app → This computer.')),
    ),
    limitsForm(computer),
    removeRow(computer))
}

/** What this computer is called on the site. */
function nameForm (computer) {
  const { el } = ui
  return work.form(`name-${computer.id}`, 'Rename', [
    work.field('Name', el('input', { name: 'name', value: computer.name, maxlength: 100, required: true }))
  ], values => ui.api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body: { name: values.name } }))
}

function workingFolderForm (computer) {
  const { el } = ui
  const settings = computer.workspace_settings ?? {}
  const stats = computer.stats ?? {}
  const recent = 'workspace' in stats && (!settings.at || stats.at > settings.at)
  const path = (recent ? stats.workspace : settings.path) ?? ''
  return el('div', {}, el('h3', {}, 'Working folder'),
    el('p', { class: 'hint' }, 'New project folders on this computer are created here. Enter a folder that already exists.'),
    settings.pending && el('p', { class: 'hint', role: 'status' }, 'Waiting for the computer to confirm ', settings.pending.path),
    settings.error && el('p', { class: 'hint', role: 'alert' }, settings.error),
    work.form(`workspace-${computer.id}`, 'Save working folder', [
      work.field('Absolute path', el('input', { name: 'path', value: settings.pending?.path ?? path, maxlength: 1024, required: true }))
    ], values => ui.api(`/api/devices/${computer.id}/workspace`, { method: 'PATCH', body: { path: values.path } })))
}

/** Which version of NightShift runs on the computer, and whether it is the one the site runs. */
function softwareRow (computer) {
  const { el } = ui
  const mine = computer.stats?.revision ?? null
  const wanted = siteVersion?.commit ?? null
  const same = mine && wanted ? mine === wanted : null
  const word = mine == null ? 'not reported yet' : mine.slice(0, 7)
  return el('div', { class: 'software' },
    el('h3', {}, 'NightShift on this computer'),
    el('p', {}, `Runs ${word}${siteVersion?.revision ? `; the site runs ${siteVersion.revision}` : ''}. `,
      same === true ? el('span', { class: 'chip' }, 'the same version')
        : same === false ? el('span', { class: 'chip warn' }, 'differs from the site') : null),
    same === false && el('p', { class: 'hint' }, 'To move it to the site\'s version, run on that computer: ',
      el('code', {}, '~/.nightshift/bin/nightshift update'),
      '. Only a copy made by the installer is moved. The site never changes a computer by itself.'),
    el('p', { class: 'hint' }, 'To start it at login: ', el('code', {}, '~/.nightshift/bin/nightshift service install'), '.'))
}

/** What the owner lets a computer run: how many tasks at once, when, and which agents. It applies before the next assignment. */
function limitsForm (computer) {
  const { el } = ui
  const found = (computer.agents ?? []).filter(a => a.found)
  const zone = computer.hours_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  return el('div', {}, el('h3', {}, 'Limits'),
    work.form(`limits-${computer.id}`, 'Save limits', [
      work.field('Tasks at once', el('input', { name: 'slots', type: 'number', min: 1, max: 8, value: computer.slots, required: true })),
      work.field('Work from', el('input', { name: 'from', type: 'time', value: computer.hours_from?.slice(0, 5) })),
      work.field(`Work to (${zone}; empty means any time)`, el('input', { name: 'to', type: 'time', value: computer.hours_to?.slice(0, 5) })),
      el('fieldset', {}, el('legend', {}, 'Agents allowed here'), found.map(a => el('label', { class: 'check' },
        el('input', { type: 'checkbox', name: `agent-${a.id}`, checked: !computer.allowed_agents || computer.allowed_agents.includes(a.id) }), ` ${a.name}`)))
    ], values => {
      const chosen = found.filter(a => values[`agent-${a.id}`]).map(a => a.id)
      return ui.api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body: {
        slots: Number(values.slots),
        hours: values.from && values.to ? { from: values.from, to: values.to, zone } : null,
        allowedAgents: chosen.length === found.length ? null : chosen
      } })
    }))
}

/** Taking a computer away from the account. Two presses, so a click in passing does not do it. */
function removeRow (computer) {
  const { el, act } = ui
  return el('div', { class: 'row' },
    el('button', { type: 'button', class: removing ? 'danger' : 'plain danger', onclick: () => {
      if (!removing) {
        removing = true
        setTimeout(() => { removing = false; ui.refresh() }, 5000)
        return ui.refresh()
      }
      removing = false
      act(() => ui.api(`/api/devices/${computer.id}/revoke`, { method: 'POST' }))
    } }, icon('trash-2', 14), removing ? ' Press again to remove' : ' Remove this computer'),
    el('span', { class: 'hint' }, 'Work that is running there loses its authority. The computer has to be paired again to come back.'))
}

/** The one line that sets up an empty computer. It is shown, never run for the owner. */
const installLine = (origin, code, service) =>
  `curl -fsSL ${origin}/install.sh | sh -s -- --site ${origin} --code ${code}${service ? ' --service' : ''}`

export function closeComputerSetup () {
  setupDialog?.close()
}

function addComputerButton (primary = false) {
  return ui.el('button', {
    type: 'button', class: primary ? 'setup-action' : 'plain setup-action',
    'data-focus': 'add-computer', onclick: openComputerSetup
  }, icon('plus', 16), 'Add a computer')
}

/** The dialog belongs to the screen, so polling and changes to the computer list leave its controls in place. */
function openComputerSetup () {
  if (setupDialog?.open) return
  const { el } = ui
  let pairing = null
  let expiryTimer
  let method = siteVersion?.commit ? 'install' : 'code'
  let phase = 'loading'

  const feedback = el('output', { class: 'setup-feedback', role: 'status' })
  const pane = el('div', { class: 'setup-pane', id: 'computer-setup-method' })
  const expiry = el('span', { class: 'setup-expiry' })
  const renew = el('button', { type: 'button', class: 'plain setup-action', onclick: generate }, 'New code')
  const options = [['install', 'Install on a computer'], ['code', 'Use a pairing code']].map(([id, label]) => el('button', {
    type: 'button', 'data-method': id, 'aria-pressed': String(method === id), 'aria-controls': 'computer-setup-method',
    onclick: () => {
      if (method === id) return
      method = id
      feedback.textContent = ''
      render()
    }
  }, label))

  const dialog = setupDialog = el('dialog', { id: 'computer-setup-dialog', class: 'computer-setup', 'aria-labelledby': 'computer-setup-title' },
    el('div', { class: 'setup-heading' },
      el('span', { class: 'setup-emblem' }, icon('monitor', 22)),
      el('h2', { id: 'computer-setup-title' }, 'Add a computer'),
      el('button', { type: 'button', class: 'ib setup-close', 'aria-label': 'Close', autofocus: true, onclick: closeComputerSetup }, icon('x', 18))),
    el('div', { class: 'setup-methods', role: 'group', 'aria-label': 'Setup method' }, options),
    pane,
    el('footer', { class: 'setup-footer' }, expiry, renew),
    feedback)
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    dialog.close()
  })
  dialog.addEventListener('close', () => {
    clearTimeout(expiryTimer)
    dialog.remove()
    if (setupDialog !== dialog) return
    setupDialog = null
    if (!$('computers').hidden) document.querySelector('[data-focus="add-computer"]')?.focus({ preventScroll: true })
  })
  document.body.append(dialog)
  dialog.showModal()
  void generate()

  function copyButton (label, read, valueNode) {
    return el('button', {
      type: 'button', class: 'setup-action', onclick: async () => {
        if (phase !== 'ready') return
        try {
          await navigator.clipboard.writeText(read())
          feedback.textContent = 'Copied to clipboard'
        } catch {
          const range = document.createRange()
          range.selectNodeContents(valueNode)
          const selection = window.getSelection()
          selection.removeAllRanges()
          selection.addRange(range)
          feedback.textContent = 'Text selected. Copy it using your keyboard.'
        }
      }
    }, icon('copy', 15), label)
  }

  function commandBlock (label, text, copy, className = '') {
    const command = el('pre', { class: className }, text)
    return el('div', { class: 'setup-command' },
      el('div', { class: 'setup-command-head' }, el('span', {}, label), copyButton(copy, () => command.textContent, command)),
      command)
  }

  function installOptions () {
    const login = el('input', { type: 'checkbox', checked: startAtLogin })
    const command = commandBlock('Terminal command', installLine(location.origin, pairing.code, startAtLogin), 'Copy command', 'install-line')
    login.addEventListener('change', () => {
      startAtLogin = login.checked
      command.querySelector('pre').textContent = installLine(location.origin, pairing.code, startAtLogin)
      feedback.textContent = ''
    })
    return [
      el('p', {}, 'Run this command in Terminal on the computer you want to connect. It pairs new computers and updates computers already paired here without changing their pairing.'),
      command,
      el('label', { class: 'setup-login' }, login, 'Start NightShift automatically at login'),
      el('p', { class: 'setup-help' }, 'Requires Git and Node.js 22 or later. ',
        el('a', { href: '/install.sh', target: '_blank', rel: 'noopener' }, 'View install script'))
    ]
  }

  function codeOptions () {
    const code = el('strong', { class: 'setup-code' }, pairing.code)
    return [
      el('p', {}, 'Open NightShift → Settings on the other computer. Enter this site address and pairing code.'),
      el('div', { class: 'setup-command setup-pairing-code' },
        el('div', {}, el('span', {}, 'Pairing code'), code), copyButton('Copy code', () => pairing.code, code)),
      el('p', { class: 'setup-site' }, 'Site address ', el('code', {}, location.origin)),
      el('details', { class: 'setup-terminal' }, el('summary', {}, 'Pair from Terminal'),
        el('p', { class: 'setup-help' }, 'Run these commands from the NightShift checkout.'),
        commandBlock('Terminal commands', `npm run executor -- pair ${location.origin} ${pairing.code}\nnpm run executor -- start`, 'Copy commands'))
    ]
  }

  function render () {
    for (const option of options) option.setAttribute('aria-pressed', String(option.dataset.method === method))
    renew.disabled = phase === 'loading'
    expiry.textContent = phase === 'ready'
      ? `One-time code · expires at ${new Date(pairing.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : ''
    if (phase === 'loading') {
      pane.replaceChildren(el('p', { role: 'status' }, 'Generating a pairing code…'))
    } else if (phase === 'expired') {
      pane.replaceChildren(el('p', { role: 'status' }, 'This pairing code expired. Select New code to continue.'))
    } else if (phase === 'error') {
      pane.replaceChildren(el('p', { role: 'status' }, 'Could not generate a pairing code. Select New code to try again.'))
    } else if (method === 'install' && !siteVersion?.commit) {
      pane.replaceChildren(el('p', {}, 'This site has no installable revision. Use the pairing code with an existing installation.'))
    } else {
      pane.replaceChildren(...(method === 'install' ? installOptions() : codeOptions()))
    }
  }

  async function generate () {
    clearTimeout(expiryTimer)
    phase = 'loading'
    feedback.textContent = ''
    render()
    try {
      pairing = await post('/api/pairing-codes')
      if (!dialog.open) return
      phase = 'ready'
      expiryTimer = setTimeout(() => {
        phase = 'expired'
        pairing = null
        feedback.textContent = ''
        render()
      }, Math.max(0, Date.parse(pairing.expiresAt) - Date.now()))
    } catch {
      if (!dialog.open) return
      phase = 'error'
    }
    render()
  }
}

const FEATURE_NAMES = { 'call-capture': 'Call capture', 'call-notice': 'Noticing calls', dictation: 'Dictation' }
const SYSTEM_NAMES = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }
const SANDBOX_NAMES = { seatbelt: 'Seatbelt', bubblewrap: 'bubblewrap', codex: 'Codex sandbox', none: 'Not available' }

/**
 * The operating system of the computer, and what it cannot do. What a system lacks is plain information, in the quiet colour
 * of any other note: it is not a fault of the computer. The sandbox of the owner's tests is a warning only when it cannot be made,
 * because the owner can fix that, and the words say how.
 */
function systemTiles (system, tile) {
  if (!system) return []
  const { el } = ui
  const where = SYSTEM_NAMES[system.platform] ?? system.platform
  const lacking = (system.unavailable ?? []).filter(f => FEATURE_NAMES[f.id])
  const tiles = [tile('system', 'System', system.name || where, null, '',
    [system.platform, system.arch, system.kernel && `kernel ${system.kernel}`].filter(Boolean).join(' · '),
    ...lacking.map(f => el('div', { class: 'system-note', title: f.why }, `${FEATURE_NAMES[f.id]} – not available on ${where}`)))]
  const box = system.sandbox
  if (box) {
    tiles.push(tile('sandbox', 'Test sandbox', SANDBOX_NAMES[box.kind] ?? SANDBOX_NAMES.none, null, box.ready ? '' : 'warn', box.why ?? '',
      !box.ready && box.why && el('div', { class: 'system-note' }, box.why)))
  }
  return tiles
}

/** What the computer measures about itself. */
function tiles (computer, here) {
  const { el, agentName } = ui
  const s = computer.stats ?? {}
  const fresh = s.at && Date.now() - new Date(s.at).getTime() < 3 * 60 * 1000 && computer.online
  const tile = (name, label, value, fraction, level = '', title = '', ...notes) => el('div', {
    class: `tile ${level} ${name === 'tools' || name === 'system' ? 'wide' : ''} ${name === 'system' || name === 'sandbox' ? name : ''} ${fresh || name === 'agents' || name === 'tools' ? '' : 'stale'}`.replace(/\s+/g, ' ').trim(), title
  }, el('small', {}, icon(name === 'tools' || name === 'agents' ? 'bot' : name === 'sandbox' ? 'shield' : name === 'system' ? 'monitor' : name, 13), label), el('strong', {}, value),
  fraction != null && el('div', { class: 'meter' }, bar(fraction)), ...notes)
  const used = s.memory?.total ? 1 - s.memory.free / s.memory.total : null
  const diskFree = s.disk?.total ? s.disk.free / s.disk.total : null
  const counts = { working: 0, idle: 0, failed: 0 }
  for (const t of here) {
    const [word] = stateOf(t)
    if (word === 'working' || word === 'needs you' || word === 'queued') counts.working++
    else if (word === 'idle') counts.idle++
    else if (word === 'failed' || word === 'interrupted') counts.failed++
  }
  // Only agents that are installed here: the others are not this computer's business.
  const tools = (computer.agents ?? []).filter(a => a.found)
  return el('div', { class: 'tiles' },
    tile('cpu', 'Processor', s.cpu != null ? `${s.cpu}%` : '–', s.cpu != null ? s.cpu / 100 : null,
      s.cpu > 100 ? 'bad' : s.cpu > 80 ? 'warn' : '', s.cores ? `Load of the last minute on ${s.cores} cores` : ''),
    tile('memory-stick', 'Memory', used != null ? `${gigabytes(s.memory.total - s.memory.free)} / ${gigabytes(s.memory.total)}` : '–',
      used, used > 0.92 ? 'bad' : used > 0.8 ? 'warn' : ''),
    tile('hard-drive', 'Disk free', diskFree != null ? gigabytes(s.disk.free) : '–', diskFree != null ? 1 - diskFree : null,
      diskFree < 0.05 || s.disk?.free < 5 * 2 ** 30 ? 'bad' : diskFree < 0.12 ? 'warn' : ''),
    tile('clock', 'Up', s.uptime != null ? lasting(s.uptime * 1000) : '–', null,
      '', [s.platform, s.node && `Node ${s.node}`, s.version && `NightShift ${s.version}`].filter(Boolean).join(' · ')),
    ...systemTiles(s.system, tile),
    tile('agents', 'Agents', `${counts.working} ▶ · ${counts.idle} ◼ · ${counts.failed} ✕`, null, counts.failed ? 'warn' : ''),
    tile('tools', 'Tools', tools.length ? tools.map(a => `${agentName(a.id)} ${a.available ? '✓' : a.limited ? 'update' : '✕'}`).join(' · ') : '–', null,
      tools.some(a => !a.available) ? 'warn' : '', tools.map(a => `${agentName(a.id)}: ${a.available ? a.version ?? 'ready' : a.reason ?? a.limited ?? 'not ready'}`).join('\n')))
}

/** One agent: what it is, how it is doing, what it printed last, and what can be done to it. */
function card (computer, task) {
  const { el, act, agentName } = ui
  const [word, level] = stateOf(task)
  const live = ACTIVE.includes(task.status)
  const began = task.started_at ? new Date(task.started_at).getTime() : null
  const took = began ? lasting((live ? Date.now() : new Date(task.finished_at ?? task.updated_at).getTime()) - began) : null
  const title = titleOf(task)
  const send = sender(computer, task)
  // One line until there is more to read, as when a long phrase was spoken.
  const input = send && el('textarea', {
    rows: 1, maxlength: 20000, 'aria-label': `Message to ${title}`, placeholder: task.status === 'running' ? 'Tell it something…' : 'Say something…',
    'data-keep': `say.${task.id}`
  })
  input?.addEventListener('input', () => {
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`
  })
  input?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); say.requestSubmit() }
  })
  const say = send && el('form', { class: 'say' }, input, voice.microphone(computer, `say.${task.id}`), submit('send', 'Send'))
  say?.addEventListener('submit', event => {
    event.preventDefault()
    const text = input.value
    if (text.trim()) act(async () => { await send(text); if (text === input.value) input.value = '' })
  })
  const tail = (task.tail ?? []).join('\n')
  const returned = !live && task.result ? task.result.replace(/\s+/g, ' ').slice(0, 140) : null
  return el('article', { class: `card ${chosen === task.id ? 'selected' : ''}`.trim() },
    el('div', { class: 'head' }, icon('bot', 16), el('b', { title: task.instruction }, title),
      el('span', { class: 'pill' }, el('i', { class: `dot ${level}` }), word),
      tool('maximize-2', 'Open the terminal', () => ui.openComputer(device, task.id)),
      live && task.status !== 'cancelling' && tool('square', 'Stop', () => act(() => stop(task)), 'stop'),
      !ACTIVE.includes(task.status) && tool('trash-2', 'Delete this agent from the list', () => act(() => ui.api(`/api/computers/${computer.id}/agents/${task.id}`, { method: 'DELETE' }))),
      !live && task.mode === 'concierge' && task.status !== 'succeeded' && tool('rotate-ccw', 'Start again', () => act(async () => {
        // What the launch asked for is asked again; the rest is as the computer is set up now.
        await post(`/api/computers/${computer.id}/concierge`, {
          ...(task.manager_project ? { manager: { project: task.manager_project } } : { text: task.instruction }),
          fresh: true, agent: task.agent, roleId: task.role?.id, model: task.model ?? undefined,
          permission: task.permission ?? undefined, skills: task.skills?.length ? task.skills : undefined
        })
      }), 'go')),
    el('div', { class: 'meta' },
      el('span', {}, `${agentName(task.agent)} · ${task.model ?? 'default model'}`),
      el('span', {}, work.starterLabel(task.started_by)),
      task.role && el('span', {}, `${task.role.name}, v${task.role.version}`),
      task.works_as && el('span', {}, MODE_NAMES[task.works_as] ?? task.works_as),
      task.skills?.length > 0 && el('span', { title: task.skills.join(', ') }, icon('sparkles', 12), `${task.skills.length} ${task.skills.length === 1 ? 'skill' : 'skills'}`),
      took && el('span', {}, icon('clock', 12), live ? `running ${took}` : `ran ${took}`),
      task.steps > 0 && el('span', {}, `${task.steps} ${task.steps === 1 ? 'step' : 'steps'}`),
      task.status === 'failed' && task.status_reason && el('span', { class: 'bad' }, task.status_reason.slice(0, 80)),
      returned && el('span', { title: task.result }, `returned: ${returned}`)),
    el('pre', {}, tail || (live ? 'Starting…' : '')),
    el('div', { class: 'row' }, say ?? el('span', { class: 'hint grow' }, live ? 'Starting…' : 'Finished')))
}


/** The terminal of the chosen agent, with the field to speak to it. */
const PROMPT_ACTIONS = {
  manager: [
    ['Check project', 'Check this project’s local readiness. Inspect the repositories, setup instructions, and configured tests and CI within the project folder. Say what is ready, what is missing, and what needs a decision. Keep it brief.'],
    ['Find blockers', 'List the current blockers for this project. For each one, give its impact and the next decision or action.']
  ],
  concierge: [['Check computer', 'Check whether this computer is ready for NightShift work. Report only a short summary and anything that needs attention.']],
  call: [['Summarize call', 'Summarize the decisions, open questions, and agreed follow-up actions from this call.']],
  coder: [['Review changes', 'Summarize your changes and check them for regressions. List the checks you ran and any outstanding issues.']],
  tester: [['Check criteria', 'Check each acceptance criterion and report the evidence, failures, and anything you could not verify.']],
  reviewer: [['Find risks', 'Review the change for correctness and regressions. Give the most important findings first with file references.']],
  supervisor: [['Check progress', 'Compare the current work with the goal. Report what is done, what is blocked, and the next decision.']],
  'staff engineer': [['Compare options', 'Compare the practical implementation options and their trade-offs. Recommend the simplest option that meets the goal.']],
  'ui designer': [['Review interface', 'Review this interface for confusing interactions, accessibility, and behavior on narrow screens. Report the most important findings.']],
  worker: [['Summarize progress', 'Give a short update on what is complete, what you verified, and what remains blocked.']]
}

function promptActions (task, input) {
  const role = task.manager_project ? 'manager' : task.call_title ? 'call' : task.mode === 'concierge' ? 'concierge' : task.role?.name?.toLowerCase()
  const actions = Object.hasOwn(PROMPT_ACTIONS, role) ? PROMPT_ACTIONS[role] : PROMPT_ACTIONS.worker
  return ui.el('div', { class: 'prompt-actions', 'aria-label': 'Suggested prompts' }, actions.map(([label, prompt]) =>
    ui.el('button', { type: 'button', class: 'plain', onclick: () => {
      const existing = input.value.trim()
      if (!existing.endsWith(prompt)) input.value = existing ? `${existing}\n\n${prompt}` : prompt
      input.focus()
    } }, label)))
}

function composer (computer, task) {
  const { el, act } = ui
  const send = sender(computer, task)
  if (!send) return el('p', { class: 'hint' }, ACTIVE.includes(task.status) ? 'It has not started yet.' : 'This agent has finished.')
  const input = el('textarea', {
    rows: 3, maxlength: 20000, required: true, 'data-keep': `talk.${task.id}`, 'aria-label': 'Message',
    placeholder: task.status === 'running' ? 'Tell it something while it works' : 'Ask for the next thing'
  })
  const form = el('form', { class: 'composer' }, promptActions(task, input), input,
    el('div', { class: 'actions' }, submit('send', 'Send'), voice.microphone(computer, `talk.${task.id}`),
      ACTIVE.includes(task.status) && tool('square', 'Stop', () => act(() => stop(task)), 'stop')))
  form.addEventListener('submit', event => {
    event.preventDefault()
    const text = input.value
    // Cleared only once it was accepted, so that a refused message is not lost.
    act(async () => { await send(text); if (text === input.value) input.value = '' })
  })
  return form
}

export async function renderComputers (detail) {
  const { el, draw, act } = ui
  siteVersion ??= await ui.api('/api/version').catch(() => ({}))
  const { devices, conversations, projects = [] } = ui.overview()
  const paired = devices.filter(d => !d.revoked_at)
  if (!paired.some(d => d.id === device)) device = paired[0]?.id ?? null
  const computer = paired.find(d => d.id === device)
  const mine = conversations.filter(c => c.device_id === device)
  // The agents of this computer. A request for the computer's comment is not an agent the owner works with.
  const here = mine.filter(c => !c.note)
  const asking = mine.some(c => c.note && ACTIVE.includes(c.status))
  const shown = [...here.filter(isLive), ...here.filter(c => !isLive(c)).slice(0, 8)]
  const current = here.find(t => t.id === chosen) ?? detail
  $('computers').classList.toggle('terminal-open', Boolean(current))

  $('computers').classList.toggle('no-computers', !computer)
  draw('computer-list', [paired.map(d => [d.id, d.name, d.online]), device,
    conversations.map(c => [c.device_id, c.status, c.note])], () => {
    $('computer-list').replaceChildren(...[el('h2', {}, 'Computers'),
      ...paired.map(d => {
        const agents = conversations.filter(c => c.device_id === d.id && !c.note)
        const working = agents.filter(c => c.status === 'running').length
        return el('button', { class: `rail ${d.id === device ? 'selected' : ''}`.trim(), 'data-focus': `computer-${d.id}`, onclick: () => ui.openComputer(d.id) },
          el('b', {}, el('i', { class: `dot ${d.online ? 'ok' : 'off'}` }), d.name),
          el('div', { class: 'chips' }, el('span', { class: 'chip' }, `${agents.filter(isLive).length} agents`),
            el('span', { class: 'chip' }, !d.online ? 'offline' : working ? `${working} working` : 'idle')))
      }),
      paired.length && addComputerButton()].filter(Boolean))
  })

  // What is stuck on the service and what this computer has been doing for it, at the bottom of its page.
  const health = await ui.api('/api/diagnostics').catch(() => null)
  const minute = Math.floor(Date.now() / 30000)
  draw('computer-agents', [health && { ...health, checkedAt: null }, device, chosen, launching, configuring, clearing, removing, asking, minute, voice.voiceState(), skillLists.get(device)?.at, computer && [computer.online, computer.paused, computer.concierge,
    computer.name, siteVersion?.commit, computer.concierge_settings, computer.allow_rules, computer.agents, computer.stats, computer.note, computer.workspace_settings], shown.map(t => [t.id, t.status, t.steps, t.tail, t.pending_approvals, t.with_manager, t.model, t.works_as, t.result, t.manager_project_name, t.role?.id, t.role?.version, t.started_by]), projects.map(p => [p.id, p.name])], () => {
    if (!computer) return $('computer-agents').replaceChildren(
      el('div', { class: 'computer-empty' },
        el('span', { class: 'setup-emblem' }, icon('monitor', 24)),
        el('h2', {}, 'Connect your first computer'),
        el('p', {}, 'Connect a computer to run NightShift tasks on it.'),
        addComputerButton(true)))
    const active = here.filter(c => ACTIVE.includes(c.status) && c.status !== 'cancelling')
    const stopped = here.filter(c => !ACTIVE.includes(c.status) && c.status !== 'succeeded')
    const note = computer.note
    $('computer-agents').replaceChildren(...[
      el('div', { class: 'bar-top' },
        el('h1', {}, icon('monitor', 20), computer.name,
          el('span', { class: 'pill' }, el('i', { class: `dot ${computer.online ? 'ok' : 'off'}` }),
            computer.online ? computer.paused ? 'paused' : 'online' : 'offline')),
        computer.concierge && tool('plus', 'Launch an agent', () => openLaunch(!launching, computer), 'go'),
        computer.concierge && tool('refresh-cw', asking ? 'The concierge is writing its comment' : 'Ask the concierge to comment on this computer',
          () => act(() => post(`/api/computers/${computer.id}/report`, {})), asking ? 'on' : ''),
        tool(computer.paused ? 'play' : 'pause', computer.paused ? 'Resume the computer' : 'Pause the computer: nothing new starts',
          () => act(() => ui.api(`/api/devices/${computer.id}/limits`, { method: 'PATCH', body: { paused: !computer.paused } }))),
        active.length > 0 && tool('square', 'Stop all agents', () => act(() => Promise.all(active.map(stop))), 'stop'),
        stopped.length > 0 && tool('trash-2', clearing ? `Press again to delete ${stopped.length} stopped ${stopped.length === 1 ? 'agent' : 'agents'}` : 'Delete all stopped agents', () => {
          if (!clearing) {
            clearing = true
            setTimeout(() => { clearing = false; ui.refresh() }, 5000)
            return ui.refresh()
          }
          clearing = false
          act(() => ui.api(`/api/computers/${computer.id}/agents`, { method: 'DELETE' }))
        }, clearing ? 'stop' : ''),
        tool('sliders-horizontal', 'Defaults and permissions', () => { configuring = !configuring; launching = false; ui.refresh() }, configuring ? 'on' : '')),
      !computer.online && el('p', { class: 'hint' }, `Offline${computer.last_seen_at ? `, last seen ${ago(computer.last_seen_at)}` : ''}. Messages wait until it is back.`),
      !computer.concierge && el('p', { class: 'hint' }, 'This computer offers no concierge: NightShift there must be up to date and running, ' +
        'and the concierge not forbidden under This computer.'),
      launching && computer.concierge && launchForm(computer, projects),
      configuring && settingsPanel(computer),
      tiles(computer, here),
      computer.concierge && el('div', { class: 'note' }, icon('bot', 18),
        el('p', {}, note?.text ?? 'No comment yet. Ask the concierge for one with the refresh icon.',
          note?.at && el('small', {}, `Concierge · ${ago(note.at)}`))),
      el('div', { class: 'cards' }, shown.map(t => card(computer, t)),
        computer.concierge && el('button', { class: 'card add', title: 'Launch an agent', 'aria-label': 'Launch an agent',
          onclick: () => openLaunch(true, computer) }, el('span', { class: 'ib go' }, icon('plus', 20)))),
      health && healthCard(health, computer.id)
    ].filter(Boolean))
  })

  const outputs = detail ? await outputsOf(detail) : new Map()
  draw('computer-talk', [device, chosen, voice.voiceState(), computer?.online, computer?.paused, detail?.status, detail?.started_by,
    detail?.events.length, outputs.size, detail?.messages.length, detail?.approvals.map(a => [a.id, a.status])], () => {
    if (!computer || !detail) return $('computer-talk').replaceChildren()
    const pending = detail.approvals.filter(a => a.status === 'pending')
    const before = document.querySelector('#computer-talk .terminal')
    // Someone reading further up is left where they are.
    const sameLog = before?.dataset.of === String(detail.id)
    const from = sameLog && before.scrollHeight - before.scrollTop - before.clientHeight > 40 ? before.scrollTop : null
    const openActivity = new Set(sameLog ? [...before.querySelectorAll('details[open][data-activity]')].map(node => node.dataset.activity) : [])
    const log = el('div', { class: 'terminal chat-transcript', 'data-of': String(detail.id) }, transcript(detail, outputs, openActivity))
    $('computer-talk').replaceChildren(
      el('div', { class: 'head' }, el('h2', {}, current.manager_project ? `${titleOf(current)} on ${computer.name}` : current.mode === 'concierge' ? `Concierge of ${computer.name}` : `Task #${current.number}`),
        tool('minimize-2', 'Back to all the agents (Esc)', () => ui.openComputer(device))),
      el('p', { class: 'hint agent-starter' }, work.starterLabel(detail.started_by)),
      log,
      ...pending.map(a => inbox.card(a, ui.agentName(detail.agent), 'computer')),
      composer(computer, current))
    log.scrollTop = from ?? log.scrollHeight
  })
}
