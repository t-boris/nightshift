// Fragments keep object IDs out of HTTP logs. There is no implicit project, even
// when a different window last visited one. Only explicit top-level pages are global.
const pages = ['projects', 'tasks', 'items', 'flows', 'discovery', 'computers', 'account', 'usage', 'spending', 'inbox']
const facets = ['overview', 'cockpit', 'xray', 'qa', 'discussions', 'files', 'deployments', 'usage', 'agents', 'tasks', 'items', 'flows', 'discovery', 'settings']
const settings = ['general', 'repositories', 'computers', 'costs', 'roles', 'activity']
const endpoints = {
  task: 'tasks', item: 'items', run: 'runs', workflow: 'workflows', call: 'discoveries', conversation: 'tasks',
  notice: 'call-notices', xrayRun: 'xray/runs', cockpitBatch: 'cockpit/batches',
  discussionThread: 'discussions', qaRun: 'qa/runs', prototype: 'prototypes', environmentObservation: 'environment-observations'
}
const kinds = {
  tasks: 'task', items: 'item', discovery: 'call', computers: 'conversation', inbox: 'notice',
  xray: 'xrayRun', cockpit: 'cockpitBatch', discussions: 'discussionThread', qa: 'qaRun',
  files: 'prototype', deployments: 'environmentObservation'
}
const tools = {
  xray: { facet: 'xray', kind: 'xrayRun' },
  cockpit: { facet: 'cockpit', kind: 'cockpitBatch' },
  discussions: { facet: 'discussions', kind: 'discussionThread' },
  qa: { facet: 'qa', kind: 'qaRun' },
  files: { facet: 'files', kind: 'prototype' },
  deployments: { facet: 'deployments', kind: 'environmentObservation' }
}
const missing = () => { throw Object.assign(new Error('Not found'), { status: 404 }) }

export function parse (hash) {
  if (!hash) hash = '#/tasks'
  if (/^#task_[\w-]+$/.test(hash)) hash = '#/tasks/' + hash.slice(1)
  if (!hash.startsWith('#/')) return missing()
  const parts = hash.slice(2).split('/')
  if (parts.some(p => !/^[\w-]{1,160}$/.test(p))) return missing()
  const page = parts.shift()
  if (!pages.includes(page)) return missing()
  const route = { view: page === 'tasks' ? 'work' : page, project: '', facet: '', section: '', device: '', kind: '', id: '' }
  if (page === 'computers' && parts.includes('from-project')) {
    const marker = parts.indexOf('from-project')
    if (marker > 2 || marker === parts.length - 1) return missing()
    const previous = parse('#/projects/' + parts.splice(marker + 1).join('/'))
    parts.pop()
    route.origin = previous
  }
  if (page === 'projects' && parts.length) {
    route.project = parts.shift()
    const next = parts.shift() ?? 'overview'
    if (next === 'tools') {
      const toolName = parts.shift() ?? ''
      const toolDef = tools[toolName]
      if (!toolDef || parts.length !== 1) return missing()
      route.facet = toolDef.facet
      route.kind = toolDef.kind
      route.id = parts.shift()
      return route
    }
    route.facet = next
    if (!facets.includes(route.facet)) return missing()
    if (route.facet === 'settings') {
      route.section = parts.shift() ?? 'general'
      if (!settings.includes(route.section)) return missing()
    }
  }
  if (page === 'inbox' && !parts.length) return missing()
  if (page === 'computers') route.device = parts.shift() ?? ''
  const area = route.facet || page
  if (parts.length) {
    route.kind = area === 'flows' ? parts.shift() : kinds[area]
    if (area === 'flows' && !['workflow', 'run'].includes(route.kind)) return missing()
    if (!route.kind || parts.length !== 1) return missing()
    route.id = parts[0]
  }
  return route
}

export function address ({ view, project, facet, section, device, kind, id, origin }) {
  const path = project ? ['projects', project, facet ?? 'overview'] : [view === 'work' ? 'tasks' : view]
  if (section) path.push(section)
  if (device) path.push(device)
  if (id && (kind === 'workflow' || kind === 'run')) path.push(kind)
  if (id) path.push(id)
  if (view === 'computers' && origin?.project) path.push('from-project', address(origin).slice('#/projects/'.length))
  return '#/' + path.join('/')
}

export function objectLink (kind, id, project, device) {
  const area = kind === 'run' || kind === 'workflow' ? 'flows' : Object.keys(kinds).find(key => kinds[key] === kind)
  return address({ view: area, project, facet: area, device, kind, id })
}

// Resolve the object through its normal authenticated endpoint, even when it has
// fallen off a recent-items list. A valid ID cannot be displayed under a false parent.
export async function resolve (route, overview, api) {
  const { project, device, kind, id } = route
  if (project && !overview.projects.some(p => p.id === project)) return missing()
  if (device && !overview.devices.some(d => d.id === device && !d.revoked_at)) return missing()
  if (!kind) return route
  const detail = await api('/api/' + endpoints[kind] + '/' + id)
  if (kind === 'notice') return { ...route, detail }
  if (kind === 'conversation') {
    if (detail.computer.id !== device) return missing()
  } else {
    const parent = detail.projectId !== undefined ? detail.projectId
      : detail.project_id !== undefined ? detail.project_id
        : overview.repositories.find(r => r.id === detail.repository_id)?.project_id
    if ((project || ['workflow', 'call', 'run', 'xrayRun', 'cockpitBatch', 'discussionThread', 'qaRun', 'prototype', 'environmentObservation'].includes(kind)) && (parent || '') !== project) return missing()
  }
  return { ...route, detail }
}

export function session (storage, owner, project) {
  const prefix = 'nightshift.window.' + owner + '.' + project + '.'
  return {
    get (name) {
      try { return JSON.parse(storage.getItem(prefix + name)) } catch { return null }
    },
    put (name, value) {
      if (value == null) storage.removeItem(prefix + name)
      else storage.setItem(prefix + name, JSON.stringify(value))
    }
  }
}

// Titles are display hints only. Opening a tab always resolves the address again.
export function tabs (storage, owner) {
  const state = session(storage, owner, '')
  const list = () => state.get('tabs') ?? []
  const sameObject = (tab, kind, id, href) => (tab.id && id ? tab.kind === kind && tab.id === id : tab.href === href)
  return {
    list,
    open (route) {
      const { kind, id, detail } = route
      if (!detail || kind === 'notice') return
      const href = address(route)
      const title = {
        task: 'Task #' + detail.number, item: 'Item #' + detail.number, run: 'Run #' + detail.number,
        conversation: 'Chat #' + detail.number, call: 'Call', workflow: 'Workflow', xrayRun: 'X-Ray',
        cockpitBatch: 'Cockpit', discussionThread: 'Discussion', qaRun: 'QA', prototype: 'Prototype',
        environmentObservation: 'Environment'
      }[kind]
      const label = (detail.title || detail.scenarioName || detail.environmentName || detail.item || detail.name || detail.instruction
        || (detail.repositoryName && detail.resolvedSha ? `${detail.repositoryName} @ ${detail.resolvedSha.slice(0, 8)}` : '')
      ).split('\n')[0].slice(0, 60)
      const entry = { href, kind, id, title, label }
      const current = list()
      const index = current.findIndex(t => sameObject(t, kind, id, href))
      if (index < 0) current.push(entry)
      else current[index] = entry
      state.put('tabs', current.slice(-8))
    },
    close (target) {
      state.put('tabs', list().filter(t => typeof target === 'string'
        ? t.href !== target
        : !sameObject(t, target.kind, target.id, target.href ?? '')))
    }
  }
}
