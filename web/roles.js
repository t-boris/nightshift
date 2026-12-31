// Roles are scoped to the page and account. Never retain prompt text in browser storage.
const path = project => '/api/roles' + (project ? '?project=' + encodeURIComponent(project) : '')
const names = field => field.value.split(',').map(s => s.trim()).filter(Boolean)
const label = role => role.name + ', version ' + role.version

// A workflow may bring in a second Tester. Distinguish copies even when their versions match.
function displayName (role, rows) {
  const same = rows.filter(r => r.name === role.name)
  if (same.length < 2) return role.name
  const peers = same.filter(r => Boolean(r.starter) === Boolean(role.starter))
  const suffix = peers.length > 1 ? ' ' + (peers.findIndex(r => r.id === role.id) + 1) : ''
  return role.name + (role.starter ? ' · Starter' : ' · Custom') + suffix
}

function defaultsHint (settings = {}) {
  const details = [settings.model, { ask: 'Ask', auto: 'Auto', full: 'Full access' }[settings.permission],
    settings.skills?.length ? settings.skills.join(', ') : null].filter(Boolean)
  return details.length ? 'Role defaults · ' + details.join(' · ') : ''
}

export function rolePicker ({ el, api }, project, initial, choose, purpose = '') {
  const select = el('select', { name: 'roleId', disabled: true }, el('option', {}, 'Loading roles…'))
  const hint = el('small', { role: 'status' })
  let list = []
  let selected = initial || ''
  const render = async () => {
    hint.textContent = ''
    try {
      const scopes = project ? [project, null] : [null]
      const groups = await Promise.all(scopes.map(scope => api(path(scope))))
      list = groups.flatMap(group => group.roles)
      select.replaceChildren(el('option', { value: '' }, purpose ? 'Use ' + purpose : 'No role'),
        ...groups.map(({ roles }, i) => el('optgroup', { label: scopes[i] ? 'Project' : 'Personal' },
          roles.map(role => el('option', { value: role.id },
            displayName(role, roles) + ', version ' + role.version + (project && !scopes[i] ? ' · Personal' : ''))))))
      const current = list.find(r => r.id === selected)?.settings ?? {}
      hint.textContent = defaultsHint(current)
      if (selected && !list.some(role => role.id === selected)) {
        select.append(el('option', { value: selected }, 'Unavailable role · choose another'))
        hint.textContent = 'This role is unavailable.'
      }
      select.value = selected
      select.disabled = false
      choose(current, true)
    } catch (error) {
      select.replaceChildren(el('option', {}, 'Roles unavailable'))
      hint.textContent = error.message
      hint.append(el('button', { type: 'button', class: 'plain', onclick: render }, 'Retry'))
    }
  }
  select.addEventListener('change', () => {
    selected = select.value
    const values = list.find(r => r.id === selected)?.settings ?? {}
    hint.textContent = defaultsHint(values)
    choose(values, false)
  })
  render()
  return { node: el('label', { class: 'role-picker' }, 'Agent role', select, hint), value: () => selected || undefined }
}

export function rolesPage ({ el, api }, project, projects) {
  const button = (text, onclick, style = 'plain') => el('button', { type: 'button', class: style, onclick }, text)
  const status = el('div', { role: 'status', 'aria-live': 'polite' }, 'Loading roles…')
  const list = el('div', { class: 'role-list', 'aria-label': 'Available roles' })
  const editor = el('div', { class: 'role-editor' })
  const area = el('section', { class: 'roles-page' })
  let scope = project
  let rows = []
  let busy = false
  let dirty = false
  const safely = async work => {
    if (busy) return
    busy = true
    area.setAttribute('aria-busy', 'true')
    status.textContent = 'Working…'
    try { status.textContent = await work() || '' } catch (e) { status.textContent = e.message }
    finally {
      busy = false
      area.removeAttribute('aria-busy')
    }
  }
  const leave = () => !busy && (!dirty || confirm('Discard your unsaved role changes?'))
  const scopeField = el('select', { 'aria-label': 'Role library' }, el('option', { value: '' }, 'Personal'),
    projects.map(p => el('option', { value: p.id }, p.name)))
  const scopeNote = el('p', { class: 'hint role-scope-note', hidden: true },
    'Computer Concierge is personal and edited in Account › Roles. ',
    button('Open Personal roles', () => {
      if (!leave()) return
      scope = ''
      scopeField.value = ''
      load()
    }))
  scopeField.value = scope || ''
  scopeField.addEventListener('change', () => {
    if (!leave()) { scopeField.value = scope || ''; return }
    scope = scopeField.value
    load()
  })
  function open (role, focus = false) {
    dirty = false
    status.textContent = ''
    const id = role?.id
    list.replaceChildren(...rows.map(r => {
      const item = button(displayName(r, rows), () => { if (leave()) open(r, true) })
      item.setAttribute('aria-pressed', String(r.id === id))
      item.append(el('small', {}, 'v' + r.version))
      return item
    }))
    const field = (title, control) => el('label', {}, title, control)
    const input = (value, placeholder, attrs) => el('input', { ...attrs, value: value ?? '', placeholder })
    const name = input(role?.name, 'Role name', { required: true, maxlength: 80 })
    const prompt = el('textarea', { rows: 9, maxlength: 12000, placeholder: 'Describe what this agent should do.' })
    prompt.value = role?.prompt ?? ''
    const model = input(role?.settings.model, 'Inherit', { maxlength: 100 })
    const mode = el('select', {}, ...[['', 'Inherit'], ['ask', 'Ask'], ['auto', 'Auto'], ['full', 'Full access']].map(([value, text]) => el('option', { value }, text)))
    mode.value = role?.settings.permission ?? ''
    const skills = input(role?.settings.skills?.join(', '), 'Comma-separated names')
    const history = el('div', { class: 'role-history' })
    const action = async (url, method, body, message) => {
      const saved = await api(url, { method, body })
      await refresh(method === 'DELETE' ? null : saved.id)
      return message
    }
    const date = r => (r.author || 'NightShift') + ' · ' + new Date(r.savedAt).toLocaleString()
    const url = '/api/roles/' + id
    const confirmAction = (message, run) => {
      const panel = el('div', { class: 'role-confirm', role: 'alert' }, el('p', {}, message),
        button('Confirm', run), button('Cancel', () => panel.remove()))
      history.replaceChildren(panel)
      panel.querySelector('button').focus()
    }
    const versions = button('Version history', () => safely(async () => {
      if (history.childElementCount) { history.replaceChildren(); return }
      const data = await api(url)
      history.replaceChildren(...data.history.map(r => el('details', {},
        el('summary', {}, 'Version ' + r.version + ' · ' + date(r)),
        el('strong', {}, r.name), el('p', {}, [r.settings.model, r.settings.permission, ...r.settings.skills ?? []].filter(Boolean).join(' · ')),
        el('pre', {}, r.prompt || 'Empty prompt'))))
      history.querySelector('summary')?.focus()
    }))
    const form = el('form', { class: 'role-form' },
      el('div', { class: 'role-heading' }, el('h3', {}, id ? label(role) : 'New role'), id && el('small', {}, date(role))),
      field('Name', name), field('System prompt', prompt),
      el('div', { class: 'role-fixed' }, el('b', {}, 'Always included · Read only'),
        el('div', { class: 'role-fixed-always' }, role?.fixed ?? rows[0]?.fixed),
        ...[['manager', 'Added when this role runs as a project manager'], ['reviewer', 'Added when this role runs a workflow review step']]
          .map(([when, title]) => el('div', { class: 'role-fixed-when', 'data-when': when },
            el('b', {}, title + ' · Read only'), (role?.fixedWhen ?? rows[0]?.fixedWhen)?.[when]))),
      el('div', { class: 'role-defaults' }, field('Model', model), field('Permission', mode), field('Skills', skills)),
      el('small', {}, 'The computer must allow the selected model, mode and skills. Changes apply to new launches.'),
      el('div', { class: 'actions' }, el('button', { type: 'submit' }, id ? 'Save changes' : 'Create role'),
        id && button('Duplicate', () => { if (leave()) open({ ...role, id: null, name: (role.name + ' copy').slice(0, 80), fixed: rows[0].fixed, fixedWhen: rows[0].fixedWhen }, true) }),
        role?.starter && id && button('Reset prompt', () => {
          confirmAction('Restore the original prompt? Previous versions will remain in history.', () =>
            safely(() => action(url + '/reset', 'POST', { version: role.version }, 'Original prompt restored.')))
        }),
        id && versions,
        id && !role.starter && button('Remove', () => {
          confirmAction('Remove ' + role.name + '? Previous tasks will keep their version.', () => safely(() => action(url, 'DELETE', undefined, 'Role removed.')))
        }, 'plain danger')),
      role?.starter && id && role.original !== role.prompt && el('details', {}, el('summary', {}, 'View current shipped prompt'), el('pre', {}, role.original)),
      history)
    if (id && !scope && projects.length) {
      const target = el('select', { 'aria-label': 'Destination project' }, projects.map(p => el('option', { value: p.id }, p.name)))
      form.append(el('div', { class: 'actions' }, target, button('Copy to project', () => {
        if (!leave()) return
        safely(async () => {
          await api('/api/roles', { method: 'POST', body: { sourceId: id, projectId: target.value, name: role.name } })
          return 'Copied to ' + projects.find(p => p.id === target.value).name + '. Your original stays personal.'
        })
      })))
    }
    form.addEventListener('input', event => {
      if ([name, prompt, model, mode, skills].includes(event.target)) { dirty = true; status.textContent = 'Unsaved changes' }
    })
    form.addEventListener('submit', event => {
      event.preventDefault()
      safely(() => action(id ? url : '/api/roles', id ? 'PUT' : 'POST', {
        version: role?.version, name: name.value, prompt: prompt.value, projectId: scope || undefined,
        settings: {
          model: model.value.trim() || undefined,
          permission: mode.value || undefined,
          skills: names(skills).length ? names(skills) : undefined
        }
      }, 'Saved ' + name.value + '.'))
    })
    editor.replaceChildren(form)
    if (focus) name.focus()
  }
  async function refresh (id) {
    rows = (await api(path(scope))).roles
    open(rows.find(r => r.id === id) || rows[0])
  }
  function load () {
    scopeNote.hidden = !scope
    editor.replaceChildren()
    list.replaceChildren()
    safely(() => refresh())
  }
  area.append(el('div', { class: 'role-heading' }, el('h2', {}, 'Roles'), scopeField,
    button('New role', () => { if (leave()) open(null, true) }), button('Reload', () => { if (leave()) load() })),
  scopeNote, status, el('div', { class: 'roles-grid' }, list, editor))
  load()
  return area
}
