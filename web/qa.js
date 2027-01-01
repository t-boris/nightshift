// End-to-End QA surface (F111): versioned web & API scenarios, opt-in isolated browser (default off),
// step-by-step reports with PNG screenshots or redacted HTTP reports, replay, linked bug creation,
// and standalone Playwright regression export.
import { icon } from './icons.js'

let ui = null
const state = {
  projectId: null,
  workspace: null,
  selectedScenarioId: '',
  selectedRunId: '',
  runDetail: null,
  playwrightExport: null,
  deviceId: '',
  environmentId: '',
  expectedSha: '',
  editorOpen: false,
  editName: '',
  editKind: 'api',
  editTargetUrl: '',
  editAllowlist: '',
  editWorkItemId: '',
  editBrowserEnabled: false,
  editStepsJson: JSON.stringify([{ title: 'Health check', kind: 'api', method: 'GET', path: '/api/health', expectStatus: 200, expectJsonPath: 'ready', expectEquals: true }], null, 2),
  busy: false,
  error: '',
  notice: ''
}

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: null, workspace: null, selectedScenarioId: '', selectedRunId: '', runDetail: null,
    playwrightExport: null, deviceId: '', environmentId: '', expectedSha: '', editorOpen: false,
    editName: '', editKind: 'api', editTargetUrl: '', editAllowlist: '', editWorkItemId: '',
    editBrowserEnabled: false, busy: false, error: '', notice: ''
  })
}

export function signature () {
  return [
    state.projectId, state.selectedScenarioId, state.selectedRunId, state.deviceId, state.environmentId,
    state.editorOpen, state.editKind, state.editBrowserEnabled, state.busy, state.error, state.notice,
    state.playwrightExport?.specFileName,
    state.workspace?.scenarios?.map(s => [s.id, s.version]),
    state.workspace?.runs?.map(r => [r.id, r.status, r.linkedBugId]),
    state.runDetail?.status, state.runDetail?.stepResults?.length, state.runDetail?.linkedBug?.id
  ]
}

export async function load (projectId, { routeRun = null, force = false } = {}) {
  if (!projectId) return
  if (state.projectId !== projectId) {
    reset()
    state.projectId = projectId
  }
  if (routeRun?.id) {
    state.selectedRunId = routeRun.id
    state.runDetail = routeRun
  }
  if (force || !state.workspace) {
    state.workspace = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/qa`).catch(err => {
      state.error = err.message
      return state.workspace
    })
    const ws = state.workspace
    if (ws) {
      if (!state.deviceId && ws.devices.length) state.deviceId = (ws.devices.find(d => d.online) ?? ws.devices[0]).id
      if (!state.selectedScenarioId && ws.scenarios.length) state.selectedScenarioId = ws.scenarios[0].id
      if (!state.selectedRunId && ws.runs.length) state.selectedRunId = ws.runs[0].id
    }
  }
  if (state.selectedRunId && (!state.runDetail || state.runDetail.id !== state.selectedRunId || force)) {
    state.runDetail = await ui.api(`/api/qa/runs/${encodeURIComponent(state.selectedRunId)}`).catch(() => state.runDetail)
  }
}

const toneOf = status => ({ passed: 'ok', running: 'run', queued: 'wait', failed: 'bad', blocked: 'bad', cancelled: 'bad' }[status] ?? '')

export function renderPage (project, rerender) {
  const { el } = ui
  const ws = state.workspace
  if (!ws) return [el('section', { class: 'ws-card' }, el('p', { class: 'hint', role: 'status' }, state.error || 'Loading End-to-End QA…'))]

  const scenarios = ws.scenarios ?? []
  const runs = ws.runs ?? []
  const devices = ws.devices ?? []
  const environments = ws.environments ?? []
  const items = ws.items ?? []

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

  const startScenarioRun = async (scenarioId, { browserEnabled } = {}) => runAction(async () => {
    const res = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/qa/runs`, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        scenarioId,
        deviceId: state.deviceId || undefined,
        environmentId: state.environmentId || undefined,
        expectedSha: state.expectedSha.trim() || undefined,
        ...(browserEnabled !== undefined ? { browserEnabled } : {})
      }
    })
    state.selectedRunId = res.id
    state.playwrightExport = null
  }, 'QA scenario queued on Mac executor.')

  const devSel = el('select', { 'aria-label': 'QA runner Mac' },
    devices.length ? devices.map(d => el('option', { value: d.id }, `${d.name}${d.online ? ' (online)' : ' (offline)'}`))
      : [el('option', { value: '' }, 'No paired Mac')])
  devSel.value = state.deviceId
  devSel.addEventListener('change', () => { state.deviceId = devSel.value })

  const envSel = el('select', { 'aria-label': 'Target environment' },
    el('option', { value: '' }, 'Scenario target URL'),
    ...environments.map(e => el('option', { value: e.id }, `${e.name} (${e.base_url})`)))
  envSel.value = state.environmentId
  envSel.addEventListener('change', () => { state.environmentId = envSel.value })

  const shaInput = el('input', { value: state.expectedSha, placeholder: 'Optional expected 40-char SHA', 'aria-label': 'Expected revision SHA' })
  shaInput.addEventListener('input', () => { state.expectedSha = shaInput.value })

  // Scenario editor form
  const nameInput = el('input', { value: state.editName, placeholder: 'Smoke check API & web flow', 'aria-label': 'Scenario name' })
  nameInput.addEventListener('input', () => { state.editName = nameInput.value })
  const kindSel = el('select', { 'aria-label': 'Scenario kind' },
    el('option', { value: 'api' }, 'API check (HTTP report)'),
    el('option', { value: 'web' }, 'Web check (isolated browser + screenshot)'))
  kindSel.value = state.editKind
  kindSel.addEventListener('change', () => { state.editKind = kindSel.value; rerender() })
  const urlInput = el('input', { type: 'url', value: state.editTargetUrl, placeholder: 'http://127.0.0.1:4317', 'aria-label': 'Target URL' })
  urlInput.addEventListener('input', () => { state.editTargetUrl = urlInput.value })
  const allowInput = el('input', { value: state.editAllowlist, placeholder: 'Comma-separated allowlisted origins', 'aria-label': 'Allowlist origins' })
  allowInput.addEventListener('input', () => { state.editAllowlist = allowInput.value })
  const itemSel = el('select', { 'aria-label': 'Linked work item' },
    el('option', { value: '' }, 'Project-level scenario'),
    ...items.map(i => el('option', { value: i.id }, `#${i.number} ${i.title.slice(0, 50)}`)))
  itemSel.value = state.editWorkItemId
  itemSel.addEventListener('change', () => { state.editWorkItemId = itemSel.value })
  const browserCheck = el('input', { type: 'checkbox', checked: state.editBrowserEnabled || null })
  browserCheck.addEventListener('change', () => { state.editBrowserEnabled = browserCheck.checked })
  const stepsArea = el('textarea', { rows: 6, 'aria-label': 'Steps JSON' }, state.editStepsJson)
  stepsArea.addEventListener('input', () => { state.editStepsJson = stepsArea.value })

  const editorCard = state.editorOpen && el('section', { class: 'ws-card qa-editor', 'aria-label': 'QA scenario editor' },
    el('div', { class: 'ws-row' },
      el('h3', {}, 'Save QA scenario'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'ib', 'aria-label': 'Close editor', onclick: () => { state.editorOpen = false; rerender() } }, icon('x', 13))),
    el('div', { class: 'ws-fields' },
      el('label', {}, 'Name', nameInput),
      el('label', {}, 'Kind', kindSel),
      el('label', {}, 'Target URL', urlInput),
      el('label', {}, 'Allowlisted origins', allowInput),
      el('label', {}, 'Linked work item', itemSel)),
    el('label', { class: 'check' }, browserCheck, ' Opt-in isolated disposable test browser (default off; never reads personal profile)'),
    el('label', {}, 'Steps (JSON array)', stepsArea),
    el('div', { class: 'actions' },
      el('button', {
        type: 'button', disabled: state.busy,
        onclick: () => runAction(async () => {
          let steps
          try { steps = JSON.parse(state.editStepsJson) } catch { throw new Error('Steps must be valid JSON.') }
          const allowlistOrigins = state.editAllowlist.split(',').map(s => s.trim()).filter(Boolean)
          const res = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/qa/scenarios`, {
            method: 'POST',
            body: {
              name: state.editName,
              kind: state.editKind,
              targetUrl: state.editTargetUrl,
              allowlistOrigins,
              workItemId: state.editWorkItemId || undefined,
              browserEnabled: state.editBrowserEnabled,
              steps
            }
          })
          state.selectedScenarioId = res.id
          state.editorOpen = false
        }, 'QA scenario saved.')
      }, icon('check', 13), ' Save scenario')))

  // Run Detail Report
  const run = state.runDetail
  const runCard = run && el('section', { class: 'ws-card qa-run-detail', 'aria-label': 'QA run report' },
    el('div', { class: 'ws-row wrap' },
      el('h3', {}, `${run.scenarioName} (v${run.scenarioVersion}) `, el('span', { class: `ws-chip ${toneOf(run.status)}` }, run.status)),
      el('small', {}, `${run.scenarioKind.toUpperCase()} · ${run.deviceName} · ${run.initiator}${run.observedSha ? ` · SHA ${run.observedSha.slice(0, 12)}` : ''}`),
      el('span', { class: 'grow' }),
      el('button', {
        type: 'button', class: 'plain', disabled: state.busy,
        onclick: () => startScenarioRun(run.scenarioId, { browserEnabled: run.browserEnabled })
      }, icon('rotate-ccw', 12), ` Replay v${run.scenarioVersion}`),
      run.status === 'failed' && el('button', {
        type: 'button', disabled: state.busy,
        onclick: () => runAction(async () => {
          const bug = await ui.api(`/api/qa/runs/${encodeURIComponent(run.id)}/bug`, {
            method: 'POST', body: { expectedProjectId: project.id }
          })
          state.notice = bug.existing ? `Opened existing linked Bug #${bug.number}.` : `Created linked Bug #${bug.number}.`
        })
      }, icon('triangle-alert', 12), run.linkedBug ? ` Bug #${run.linkedBug.number}` : ' Create linked bug'),
      el('button', {
        type: 'button', class: 'plain', disabled: state.busy,
        onclick: () => runAction(async () => {
          state.playwrightExport = await ui.api(`/api/qa/runs/${encodeURIComponent(run.id)}/export-playwright`)
        }, 'Playwright regression exported (secret-scanned).')
      }, icon('download', 12), ' Export Playwright')),
    run.reason && el('p', { class: 'error', role: 'alert' }, run.reason),
    run.linkedBug && el('p', { class: 'note' },
      'Linked bug: ',
      el('button', { type: 'button', class: 'plain', onclick: () => ui.openObject('item', run.linkedBug.id, project.id) },
        `Bug #${run.linkedBug.number}: ${run.linkedBug.title} (${run.linkedBug.state})`)),
    el('ol', { class: 'ws-list qa-steps' }, (run.stepResults ?? []).map(step => el('li', {},
      el('div', { class: 'g' },
        el('div', { class: 'ws-row wrap' },
          el('strong', {}, step.title),
          el('span', { class: `ws-chip ${toneOf(step.status)}` }, step.status),
          el('small', {}, `${step.durationMs ?? 0} ms`)),
        step.detail && el('p', {}, step.detail),
        step.consoleErrors?.length > 0 && el('p', { class: 'error' }, `Console/errors: ${step.consoleErrors.join('; ')}`),
        step.screenshotPngBase64 && el('img', {
          class: 'qa-shot', alt: `Screenshot for ${step.title}`,
          src: `data:image/png;base64,${step.screenshotPngBase64}`
        }),
        step.httpReport && el('details', {},
          el('summary', {}, `HTTP report: ${step.httpReport.method} ${step.httpReport.url} → ${step.httpReport.status}`),
          el('pre', { class: 'wb-log' }, JSON.stringify(step.httpReport, null, 2))))))),
    state.playwrightExport && el('div', { class: 'wb-block qa-export' },
      el('strong', {}, `Playwright Regression Bundle: ${state.playwrightExport.specFileName}`),
      el('p', { class: 'hint' }, 'Run locally: ', el('code', {}, state.playwrightExport.localRunCommand)),
      ...(state.playwrightExport.files ?? []).filter(f => f.encoding !== 'base64').map(f => el('details', { open: f.relativePath.endsWith('.spec.mjs') || null },
        el('summary', {}, f.relativePath),
        el('pre', { class: 'wb-log' }, f.content)))))

  const topCard = el('section', { class: 'ws-card', 'aria-label': 'End-to-End QA' },
    el('div', { class: 'ws-row wrap' },
      el('h2', {}, icon('shield', 15), ' End-to-End QA (F111)'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', onclick: () => { state.editorOpen = !state.editorOpen; rerender() } }, icon('plus', 13), ' New scenario')),
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && el('p', { class: 'note', role: 'status' }, state.notice),
    el('div', { class: 'ws-fields' },
      el('label', {}, 'Runner Mac', devSel),
      el('label', {}, 'Environment override', envSel),
      el('label', {}, 'Expected SHA', shaInput)),
    scenarios.length
      ? el('ul', { class: 'ws-list' }, scenarios.map(s => el('li', {},
          el('div', { class: 'g' },
            el('b', {}, `${s.name} (v${s.version})`),
            el('small', {}, `${s.kind.toUpperCase()} · ${s.targetUrl} · ${s.steps.length} step(s) · Browser ${s.browserEnabled ? 'enabled' : 'off'}${s.itemNumber ? ` · Item #${s.itemNumber}` : ''}`)),
          el('button', {
            type: 'button', disabled: state.busy,
            onclick: () => startScenarioRun(s.id)
          }, icon('play', 12), ' Run'))))
      : el('p', { class: 'hint' }, 'No saved QA scenarios yet. Click New scenario to add a web or API check.'))

  const historyCard = el('section', { class: 'ws-card', 'aria-label': 'QA run history' },
    el('h3', {}, `QA runs (${runs.length})`),
    runs.length
      ? el('ul', { class: 'ws-list' }, runs.map(r => el('li', { class: r.id === state.selectedRunId ? 'selected' : '' },
          el('button', {
            type: 'button', class: 'plain',
            onclick: () => { state.selectedRunId = r.id; state.playwrightExport = null; load(project.id, { force: true }).then(() => rerender()) }
          }, `${r.scenarioName} v${r.scenarioVersion} · ${r.deviceName}${r.observedSha ? ` @ ${r.observedSha.slice(0, 8)}` : ''}`),
          el('span', { class: `ws-chip ${toneOf(r.status)}` }, r.status))))
      : el('p', { class: 'hint' }, 'No QA runs recorded yet.'))

  return [topCard, editorCard, runCard, historyCard].filter(Boolean)
}
