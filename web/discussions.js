// Project & task Discussions surface (Wave 1 Step 6).
// Scoped threads, immutable messages, recorded decisions & open questions (separate from Git publication),
// and atomic idempotent message-to-work-item conversion with backlinks.
import { icon } from './icons.js'
import { markdown } from './markdown.js'

let ui = null
const state = {
  projectId: null,
  threads: [],
  items: [],
  selectedThreadId: '',
  threadDetail: null,
  newTitle: '',
  newWorkItemId: '',
  newBody: '',
  replyBody: '',
  itemKind: 'decision',
  itemBody: '',
  busy: false,
  error: '',
  notice: ''
}

export function setup (helpers) { ui = helpers }

export function reset () {
  Object.assign(state, {
    projectId: null, threads: [], items: [], selectedThreadId: '', threadDetail: null,
    newTitle: '', newWorkItemId: '', newBody: '', replyBody: '', itemKind: 'decision',
    itemBody: '', busy: false, error: '', notice: ''
  })
}

export function openForWorkItem (workItemId) {
  state.newWorkItemId = workItemId || ''
  state.selectedThreadId = ''
}

export function signature () {
  return [
    state.projectId, state.selectedThreadId, state.itemKind, state.busy, state.error, state.notice,
    state.threads.map(t => [t.id, t.messageCount, t.decisionCount, t.openQuestions]),
    state.threadDetail?.messages?.map(m => [m.id, m.convertedWorkItem?.id]),
    state.threadDetail?.items?.map(i => [i.id, i.status, i.resolution])
  ]
}

export async function load (projectId, { routeThread = null, force = false } = {}) {
  if (!projectId) return
  if (state.projectId !== projectId) {
    reset()
    state.projectId = projectId
  }
  if (routeThread?.id) {
    state.selectedThreadId = routeThread.id
    state.threadDetail = routeThread
  }
  if (force || !state.threads.length) {
    const [disc, workItems] = await Promise.all([
      ui.api(`/api/projects/${encodeURIComponent(projectId)}/discussions`).catch(err => { state.error = err.message; return { threads: [] } }),
      ui.api(`/api/items?project=${encodeURIComponent(projectId)}`).catch(() => ({ items: [] }))
    ])
    state.threads = disc.threads ?? []
    state.items = workItems.items ?? []
    if (!state.selectedThreadId && state.threads.length) state.selectedThreadId = state.threads[0].id
  }
  if (state.selectedThreadId && (!state.threadDetail || state.threadDetail.id !== state.selectedThreadId || force)) {
    state.threadDetail = await ui.api(`/api/discussions/${encodeURIComponent(state.selectedThreadId)}`).catch(() => state.threadDetail)
  }
}

export function renderPage (project, rerender) {
  const { el } = ui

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

  const titleIn = el('input', { value: state.newTitle, placeholder: 'Topic or design question…', 'aria-label': 'Discussion title', 'data-keep': `disc-title-${project.id}` })
  titleIn.addEventListener('input', () => { state.newTitle = titleIn.value })
  const itemSel = el('select', { 'aria-label': 'Scope to work item' },
    el('option', { value: '' }, 'Whole project'),
    ...state.items.map(i => el('option', { value: i.id }, `Item #${i.number}: ${i.title.slice(0, 50)}`)))
  itemSel.value = state.newWorkItemId
  itemSel.addEventListener('change', () => { state.newWorkItemId = itemSel.value })
  const bodyIn = el('textarea', { rows: 2, placeholder: 'Opening message (optional)…', 'aria-label': 'Opening message', 'data-keep': `disc-body-${project.id}` }, state.newBody)
  bodyIn.addEventListener('input', () => { state.newBody = bodyIn.value })

  const createForm = el('form', { class: 'ws-card disc-new' },
    el('h2', {}, icon('messages-square', 15), ' Discussions'),
    state.error && el('p', { class: 'error', role: 'alert' }, state.error),
    state.notice && el('p', { class: 'note', role: 'status' }, state.notice),
    el('div', { class: 'ws-fields' },
      el('label', {}, 'Thread title', titleIn),
      el('label', {}, 'Scope', itemSel)),
    el('label', {}, 'Message', bodyIn),
    el('div', { class: 'actions' },
      el('button', { type: 'submit', disabled: state.busy }, icon('plus', 13), ' Start discussion')))
  createForm.addEventListener('submit', event => {
    event.preventDefault()
    if (!titleIn.value.trim()) return
    runAction(async () => {
      const created = await ui.api(`/api/projects/${encodeURIComponent(project.id)}/discussions`, {
        method: 'POST',
        body: { title: titleIn.value.trim(), workItemId: itemSel.value || undefined, body: bodyIn.value.trim() || undefined }
      })
      state.selectedThreadId = created.id
      state.newTitle = ''
      state.newBody = ''
    }, 'Discussion started.')
  })

  const threadList = el('section', { class: 'ws-card', 'aria-label': 'Discussion threads' },
    el('h3', {}, `Threads (${state.threads.length})`),
    state.threads.length
      ? el('ul', { class: 'ws-list' }, state.threads.map(t => el('li', { class: t.id === state.selectedThreadId ? 'selected' : '' },
          el('button', {
            type: 'button', class: 'plain',
            onclick: () => { state.selectedThreadId = t.id; load(project.id, { force: true }).then(() => rerender()) }
          }, t.title),
          el('div', { class: 'ws-row' },
            t.itemNumber && el('span', { class: 'ws-chip' }, `Item #${t.itemNumber}`),
            el('span', { class: 'ws-chip ok' }, `${t.decisionCount} dec`),
            t.openQuestions > 0 && el('span', { class: 'ws-chip wait' }, `${t.openQuestions} open Q`),
            el('small', {}, `${t.messageCount} msg`)))))
      : el('p', { class: 'hint' }, 'No discussions yet. Start one above for the project or a specific task.'))

  const thread = state.threadDetail
  const replyArea = el('textarea', { rows: 2, placeholder: 'Add a message to this thread…', 'aria-label': 'Reply message', 'data-keep': `disc-reply-${thread?.id || ''}` }, state.replyBody)
  replyArea.addEventListener('input', () => { state.replyBody = replyArea.value })

  const itemKindSel = el('select', { 'aria-label': 'Record kind' },
    el('option', { value: 'decision' }, 'Decision'),
    el('option', { value: 'question' }, 'Open question'),
    el('option', { value: 'rejected' }, 'Rejected option'))
  itemKindSel.value = state.itemKind
  itemKindSel.addEventListener('change', () => { state.itemKind = itemKindSel.value })
  const itemBodyIn = el('input', { value: state.itemBody, placeholder: 'Record a decision or open question…', 'aria-label': 'Decision or question text', 'data-keep': `disc-item-${thread?.id || ''}` })
  itemBodyIn.addEventListener('input', () => { state.itemBody = itemBodyIn.value })

  const detailCard = thread && el('section', { class: 'ws-card disc-detail', 'aria-label': `Discussion ${thread.title}` },
    el('div', { class: 'ws-row wrap' },
      el('h3', {}, thread.title),
      thread.item && el('button', {
        type: 'button', class: 'plain',
        onclick: () => ui.openObject('item', thread.item.id, project.id)
      }, icon('clipboard-list', 12), ` Item #${thread.item.number}: ${thread.item.title}`),
      el('span', { class: 'grow' }),
      el('small', {}, `Started by ${thread.authorName}`)),

    el('div', { class: 'wb-block' },
      el('strong', {}, `Decisions & open questions (${thread.items?.length ?? 0})`),
      el('p', { class: 'hint' }, 'Recorded on the server without modifying Git automatically.'),
      (thread.items ?? []).length > 0 && el('ul', { class: 'ws-list' }, thread.items.map(di => {
        const resInput = el('input', { placeholder: di.kind === 'question' ? 'Answer…' : 'Resolution note…', 'aria-label': `Resolve ${di.kind}` })
        return el('li', {},
          el('div', { class: 'g' },
            el('div', { class: 'ws-row wrap' },
              el('span', { class: `ws-chip ${di.status === 'resolved' ? 'ok' : di.kind === 'question' ? 'wait' : ''}` }, `${di.kind} · ${di.status}`),
              el('strong', {}, di.body)),
            di.resolution && el('small', {}, `Resolution: ${di.resolution}${di.resolverName ? ` (${di.resolverName})` : ''}`)),
          di.status === 'open' && el('div', { class: 'ws-row' },
            resInput,
            el('button', {
              type: 'button', class: 'plain', disabled: state.busy,
              onclick: () => runAction(() => ui.api(`/api/discussion-items/${encodeURIComponent(di.id)}`, {
                method: 'PATCH', body: { status: 'resolved', resolution: resInput.value.trim() || 'Confirmed' }
              }), `Resolved ${di.kind}.`)
            }, 'Resolve')))
      })),
      (() => {
        const f = el('form', { class: 'wb-inline-form' }, itemKindSel, itemBodyIn,
          el('button', { type: 'submit', class: 'plain', disabled: state.busy }, 'Record'))
        f.addEventListener('submit', event => {
          event.preventDefault()
          if (!itemBodyIn.value.trim()) return
          runAction(async () => {
            await ui.api(`/api/discussions/${encodeURIComponent(thread.id)}/items`, {
              method: 'POST', body: { kind: itemKindSel.value, body: itemBodyIn.value.trim() }
            })
            state.itemBody = ''
          }, 'Recorded in discussion.')
        })
        return f
      })()),

    el('div', { class: 'wb-block' },
      el('strong', {}, `Messages (${thread.messages?.length ?? 0})`),
      el('ul', { class: 'ws-list disc-messages' }, (thread.messages ?? []).map(msg => el('li', {},
        el('div', { class: 'g' },
          el('small', {}, `${msg.authorName} · ${new Date(msg.createdAt).toLocaleString()}`),
          el('div', { class: 'disc-md' }, markdown(el, msg.body))),
        msg.convertedWorkItem
          ? el('button', {
              type: 'button', class: 'plain',
              onclick: () => ui.openObject('item', msg.convertedWorkItem.id, project.id)
            }, icon('clipboard-list', 12), ` Item #${msg.convertedWorkItem.number}`)
          : el('button', {
              type: 'button', class: 'plain', disabled: state.busy,
              onclick: () => runAction(async () => {
                const res = await ui.api(`/api/discussion-messages/${encodeURIComponent(msg.id)}/convert`, { method: 'POST', body: {} })
                state.notice = res.existing ? `Already linked to Item #${res.number}.` : `Created linked Item #${res.number} from message.`
              })
            }, icon('plus', 12), ' Create work item')))),
      (() => {
        const f = el('form', { class: 'ws-form' }, replyArea,
          el('div', { class: 'actions' }, el('button', { type: 'submit', disabled: state.busy }, icon('send', 12), ' Post message')))
        f.addEventListener('submit', event => {
          event.preventDefault()
          if (!replyArea.value.trim()) return
          runAction(async () => {
            await ui.api(`/api/discussions/${encodeURIComponent(thread.id)}/messages`, {
              method: 'POST', body: { body: replyArea.value.trim() }
            })
            state.replyBody = ''
          })
        })
        return f
      })()))

  return [createForm, el('div', { class: 'ws-cols' }, threadList, detailCard || el('section', { class: 'ws-card' }, el('p', { class: 'hint' }, 'Select a discussion thread.')))]
}
