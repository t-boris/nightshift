// What is stuck and what to do about it (F77). Shown on the Computers page, under the computer that is open.
let ui = null

export function setup (helpers) { ui = helpers }

const ago = since => since ? new Date(since).toLocaleString() : ''

/** What the service can do for the account, then what this computer has been doing for it. */
export function healthCard (health, deviceId) {
  const { el } = ui
  const { queue, computers, stalled } = health
  const computer = computers.find(c => c.id === deviceId)
  return el('section', { class: 'health-card' },
    el('h2', {}, 'Health'),
    el('p', {}, `${queue.waiting} waiting, ${queue.active} active` +
      (queue.waiting ? `, the oldest for ${Math.round(queue.oldestWaitingSeconds / 60)} min` : '')),
    stalled.length === 0 && el('p', {}, 'Nothing is stuck.'),
    el('ul', {}, stalled.map(s => el('li', {},
      el('strong', {}, s.summary),
      el('small', { class: 'block' }, s.step),
      el('small', { class: 'block' }, s.since ? `Since ${ago(s.since)} · ` : '', 'Reference ', el('code', {}, s.id))))),
    computer && el('p', {},
      el('strong', {}, computer.name), ` · ${computer.online ? 'online' : 'offline'}${computer.paused ? ' · paused' : ''}`,
      el('small', { class: 'block' },
        `Commands ${computer.commandsConfirmed} of ${computer.commandsSent} confirmed · events applied through ${computer.eventsApplied} · ` +
        `${computer.open} unfinished, ${computer.waiting} waiting`)))
}
