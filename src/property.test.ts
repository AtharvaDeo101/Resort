import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countLook, movesOn, propertyOf, readRooms, roomsOn, saveLayout, unplaced, writeRooms } from './property.ts'
import { addDays, addUnit, blockForRepair, checkOut, hasStatus, roomStatus, startCleaning } from './rules.ts'
import { sampleData } from './sample.ts'
import type { Block, Data } from './types.ts'

const today = '2026-12-28'
const data = sampleData(today)
const look = (d: Data, id: string, date = today) => roomsOn(d, date).get(id)!.look
const saved = (r: ReturnType<typeof saveLayout>) => {
  assert.ok(r.ok)
  return r.data
}

test('until the owner lays it out, every room is in one building, once', () => {
  const layout = propertyOf(data)
  assert.deepEqual(layout.map((b) => b.name), [data.settings.resortName])
  assert.deepEqual(layout[0].floors.map((f) => f.rooms.length), [14, 14, 14, 14, 14, 14, 11])
  assert.deepEqual(layout[0].floors[1].rooms.slice(0, 8), ['201', '202', '203', '204', '205', '206', '207', 'E8'])
  // Only floors that have rooms, and nothing at all without rooms
  const few = propertyOf({ ...data, units: data.units.filter((u) => ['301', '302'].includes(u.id) || u.id === '201') })
  assert.deepEqual(few[0].floors, [{ name: 'Floor 2', rooms: ['201'] }])
  assert.deepEqual(propertyOf({ ...data, units: [] }), [])
  const all = layout.flatMap((b) => b.floors.flatMap((f) => f.rooms))
  assert.equal(all.length, 95)
  assert.equal(new Set(all).size, 95)
})

test('room colours agree with the status the rest of the app shows', () => {
  const same = { Available: ['Available'], Booked: ['Reserved'], Occupied: ['Occupied', 'Checkout pending'], Dirty: ['Housekeeping'], Cleaning: ['Housekeeping'], 'Out of order': ['Maintenance'] }
  const rooms = roomsOn(data, today)
  for (const u of data.units) assert.ok(same[roomStatus(data, u.id)].includes(rooms.get(u.id)!.look), u.id)
  assert.equal(look(data, '101'), 'Checkout pending')
  assert.equal(look(data, '102'), 'Occupied')
  assert.equal(look(data, '104'), 'Reserved')
  assert.equal(look(data, '106'), 'Housekeeping')
  assert.equal(look(data, '206'), 'Maintenance')
  const e5 = roomsOn(data, today).get('E5')!
  assert.equal(e5.look, 'Checkout pending')
  assert.equal(e5.next?.status, 'Confirmed')
  const count = (look: Parameters<typeof countLook>[1]) => countLook(rooms.values(), look)
  const inApp = (status: Parameters<typeof hasStatus>[2]) => data.units.filter((u) => hasStatus(data, u.id, status)).length
  assert.equal(count('Occupied'), inApp('Occupied'))
  assert.equal(count('Reserved'), inApp('Booked'))
  assert.equal(count('Available'), inApp('Available'))
  assert.equal(count('Checkout pending'), 2)
})

test('other days show who is booked then, not today’s cleaning', () => {
  assert.equal(look(data, '106', addDays(today, 1)), 'Available')
  assert.equal(look(data, 'E5', addDays(today, 1)), 'Reserved')
  assert.equal(look(data, '102', addDays(today, 1)), 'Occupied')
  assert.equal(look(data, '102', addDays(today, 2)), 'Checkout pending')
  assert.equal(look(data, '201', addDays(today, 1)), 'Reserved')
  assert.equal(look(data, 'F1', addDays(today, -17)), 'Occupied')
  assert.equal(look(data, '105', addDays(today, -2)), 'Available')
})

test('a room changes as soon as its record does', () => {
  const cleaning = startCleaning(data, '106')
  assert.ok(cleaning.ok)
  assert.equal(look(cleaning.data, '106'), 'Housekeeping')
  const out = checkOut(data, data.bookings.find((b) => b.unitId === '101' && b.status === 'Checked-in')!.id)
  assert.ok(out.ok)
  assert.equal(look(out.data, '101'), 'Housekeeping')
  const repair = blockForRepair(data, '107', today, addDays(today, 2), 'Tap')
  assert.ok(repair.ok)
  assert.equal(look(repair.data, '107'), 'Maintenance')
})

test('the layout is the owner’s, checked, and new rooms join their own type', () => {
  const layout: Block[] = [
    { id: 'a', name: ' Main ', kind: 'Building', floors: [{ name: 'Ground', rooms: ['101', '', '102'] }, { name: 'First', rooms: ['201'] }] },
    { id: 'b', name: 'Garden', kind: 'Cottages', floors: [{ name: 'Cottages', rooms: ['F1', 'F2'] }] },
  ]
  const d = saved(saveLayout(data, layout, 'Owner'))
  assert.equal(d.settings.layout![0].name, 'Main')
  assert.equal(unplaced(d, layout).length, 90)
  assert.equal(new Set(propertyOf(d).flatMap((b) => b.floors.flatMap((f) => f.rooms)).filter(Boolean)).size, 95)
  const more = addUnit(d, 'F9', 'family', 'Owner')
  assert.ok(more.ok)
  assert.ok(propertyOf(more.data)[1].floors[0].rooms.includes('F9'))
  // Drawing never changes what is saved
  assert.deepEqual(d.settings.layout![1].floors[0].rooms, ['F1', 'F2'])
  assert.equal(saved(saveLayout(d, undefined, 'Owner')).settings.layout, undefined)

  const bad = (change: (l: Block[]) => void) => {
    const copy = structuredClone(layout)
    change(copy)
    const r = saveLayout(data, copy, 'Owner')
    return r.ok ? '' : r.reason
  }
  assert.match(bad((l) => l[0].floors[0].rooms.push('999')), /no room 999/)
  assert.match(bad((l) => l[1].floors[0].rooms.push('101')), /101 is in the layout twice/)
  assert.match(bad((l) => (l[0].name = ' ')), /name for every building/)
  assert.match(bad((l) => (l[1].floors = [])), /Add a floor to Garden/)
  assert.equal(saveLayout(data, layout, 'Receptionist').ok, false)
})

test('rooms are typed from left to right, with a dash for a gap', () => {
  assert.deepEqual(readRooms(' e1, e2 -\nE3,, '), ['E1', 'E2', '', 'E3'])
  assert.equal(writeRooms(['E1', '', 'E3']), 'E1, -, E3')
})

test('arrivals and departures count those already done', () => {
  assert.deepEqual(movesOn(data, today), { ins: 5, came: 1, outs: 3, left: 1 })
  assert.deepEqual(movesOn(data, addDays(today, 1)).ins, 1)
})
