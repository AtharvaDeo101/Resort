import assert from 'node:assert/strict'
import { test } from 'node:test'
import { propertyOf } from '../property.ts'
import { addCharge, checkOut, checkIn, markRoom, type Result } from '../rules.ts'
import { sampleData } from '../sample.ts'
import type { Data } from '../types.ts'
import { activitiesFor, hourNow, lightAt, phaseOf } from './clock.ts'
import { keepMarks, movesBetween, partiesOf, peopleOf, roomsNow, seenNow, todayStatus } from './guests.ts'
import { bays, bayToStop, deskToRoom, driveOut, siteOf, stopToBay } from './site.ts'

const data = sampleData('2026-12-25')
const must = (r: Result): Data => {
  assert.ok(r.ok, r.ok ? '' : r.reason)
  return r.data
}

test('the clock is the resort’s, whatever the computer is set to', () => {
  assert.equal(hourNow(Date.UTC(2026, 11, 25, 13, 0)), 18.5)
  assert.deepEqual([5.9, 6, 9, 17, 19, 22].map(phaseOf), ['late', 'morning', 'day', 'evening', 'night', 'late'])
  for (let h = 0; h < 24; h += 0.1) for (const v of Object.values(lightAt(h)).flat()) assert.ok(v >= 0 && Number.isFinite(v))
  assert.equal(lightAt(12).lamps, 0)
  assert.equal(lightAt(21).lamps, 1)
})

test('two guests never do the same thing by day, and all sleep late at night', () => {
  for (let turn = 0; turn < 200; turn++)
    for (const hour of [7, 12, 18, 20]) {
      const four = activitiesFor(turn % 9, [false, false, false, true], hour, turn)
      assert.equal(new Set(four).size, 4)
      assert.ok(!activitiesFor(3, [false], hour, turn).includes('talk'))
    }
  assert.deepEqual(activitiesFor(1, [false, false, true], 2, 5), ['sleep', 'sleep', 'sleep'])
})

test('the people in a room are the guests registered in it', () => {
  const rooms = roomsNow(data)
  const all = partiesOf(data, {})
  const parties = all.filter((p) => p.place === 'room')
  const inRooms = data.bookings.filter((b) => b.status === 'Checked-in')
  assert.equal(parties.length, inRooms.length)
  for (const { booking: b } of parties) {
    assert.equal(peopleOf(b).length, b.adults + b.children)
    assert.equal(peopleOf(b).filter((p) => p.child).length, b.children)
    assert.equal(rooms.get(b.unitId)!.people, b.adults + b.children)
  }
  // Everyone else has only booked: the whole party when due, whoever booked when it is later
  for (const { booking: b, place, people, later } of all.filter((p) => p.place !== 'room')) {
    assert.equal(place, 'booked')
    assert.equal(b.status, 'Confirmed')
    assert.equal(!!later, b.checkIn > data.settings.demoDate)
    assert.equal(people.length, later ? 1 : b.adults + b.children)
  }
  for (const { state, people } of rooms.values()) if (state !== 'Occupied' && state !== 'Checkout due') assert.equal(people, 0)
})

test('the owner sees the same day as the records, with every room counted once', () => {
  const day = todayStatus(data, roomsNow(data))
  assert.equal(Object.values(day.count).reduce((a, b) => a + b, 0), data.units.length)
  assert.ok(day.toCome.every((b) => b.status === 'Confirmed' && b.checkIn <= data.settings.demoDate))
  assert.ok(day.toLeave.every((b) => b.status === 'Checked-in' && b.checkOut <= data.settings.demoDate))
  assert.equal(day.guests, data.bookings.filter((b) => b.status === 'Checked-in').reduce((n, b) => n + b.adults + b.children, 0))
})

test('people move only when the records do', () => {
  const due = data.bookings.find((b) => b.status === 'Confirmed' && b.checkIn <= '2026-12-25' && data.units.find((u) => u.id === b.unitId)!.clean && roomsNow(data).get(b.unitId)!.state === 'Check-in pending')!
  const start = seenNow(data, partiesOf(data, {}))
  assert.deepEqual(movesBetween(undefined, start), [])
  const marked = partiesOf(data, { [due.id]: 'arrived' })
  assert.deepEqual(movesBetween(start, seenNow(data, marked)), [{ id: due.id, from: 'booked', to: 'desk' }])
  const ids = Array.from({ length: due.adults }, (_, i) => ({ name: `Person ${i}`, idType: 'Passport' as const, last4: '1234' }))
  const inside = must(checkIn(data, due.id, ids))
  assert.deepEqual(movesBetween(seenNow(data, marked), seenNow(inside, partiesOf(inside, {}))), [{ id: due.id, from: 'desk', to: 'room' }])
  assert.deepEqual(keepMarks(inside, { [due.id]: 'arrived' }), {})
  const fed = must(addCharge(inside, due.id, { description: `${data.settings.extras.find((e) => e.food)!.name} × 2`, amount: 1000, gstRate: 18 }))
  assert.equal(seenNow(fed, partiesOf(fed, {})).food[due.id], (seenNow(inside, partiesOf(inside, {})).food[due.id] ?? 0) + 1)
})

test('a room is cleaned after check-out, and free again only when marked clean', () => {
  const paid = data.bookings.find((b) => b.status === 'Checked-in' && checkOut(data, b.id).ok)
  if (!paid) return
  const left = must(checkOut(data, paid.id))
  assert.equal(roomsNow(left).get(paid.unitId)!.state, 'Housekeeping')
  assert.notEqual(roomsNow(must(markRoom(left, paid.unitId, true))).get(paid.unitId)!.state, 'Housekeeping')
})

test('every room has its own place and a way to it, with cottages and gaps too', () => {
  const layouts = [propertyOf(data), propertyOf({ ...data, settings: { ...data.settings, layout: [
    { id: 'a', name: 'A', kind: 'Building', floors: [{ name: '1', rooms: ['101', '', '102'] }, { name: '2', rooms: ['201', '202', '203'] }] },
    { id: 'c', name: 'C', kind: 'Cottages', floors: [{ name: 'Row 1', rooms: ['F1', 'F2'] }, { name: 'Row 2', rooms: ['F3', 'F4'] }] },
  ] } })]
  for (const layout of layouts) {
    const site = siteOf(layout)
    assert.equal(site.spots.length, data.units.length)
    assert.equal(new Set(site.spots.map((s) => `${s.x.toFixed(1)}/${s.y}/${s.z}`)).size, site.spots.length)
    for (const s of site.spots) {
      const end = deskToRoom(site, s).at(-1)!
      assert.ok(Math.hypot(end[0] - s.x, end[2] - s.z) < 3 && end[1] === s.y)
    }
  }
  for (const bay of bays) assert.deepEqual([stopToBay(bay).at(-1), bayToStop(bay).at(-1)], [bay, driveOut[0]])
})
