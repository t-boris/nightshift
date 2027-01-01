// Calls and notes: what was said, when, and what the owner makes of it. Inside a project they are its Calls on a
// calendar; outside any project this is Discovery, the door for ideas that have no project yet. The service keeps one
// kind of thing for both, a discovery space, and the page shows it as a call or a note.
import { field, form, starterLabel } from './work.js'
import * as calendar from './calendar.js'
import { icon } from './icons.js'
import { swatch } from './projects.js'

let ui
export function setup (helpers) { ui = helpers }

// The call that is open, the form open over the calendar ('plan', 'note' or 'record') and the day chosen in Discovery.
let selected = null
let panel = null
let chosenDay = null
// A delete is asked for by two presses; the first one is remembered here for a few seconds.
let armed = { id: null, at: 0 }
const defaultMode = matchMedia('(max-width: 800px)').matches ? 'day' : 'week'
const cal = { mode: defaultMode, anchor: calendar.startOfDay(new Date()) }

export function reset () {
  selected = null
  panel = null
  chosenDay = null
  armed = { id: null, at: 0 }
  const saved = ui.panel().get('calendar')
  cal.mode = saved?.mode ?? defaultMode
  cal.anchor = saved ? new Date(saved.anchor) : calendar.startOfDay(new Date())
}

const $ = id => document.getElementById(id)
const page = () => $('discovery-page')
const send = (path, body = {}, method = 'POST') => ui.api(path, { method, body })
const clock = ms => ms === null ? '' : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
const when = text => new Date(text).toLocaleString()
const SENDS_TO = { claude: 'Anthropic', codex: 'OpenAI', copilot: 'GitHub Copilot', antigravity: 'Google', cline: 'the provider set in Cline' }
const passageId = id => `passage-${id}`

/** Open the passage a line came from. */
function show (citation) {
  const node = $(passageId(citation.passageId))
  if (!node) return
  node.closest('details')?.setAttribute('open', '')
  node.scrollIntoView({ block: 'center' })
  node.classList.add('cited')
  setTimeout(() => node.classList.remove('cited'), 3000)
}

export function citationsView (candidate, open = show) {
  const { el } = ui
  return el('ul', { class: 'citations' }, candidate.citations.map(c => el('li', {},
    el('button', { type: 'button', class: 'plain', onclick: () => open(c) },
      [clock(c.startMs), c.speaker].filter(Boolean).join(' ') || `§${c.position}`),
    ' ', el('q', {}, c.quote),
    c.revoked && el('small', { class: 'error' }, ' withdrawn'),
    c.changed && !c.revoked && el('small', { class: 'error' }, ' the passage has been corrected since'))))
}

function recordingsView (space) {
  const { el } = ui
  if (!space.recordings.length) return null
  const state = r => {
    if (r.state === 'queued') return r.online ? 'waiting to be transcribed' : `waiting for ${r.computer}, which is offline`
    if (r.state === 'recording') return `recording on ${r.computer}`
    if (r.state === 'transcribing' && !r.online) return `transcription waits: ${r.computer} is offline`
    return r.state
  }
  const removal = r => {
    if (r.erasure === 'verified') return `removed from ${r.computer}, checked ${when(r.erased_at)}`
    if (r.erasure === 'failed') return `REMOVAL FAILED on ${r.computer}. It is tried again`
    const past = new Date(r.deadline) < new Date()
    return past ? `deadline ${when(r.deadline)} has passed. ${r.computer} has not confirmed removal` : `kept on ${r.computer} until transcribed, at the latest ${when(r.deadline)}`
  }
  return el('section', {}, el('h3', {}, 'Recordings'),
    el('ul', {}, space.recordings.map(r => el('li', {},
      el('strong', {}, r.title), ' ', el('span', { class: `badge ${r.state === 'transcribed' ? 'succeeded' : ['failed', 'expired'].includes(r.state) ? 'failed' : ''}` }, state(r)),
      el('small', { class: r.erasure === 'failed' ? 'block error' : 'block' }, `Recording ${removal(r)}`),
      r.note && el('small', { class: 'block' }, r.note)))))
}

function passageView (source, p) {
  const { el, act } = ui
  return el('li', { id: passageId(p.id) },
    el('small', {}, [clock(p.start_ms), p.speaker].filter(Boolean).join(' · ') || `§${p.position}`), ' ', p.body,
    !source.revoked_at && el('details', { class: 'inline' }, el('summary', {}, 'Correct'),
      form(`fix-${p.id}`, 'Save', [
        field('Speaker', el('input', { name: 'speaker', value: p.speaker, maxlength: 100 })),
        field('Text', el('textarea', { name: 'body', rows: 2, required: true }, p.body))
      ], values => send(`/api/passages/${p.id}`, values, 'PATCH'))),
    !source.revoked_at && el('button', {
      class: 'plain', title: 'Write your own line resting on this passage',
      onclick: () => {
        const text = prompt('What follows from this passage? It is added as a proposed requirement.', p.body)
        if (text) act(() => send(`/api/discoveries/${selected}/candidates`, { kind: 'requirement', body: text, passages: [p.id] }))
      }
    }, 'Cite'))
}

function sourceView (space, source) {
  const { el, act } = ui
  const current = space.analyses.filter(a => a.source_id === source.id)
  const read = current.find(a => a.revision === source.revision)
  const devices = ui.overview().devices.filter(d => !d.revoked_at)
  const offered = devices.flatMap(d => (d.agents ?? []).filter(a => a.available)
    .map(a => ({ value: `${d.id}|${a.id}`, label: `${a.name} on ${d.name} — sends the text to ${SENDS_TO[a.id]}` })))
  return el('details', { class: 'source', 'data-source': source.id },
    el('summary', {}, el('strong', {}, source.title), ` · ${source.kind}, revision ${source.revision}`,
      source.revoked_at && el('span', { class: 'badge failed' }, 'withdrawn')),
    el('ol', { class: 'passages' }, source.passages.map(p => passageView(source, p))),
    current.map(a => el('p', {}, el('small', {},
      `Revision ${a.revision} with ${a.agent} on ${a.computer}: ${a.state}${a.note ? ` — ${a.note}` : ''}` +
      ` · ${starterLabel(a.started_by)}` +
      (a.usage?.totalTokens ? ` · ${a.usage.totalTokens.toLocaleString()} tokens` : '') +
      (typeof a.cost?.usd === 'number' ? ` · $${a.cost.usd.toFixed(4)} API equivalent` : ''),
      a.state === 'queued' && devices.find(d => d.name === a.computer && !d.online) && ' · waits for the computer. Nothing has been sent'))),
    !source.revoked_at && (!read || read.state === 'failed') && (offered.length
      ? form(`read-${source.id}`, 'Propose requirements', [
          field('Read with', el('select', { name: 'with' }, offered.map(o => el('option', { value: o.value }, o.label))))
        ], values => {
          const [deviceId, agent] = values.with.split('|')
          return send(`/api/sources/${source.id}/analyses`, { deviceId, agent })
        })
      : el('p', { class: 'hint' }, 'No agent is ready on a paired computer.')),
    !source.revoked_at && el('button', {
      class: 'plain danger', onclick: () => act(() => send(`/api/sources/${source.id}/revoke`))
    }, 'Withdraw this source'))
}

function candidateView (candidate) {
  const { el, act } = ui
  const set = status => act(() => send(`/api/candidates/${candidate.id}`, { status }, 'PATCH'))
  return el('div', { class: 'review' },
    el('p', {}, el('span', { class: 'badge' }, candidate.kind), ' ', el('strong', {}, candidate.body),
      el('small', {}, ` · ${candidate.status} · ${candidate.origin === 'agent' ? 'proposed by an agent' : 'written by you'}`),
      candidate.stale && el('span', { class: 'badge failed' }, 'stale: its source changed'),
      candidate.work_item_id && el('small', {}, ` · in work item ${candidate.item_number}: ${candidate.item_title}`)),
    citationsView(candidate),
    !candidate.work_item_id && el('div', { class: 'actions' },
      [['approved', 'Approve'], ['rejected', 'Reject'], ['deferred', 'Defer'], ['unexplored', 'Not explored']]
        .filter(([status]) => status !== candidate.status)
        .map(([status, label]) => el('button', { class: 'plain', onclick: () => set(status) }, label)),
      el('button', {
        class: 'plain', onclick: () => {
          const body = prompt('Edit the wording', candidate.body)
          if (body) act(() => send(`/api/candidates/${candidate.id}`, { body }, 'PATCH'))
        }
      }, 'Edit')))
}

function promotion (space) {
  const { el } = ui
  const ready = space.candidates.filter(c => c.status === 'approved' && !c.work_item_id)
  const repositories = ui.overview().repositories
  if (!ready.length || !repositories.length) return null
  return el('section', {}, el('h3', {}, 'Promote approved scope'),
    el('p', { class: 'hint' }, `${ready.length} approved line(s) become one work item. Requirements become acceptance criteria. Rejected, deferred and unexplored lines and the sources stay here.`),
    form(`promote-${space.id}`, 'Create work item', [
      field('Folder that will see them', el('select', { name: 'repositoryId' }, repositories.map(r => el('option', { value: r.id }, `${r.name} on ${r.device}`)))),
      field('Kind', el('select', { name: 'kind' }, ['feature', 'bug'].map(k => el('option', {}, k)))),
      field('Title', el('input', { name: 'title', required: true, maxlength: 200 }))
    ], values => send(`/api/discoveries/${space.id}/promote`, { ...values, candidates: ready.map(c => c.id) })))
}

// Calls --------------------------------------------------------------------------------------------------------

const VENUES = [['zoom', 'Zoom'], ['meet', 'Google Meet'], ['teams', 'Teams'], ['phone', 'Phone'], ['person', 'In person'], ['other', 'Other']]
const venueName = venue => VENUES.find(([id]) => id === venue)?.[1] ?? ''
const venueIcon = space => space.recording_now ? 'circle-dot'
  : ({ zoom: 'video', meet: 'video', teams: 'video', phone: 'phone-call', person: 'users' })[space.venue] ?? (space.recordings ? 'circle-dot' : 'file-text')
const isoDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const dayName = date => date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const timeName = date => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const hhmm = date => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

/** live: being recorded now. recorded: has a recording that is not failed or expired. planned: has a start and no recording. note: neither. */
const stateOf = space => space.recording_now ? 'live' : space.heard ? 'recorded' : space.starts_at ? 'planned' : 'note'

function pillOf (space, now) {
  if (space.recording_now) return ['wait', 'recording']
  if (space.transcribing) return ['run', 'transcribing']
  if (space.proposed) return ['wait', `${space.proposed} to review`]
  const state = stateOf(space)
  if (state === 'recorded') return ['ok', 'done']
  if (state === 'planned') return ['', new Date(space.starts_at) > now ? 'planned' : 'not recorded']
  return ['', 'note']
}

const whenOf = space => {
  const at = new Date(space.happens_at)
  return stateOf(space) === 'note' ? dayName(at) : `${dayName(at)} ${timeName(at)}`
}

/** Calls as the calendar takes them. */
function eventsOf (spaces, now) {
  const projects = new Map(ui.overview().projects.map(p => [p.id, p]))
  return spaces.map(space => {
    const state = stateOf(space)
    const start = new Date(space.happens_at)
    const minutes = state === 'live' ? Math.max(Math.round((now - start) / 60000), 15)
      : state === 'recorded' ? Math.max(Math.round(space.recorded_ms / 60000), 15) : space.planned_minutes
    return {
      id: space.id, title: space.title, start, minutes, state, allDay: state === 'note', color: projects.get(space.project_id)?.color ?? '',
      meta: [venueName(space.venue), { live: 'recording now', planned: 'planned' }[state]].filter(Boolean).join(' · ')
    }
  })
}

const changeCalendar = next => {
  Object.assign(cal, next)
  ui.panel().put('calendar', cal)
  ui.refresh()
}
const openCall = id => ui.openObject('call', id)

const starting = new Set()
/** Makes a project of an idea and goes to it. A second press while the first is running does nothing. */
const startProject = space => ui.act(async () => {
  if (starting.has(space.id)) return
  starting.add(space.id)
  try {
    const { projectId } = await send(`/api/discoveries/${space.id}/project`, {})
    ui.openObject('call', space.id, projectId)
  } finally { starting.delete(space.id) }
})

function calendarOf (spaces, now, options = {}) {
  return calendar.view({
    el: ui.el, state: cal, events: eventsOf(spaces, now), now, onChange: changeCalendar, onPick: event => openCall(event.id),
    onDay: date => {
      if (options.compact) { chosenDay = chosenDay && calendar.sameDay(chosenDay, date) ? null : date; ui.refresh() } else changeCalendar({ mode: 'day', anchor: date })
    },
    ...options
  })
}

/** Deleting a call: two presses, so a click in passing does not do it. A call that is being recorded is stopped first. */
function removeButton (space, { label = false } = {}) {
  const { el, act } = ui
  const sure = armed.id === space.id
  const going = (space.recording_now ?? space.recordings?.filter(r => r.state === 'recording').length ?? 0) > 0
  const title = going ? 'A recording is going. Stop it first.' : 'Delete this call and everything said in it'
  return el('button', {
    type: 'button', class: sure ? 'danger' : label ? 'plain danger' : 'ib stop', disabled: going, title, 'aria-label': `Delete ${space.title}`,
    onclick: event => {
      event.stopPropagation()
      if (!sure) {
        armed = { id: space.id, at: Date.now() }
        setTimeout(() => { if (armed.id === space.id) { armed = { id: null, at: 0 }; ui.refresh() } }, 5000)
        return ui.refresh()
      }
      // A second press right after the first is a double click.
      if (Date.now() - armed.at < 700) return
      armed = { id: null, at: 0 }
      act(async () => {
        await send(`/api/discoveries/${space.id}`, undefined, 'DELETE')
        ui.forget('call', space.id)
        if (selected === space.id) openCall(null)
      })
    }
  }, icon('trash-2', 14), sure ? ' Press again to delete' : label ? ' Delete' : '')
}

function callRow (space, now, { project = false } = {}) {
  const { el } = ui
  const [kind, text] = pillOf(space, now)
  const owner = ui.overview().projects.find(p => p.id === space.project_id)
  // The row answers a click anywhere; the title is the real control, for the keyboard and for screen readers.
  return el('li', { class: 'link', onclick: () => openCall(space.id) },
    project && owner ? swatch(el('span', { class: 'ws-dot' }), owner.color) : icon(venueIcon(space), 16),
    el('div', { class: 'g' }, el('b', {}, el('button', { type: 'button', class: 'row-title', 'data-focus': `call-${space.id}`,
      onclick: event => { event.stopPropagation(); openCall(space.id) } }, space.title)),
    el('small', {}, [project && owner ? owner.name : null, whenOf(space), venueName(space.venue),
      space.sources ? `${space.sources} ${space.sources === 1 ? 'source' : 'sources'}` : null].filter(Boolean).join(' · '))),
    el('span', { class: `ws-chip ${kind}`.trim() }, text),
    removeButton(space))
}

/** What waits first: calls to come, soonest first, then the rest, newest first. */
function ordered (spaces, now) {
  // A call that is being recorded is shown first.
  const going = spaces.filter(s => s.recording_now > 0)
  spaces = spaces.filter(s => !going.includes(s))
  const coming = spaces.filter(s => stateOf(s) === 'planned' && new Date(s.happens_at) > now)
  const rest = spaces.filter(s => !coming.includes(s))
  return [...going, ...coming.sort((a, b) => new Date(a.happens_at) - new Date(b.happens_at)), ...rest]
}

// The forms over the calendar.

const venueSelect = () => ui.el('select', { name: 'venue' }, ui.el('option', { value: '' }, 'Not said'), VENUES.map(([id, name]) => ui.el('option', { value: id }, name)))

function panelOf (projectId) {
  const { el } = ui
  const done = id => { panel = null; if (id) openCall(id) }
  if (panel === 'plan') {
    return form('plan', 'Plan the call', [
      field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
      field('Day', el('input', { name: 'day', type: 'date', required: true, value: isoDay(cal.anchor) })),
      field('Time', el('input', { name: 'time', type: 'time', required: true, value: '10:00' })),
      field('Minutes', el('input', { name: 'minutes', type: 'number', min: 5, max: 720, required: true, value: 30 })),
      field('Where', venueSelect())
    ], async values => {
      await send('/api/discoveries', {
        title: values.title, startsAt: new Date(`${values.day}T${values.time}`).toISOString(),
        minutes: Number(values.minutes), venue: values.venue, projectId })
      done()
    })
  }
  if (panel === 'note') {
    return form('note-new', 'Save the note', [
      field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
      field('Text (a blank line starts a new passage)', el('textarea', { name: 'body', rows: 5, required: true }))
    ], async values => {
      const { id } = await send('/api/discoveries', { title: values.title, projectId })
      await send(`/api/discoveries/${id}/notes`, values)
      done(id)
    })
  }
  if (panel === 'record') {
    return el('div', {}, el('p', { class: 'hint' }, 'A computer records: this makes the call and shows how to start the recording there. The sound never leaves that computer.'),
      form('record-new', 'Make the call', [
        field('Title', el('input', { name: 'title', required: true, maxlength: 200, value: `Call ${new Date().toLocaleDateString()}` })),
        field('Where', venueSelect())
      ], async values => {
        const { id } = await send('/api/discoveries', { title: values.title, startsAt: new Date().toISOString(), venue: values.venue, projectId })
        done(id)
      }))
  }
  return null
}

const togglePanel = async name => {
  panel = panel === name ? null : name
  await ui.refresh()
  // A form that opens takes the cursor.
  if (panel) document.querySelector('#discovery-page .ws-panel input')?.focus()
}

function actionsOf () {
  const { el } = ui
  const button = (name, iconName, text, primary = false) => el('button', {
    type: 'button', class: `${primary ? '' : 'plain '}cal-action${panel === name ? ' on' : ''}`, 'aria-pressed': String(panel === name), onclick: () => togglePanel(name)
  }, icon(iconName, 14), ` ${text}`)
  return [button('plan', 'calendar-plus', 'Plan a call'), button('note', 'file-text', 'Note'), button('record', 'circle-dot', 'Record a call', true)]
}

// Pages --------------------------------------------------------------------------------------------------------

/** The Calls of the chosen project: a calendar, the calls, and what was found in them. */
function callsPage (project, spaces, proposals, total, now) {
  const { el, act } = ui
  const decide = (line, status) => act(() => send(`/api/candidates/${line.id}`, { status }, 'PATCH'))
  const panelNode = panelOf(project.id)
  return [
    el('div', { class: 'ws-top' }, el('h1', {}, el('span', { class: 'crumb' }, `${project.name} /`), ' Calls'), el('span', { class: 'grow' }), ...actionsOf()),
    panelNode && el('div', { class: 'ws-panel' }, panelNode),
    el('div', { class: 'ws-card cal-card' }, calendarOf(spaces, now)),
    el('div', { class: 'ws-cols' },
      el('div', { class: 'ws-card' }, el('h3', {}, 'Calls'),
        spaces.length
          ? el('ul', { class: 'ws-list' }, ordered(spaces, now).map(space => callRow(space, now)))
          : el('p', { class: 'hint' }, 'No call yet. Plan one, write a note or record a call.')),
      el('div', { class: 'ws-card' }, el('h3', {}, 'Found in the calls',
        total > 0 && el('span', { class: 'ws-chip wait' }, `${total} to review`)),
      proposals.length
        ? proposals.map(line => el('div', { class: 'proposal' },
          el('span', { class: 'kind' }, line.kind),
          el('div', { class: 'g' }, el('b', {}, line.body),
            el('small', {}, [line.call, line.quote ? `“${line.quote}”` : null].filter(Boolean).join(' · ')),
            line.stale && el('small', { class: 'error' }, 'Its source changed after this was proposed. Open the call to read it again.')),
          el('button', { type: 'button', class: 'ib go', title: 'Approve', 'aria-label': 'Approve', onclick: () => decide(line, 'approved') }, icon('check', 14)),
          el('button', { type: 'button', class: 'ib', title: 'Reject', 'aria-label': 'Reject', onclick: () => decide(line, 'rejected') }, icon('x', 14)),
          el('button', { type: 'button', class: 'ib', title: 'Decide later', 'aria-label': 'Decide later', onclick: () => decide(line, 'deferred') }, icon('clock', 14))))
        : el('p', { class: 'hint' }, 'Nothing waits for a decision. Open a call and ask an agent to read it, and what it proposes shows here.'),
      total > proposals.length && el('p', { class: 'hint' }, `The newest ${proposals.length} are shown. Decide these and the next ones appear.`)))
  ]
}

/** Discovery: only what belongs to no project yet. It is read here and moved into a project, or made into one. */
function discoveryPage (ideas, now) {
  const { el, act } = ui
  const onDay = space => !chosenDay || calendar.sameDay(new Date(space.happens_at), chosenDay)
  const shown = ideas.filter(onDay)
  const projects = ui.overview().projects
  const moveRow = space => {
    const row = callRow(space, now)
    const move = el('select', { 'aria-label': `Move ${space.title} to a project`, title: 'Move it into a project' },
      el('option', { value: '' }, 'Move to…'), projects.map(p => el('option', { value: p.id }, p.name)))
    move.addEventListener('click', event => event.stopPropagation())
    move.addEventListener('change', () => { if (move.value) act(() => send(`/api/discoveries/${space.id}`, { projectId: move.value }, 'PATCH')) })
    row.append(move, el('button', { type: 'button', class: 'plain', title: 'Make a project of it and move it in',
      onclick: event => { event.stopPropagation(); startProject(space) } }, icon('folder', 14), ' Start a project'))
    return row
  }
  return [
    el('div', { class: 'ws-top' }, icon('lightbulb', 17), el('h1', {}, 'Discovery', el('span', { class: 'crumb' }, '  before there is a project'))),
    chosenDay && el('p', { class: 'hint' }, `Only ${dayName(chosenDay)}. `,
      el('button', { type: 'button', class: 'plain', onclick: () => { chosenDay = null; ui.refresh() } }, 'Show every day')),
    el('div', { class: 'cal-split' },
      el('div', { class: 'ws-card' }, el('h3', {}, 'Ideas without a project', ideas.length > 0 && el('span', { class: 'ws-chip wait' }, String(ideas.length))),
        shown.length
          ? el('ul', { class: 'ws-list' }, ordered(shown, now).map(moveRow))
          : el('p', { class: 'hint' }, 'Nothing here. A call that belongs to no project waits here until it is moved into one or becomes one.')),
      el('div', { class: 'ws-card cal-card' }, calendarOf(ideas, now, { compact: true }),
        el('p', { class: 'hint' }, 'Each dot is a call or a note without a project. Press a day to see only that day.')))
  ]
}

// One call ------------------------------------------------------------------------------------------------------

function moveControls (space) {
  const { el, act } = ui
  const projects = ui.overview().projects
  return el('details', { class: 'ws-move', 'data-panel': 'move' }, el('summary', {}, icon('folder', 14), ' Move to another project'),
    form(`move-${space.id}`, 'Move', [
      field('Project', el('select', { name: 'projectId' },
        el('option', { value: '', selected: !space.project_id }, 'No project (Discovery)'),
        projects.map(p => el('option', { value: p.id, selected: p.id === space.project_id }, p.name))))
    ], async values => {
      await send(`/api/discoveries/${space.id}`, { projectId: values.projectId || null }, 'PATCH')
      if (values.projectId !== ui.overview().project) {
        ui.forget('call', space.id)
        ui.openObject('call', space.id, values.projectId)
      }
    }), !space.project_id && el('button', { type: 'button', class: 'plain', onclick: () => startProject(space) }, icon('folder', 14), ' Start a project of it'))
}

function detailsForm (space) {
  const { el } = ui
  const at = space.starts_at ? new Date(space.starts_at) : null
  return el('details', { 'data-panel': 'when' }, el('summary', {}, 'When and where'),
    form(`when-${space.id}`, 'Save', [
      field('Title', el('input', { name: 'title', required: true, maxlength: 200, value: space.title })),
      field('Day', el('input', { name: 'day', type: 'date', value: at ? isoDay(at) : '' })),
      field('Time', el('input', { name: 'time', type: 'time', value: at ? hhmm(at) : '' })),
      field('Minutes', el('input', { name: 'minutes', type: 'number', min: 5, max: 720, required: true, value: space.planned_minutes })),
      field('Where', el('select', { name: 'venue' }, el('option', { value: '', selected: !space.venue }, 'Not said'),
        VENUES.map(([id, name]) => el('option', { value: id, selected: id === space.venue }, name))))
    ], values => {
      if (Boolean(values.day) !== Boolean(values.time)) throw new Error('Give both the day and the time, or leave both empty.')
      return send(`/api/discoveries/${space.id}`, {
        title: values.title, minutes: Number(values.minutes), venue: values.venue,
        startsAt: values.day ? new Date(`${values.day}T${values.time}`).toISOString() : null
      }, 'PATCH')
    }),
    el('p', { class: 'hint' }, 'A call without a day and time is placed by its first recording, then by the day it was made.'))
}

/** The words of a call that is being recorded, as they are heard. The transcript of the whole recording replaces them. */
const liveLines = space => {
  const { el } = ui
  const lines = space.live ?? []
  return lines.length
    ? lines.map(l => el('p', {}, el('small', {}, clock(l.start_ms)), ' ', l.speaker && el('b', {}, `${l.speaker}: `), l.body))
    : [el('p', { class: 'hint' }, 'Waiting for the first words. They appear a few seconds after they are said.')]
}
const liveSignature = space => (space.live ?? []).map(l => l.id).join(',')

/** New words are put at the end of the list, without drawing the page again: what is being typed or shown stays. */
function refreshLive (space) {
  const box = page().querySelector('.live-lines')
  if (!box || box.dataset.signature === liveSignature(space)) return
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  box.replaceChildren(...liveLines(space))
  box.dataset.signature = liveSignature(space)
  if (atEnd) box.scrollTop = box.scrollHeight
}

function liveView (space) {
  const { el } = ui
  const going = space.recordings.some(r => r.state === 'recording')
  if (!going) return null
  const box = el('div', { class: 'live-lines', 'aria-live': 'polite', 'data-signature': liveSignature(space) }, liveLines(space))
  queueMicrotask(() => { box.scrollTop = box.scrollHeight })
  return el('section', { class: 'ws-card live' },
    el('h3', {}, el('i', { class: 'ws-state on' }), 'Live', el('span', { class: 'ws-chip bad' }, 'recording')),
    box,
    el('p', { class: 'hint' }, 'Words are read on the computer while the call goes on. The transcript of the whole recording replaces them when it ends, and is the one that counts.'))
}

// A link that has just been made is shown once: only its hash is kept.
let madeLink = null
// Files that are shown inline.
const opened = new Set()
const sizeOf = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`
const post = (path, body) => ui.api(path, { method: 'POST', body, headers: { 'idempotency-key': crypto.randomUUID() } })

/** An agent on the owner's computer for this call: it hears the call, answers on the side and makes pages and notes. */
function assistantView (space) {
  const { el } = ui
  const found = space.assistant
  const say = async (text, button) => {
    button.disabled = true
    try {
      await post(`/api/discoveries/${space.id}/assistant`, { text })
      line.value = ''
    } catch (error) {
      note.textContent = error.message
    }
    button.disabled = false
    ui.refresh()
  }
  const note = el('p', { class: 'error', role: 'alert' })
  const line = el('input', {
    type: 'text', maxlength: 4000, 'data-keep': `assistant-${space.id}`, 'aria-label': 'Write to the assistant',
    placeholder: found ? 'Tell the assistant what to do (for example: make a demo page of this)' : 'What should it do first? You can leave this empty'
  })
  const send = el('button', { type: 'button' }, found ? 'Send' : 'Start the assistant')
  send.addEventListener('click', () => say(line.value.trim(), send))
  line.addEventListener('keydown', event => { if (event.key === 'Enter') send.click() })
  const going = space.recordings.some(r => r.state === 'recording')
  return el('section', { class: 'ws-card assistant' },
    el('h3', {}, 'Assistant', found && el('span', { class: `ws-chip ${found.status === 'running' ? 'run' : ''}`.trim() }, found.status === 'running' ? 'working' : found.status === 'succeeded' ? 'idle' : found.status)),
    found
      ? el('p', { class: 'hint' }, `${found.agent ? ui.agentName(found.agent) : 'An agent'} on ${found.computer}. It works in the folder of this call and writes what you ask for there: pages, tables, notes.`)
      : el('p', { class: 'hint' }, 'An agent on your computer that hears the call as it goes, answers what you write on the side, and makes pages and notes. It is started by you and sees only this call. Its provider receives what the call says. When the call has ended, it writes the summary.'),
    el('div', { class: 'row' }, line, send),
    note,
    found && el('div', { class: 'row' },
      el('button', { type: 'button', class: 'plain', onclick: () => ui.openComputer(found.device_id, found.task_id) }, `Open the conversation on ${found.computer}`),
      going && el('button', { type: 'button', class: 'plain', onclick: async () => {
        await send2(`/api/discoveries/${space.id}/assistant/listening`, { on: !found.listening })
        ui.refresh()
      } }, found.listening ? 'Stop telling it what is said' : 'Tell it what is said again')))
}
const send2 = (path, body) => ui.api(path, { method: 'POST', body })

/** What the assistant made: opened in a sandbox that reaches nothing, shared only by a link the owner makes. */
function filesView (space) {
  const { el } = ui
  if (!space.files?.length) return null
  const url = file => `/api/discoveries/${space.id}/files/${file.id}?v=${encodeURIComponent(file.updated_at)}`
  const shown = file => {
    if (!opened.has(file.id)) return null
    if (file.mime === 'text/html') return el('iframe', { class: 'file-frame', src: url(file), sandbox: 'allow-scripts', title: file.name, loading: 'lazy' })
    if (file.mime.startsWith('image/')) return el('img', { class: 'file-image', src: url(file), alt: file.name })
    return el('iframe', { class: 'file-frame short', src: url(file), sandbox: '', title: file.name })
  }
  const share = async file => {
    try {
      const made = await send2(`/api/discoveries/${space.id}/files/${file.id}/share`, {})
      madeLink = { id: made.id, fileId: file.id, url: `${location.origin}${made.path}`, expiresAt: made.expiresAt }
    } catch (error) {
      madeLink = { fileId: file.id, error: error.message }
    }
    ui.refresh()
  }
  const revoke = async (file, link) => {
    await ui.api(`/api/discoveries/${space.id}/files/${file.id}/share/${link.id}`, { method: 'DELETE' })
    if (madeLink?.id === link.id) madeLink = null
    ui.refresh()
  }
  const copy = async link => { await navigator.clipboard?.writeText(link.url).catch(() => {}) }
  return el('section', { class: 'ws-card files' }, el('h3', {}, 'Files'),
    el('p', { class: 'hint' }, 'What the assistant wrote for this call. A page runs in a sandbox that cannot reach the network. Nothing is public until you press Share.'),
    space.files.map(file => el('div', { class: 'file' },
      el('div', { class: 'row' },
        el('strong', {}, file.name), el('small', {}, `${sizeOf(file.size)} · ${when(file.updated_at)}`), el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'plain', onclick: () => { if (opened.has(file.id)) opened.delete(file.id); else opened.add(file.id); ui.refresh() } }, opened.has(file.id) ? 'Hide' : 'Show'),
        el('a', { class: 'button plain', href: url(file), target: '_blank', rel: 'noopener' }, 'Open'),
        el('button', { type: 'button', class: 'plain', onclick: () => share(file) }, 'Share'),
        el('button', { type: 'button', class: 'plain danger', onclick: async () => { await ui.api(`/api/discoveries/${space.id}/files/${file.id}`, { method: 'DELETE' }); ui.refresh() } }, 'Delete')),
      madeLink?.fileId === file.id && madeLink.error && el('p', { class: 'error' }, madeLink.error),
      madeLink?.fileId === file.id && madeLink.url && el('p', { class: 'hint' }, 'The link, shown once: ', el('code', {}, madeLink.url), ' ',
        el('button', { type: 'button', class: 'plain', onclick: () => copy(madeLink) }, 'Copy')),
      file.shares.map(link => el('p', { class: 'hint' }, `A link works until ${when(link.expiresAt)}. `,
        el('button', { type: 'button', class: 'plain', onclick: () => revoke(file, link) }, 'Revoke'))),
      shown(file))))
}

function callPage (space, now) {
  const { el } = ui
  const groups = [['Proposed', 'proposed'], ['Approved', 'approved'], ['Deferred', 'deferred'], ['Not explored', 'unexplored'], ['Rejected', 'rejected']]
  const owner = ui.overview().projects.find(p => p.id === space.project_id)
  const [kind, text] = pillOf({ ...space, proposed: space.candidates.filter(c => c.status === 'proposed').length,
    recordings: space.recordings.length, heard: space.recordings.filter(r => !['failed', 'expired'].includes(r.state)).length,
    recording_now: space.recordings.filter(r => r.state === 'recording').length,
    transcribing: space.recordings.filter(r => ['queued', 'transcribing'].includes(r.state)).length }, now)
  const fresh = !space.recordings.length && !space.sources.length
  return [
    el('div', { class: 'ws-top' },
      el('button', { type: 'button', class: 'plain', onclick: () => openCall(null) },
        icon('chevron-left', 14), ui.overview().project ? ' Calls' : ' Discovery'),
      el('h1', {}, space.title), el('span', { class: `ws-chip ${kind}`.trim() }, text), el('span', { class: 'grow' }), moveControls(space), removeButton(space, { label: true })),
    el('div', { class: 'ws-card' },
      el('p', { class: 'hint' }, [venueName(space.venue), whenOf({ ...space, heard: space.recordings.filter(r => !['failed', 'expired'].includes(r.state)).length }), owner ? `in ${owner.name}` : 'no project']
        .filter(Boolean).join(' · ') + `. Private. A recording stays on the computer that made it and is removed once transcribed, at the latest after ${space.retention_hours} hours. Deleting the call erases what was said in it here and on the computer; a work item made from it keeps the line it was made from, without the quotation.`),
      detailsForm(space),
      el('details', { open: fresh, 'data-panel': 'record' }, el('summary', {}, 'Record or add a file'),
        el('p', {}, 'On the computer, open the NightShift menu under Recordings, or run:'),
        el('pre', {}, `npm run executor -- record start --space ${space.id}\nnpm run executor -- record start --space ${space.id} --call --consent\nnpm run executor -- record add <file> --space ${space.id}\nnpm run executor -- record list`))),
    liveView(space),
    assistantView(space),
    filesView(space),
    el('div', { class: 'cal-split call' },
      el('div', { class: 'ws-card' },
        recordingsView(space),
        el('section', {}, el('h3', {}, 'What was said'),
          space.sources.length ? space.sources.map(s => sourceView(space, s)) : el('p', { class: 'hint' }, 'Nothing yet.'),
          el('details', { 'data-panel': 'note' }, el('summary', {}, 'Add a note'),
            form(`note-${space.id}`, 'Add note', [
              field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
              field('Text (a blank line starts a new passage)', el('textarea', { name: 'body', rows: 6, required: true }))
            ], values => send(`/api/discoveries/${space.id}/notes`, values))))),
      el('div', { class: 'ws-card' },
        el('section', {}, el('h3', {}, 'Requirements, questions and decisions'),
          groups.map(([label, status]) => {
            const lines = space.candidates.filter(c => c.status === status)
            return lines.length > 0 && el('div', {}, el('h4', {}, `${label} (${lines.length})`), lines.map(candidateView))
          }),
          !space.candidates.length && el('p', { class: 'hint' }, 'Nothing proposed yet. Open a source and ask an agent to read it.'),
          el('details', { 'data-panel': 'line' }, el('summary', {}, 'Add your own'),
            form(`line-${space.id}`, 'Add', [
              field('Kind', el('select', { name: 'kind' }, ['requirement', 'question', 'decision', 'contradiction'].map(k => el('option', {}, k)))),
              field('Text', el('textarea', { name: 'body', rows: 2, required: true }))
            ], values => send(`/api/discoveries/${space.id}/candidates`, values)))),
        promotion(space)))
  ].filter(Boolean)
}

export async function renderDiscovery (space) {
  selected = space?.id
  const { draw } = ui
  const { project } = ui.overview()
  const address = project ? `/api/discoveries?project=${encodeURIComponent(project)}` : '/api/discoveries'
  const everything = (await ui.api(address)).spaces
  // Inside a project: its calls. At the top: only what belongs to no project.
  const spaces = project ? everything.filter(s => s.project_id === project) : everything.filter(s => !s.project_id)
  const page = $('discovery-page')
  const now = new Date()
  const clock = Math.floor(now / 60000)
  if (selected) {
    const devices = ui.overview().devices.map(d => [d.id, d.online, d.agents?.map(a => a.available)])
    // The words that are heard are not part of what makes the page: they are added to its list as they come.
    const drawn = await draw('discovery-page', ['call', { ...space, live: Boolean(space.live?.length) }, devices, ui.overview().repositories, ui.overview().projects.map(p => [p.id, p.name]), clock, armed.id, madeLink, [...opened]], () => {
      // Panels and sources that were open stay open over a redraw of the same call.
      const same = page.dataset.call === space.id
      const openPanels = new Set([...document.querySelectorAll('#discovery-page details[open]')].map(d => d.dataset.panel || d.dataset.source))
      page.replaceChildren(...callPage(space, now))
      page.dataset.call = space.id
      for (const node of page.querySelectorAll('details.source')) node.open = openPanels.has(node.dataset.source)
      if (same) for (const node of page.querySelectorAll('details[data-panel]')) node.open = openPanels.has(node.dataset.panel)
    })
    refreshLive(space)
    return drawn
  }
  const current = ui.overview().projects.find(p => p.id === project)
  if (project && current) {
    const { proposals, total } = await ui.api(`/api/proposals?project=${encodeURIComponent(project)}`)
    return draw('discovery-page', ['calls', project, current.name, current.color, spaces, proposals, total, cal.mode, cal.anchor.getTime(), panel, clock, armed.id],
      () => { delete page.dataset.call; page.replaceChildren(...callsPage(current, spaces, proposals, total, now).filter(Boolean)) })
  }
  return draw('discovery-page', ['discovery', spaces, ui.overview().projects.map(p => [p.id, p.name, p.color]), cal.mode, cal.anchor.getTime(), panel, chosenDay?.getTime(), clock, armed.id],
    () => { delete page.dataset.call; page.replaceChildren(...discoveryPage(spaces, now).filter(Boolean)) })
}
