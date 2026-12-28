import assert from 'node:assert/strict'
import { test } from 'node:test'
import { figures } from './insights.ts'
import { createStay, previewBill, splitStay, type Stay } from './newBooking.ts'
import { addDays, billFor, changeStay, editBooking, givenAs, parsePercent, type Result } from './rules.ts'
import { sampleData } from './sample.ts'
import type { Booking, Data } from './types.ts'

const today = '2026-12-28'
const data = sampleData(today)
const from = addDays(today, 40)
const must = (r: Result): Data => (r.ok ? r.data : assert.fail(r.reason))
const no = (r: Result, why: RegExp) => assert.match(r.ok ? 'it was allowed' : r.reason, why)
const stay: Stay = {
  mobile: '5550009999', name: 'Isha Kale', source: 'Phone', checkIn: from, checkOut: addDays(from, 2), adults: 1, children: 0, mealPlan: 'With breakfast',
  rooms: 1, unitIds: ['106'], discountPerNight: 0, extraBeds: [], extras: [], advance: null,
}
const nights = (n: number) => ({ checkOut: addDays(from, n) })
const saved = (d: Data) => d.bookings.slice(data.bookings.length)
const bill = (d: Data, b: Booking = d.bookings.at(-1)!) => billFor(d, b)
const edit = (b: Booking, more: object) => ({ ...b, extraBed: b.extraBedPerNight > 0, requests: '', ...more })

test('₹1,000 off two nights takes ₹1,000 off the bill, not ₹2,000', () => {
  const typed = { ...stay, discountInAll: 100000 }
  const live = previewBill(data, splitStay(data, typed)[0])
  const d = must(createStay(data, typed))
  for (const b of [live, bill(d)]) assert.deepEqual([b.room, b.discount, b.cgst, b.sgst, b.total], [1020000, 100000, 23000, 23000, 966000])
  // Three nights do not divide it evenly, and it is still exact
  assert.equal(bill(must(createStay(data, { ...typed, ...nights(3) }))).discount, 100000)
})

test('a percentage comes off the room price of every night', () => {
  const d = must(createStay(data, { ...stay, discountPercent: 10 }))
  assert.deepEqual([bill(d).discount, givenAs(d.bookings.at(-1)!)], [102000, { discountIn: 'Percentage', discount: '10' }])
  assert.equal(bill(must(createStay(data, { ...stay, discountPercent: 7.5 }))).discount, 76500)
  assert.deepEqual(['10', '7.5', '10%', '', 'ten', '101', '-5', '1.234'].map(parsePercent), [10, 7.5, 10, null, null, null, null, null])
})

test('the limit is on the whole stay, and the message says the most', () => {
  assert.ok(createStay(data, { ...stay, discountInAll: 153000 }).ok)
  no(createStay(data, { ...stay, discountInAll: 153001 }), /The most discount you can give is ₹1,530 \(15% of the room price\)/)
  assert.ok(createStay(data, { ...stay, discountPercent: 15 }).ok)
  no(createStay(data, { ...stay, discountPercent: 16 }), /₹1,530/)
  no(createStay(data, { ...stay, discountInAll: -100 }), /zero or more/)
})

test('rooms booked together share one amount exactly, none above the limit', () => {
  const rooms = { rooms: 3, unitIds: ['106', '107', 'E8'], adults: 3, ...nights(3) }
  const room = splitStay(data, { ...stay, ...rooms }).reduce((n, r) => n + previewBill(data, r).room, 0)
  for (const discountInAll of [100000, 100001, 1, (room * 15) / 100]) {
    const d = must(createStay(data, { ...stay, ...rooms, discountInAll }))
    assert.equal(saved(d).reduce((n, b) => n + bill(d, b).discount, 0), discountInAll)
  }
  no(createStay(data, { ...stay, ...rooms, discountInAll: (room * 15) / 100 + 1 }), /most discount/)
})

test('an agreed amount does not grow with the stay, and never passes the limit when it gets shorter', () => {
  const d = must(createStay(data, { ...stay, discountInAll: 150000 }))
  const { id } = d.bookings.at(-1)!
  assert.equal(bill(must(changeStay(d, id, nights(5)))).discount, 150000)
  const short = must(changeStay(d, id, nights(1)))
  assert.equal(bill(short).discount, 76500) // 15% of one night
  const percent = must(createStay(data, { ...stay, discountPercent: 10 }))
  assert.equal(bill(must(changeStay(percent, id, nights(5)))).discount, 255000)
})

test('a saved discount can be changed either way, and old ones for each night stay as they were', () => {
  const d = must(createStay(data, { ...stay, discountInAll: 100000 }))
  const b = d.bookings.at(-1)!
  const half = must(editBooking(d, b.id, edit(b, { discountInAll: undefined, discountPercent: 5 })))
  assert.deepEqual([bill(half).discount, half.bookings.at(-1)!.discountInAll], [51000, undefined])
  // A percentage follows a change of meals
  const plain = must(editBooking(half, b.id, edit(half.bookings.at(-1)!, { mealPlan: 'Room only', discountPercent: 5 })))
  assert.equal(bill(plain).discount, 45000)
  no(editBooking(d, b.id, edit(b, { discountInAll: 153001 })), /most discount/)
  const old = data.bookings.find((x) => x.discountPerNight === 100000)!
  assert.equal(billFor(data, old).discount, 300000)
  assert.deepEqual(bill(must(editBooking(data, old.id, edit(old, { requests: 'Quiet' }))), old), billFor(data, old))
})

test('GST uses the price after the discount, and reports count it once', () => {
  const settings = { ...data.settings, roomGstLimit: 460000 }
  const d = { ...data, settings }
  assert.equal(previewBill(d, splitStay(d, { ...stay, discountInAll: 100000 })[0]).roomGstRate, settings.roomGstLow)
  assert.equal(previewBill(d, splitStay(d, { ...stay, discountInAll: 99999 })[0]).roomGstRate, settings.roomGstHigh)
  const here = data.bookings.find((b) => b.status === 'Checked-out' && !b.discountPerNight && b.checkOut < today)!
  const with1000 = { ...data, bookings: data.bookings.map((b) => (b === here ? { ...b, discountInAll: 100000 } : b)) }
  const range = { from: addDays(today, -60), to: today }
  assert.equal(figures(with1000, range).discounts - figures(data, range).discounts, 100000)
  assert.equal(figures(data, range).roomSales - figures(with1000, range).roomSales, 100000)
})
