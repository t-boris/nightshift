// Project X-Ray, PR Impact, Audit and Review workspace (F49, F06/F23).
// Renders personal settings, exact SHA resolution, eligible own/lent Macs, personal & shared run history,
// Code / Structure / PR Impact / Audit / Review views powered by web/xray-projections.js,
// verified source evidence inspection, cited findings, and revision-pinned review marks.
import { icon } from './icons.js'
import { createXRayProjection } from './xray-projections.js'

let ui = null
const projection = createXRayProjection()

const state = {
  projectId: '',
  workspace: null,
  loading: false,
  error: '',
  notice: '',
  // Active form controls (seeded from viewer's personal xray_preference)
  repoId: '',
  deviceId: '',
  selectorKind: 'branch',
  selectorValue: '',
  taskId: '',
  workItemId: '',
  baseSha: '',
  headSha: '',
  selection: null,
  resolving: false,
  running: false,
  preparing: false,
  // Active view & filters
  tab: 'code', // 'code' | 'structure' | 'pr_impact' | 'audit' | 'review'
  selectedRunId: '',
  runDetail: null,
  runLoading: false,
  showLog: false,
  search: '',
  kindFilter: 'all',
  unresolvedOnly: false,
  auditSeverity: 'all',
  expandedEdgeId: '',
  // Evidence inspector
  evidence: null,
  evidenceLoading: false,
  evidenceError: '',
  // Review marks / findings local state
  reviewMarks: {},
  findingOpen: false,
  findingBusy: false,
  // Pending deep-link preset (e.g. from Task -> Open PR Impact / Review)
  pendingPreset: null
}

const shortSha = sha => sha ? String(sha).slice(0, 12) : '—'

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: '', workspace: null, loading: false, error: '', notice: '',
    repoId: '', deviceId: '', selectorKind: 'branch', selectorValue: '', taskId: '', workItemId: '',
    baseSha: '', headSha: '', selection: null, resolving: false, running: false, preparing: false,
    tab: 'code', selectedRunId: '', runDetail: null, runLoading: false, showLog: false,
    search: '', kindFilter: 'all', unresolvedOnly: false, auditSeverity: 'all', expandedEdgeId: '',
    evidence: null, evidenceLoading: false, evidenceError: '', reviewMarks: {}, findingOpen: false, findingBusy: false
  })
}

/** Pre-select a task/PR or tab before navigating to the project's X-Ray facet. */
export function openForContext ({ tab = 'code', repoId = '', selectorKind = '', selectorValue = '', taskId = '', workItemId = '', baseSha = '', headSha = '' } = {}) {
  state.pendingPreset = { tab, repoId, selectorKind, selectorValue, taskId, workItemId, baseSha, headSha }
}

function applyRevisionForRepo (ws, repoId) {
  const saved = ws?.preferences?.revisionByRepo?.[repoId]
  const repo = ws?.repositories?.find(r => r.id === repoId)
  if (saved) {
    state.selectorKind = saved.selectorKind || 'branch'
    state.selectorValue = saved.selectorValue ?? repo?.defaultBranch ?? 'main'
  } else {
    state.selectorKind = 'branch'
    state.selectorValue = repo?.defaultBranch ?? 'main'
  }
  state.selection = null
}

export function shouldRefresh () {
  if (state.preparing || state.running) return true
  const ws = state.workspace
  if (!ws) return false
  if ((ws.runs ?? []).some(r => r.status === 'queued' || r.status === 'running')) return true
  if ((ws.ownPrepareRequests ?? []).some(r => r.status === 'pending')) return true
  if ((ws.prepareRequests ?? []).some(r => r.status === 'pending' || r.status === 'queued')) return true
  return false
}

export async function load (projectId, { routeRun = null, force = false } = {}) {
  if (!projectId) return null
  if (state.projectId !== projectId) reset()
  state.projectId = projectId
  if (!force && state.workspace && state.workspace.projectId === projectId && !routeRun) {
    return state.workspace
  }
  state.loading = !state.workspace
  state.error = ''
  try {
    const ws = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/xray`)
    if (state.projectId !== projectId) return null
    const firstLoad = !state.workspace
    state.workspace = ws
    if (firstLoad) {
      state.repoId = ws.preferences?.projectRepositoryId || ws.repositories?.[0]?.id || ''
      state.deviceId = ws.preferences?.deviceId || ws.computers?.[0]?.id || ''
      state.tab = ws.preferences?.defaultView || 'code'
      applyRevisionForRepo(ws, state.repoId)
      if (ws.preferences?.filters) {
        state.search = ws.preferences.filters.search ?? ''
        state.kindFilter = ws.preferences.filters.kindFilter ?? 'all'
        state.unresolvedOnly = Boolean(ws.preferences.filters.unresolvedOnly)
      }
    }
    if (state.pendingPreset) {
      const p = state.pendingPreset
      state.pendingPreset = null
      if (p.tab) state.tab = p.tab
      if (p.repoId && ws.repositories.some(r => r.id === p.repoId)) state.repoId = p.repoId
      if (p.selectorKind) state.selectorKind = p.selectorKind
      if (p.selectorValue) state.selectorValue = p.selectorValue
      if (p.taskId) state.taskId = p.taskId
      if (p.workItemId) state.workItemId = p.workItemId
      if (p.baseSha) state.baseSha = p.baseSha
      if (p.headSha) state.headSha = p.headSha
      state.selection = null
    }
    if (routeRun?.id) {
      state.selectedRunId = routeRun.id
      state.runDetail = routeRun
      if (routeRun.kind === 'pr_impact' && state.tab === 'code') state.tab = 'pr_impact'
    } else if (!state.selectedRunId && ws.runs?.length) {
      state.selectedRunId = ws.runs[0].id
      await fetchRunDetail(ws.runs[0].id)
    } else if (state.selectedRunId) {
      const known = [...(ws.runs ?? []), ...(ws.sharedRuns ?? [])].find(r => r.id === state.selectedRunId)
      if (known && (!state.runDetail || state.runDetail.id !== known.id || state.runDetail.status !== known.status)) {
        await fetchRunDetail(known.id)
      }
    }
    state.loading = false
    if (state.notice.startsWith('Queued repository clone')) {
      const pendingOwn = (ws.ownPrepareRequests ?? []).some(r =>
        r.deviceId === state.deviceId && r.projectRepositoryId === state.repoId && r.status === 'pending')
      if (!pendingOwn) state.notice = ''
    }
    return ws
  } catch (err) {
    state.loading = false
    state.error = err.message || 'Could not load X-Ray workspace.'
    return null
  }
}

async function fetchRunDetail (runId) {
  if (!runId) { state.runDetail = null; return null }
  state.runLoading = true
  try {
    const detail = await ui.api(`/api/xray/runs/${encodeURIComponent(runId)}`)
    if (state.selectedRunId === runId) {
      state.runDetail = detail
      state.evidence = null
      state.evidenceError = ''
    }
    return detail
  } catch (err) {
    state.error = err.message
    return null
  } finally {
    state.runLoading = false
  }
}

async function persistPreferences () {
  if (!state.projectId) return
  const revisionByRepo = state.repoId
    ? { [state.repoId]: { selectorKind: state.selectorKind, selectorValue: state.selectorValue } }
    : undefined
  await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/preferences`, {
    method: 'PUT',
    body: {
      ...(state.repoId ? { projectRepositoryId: state.repoId } : {}),
      ...(state.deviceId ? { deviceId: state.deviceId } : {}),
      defaultView: state.tab,
      ...(revisionByRepo ? { revisionByRepo } : {}),
      filters: { search: state.search, kindFilter: state.kindFilter, unresolvedOnly: state.unresolvedOnly }
    }
  }).catch(() => {})
}

function selectedComputer (ws) {
  return ws?.computers?.find(c => c.id === state.deviceId) ?? null
}

function eligibleComputersForRepo (ws, repoId) {
  return (ws?.computers ?? []).filter(c => c.own || Boolean(c.grantsByRepo?.[repoId]))
}

async function resolveNow (redraw) {
  if (!state.repoId || !state.deviceId) {
    state.error = 'Choose a bound repository and an eligible computer first.'
    return redraw()
  }
  state.resolving = true
  state.error = ''
  state.notice = ''
  redraw()
  try {
    const sel = await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/resolve`, {
      method: 'POST',
      body: {
        projectRepositoryId: state.repoId,
        deviceId: state.deviceId,
        selectorKind: state.selectorKind,
        selectorValue: state.selectorValue,
        ...(state.taskId ? { taskId: state.taskId } : {}),
        ...(state.workItemId ? { workItemId: state.workItemId } : {}),
        ...(state.baseSha ? { baseSha: state.baseSha } : {}),
        ...(state.headSha ? { headSha: state.headSha } : {})
      }
    })
    state.selection = sel
    state.notice = `Resolved ${sel.selectorKind} "${sel.selectorValue}" → ${shortSha(sel.resolvedSha)}`
    await persistPreferences()
  } catch (err) {
    state.selection = null
    state.error = err.message
  } finally {
    state.resolving = false
    redraw()
  }
}

async function runStaticAnalysis (kind, redraw) {
  state.running = true
  state.error = ''
  state.notice = ''
  redraw()
  try {
    if (!state.selection || state.selection.projectRepositoryId !== state.repoId || state.selection.device?.id !== state.deviceId) {
      await resolveNow(redraw)
    }
    if (!state.selection) return
    const sel = state.selection
    const effectiveKind = kind || (state.tab === 'pr_impact' || sel.selectorKind === 'pr' ? 'pr_impact' : state.tab === 'audit' ? 'audit' : 'static_map')
    const created = await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/runs`, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        projectRepositoryId: sel.projectRepositoryId,
        deviceId: sel.device.id,
        selection: sel.selectionId,
        kind: effectiveKind,
        selectorKind: sel.selectorKind,
        selectorValue: sel.selectorValue,
        resolvedSha: sel.resolvedSha,
        ...(sel.baseSha ? { baseSha: sel.baseSha } : {}),
        ...(sel.headSha ? { headSha: sel.headSha } : {}),
        ...(sel.prNumber ? { prNumber: sel.prNumber } : {}),
        ...(sel.prUrl ? { prUrl: sel.prUrl } : {}),
        ...(state.taskId ? { taskId: state.taskId } : {}),
        ...(state.workItemId ? { workItemId: state.workItemId } : {})
      }
    })
    state.selectedRunId = created.id
    state.notice = `Started static ${effectiveKind} (${shortSha(created.resolvedSha)}) · 0 model tokens`
    await load(state.projectId, { force: true })
    await fetchRunDetail(created.id)
  } catch (err) {
    state.error = err.message
  } finally {
    state.running = false
    redraw()
  }
}

async function requestPrepareCopy (redraw) {
  if (!state.repoId || !state.deviceId) return
  state.preparing = true
  state.error = ''
  state.notice = ''
  redraw()
  try {
    const res = await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/prepare-requests`, {
      method: 'POST',
      body: {
        projectRepositoryId: state.repoId,
        deviceId: state.deviceId,
        selectorKind: state.selectorKind,
        selectorValue: state.selectorValue,
        resolvedSha: state.selection?.resolvedSha || '',
        mode: state.tab
      }
    })
    state.notice = res.ownDevice
      ? 'Queued repository clone on your computer. Your X-Ray selection is preserved.'
      : `Sent single-repository preparation request to ${res.ownerName || 'the computer owner'}. Your selection is preserved.`
    await load(state.projectId, { force: true })
  } catch (err) {
    state.error = err.message
  } finally {
    state.preparing = false
    redraw()
  }
}

async function openEvidence (runId, { path, line, endLine, symbol, rule }, redraw) {
  if (!runId || !path) return
  state.evidenceLoading = true
  state.evidenceError = ''
  redraw()
  try {
    const q = new URLSearchParams({ path, line: String(line || 1), endLine: String(endLine || line || 1) })
    const ev = await ui.api(`/api/xray/runs/${encodeURIComponent(runId)}/evidence?${q}`)
    state.evidence = { ...ev, symbol: symbol || '', rule: rule || '' }
  } catch (err) {
    state.evidence = null
    state.evidenceError = err.message
  } finally {
    state.evidenceLoading = false
    redraw()
  }
}

// ---------------------------------------------------------------------------
// View Renderers
// ---------------------------------------------------------------------------

function chip (text, tone = '') {
  return ui.el('span', { class: `ws-chip ${tone}`.trim() }, text)
}

function statusTone (status) {
  return { succeeded: 'ok', running: 'run', queued: 'wait', blocked: 'bad', failed: 'bad', cancelled: '' }[status] ?? ''
}

function controlsBar (ws, redraw) {
  const { el } = ui
  const repos = ws.repositories ?? []
  const eligible = eligibleComputersForRepo(ws, state.repoId)
  if (state.repoId && !repos.some(r => r.id === state.repoId)) state.repoId = repos[0]?.id ?? ''
  if (state.deviceId && !eligible.some(c => c.id === state.deviceId)) state.deviceId = eligible[0]?.id ?? ''
  const comp = eligible.find(c => c.id === state.deviceId) ?? null
  const copy = comp?.copiesByRepo?.[state.repoId] ?? null
  const grant = comp && !comp.own ? comp.grantsByRepo?.[state.repoId] : null

  const repoSelect = el('select', { 'aria-label': 'X-Ray repository', 'data-focus': 'xr-repo' },
    repos.length
      ? repos.map(r => el('option', { value: r.id, selected: r.id === state.repoId || null }, `${r.name}${r.slug ? ` (${r.slug})` : ''}`))
      : [el('option', { value: '' }, 'No bound repository')])
  repoSelect.value = state.repoId
  repoSelect.addEventListener('change', () => {
    state.repoId = repoSelect.value
    applyRevisionForRepo(ws, state.repoId)
    persistPreferences()
    redraw()
  })

  const kindSelect = el('select', { 'aria-label': 'Revision selector type', 'data-focus': 'xr-sel-kind' },
    [['branch', 'Branch'], ['pr', 'Pull Request'], ['commit', 'Commit SHA']].map(([v, label]) =>
      el('option', { value: v, selected: state.selectorKind === v || null }, label)))
  kindSelect.value = state.selectorKind
  kindSelect.addEventListener('change', () => {
    state.selectorKind = kindSelect.value
    state.selection = null
    redraw()
  })

  const valInput = el('input', {
    value: state.selectorValue,
    placeholder: state.selectorKind === 'commit' ? 'Full 40-char SHA' : state.selectorKind === 'pr' ? '#12 or PR URL' : 'main',
    'aria-label': 'Revision selector value',
    'data-keep': `xr-sel-${state.projectId}`
  })
  valInput.addEventListener('input', () => { state.selectorValue = valInput.value; state.selection = null })

  const compSelect = el('select', { 'aria-label': 'Analysis computer', 'data-focus': 'xr-device' },
    eligible.length
      ? eligible.map(c => {
          const cCopy = c.copiesByRepo?.[state.repoId]
          const cGrant = !c.own ? c.grantsByRepo?.[state.repoId] : null
          const label = `${c.name}${c.own ? ' (mine)' : ` (lent by ${c.ownerName}, v${cGrant?.version ?? 1})`}${c.online ? '' : ' · offline'}${cCopy ? '' : ' · copy missing'}`
          return el('option', { value: c.id, selected: c.id === state.deviceId || null }, label)
        })
      : [el('option', { value: '' }, 'No eligible Mac')])
  compSelect.value = state.deviceId
  compSelect.addEventListener('change', () => {
    state.deviceId = compSelect.value
    state.selection = null
    persistPreferences()
    redraw()
  })

  const missingCopy = Boolean(comp && state.repoId && !copy)
  const ownPrep = comp?.own && missingCopy
    ? (ws.ownPrepareRequests ?? []).find(r => r.deviceId === comp.id && r.projectRepositoryId === state.repoId) ?? null
    : null
  const ownPrepPending = ownPrep?.status === 'pending'
  const ownPrepFailed = ownPrep?.status === 'failed'
  const sel = state.selection

  return el('section', { class: 'ws-card xr-controls', 'aria-label': 'X-Ray settings and revision' },
    el('div', { class: 'ws-row wrap' },
      el('h2', {}, icon('compass', 15), ' Code X-Ray'),
      chip('Static · 0 model tokens', 'ok'),
      el('small', { class: 'hint' }, `${ws.analyzer.name} v${ws.analyzer.version} · schema v${ws.analyzer.schemaVersion}`),
      el('span', { class: 'grow' }),
      el('button', {
        type: 'button', class: 'plain', disabled: state.resolving || !state.repoId || !state.deviceId,
        onclick: () => resolveNow(redraw)
      }, icon('search', 13), state.resolving ? ' Resolving…' : ' Resolve SHA'),
      missingCopy
        ? el('button', {
            type: 'button', disabled: state.preparing || ownPrepPending,
            onclick: () => requestPrepareCopy(redraw)
          }, icon('folder', 13), comp.own
            ? (ownPrepPending ? ' Preparing…' : ' Prepare on this computer')
            : ` Request prepare from ${comp.ownerName}`)
        : el('button', {
            type: 'button', disabled: state.running || !state.repoId || !state.deviceId,
            onclick: () => runStaticAnalysis(null, redraw)
          }, icon('play', 13), state.running ? ' Starting…' : ' Run static analysis')),
    el('div', { class: 'xr-control-grid' },
      el('label', {}, 'Repository', repoSelect),
      el('label', {}, 'Selector', el('div', { class: 'xr-sel-pair' }, kindSelect, valInput)),
      el('label', {}, 'Computer (own or granted)', compSelect)),
    comp && el('div', { class: 'xr-meta-strip' },
      el('span', {}, 'Mac owner: ', el('strong', {}, comp.ownerName)),
      el('span', {}, ' · Copy: ', el('code', {}, copy ? copy.copyLabel : ownPrepPending ? 'Preparing…' : 'Not prepared')),
      grant && el('span', {}, ' · ', chip(`Grant v${grant.version} · ${grant.capability}`, 'run')),
      !comp.online && el('span', {}, ' · ', chip('Offline', 'bad')),
      sel && el('span', {}, ' · Resolved SHA: ', el('code', { title: sel.resolvedSha }, shortSha(sel.resolvedSha))),
      sel?.baseSha && el('span', {}, ' · Base: ', el('code', { title: sel.baseSha }, shortSha(sel.baseSha)))),
    ownPrepFailed && el('p', { class: 'error', role: 'alert' }, `Prepare failed on ${comp.name}: ${ownPrep.error || 'Could not clone repository.'}`),
    ownPrepPending && !state.notice && el('p', { class: 'note', role: 'status' }, `Preparing repository on ${comp.name}… Your X-Ray selection is preserved.`),
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && !ownPrepFailed && el('p', { class: 'note', role: 'status' }, state.notice))
}

function viewTabs (redraw) {
  const { el } = ui
  const tabs = [
    ['code', 'code', 'Code'],
    ['structure', 'folder', 'Structure'],
    ['pr_impact', 'git-pull-request', 'PR Impact'],
    ['audit', 'shield', 'Audit'],
    ['review', 'file-text', 'Review']
  ]
  return el('div', { class: 'ws-tabs xr-view-tabs', role: 'tablist', 'aria-label': 'X-Ray views' },
    tabs.map(([id, iconName, label]) => el('button', {
      type: 'button', role: 'tab', class: 'plain', 'aria-selected': String(state.tab === id),
      'data-focus': `xr-tab-${id}`,
      onclick: () => {
        state.tab = id
        persistPreferences()
        redraw()
      }
    }, icon(iconName, 14), ` ${label}`)))
}

function filterBar (redraw) {
  const { el } = ui
  const searchInput = el('input', {
    type: 'search', value: state.search, placeholder: 'Filter files, components, symbols, rules…',
    'aria-label': 'Filter X-Ray results', 'data-keep': `xr-search-${state.projectId}`
  })
  searchInput.addEventListener('input', () => { state.search = searchInput.value; redraw() })
  const kindSel = el('select', { 'aria-label': 'Relation filter' },
    [['all', 'All relations'], ['imports', 'Imports'], ['calls', 'Calls'], ['references', 'References'], ['contracts', 'API contracts'], ['build_contract', 'Build/deploy']].map(([v, l]) =>
      el('option', { value: v, selected: state.kindFilter === v || null }, l)))
  kindSel.value = state.kindFilter
  kindSel.addEventListener('change', () => { state.kindFilter = kindSel.value; persistPreferences(); redraw() })

  const unresChk = el('input', { type: 'checkbox', checked: state.unresolvedOnly || null })
  unresChk.addEventListener('change', () => { state.unresolvedOnly = unresChk.checked; persistPreferences(); redraw() })

  return el('div', { class: 'xr-filter-bar' },
    searchInput,
    (state.tab === 'code' || state.tab === 'structure') && kindSel,
    (state.tab === 'code' || state.tab === 'structure') && el('label', { class: 'check' }, unresChk, ' Unresolved only'))
}

function runHistoryPane (ws, redraw) {
  const { el, act } = ui
  const myRuns = ws.runs ?? []
  const shared = ws.sharedRuns ?? []

  const rowItem = (r, isShared = false) => {
    const selected = r.id === state.selectedRunId
    return el('li', { class: `xr-run-item${selected ? ' selected' : ''}` },
      el('button', {
        type: 'button', class: 'plain xr-run-btn',
        onclick: async () => {
          state.selectedRunId = r.id
          await fetchRunDetail(r.id)
          redraw()
        }
      },
      el('div', { class: 'ws-row' },
        chip(r.status, statusTone(r.status)),
        el('strong', {}, r.repositoryName),
        el('code', { title: r.resolvedSha }, shortSha(r.resolvedSha)),
        r.stale && chip('stale', 'wait')),
      el('small', { class: 'block' },
        `${r.kind} · Initiator: ${r.initiatorName} · Mac: ${r.deviceName} (${r.deviceOwnerName})${r.copyLabel ? ` · ${r.copyLabel}` : ''}`),
      el('small', { class: 'block' },
        `0 tokens · ${r.analyzer?.version ?? '1.0.0'} · ${new Date(r.createdAt).toLocaleTimeString()}${isShared ? ' · shared' : ''}`),
      r.statusReason && el('small', { class: 'block xr-reason' }, r.statusReason)),
      el('div', { class: 'xr-run-actions' },
        ['queued', 'running'].includes(r.status) && el('button', {
          type: 'button', class: 'ib stop', title: 'Stop run', 'aria-label': 'Stop X-Ray run',
          onclick: () => act(async () => {
            await ui.api(`/api/xray/runs/${encodeURIComponent(r.id)}/cancel`, { method: 'POST' })
            await load(state.projectId, { force: true })
          })
        }, icon('square', 13)),
        r.own && r.status === 'succeeded' && el('button', {
          type: 'button', class: `ib${r.sharedWithProject ? ' on' : ''}`,
          title: r.sharedWithProject ? 'Unshare from project' : 'Share map with project members who have source access',
          'aria-label': r.sharedWithProject ? 'Unshare map' : 'Share map with project',
          onclick: () => act(async () => {
            await ui.api(`/api/xray/runs/${encodeURIComponent(r.id)}/share`, { method: 'POST', body: { shared: !r.sharedWithProject } })
            await load(state.projectId, { force: true })
            if (state.selectedRunId === r.id) await fetchRunDetail(r.id)
          })
        }, icon('share', 13))))
  }

  return el('aside', { class: 'ws-card xr-history', 'aria-label': 'Personal X-Ray history' },
    el('h3', {}, 'My runs ', el('small', { class: 'hint' }, `(${myRuns.length})`)),
    myRuns.length
      ? el('ul', { class: 'xr-run-list' }, myRuns.map(r => rowItem(r, false)))
      : el('p', { class: 'hint' }, 'No personal analysis runs yet. Select a repository, revision and Mac, then run static analysis.'),
    shared.length > 0 && el('div', { class: 'xr-shared-section' },
      el('h3', {}, 'Shared project maps ', el('small', { class: 'hint' }, `(${shared.length})`)),
      el('ul', { class: 'xr-run-list' }, shared.map(r => rowItem(r, true)))))
}

function renderCodeOrStructureView (run, redraw) {
  const { el } = ui
  const snap = run?.result
  if (!snap) {
    return el('div', { class: 'ws-card' },
      run?.statusReason
        ? el('p', { class: 'error', role: 'alert' }, run.statusReason)
        : el('p', { class: 'hint' }, run ? `Run status: ${run.status}. Waiting for static analysis results…` : 'Select or start a static X-Ray run to inspect the map.'))
  }

  const isStructure = state.tab === 'structure'
  projection.ui.view = isStructure ? 'modules' : 'code'
  projection.ui.payload = { snapshot: snap, pr: snap.prImpact ?? null }
  projection.beginSnapshot()
  const elements = projection.buildElements()
  const nodes = elements.filter(e => e.group === 'nodes').map(e => e.data)
  const edges = elements.filter(e => e.group === 'edges').map(e => e.data)

  const needle = state.search.trim().toLowerCase()
  const filteredNodes = nodes.filter(n => !needle || n.label.toLowerCase().includes(needle) || (n.path ?? '').toLowerCase().includes(needle))
  const filteredEdges = edges.filter(e => {
    if (state.kindFilter !== 'all' && e.kind !== state.kindFilter) return false
    if (!needle) return true
    return e.source.toLowerCase().includes(needle) || e.target.toLowerCase().includes(needle) || (e.label ?? '').toLowerCase().includes(needle)
  })
  const unresolved = (snap.unresolved ?? []).filter(u =>
    !needle || u.path.toLowerCase().includes(needle) || u.reason.toLowerCase().includes(needle) || (u.expression ?? '').toLowerCase().includes(needle))

  const toggleNode = nodeId => {
    const key = projection.stateKey()
    if (!projection.ui.expanded[key]) projection.ui.expanded[key] = new Set()
    const set = projection.ui.expanded[key]
    if (set.has(nodeId)) set.delete(nodeId)
    else set.add(nodeId)
    redraw()
  }

  return el('div', { class: 'xr-main-pane' },
    el('div', { class: 'ws-card xr-summary-card' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, isStructure ? 'Structure (Directory Tree)' : 'Code (Logical Components & Contracts)'),
        chip(`${snap.counts?.files ?? 0} files`),
        chip(`${snap.counts?.components ?? 0} components`),
        chip(`${snap.counts?.relations ?? 0} verified links`, 'ok'),
        (snap.counts?.unresolved ?? 0) > 0 && chip(`${snap.counts.unresolved} unresolved`, 'wait'),
        run.stale && chip('Stale snapshot', 'wait'),
        el('span', { class: 'grow' }),
        run.own && el('button', {
          type: 'button', class: 'plain',
          onclick: () => { state.showLog = !state.showLog; redraw() }
        }, icon('terminal', 13), state.showLog ? ' Hide log' : ' Run log')),
      run.stale && el('p', { class: 'note' }, `Out of date: ${(run.staleReasons ?? []).join('; ')}. Resolve and run again to refresh.`),
      state.showLog && run.own && el('pre', { class: 'wb-log' },
        (run.logs ?? []).map(l => `${l.at} [${l.level}] ${l.message}`).join('\n') || 'No log lines.')),
    !state.unresolvedOnly && el('div', { class: 'ws-card' },
      el('h3', {}, isStructure ? `Folders & files (${filteredNodes.length})` : `Logical map (${filteredNodes.length} visible${projection.overviewClipped ? ', clipped to viewport' : ''})`),
      el('ul', { class: 'xr-node-list' }, filteredNodes.slice(0, 120).map(n => el('li', { class: `xr-node kind-${n.kind}` },
        n.childCount > 0 && el('button', {
          type: 'button', class: 'ib', title: `Expand/collapse ${n.label}`, 'aria-label': `Toggle ${n.label}`,
          onclick: () => toggleNode(n.id)
        }, icon(projection.ui.expanded[projection.stateKey()]?.has(n.id) ? 'chevron-down' : 'chevron-right', 13)),
        el('span', { class: 'xr-swatch', style: n.fill ? `background:${n.fill}` : '' }),
        n.path
          ? el('button', {
              type: 'button', class: 'plain xr-link-btn', 'data-ev-path': n.path,
              onclick: () => openEvidence(run.id, { path: n.path, line: n.line || 1, endLine: n.endLine || n.line || 1, symbol: n.label }, redraw)
            }, n.label, ' ', el('small', { class: 'hint' }, n.path))
          : el('strong', {}, n.label),
        el('span', { class: 'grow' }),
        el('small', { class: 'hint' }, [n.kind, n.files ? `${n.files}f` : null, n.loc ? `${n.loc} LOC` : null].filter(Boolean).join(' · ')))))),
    !state.unresolvedOnly && el('div', { class: 'ws-card' },
      el('h3', {}, `Verified relations (${filteredEdges.length})`),
      filteredEdges.length
        ? el('ul', { class: 'xr-edge-list' }, filteredEdges.slice(0, 80).map(edge => {
            const expanded = state.expandedEdgeId === edge.id
            return el('li', { class: 'xr-edge-item' },
              el('div', { class: 'ws-row wrap' },
                chip(edge.kind || 'link'),
                el('span', {}, `${edge.source.replace(/^(?:code:f:|code:c:|m:|l:f:)/, '')} → ${edge.target.replace(/^(?:code:f:|code:c:|m:|l:f:)/, '')}`),
                edge.label && el('code', {}, edge.label),
                el('span', { class: 'grow' }),
                edge.citations?.length > 1
                  ? el('button', {
                      type: 'button', class: 'plain',
                      onclick: () => { state.expandedEdgeId = expanded ? '' : edge.id; redraw() }
                    }, expanded ? 'Collapse' : `Expand ${edge.citations.length} citations`)
                  : edge.citations?.[0]?.evidence && el('button', {
                      type: 'button', class: 'plain', 'data-ev-path': edge.citations[0].evidence.path,
                      onclick: () => openEvidence(run.id, {
                        path: edge.citations[0].evidence.path,
                        line: edge.citations[0].evidence.startLine,
                        endLine: edge.citations[0].evidence.endLine,
                        symbol: edge.citations[0].evidence.symbol,
                        rule: edge.citations[0].evidence.rule
                      }, redraw)
                    }, `${edge.citations[0].evidence.path}:${edge.citations[0].evidence.startLine}`)),
              expanded && el('ul', { class: 'xr-citation-sublist' }, edge.citations.map(c => el('li', {},
                el('button', {
                  type: 'button', class: 'plain', 'data-ev-path': c.evidence.path,
                  onclick: () => openEvidence(run.id, {
                    path: c.evidence.path, line: c.evidence.startLine, endLine: c.evidence.endLine,
                    symbol: c.evidence.symbol, rule: c.evidence.rule
                  }, redraw)
                }, `${c.evidence.path}:${c.evidence.startLine} · ${c.evidence.symbol || c.label} (${c.evidence.rule})`)))))
          }))
        : el('p', { class: 'hint' }, 'No verified edges match the current filter.')),
    el('div', { class: 'ws-card' },
      el('h3', {}, `Unresolved & dynamic links (${unresolved.length})`),
      unresolved.length
        ? el('ul', { class: 'xr-edge-list' }, unresolved.map(u => el('li', {},
            el('div', { class: 'ws-row wrap' },
              chip('unresolved', 'wait'),
              el('button', {
                type: 'button', class: 'plain', 'data-ev-path': u.path,
                onclick: () => openEvidence(run.id, { path: u.path, line: u.startLine, endLine: u.endLine, symbol: u.expression, rule: u.rule }, redraw)
              }, `${u.path}:${u.startLine}`),
              el('code', {}, u.expression || u.rule),
              el('small', { class: 'hint' }, u.reason)))))
        : el('p', { class: 'hint' }, 'No unresolved links detected in this snapshot.')))
}

function renderPRImpactView (run, redraw) {
  const { el } = ui
  const impact = run?.result?.prImpact
  if (!impact) {
    return el('div', { class: 'ws-card' },
      el('h3', {}, 'PR Impact'),
      el('p', { class: 'hint' }, 'Select a Pull Request or task change in the selector above and run PR Impact to compute direct/indirect workflow hits, citation verification, and dependency diff.'),
      el('button', {
        type: 'button', disabled: state.running,
        onclick: () => runStaticAnalysis('pr_impact', redraw)
      }, icon('play', 13), ' Run static PR Impact'))
  }

  const renderHit = h => el('li', { class: 'xr-hit' },
    el('div', { class: 'ws-row wrap' },
      chip(h.kind === 'direct' ? 'direct hit' : `indirect (${h.chain.length} hops)`, h.kind === 'direct' ? 'bad' : 'wait'),
      chip(h.verification, h.isStale ? 'wait' : 'ok'),
      el('strong', {}, `${h.workflowTitle} · ${h.stepTitle}`),
      h.qaScenario && chip(`QA: ${h.qaScenario.state}${h.qaScenario.scenarioTitle ? ` (${h.qaScenario.scenarioTitle})` : ''}`,
        h.qaScenario.state === 'linked' ? 'ok' : h.qaScenario.state === 'deleted' ? 'bad' : '')),
    el('div', { class: 'ws-row wrap' },
      el('button', {
        type: 'button', class: 'plain',
        onclick: () => openEvidence(run.id, { path: h.diff.path, line: h.diff.line, endLine: h.diff.endLine, symbol: h.stepTitle, rule: `pr_impact.${h.kind}` }, redraw)
      }, `Open ${h.diff.path}:${h.diff.line}${h.diff.deleted ? ' (deleted on base)' : ''}`)),
    h.chain?.length > 0 && el('ol', { class: 'xr-chain' }, h.chain.map(hop => el('li', {},
      `${hop.fromSymbol} (${hop.fromPath}:${hop.fromLine}) —[${hop.kind}]→ ${hop.toSymbol} (${hop.toPath}:${hop.toLine})`))))

  return el('div', { class: 'xr-main-pane' },
    el('div', { class: 'ws-card' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, 'PR Workflow Impact'),
        el('code', {}, `${shortSha(impact.baseSha)}..${shortSha(impact.headSha)}`),
        chip(impact.coverage?.isComplete ? 'Coverage complete' : 'Incomplete coverage', impact.coverage?.isComplete ? 'ok' : 'wait'),
        chip(`${impact.files?.length ?? 0} changed files`),
        chip(`${impact.dependencies?.length ?? 0} link changes`)),
      impact.emptyStateMessage && el('p', { class: 'hint' }, impact.emptyStateMessage),
      impact.incompleteWorkflows?.length > 0 && el('div', { class: 'xr-warn-box' },
        el('strong', {}, `Incomplete workflow coverage (${impact.incompleteWorkflows.length})`),
        el('ul', {}, impact.incompleteWorkflows.map(w => el('li', {}, `${w.workflowTitle}: ${w.reason}`)))),
      impact.staleEvidence?.length > 0 && el('div', { class: 'xr-warn-box' },
        el('strong', {}, `Stale / remapped citations (${impact.staleEvidence.length})`),
        el('ul', {}, impact.staleEvidence.map(s => el('li', {}, `${s.workflowTitle} / ${s.stepTitle} (${s.path}:${s.line}): ${s.verification} — ${s.reason}`))))),
    el('div', { class: 'ws-card' },
      el('h3', {}, `Direct hits (${impact.hits?.direct?.length ?? 0}) & Indirect chains (${impact.hits?.indirect?.length ?? 0})`),
      (impact.hits?.direct?.length || impact.hits?.indirect?.length)
        ? el('ul', { class: 'xr-edge-list' }, [...(impact.hits?.direct ?? []), ...(impact.hits?.indirect ?? [])].map(renderHit))
        : el('p', { class: 'hint' }, impact.coverage?.isComplete ? 'No affected workflow steps.' : 'Coverage is incomplete; verify stale/missing citations above.')),
    impact.dependencies?.length > 0 && el('div', { class: 'ws-card' },
      el('h3', {}, `Added & removed links (${impact.dependencies.length})`),
      el('ul', { class: 'xr-edge-list' }, impact.dependencies.map(d => el('li', {},
        chip(d.change, d.change === 'added' ? 'ok' : 'bad'), ' ', `${d.source} → ${d.target} (${d.kind}: ${d.name})`)))))
}

function renderAuditView (ws, run, redraw) {
  const { el, act } = ui
  const audit = run?.result?.audit
  const problems = (audit?.problems ?? []).filter(p => {
    if (state.auditSeverity !== 'all' && p.severity !== state.auditSeverity && !(state.auditSeverity === 'unresolved' && p.rule?.startsWith('import.') || state.auditSeverity === 'unresolved' && p.rule?.startsWith('call.'))) {
      return false
    }
    const needle = state.search.trim().toLowerCase()
    return !needle || p.path.toLowerCase().includes(needle) || p.message.toLowerCase().includes(needle) || (p.rule ?? '').toLowerCase().includes(needle)
  })
  const findings = ws.findings ?? []

  return el('div', { class: 'xr-main-pane' },
    el('div', { class: 'ws-card' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, 'Static Code Audit'),
        audit && chip(`${audit.summary.files} files`),
        audit && chip(`${audit.summary.functions} functions`),
        audit && chip(`${audit.summary.high} high`, audit.summary.high ? 'bad' : 'ok'),
        audit && chip(`${audit.summary.warning} warnings`, audit.summary.warning ? 'wait' : ''),
        el('span', { class: 'grow' }),
        el('select', {
          'aria-label': 'Audit severity filter',
          onchange: e => { state.auditSeverity = e.target.value; redraw() }
        }, [['all', 'All'], ['high', 'High only'], ['warning', 'Warnings'], ['unresolved', 'Unresolved links']].map(([v, l]) =>
          el('option', { value: v, selected: state.auditSeverity === v || null }, l)))),
      problems.length
        ? el('ul', { class: 'xr-edge-list' }, problems.slice(0, 80).map(p => el('li', {},
            el('div', { class: 'ws-row wrap' },
              chip(p.severity, p.severity === 'high' ? 'bad' : 'wait'),
              el('code', {}, p.rule),
              el('button', {
                type: 'button', class: 'plain',
                onclick: () => openEvidence(run.id, { path: p.path, line: p.startLine, endLine: p.endLine, symbol: p.symbol, rule: p.rule }, redraw)
              }, `${p.path}:${p.startLine}`),
              el('span', {}, p.message),
              el('span', { class: 'grow' }),
              el('button', {
                type: 'button', class: 'plain',
                onclick: () => act(async () => {
                  await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/findings`, {
                    method: 'POST',
                    body: {
                      projectRepositoryId: run.projectRepositoryId,
                      xrayRunId: run.id,
                      ...(state.taskId ? { taskId: state.taskId } : {}),
                      ...(state.workItemId ? { workItemId: state.workItemId } : {}),
                      headSha: run.resolvedSha,
                      kind: 'audit',
                      severity: p.severity,
                      rule: p.rule,
                      title: p.message,
                      filePath: p.path,
                      ...(p.blobId ? { blob: p.blobId } : {}),
                      startLine: p.startLine,
                      endLine: p.endLine,
                      symbol: p.symbol || ''
                    }
                  })
                  state.notice = `Attached finding at ${p.path}:${p.startLine}`
                  await load(state.projectId, { force: true })
                })
              }, 'Record finding')))))
        : el('p', { class: 'hint' }, audit ? 'No audit issues match this filter.' : 'Run static analysis to measure code quality and unresolved links.')),
    el('div', { class: 'ws-card' },
      el('h3', {}, `Recorded findings (${findings.length})`),
      findings.length
        ? el('ul', { class: 'xr-edge-list' }, findings.map(f => el('li', {},
            el('div', { class: 'ws-row wrap' },
              chip(f.severity, f.severity === 'high' || f.severity === 'bug' ? 'bad' : 'wait'),
              chip(f.status),
              el('strong', {}, f.title),
              el('code', {}, `${f.filePath}:${f.startLine} @ ${shortSha(f.headSha)}`),
              f.taskId && el('button', { type: 'button', class: 'plain', onclick: () => ui.openProjectTask(f.taskId) }, 'Open task'),
              f.workItemId && el('button', { type: 'button', class: 'plain', onclick: () => ui.openObject('item', f.workItemId) }, 'Open item'),
              f.status === 'open' && el('button', {
                type: 'button', class: 'plain',
                onclick: () => act(async () => {
                  await ui.api(`/api/xray/findings/${encodeURIComponent(f.id)}`, { method: 'PATCH', body: { status: 'resolved' } })
                  await load(state.projectId, { force: true })
                })
              }, 'Resolve')))))
        : el('p', { class: 'hint' }, 'No cited findings recorded yet.')))
}

function renderReviewView (ws, run, redraw) {
  const { el, act } = ui
  const impact = run?.result?.prImpact
  const files = impact?.files ?? []
  const headSha = run?.headSha || run?.resolvedSha || ''

  const saveMark = (filePath, verdict) => act(async () => {
    const saved = await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/review-marks`, {
      method: 'POST',
      body: {
        projectRepositoryId: run.projectRepositoryId,
        ...(run.taskId ? { taskId: run.taskId } : {}),
        ...(run.workItemId ? { workItemId: run.workItemId } : {}),
        headSha,
        filePath,
        verdict,
        note: ''
      }
    })
    state.reviewMarks[`${headSha}:${filePath}`] = saved
    state.notice = `Marked ${filePath} as ${verdict} on ${shortSha(headSha)}`
    redraw()
  })

  return el('div', { class: 'xr-main-pane' },
    el('div', { class: 'ws-card' },
      el('div', { class: 'ws-row wrap' },
        el('strong', {}, 'Revision Review & Diff'),
        headSha && el('code', { title: headSha }, shortSha(headSha)),
        run?.stale && chip('Head changed — review stale', 'bad')),
      files.length
        ? el('ul', { class: 'xr-edge-list' }, files.map(f => {
            const mark = state.reviewMarks[`${headSha}:${f.path}`]
            return el('li', {},
              el('div', { class: 'ws-row wrap' },
                el('button', {
                  type: 'button', class: 'plain',
                  onclick: () => openEvidence(run.id, { path: f.path, line: 1, endLine: 20, symbol: f.path, rule: 'review.diff' }, redraw)
                }, el('strong', {}, f.path)),
                chip(`+${f.additions} −${f.deletions}`, f.deleted ? 'bad' : 'ok'),
                mark && chip(mark.stale ? `${mark.verdict} (stale)` : mark.verdict, mark.verdict === 'ok' ? 'ok' : mark.verdict === 'bug' ? 'bad' : 'wait'),
                el('span', { class: 'grow' }),
                ['ok', 'concern', 'bug'].map(v => el('button', {
                  type: 'button', class: 'plain',
                  onclick: () => saveMark(f.path, v)
                }, v))))
          }))
        : el('p', { class: 'hint' }, 'Run PR Impact on a pull request or task revision to inspect changed files, diff hunks, and record revision-pinned review verdicts.')),
    impact?.diffText && el('div', { class: 'ws-card' },
      el('h3', {}, 'Unified diff'),
      el('pre', { class: 'diff' }, impact.diffText.slice(0, 60000))))
}

function evidenceInspector (run, redraw) {
  const { el, act } = ui
  const ev = state.evidence
  return el('aside', { class: 'ws-card xr-evidence', 'aria-label': 'Source evidence inspector' },
    el('div', { class: 'ws-row' },
      el('h3', {}, 'Source evidence'),
      el('span', { class: 'grow' }),
      ev?.githubUrl && el('a', { class: 'button-link', href: ev.githubUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('external-link', 12), ' GitHub')),
    state.evidenceLoading && el('p', { class: 'hint' }, 'Verifying source rights and loading cited lines…'),
    state.evidenceError && el('p', { class: 'error', role: 'alert' }, state.evidenceError),
    !ev && !state.evidenceLoading && !state.evidenceError && el('p', { class: 'hint' }, 'Click any file, relation, unresolved link, or audit item to inspect exact lines at the analyzed commit SHA.'),
    ev && el('div', { class: 'xr-evidence-body' },
      el('dl', { class: 'identity-grid' },
        el('dt', {}, 'File'), el('dd', {}, el('code', {}, ev.path)),
        el('dt', {}, 'Commit'), el('dd', {}, el('code', { title: ev.sha }, shortSha(ev.sha))),
        el('dt', {}, 'Lines'), el('dd', {}, `${ev.startLine}–${ev.endLine}`),
        ev.blobId && [el('dt', {}, 'Blob'), el('dd', {}, el('code', {}, ev.blobId.slice(0, 12)))],
        ev.rule && [el('dt', {}, 'Rule'), el('dd', {}, el('code', {}, ev.rule))]),
      ev.stale && el('p', { class: 'note' }, `Stale evidence: ${(ev.staleReasons ?? []).join('; ')}`),
      ev.excerpt?.lines?.length
        ? el('pre', { class: 'xr-snippet' }, ev.excerpt.lines.map(l =>
            el('div', { class: l.line >= ev.startLine && l.line <= ev.endLine ? 'xr-line hit' : 'xr-line' },
              el('span', { class: 'xr-lno' }, String(l.line)),
              el('span', {}, l.text))))
        : el('p', { class: 'hint' }, 'Exact excerpt unavailable; follow the pinned GitHub commit link above.'),
      run && el('div', { class: 'ws-row wrap' },
        el('button', {
          type: 'button', class: 'plain', disabled: state.findingBusy,
          onclick: () => act(async () => {
            state.findingBusy = true
            try {
              await ui.api(`/api/projects/${encodeURIComponent(state.projectId)}/xray/findings`, {
                method: 'POST',
                body: {
                  projectRepositoryId: run.projectRepositoryId,
                  xrayRunId: run.id,
                  ...(state.taskId || run.taskId ? { taskId: state.taskId || run.taskId } : {}),
                  ...(state.workItemId || run.workItemId ? { workItemId: state.workItemId || run.workItemId } : {}),
                  headSha: ev.sha,
                  kind: 'review',
                  severity: 'warning',
                  rule: ev.rule || 'evidence.citation',
                  title: `Cited ${ev.symbol || ev.path}:${ev.startLine}`,
                  filePath: ev.path,
                  ...(ev.blobId ? { blob: ev.blobId } : {}),
                  startLine: ev.startLine,
                  endLine: ev.endLine,
                  symbol: ev.symbol || ''
                }
              })
              state.notice = `Attached cited finding for ${ev.path}:${ev.startLine}`
              await load(state.projectId, { force: true })
            } finally {
              state.findingBusy = false
            }
          })
        }, 'Attach as finding'))))
}

export function renderPage (project, redraw) {
  const { el } = ui
  const ws = state.workspace
  if (state.loading && !ws) return [el('p', { class: 'hint' }, 'Loading X-Ray workspace…')]
  if (!ws) return [el('p', { class: 'error', role: 'alert' }, state.error || 'Could not load X-Ray workspace.')]
  const run = state.runDetail

  const activeContent = state.tab === 'pr_impact'
    ? renderPRImpactView(run, redraw)
    : state.tab === 'audit'
      ? renderAuditView(ws, run, redraw)
      : state.tab === 'review'
        ? renderReviewView(ws, run, redraw)
        : renderCodeOrStructureView(run, redraw)

  return [
    controlsBar(ws, redraw),
    viewTabs(redraw),
    filterBar(redraw),
    el('div', { class: 'xr-layout' },
      runHistoryPane(ws, redraw),
      activeContent,
      evidenceInspector(run, redraw))
  ]
}

export function signature () {
  return [
    state.projectId, state.loading, state.error, state.notice, state.repoId, state.deviceId,
    state.selectorKind, state.selectorValue, state.tab, state.selectedRunId, state.showLog,
    state.search, state.kindFilter, state.unresolvedOnly, state.auditSeverity, state.expandedEdgeId,
    state.resolving, state.running, state.preparing, state.evidenceLoading, state.evidenceError,
    state.selection?.selectionId, state.evidence?.path, state.evidence?.startLine,
    state.runDetail?.id, state.runDetail?.status, state.runDetail?.sharedWithProject,
    state.workspace?.runs?.map(r => [r.id, r.status, r.sharedWithProject]),
    state.workspace?.sharedRuns?.map(r => r.id),
    state.workspace?.ownPrepareRequests?.map(r => [r.id, r.status, r.error]),
    state.workspace?.computers?.map(c => [c.id, c.online, Object.keys(c.copiesByRepo ?? {})]),
    state.workspace?.findings?.map(f => [f.id, f.status]),
    Object.keys(state.reviewMarks).length
  ]
}
