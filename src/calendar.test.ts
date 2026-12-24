import assert from 'node:assert/strict'
import test from 'node:test'
import { byDay, dayFacts, roomsInUse, monthWeeks, stack, weekStart } from './calendar.ts'
import { addDays, todaySummary } from './rules.ts'
import { sampleData } from './sample.ts'

test('weeks start on Sunday and cover the whole month', () => {
  assert.equal(weekStart('2026-12-23'), '2026-12-20')
  assert.equal(weekStart('2026-12-20'), '2026-12-20')
  assert.deepEqual(monthWeeks('2026-12'), ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'])
  assert.equal(monthWeeks('2026-02').length, 4) // starts on a Sunday, 28 days
  assert.equal(monthWeeks('2027-01').length, 6)
})

test('stays share a lane on a same-day turnover, never when they overlap, and are cut at the week edges', () => {
  const stay = (id: string, from: string, to: string) => ({ id, from, to })
  const placed = stack(
    [
      stay('before', '2026-12-10', '2026-12-19'),
      stay('long', '2026-12-18', '2026-12-30'),
      stay('first', '2026-12-21', '2026-12-23'),
      stay('next', '2026-12-23', '2026-12-24'),
      stay('after', '2026-12-27', '2026-12-28'),
    ],
    '2026-12-20',
    7,
  )
  assert.deepEqual(
    placed.map((p) => [p.item.id, p.lane, p.left, p.right, p.starts, p.ends]),
    [
      ['long', 0, 0, 14, false, false],
      ['first', 1, 3, 7, true, true],
      ['next', 1, 7, 9, true, true],
    ],
  )
})

test('the calendar counts today the same way as the Today screen', () => {
  const data = sampleData('2026-12-23')
  const drawn = data.bookings.filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')
  const facts = dayFacts(data, drawn, '2026-12-23')
  const today = todaySummary(data)
  assert.equal(facts.arrivals.filter((b) => b.status === 'Confirmed').length, today.arrivals.length)
  assert.equal(facts.departures.filter((b) => b.status === 'Checked-in').length, today.departures.length)
  assert.equal(new Set([...facts.arrivals, ...facts.departures, ...facts.staying]).size, facts.arrivals.length + facts.departures.length + facts.staying.length)
})

test('guests are listed under their day in order, today matches the Today screen, and late guests are under today', () => {
  const data = sampleData('2026-12-23')
  const now = todaySummary(data)
  const waiting = data.bookings.filter((b) => b.status === 'Confirmed')
  const staying = data.bookings.filter((b) => b.status === 'Checked-in')
  const arrivals = byDay(waiting, 'checkIn', '2026-12-23')
  const ids = (list: { id: string }[] = []) => list.map((b) => b.id).toSorted()
  assert.deepEqual(ids(new Map(arrivals).get('2026-12-23')), ids(now.arrivals))
  assert.deepEqual(ids(new Map(byDay(staying, 'checkOut', '2026-12-23')).get('2026-12-23')), ids(now.departures))
  const days = arrivals.map(([day]) => day)
  assert.deepEqual(days, days.toSorted())
  assert.equal(arrivals.flatMap(([, list]) => list).length, waiting.length)
  const next = addDays('2026-12-23', 1)
  const late = new Map(byDay(waiting, 'checkIn', next))
  assert.equal(late.has('2026-12-23'), false)
  for (const b of now.arrivals) assert.ok(late.get(next)!.includes(b))
})

test('rooms in use covers whole weeks up to today, matches the Today screen, and leaves out guests who never came', () => {
  const data = sampleData('2026-12-24')
  const nights = roomsInUse(data, 8)
  assert.equal(nights[0].date, '2026-11-01')
  assert.deepEqual(nights.at(-1), { date: '2026-12-24', rooms: todaySummary(data).occupied })
  const on = (date: string) => nights.find((n) => n.date === date)!.rooms
  // 101 was taken for two nights from 14 November and nothing else was
  assert.deepEqual(['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16'].map(on), [0, 1, 1, 0])
  const without = { ...data, bookings: data.bookings.filter((b) => b.status !== 'No-show') }
  assert.deepEqual(roomsInUse(without, 8), nights)
})
