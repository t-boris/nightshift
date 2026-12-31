// The same configuration controls for a task, a workflow step, a follow-up, an implement form and project defaults.
const CUSTOM = ':custom'
const DEFAULT = ':default'
const MODES = { ask: 'Ask', auto: 'Auto', full: 'Full access' }
const SOURCES = { agent: 'observed', requested: 'requested', default: 'default' }

/** Flat { model?, permission?, skills? } inherited from project defaults or stored settings for one agent. */
export function agentInherited (defaults, agentId) {
  if (!defaults || typeof defaults !== 'object') return {}
  const hasAgents = Boolean(defaults.agents && typeof defaults.agents === 'object')
  const scoped = hasAgents && agentId && Object.hasOwn(defaults.agents, agentId) ? defaults.agents[agentId] : null
  const model = scoped?.model ?? (!hasAgents ? defaults.model : undefined)
  const skills = scoped?.skills ?? (!hasAgents ? defaults.skills : undefined)
  const permission = defaults.permission
  return { ...(model && { model }), ...(permission && { permission }), ...(skills?.length && { skills }) }
}

export function workerAgents (overview, clones, { device = '', ids = [] } = {}) {
  const computers = new Map(overview.devices.filter(d => !d.revoked_at).map(d => [d.id, d]))
  return clones.flatMap(clone => {
    const found = computers.get(clone.device_id)
    if (!found || (device && found.id !== device)) return []
    return found.agents.filter(agent => agent.available && agent.workerSettings &&
      (!ids.length || ids.includes(agent.id)) &&
      (!found.allowed_agents || found.allowed_agents.includes(agent.id)) && clone.destinations.includes(agent.destination))
  })
}

function modelAndSkillControls (el, { id, inherited = {}, defaults = false, namePrefix = 'worker', onUpdate }) {
  const option = (value, label, disabled = false) => el('option', { value, disabled }, label)
  const model = el('select', { name: `${namePrefix}Model` })
  const custom = el('input', {
    name: `${namePrefix}ModelName`, maxlength: 100, pattern: '[A-Za-z0-9_][A-Za-z0-9_.:/\\[\\]-]*',
    autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Exact model name'
  })
  const customHelp = el('p', { class: 'hint', id: `${id}-custom-help` })
  const customWrap = el('div', { class: 'worker-custom', hidden: true },
    el('label', {}, 'Model name', custom), customHelp)
  const modelLabel = el('label', {}, 'Model', model)
  const noModelNote = el('p', { class: 'hint', hidden: true }, 'Uses its own default model.')

  const skillMode = el('select', { name: `${namePrefix}SkillMode` })
  const skills = el('input', {
    name: `${namePrefix}SkillNames`, maxlength: 2450,
    autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Separate skill names with commas'
  })
  const extras = el('select', { 'aria-label': 'Add an offered skill' }, option('', 'Add an offered skill…'))
  const chosen = el('div', { class: 'worker-grid', hidden: true }, el('label', {}, 'Skill names', skills), extras)
  const skillLabel = el('label', {}, 'Skills', skillMode)
  const noSkillNote = el('p', { class: 'hint', hidden: true }, 'Does not use skills.')

  let offeredModels = new Set()
  let offeredSkills = new Set()
  let hasModels = true
  let hasSkills = true

  const value = () => ({
    ...(hasModels
      ? (model.value === DEFAULT ? { model: null }
          : model.value === CUSTOM ? (custom.value.trim() ? { model: custom.value.trim() } : {})
            : model.value ? { model: model.value } : {})
      : {}),
    ...(hasSkills && skillMode.value
      ? { skills: skillMode.value === DEFAULT ? [] : skills.value.split(',').map(s => s.trim()).filter(Boolean) }
      : {})
  })

  const sync = () => {
    const customOpen = hasModels && model.value === CUSTOM
    customWrap.hidden = !customOpen
    custom.disabled = !customOpen
    custom.required = customOpen
    if (customOpen) {
      const list = [...offeredModels].sort()
      customHelp.textContent = list.length
        ? `Only models advertised by the computer start immediately (${list.join(', ')}); another name stays waiting until a computer offers it.`
        : 'Work stays waiting until an online computer advertises this exact model name.'
    }
    const skillsOpen = hasSkills && skillMode.value === CUSTOM
    chosen.hidden = !skillsOpen
    skills.disabled = !skillsOpen
    extras.disabled = !skillsOpen || extras.options.length <= 1
  }

  const setOffered = (agents, values = value(), nextInherited = inherited) => {
    inherited = nextInherited ?? {}
    offeredModels = new Set(agents.flatMap(a => a.models ?? []))
    offeredSkills = new Set(agents.flatMap(a => a.skillNames ?? []))
    hasModels = offeredModels.size > 0 || !agents.length || Boolean(values.model || inherited.model)
    hasSkills = offeredSkills.size > 0 || !agents.length || Boolean(values.skills?.length || inherited.skills?.length)

    modelLabel.hidden = !hasModels
    model.disabled = !hasModels
    noModelNote.hidden = hasModels
    model.replaceChildren(
      option('', defaults ? 'Agent default' : inherited.model ? `Inherit · ${inherited.model}` : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'Agent default')] : []),
      ...[...offeredModels].sort().map(name => option(name, name)),
      option(CUSTOM, 'Enter a model…'))
    custom.value = values.model && !offeredModels.has(values.model) ? values.model : ''
    model.value = values.model === null && !defaults ? DEFAULT : values.model ? (custom.value ? CUSTOM : values.model) : ''

    skillLabel.hidden = !hasSkills
    skillMode.disabled = !hasSkills
    noSkillNote.hidden = hasSkills
    skillMode.replaceChildren(
      option('', defaults ? 'No skills' : inherited.skills?.length
        ? `Inherit · ${inherited.skills.length <= 2 ? inherited.skills.join(', ') : `${inherited.skills.length} selected`}`
        : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'No skills')] : []),
      option(CUSTOM, 'Choose skills'))
    extras.replaceChildren(option('', 'Add an offered skill…'), ...[...offeredSkills].sort().map(name => option(name, name)))
    skillMode.value = values.skills?.length ? CUSTOM : values.skills && !defaults ? DEFAULT : ''
    skills.value = values.skills?.join(', ') ?? ''
    sync()
  }

  const warnings = (labelPrefix = '') => {
    const current = value()
    const effModel = Object.hasOwn(current, 'model') ? current.model : inherited.model
    const effSkills = Object.hasOwn(current, 'skills') ? current.skills : inherited.skills
    const prefix = labelPrefix ? `${labelPrefix}: ` : ''
    const out = []
    if (effModel && !offeredModels.has(effModel)) out.push(`${prefix}Work waits for the model “${effModel}”.`)
    const absent = effSkills?.find(name => !offeredSkills.has(name))
    if (absent) out.push(`${prefix}Work waits for the skill “${absent}”.`)
    return out
  }

  extras.addEventListener('change', () => {
    if (!extras.value) return
    const existing = skills.value.split(',').map(s => s.trim()).filter(Boolean)
    skills.value = [...new Set([...existing, extras.value])].join(', ')
    extras.value = ''
    onUpdate()
  })

  return {
    modelLabel, noModelNote, customWrap, skillLabel, noSkillNote, chosen,
    value, sync, setOffered, warnings
  }
}

/** Single-agent settings fieldset (New task, Implement, Follow-up, 1-agent workflow step). */
export function workerFields (el, { id, inherited = {}, defaults = false, onChange = () => {} }) {
  const option = (value, label, disabled = false) => el('option', { value, disabled }, label)
  const permission = el('select', { name: 'workerPermission' })
  const note = el('p', { class: 'hint', id: `${id}-hint`, 'aria-live': 'polite' })
  let canFull = false
  let curInherited = inherited ?? {}

  const core = modelAndSkillControls(el, {
    id, inherited: curInherited, defaults,
    onUpdate: () => { sync(); onChange(value()) }
  })

  const value = () => ({
    ...core.value(),
    ...(permission.value === DEFAULT ? { permission: null } : permission.value ? { permission: permission.value } : {})
  })

  const sync = () => {
    core.sync()
    const current = value()
    const effPerm = Object.hasOwn(current, 'permission') ? current.permission : curInherited.permission
    const messages = []
    if (effPerm === 'full' && !canFull) messages.push('Full access is unavailable for this selection.')
    messages.push(...core.warnings())
    note.textContent = messages.join(' ')
    note.hidden = !messages.length
  }

  const setAgents = (agents, values = value(), nextInherited = curInherited) => {
    curInherited = nextInherited ?? {}
    canFull = agents.some(a => a.fullAccess === true)
    permission.replaceChildren(
      option('', defaults ? 'Computer default' : curInherited.permission ? `Inherit · ${MODES[curInherited.permission]}` : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'Computer default')] : []),
      option('ask', 'Ask'), option('auto', 'Auto'),
      ...(canFull ? [option('full', 'Full access')] : values.permission === 'full' ? [option('full', 'Full access · unavailable', true)] : []))
    permission.value = values.permission === null && !defaults ? DEFAULT : values.permission ?? ''
    core.setOffered(agents, values, curInherited)
    sync()
  }

  const node = el('fieldset', { class: 'worker-settings', 'aria-describedby': `${id}-hint` },
    el('legend', {}, 'Agent settings'),
    el('div', { class: 'worker-grid' }, core.modelLabel, core.noModelNote, el('label', {}, 'Permission', permission)),
    core.customWrap,
    core.skillLabel, core.noSkillNote, core.chosen, note)

  for (const event of ['input', 'change']) node.addEventListener(event, () => { sync(); onChange(value()) })
  return { node, value, setAgents }
}

/**
 * Multi-agent settings fieldset (Project Settings › General defaults, and workflow steps with fallback agents).
 * Permission is shared; models and skills are configured per agent so one agent's model never blocks another.
 */
export function multiWorkerFields (el, { id, inherited = {}, defaults = false, agentName = x => x, onChange = () => {} }) {
  const option = (value, label, disabled = false) => el('option', { value, disabled }, label)
  const permission = el('select', { name: 'workerPermission' })
  const agentList = el('div', { class: 'worker-agents' })
  const note = el('p', { class: 'hint', id: `${id}-hint`, 'aria-live': 'polite' })
  let canFull = false
  let curInherited = inherited ?? {}
  const rows = new Map()

  const value = () => {
    const perAgent = {}
    for (const [agentId, row] of rows) {
      const entry = row.value()
      if (defaults) {
        if (entry.model === null) delete entry.model
        if (entry.skills && !entry.skills.length) delete entry.skills
      }
      if (Object.keys(entry).length) perAgent[agentId] = entry
    }
    return {
      ...(permission.value === DEFAULT && !defaults ? { permission: null } : permission.value ? { permission: permission.value } : {}),
      ...(Object.keys(perAgent).length ? { agents: perAgent } : {})
    }
  }

  const sync = () => {
    const current = value()
    const effPerm = Object.hasOwn(current, 'permission') ? current.permission : curInherited.permission
    const messages = []
    if (effPerm === 'full' && !canFull) messages.push('Full access is unavailable for this selection.')
    for (const [agentId, row] of rows) {
      row.sync()
      messages.push(...row.warnings(agentName(agentId)))
    }
    note.textContent = messages.join(' ')
    note.hidden = !messages.length
  }

  const setAgents = (agents, values = value(), { order = [], inherited: nextInherited } = {}) => {
    if (nextInherited !== undefined) curInherited = nextInherited ?? {}
    canFull = agents.some(a => a.fullAccess === true)
    permission.replaceChildren(
      option('', defaults ? 'Computer default' : curInherited.permission ? `Inherit · ${MODES[curInherited.permission]}` : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'Computer default')] : []),
      option('ask', 'Ask'), option('auto', 'Auto'),
      ...(canFull ? [option('full', 'Full access')] : values.permission === 'full' ? [option('full', 'Full access · unavailable', true)] : []))
    permission.value = values.permission === null && !defaults ? DEFAULT : values.permission ?? ''

    const grouped = new Map()
    for (const a of agents) {
      if (!grouped.has(a.id)) grouped.set(a.id, [])
      grouped.get(a.id).push(a)
    }
    const ids = [...new Set([
      ...order,
      ...grouped.keys(),
      ...Object.keys(values.agents ?? {}),
      ...Object.keys(curInherited.agents ?? {})
    ])]
    rows.clear()
    const children = []
    for (const agentId of ids) {
      const profiles = grouped.get(agentId) ?? []
      const rowInherited = agentInherited(curInherited, agentId)
      const rowValues = values.agents?.[agentId] ?? {}
      const ctrl = modelAndSkillControls(el, {
        id: `${id}-${agentId}`, inherited: rowInherited, defaults, namePrefix: `worker-${agentId}-`,
        onUpdate: () => { sync(); onChange(value()) }
      })
      ctrl.setOffered(profiles, rowValues, rowInherited)
      rows.set(agentId, ctrl)
      children.push(el('fieldset', { class: 'worker-agent', 'data-agent': agentId },
        el('legend', {}, agentName(agentId)),
        el('div', { class: 'worker-grid' }, ctrl.modelLabel, ctrl.noModelNote, ctrl.skillLabel, ctrl.noSkillNote),
        ctrl.customWrap,
        ctrl.chosen))
    }
    agentList.replaceChildren(...(children.length
      ? children
      : [el('p', { class: 'hint' }, 'Connect a computer with an available agent to set per-agent models and skills.')]))
    sync()
  }

  const node = el('fieldset', { class: 'worker-settings', 'aria-describedby': `${id}-hint` },
    el('legend', {}, 'Agent settings'),
    el('label', {}, 'Permission', permission),
    agentList,
    note)

  for (const event of ['input', 'change']) node.addEventListener(event, () => { sync(); onChange(value()) })
  return { node, value, setAgents }
}

/** Human-readable summary of a workflow step's settings, used before import and in the workflow view. */
export function summarizeStepSettings (step, agentName = x => x) {
  const s = step?.settings
  if (!s || typeof s !== 'object' || !Object.keys(s).length) return { hasFull: false, items: [] }
  const items = []
  const hasFull = s.permission === 'full'
  if (s.permission === null) items.push('Permission: computer default')
  else if (s.permission) items.push(`Permission: ${MODES[s.permission] ?? s.permission}`)
  if (s.model === null) items.push('Model: agent default')
  else if (s.model) items.push(`Model: ${s.model}`)
  if (Array.isArray(s.skills)) items.push(`Skills: ${s.skills.length ? s.skills.join(', ') : 'none'}`)
  if (s.agents && typeof s.agents === 'object') {
    for (const [id, entry] of Object.entries(s.agents)) {
      const parts = []
      if (entry.model === null) parts.push('agent default model')
      else if (entry.model) parts.push(`model ${entry.model}`)
      if (Array.isArray(entry.skills)) parts.push(`skills: ${entry.skills.length ? entry.skills.join(', ') : 'none'}`)
      if (parts.length) items.push(`${agentName(id)}: ${parts.join(', ')}`)
    }
  }
  return { hasFull, items }
}

export function launchDetails (el, launch) {
  if (!launch) return null
  const tag = key => {
    const src = launch.source?.[key]
    return src && SOURCES[src] ? el('span', { class: `launch-src ${src}` }, ` · ${SOURCES[src]}`) : null
  }
  const permissionText = launch.permission ? (MODES[launch.permission] ?? launch.permission) : 'Not reported'
  const skillsText = launch.skills?.join(', ') || 'None'
  return el('dl', { class: 'worker-launch', 'aria-label': 'Agent launch' },
    el('dt', {}, 'Model'), el('dd', {}, launch.model ?? 'Agent default', tag('model')),
    el('dt', {}, 'Permission'), el('dd', {}, permissionText, tag('permission')),
    el('dt', {}, 'Skills'), el('dd', {}, skillsText, (launch.skills?.length || launch.source?.skills === 'agent') ? tag('skills') : null))
}
