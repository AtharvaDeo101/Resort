import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alertsOf } from './alerts.ts'
import { lengthOf } from './dates.ts'
import { changes } from './log.ts'
import { roomsOn } from './property.ts'
import { partiesOf, roomsNow } from './resort/guests.ts'
import {
  addDays, blockForRepair, dropJob, endRepair, giveJob, markRoom, moveRepair, openJob, overdueRepairs, type Result, startCleaning, startJob, workOf,
} from './rules.ts'
import { sampleData } from './sample.ts'
import type { Data } from './types.ts'

const today = '2026-12-28'
const data = sampleData(today)
const must = (r: Result): Data => (r.ok ? r.data : assert.fail(r.reason))
const no = (r: Result, why: RegExp) => assert.match(r.ok ? 'it was allowed' : r.reason, why)
const at = (time: string) => `2026-12-28T${time}:00.000Z`
const onDay = (d: Data, day: string): Data => ({ ...d, settings: { ...d.settings, demoDate: day } })

test('cleaning is given, started and finished, with the time it took', () => {
  no(giveJob(data, 'E9', 'e4'), /does not need/)
  no(giveJob(data, '204', 'nobody'), /not active/)
  let d = must(giveJob(data, '204', 'e4', at('05:00')))
  assert.equal(roomsNow(d).get('204')!.worker, 'Mangal Shinde')
  d = must(startJob(d, '204', at('05:10')))
  assert.equal(roomsOn(d, today).get('204')!.unit.cleaning, true)
  d = must(markRoom(d, '204', true, at('05:45')))
  assert.equal(openJob(d, '204', 'Cleaning'), undefined)
  assert.deepEqual([d.jobs[0].given, d.jobs[0].started, d.jobs[0].finished], [at('05:00'), at('05:10'), at('05:45')])
  assert.equal(lengthOf(d.jobs[0].started!, Date.parse(d.jobs[0].finished!)), '35 min')
  // The next cleaning of the room is a new job, and the old one stays
  d = must(giveJob(must(markRoom(d, '204', false)), '204', 'e5'))
  assert.equal(d.jobs.length, 2)
})

test('someone else starts from the beginning, and nobody at all is allowed', () => {
  const going = must(startCleaning(must(giveJob(data, '204', 'e4')), '204'))
  const other = must(giveJob(going, '204', 'e5'))
  assert.deepEqual([other.jobs.length, other.jobs[0].staffId, other.jobs[0].started], [1, 'e5', undefined])
  assert.ok(!other.units.find((u) => u.id === '204')!.cleaning)
  assert.equal(must(dropJob(going, '204')).jobs.length, 0)
  // Cleaning works without a name too, as before
  assert.equal(must(markRoom(must(startCleaning(data, '204')), '204', true)).jobs.length, 0)
  assert.deepEqual(changes(data, must(giveJob(data, '204', 'e4'))), ['Cleaning of 204 given to Mangal Shinde'])
})

test('a repair past its ready date is an alert until it is finished or gets a new date', () => {
  const later = onDay(data, addDays(today, 3))
  assert.deepEqual(overdueRepairs(data), [])
  assert.equal(overdueRepairs(later)[0].unitId, '206')
  assert.equal(workOf(later, '206'), 'Repair')
  assert.ok(alertsOf(later, 10).some((a) => a.kind === 'repair' && a.room === '206' && a.urgent))
  const ended = must(endRepair(later, 'r1'))
  assert.deepEqual([overdueRepairs(ended), ended.repairBlocks[0].to], [[], addDays(today, 3)])
  // Finished late: the days the room was free again are not taken back
  assert.equal(must(endRepair(onDay(data, addDays(today, 6)), 'r1')).repairBlocks[0].to, addDays(today, 3))
  const moved = must(moveRepair(later, 'r1', addDays(today, 8)))
  assert.deepEqual([overdueRepairs(moved), roomsOn(moved, addDays(today, 5)).get('206')!.look], [[], 'Maintenance'])
  no(moveRepair(data, 'r1', today), /after today/)
  no(moveRepair(ended, 'r1', addDays(today, 8)), /already finished/)
  // Not over somebody's booking
  const booked = data.bookings.find((b) => b.status === 'Confirmed' && b.checkIn > addDays(today, 1) && !data.repairBlocks.some((r) => r.unitId === b.unitId) && roomsNow(data).get(b.unitId)!.state === 'Reserved')!
  const blocked = must(blockForRepair(data, booked.unitId, today, addDays(today, 1), 'Tap'))
  no(moveRepair(blocked, blocked.repairBlocks.at(-1)!.id, addDays(booked.checkIn, 1)), /taken by/)
})

test('alerts say who is late, by the day and by the clock', () => {
  const kinds = (d: Data, hour: number, room?: string) => alertsOf(d, hour).filter((a) => !room || a.room === room).map((a) => a.kind)
  const leaving = data.bookings.find((b) => b.status === 'Checked-in' && b.checkOut === today)!
  const coming = data.bookings.find((b) => b.status === 'Confirmed' && b.checkIn === today)!
  const timed = { ...data, settings: { ...data.settings, checkOutTime: '11:00' } }
  assert.ok(!kinds(timed, 10.9, leaving.unitId).includes('late') && kinds(timed, 11, leaving.unitId).includes('late'))
  assert.ok(!kinds(data, 23, leaving.unitId).includes('late')) // The resort has not said by when
  assert.ok(kinds(onDay(data, addDays(today, 1)), 1, leaving.unitId).includes('late'))
  assert.ok(!kinds(data, 12, coming.unitId).includes('missing') && kinds(data, 18, coming.unitId).includes('missing'))
  assert.equal(kinds(data, 12).filter((k) => k === 'stock').length, 2)
  assert.ok(kinds(data, 12, '204').includes('dirty') && !kinds(must(markRoom(data, '204', true)), 12, '204').includes('dirty'))
  const urgent = alertsOf(onDay(data, addDays(today, 3)), 12).map((a) => a.urgent)
  assert.deepEqual(urgent, urgent.toSorted((a, b) => Number(b) - Number(a)))
})

test('another day shows who has that very night, and nobody else', () => {
  const day = addDays(today, 3)
  const rooms = roomsNow(data, day)
  for (const u of data.units) {
    const has = data.bookings.find((b) => b.unitId === u.id && (b.status === 'Confirmed' || b.status === 'Checked-in') && b.checkIn <= day && b.checkOut > day)
    const { state, people } = rooms.get(u.id)!
    if (has) assert.equal(state, has.status === 'Confirmed' ? 'Reserved' : 'Occupied')
    else assert.ok(state !== 'Reserved' && state !== 'Occupied' && state !== 'Housekeeping', `${u.id} ${state}`)
    if (state === 'Reserved') assert.equal(people, 0)
  }
  assert.ok(partiesOf(data, {}, day).every((p) => p.place === 'room' && rooms.get(p.booking.unitId)!.people === p.people.length))
  const past = addDays(today, -3)
  assert.ok([...roomsNow(data, past).values()].some((r) => r.people > 0))
})
