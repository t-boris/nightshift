// The date arithmetic of the calls calendar. It runs in Node: the drawing is checked in a real browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, daysOf, eventsOn, hoursShown, layout, mondayOf, monthCells, sameDay, step, titleOf } from '../web/calendar.js'

const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min)
const event = (id, start, minutes = 60, extra = {}) => ({ id, title: id, start, minutes, ...extra })

test('a week starts on Monday, also when the date is a Sunday', () => {
  assert.deepEqual(mondayOf(at(2026, 12, 30, 15)), at(2026, 12, 28)) // a Wednesday
  assert.deepEqual(mondayOf(at(2027, 1, 3)), at(2026, 12, 28)) // a Sunday
  assert.deepEqual(mondayOf(at(2026, 12, 28)), at(2026, 12, 28))
  assert.deepEqual(daysOf('week', at(2026, 12, 30)).map(d => d.getDate()), [28, 29, 30, 31, 1, 2, 3])
})

test('a month is six whole weeks that begin on a Monday and hold the first and the last day', () => {
  for (const [year, month] of [[2026, 12], [2027, 2], [2026, 2], [2027, 5], [2024, 2]]) {
    const cells = monthCells(at(year, month, 15))
    assert.equal(cells.length, 42)
    assert.equal(cells[0].getDay(), 1)
    assert.ok(cells.some(d => sameDay(d, at(year, month, 1))))
    assert.ok(cells.some(d => sameDay(d, new Date(year, month, 0))), `last day of ${year}-${month}`)
  }
})

test('stepping keeps to the mode, over a year end and over a short month', () => {
  assert.deepEqual(step('day', at(2026, 12, 31), 1), at(2027, 1, 1))
  assert.deepEqual(step('week', at(2026, 12, 30), 1), at(2027, 1, 6))
  assert.deepEqual(step('week', at(2027, 1, 2), -1), at(2026, 12, 26))
  assert.deepEqual(step('month', at(2026, 12, 31), 1), at(2027, 1, 1))
  assert.deepEqual(step('month', at(2027, 1, 31), 1), at(2027, 2, 1))
  assert.deepEqual(step('month', at(2027, 1, 1), -1), at(2026, 12, 1))
})

test('summer time does not move a day: a week later is the same clock time', () => {
  // 2026-03-29 is the day Europe changes its clocks; the arithmetic is on dates, not on milliseconds.
  const monday = at(2026, 3, 23, 9, 30)
  const next = addDays(monday, 7)
  assert.equal(next.getDate(), 30)
  assert.equal(next.getHours(), 9)
  assert.equal(next.getMinutes(), 30)
})

test('events of a day come earliest first and only that day', () => {
  const list = [event('b', at(2026, 12, 30, 14)), event('a', at(2026, 12, 30, 9)), event('c', at(2026, 12, 31, 9)), event('late', at(2026, 12, 30, 23, 30))]
  assert.deepEqual(eventsOn(list, at(2026, 12, 30)).map(e => e.id), ['a', 'b', 'late'])
})

test('the hours shown cover every event and at least the working day', () => {
  assert.deepEqual(hoursShown([]), { from: 8, to: 19 })
  assert.deepEqual(hoursShown([event('early', at(2026, 12, 30, 6, 15))]), { from: 6, to: 19 })
  assert.deepEqual(hoursShown([event('late', at(2026, 12, 30, 21), 90)]), { from: 8, to: 23 })
  assert.deepEqual(hoursShown([event('night', at(2026, 12, 30, 23), 240)]), { from: 8, to: 24 })
  assert.deepEqual(hoursShown([event('note', at(2026, 12, 30, 3), 30, { allDay: true })]), { from: 8, to: 19 })
})

test('events at the same time stand side by side and a later one reuses a free lane', () => {
  const placed = layout([
    event('a', at(2026, 12, 30, 10), 60), event('b', at(2026, 12, 30, 10, 30), 60), event('c', at(2026, 12, 30, 11, 30), 30)
  ], 8)
  const by = Object.fromEntries(placed.map(p => [p.event.id, p]))
  assert.equal(by.a.lane, 0)
  assert.equal(by.b.lane, 1)
  assert.equal(by.c.lane, 0, 'a is over at 11:00, so its lane is free for c')
  assert.equal(by.a.lanes, 2)
  assert.equal(by.a.top, 2)
  assert.equal(by.a.span, 1)
})

test('a short call is drawn at least half an hour high, and a note with no time is not drawn on the grid', () => {
  const placed = layout([event('quick', at(2026, 12, 30, 9), 10), event('note', at(2026, 12, 30, 0), 30, { allDay: true })], 8)
  assert.equal(placed.length, 1)
  assert.equal(placed[0].span, 0.5)
})

test('titles name the week across a month and a year', () => {
  assert.match(titleOf('week', at(2026, 12, 30)), /28/)
  assert.match(titleOf('week', at(2026, 12, 30)), /2027/)
  assert.match(titleOf('month', at(2026, 12, 30)), /2026/)
})
