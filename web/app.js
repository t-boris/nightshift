// Cockpit (F55): one screen to launch, answer approvals, cancel and inspect. State lives in the service.
const $ = id => document.getElementById(id)
const DRAFT = 'nightshift.draft'
const POLL_MS = 1500
const ACTIVE = ['waiting', 'assigned', 'running']

let selected = location.hash.slice(1) || null
let overview = null
let timer = null
const rendered = {}

/** Build an element. Text is always inserted as text, never as markup. */
function el (tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'onclick') node.addEventListener('click', value)
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value)
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false))
  return node
}

async function api (path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || `Request failed (${response.status})`), { status: response.status })
  return result
}

/** Redraw a region only when its data changed, so selection, scrolling and open details survive polling. */
function draw (key, data, build) {
  const signature = JSON.stringify(data)
  if (rendered[key] === signature) return
  rendered[key] = signature
  build()
}

function show (signedIn) {
  $('login').hidden = signedIn
  $('app').hidden = !signedIn
  $('sign-out').hidden = !signedIn
}

async function refresh () {
  clearTimeout(timer)
  try {
    overview = await api('/api/overview')
    show(true)
    renderOverview()
    if (selected) renderTask(await api(`/api/tasks/${selected}`))
    $('connection').textContent = ''
  } catch (error) {
    if (error.status === 401) return show(false)
    // Keep the last confirmed view and say that it may be stale.
    $('connection').textContent = error.status === 404 ? error.message : 'Service unreachable. Showing the last saved view'
    if (error.status === 404) selected = null
  }
  timer = setTimeout(refresh, POLL_MS)
}

/** What the agent is doing, from the last step the computer confirmed. */
function stepLabel (item) {
  if (item.status === 'cancelling') return 'Stopping'
  if (item.approvals.length) return 'Waiting for your decision'
  return {
    started: 'Preparing the worktree',
    turn_started: 'Codex is working',
    approval_requested: 'Codex is working',
    approval_resolved: 'Codex is working',
    test_started: 'Running the test command',
    test_finished: 'Saving the result'
  }[item.step] ?? 'Waiting for the computer to start'
}

function outputLine (output) {
  if (!output?.text) return null
  const raw = String(output.text)
  const text = output.type === 'command' ? `$ ${raw}` : output.type === 'file_change' ? `Changed ${raw}` : raw
  return el('pre', { class: 'last-output' }, text.length > 600 ? `${text.slice(0, 600)}…` : text)
}

/** One card per running agent: step, last output, open question and a stop action. */
function activityCard (item) {
  return el('div', { class: 'activity' },
    el('div', { class: 'activity-head' },
      el('button', { class: 'plain', onclick: () => select(item.id) }, `#${item.number} ${item.instruction.slice(0, 80)}`),
      el('span', { class: `badge ${item.approvals.length ? 'waiting' : item.status}` }, stepLabel(item))),
    el('small', {}, `Codex on ${item.device} · ${item.repository}${item.branch ? ` · ${item.branch}` : ''} · started ${new Date(item.started_at).toLocaleTimeString()}`),
    outputLine(item.output),
    ...item.approvals.map(a => approvalCard(item, a)),
    item.status !== 'cancelling' && el('div', { class: 'actions' },
      el('button', { class: 'danger', onclick: () => act(() => api(`/api/tasks/${item.id}/cancel`, { method: 'POST' })) }, 'Stop')))
}

function renderOverview () {
  const { devices, repositories, tasks, active } = overview
  const device = devices.find(d => !d.revoked_at)
  draw('now', active, () => {
    $('now').replaceChildren(
      el('h2', {}, 'Running now'),
      ...(active.length ? active.map(activityCard) : [el('p', { class: 'hint' }, 'No agent is working.')]))
  })
  draw('devices', device ?? null, () => {
    $('devices').replaceChildren(device
      ? el('div', { class: 'device' },
          el('strong', {}, device.name),
          el('span', { class: `badge ${device.online ? 'succeeded' : 'waiting'}` }, device.online ? 'online' : 'offline'),
          device.online && !device.accepting && el('span', { class: 'badge waiting' }, 'paused'),
          el('small', {}, `${device.platform}${device.online && device.transport === 'https' ? ' · HTTPS requests' : ''}`),
          el('button', { class: 'plain danger', onclick: () => revoke(device) }, 'Revoke'))
      : el('p', { class: 'hint' }, 'No computer is paired.'))
    $('pair').hidden = Boolean(device)
    if (device) $('pairing').hidden = true
  })

  draw('repositories', repositories, () => {
    const current = $('repository').value
    $('repository').replaceChildren(...repositories.map(r =>
      el('option', { value: r.id }, `${r.name} (${r.default_branch}) — ${r.path}`)))
    if (repositories.some(r => r.id === current)) $('repository').value = current
    $('no-repositories').hidden = repositories.length > 0
  })

  draw('tasks', [tasks, selected], () => {
    $('tasks').replaceChildren(...tasks.map(t => el('li', { class: t.id === selected ? 'selected' : '' },
      el('button', { class: 'plain', onclick: () => select(t.id) },
        `#${t.number} ${t.instruction.slice(0, 70)}`),
      el('span', { class: `badge ${t.status}` }, t.pending_approvals ? 'needs approval' : t.status))))
  })
}

function select (id) {
  selected = id
  location.hash = id
  delete rendered.detail
  refresh()
}

async function act (work) {
  alertLine('')
  try {
    await work()
  } catch (error) {
    alertLine(error.message)
  }
  await refresh()
}

// Outcome of the last action. Polling leaves it in place; only the next action replaces it.
const alertLine = message => { $('notice').textContent = message }

function revoke (device) {
  if (!confirm(`Revoke "${device.name}"? Running work loses its authority.`)) return
  act(() => api(`/api/devices/${device.id}/revoke`, { method: 'POST' }))
}

function waitingNote (task) {
  if (task.status !== 'waiting') return null
  const online = overview.devices.some(d => d.online)
  const paused = overview.devices.some(d => d.online && !d.accepting)
  return el('p', { class: 'note' }, paused
    ? 'Waiting: new work is paused on the computer. Resume it in the NightShift menu.'
    : online
    ? 'Queued. It starts when the executor slot is free.'
    : 'Waiting for the paired computer. Nothing has been sent to any model.')
}

function approvalCard (task, approval) {
  const d = approval.detail
  return el('div', { class: 'approval' },
    el('h3', {}, approval.kind === 'command' ? 'Codex asks to run a command' : 'Codex asks to change files'),
    d.command && el('pre', {}, d.command),
    d.files?.length && el('pre', {}, d.files.join('\n')),
    d.network && el('p', {}, `Network access: ${d.network.protocol}://${d.network.host}`),
    d.grantRoot && el('p', {}, `Requested write access: ${d.grantRoot}`),
    d.cwd && el('small', {}, `in ${d.cwd}`),
    d.reason && el('p', {}, d.reason),
    el('div', { class: 'actions' },
      el('button', { onclick: () => answer(approval, 'accept') }, 'Allow once'),
      el('button', { class: 'danger', onclick: () => answer(approval, 'decline') }, 'Decline')))
}

const answer = (approval, decision) => act(() =>
  api(`/api/approvals/${approval.id}`, { method: 'POST', body: { decision, revision: approval.revision } }))

function resend (task) {
  act(async () => {
    const result = await api('/api/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': task.request_key },
      body: {
        repositoryId: task.repository_id, instruction: task.instruction,
        testCommand: task.test_command, baseRef: task.base_ref
      }
    })
    alertLine(result.existing ? 'Same request key: the original task was returned, nothing new was created' : 'Task created')
  })
}

function eventLine ({ kind, body, disposition }) {
  const d = body.data ?? {}
  const text = {
    started: `Worktree created on ${d.branch}`,
    turn_started: 'Codex turn started',
    progress: d.type === 'command' ? `Command (exit ${d.exitCode ?? '?'}): ${d.text}`
      : d.type === 'file_change' ? `Changed: ${d.text}` : d.text,
    approval_requested: 'Approval requested',
    approval_resolved: d.applied ? 'Decision delivered to Codex' : 'Decision or question was no longer valid',
    test_started: `Running: ${d.command}`,
    test_finished: `Test exited with code ${d.exitCode}`,
    worktree_removed: 'The worktree was removed from the computer. The task branch is kept'
  }[kind] ?? kind
  return el('li', { class: disposition === 'stale' ? 'stale' : '' }, disposition === 'stale' ? `(late) ${text}` : text)
}

function diffView (diff) {
  return el('pre', { class: 'diff' }, diff.split('\n').map(line => el('span', {
    class: line.startsWith('+') && !line.startsWith('+++') ? 'add'
      : line.startsWith('-') && !line.startsWith('---') ? 'remove'
        : line.startsWith('@@') ? 'hunk' : null
  }, line + '\n')))
}

function resultView (attempt) {
  const result = attempt?.result
  if (!result) return null
  return el('section', {},
    el('h3', {}, 'Result'),
    result.summary && el('p', { class: 'summary' }, result.summary),
    el('dl', {},
      el('dt', {}, 'Branch'), el('dd', {}, el('code', {}, result.branch ?? '—')),
      el('dt', {}, 'Base commit'), el('dd', {}, el('code', {}, result.baseCommit ?? '—')),
      el('dt', {}, 'Result commit'), el('dd', {}, el('code', {}, result.headCommit ?? '—')),
      el('dt', {}, 'Worktree'), el('dd', {}, result.worktreeRemoved
        ? 'removed, the branch holds the change'
        : el('code', {}, result.worktree ?? '—')),
      el('dt', {}, 'Test command'), el('dd', {}, el('code', {}, result.test?.command ?? 'not run')),
      el('dt', {}, 'Exit status'), el('dd', {}, result.test ? String(result.test.exitCode) : '—'),
      el('dt', {}, 'Tokens'), el('dd', {}, result.usage?.totalTokens?.toLocaleString() ?? 'not reported')),
    result.test?.output && el('details', {}, el('summary', {}, 'Test output'), el('pre', {}, result.test.output)),
    el('h3', {}, `Changed files (${result.files?.length ?? 0})`),
    el('ul', { class: 'files' }, (result.files ?? []).map(f => el('li', {}, el('code', {}, f.status), ' ', f.path))),
    result.diff && el('details', { open: true }, el('summary', {}, 'Diff'), diffView(result.diff)),
    result.diffTruncated && el('p', { class: 'note' }, 'The diff is truncated. Inspect the branch for the rest.'))
}

function renderTask (task) {
  draw('detail', [task, overview.devices.map(d => [d.online, d.accepting])], () => {
    const attempt = task.attempts.at(-1)
    const pending = task.approvals.filter(a => a.status === 'pending')
    $('detail').replaceChildren(
      el('h2', {}, `Task #${task.number} `, el('span', { class: `badge ${task.status}` }, task.status)),
      el('p', { class: 'instruction' }, task.instruction),
      el('p', {}, `${task.repository} · test: `, el('code', {}, task.test_command)),
      el('p', {}, el('small', {}, `Request ID ${task.request_key} · ${new Date(task.created_at).toLocaleString()}`)),
      ...[
        task.status_reason && el('p', { class: 'note' }, task.status_reason),
        waitingNote(task),
        ...pending.map(a => approvalCard(task, a)),
        el('div', { class: 'actions' },
          ACTIVE.includes(task.status) && el('button', {
            class: 'danger', onclick: () => act(() => api(`/api/tasks/${task.id}/cancel`, { method: 'POST' }))
          }, 'Cancel task'),
          el('button', { class: 'plain', onclick: () => resend(task) }, 'Resend same request')),
        resultView(attempt),
        task.events.length && el('section', {}, el('h3', {}, 'Timeline'), el('ol', {}, task.events.map(eventLine)))
      ].filter(Boolean))
  })
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault()
  $('login-error').textContent = ''
  try {
    await api('/api/session', { method: 'POST', body: { secret: $('secret').value.trim() } })
    $('secret').value = ''
    refresh()
  } catch (error) {
    $('login-error').textContent = error.message
  }
})

$('sign-out').addEventListener('click', () => act(() => api('/api/session', { method: 'DELETE' })))

$('pair').addEventListener('click', () => act(async () => {
  const { code, expiresAt } = await api('/api/pairing-codes', { method: 'POST' })
  $('pairing').hidden = false
  $('pairing').replaceChildren(
    el('p', {}, `Valid until ${new Date(expiresAt).toLocaleTimeString()}.`),
    el('p', {}, 'Code: ', el('strong', { class: 'code' }, code)),
    el('p', {}, `Enter it in the NightShift menu under Settings with the site ${location.origin}, or run:`),
    el('pre', {}, `npm run executor -- pair ${location.origin} ${code}\nnpm run executor -- start`))
}))

// The request key stays with the draft until the service confirms it, so a retry cannot create a second task.
$('task-form').addEventListener('submit', async event => {
  event.preventDefault()
  $('task-error').textContent = ''
  const body = {
    repositoryId: $('repository').value,
    instruction: $('instruction').value.trim(),
    testCommand: $('test-command').value.trim(),
    baseRef: $('base-ref').value.trim() || null
  }
  const signature = JSON.stringify(body)
  let draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null')
  if (draft?.signature !== signature) draft = { signature, key: crypto.randomUUID() }
  localStorage.setItem(DRAFT, JSON.stringify(draft))
  try {
    const task = await api('/api/tasks', { method: 'POST', body, headers: { 'Idempotency-Key': draft.key } })
    localStorage.removeItem(DRAFT)
    $('instruction').value = ''
    select(task.id)
  } catch (error) {
    $('task-error').textContent = error.status
      ? error.message
      : 'Not confirmed. Submit again: the same request ID is reused'
  }
})

addEventListener('hashchange', () => {
  if (location.hash.slice(1) && location.hash.slice(1) !== selected) select(location.hash.slice(1))
})

refresh()
