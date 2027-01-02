// Copilot Cockpit surface on NightShift Workflows (Wave 1 REQ-002).
// Plan editor, ready-task selection, Launch Preview (account, Mac, agent, budget, concurrency = 1),
// sequential pilot queue, nested workflow steps, checks/PR/logs, pause/resume/stop and selective failure retry.
import { icon } from './icons.js'

let ui = null
const state = {
  projectId: null,
  workspace: null,
  selectedBatchId: '',
  batchDetail: null,
  selectedWorkItemIds: [],
  stepType: 'task',
  workflowId: '',
  deviceId: '',
  agent: '',
  budgetUsd: '',
  instruction: '',
  testCommand: '',
  editingPlanId: '',
  planName: '',
  planDescription: '',
  planBudget: '',
  planSteps: [],
  preview: null,
  launchKey: '',
  logTaskId: '',
  logState: null,
  busy: false,
  error: '',
  notice: ''
}

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: null, workspace: null, selectedBatchId: '', batchDetail: null,
    selectedWorkItemIds: [], stepType: 'task', workflowId: '', deviceId: '', agent: '',
    budgetUsd: '', instruction: '', testCommand: '', editingPlanId: '', planName: '',
    planDescription: '', planBudget: '', planSteps: [], preview: null, launchKey: '',
    logTaskId: '', logState: null, busy: false, error: '', notice: ''
  })
}

export function preselectWorkItems (itemIds = []) {
  state.selectedWorkItemIds = [...new Set(itemIds.filter(Boolean))]
  state.preview = null
  state.launchKey = ''
}

export function signature () {
  return [
    state.projectId, state.selectedBatchId, state.selectedWorkItemIds, state.stepType,
    state.workflowId, state.deviceId, state.agent, state.budgetUsd, state.editingPlanId,
    state.planName, state.planSteps, state.preview, state.busy, state.error, state.notice,
    state.logTaskId, state.logState,
    state.workspace?.batches?.map(b => [b.id, b.status, b.succeededSteps, b.failedSteps]),
    state.workspace?.plans?.map(p => [p.id, p.revision]),
    state.workspace?.readyItems?.map(i => [i.id, i.state]),
    state.batchDetail?.status, state.batchDetail?.steps?.map(s => [s.id, s.status, s.iteration, s.outputSha, s.childRun?.status])
  ]
}

export async function load (projectId, { routeBatch = null, force = false } = {}) {
  if (!projectId) return
  if (state.projectId !== projectId) {
    reset()
    state.projectId = projectId
  }
  if (routeBatch?.id) {
    state.selectedBatchId = routeBatch.id
    state.batchDetail = routeBatch
  }
  if (force || !state.workspace) {
    state.workspace = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/cockpit`).catch(err => {
      state.error = err.message
      return state.workspace
    })
    const ws = state.workspace
    if (ws) {
      if (!state.deviceId && ws.devices.length) state.deviceId = (ws.devices.find(d => d.online) ?? ws.devices[0]).id
      const dev = ws.devices.find(d => d.id === state.deviceId)
      if (!state.agent && dev?.agents?.length) state.agent = dev.agents[0].id
      if (!state.workflowId && ws.workflows.length) state.workflowId = ws.workflows[0].id
      if (!state.selectedBatchId && ws.batches.length) state.selectedBatchId = ws.batches[0].id
    }
  }
  if (state.selectedBatchId && (!state.batchDetail || state.batchDetail.id !== state.selectedBatchId || force)) {
    state.batchDetail = await ui.api(`/api/cockpit/batches/${encodeURIComponent(state.selectedBatchId)}`).catch(() => state.batchDetail)
  }
}

async function openTaskLog (taskId, rerender) {
  state.logTaskId = taskId
  state.logState = { loading: true, text: '' }
  rerender()
  try {
    const [task, out] = await Promise.all([
      ui.api(`/api/tasks/${encodeURIComponent(taskId)}`),
      ui.api(`/api/tasks/${encodeURIComponent(taskId)}/output?after=0`).catch(() => ({ outputs: [] }))
    ])
    const events = (task.events ?? []).map(ev => `[${ev.seq}] ${ev.kind}: ${ev.body?.data?.text || ev.body?.data?.command || ev.body?.data?.branch || ''}`.trim())
    const testOut = task.attempts?.at(-1)?.result?.test?.output ?? ''
    const raw = (out.outputs ?? []).map(o => o.output).join('\n')
    state.logState = {
      loading: false,
      taskNumber: task.number,
      text: [events.join('\n'), testOut ? `\n--- Test ---\n${testOut}` : '', raw ? `\n--- Output ---\n${raw}` : ''].filter(Boolean).join('\n') || 'No log lines recorded yet.'
    }
  } catch (err) {
    state.logState = { loading: false, text: err.message }
  }
  rerender()
}

const toneOf = status => ({
  succeeded: 'ok', passed: 'ok', running: 'run', active: 'run',
  queued: 'wait', paused: 'wait', waiting: 'wait',
  failed: 'bad', blocked: 'bad', stopped: 'bad'
}[status] ?? '')

export function renderPage (project, rerender) {
  const { el } = ui
  const ws = state.workspace
  if (!ws) {
    return [el('section', { class: 'ws-card' }, el('p', { class: 'hint', role: 'status' }, state.error || 'Loading Copilot Cockpit…'))]
  }

  const readyItems = (ws.readyItems ?? []).filter(i => ['ready', 'implementing'].includes(i.state))
  const allItems = ws.readyItems ?? []
  const devices = ws.devices ?? []
  const workflows = ws.workflows ?? []
  const plans = ws.plans ?? []
  const batches = ws.batches ?? []
  const selectedDevice = devices.find(d => d.id === state.deviceId) ?? devices[0] ?? null
  const agents = selectedDevice?.agents ?? [{ id: 'codex', name: 'Codex' }]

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

  const loadPlanIntoEditor = plan => {
    state.editingPlanId = plan.id
    state.planName = plan.name
    state.planDescription = plan.description || ''
    state.planBudget = plan.budgetUsd != null ? String(plan.budgetUsd) : ''
    state.planSteps = (plan.steps ?? []).map(s => ({
      key: s.key, title: s.title, workItemId: s.workItemId, stepType: s.stepType || 'task',
      workflowId: s.workflowId || '', instruction: s.instruction || '', testCommand: s.testCommand || '',
      agent: s.agent || '', exitCriteria: s.exitCriteria || '', maxRepairs: s.maxRepairs ?? '',
      prerequisites: s.prerequisites ?? []
    }))
    state.preview = null
    rerender()
  }

  const addPlanStep = () => {
    const idx = state.planSteps.length + 1
    const firstItem = readyItems[0] ?? allItems[0]
    state.planSteps = [...state.planSteps, {
      key: `step-${idx}`, title: firstItem ? firstItem.title.slice(0, 80) : `Step ${idx}`,
      workItemId: firstItem?.id ?? '', stepType: 'task', workflowId: workflows[0]?.id ?? '',
      instruction: '', testCommand: '', agent: state.agent || '', exitCriteria: '', maxRepairs: 2,
      prerequisites: idx > 1 ? [state.planSteps[idx - 2].key] : []
    }]
    rerender()
  }

  // 1. Ready tasks & quick launch / Launch Preview builder
  const devSelect = el('select', { 'aria-label': 'Execution Mac' },
    devices.length ? devices.map(d => el('option', { value: d.id }, `${d.name}${d.online ? ' (online)' : ' (offline)'}`))
      : [el('option', { value: '' }, 'No paired Mac')])
  devSelect.value = state.deviceId
  devSelect.addEventListener('change', () => { state.deviceId = devSelect.value; state.preview = null; rerender() })

  const agentSelect = el('select', { 'aria-label': 'Agent' },
    agents.map(a => el('option', { value: a.id }, a.name || a.id)))
  agentSelect.value = state.agent || agents[0]?.id || 'codex'
  agentSelect.addEventListener('change', () => { state.agent = agentSelect.value; state.preview = null; rerender() })

  const modeSelect = el('select', { 'aria-label': 'Step mode' },
    el('option', { value: 'task' }, 'Single task per item'),
    el('option', { value: 'workflow' }, 'Nested published workflow'))
  modeSelect.value = state.stepType
  modeSelect.addEventListener('change', () => { state.stepType = modeSelect.value; state.preview = null; rerender() })

  const wfSelect = el('select', { 'aria-label': 'Published workflow', disabled: state.stepType !== 'workflow' || !workflows.length },
    workflows.length ? workflows.map(w => el('option', { value: w.id }, `${w.name} v${w.versionNumber}`))
      : [el('option', { value: '' }, 'No published workflow')])
  wfSelect.value = state.workflowId
  wfSelect.addEventListener('change', () => { state.workflowId = wfSelect.value; state.preview = null; rerender() })

  const budgetInput = el('input', { type: 'number', min: '0.01', step: '0.01', value: state.budgetUsd, placeholder: 'Optional USD cap', 'aria-label': 'Budget cap USD' })
  budgetInput.addEventListener('input', () => { state.budgetUsd = budgetInput.value })

  const previewPayload = () => {
    const base = {
      deviceId: state.deviceId || undefined,
      agent: state.agent || agents[0]?.id || 'codex',
      budgetUsd: state.budgetUsd ? Number(state.budgetUsd) : undefined
    }
    if (state.editingPlanId && !state.selectedWorkItemIds.length) {
      return { ...base, planId: state.editingPlanId }
    }
    if (state.selectedWorkItemIds.length) {
      return {
        ...base,
        workItemIds: state.selectedWorkItemIds,
        stepType: state.stepType,
        workflowId: state.stepType === 'workflow' ? state.workflowId || undefined : undefined,
        instruction: state.instruction || undefined,
        testCommand: state.testCommand || undefined
      }
    }
    if (state.planSteps.length) {
      return { ...base, steps: state.planSteps }
    }
    return base
  }

  const doPreview = async (override = null) => runAction(async () => {
    const payload = override ?? previewPayload()
    state.preview = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/cockpit/preview`, {
      method: 'POST', body: payload
    })
    state.launchKey = crypto.randomUUID()
  })

  const confirmLaunch = async () => runAction(async () => {
    if (!state.preview) return
    const payload = previewPayload()
    const key = state.launchKey || crypto.randomUUID()
    state.launchKey = key
    const res = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/cockpit/batches`, {
      method: 'POST',
      body: state.preview.planId ? { planId: state.preview.planId, deviceId: payload.deviceId, agent: payload.agent, budgetUsd: payload.budgetUsd } : payload,
      headers: { 'Idempotency-Key': key }
    })
    state.selectedBatchId = res.id
    state.preview = null
    state.launchKey = ''
  }, 'Pilot batch launched with concurrency 1.')

  const selectorCard = el('section', { class: 'ws-card ck-selector', 'aria-label': 'Select ready work items' },
    el('div', { class: 'ws-row wrap' },
      el('h2', {}, icon('workflow', 15), ' Copilot Cockpit · Pilot Queue'),
      el('span', { class: 'ws-chip run' }, 'Concurrency: 1'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'plain', onclick: () => ui.setFacet('flows') }, icon('workflow', 13), ' Edit Workflows')),
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && el('p', { class: 'note', role: 'status' }, state.notice),
    el('div', { class: 'ws-fields' },
      el('label', {}, 'Execution Mac (own only)', devSelect),
      el('label', {}, 'Agent', agentSelect),
      el('label', {}, 'Step execution', modeSelect),
      el('label', {}, 'Workflow version', wfSelect),
      el('label', {}, 'Budget limit (USD)', budgetInput)),
    el('div', { class: 'wb-block' },
      el('strong', {}, `Ready work items (${readyItems.length})`),
      readyItems.length
        ? el('ul', { class: 'ws-list ck-ready-list' }, readyItems.map(item => {
            const checked = state.selectedWorkItemIds.includes(item.id)
            const cb = el('input', { type: 'checkbox', checked: checked || null, 'aria-label': `Select Item #${item.number}` })
            cb.addEventListener('change', () => {
              state.selectedWorkItemIds = cb.checked
                ? [...new Set([...state.selectedWorkItemIds, item.id])]
                : state.selectedWorkItemIds.filter(id => id !== item.id)
              state.preview = null
              rerender()
            })
            return el('li', { class: 'ck-ready-row' },
              el('label', { class: 'check ck-item-label' },
                cb,
                el('strong', { class: 'ck-item-num' }, `Item #${item.number}`),
                el('span', { class: 'ck-item-title', title: item.title }, item.title)),
              el('span', { class: 'ws-chip wait ck-item-state', title: item.state }, item.state),
              el('small', { class: 'ck-item-repo', title: item.repository_name }, item.repository_name))
          }))
        : el('p', { class: 'hint' }, 'No ready work items yet. Mark a work item ready in Work items or import a GitHub issue.')),
    el('div', { class: 'actions' },
      el('button', {
        type: 'button', disabled: state.busy || (!state.selectedWorkItemIds.length && !state.editingPlanId && !state.planSteps.length),
        onclick: () => doPreview()
      }, icon('eye', 13), ' Preview launch'),
      state.selectedWorkItemIds.length > 0 && el('button', {
        type: 'button', class: 'plain',
        onclick: () => { state.selectedWorkItemIds = []; state.preview = null; rerender() }
      }, 'Clear selection')))

  // 2. Launch Preview Card (Account, Mac, Agent, Budget, Concurrency = 1, Graphs, Feature Worktrees)
  const previewCard = state.preview && el('section', { class: 'ws-card ck-preview', role: 'region', 'aria-label': 'Launch preview' },
    el('div', { class: 'ws-row wrap' },
      el('h3', {}, `Launch Preview: ${state.preview.planName} (rev ${state.preview.planRevision})`),
      el('span', { class: `ws-chip ${state.preview.canLaunch ? 'ok' : 'bad'}` }, state.preview.canLaunch ? 'Ready to launch' : 'Blocked'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'ib', 'aria-label': 'Close preview', title: 'Close preview', onclick: () => { state.preview = null; rerender() } }, icon('x', 14))),
    el('dl', { class: 'identity-grid' },
      el('dt', {}, 'Initiator / Execution account'), el('dd', {}, state.preview.executionAccount?.name || 'Owner'),
      el('dt', {}, 'Computer (Mac)'), el('dd', {}, state.preview.computer ? `${state.preview.computer.name}${state.preview.computer.online ? ' (online)' : ' (offline)'}` : 'None'),
      el('dt', {}, 'Agent'), el('dd', {}, `${state.preview.agent?.name || 'codex'}${state.preview.agent?.available ? ' (ready)' : ' (unavailable)'}`),
      el('dt', {}, 'Budget cap'), el('dd', {}, state.preview.budgetUsd != null ? `$${state.preview.budgetUsd}` : (state.preview.projectBudgets?.length ? `${state.preview.projectBudgets.length} project limit(s) active` : 'Project defaults')),
      el('dt', {}, 'Concurrency'), el('dd', {}, `${state.preview.concurrency} task at a time (sequential pilot queue)`)),
    state.preview.blockers?.length > 0 && el('ul', { class: 'error', role: 'alert' }, state.preview.blockers.map(b => el('li', {}, b))),
    el('ol', { class: 'ws-list' }, (state.preview.steps ?? []).map(step => el('li', {},
      el('div', { class: 'g' },
        el('b', {}, `${step.ordinal}. ${step.title} `),
        el('span', { class: 'ws-chip' }, step.stepType === 'workflow' ? `Workflow ${step.workflowName} v${step.workflowVersionNumber} (max ${step.worstCaseIterations} rounds)` : 'Single task'),
        el('small', {}, `Item #${step.itemNumber} · Feature branch: ${step.featureWorkspace?.branch || 'auto'}${step.prerequisites?.length ? ` · After: ${step.prerequisites.join(', ')}` : ''}`),
        step.innerGraph?.steps?.length > 0 && el('small', {}, `Inner graph: ${step.innerGraph.steps.map(s => s.name || s.id).join(' → ')}`))))),
    el('div', { class: 'actions' },
      el('button', { type: 'button', disabled: state.busy || !state.preview.canLaunch, onclick: confirmLaunch }, icon('play', 13), ' Confirm & start pilot queue'),
      el('button', { type: 'button', class: 'plain', onclick: () => { state.preview = null; rerender() } }, 'Cancel')))

  // 3. Sequential Plan Editor (save & edit plan revisions)
  const planNameInput = el('input', { value: state.planName, placeholder: 'Wave 1 delivery plan', 'aria-label': 'Plan name' })
  planNameInput.addEventListener('input', () => { state.planName = planNameInput.value })
  const planBudgetInput = el('input', { type: 'number', min: '0.01', step: '0.01', value: state.planBudget, placeholder: 'Optional USD limit', 'aria-label': 'Plan budget USD' })
  planBudgetInput.addEventListener('input', () => { state.planBudget = planBudgetInput.value })

  const planEditorCard = el('section', { class: 'ws-card ck-plan-editor', 'aria-label': 'Cockpit plan editor' },
    el('div', { class: 'ws-row wrap' },
      el('h3', {}, 'Sequential plan editor'),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'plain', onclick: addPlanStep }, icon('plus', 13), ' Add step'),
      state.editingPlanId && el('button', { type: 'button', class: 'plain', onclick: () => { state.editingPlanId = ''; state.planName = ''; state.planSteps = []; rerender() } }, 'New plan')),
    plans.length > 0 && el('div', { class: 'ws-row wrap' },
      el('small', { class: 'hint' }, 'Saved plans:'),
      ...plans.map(p => el('button', {
        type: 'button', class: `plain${state.editingPlanId === p.id ? ' on' : ''}`,
        onclick: () => loadPlanIntoEditor(p)
      }, `${p.name} (rev ${p.revision} · ${p.steps?.length ?? 0} steps)`)),
      state.editingPlanId && el('button', {
        type: 'button', class: 'plain',
        onclick: () => doPreview({ planId: state.editingPlanId, deviceId: state.deviceId || undefined, agent: state.agent || undefined })
      }, icon('eye', 12), ' Preview saved plan')),
    el('div', { class: 'ws-fields' },
      el('label', {}, 'Plan name', planNameInput),
      el('label', {}, 'Plan budget cap (USD)', planBudgetInput)),
    state.planSteps.length > 0 && el('ol', { class: 'ws-list' }, state.planSteps.map((step, idx) => {
      const itemSel = el('select', { 'aria-label': `Step ${idx + 1} work item` },
        allItems.map(i => el('option', { value: i.id }, `#${i.number} (${i.state}) ${i.title.slice(0, 50)}`)))
      itemSel.value = step.workItemId
      itemSel.addEventListener('change', () => { step.workItemId = itemSel.value })

      const typeSel = el('select', { 'aria-label': `Step ${idx + 1} type` },
        el('option', { value: 'task' }, 'Task'),
        el('option', { value: 'workflow' }, 'Workflow'))
      typeSel.value = step.stepType
      typeSel.addEventListener('change', () => { step.stepType = typeSel.value; rerender() })

      const stepWfSel = el('select', { 'aria-label': `Step ${idx + 1} workflow`, hidden: step.stepType !== 'workflow' },
        workflows.map(w => el('option', { value: w.id }, `${w.name} v${w.versionNumber}`)))
      stepWfSel.value = step.workflowId || workflows[0]?.id || ''
      stepWfSel.addEventListener('change', () => { step.workflowId = stepWfSel.value })

      const cmdInput = el('input', { value: step.testCommand || '', placeholder: 'Check command (optional)', 'aria-label': `Step ${idx + 1} check command` })
      cmdInput.addEventListener('input', () => { step.testCommand = cmdInput.value })

      return el('li', {},
        el('div', { class: 'g' },
          el('div', { class: 'ws-row wrap' },
            el('code', {}, step.key), itemSel, typeSel, step.stepType === 'workflow' && stepWfSel, cmdInput)),
        el('button', {
          type: 'button', class: 'ib', title: 'Remove step', 'aria-label': `Remove step ${step.key}`,
          onclick: () => { state.planSteps = state.planSteps.filter((_, i) => i !== idx); rerender() }
        }, icon('trash-2', 13)))
    })),
    state.planSteps.length > 0 && el('div', { class: 'actions' },
      el('button', {
        type: 'button', disabled: state.busy,
        onclick: () => runAction(async () => {
          const body = {
            name: state.planName || 'Pilot plan',
            description: state.planDescription,
            budgetUsd: state.planBudget ? Number(state.planBudget) : null,
            steps: state.planSteps.map(s => ({ ...s, maxRepairs: s.maxRepairs ? Number(s.maxRepairs) : undefined }))
          }
          const path = state.editingPlanId
            ? `/api/projects/${encodeURIComponent(project.id)}/cockpit/plans/${encodeURIComponent(state.editingPlanId)}`
            : `/api/projects/${encodeURIComponent(project.id)}/cockpit/plans`
          const res = await ui.api(path, { method: state.editingPlanId ? 'PUT' : 'POST', body })
          state.editingPlanId = res.id
        }, 'Plan revision saved.')
      }, icon('check', 13), state.editingPlanId ? ' Save new revision' : ' Save plan')))

  // 4. Pilot Queue Batches & Selected Batch Inspector (stages, checks, PR, logs, selective retry)
  const batch = state.batchDetail
  const batchInspector = batch && el('section', { class: 'ws-card ck-batch-detail', 'aria-label': 'Active pilot batch' },
    el('div', { class: 'ws-row wrap' },
      el('h3', {}, `Batch ${batch.id.slice(-6)} · rev ${batch.planRevision} `, el('span', { class: `ws-chip ${toneOf(batch.status)}` }, batch.status)),
      el('small', {}, `${batch.initiator} · ${batch.device?.name} · ${batch.agent} · Concurrency ${batch.concurrency}`),
      el('span', { class: 'grow' }),
      batch.status === 'running' && el('button', {
        type: 'button', class: 'plain', disabled: state.busy,
        onclick: () => runAction(() => ui.api(`/api/cockpit/batches/${encodeURIComponent(batch.id)}/pause`, { method: 'POST' }), 'Batch paused.')
      }, icon('pause', 12), ' Pause'),
      batch.status === 'paused' && el('button', {
        type: 'button', disabled: state.busy,
        onclick: () => runAction(() => ui.api(`/api/cockpit/batches/${encodeURIComponent(batch.id)}/resume`, { method: 'POST' }), 'Batch resumed.')
      }, icon('play', 12), ' Resume'),
      ['running', 'paused'].includes(batch.status) && el('button', {
        type: 'button', class: 'plain danger', disabled: state.busy,
        onclick: () => runAction(() => ui.api(`/api/cockpit/batches/${encodeURIComponent(batch.id)}/stop`, { method: 'POST' }), 'Batch stopped.')
      }, icon('square', 12), ' Stop')),
    batch.reason && el('p', { class: 'note' }, batch.reason),
    el('ol', { class: 'ws-list ck-steps-list' }, (batch.steps ?? []).map(step => el('li', { class: step.current ? '' : 'stale' },
      el('div', { class: 'g' },
        el('div', { class: 'ws-row wrap' },
          el('strong', {}, `${step.ordinal}. ${step.title}`),
          step.iteration > 1 && el('span', { class: 'ws-chip' }, `Attempt ${step.iteration}`),
          !step.current && el('span', { class: 'ws-chip' }, 'superseded'),
          el('span', { class: `ws-chip ${toneOf(step.status)}` }, step.status),
          step.pullRequest && el('a', { href: step.pullRequest.url, target: '_blank', rel: 'noopener noreferrer' },
            `PR #${step.pullRequest.number} (${step.pullRequest.ciState || step.pullRequest.state})`)),
        el('small', {}, [
          `Item #${step.itemNumber}`,
          step.featureWorkspace ? `Worktree branch: ${step.featureWorkspace.branch}` : null,
          step.outputSha ? `SHA ${step.outputSha.slice(0, 12)}` : null,
          step.task?.test ? `Check exit ${step.task.test.exitCode}` : null
        ].filter(Boolean).join(' · ')),
        step.reason && el('p', { class: 'error' }, step.reason),
        step.childRun?.steps?.length > 0 && el('ul', { class: 'ci-check-list' }, step.childRun.steps.map(cs => el('li', {},
          el('span', {}, `${cs.step_id} (round ${cs.iteration})${cs.agent ? ` · ${cs.agent}` : ''}${cs.head_commit ? ` @ ${cs.head_commit.slice(0, 10)}` : ''}`),
          el('span', { class: `ws-chip ${toneOf(cs.status)}` }, cs.status))))),
      el('div', { class: 'actions' },
        step.task && el('button', {
          type: 'button', class: 'ib', title: `Open log for Task #${step.task.number}`, 'aria-label': `Open log for Task #${step.task.number}`,
          onclick: () => openTaskLog(step.task.id, rerender)
        }, icon('terminal', 13)),
        step.childRun && el('button', {
          type: 'button', class: 'plain',
          onclick: () => ui.openObject('run', step.childRun.id, project.id)
        }, `Run #${step.childRun.number}`),
        step.current && ['failed', 'stopped'].includes(step.status) && el('button', {
          type: 'button', disabled: state.busy,
          onclick: () => runAction(() => ui.api(`/api/cockpit/batches/${encodeURIComponent(batch.id)}/retry`, {
            method: 'POST', body: { stepKey: step.stepKey, confirmReconciled: true }
          }), `Retrying step "${step.title}" only.`)
        }, icon('rotate-ccw', 12), ' Retry failure'))))),
    state.logState && el('div', { class: 'wb-block' },
      el('div', { class: 'ws-row' },
        el('strong', {}, state.logState.loading ? 'Loading log…' : `Task #${state.logState.taskNumber || ''} log`),
        el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'ib', 'aria-label': 'Close log', onclick: () => { state.logState = null; state.logTaskId = ''; rerender() } }, icon('x', 13))),
      el('pre', { class: 'wb-log', tabindex: '0' }, state.logState.text)))

  const batchListCard = el('section', { class: 'ws-card', 'aria-label': 'Cockpit batches' },
    el('h3', {}, `Pilot batches (${batches.length})`),
    batches.length
      ? el('ul', { class: 'ws-list' }, batches.map(b => el('li', { class: b.id === state.selectedBatchId ? 'selected' : '' },
          el('button', {
            type: 'button', class: 'plain',
            onclick: () => { state.selectedBatchId = b.id; load(project.id, { force: true }).then(() => rerender()) }
          }, `Batch ${b.id.slice(-6)} · ${b.succeededSteps}/${b.totalSteps} done · ${b.deviceName}`),
          el('span', { class: `ws-chip ${toneOf(b.status)}` }, b.status))))
      : el('p', { class: 'hint' }, 'No pilot batches started yet. Select ready tasks above and open Launch Preview.'))

  return [selectorCard, previewCard, batchInspector, planEditorCard, batchListCard].filter(Boolean)
}
