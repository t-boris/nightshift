// The same configuration controls for a task, a workflow step and project defaults.
const CUSTOM = ':custom'
const DEFAULT = ':default'
const MODES = { ask: 'Ask', auto: 'Auto', full: 'Full access' }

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

export function workerFields (el, { id, inherited = {}, defaults = false, onChange = () => {} }) {
  const option = (value, label, disabled = false) => el('option', { value, disabled }, label)
  const model = el('select', { name: 'workerModel' })
  const custom = el('input', { name: 'workerModelName', maxlength: 80, pattern: '[A-Za-z0-9_][A-Za-z0-9_.:/-]*' })
  const customLabel = el('label', { hidden: true }, 'Model name', custom)
  const permission = el('select', { name: 'workerPermission' })
  const skillMode = el('select', { name: 'workerSkillMode' },
    option('', defaults ? 'No skills' : inherited.skills?.length ? `Inherit · ${inherited.skills.length} selected` : 'Inherit'),
    ...(!defaults ? [option(DEFAULT, 'No skills')] : []), option(CUSTOM, 'Choose skills'))
  const skills = el('input', { name: 'workerSkillNames', maxlength: 2450, placeholder: 'Separate skill names with commas' })
  const extras = el('select', { 'aria-label': 'Add an offered skill' }, option('', 'Add an offered skill…'))
  const chosen = el('div', { class: 'worker-grid', hidden: true }, el('label', {}, 'Skill names', skills), extras)
  const note = el('p', { class: 'hint', id: `${id}-hint`, 'aria-live': 'polite' })
  const value = () => ({
    ...(model.value === DEFAULT ? { model: null }
      : model.value === CUSTOM ? (custom.value.trim() ? { model: custom.value.trim() } : {})
        : model.value ? { model: model.value } : {}),
    ...(permission.value === DEFAULT ? { permission: null } : permission.value ? { permission: permission.value } : {}),
    ...(skillMode.value ? { skills: skillMode.value === DEFAULT ? [] : skills.value.split(',').map(s => s.trim()).filter(Boolean) } : {})
  })
  let canFull = false
  const sync = () => {
    customLabel.hidden = model.value !== CUSTOM
    custom.disabled = customLabel.hidden
    custom.required = !customLabel.hidden
    chosen.hidden = skillMode.value !== CUSTOM
    skills.disabled = chosen.hidden
    extras.disabled = chosen.hidden || extras.options.length <= 1
    const selected = value()
    const messages = []
    if ((selected.permission ?? (!Object.hasOwn(selected, 'permission') ? inherited.permission : null)) === 'full' && !canFull) {
      messages.push('Full access is unavailable for this selection.')
    }
    if (selected.model && !offeredModels.has(selected.model)) messages.push('Work waits until a computer reports this model.')
    const absent = selected.skills?.find(name => !offeredSkills.has(name))
    if (absent) messages.push(`Work waits for the skill “${absent}”.`)
    note.textContent = messages.join(' ')
    note.hidden = !messages.length
  }
  let offeredModels = new Set()
  let offeredSkills = new Set()
  const setAgents = (agents, values = value()) => {
    offeredModels = new Set(agents.flatMap(a => a.models ?? []))
    offeredSkills = new Set(agents.flatMap(a => a.skillNames ?? []))
    canFull = agents.some(a => a.fullAccess === true)
    model.replaceChildren(
      option('', defaults ? 'Agent default' : inherited.model ? `Inherit · ${inherited.model}` : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'Agent default')] : []),
      ...[...offeredModels].sort().map(name => option(name, name)), option(CUSTOM, 'Enter a model…'))
    custom.value = values.model && !offeredModels.has(values.model) ? values.model : ''
    model.value = values.model === null && !defaults ? DEFAULT : values.model ? (custom.value ? CUSTOM : values.model) : ''
    permission.replaceChildren(
      option('', defaults ? 'Computer default' : inherited.permission ? `Inherit · ${MODES[inherited.permission]}` : 'Inherit'),
      ...(!defaults ? [option(DEFAULT, 'Computer default')] : []),
      option('ask', 'Ask'), option('auto', 'Auto'),
      ...(canFull ? [option('full', 'Full access')] : values.permission === 'full' ? [option('full', 'Full access · unavailable', true)] : []))
    permission.value = values.permission === null && !defaults ? DEFAULT : values.permission ?? ''
    extras.replaceChildren(option('', 'Add an offered skill…'), ...[...offeredSkills].sort().map(name => option(name, name)))
    skillMode.value = values.skills?.length ? CUSTOM : values.skills && !defaults ? DEFAULT : ''
    skills.value = values.skills?.join(', ') ?? ''
    sync()
  }
  const node = el('fieldset', { class: 'worker-settings', 'aria-describedby': `${id}-hint` },
    el('legend', {}, 'Agent settings'),
    el('div', { class: 'worker-grid' }, el('label', {}, 'Model', model), el('label', {}, 'Permission', permission), customLabel),
    el('label', {}, 'Skills', skillMode), chosen, note)
  extras.addEventListener('change', () => {
    if (!extras.value) return
    skills.value = [...new Set([...value().skills, extras.value])].join(', ')
    extras.value = ''
  })
  for (const event of ['input', 'change']) node.addEventListener(event, () => { sync(); onChange(value()) })
  return { node, value, setAgents }
}

export function launchDetails (el, launch) {
  if (!launch) return null
  return el('dl', { class: 'worker-launch', 'aria-label': 'Agent launch' },
    el('dt', {}, 'Model'), el('dd', {}, launch.model ?? 'Agent default'),
    el('dt', {}, 'Permission'), el('dd', {}, MODES[launch.permission] ?? launch.permission),
    el('dt', {}, 'Skills'), el('dd', {}, launch.skills.join(', ') || 'None'))
}
