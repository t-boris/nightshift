// X-Ray graph projection, PR view composition, expansion, viewport clipping, and aggregate links.
// Ported from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f:
//   MarkView/Resources/Editor/js/markview-architecture-views.js
//   MarkView/Resources/Editor/js/markview-architecture-elements.js
//   (MIT License, Copyright (c) 2026 Boris).
// Adapted behind an explicit projection instance instead of window.MVArchitecture.

const DEFAULT_ROLE_COLORS = {
  presentation: '#3E63DD',
  application: '#12A594',
  domain: '#30A46C',
  data: '#8E4EC6',
  integration: '#F76B15',
  infrastructure: '#6E7781',
  platform: '#D6409F',
  tooling: '#8C959F',
  tests: '#8B949E',
  other: '#6B7280'
}

export const BAND_ROLES = ['presentation', 'application', 'domain', 'data', 'other']
export const CROSS_ROLES = ['integration', 'infrastructure', 'platform', 'tooling', 'tests']
const BAND_PARTS_LIMIT = 18
const STRONGEST_LINKS = 2
const OVERVIEW_LIMIT = 18
const CODE_LIMITS = { band: 10, column: 6, opened: 48, loose: 12 }

export function createXRayProjection ({
  roleColor = DEFAULT_ROLE_COLORS,
  viewport = { width: () => 1200, height: () => 780 },
  palette = () => ({ ok: '#30A46C', warn: '#F76B15', bad: '#E5484D' })
} = {}) {
  const ui = {
    view: 'code',
    overlay: 'none',
    prTab: false,
    prFull: null,
    prView: null,
    onlyFlagged: false,
    selected: null,
    payload: null,
    expanded: { code: new Set(), logical: new Set(), modules: new Set(), pr: new Set() },
    drill: {},
    focus: {}
  }

  let viewIndexes = new WeakMap()
  const overviewWeights = new WeakMap()
  let overviewClipped = false

  function beginSnapshot () { viewIndexes = new WeakMap() }
  function isBook () { return ui.view === 'docs' }
  function isTransparent (node) { return Boolean(node && node.kind === 'root' && node.parent == null) }

  function currentView () {
    const snap = ui.payload?.snapshot
    if (!snap) return null
    if (ui.view === 'pr') return ui.prView
    const functional = ui.view === 'logical' && !ui.prTab && snap.views.find(v => v.id === 'functional')
    const stored = functional || snap.views.find(v => v.id === ui.view) || null
    const shown = stored && ui.prFull && ui.prFull.id === stored.id ? ui.prFull : stored
    return shown
  }

  function prDependencyEdges (prefix) {
    const pr = ui.payload?.pr
    return ((pr && pr.dependencies) || []).map(d => ({
      source: prefix + d.source,
      target: prefix + d.target,
      kind: d.change,
      weight: 1,
      label: d.change === 'added' ? 'new' : 'removed',
      evidence: d.evidence ?? null
    }))
  }

  function changeBase (snap) {
    const logical = snap.views.find(v => v.id === 'logical')
    const base = logical || snap.views.find(v => v.id === 'modules')
    if (!base) return null
    return { view: base, logical: Boolean(logical), prefix: logical ? 'l:f:' : 'm:' }
  }

  const parentFolder = path => path.split('/').slice(0, -1).join('/')
  const assignedComponent = (snap, path) => (snap.overrides || {})[path] || ((snap.assignments || {})[path] || {}).component || null

  function componentParent (snap, byId, path) {
    const comp = assignedComponent(snap, path)
    if (comp && byId.has('l:c:' + comp)) return 'l:c:' + comp
    return byId.has('l:') ? 'l:' : null
  }

  function folderParent (byId, path) {
    for (let folder = parentFolder(path); folder; folder = parentFolder(folder)) {
      if (byId.has('m:' + folder)) return 'm:' + folder
    }
    return byId.has('m:') ? 'm:' : null
  }

  function extraFileNode (id, parent, f) {
    return {
      id, parent, kind: 'file', name: f.path.split('/').pop(), path: f.path,
      loc: f.deleted ? f.deletions : f.additions, files: 1, removed: Boolean(f.deleted),
      summary: f.deleted ? 'Removed in this change' : 'New in this change'
    }
  }

  function changeExtras (snap, pr, base) {
    const byId = new Map(base.view.nodes.map(n => [n.id, n]))
    const extra = []
    for (const f of pr.files ?? []) {
      const id = base.prefix + f.path
      if (byId.has(id)) continue
      const parent = base.logical ? componentParent(snap, byId, f.path) : folderParent(byId, f.path)
      extra.push(extraFileNode(id, parent, f))
    }
    return extra
  }

  const parentNode = (node, byId) => (node?.parent != null ? byId.get(node.parent) : null)

  function keepWithAncestors (node, byId, keep) {
    for (let n = node; n && !keep.has(n.id); n = parentNode(n, byId)) keep.add(n.id)
  }

  function changedIds (pr, prefix) {
    const changed = new Set((pr.files ?? []).map(f => prefix + f.path))
    for (const d of pr.dependencies ?? []) changed.add(prefix + d.target)
    return changed
  }

  function buildPRView (snap, pr) {
    if (!snap || !pr) return null
    const base = changeBase(snap)
    if (!base) return null
    const prefix = base.prefix
    const byId = new Map(base.view.nodes.map(n => [n.id, n]))
    const keep = new Set()
    const changed = changedIds(pr, prefix)
    changed.forEach(id => keepWithAncestors(byId.get(id), byId, keep))
    const extra = changeExtras(snap, pr, base)
    extra.forEach(node => {
      keepWithAncestors(parentNode(node, byId), byId, keep)
      keep.add(node.id)
    })
    const kept = e => keep.has(e.source) && keep.has(e.target)
    const nodes = base.view.nodes.filter(n => keep.has(n.id)).concat(extra)
    const edges = base.view.edges.filter(e => kept(e) && changed.has(e.source) && changed.has(e.target))
      .concat(prDependencyEdges(prefix).filter(kept))
    return { id: 'pr', nodes, edges }
  }

  function buildFullPRView (snap, pr) {
    if (!snap) return null
    const base = changeBase(snap)
    if (!base) return null
    if (!pr) return base.view
    return { id: base.view.id, nodes: base.view.nodes.concat(changeExtras(snap, pr, base)), edges: base.view.edges }
  }

  function promotedWrappers (view, source) {
    const promoted = new Map()
    const onlyChild = new Map()
    view.nodes.forEach(n => {
      if (source.get(n.parent)?.kind === 'component') onlyChild.set(n.parent, onlyChild.has(n.parent) ? null : n)
    })
    onlyChild.forEach((child, parent) => {
      if (child?.kind === 'component') promoted.set(parent, child.id)
    })
    promoted.forEach((child, parent) => {
      let cur = child
      while (promoted.has(cur)) cur = promoted.get(cur)
      promoted.set(parent, cur)
    })
    return promoted
  }

  function liftedNode (n, source, promoted) {
    let parent = n.parent
    let role = n.role
    while (promoted.has(parent)) {
      const wrapper = source.get(parent)
      role = role || wrapper.role
      parent = wrapper.parent
    }
    return parent === n.parent ? n : Object.assign({}, n, { parent, role })
  }

  function indexView (view) {
    if (viewIndexes.has(view)) return viewIndexes.get(view)
    const source = new Map(view.nodes.map(n => [n.id, n]))
    const promoted = view.id === 'logical' ? promotedWrappers(view, source) : new Map()
    const byId = new Map()
    const children = new Map()
    view.nodes.forEach(n => {
      if (promoted.has(n.id)) return
      const node = liftedNode(n, source, promoted)
      const parent = node.parent
      byId.set(n.id, node)
      if (parent != null && source.has(parent)) {
        if (!children.has(parent)) children.set(parent, [])
        children.get(parent).push(n.id)
      }
    })
    const code = view.id === 'functional' && ui.payload?.snapshot?.views.find(v => v.id === 'code')
    const result = { byId, children, promoted, implementation: code ? indexView(code) : null }
    viewIndexes.set(view, result)
    return result
  }

  function representative (id, idx, expanded) {
    const path = []
    let cur = idx.byId.get(idx.promoted.get(id) || id)
    while (cur) { path.unshift(cur); cur = cur.parent != null ? idx.byId.get(cur.parent) : null }
    for (let i = 0; i < path.length; i++) {
      const n = path[i]
      if (isTransparent(n)) continue
      if (!expanded.has(n.id) || !(idx.children.get(n.id) || []).length) return n.id
    }
    return path.length ? path[path.length - 1].id : null
  }

  function drawnNodes (idx, expanded) {
    const drawn = []
    function visit (id) {
      const node = idx.byId.get(id)
      const kids = idx.children.get(id) || []
      if (isTransparent(node)) { kids.forEach(visit); return }
      drawn.push(node)
      if (expanded.has(id)) kids.forEach(visit)
    }
    idx.byId.forEach(n => { if (n.parent == null || !idx.byId.has(n.parent)) visit(n.id) })
    return drawn
  }

  function descendantsFiles (id, idx, out) {
    const kids = idx.children.get(id) || []
    const node = idx.byId.get(id)
    if (!kids.length || (node && (node.kind === 'file' || node.kind === 'doc'))) { out.push(id); return out }
    kids.forEach(k => descendantsFiles(k, idx, out))
    return out
  }

  function representedFiles (id, idx) {
    if (!idx.implementation) return descendantsFiles(id, idx, []).map(key => idx.byId.get(key))
    const code = idx.implementation.byId
    const files = new Set()
    const seen = new Set()
    const stack = [id]
    while (stack.length) {
      const key = stack.pop()
      if (seen.has(key)) continue
      seen.add(key)
      const item = idx.byId.get(key)
      for (const symbol of item?.implementations || []) {
        const file = code.get('code:f:' + code.get(symbol)?.path)
        if (file) files.add(file)
      }
      if (item?.reference) stack.push(item.reference)
      for (const child of idx.children.get(key) || []) stack.push(child)
    }
    return Array.from(files)
  }

  function stateKey () { return ui.prTab && ui.prFull ? 'prfull:' + ui.view : ui.view }

  function expandedSet (idx) {
    const key = stateKey()
    if (!ui.expanded[key]) ui.expanded[key] = new Set()
    const expanded = ui.expanded[key]
    if (expanded.size || ui.prTab || (ui.view !== 'code' && ui.view !== 'logical')) return expanded
    const open = new Set()
    idx.byId.forEach(n => {
      const kids = (idx.children.get(n.id) || []).length
      if (n.kind === 'layer' && kids && isTransparent(idx.byId.get(n.parent))) open.add(n.id)
      if (n.kind === 'externalGroup' && kids && kids <= BAND_PARTS_LIMIT) open.add(n.id)
    })
    return open
  }

  function hash (text) {
    let value = 0
    for (const ch of String(text ?? '')) value = (Math.imul(31, value) + ch.charCodeAt(0)) >>> 0
    return value
  }

  function architectureColor (node, idx) {
    if (ui.view !== 'code' && ui.view !== 'logical') return roleColor[node.role] || ''
    let layer = node
    while (layer && layer.kind !== 'layer' && !isTransparent(layer)) layer = idx.byId.get(layer.parent)
    const role = layer?.role || node.role || node.id
    const known = Object.hasOwn(roleColor, role) && roleColor[role]
    const tint = node.kind === 'layer' ? 0 : (hash(node.id) % 31) - 15
    if (known && /^#[0-9a-f]{6}$/i.test(known)) {
      return known.replace(/[0-9a-f]{2}/gi, hex =>
        Math.max(0, Math.min(255, parseInt(hex, 16) + tint)).toString(16).padStart(2, '0'))
    }
    return `hsl(${hash(role) % 360},62%,${60 + tint}%)`
  }

  function isSupport (id, idx) {
    for (let n = idx.byId.get(id); n; n = idx.byId.get(n.parent)) {
      if (n.role === 'tests' || n.role === 'docs' || n.kind === 'externalGroup') return true
    }
    return false
  }

  function summarizeLinks (edges, idx) {
    const pairs = new Map()
    edges.forEach(e => {
      if (e.kind === 'added' || e.kind === 'removed') return
      const key = [e.source, e.target].sort().join('↔')
      if (!pairs.has(key)) pairs.set(key, [])
      pairs.get(key).push(e)
    })
    const lines = Array.from(pairs.values(), both => {
      both.sort((a, b) => b.weight - a.weight)
      if (both.length > 1) { both[0].both = 1; both[1].reverse = true }
      both[0].links = both.reduce((sum, e) => sum + e.weight, 0)
      both[0].quiet = isSupport(both[0].source, idx) || isSupport(both[0].target, idx)
      return both[0]
    }).filter(e => !e.quiet).sort((a, b) => b.links - a.links)
    const linesOf = new Map()
    const weak = lines.filter(e => {
      const ranks = [e.source, e.target].map(id => {
        linesOf.set(id, (linesOf.get(id) || 0) + 1)
        return linesOf.get(id)
      })
      return Math.min(...ranks) > STRONGEST_LINKS
    })
    if (lines.length > linesOf.size) weak.forEach(e => { e.quiet = true })
  }

  function topLevel (node, idx) {
    let parent = idx.byId.get(node.parent)
    while (parent && !isTransparent(parent)) {
      node = parent
      parent = idx.byId.get(node.parent)
    }
    return node.id
  }

  function componentWeights (view, idx) {
    if (overviewWeights.has(view)) return overviewWeights.get(view)
    const roots = new Map()
    const weights = new Map()
    idx.byId.forEach(node => roots.set(node.id, topLevel(node, idx)))
    view.edges.forEach(edge => {
      const source = roots.get(edge.source)
      const target = roots.get(edge.target)
      if (!source || !target || source === target || isSupport(source, idx) || isSupport(target, idx) ||
          source === 'l:c:_other' || target === 'l:c:_other') return
      weights.set(source, (weights.get(source) || 0) + (edge.weight || 1))
      weights.set(target, (weights.get(target) || 0) + (edge.weight || 1))
    })
    overviewWeights.set(view, weights)
    return weights
  }

  function boundedCode (drawn, idx) {
    const ids = new Set(drawn.map(n => n.id))
    const drill = ui.drill[stateKey()]
    const wanted = new Set()
    for (const id of [ui.focus[stateKey()], ui.selected]) {
      for (let n = idx.byId.get(id); n; n = idx.byId.get(n.parent)) wanted.add(n.id)
    }
    const rank = (a, b) => (wanted.has(b.id) ? 1 : 0) - (wanted.has(a.id) ? 1 : 0) ||
      (b.files || 0) - (a.files || 0) || (b.loc || 0) - (a.loc || 0) || a.id.localeCompare(b.id)
    const children = new Map()
    drawn.forEach(n => {
      const parent = ids.has(n.parent) ? n.parent : null
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(n)
    })
    const limitOf = node => {
      if (node.id === drill || node.kind !== 'layer') return CODE_LIMITS.opened
      return CROSS_ROLES.includes(node.role) ? CODE_LIMITS.column : CODE_LIMITS.band
    }
    const kept = new Set()
    let clipped = false
    const keep = node => {
      kept.add(node.id)
      const kids = (children.get(node.id) || []).sort(rank)
      const limit = limitOf(node)
      if (kids.length > limit) clipped = true
      kids.slice(0, limit).forEach(keep)
    }
    const roots = (children.get(null) || []).sort(rank)
    const loose = roots.filter(n => !drill && n.kind !== 'layer' && n.kind !== 'externalGroup')
    if (loose.length > CODE_LIMITS.loose) clipped = true
    const dropped = new Set(loose.slice(CODE_LIMITS.loose).map(n => n.id))
    roots.filter(n => !dropped.has(n.id)).forEach(keep)
    overviewClipped = clipped
    return drawn.filter(n => kept.has(n.id))
  }

  function boundedNodes (drawn, view, idx) {
    const drill = ui.drill[stateKey()]
    if (drill && idx.byId.has(drill)) {
      const inside = new Set([drill])
      drawn = drawn.filter(n => {
        if (inside.has(n.parent)) inside.add(n.id)
        return inside.has(n.id)
      })
    }
    if (ui.view === 'code' && !ui.prTab) {
      if (!ui.onlyFlagged) return boundedCode(drawn, idx)
      overviewClipped = false
      return drawn
    }
    const modern = view.id === 'functional'
    const baseBudget = modern ? Math.max(24, Math.min(64, Math.floor(viewport.width() * viewport.height() / 26000))) : OVERVIEW_LIMIT
    const visible = new Set(drawn.map(n => n.id))
    const roots = drawn.filter(n => !visible.has(n.parent))
    const applications = !drill && roots.some(n => n.id.startsWith('behavior:app:'))
    const budget = applications ? baseBudget + roots.length : baseBudget
    overviewClipped = !ui.prTab && !ui.onlyFlagged && ui.view === 'logical' && drawn.length > budget
    if (!overviewClipped) return drawn
    const kept = new Set()
    const scope = ui.focus[stateKey()]
    const focus = visible.has(scope) ? scope : null
    const focusPath = (id, limit) => {
      const chain = []
      for (let n = idx.byId.get(id); n; n = idx.byId.get(n.parent)) {
        if (visible.has(n.id)) chain.push(n.id)
      }
      if (limit != null && kept.size + chain.filter(c => !kept.has(c)).length > limit) return
      for (const cid of chain) kept.add(cid)
    }
    focusPath(focus)
    focusPath(ui.selected)
    const add = (nodes, limit) => {
      for (const node of nodes) {
        if (kept.size >= limit) break
        kept.add(node.id)
      }
    }
    const children = new Map()
    for (const node of drawn) {
      if (!children.has(node.parent)) children.set(node.parent, [])
      children.get(node.parent).push(node)
    }
    const rankChild = (a, b) => {
      const ac = (idx.children.get(a.id) || []).length
      const bc = (idx.children.get(b.id) || []).length
      return (b.files || 0) - (a.files || 0) || bc - ac || a.id.localeCompare(b.id)
    }
    for (const group of children.values()) group.sort(rankChild)
    if (focus) add(children.get(focus) || [], budget)

    if (ui.view === 'logical') {
      const weights = componentWeights(view, idx)
      roots.sort((a, b) => (weights.get(b.id) || 0) - (weights.get(a.id) || 0) ||
        (b.files || 0) - (a.files || 0) ||
        (idx.children.get(b.id) || []).length - (idx.children.get(a.id) || []).length ||
        a.id.localeCompare(b.id))
      add(roots.filter(n => n.id === 'l:c:_other'), budget)
      const maxRoots = modern && !drill && !applications && roots.length > 10
        ? Math.min(12, Math.max(4, Math.floor(budget / 3)))
        : Math.min(roots.length, Math.max(1, budget - (focus ? 8 : 0)))
      add(roots, Math.min(kept.size + maxRoots, budget))
    } else {
      add(roots, Math.min(Math.floor(budget / 2), budget - (focus ? 8 : 0)))
    }

    const opened = ui.expanded[stateKey()] ?? new Set()
    const openLimit = Math.min(budget, Math.max(kept.size, Math.floor(budget * 0.75)))
    for (const id of opened) {
      if (kept.size >= openLimit) break
      if (visible.has(id)) focusPath(id, openLimit)
    }
    const containers = Array.from(kept).filter(id => (children.get(id) || []).length)
    let round = 0
    let progressed = true
    while (kept.size < budget && progressed) {
      progressed = false
      for (const id of containers) {
        if (kept.size >= budget) break
        const list = children.get(id) || []
        if (round < list.length) {
          kept.add(list[round].id)
          progressed = true
        }
      }
      round++
    }
    add(roots, budget)
    return drawn.filter(n => kept.has(n.id))
  }

  /** Build aggregate and expandable cited edges between currently drawn nodes. */
  function edgeElements (view, scene) {
    const agg = new Map()
    for (const e of view.edges ?? []) {
      const s = representative(e.source, scene.idx, scene.expanded)
      const t = representative(e.target, scene.idx, scene.expanded)
      if (!s || !t || s === t || !scene.drawnIds.has(s) || !scene.drawnIds.has(t)) continue
      if (e.kind === 'related') continue
      const key = s + '→' + t + (e.kind === 'added' || e.kind === 'removed' ? '|' + e.kind : '')
      const cur = agg.get(key)
      if (cur) {
        cur.weight += e.weight || 1
        if (!cur.label && e.label) cur.label = e.label
        if (e.evidence) cur.citations.push({ source: e.source, target: e.target, kind: e.kind, label: e.label, rule: e.rule, evidence: e.evidence })
      } else {
        agg.set(key, {
          id: 'e:' + key,
          source: s,
          target: t,
          weight: e.weight || 1,
          label: e.label || '',
          kind: e.kind,
          citations: e.evidence ? [{ source: e.source, target: e.target, kind: e.kind, label: e.label, rule: e.rule, evidence: e.evidence }] : []
        })
      }
    }
    if (ui.view === 'logical' || ui.view === 'code') summarizeLinks(Array.from(agg.values()), scene.idx)
    const parents = new Map(scene.drawn.map(n => [n.id, n.parent]))
    const within = (node, box) => {
      for (let p = parents.get(node), seen = 0; p && seen < 100; p = parents.get(p), seen++) if (p === box) return true
      return false
    }
    agg.forEach((e, key) => { if (within(e.source, e.target) || within(e.target, e.source)) agg.delete(key) })
    return Array.from(agg.values(), e => ({ group: 'edges', data: e, classes: [e.quiet ? 'quiet' : '', e.reverse ? 'reverse' : ''].filter(Boolean).join(' ') }))
  }

  function buildElements () {
    const view = currentView()
    if (!view) { overviewClipped = false; return [] }
    const idx = indexView(view)
    const expanded = expandedSet(idx)
    const drawn = boundedNodes(drawnNodes(idx, expanded), view, idx)
    const drawnIds = new Set(drawn.map(n => n.id))
    const scene = { idx, expanded, drawn, drawnIds, colors: palette() }

    const elements = drawn.map(node => {
      const kids = idx.children.get(node.id) || []
      const isBox = expanded.has(node.id) && kids.some(id => drawnIds.has(id))
      const parent = node.parent != null && drawnIds.has(node.parent) && expanded.has(node.parent) ? node.parent : undefined
      return {
        group: 'nodes',
        data: {
          id: node.id,
          parent,
          label: node.name || node.id,
          kind: node.kind,
          role: node.role || '',
          path: node.path || null,
          blobId: node.blobId || null,
          files: node.files || 0,
          loc: node.loc || 0,
          line: node.line || null,
          endLine: node.endLine || null,
          fill: architectureColor(node, idx),
          expandable: kids.length && !isBox ? 1 : 0,
          childCount: kids.length
        },
        classes: [node.kind, isBox ? 'box' : 'leaf', kids.length && !isBox ? 'expandable' : ''].filter(Boolean).join(' ')
      }
    })
    for (const edge of edgeElements(view, scene)) elements.push(edge)
    return elements
  }

  return {
    ui,
    beginSnapshot,
    buildPRView,
    buildFullPRView,
    currentView,
    indexView,
    representative,
    drawnNodes,
    representedFiles,
    expandedSet,
    buildElements,
    stateKey,
    isBook,
    isTransparent,
    get overviewClipped () { return overviewClipped }
  }
}
