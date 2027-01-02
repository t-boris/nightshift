// Git, Required CI & Deployments surface (F110).
// Named project environments, approved reader Mac, read-only /api/version & /api/health probes,
// strict full-SHA revision verification, current-observation smoke checks, and bounded redacted logs.
import { icon } from './icons.js'

let ui = null
const state = {
  projectId: null,
  workspace: null,
  includeLogs: true,
  selectedObsId: '',
  envName: '',
  envKind: 'preview',
  envUrl: '',
  envDeviceId: '',
  envExpectedSha: '',
  busy: false,
  error: '',
  notice: ''
}

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: null, workspace: null, includeLogs: true, selectedObsId: '',
    envName: '', envKind: 'preview', envUrl: '', envDeviceId: '', envExpectedSha: '',
    busy: false, error: '', notice: ''
  })
}

export function signature () {
  return [
    state.projectId, state.includeLogs, state.selectedObsId, state.envKind, state.busy, state.error, state.notice,
    state.workspace?.environments?.map(e => [e.id, e.expectedSha, e.latest?.id, e.latest?.comparison, e.latest?.smokeOutcome]),
    state.workspace?.gitAndCi?.map(g => [g.taskId, g.ciState, g.prState])
  ]
}

export async function load (projectId, { routeObs = null, force = false } = {}) {
  if (!projectId) return
  if (state.projectId !== projectId) {
    reset()
    state.projectId = projectId
  }
  if (routeObs?.id) state.selectedObsId = routeObs.id
  if (force || !state.workspace) {
    state.workspace = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/deployments`).catch(err => {
      state.error = err.message
      return state.workspace
    })
    const ws = state.workspace
    if (ws) {
      if (!state.envDeviceId && ws.devices.length) state.envDeviceId = (ws.devices.find(d => d.online) ?? ws.devices[0]).id
      if (!state.selectedObsId && ws.observations.length) state.selectedObsId = ws.observations[0].id
    }
  }
}

export function renderPage (project, rerender) {
  const { el } = ui
  const ws = state.workspace
  if (!ws) return [el('section', { class: 'ws-card' }, el('p', { class: 'hint', role: 'status' }, state.error || 'Loading Deployments & CI…'))]

  const envs = ws.environments ?? []
  const observations = ws.observations ?? []
  const devices = ws.devices ?? []
  const gitAndCi = ws.gitAndCi ?? []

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

  const nameIn = el('input', { value: state.envName, placeholder: 'production or preview', 'aria-label': 'Environment name' })
  nameIn.addEventListener('input', () => { state.envName = nameIn.value })
  const kindSel = el('select', { 'aria-label': 'Environment kind' },
    el('option', { value: 'preview' }, 'Preview'),
    el('option', { value: 'staging' }, 'Staging'),
    el('option', { value: 'production' }, 'Production'))
  kindSel.value = state.envKind
  kindSel.addEventListener('change', () => { state.envKind = kindSel.value })
  const urlIn = el('input', { type: 'url', value: state.envUrl, placeholder: 'https://nightshiftdev.app', 'aria-label': 'Environment base URL' })
  urlIn.addEventListener('input', () => { state.envUrl = urlIn.value })
  const devSel = el('select', { 'aria-label': 'Approved reader Mac' },
    devices.length ? devices.map(d => el('option', { value: d.id }, `${d.name}${d.online ? ' (online)' : ' (offline)'}`))
      : [el('option', { value: '' }, 'No paired Mac')])
  devSel.value = state.envDeviceId
  devSel.addEventListener('change', () => { state.envDeviceId = devSel.value })
  const shaIn = el('input', { value: state.envExpectedSha, placeholder: 'Expected full 40-char SHA (optional)', 'aria-label': 'Expected full SHA' })
  shaIn.addEventListener('input', () => { state.envExpectedSha = shaIn.value })
  const logsCb = el('input', { type: 'checkbox', checked: state.includeLogs || null })
  logsCb.addEventListener('change', () => { state.includeLogs = logsCb.checked })

  const envCard = el('section', { class: 'ws-card', 'aria-label': 'Environments and revision verification' },
    el('div', { class: 'ws-row wrap' },
      el('h2', {}, icon('activity', 15), ' Environments & Revision Verification (F110)'),
      el('span', { class: 'grow' }),
      el('label', { class: 'check' }, logsCb, ' Attach redacted probe logs')),
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && el('p', { class: 'note', role: 'status' }, state.notice),
    envs.length
      ? el('ul', { class: 'ws-list' }, envs.map(env => {
          const obs = env.latest
          const gateTone = obs?.qualifiesGate ? 'ok' : obs ? 'bad' : 'wait'
          return el('li', {},
            el('div', { class: 'g' },
              el('div', { class: 'ws-row wrap' },
                el('strong', {}, `${env.name} (${env.kind})`),
                el('a', { href: env.baseUrl, target: '_blank', rel: 'noopener noreferrer' }, env.baseUrl),
                obs && el('span', { class: `ws-chip ${obs.comparison === 'matched' ? 'ok' : obs.comparison === 'mismatch' ? 'bad' : 'wait'}` }, `SHA: ${obs.comparison}`),
                obs && el('span', { class: `ws-chip ${obs.smokeOutcome === 'Pass' ? 'ok' : obs.smokeOutcome === 'Failed' ? 'bad' : 'wait'}` }, `Smoke: ${obs.smokeOutcome}`),
                obs && el('span', { class: `ws-chip ${gateTone}` }, obs.qualifiesGate ? 'Gate passed' : 'Gate held')),
              el('small', {}, [
                `Reader Mac: ${env.readerDeviceName}${env.readerOnline ? '' : ' (offline)'}`,
                env.expectedSha ? `Expected ${env.expectedSha.slice(0, 12)}` : 'Expected SHA unset',
                obs?.observedSha ? `Served ${obs.observedSha.slice(0, 12)}` : obs ? 'Served SHA unknown' : 'Not observed yet',
                obs?.healthReady === true ? 'Health ready' : obs?.healthReady === false ? 'Health NOT ready' : null
              ].filter(Boolean).join(' · ')),
              obs?.reason && el('small', { class: 'error' }, obs.reason)),
            el('div', { class: 'actions' },
              el('button', {
                type: 'button', disabled: state.busy,
                onclick: () => runAction(async () => {
                  const res = await ui.api(`/api/environments/${encodeURIComponent(env.id)}/observe`, {
                    method: 'POST', body: { includeLogs: state.includeLogs }
                  })
                  state.selectedObsId = res.id
                }, `Observed ${env.name}.`)
              }, icon('refresh-cw', 12), ' Probe now'),
              obs && el('button', {
                type: 'button', class: 'plain',
                onclick: () => { state.selectedObsId = obs.id; rerender() }
              }, icon('terminal', 12), ' Logs')))
        }))
      : el('p', { class: 'hint' }, 'No project environments configured yet. Add a preview or production site below to verify served SHA and health.'),
    (() => {
      const f = el('form', { class: 'ws-form wb-block' },
        el('strong', {}, 'Configure named environment (read-only probes)'),
        el('div', { class: 'ws-fields' },
          el('label', {}, 'Name', nameIn),
          el('label', {}, 'Kind', kindSel),
          el('label', {}, 'Base URL', urlIn),
          el('label', {}, 'Reader Mac', devSel),
          el('label', {}, 'Expected full SHA', shaIn)),
        el('div', { class: 'actions' }, el('button', { type: 'submit', disabled: state.busy }, icon('plus', 13), ' Save environment')))
      f.addEventListener('submit', event => {
        event.preventDefault()
        if (!nameIn.value.trim() || !urlIn.value.trim()) return
        runAction(async () => {
          await ui.api(`/api/projects/${encodeURIComponent(project.id)}/environments`, {
            method: 'POST',
            body: {
              name: nameIn.value.trim(), kind: kindSel.value, baseUrl: urlIn.value.trim(),
              readerDeviceId: devSel.value || undefined, expectedSha: shaIn.value.trim() || undefined
            }
          })
          state.envName = ''
          state.envUrl = ''
        }, 'Environment saved.')
      })
      return f
    })())

  const selectedObs = observations.find(o => o.id === state.selectedObsId) ?? observations[0] ?? null
  const obsCard = selectedObs && el('section', { class: 'ws-card', 'aria-label': 'Environment observation detail' },
    el('h3', {}, `Observation: ${selectedObs.environmentName} `,
      el('span', { class: `ws-chip ${selectedObs.qualifiesGate ? 'ok' : 'bad'}` }, selectedObs.qualifiesGate ? 'Verified' : 'Not qualified')),
    el('dl', { class: 'identity-grid' },
      el('dt', {}, 'Expected full SHA'), el('dd', {}, el('code', {}, selectedObs.expectedSha || '—')),
      el('dt', {}, 'Observed served SHA'), el('dd', {}, el('code', {}, selectedObs.observedSha || '—')),
      el('dt', {}, 'Comparison'), el('dd', {}, selectedObs.comparison),
      el('dt', {}, 'Health readiness'), el('dd', {}, selectedObs.healthReady === true ? 'ready: true' : selectedObs.healthReady === false ? 'ready: false' : 'unknown'),
      el('dt', {}, 'Smoke checks'), el('dd', {}, `${selectedObs.smokeOutcome} — ${selectedObs.smokeSummary}`)),
    selectedObs.checkResults?.length > 0 && el('ul', { class: 'ci-check-list' }, selectedObs.checkResults.map(c => el('li', {},
      el('span', {}, `${c.id}: ${c.detail || ''}`),
      el('span', { class: `ws-chip ${c.status === 'ok' ? 'ok' : c.status === 'fail' ? 'bad' : 'wait'}` }, c.status)))),
    selectedObs.logs && el('pre', { class: 'wb-log', tabindex: '0' }, selectedObs.logs))

  const gitCiCard = el('section', { class: 'ws-card', 'aria-label': 'Git branches, PRs and required CI' },
    el('h3', {}, `Git, PR & Required CI (${gitAndCi.length})`),
    gitAndCi.length
      ? el('ul', { class: 'ws-list' }, gitAndCi.map(row => el('li', {},
          el('div', { class: 'g' },
            el('b', {}, `Task #${row.taskNumber} · ${row.title}`),
            el('small', {}, [
              row.repositoryName,
              row.branch ? `Branch ${row.branch}` : null,
              row.headCommit ? `SHA ${row.headCommit.slice(0, 12)}` : null,
              row.computerName
            ].filter(Boolean).join(' · '))),
          el('div', { class: 'actions' },
            row.prUrl && el('a', { class: 'button-link', href: row.prUrl, target: '_blank', rel: 'noopener noreferrer' }, `PR #${row.prNumber}`),
            row.ciState && el('span', { class: `ws-chip ${row.ciState === 'passed' ? 'ok' : row.ciState === 'failed' ? 'bad' : 'wait'}` }, `CI: ${row.ciState}`),
            el('button', { type: 'button', class: 'plain', onclick: () => ui.openProjectTask(row.taskId) }, 'Open')))))
      : el('p', { class: 'hint' }, 'No Git branches or PR deliveries recorded in this project yet.'))

  return [envCard, obsCard, gitCiCard].filter(Boolean)
}
