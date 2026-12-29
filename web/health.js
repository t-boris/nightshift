// What is stuck and what to do about it (F77).
let ui = null
const $ = id => document.getElementById(id)

export function setup (helpers) { ui = helpers }

const ago = since => since ? new Date(since).toLocaleString() : ''

export async function renderHealth () {
  const { el, api, draw } = ui
  const health = await api('/api/diagnostics')
  const { queue, computers, stalled } = health
  draw('health', { ...health, checkedAt: null }, () => $('health').replaceChildren(
    el('section', {}, el('h2', {}, 'Health'),
      el('p', {}, `${queue.waiting} waiting, ${queue.active} active` +
        (queue.waiting ? `, the oldest for ${Math.round(queue.oldestWaitingSeconds / 60)} min` : '')),
      stalled.length === 0 && el('p', {}, 'Nothing is stuck.'),
      el('ul', {}, stalled.map(s => el('li', {},
        el('strong', {}, s.summary),
        el('small', { class: 'block' }, s.step),
        el('small', { class: 'block' }, s.since ? `Since ${ago(s.since)} · ` : '', 'Reference ', el('code', {}, s.id)))))),
    el('section', {}, el('h2', {}, 'Computers'),
      computers.length === 0 && el('p', {}, 'No computer is paired.'),
      el('ul', {}, computers.map(c => el('li', {},
        el('strong', {}, c.name), ` · ${c.online ? 'online' : 'offline'}${c.paused ? ' · paused' : ''}`,
        el('small', { class: 'block' },
          `Commands ${c.commandsConfirmed} of ${c.commandsSent} confirmed · events applied through ${c.eventsApplied} · ${c.open} unfinished, ${c.waiting} waiting`)))))
  ))
}
