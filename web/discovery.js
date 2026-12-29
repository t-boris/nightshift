// Discovery spaces: conversations and notes before a project exists, and what the owner makes of them.
import { field, form } from './work.js'

let ui
export function setup (helpers) { ui = helpers }

let selected = null

const $ = id => document.getElementById(id)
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

function spaceView (space) {
  const { el } = ui
  const groups = [['Proposed', 'proposed'], ['Approved', 'approved'], ['Deferred', 'deferred'], ['Not explored', 'unexplored'], ['Rejected', 'rejected']]
  return [
    el('h2', {}, space.title),
    el('p', { class: 'hint' }, `Private. A recording stays on the computer that made it and is removed once transcribed, at the latest after ${space.retention_hours} hours.`),
    el('details', {}, el('summary', {}, 'Record or add a file'),
      el('p', {}, 'On the computer, open the NightShift menu under Recordings, or run:'),
      el('pre', {}, `npm run executor -- record start --space ${space.id}\nnpm run executor -- record start --space ${space.id} --call --consent\nnpm run executor -- record add <file> --space ${space.id}\nnpm run executor -- record stop`)),
    recordingsView(space),
    el('section', {}, el('h3', {}, 'Sources'),
      space.sources.length ? space.sources.map(s => sourceView(space, s)) : el('p', {}, 'Nothing yet.'),
      el('details', {}, el('summary', {}, 'Add a note'),
        form(`note-${space.id}`, 'Add note', [
          field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
          field('Text (a blank line starts a new passage)', el('textarea', { name: 'body', rows: 6, required: true }))
        ], values => send(`/api/discoveries/${space.id}/notes`, values)))),
    el('section', {}, el('h3', {}, 'Requirements, questions and decisions'),
      groups.map(([label, status]) => {
        const lines = space.candidates.filter(c => c.status === status)
        return lines.length > 0 && el('div', {}, el('h4', {}, `${label} (${lines.length})`), lines.map(candidateView))
      }),
      el('details', {}, el('summary', {}, 'Add your own'),
        form(`line-${space.id}`, 'Add', [
          field('Kind', el('select', { name: 'kind' }, ['requirement', 'question', 'decision', 'contradiction'].map(k => el('option', {}, k)))),
          field('Text', el('textarea', { name: 'body', rows: 2, required: true }))
        ], values => send(`/api/discoveries/${space.id}/candidates`, values)))),
    promotion(space)
  ].filter(Boolean)
}

export async function renderDiscovery () {
  const { el, api, draw } = ui
  const { project } = ui.overview()
  const spaces = (await api('/api/discoveries')).spaces.filter(s => !project || s.project_id === project)
  if (!spaces.some(s => s.id === selected)) selected = spaces[0]?.id ?? null
  draw('discovery-list', [spaces, selected], () => $('discovery-list').replaceChildren(
    el('h2', {}, 'Discovery'),
    el('ul', {}, spaces.map(s => el('li', {},
      el('button', { class: s.id === selected ? '' : 'plain', onclick: () => { selected = s.id; ui.refresh() } },
        `${s.title}${s.proposed ? ` (${s.proposed} to review)` : ''}`)))),
    form('new-space', 'Start a space', [
      field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
      field('Keep an untranscribed recording at most, hours', el('input', { name: 'retentionHours', type: 'number', min: 1, max: 720, value: 72, required: true }))
    ], async values => { selected = (await send('/api/discoveries', { title: values.title, retentionHours: Number(values.retentionHours), projectId: project })).id })))
  if (!selected) return draw('discovery-detail', null, () => $('discovery-detail').replaceChildren())
  const space = await api(`/api/discoveries/${selected}`)
  const devices = ui.overview().devices.map(d => [d.id, d.online, d.agents?.map(a => a.available)])
  draw('discovery-detail', [space, devices, ui.overview().repositories], () => {
    // Opened sources stay open over a redraw.
    const open = new Set([...document.querySelectorAll('#discovery-detail details.source[open]')].map(d => d.dataset.source))
    $('discovery-detail').replaceChildren(...spaceView(space))
    for (const node of document.querySelectorAll('#discovery-detail details.source')) node.open = open.has(node.dataset.source)
  })
}
