import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanMobile, createBooking, type NewBooking, previewBill } from './newBooking.ts'
import { addDays, billFor, findClash } from './rules.ts'
import { sampleData } from './sample.ts'

const today = '2026-12-23'
const day = (n: number) => addDays(today, n)
const data = sampleData(today)
const bonfire = data.settings.extras.find((e) => e.name === 'Bonfire')!
const cash = (rupees: number) => ({ amount: rupees * 100, mode: 'Cash' as const, reference: '' })

const base: NewBooking = {
  mobile: '5550009999',
  name: ' Isha Kale ',
  source: 'Phone',
  checkIn: day(14),
  checkOut: day(15),
  adults: 2,
  children: 0,
  mealPlan: 'Room only',
  unitId: '101',
  discountPerNight: 0,
  extraBed: false,
  extras: [],
  advance: null,
}
const save = (change: Partial<NewBooking>) => {
  const r = createBooking(data, { ...base, ...change })
  return r.ok ? r.data : assert.fail(r.reason)
}
const refusal = (change: Partial<NewBooking>) => {
  const r = createBooking(data, { ...base, ...change })
  return r.ok ? assert.fail('should be refused') : r.reason
}

test('both test bills come out the same live and after saving', () => {
  const cases: [Partial<NewBooking>, number, number][] = [
    [{ discountPerNight: 50000, extras: [{ extra: bonfire, quantity: 1 }], advance: cash(5144) }, 514400, 0],
    [{ unitId: 'C8', checkOut: day(16), extras: [{ extra: bonfire, quantity: 1 }], advance: cash(5000) }, 2076800, 1576800],
  ]
  for (const [change, total, balance] of cases) {
    const live = previewBill(data, { ...base, ...change })
    const next = save(change)
    const saved = billFor(next, next.bookings.at(-1)!)
    for (const bill of [live, saved]) assert.deepEqual([bill.total, bill.balance], [total, balance])
  }
})

test('a new guest is added once; a known mobile reuses the guest', () => {
  const next = save({})
  assert.equal(next.guests.length, 31)
  assert.deepEqual([next.bookings.at(-1)!.id, next.bookings.at(-1)!.guestId], ['SR-1041', 'g31'])
  assert.equal(next.guests.at(-1)!.name, 'Isha Kale')
  assert.equal(new Set(next.guests.map((g) => g.id)).size, 31)

  const known = save({ mobile: '+91 55500 00101', name: '' })
  assert.equal(known.guests.length, 30)
  assert.equal(known.bookings.at(-1)!.guestId, 'g1')
  assert.equal(cleanMobile('0555 000 0101'), '5550000101')
})

test('the saved booking holds its unit', () => {
  const next = save({})
  assert.ok(findClash(next, '101', day(14), day(15)))
  const again = createBooking(next, { ...base, mobile: '5550009998' })
  assert.match(again.ok ? '' : again.reason, /101 is taken by Isha Kale \(SR-1041\)/)
})

test('quantities and extra bed are charged', () => {
  const next = save({ extraBed: true, mealPlan: 'With breakfast', extras: [{ extra: bonfire, quantity: 3 }] })
  assert.deepEqual([next.bookings.at(-1)!.pricePerNight, next.bookings.at(-1)!.extraBedPerNight], [510000, 100000])
  assert.deepEqual([next.charges.at(-1)!.description, next.charges.at(-1)!.amount], ['Bonfire × 3', 240000])
})

test('bad input is refused and nothing is changed', () => {
  const before = structuredClone(data)
  assert.match(refusal({ mobile: '12345' }), /10-digit/)
  assert.match(refusal({ name: '  ' }), /name/)
  assert.match(refusal({ checkOut: day(14) }), /after check-in/)
  assert.match(refusal({ checkOut: day(13) }), /after check-in/)
  assert.match(refusal({ checkIn: day(-1) }), /past/)
  assert.match(refusal({ checkIn: '' }), /both dates/)
  assert.match(refusal({ unitId: '' }), /Choose a unit/)
  assert.match(refusal({ adults: 0 }), /one adult/)
  assert.match(refusal({ adults: 3, children: 1 }), /3 guests at most/)
  assert.match(refusal({ unitId: '102', checkIn: day(1), checkOut: day(3) }), /taken by Swati Chavan/)
  assert.match(refusal({ unitId: '206', checkIn: day(1), checkOut: day(2) }), /repair/)
  assert.match(refusal({ discountPerNight: 67501 }), /manager approval/)
  assert.ok(save({ discountPerNight: 67500 })) // exactly 15%
  assert.match(refusal({ advance: cash(4726) }), /more than the whole bill/)
  assert.match(refusal({ advance: cash(0) }), /above zero/)
  assert.deepEqual(data, before)
})
