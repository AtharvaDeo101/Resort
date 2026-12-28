import assert from 'node:assert/strict'
import { test } from 'node:test'
import { propertyOf } from '../property.ts'
import { sampleData } from '../sample.ts'
import type { Data } from '../types.ts'
import { type Marks, partiesOf, roomsNow, type Seen, seenNow } from './guests.ts'
import { createLife } from './life.ts'
import { reception, siteOf } from './site.ts'

const data = sampleData('2026-12-25')
const site = siteOf(propertyOf(data))
const guests = (d: Data) => d.bookings.filter((b) => b.status === 'Checked-in').reduce((n, b) => n + b.adults + b.children, 0)
const isIn = (id: string) => data.bookings.find((b) => b.id === id)!.status === 'Checked-in'

function begin() {
  const news: string[] = []
  const life = createLife(site, (text) => news.push(text))
  life.setHour(12, 0)
  let before: Seen | undefined
  return {
    life,
    news,
    show(d: Data, marks: Marks = {}) {
      const parties = partiesOf(d, marks)
      const now = seenNow(d, parties)
      life.sync(roomsNow(d), parties, now, before)
      before = now
    },
    pass(seconds: number) {
      for (let t = 0; t < seconds; t += 0.05) life.update(0.05)
    },
    of: (id: string) => [...life.agents.values()].filter((a) => a.bookingId === id),
    guests: () => [...life.agents.values()].filter((a) => a.bookingId && isIn(a.bookingId)).length,
  }
}
const inside = (at: { x: number; z: number }) => Math.abs(at.x - reception.x) < reception.wide / 2 && Math.abs(at.z - reception.z) < reception.deep / 2

test('as many people as the records say, each near their own room, all day long', () => {
  const s = begin()
  s.show(data)
  assert.equal(s.guests(), guests(data))
  for (const hour of [7, 12, 18, 20, 2]) {
    s.life.setHour(hour, 0)
    s.pass(100)
    assert.equal(s.guests(), guests(data))
    for (const a of s.life.agents.values()) {
      if (!a.bookingId || !isIn(a.bookingId)) continue
      const spot = site.spots.find((r) => r.id === a.room)!
      assert.ok(Math.abs(a.at.x - spot.x) < 2.5 && Math.abs(a.at.z - spot.z) < 4.6 && Math.abs(a.at.y - spot.y) < 1, `${a.id} is away from ${a.room} at ${hour}`)
    }
  }
  assert.deepEqual(s.news, [])
})

test('several parties come at once, one car at the door at a time, and all reach reception', () => {
  const s = begin()
  s.show(data)
  const due = data.bookings.filter((b) => b.status === 'Confirmed' && b.checkIn <= data.settings.demoDate)
  assert.ok(due.length > 1)
  s.show(data, Object.fromEntries(due.map((b) => [b.id, 'arrived'])))
  for (let t = 0; t < 300; t++) {
    s.pass(1)
    const near = [...s.life.vehicles.values()].filter((c) => c.bay === undefined && Math.abs(c.at.z - 31) < 1 && Math.abs(c.at.x) < 3)
    assert.ok(near.length < 2, 'two cars in one place')
  }
  for (const b of due) {
    assert.equal(s.of(b.id).length, b.adults + b.children)
    for (const a of s.of(b.id)) assert.ok(!a.hidden && inside(a.at), `${a.id} is not at reception`)
  }
})

test('nobody goes to a room before check-in is saved, or leaves before check-out is saved', () => {
  const s = begin()
  s.show(data)
  const b = data.bookings.find((x) => x.status === 'Confirmed' && x.checkIn <= data.settings.demoDate)!
  const saved = (status: 'Checked-in' | 'Checked-out'): Data => ({ ...data, bookings: data.bookings.map((x) => (x.id === b.id ? { ...x, status } : x)) })
  s.show(data, { [b.id]: 'arrived' })
  s.pass(200)
  assert.ok(s.of(b.id).every((a) => inside(a.at)))
  s.show(saved('Checked-in'))
  s.pass(200)
  assert.ok(s.of(b.id).every((a) => !inside(a.at) && a.at.z < 5))
  s.show(saved('Checked-in'), { [b.id]: 'leaving' })
  s.pass(300)
  assert.equal(s.of(b.id).length, b.adults + b.children)
  assert.ok(s.of(b.id).every((a) => inside(a.at)))
  s.show(saved('Checked-out'))
  s.pass(200)
  assert.equal(s.of(b.id).length, 0)
  assert.ok(!s.life.vehicles.has(`car ${b.id}`))
})

test('those who only booked sit at reception, one to a seat, until they check in or cancel', () => {
  const s = begin()
  s.show(data)
  s.pass(5)
  const today = data.settings.demoDate
  const due = data.bookings.filter((b) => b.status === 'Confirmed' && b.checkIn <= today)
  const seated = () => [...s.life.agents.values()].filter((a) => a.bookingId && !a.hidden && a.doing === 'sit')
  for (const b of due) assert.equal(s.of(b.id).length, b.adults + b.children)
  assert.ok(seated().length > due.length)
  assert.ok(seated().every((a) => inside(a.at)))
  assert.equal(new Set(seated().map((a) => `${a.at.x.toFixed(1)} ${a.at.z.toFixed(1)}`)).size, seated().length)
  assert.deepEqual(s.news, [])
  // To the desk, back again, and gone when the booking is cancelled
  const b = due[0]
  s.show(data, { [b.id]: 'arrived' })
  s.pass(30)
  assert.ok(s.of(b.id).every((a) => a.doing === 'wait' && inside(a.at)))
  s.show(data)
  s.pass(30)
  assert.ok(s.of(b.id).every((a) => a.hidden || a.doing === 'sit'))
  s.show({ ...data, bookings: data.bookings.map((x) => (x.id === b.id ? { ...x, status: 'Cancelled' } : x)) })
  s.pass(1)
  assert.equal(s.of(b.id).length, 0)
  // Straight from the sofa to the room, for staff who do not mark an arrival
  const c = due[1]
  s.show({ ...data, bookings: data.bookings.map((x) => (x.id === c.id ? { ...x, status: 'Checked-in' } : x)) })
  s.pass(200)
  assert.ok(s.of(c.id).every((a) => !a.hidden && a.at.z < 5))
})

test('a room sent for repair has somebody at work in it, and a clean one has nobody', () => {
  const s = begin()
  const free = data.units.find((u) => roomsNow(data).get(u.id)!.state === 'Available')!
  const there = (key: string) => s.life.agents.has(`${key} ${free.id}`)
  s.show(data)
  assert.ok(!there('repair') && !there('clean'))
  s.show({ ...data, units: data.units.map((u) => (u.id === free.id ? { ...u, clean: false } : u)) })
  assert.ok(there('clean'))
  s.show({ ...data, repairBlocks: [...data.repairBlocks, { id: 'r-test', unitId: free.id, from: data.settings.demoDate, to: '2026-12-28', reason: 'Tap' }] })
  assert.ok(there('repair') && !there('clean'))
  s.show(data)
  assert.ok(!there('repair'))
})
