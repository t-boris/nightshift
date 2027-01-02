// Files & Docs on exact SHA, Safe HTML Prototypes, and UI Preview with Before/After Visual Diff (F111).
// Uses inert Markdown rendering (web/markdown.js), sandboxed iframes without parent/IPC access,
// and pixel-level visual diff (shared/visual-diff.mjs ported from MarkView QAVisualDiff.swift).
import { icon } from './icons.js'
import { markdown } from './markdown.js'

let ui = null
const state = {
  projectId: null,
  workspace: null,
  tab: 'files', // 'files' | 'prototype' | 'preview'
  repoId: '',
  deviceId: '',
  sha: '',
  searchQuery: '',
  treeFiles: [],
  searchMatches: null,
  selectedFile: null,
  selectedProtoId: '',
  protoDetail: null,
  protoRoute: '/',
  protoRole: 'User',
  protoForceEmpty: false,
  newProtoTitle: '',
  newProtoHtml: '<h1>Wave 1 Prototype</h1><p>Sandboxed preview running on test seed data.</p>',
  newProtoSeed: JSON.stringify({ Items: [{ id: '1', title: 'Sample issue', state: 'ready' }] }, null, 2),
  previewTargetUrl: '',
  previewRoute: '/',
  previewLabel: 'after',
  previewSeedKey: 'default',
  beforeSnapId: '',
  afterSnapId: '',
  compareResult: null,
  busy: false,
  error: '',
  notice: ''
}

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: null, workspace: null, tab: 'files', repoId: '', deviceId: '', sha: '',
    searchQuery: '', treeFiles: [], searchMatches: null, selectedFile: null,
    selectedProtoId: '', protoDetail: null, protoRoute: '/', protoRole: 'User', protoForceEmpty: false,
    previewTargetUrl: '', previewRoute: '/', previewLabel: 'after', previewSeedKey: 'default',
    beforeSnapId: '', afterSnapId: '', compareResult: null, busy: false, error: '', notice: ''
  })
}

export function openAtCitation ({ repoId, sha, path } = {}) {
  state.tab = 'files'
  if (repoId) state.repoId = repoId
  if (sha) state.sha = sha
  if (path) state.pendingPath = path
}

export function signature () {
  return [
    state.projectId, state.tab, state.repoId, state.deviceId, state.sha, state.searchQuery,
    state.treeFiles.length, state.searchMatches?.length, state.selectedFile?.path, state.selectedFile?.sha,
    state.selectedProtoId, state.protoDetail?.id, state.protoRoute, state.protoRole, state.protoForceEmpty,
    state.beforeSnapId, state.afterSnapId, state.compareResult?.diff?.diffPixels,
    state.workspace?.prototypes?.length, state.workspace?.snapshots?.length,
    state.busy, state.error, state.notice
  ]
}

export async function load (projectId, { routeProto = null, force = false } = {}) {
  if (!projectId) return
  if (state.projectId !== projectId) {
    reset()
    state.projectId = projectId
  }
  if (routeProto?.id) {
    state.tab = 'prototype'
    state.selectedProtoId = routeProto.id
    state.protoDetail = routeProto
  }
  if (force || !state.workspace) {
    state.workspace = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/files`).catch(err => {
      state.error = err.message
      return state.workspace
    })
    const ws = state.workspace
    if (ws) {
      const firstRepo = ws.repositories.find(r => r.ownClones.length) ?? ws.repositories[0]
      if (!state.repoId && firstRepo) state.repoId = firstRepo.id
      const repo = ws.repositories.find(r => r.id === state.repoId)
      if (!state.deviceId && repo?.ownClones?.length) state.deviceId = (repo.ownClones.find(c => c.online) ?? repo.ownClones[0]).deviceId
      const clone = repo?.ownClones?.find(c => c.deviceId === state.deviceId) ?? repo?.ownClones?.[0]
      if (!state.sha && clone?.headCommit) state.sha = clone.headCommit
      if (!state.selectedProtoId && ws.prototypes.length) state.selectedProtoId = ws.prototypes[0].id
      if (!state.beforeSnapId && ws.snapshots.length >= 2) {
        state.beforeSnapId = ws.snapshots[1].id
        state.afterSnapId = ws.snapshots[0].id
      }
    }
  }
  if (state.selectedProtoId && (!state.protoDetail || state.protoDetail.id !== state.selectedProtoId || force)) {
    state.protoDetail = await ui.api(`/api/prototypes/${encodeURIComponent(state.selectedProtoId)}`).catch(() => state.protoDetail)
  }
}

export function renderPage (project, rerender) {
  const { el } = ui
  const ws = state.workspace
  if (!ws) return [el('section', { class: 'ws-card' }, el('p', { class: 'hint', role: 'status' }, state.error || 'Loading Files & Preview…'))]

  const repos = ws.repositories ?? []
  const activeRepo = repos.find(r => r.id === state.repoId) ?? repos[0] ?? null
  const clones = activeRepo?.ownClones ?? []
  const prototypes = ws.prototypes ?? []
  const snapshots = ws.snapshots ?? []

  const runAction = async (fn, msg = '') => {
    state.busy = true
    state.error = ''
    state.notice = ''
    rerender()
    try {
      await fn()
      if (msg) state.notice = msg
      await load(project.id, { force: true })
    } catch (err) {
      state.error = err.message
    } finally {
      state.busy = false
      rerender()
    }
  }

  const readFromRepo = async (kind, extra = {}) => {
    const res = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/files/read`, {
      method: 'POST',
      body: {
        kind,
        projectRepositoryId: state.repoId || activeRepo?.id || undefined,
        deviceId: state.deviceId || clones[0]?.deviceId || undefined,
        resolvedSha: state.sha.trim() || undefined,
        ...extra
      }
    })
    if (res.status !== 'succeeded') throw new Error(res.reason || `Repository read ended with status: ${res.status}`)
    return res.result
  }

  const tabBar = el('div', { class: 'ws-tabs', role: 'tablist', 'aria-label': 'Files and Preview tools' },
    [['files', 'file-text', 'Files & Docs (SHA)'], ['prototype', 'code', 'HTML Prototype'], ['preview', 'images', 'UI Preview & Visual Diff']].map(([id, ico, label]) =>
      el('button', {
        type: 'button', role: 'tab', class: 'plain', 'aria-selected': String(state.tab === id),
        onclick: () => { state.tab = id; rerender() }
      }, icon(ico, 14), ` ${label}`)))

  const alerts = [
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && el('p', { class: 'note', role: 'status' }, state.notice)
  ].filter(Boolean)

  // TAB 1: Permitted Files & Docs at exact SHA
  const renderFilesTab = () => {
    const repoSel = el('select', { 'aria-label': 'Repository' },
      repos.length ? repos.map(r => el('option', { value: r.id }, r.name)) : [el('option', { value: '' }, 'No bound repository')])
    repoSel.value = state.repoId
    repoSel.addEventListener('change', () => {
      state.repoId = repoSel.value
      const next = repos.find(r => r.id === state.repoId)
      state.deviceId = next?.ownClones?.[0]?.deviceId || ''
      state.sha = next?.ownClones?.[0]?.headCommit || ''
      state.treeFiles = []
      state.selectedFile = null
      rerender()
    })

    const shaIn = el('input', { value: state.sha, placeholder: 'Full 40-char commit SHA', 'aria-label': 'Commit SHA' })
    shaIn.addEventListener('input', () => { state.sha = shaIn.value })

    const qIn = el('input', { type: 'search', value: state.searchQuery, placeholder: 'Search files or text at this SHA…', 'aria-label': 'Search repository at SHA' })
    qIn.addEventListener('input', () => { state.searchQuery = qIn.value })

    const openFile = path => runAction(async () => {
      state.selectedFile = await readFromRepo('read_blob', { path })
    })

    const loadTree = () => runAction(async () => {
      const res = await readFromRepo('tree')
      state.treeFiles = res.files ?? []
      state.searchMatches = null
    }, 'Loaded pinned commit file tree.')

    const runSearch = event => {
      event.preventDefault()
      runAction(async () => {
        const res = await readFromRepo('search', { query: qIn.value.trim() })
        state.searchMatches = res.matches ?? []
      })
    }

    const searchForm = el('form', { class: 'wb-inline-form' }, qIn,
      el('button', { type: 'submit', class: 'plain', disabled: state.busy }, icon('search', 13), ' Search SHA'),
      el('button', { type: 'button', disabled: state.busy, onclick: loadTree }, icon('folder', 13), ' Browse tree'))
    searchForm.addEventListener('submit', runSearch)

    const listRows = state.searchMatches ?? state.treeFiles
    const fileList = el('section', { class: 'ws-card', 'aria-label': 'Repository files' },
      el('h3', {}, state.searchMatches ? `Search matches (${listRows.length})` : `Files at ${state.sha.slice(0, 12) || 'SHA'} (${listRows.length})`),
      listRows.length
        ? el('ul', { class: 'ws-list' }, listRows.slice(0, 100).map(f => el('li', { class: state.selectedFile?.path === f.path ? 'selected' : '' },
            el('div', { class: 'g' },
              el('button', { type: 'button', class: 'plain', onclick: () => openFile(f.path) }, f.path),
              f.lineMatches?.length > 0 && el('small', {}, f.lineMatches.map(m => `L${m.line}: ${m.text}`).join(' · '))),
            el('small', {}, `${f.size} B`))))
        : el('p', { class: 'hint' }, clones.length ? 'Click Browse tree or Search SHA to read permitted blobs from the exact commit.' : 'Prepare this repository on one of your own Macs first (a lent analyzer grant cannot browse files).'))

    const file = state.selectedFile
    const fileViewer = el('section', { class: 'ws-card files-viewer', 'aria-label': 'Document viewer' },
      file ? [
        el('div', { class: 'ws-row wrap' },
          el('h3', {}, file.path),
          el('code', {}, `@ ${file.sha.slice(0, 12)}`),
          file.isMarkdown && el('span', { class: 'ws-chip ok' }, `Markdown · ${file.chunks || 1} chunk(s)`),
          el('span', { class: 'grow' }),
          el('small', {}, `${file.size} bytes`)),
        file.dataUri
          ? el('img', { class: 'qa-shot', alt: file.path, src: file.dataUri })
          : file.binary
            ? el('p', { class: 'hint' }, 'Binary file preview omitted.')
            : file.isMarkdown
              ? el('div', { class: 'md-doc' },
                  ...markdown(el, file.content),
                  ...Object.entries(file.resolvedImages ?? {}).map(([ref, img]) => el('figure', { class: 'md-fig' },
                    el('img', { class: 'qa-shot', alt: ref, src: img.dataUri }),
                    el('figcaption', {}, `${ref} → ${img.path} @ ${file.sha.slice(0, 10)}`))))
              : el('pre', { class: 'wb-log', tabindex: '0' },
                  file.content.split('\n').map((line, i) => `${String(i + 1).padStart(4, ' ')} | ${line}`).join('\n'))
      ] : [el('p', { class: 'hint' }, 'Select a file to read its committed blob at this exact SHA. Dirty working-tree edits are ignored and excluded/secret files are refused.')])

    return [
      el('section', { class: 'ws-card' },
        el('div', { class: 'ws-fields' },
          el('label', {}, 'Repository', repoSel),
          el('label', {}, 'Pinned full SHA', shaIn)),
        searchForm),
      el('div', { class: 'ws-cols' }, fileList, fileViewer)
    ]
  }

  // TAB 2: Sandboxed HTML Prototype (zero cookies, zero IPC bridge)
  const renderPrototypeTab = () => {
    const titleIn = el('input', { value: state.newProtoTitle, placeholder: 'Interactive checkout prototype', 'aria-label': 'Prototype title' })
    titleIn.addEventListener('input', () => { state.newProtoTitle = titleIn.value })
    const htmlArea = el('textarea', { rows: 4, 'aria-label': 'Prototype HTML' }, state.newProtoHtml)
    htmlArea.addEventListener('input', () => { state.newProtoHtml = htmlArea.value })
    const seedArea = el('textarea', { rows: 3, 'aria-label': 'Seed data JSON' }, state.newProtoSeed)
    seedArea.addEventListener('input', () => { state.newProtoSeed = seedArea.value })

    const createProto = el('section', { class: 'ws-card' },
      el('h3', {}, 'Attach safe HTML prototype'),
      el('p', { class: 'hint' }, 'Renders inside an isolated sandboxed iframe (sandbox="allow-scripts", no allow-same-origin, no cookies, no native IPC).'),
      el('div', { class: 'ws-fields' }, el('label', {}, 'Title', titleIn)),
      el('label', {}, 'HTML bundle', htmlArea),
      el('label', {}, 'Test seed JSON', seedArea),
      el('div', { class: 'actions' },
        el('button', {
          type: 'button', disabled: state.busy,
          onclick: () => runAction(async () => {
            let seedData
            try { seedData = JSON.parse(state.newProtoSeed) } catch { throw new Error('Seed data must be valid JSON.') }
            const created = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/prototypes`, {
              method: 'POST',
              body: {
                title: state.newProtoTitle || 'Wave 1 Prototype',
                revisionSha: state.sha.trim() || undefined,
                htmlBundle: state.newProtoHtml,
                seedData,
                routes: [{ route: '/', title: 'Home', broken: false }, { route: '/empty', title: 'Empty state', broken: false }],
                roles: ['Member', 'Reviewer']
              }
            })
            state.selectedProtoId = created.id
            state.protoDetail = created
            state.newProtoTitle = ''
          }, 'Safe HTML prototype saved.')
        }, icon('plus', 13), ' Save prototype')))

    const proto = state.protoDetail
    const viewer = el('section', { class: 'ws-card', 'aria-label': 'Prototype preview' },
      el('div', { class: 'ws-row wrap' },
        el('h3', {}, proto ? proto.title : 'Saved prototypes'),
        ...prototypes.map(p => el('button', {
          type: 'button', class: `plain${p.id === state.selectedProtoId ? ' on' : ''}`,
          onclick: () => { state.selectedProtoId = p.id; load(project.id, { force: true }).then(() => rerender()) }
        }, p.title))),
      proto
        ? [
            el('small', {}, `Isolated sandbox · ${proto.roles?.join(', ') || 'User'}${proto.revisionSha ? ` · SHA ${proto.revisionSha.slice(0, 12)}` : ''}`),
            // Strictly sandboxed iframe: allow-scripts ONLY (no allow-same-origin, zero parent/IPC/cookie access).
            el('iframe', {
              class: 'proto-frame',
              title: `Sandboxed prototype: ${proto.title}`,
              sandbox: 'allow-scripts',
              srcdoc: proto.sandboxedHtml
            })
          ]
        : el('p', { class: 'hint' }, 'No HTML prototypes attached to this project yet.'))

    return [viewer, createProto]
  }

  // TAB 3: UI Preview on Test Data & Before/After Visual Diff
  const renderPreviewTab = () => {
    const urlIn = el('input', { type: 'url', value: state.previewTargetUrl, placeholder: 'http://127.0.0.1:4317', 'aria-label': 'Preview target URL' })
    urlIn.addEventListener('input', () => { state.previewTargetUrl = urlIn.value })
    const routeIn = el('input', { value: state.previewRoute, placeholder: '/#/projects/…', 'aria-label': 'Preview route' })
    routeIn.addEventListener('input', () => { state.previewRoute = routeIn.value })
    const labelIn = el('input', { value: state.previewLabel, placeholder: 'before or after', 'aria-label': 'Snapshot label' })
    labelIn.addEventListener('input', () => { state.previewLabel = labelIn.value })
    const seedIn = el('input', { value: state.previewSeedKey, placeholder: 'default', 'aria-label': 'Test data seed' })
    seedIn.addEventListener('input', () => { state.previewSeedKey = seedIn.value })

    const captureCard = el('section', { class: 'ws-card' },
      el('h3', {}, 'Capture UI Preview on test data'),
      el('p', { class: 'hint' }, 'Captures a real rendered screenshot via a local headless Chromium/Chrome browser in a throw-away profile, restricted strictly to allowlisted origins. Fails closed if no browser is installed.'),
      el('div', { class: 'ws-fields' },
        el('label', {}, 'Target URL', urlIn),
        el('label', {}, 'Route', routeIn),
        el('label', {}, 'Label', labelIn),
        el('label', {}, 'Test seed', seedIn)),
      el('div', { class: 'actions' },
        el('button', {
          type: 'button', disabled: state.busy,
          onclick: () => runAction(async () => {
            const res = await readFromRepo('preview_capture', {
              targetUrl: state.previewTargetUrl,
              route: state.previewRoute,
              label: state.previewLabel || 'capture',
              seedKey: state.previewSeedKey || 'default'
            })
            if (res.snapshotId) state.afterSnapId = res.snapshotId
          }, 'UI preview snapshot captured.')
        }, icon('images', 13), ' Capture snapshot')))

    const beforeSel = el('select', { 'aria-label': 'Before snapshot' },
      snapshots.map(s => el('option', { value: s.id }, `${s.label} · ${s.route} @ ${s.revisionSha.slice(0, 8)} (${s.viewportWidth}x${s.viewportHeight})`)))
    beforeSel.value = state.beforeSnapId
    beforeSel.addEventListener('change', () => { state.beforeSnapId = beforeSel.value })
    const afterSel = el('select', { 'aria-label': 'After snapshot' },
      snapshots.map(s => el('option', { value: s.id }, `${s.label} · ${s.route} @ ${s.revisionSha.slice(0, 8)} (${s.viewportWidth}x${s.viewportHeight})`)))
    afterSel.value = state.afterSnapId
    afterSel.addEventListener('change', () => { state.afterSnapId = afterSel.value })

    const cmp = state.compareResult
    const compareCard = el('section', { class: 'ws-card', 'aria-label': 'Visual diff comparison' },
      el('h3', {}, `Before / After Screenshot Comparison (${snapshots.length} snapshots)`),
      snapshots.length >= 2
        ? [
            el('div', { class: 'ws-fields' }, el('label', {}, 'Before', beforeSel), el('label', {}, 'After', afterSel)),
            el('div', { class: 'actions' },
              el('button', {
                type: 'button', disabled: state.busy,
                onclick: () => runAction(async () => {
                  state.compareResult = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/previews/compare`, {
                    method: 'POST', body: { beforeId: beforeSel.value, afterId: afterSel.value }
                  })
                })
              }, icon('eye', 13), ' Compare snapshots')),
            cmp && el('div', { class: 'wb-block' },
              el('div', { class: 'ws-row wrap' },
                el('span', { class: `ws-chip ${cmp.diff.matched ? 'ok' : 'bad'}` }, cmp.diff.matched ? 'Visual match' : 'Visual diff detected'),
                el('small', {}, cmp.diff.reason)),
              cmp.contextWarnings?.length > 0 && el('p', { class: 'error' }, cmp.contextWarnings.join('; ')),
              el('div', { class: 'diff-shots' },
                el('figure', {}, el('img', { class: 'qa-shot', alt: `Before ${cmp.before.label}`, src: `data:image/png;base64,${cmp.before.pngBase64}` }),
                  el('figcaption', {}, `Before (${cmp.before.label}) @ ${cmp.before.revisionSha.slice(0, 10)}`)),
                el('figure', {}, el('img', { class: 'qa-shot', alt: `After ${cmp.after.label}`, src: `data:image/png;base64,${cmp.after.pngBase64}` }),
                  el('figcaption', {}, `After (${cmp.after.label}) @ ${cmp.after.revisionSha.slice(0, 10)}`)),
                cmp.diff.diffPngBase64 && el('figure', {}, el('img', { class: 'qa-shot', alt: 'Pixel diff highlight', src: `data:image/png;base64,${cmp.diff.diffPngBase64}` }),
                  el('figcaption', {}, `Diff (${cmp.diff.diffPixels}/${cmp.diff.totalPixels} px)`))))
          ]
        : el('p', { class: 'hint' }, 'Capture or save at least two labeled snapshots (before and after) to compare them.'))

    return [captureCard, compareCard]
  }

  const body = state.tab === 'prototype' ? renderPrototypeTab()
    : state.tab === 'preview' ? renderPreviewTab()
      : renderFilesTab()

  return [tabBar, ...alerts, ...body]
}
