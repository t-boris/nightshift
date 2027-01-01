// Everything waiting for the owner: a count in the header, a panel, a pop-up for each new item and, when
// allowed, a system notification that also arrives with the site closed.
import { icon } from './icons.js'

let ui
const $ = id => document.getElementById(id)
const shown = { panel: new Map(), toasts: new Map() }
const dismissed = new Set()
let waiting = 0

/** A request to run or change something, or a question in words. */
export function card (approval, agent, place) {
  const { el } = ui
  const d = approval.detail
  const send = body => ui.act(() =>
    ui.api(`/api/approvals/${approval.id}`, { method: 'POST', body: { ...body, revision: approval.revision } }))

  // A request the project manager has is not the owner's yet; one it passed on says why.
  const manager = approval.routed_to === 'manager' && el('p', { class: 'hint' }, 'The project manager has this. You may answer it yourself.')
  const passed = approval.manager_note && el('p', { class: 'hint' }, `The project manager: ${approval.manager_note}`)

  if (approval.kind === 'question') {
    const inputs = d.questions.map(q => el('textarea', {
      rows: 2, maxlength: 4000, 'aria-label': q.question, placeholder: 'Your answer', 'data-keep': `${place}.${approval.id}.${q.id}`
    }))
    return el('div', { class: 'approval', 'data-approval': approval.id },
      el('h3', {}, `${agent} asks`),
      manager, passed,
      d.questions.map((q, i) => el('div', { class: 'asked' },
        el('p', {}, q.question),
        q.options.length > 0 && el('div', { class: 'actions' }, q.options.map(option => el('button', {
          type: 'button', class: 'plain', title: option.description ?? '', onclick: () => { inputs[i].value = option.label }
        }, option.label))),
        inputs[i])),
      el('div', { class: 'actions' },
        el('button', {
          onclick: () => send({ decision: 'accept', answers: Object.fromEntries(d.questions.map((q, i) => [q.id, inputs[i].value])) })
        }, 'Answer'),
        el('button', { class: 'plain', onclick: () => send({ decision: 'decline' }) }, 'Skip')))
  }

  return el('div', { class: 'approval', 'data-approval': approval.id },
    el('h3', {}, `${agent} asks to ${approval.kind === 'command' ? 'run a command' : 'change files'}`),
    manager, passed,
    d.command && el('pre', {}, d.command),
    d.files?.length && el('pre', {}, d.files.join('\n')),
    d.input && el('pre', {}, JSON.stringify(d.input, null, 2)),
    d.network && el('p', {}, `Network access: ${d.network.protocol}://${d.network.host}`),
    d.grantRoot && el('p', {}, `Requested write access: ${d.grantRoot}`),
    d.outsideWorktree && el('p', { class: 'hint' }, 'Points outside the working folder.'),
    d.cwd && el('small', {}, `in ${d.cwd}`),
    d.reason && el('p', {}, d.reason),
    el('div', { class: 'actions' },
      el('button', { onclick: () => send({ decision: 'accept' }) }, 'Allow once'),
      el('button', { class: 'danger', onclick: () => send({ decision: 'decline' }) }, 'Decline')),
    d.always && el('div', { class: 'always-options', role: 'group', 'aria-label': 'Always allow' },
      el('b', {}, 'Always allow ', d.always.files ? 'file changes' : d.always.exact ? 'this exact command' : `“${d.always.command} …”`,
        d.ruleComputer && ` on ${d.ruleComputer}`),
      el('div', { class: 'actions' },
        d.ruleProject && el('button', { class: 'plain always-project',
          onclick: () => send({ decision: 'accept', always: 'project', projectId: d.ruleProject.id }) }, `Only in ${projectLabel(d.ruleProject)}`),
        el('button', { class: 'plain always-computer', onclick: () => send({ decision: 'accept', always: true }) },
          'Everything on this computer'))))
}

/** The label a project has now among the owner's projects: two of one name are told apart. */
const projectLabel = ({ id, name }) => ui.overview().projects?.find(p => p.id === id)?.scope_label ?? name

/** How far an allowed request reaches from then on, in words; nothing for an answer recorded without it. */
export function reach (granted) {
  if (!granted) return ''
  if (granted.scope === 'computer') return ', always, everything on this computer'
  if (granted.scope !== 'project') return ' once'
  const known = ui.overview().projects?.find(p => p.id === granted.projectId)
  return `, always, only in ${known ? known.scope_label ?? known.name : 'a project that has since been deleted'}`
}

const summaryOf = q => q.kind === 'question'
  ? q.detail.questions[0]?.question ?? 'A question'
  : q.detail.command ?? q.detail.files?.join(', ') ?? 'A change of files'

function entries ({ questions, gates, calls = [], limits = [] }) {
  const { el } = ui
  return [
    ...questions.map(q => {
      const concierge = q.mode === 'concierge'
      const where = concierge ? `Concierge · ${q.computer}` : `Task #${q.task_number} · ${q.repository} · ${q.computer}`
      return {
        id: q.id, address: q.address,
        sig: JSON.stringify([q.revision, q.detail.always ?? null, q.detail.ruleProject && projectLabel(q.detail.ruleProject), q.routed_to ?? null, q.manager_note ?? null]),
        title: concierge ? `The concierge of ${q.computer} needs you` : `${ui.agentName(q.agent)} needs you: task #${q.task_number}`,
        body: summaryOf(q),
        build: place => el('div', { class: 'waiting-item' },
          el('button', { class: 'plain', onclick: () => ui.navigate(q.address) }, where),
          card(q, ui.agentName(q.agent), place))
      }
    }),
    ...calls.map(c => ({
      id: c.id, address: c.address, sig: '', expiry: c.expires_at,
      title: `Possible call on ${c.computer}`,
      body: `${c.apps.join(', ')} uses the microphone. Record it?`,
      build: () => callCard(c)
    })),
    ...limits.map(limit => {
      const title = `Plan limit reached on ${limit.name}`
      const body = limit.reset_at ? `Resets ${new Date(limit.reset_at).toLocaleString()}` : 'Reset time unknown'
      return {
        id: limit.id, address: limit.address, sig: JSON.stringify([title, body]), title, body,
        build: () => el('div', { class: 'waiting-item' }, el('div', { class: 'approval' },
          el('h3', {}, title),
          el('p', {}, body),
          el('button', { class: 'plain', onclick: () => ui.navigate(limit.address) }, `Open task #${limit.task_number}`)))
      }
    }),
    ...gates.map(g => ({
      id: `${g.run_id}.${g.step_id}`, address: g.address, sig: JSON.stringify([g.item, g.step_id]),
      title: `Workflow run ${g.run_number} waits for your approval`,
      body: `${g.item}: ${g.step_id}`,
      build: () => el('div', { class: 'waiting-item' },
        el('div', { class: 'approval' },
          el('h3', {}, `Run ${g.run_number}: ${g.step_id}`),
          el('p', {}, g.item),
          el('div', { class: 'actions' }, el('button', { onclick: () => ui.navigate(g.address) }, 'Open the run'))))
    }))
  ]
}

/** A computer noticed a call. Nothing is recorded before the owner answers here. */
export function renderNotice (call) {
  ui.draw('call-notice', call, () => {
    const view = call.state === 'asking' && !call.device_revoked ? callCard(call, true) : callStatusCard(call)
    $('waiting-page').replaceChildren(view)
  })
}

function callStatusCard (call) {
  const { el } = ui
  const where = call.answered_on === 'computer' ? ' on the computer' : call.answered_on === 'site' ? ' on the site' : ''
  const summary = {
    declined: `Not recorded. Answered${where}.`,
    expired: `This call notice expired before it was answered.${call.note ? ' ' + call.note : ''}`,
    accepted: `Recording accepted${where}.`,
    recording: 'This call is being recorded.',
    ended: 'Call recording finished.',
    failed: `Recording failed.${call.note ? ' ' + call.note : ''}`
  }[call.state] ?? (call.device_revoked ? 'The computer was revoked.' : `This call notice is ${call.state}.`)
  return el('div', { class: 'waiting-item', 'data-approval': call.id },
    el('div', { class: 'approval' },
      el('h3', { tabindex: '-1' }, `A call on ${call.computer}`),
      el('p', {}, `${(call.apps ?? []).join(', ')} used the microphone.`),
      el('p', { class: 'hint', role: 'status' }, summary),
      el('div', { class: 'actions' },
        call.discoveryId && el('button', {
          type: 'button',
          onclick: () => ui.openObject('call', call.discoveryId, call.discoveryProjectId ?? '')
        }, 'Open call'),
        el('button', { type: 'button', class: 'plain', onclick: () => ui.open('discovery') }, 'View calls'))))
}

function callCard (call, focused = false) {
  const { el } = ui
  const place = el('select', { 'aria-label': 'Where the call belongs' },
    el('option', { value: '' }, 'Outside of projects'),
    ...(ui.overview()?.projects ?? []).map(p => el('option', { value: p.id }, p.name)))
  const note = el('p', { class: 'hint', role: 'status' })
  const answer = async action => {
    note.textContent = ''
    try {
      const response = await ui.api(`/api/call-notices/${call.id}/answer`, { method: 'POST', body: { action, projectId: place.value || null } })
      if (response.discoveryId) ui.openObject('call', response.discoveryId, place.value)
      else if (focused) ui.open('discovery')
      else ui.refresh()
    } catch (error) {
      note.textContent = error.message
      ui.refresh()
    }
  }
  return el('div', { class: 'waiting-item', 'data-approval': call.id },
    el('div', { class: 'approval' },
      el('h3', { tabindex: '-1' }, `Possible call on ${call.computer}`),
      el('p', {}, `${call.apps.join(', ')} uses the microphone.`),
      el('p', { class: 'hint' }, 'If you record, tell everyone in the call that it is recorded and transcribed. Nothing is recorded before you answer.'),
      place,
      el('div', { class: 'actions' },
        el('button', { onclick: () => answer('record') }, 'Record'),
        el('button', { class: 'plain', onclick: () => answer('decline') }, 'Not now')),
      note))
}

/** Keep the nodes that are still wanted, so that what is being typed is never replaced. */
function sync (place, container, list, wrap) {
  const nodes = shown[place]
  for (const [id, item] of nodes) {
    if (!list.some(entry => entry.id === id)) { item.node.remove(); nodes.delete(id) }
  }
  for (const entry of list) {
    const existing = nodes.get(entry.id)
    if (existing && existing.sig === entry.sig) continue
    const node = wrap(entry, entry.build(place))
    if (existing) existing.node.replaceWith(node)
    else container.append(node)
    nodes.set(entry.id, { node, sig: entry.sig })
  }
}

function notify (entry) {
  if (!document.hidden || globalThis.Notification?.permission !== 'granted') return
  navigator.serviceWorker?.getRegistration().then(async registration => {
    // The same tag as the worker uses, so that one item is one notification.
    if (!registration || Date.parse(entry.expiry) <= Date.now()) return
    await registration.showNotification(entry.title, { body: entry.body.slice(0, 200), tag: entry.id, data: { address: entry.address, expiry: entry.expiry }, icon: '/icons/app-192.png' })
    if (entry.expiry) setTimeout(async () => {
      for (const notice of await registration.getNotifications({ tag: entry.id })) {
        if (notice.data?.expiry === entry.expiry) notice.close()
      }
    }, Math.max(0, Date.parse(entry.expiry) - Date.now()))
  }).catch(() => {})
}

export async function render () {
  const { el } = ui
  const open = await ui.api('/api/questions')
  // What is with a project manager is not for the owner yet: not counted, not announced.
  const list = entries({ ...open, questions: open.questions.filter(q => !q.routed_to) })
  waiting = list.length
  for (const entry of list) if (!shown.panel.has(entry.id)) notify(entry)
  $('inbox-count').textContent = String(waiting)
  $('inbox-count').hidden = !waiting
  document.title = waiting ? `(${waiting}) NightShift` : 'NightShift'
  $('inbox-empty').hidden = waiting > 0
  sync('panel', $('inbox-list'), list, (entry, node) => node)
  // At most three pop-ups at once. The rest are in the panel.
  // Not for what the page already shows: the pop-up would only cover it.
  const onPage = id => [...document.querySelectorAll(`[data-approval="${CSS.escape(id)}"]`)]
    .some(node => !node.closest('#toasts, #inbox') && node.offsetParent)
  // Keep the keyboard and Send button reachable in a full-screen conversation.
  // The inbox count and notifications still update there.
  const terminal = document.querySelector('#computers.terminal-open:not([hidden])')
  const popups = $('inbox').hidden && !terminal
    ? list.filter(entry => entry.address !== location.hash && !dismissed.has(entry.id) && !onPage(entry.id)).slice(0, 3)
    : []
  sync('toasts', $('toasts'), popups, (entry, node) => el('div', { class: 'toast', role: 'alertdialog', 'aria-label': entry.title },
    el('button', {
      class: 'close', title: 'Dismiss', 'aria-label': 'Dismiss',
      onclick: () => { dismissed.add(entry.id); ui.refresh() }
    }, icon('x', 12)),
    node))
}

export function toggle (open = $('inbox').hidden) {
  $('inbox').hidden = !open
  $('open-inbox').setAttribute('aria-expanded', String(open))
  offer()
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis

/** Say whether this browser already tells the owner with the site closed. */
async function offer () {
  if (!supported()) {
    $('push-on').hidden = true
    $('push-state').textContent = 'This browser cannot send notifications. On a phone, add the site to the home screen first.'
    return
  }
  const registration = await navigator.serviceWorker.getRegistration()
  const subscribed = Notification.permission === 'granted' && Boolean(await registration?.pushManager.getSubscription())
  $('push-on').hidden = subscribed
  $('push-state').textContent = subscribed
    ? 'This browser is notified, also when the site is closed.'
    : Notification.permission === 'denied' ? 'Notifications are blocked in the browser’s settings for this site.' : ''
}

async function enable () {
  await ui.act(async () => {
    if (await Notification.requestPermission() !== 'granted') return
    await navigator.serviceWorker.register('/sw.js')
    const registration = await navigator.serviceWorker.ready
    const { key } = await ui.api('/api/push')
    const subscription = await registration.pushManager.getSubscription() ??
      await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
      })
    await ui.api('/api/push', { method: 'PUT', body: { endpoint: subscription.endpoint } })
  })
  offer()
}

/** Signing out also stops the notifications of this browser. */
export async function forget () {
  const registration = await navigator.serviceWorker?.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return
  await ui.api('/api/push', { method: 'DELETE', body: { endpoint: subscription.endpoint } }).catch(() => {})
  await subscription.unsubscribe()
}

export function hide () {
  for (const nodes of Object.values(shown)) { for (const item of nodes.values()) item.node.remove(); nodes.clear() }
  $('inbox').hidden = true
  document.title = 'NightShift'
}

export function setup (helpers) {
  ui = helpers
  $('open-inbox').addEventListener('click', () => { toggle(); ui.refresh() })
  $('push-on').addEventListener('click', enable)
}
