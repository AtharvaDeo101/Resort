import assert from 'node:assert/strict'
import test from 'node:test'
import { amountHeld, changeBooking, endBooking, findClash, type Result } from './calendar.ts'
import { addDays } from './dates.ts'
import { sampleData } from './sample.ts'

const today = '2026-12-23'
const day = (n: number) => addDays(today, n)
const data = sampleData(today)
const at = (unitId: string, from: number, to: number) => ({ unitId, checkIn: day(from), checkOut: day(to) })
const booked = (guestId: string, status: string) => data.bookings.find((b) => b.guestId === guestId && b.status === status)!
const refusal = (r: Result) => ('refused' in r ? r.refused : assert.fail('should be refused'))
const saved = (r: Result) => ('data' in r ? r.data : assert.fail(r.refused))

test('clash check: turnover allowed, one-night overlap refused by name, repairs count, cancelled does not', () => {
  // C5 is left on day 0 and taken again from day 0 to 2
  assert.equal(findClash(data, at('C5', 2, 4)), null)
  assert.match(findClash(data, at('C5', 1, 3))!, /SR-\d+, Ritu Agarwal, 23 Dec to 25 Dec/)
  assert.match(findClash(data, at('206', 2, 4))!, /AC repair/)
  assert.equal(findClash(data, at('206', 3, 5)), null)
  assert.equal(findClash(data, at('C4', 3, 5)), null) // only a cancelled booking there
})

test('moving a confirmed booking', () => {
  const b = booked('g27', 'Confirmed') // 201, day 1 to 3
  assert.equal(saved(changeBooking(data, b.id, at('202', 1, 4))).bookings.find((x) => x.id === b.id)!.unitId, '202')
  assert.ok(saved(changeBooking(data, b.id, at('201', 2, 4)))) // overlaps only itself
  assert.match(refusal(changeBooking(data, b.id, at('205', 0, 2))), /taken by/)
  assert.match(refusal(changeBooking(data, b.id, at('201', 3, 3))), /after check-in/)
  assert.match(refusal(changeBooking(data, b.id, at('201', -1, 2))), /past/)
  assert.match(refusal(changeBooking(data, booked('g30', 'Confirmed').id, at('C8', 4, 6))), /4 guests at most/)
  assert.match(refusal(changeBooking(data, booked('g7', 'Checked-out').id, at('201', 1, 2))), /cannot be changed/)
})

test('moving a guest who is staying', () => {
  const b = booked('g18', 'Checked-in') // 102, day -1 to 2
  const next = saved(changeBooking(data, b.id, at('105', -1, 2)))
  assert.equal(next.units.find((u) => u.id === '102')!.clean, false)
  assert.equal(data.units.find((u) => u.id === '102')!.clean, true) // input untouched
  assert.match(refusal(changeBooking(data, b.id, at('106', -1, 2))), /dirty/)
  assert.match(refusal(changeBooking(data, b.id, at('101', -1, 2))), /occupied/) // leaves today, still in
  assert.match(refusal(changeBooking(data, b.id, at('102', 0, 2))), /already checked in/)
})

test('cancelling splits the advance into refund and charge', () => {
  const b = booked('g24', 'Confirmed') // paid 2000
  const mode = 'UPI' as const
  const next = saved(endBooking(data, b.id, 'Cancelled', { amount: 150000, mode }, 'Receptionist'))
  assert.equal(next.bookings.find((x) => x.id === b.id)!.status, 'Cancelled')
  const refund = next.payments.find((p) => p.bookingId === b.id && p.kind === 'Refunded')!
  assert.ok(refund.kind === 'Refunded' && refund.approval === 'Requested' && refund.amount === 150000)
  assert.deepEqual(next.charges.filter((c) => c.bookingId === b.id).map((c) => c.amount), [50000])
  assert.equal(amountHeld(next, b.id), 50000)
  assert.equal(findClash(next, at('204', 0, 2)), null) // unit is free again

  const byOwner = saved(endBooking(data, b.id, 'No-show', { amount: 200000, mode }, 'Owner'))
  assert.ok(byOwner.payments.some((p) => p.bookingId === b.id && p.kind === 'Refunded' && p.approval === 'Approved'))
  assert.equal(byOwner.charges.filter((c) => c.bookingId === b.id).length, 0)

  assert.match(refusal(endBooking(data, b.id, 'Cancelled', { amount: 200001, mode }, 'Owner')), /Only ₹2,000/)
  assert.match(refusal(endBooking(data, b.id, 'Cancelled', { amount: NaN, mode }, 'Owner')), /Enter the refund/)
  assert.match(refusal(endBooking(data, booked('g27', 'Confirmed').id, 'No-show', { amount: 0, mode }, 'Owner')), /not due/)
  assert.match(refusal(endBooking(data, booked('g18', 'Checked-in').id, 'Cancelled', { amount: 0, mode }, 'Owner')), /Only a Confirmed/)
})
