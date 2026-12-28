import assert from 'node:assert/strict'
import test from 'node:test'
import { bedsFor, cleanMobile, createBooking, createStay, fullMobile, guestsByMobile, isGuestMobile, type NewBooking, previewBill, shareGuests, splitStay, type Stay } from './newBooking.ts'
import { addDays, billFor, findClash, groupOf } from './rules.ts'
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
    [{ unitId: 'E8', checkOut: day(16), extras: [{ extra: bonfire, quantity: 1 }], advance: cash(5000) }, 2076800, 1576800],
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
  assert.match(refusal({ adults: 4, children: 1 }), /4 guests at most/)
  assert.match(refusal({ unitId: '102', checkIn: day(1), checkOut: day(3) }), /taken by Swati Chavan/)
  assert.match(refusal({ unitId: '206', checkIn: day(1), checkOut: day(2) }), /repair/)
  assert.match(refusal({ discountPerNight: 67501 }), /most discount you can give is ₹\d/)
  assert.ok(save({ discountPerNight: 67500 })) // exactly 15%
  assert.match(refusal({ advance: cash(4726) }), /more than the whole bill/)
  assert.match(refusal({ advance: cash(0) }), /above zero/)
  assert.deepEqual(data, before)
})

const stay: Stay = { ...base, rooms: 2, unitIds: ['101', 'E8'], extraBeds: [], adults: 5, children: 1 }

test('guests are spread over the rooms, an adult in each', () => {
  assert.deepEqual(shareGuests(data, ['101', 'E8'], 5, 1), [
    { unitId: '101', adults: 3, children: 0 },
    { unitId: 'E8', adults: 2, children: 1 },
  ])
  assert.equal(shareGuests(data, ['101', 'E8'], 1, 3), null)
  assert.equal(shareGuests(data, ['101', 'E8'], 5, 4), null)
})

test('two rooms are saved together, with the same bills as shown, one guest and one group', () => {
  const extras = [{ extra: bonfire, quantity: 1 }]
  const full = { ...stay, extras, extraBeds: ['E8'], advance: cash(6000), requests: ' Quiet rooms ' }
  const shown = splitStay(data, full).map((n) => previewBill(data, n))
  const r = createStay(data, full)
  assert.ok(r.ok)
  const made = r.data.bookings.slice(data.bookings.length)
  assert.deepEqual(made.map((b) => [b.id, b.unitId, b.groupId, b.adults, b.extraBedPerNight, b.requests]), [
    ['SR-1041', '101', 'SR-1041', 2, 0, 'Quiet rooms'],
    ['SR-1042', 'E8', 'SR-1041', 3, 100000, 'Quiet rooms'],
  ])
  assert.equal(r.data.guests.length, 31)
  assert.deepEqual(made.map((b) => billFor(r.data, b).total), shown.map((b) => b.total))
  // 4,500 + 5% + bonfire 944 = 5,669, which the advance settles first
  assert.deepEqual(made.map((b) => billFor(r.data, b).received), [566900, 33100])
  assert.deepEqual(groupOf(r.data, made[1]).map((b) => b.id), ['SR-1041', 'SR-1042'])
})

test('one room on its own has no group, and a stay that does not suit is refused whole', () => {
  const one = createStay(data, { ...stay, rooms: 1, unitIds: ['101'], adults: 2, children: 0 })
  assert.ok(one.ok && !('groupId' in one.data.bookings.at(-1)!))
  const why = (change: Partial<Stay>) => {
    const r = createStay(data, { ...stay, ...change })
    return r.ok ? assert.fail('should be refused') : r.reason
  }
  assert.match(why({ unitIds: [] }), /Choose 2 rooms/)
  assert.match(why({ unitIds: ['101'] }), /Choose 1 more/)
  assert.match(why({ unitIds: ['101', 'E8', 'E9'] }), /Remove 1/)
  assert.match(why({ adults: 1 }), /at least one adult/)
  assert.match(why({ adults: 8 }), /hold 8 guests at most, and this booking has 9/)
  assert.match(why({ unitIds: ['101', '102'], checkIn: day(1), checkOut: day(3) }), /102 is taken by Swati Chavan/)
  assert.match(why({ advance: cash(50000) }), /more than the whole bill/)
  assert.match(why({ details: { address: '', email: 'x', gstin: '', notes: '' } }), /email/)
})

test('guests who share a mobile are kept apart, and the same person is never added twice', () => {
  const shared = save({ mobile: '5550000101', name: 'Nita Kulkarni' })
  assert.deepEqual(guestsByMobile(shared, '5550000101').map((g) => g.name), ['Aarav Kulkarni', 'Nita Kulkarni'])
  const again = createBooking(shared, { ...base, unitId: '107', mobile: '5550000101', name: ' nita KULKARNI ' })
  assert.ok(again.ok && again.data.guests.length === 31 && again.data.bookings.at(-1)!.guestId === 'g31')
  const picked = createBooking(shared, { ...base, unitId: '107', mobile: '5550000101', name: '', guestId: 'g31' })
  assert.ok(picked.ok && picked.data.bookings.at(-1)!.guestId === 'g31')
})

test('a new guest is saved with everything typed', () => {
  const next = save({ details: { address: ' 1 Test Road ', email: 'a@example.com', gstin: '', notes: ' Late ' } })
  const g = next.guests.at(-1)!
  assert.deepEqual([g.address, g.email, g.gstin, g.notes], ['1 Test Road', 'a@example.com', undefined, 'Late'])
})

test('a mobile from another country is kept with its code, and a wrong one is refused', () => {
  const cases = [['+44 7700 900123', '+447700900123'], ['0044 7700 900123', '+447700900123'], ['+91 55500 00101', '5550000101'], ['0091 5550000101', '5550000101']]
  for (const [typed, saved] of cases) assert.equal(cleanMobile(typed), saved)
  for (const good of ['5550000101', '+447700900123', '+6591234567']) assert.ok(isGuestMobile(cleanMobile(good)), good)
  for (const bad of ['447700900123', '+12', '+91 12345678', '12345', '+']) assert.equal(isGuestMobile(cleanMobile(bad)), false, bad)
  assert.equal(save({ mobile: '+44 7700 900123' }).guests.at(-1)!.mobile, '+447700900123')
  assert.deepEqual([fullMobile('5550000101'), fullMobile('+447700900123')], ['+91 5550000101', '+447700900123'])
})

test('a fifth guest gets an extra bed by itself, and only where one fits', () => {
  const five: Stay = { ...stay, rooms: 1, unitIds: ['101'], adults: 5, children: 0 }
  assert.deepEqual(bedsFor(data, five), ['101'])
  const saved = createStay(data, { ...five, extraBeds: ['101'] })
  assert.ok(saved.ok && saved.data.bookings.at(-1)!.extraBedPerNight === 100000)
  assert.deepEqual(bedsFor(data, { ...five, adults: 6 }), [])
  assert.deepEqual(bedsFor(data, { ...five, adults: 2, extraBeds: ['101', 'E8'] }), ['101'])
  assert.deepEqual(bedsFor(data, { ...stay, adults: 8, children: 1 }), ['101'])
  const bed = data.roomSpecs.find((s) => s.extraBed)!.id
  const marked = { ...data, units: data.units.map((u) => (u.id === 'E8' ? { ...u, specIds: [bed] } : u)) }
  assert.deepEqual(bedsFor(marked, five), [])
  assert.deepEqual(bedsFor(marked, { ...stay, adults: 8, children: 1 }), ['E8'])
  const refusedBed = createStay(marked, { ...five, extraBeds: ['101'] })
  assert.match(refusedBed.ok ? '' : refusedBed.reason, /does not fit in 101/)
})
