// A calendar of calls: a day, a week or a month. The date arithmetic is plain functions (tested in Node); `view` draws
// it with the page's `el`. It knows nothing of the service: it is given events and tells what was picked.
import { icon } from './icons.js'

export const MODES = ['day', 'week', 'month']
const DEFAULT_FROM = 8
/** An event is drawn at least this tall, and the grid grows to hold it. */
const MIN_MINUTES = 30
const DEFAULT_TO = 19

export const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate())
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes())
export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
/** The Monday of the week a date is in. */
export const mondayOf = date => addDays(startOfDay(date), -((date.getDay() + 6) % 7))

/** The six weeks a month is drawn as, from the Monday on or before its first day. */
export function monthCells (anchor) {
  const first = mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1))
  return Array.from({ length: 42 }, (_, n) => addDays(first, n))
}

/** The days a mode shows. */
export function daysOf (mode, anchor) {
  if (mode === 'day') return [startOfDay(anchor)]
  if (mode === 'week') return Array.from({ length: 7 }, (_, n) => addDays(mondayOf(anchor), n))
  return monthCells(anchor)
}

/** One step back (-1) or forward (1). A month step keeps to a month: 31 January + 1 is February, not March. */
export function step (mode, anchor, direction) {
  if (mode === 'day') return addDays(anchor, direction)
  if (mode === 'week') return addDays(anchor, 7 * direction)
  return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1)
}

export function titleOf (mode, anchor) {
  const month = anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  if (mode === 'month') return month
  if (mode === 'day') return anchor.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const days = daysOf('week', anchor)
  const [from, to] = [days[0], days[6]]
  const short = { day: 'numeric', month: 'short' }
  return `${from.toLocaleDateString(undefined, short)} – ${to.toLocaleDateString(undefined, { ...short, year: 'numeric' })}`
}

/** The events that start on a day, earliest first. An event is `{ id, title, start: Date, minutes, allDay }`. */
export const eventsOn = (events, day) => events
  .filter(event => sameDay(event.start, day))
  .sort((a, b) => a.start - b.start || a.title.localeCompare(b.title))

/** The hours a day grid covers: 8 to 19 unless an event is outside that. */
export function hoursShown (events) {
  let from = DEFAULT_FROM
  let to = DEFAULT_TO
  for (const event of events) {
    if (event.allDay) continue
    from = Math.min(from, event.start.getHours())
    to = Math.max(to, Math.min(24, Math.ceil((event.start.getHours() * 60 + event.start.getMinutes() + Math.max(event.minutes, MIN_MINUTES)) / 60)))
  }
  return { from, to }
}

/**
 * Where the events of one day go: the hour of its top and its height counted from `from`, and a lane, so that events
 * at the same time stand side by side. A lane count is for the whole day.
 */
export function layout (dayEvents, from) {
  const lanes = []
  const placed = dayEvents.filter(event => !event.allDay).map(event => {
    const begin = event.start.getHours() * 60 + event.start.getMinutes()
    const end = begin + Math.max(event.minutes, MIN_MINUTES)
    let lane = lanes.findIndex(last => last <= begin)
    if (lane < 0) lane = lanes.length
    lanes[lane] = end
    return { event, lane, top: (begin - from * 60) / 60, span: (end - begin) / 60 }
  })
  return placed.map(item => ({ ...item, lanes: Math.max(lanes.length, 1) }))
}

/** Set sizes through the style object: the page forbids a style attribute. */
const place = (node, values) => {
  for (const [name, value] of Object.entries(values)) node.style.setProperty(name, String(value))
  return node
}

const hourLabel = hour => `${String(hour).padStart(2, '0')}:00`
const timeOf = date => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** How one event looks as a block: its title and, under it, `meta`. */
function block (el, event, onPick, extra = {}, short = false) {
  const node = el('button', {
    type: 'button', class: `cal-ev is-${event.state}${short ? ' short' : ''}`, title: `${event.title} · ${timeOf(event.start)}`,
    onclick: () => onPick(event)
  }, el('b', {}, event.title), event.meta && el('small', {}, event.meta))
  if (event.color) node.style.setProperty('--c', event.color)
  return place(node, extra)
}

function chip (el, event, onPick) {
  const node = el('button', { type: 'button', class: `cal-chip is-${event.state}`, title: event.title, onclick: () => onPick(event) },
    el('i', {}), event.title)
  if (event.color) node.style.setProperty('--c', event.color)
  return node
}

function timeGrid (el, { mode, anchor, events, now, onPick }) {
  const days = daysOf(mode, anchor)
  const { from, to } = hoursShown(days.flatMap(day => eventsOn(events, day)))
  const hours = Array.from({ length: to - from }, (_, n) => from + n)
  const grid = el('div', { class: `cal-grid ${mode}` })
  place(grid, { '--days': days.length, '--hours': hours.length })
  grid.append(el('div', { class: 'cal-corner' }))
  for (const day of days) {
    grid.append(el('div', { class: `cal-head${sameDay(day, now) ? ' today' : ''}` },
      day.toLocaleDateString(undefined, { weekday: 'short' }), el('b', {}, String(day.getDate()))))
  }
  // Events with a day and no time (a note) wait in a row of their own.
  const allDay = days.map(day => eventsOn(events, day).filter(event => event.allDay))
  if (allDay.some(list => list.length)) {
    grid.append(el('div', { class: 'cal-hour' }, 'note'))
    for (const list of allDay) grid.append(el('div', { class: 'cal-allday' }, list.map(event => chip(el, event, onPick))))
  }
  grid.append(el('div', { class: 'cal-hours' }, hours.map(hour => el('div', {}, hourLabel(hour)))))
  for (const day of days) {
    const column = el('div', { class: `cal-col${sameDay(day, now) ? ' today' : ''}` }, hours.map(() => el('div', {})))
    for (const item of layout(eventsOn(events, day), from)) {
      column.append(block(el, item.event, onPick, { '--top': item.top, '--span': item.span, '--lane': item.lane, '--lanes': item.lanes }, item.span < 0.75))
    }
    if (sameDay(day, now)) {
      const line = el('i', { class: 'cal-now' })
      const minutes = now.getHours() * 60 + now.getMinutes() - from * 60
      if (minutes >= 0 && minutes <= hours.length * 60) column.append(place(line, { '--top': minutes / 60 }))
    }
    grid.append(column)
  }
  return grid
}

function monthGrid (el, { anchor, events, now, onPick, onDay, compact }) {
  const grid = el('div', { class: `cal-month${compact ? ' compact' : ''}` })
  const monday = mondayOf(new Date(2024, 0, 1))
  for (let n = 0; n < 7; n++) grid.append(el('span', { class: 'cal-wd' }, addDays(monday, n).toLocaleDateString(undefined, { weekday: 'short' })))
  for (const day of monthCells(anchor)) {
    const list = eventsOn(events, day)
    const cell = el('div', {
      class: `cal-cell${day.getMonth() === anchor.getMonth() ? '' : ' other'}${sameDay(day, now) ? ' today' : ''}`,
      'data-day': `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    }, el('button', { type: 'button', class: 'cal-num', title: day.toLocaleDateString(), 'aria-label': `${day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${list.length ? `, ${list.length} ${list.length === 1 ? 'entry' : 'entries'}` : ''}`, 'data-focus': `cal-day-${day.getTime()}`, onclick: () => onDay(day) }, String(day.getDate())))
    if (compact) {
      if (list.length) {
        cell.append(el('span', { class: 'cal-dots' }, list.slice(0, 3).map(event => {
          const dot = el('i', { class: `is-${event.state}` })
          if (event.color) dot.style.setProperty('--c', event.color)
          return dot
        })))
      }
    } else {
      cell.append(...list.slice(0, 3).map(event => chip(el, event, onPick)))
      if (list.length > 3) cell.append(el('button', { type: 'button', class: 'cal-more', onclick: () => onDay(day) }, `+${list.length - 3} more`))
    }
    grid.append(cell)
  }
  return grid
}

/**
 * The bar over the calendar and the calendar. `state` is `{ mode, anchor }` and is changed through the callbacks:
 * `onChange({ mode, anchor })`, `onPick(event)`, `onDay(date)` (a day number was pressed).
 */
export function view ({ el, state, events, now = new Date(), onChange, onPick, onDay, compact = false }) {
  const { anchor } = state
  // The small calendar of the Discovery page is always a month, whatever the Calls page last showed.
  const mode = compact ? 'month' : state.mode
  const move = direction => onChange({ mode, anchor: step(mode, anchor, direction) })
  const bar = el('div', { class: 'cal-bar' },
    el('button', { type: 'button', class: 'ib', title: 'Earlier', 'aria-label': 'Earlier', 'data-focus': 'cal-earlier', onclick: () => move(-1) }, icon('chevron-left', 14)),
    el('button', { type: 'button', class: 'ib', title: 'Later', 'aria-label': 'Later', 'data-focus': 'cal-later', onclick: () => move(1) }, icon('chevron-right', 14)),
    el('strong', { class: 'cal-title' }, titleOf(mode, anchor)),
    el('button', { type: 'button', class: 'plain', 'data-focus': 'cal-today', onclick: () => onChange({ mode, anchor: startOfDay(now) }) }, 'Today'),
    el('span', { class: 'grow' }),
    !compact && el('span', { class: 'cal-modes', role: 'group', 'aria-label': 'Calendar' }, MODES.map(name => el('button', {
      type: 'button', class: name === mode ? 'on' : '', 'aria-pressed': String(name === mode), 'data-focus': `cal-mode-${name}`,
      onclick: () => onChange({ mode: name, anchor })
    }, name[0].toUpperCase() + name.slice(1)))))
  const body = mode === 'month' || compact
    ? monthGrid(el, { anchor, events, now, onPick, onDay: onDay ?? (() => {}), compact })
    : timeGrid(el, { mode, anchor, events, now, onPick })
  return el('div', { class: 'cal' }, bar, body)
}
