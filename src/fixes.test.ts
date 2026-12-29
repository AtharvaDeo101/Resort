// One test for each fault the testing of 28 and 29 December 2026 found in the rules, so none of them comes back.

import assert from 'node:assert/strict'
import test from 'node:test'
import { recordsProblem } from './checkRecords.ts'
import { saveGuest } from './guests.ts'
import { cleanMobile, createBooking, createStay, datesRefusal, isGuestMobile, type NewBooking, type Stay } from './newBooking.ts'
import {
  addCharge,
  addDays,
  addPayment,
  addUnit,
  billFor,
  blockForRepair,
  cancelRooms,
  changeStay,
  checkIn,
  correctEntry,
  decideCorrection,
  decideRefund,
  editBooking,
  giveJob,
  isDate,
  keepInvoiceNumbers,
  moveRepair,
  openJob,
  priceAfterMove,
  requestRefund,
  type Result,
  rupeesInWords,
  saveInvoiceDetails,
  saveSettings,
  saveStaff,
} from './rules.ts'
import { sampleData } from './sample.ts'
import type { Booking, Data } from './types.ts'

const today = '2026-12-23'
const rs = (rupees: number) => rupees * 100
const day = (n: number) => addDays(today, n)
const fresh = () => sampleData(today)
const on = (d: Data, n: number): Data => ({ ...d, settings: { ...d.settings, demoDate: day(n) } })

function ok(result: Result): Data {
  assert.ok(result.ok, result.ok ? '' : result.reason)
  return result.data
}
function refused(result: Result, reason: RegExp) {
  assert.ok(!result.ok, 'expected a refusal')
  assert.match(result.reason, reason)
}
const byId = (d: Data, id: string): Booking => d.bookings.find((b) => b.id === id) ?? assert.fail(`no booking ${id}`)
const cash = (rupees: number) => ({ amount: Math.round(rupees * 100), mode: 'Cash' as const, reference: '' })
const none = { amount: 0, mode: 'Cash' as const, reference: '' }

const base: NewBooking = {
  mobile: '5550009999',
  name: 'Isha Kale',
  source: 'Phone',
  checkIn: day(14),
  checkOut: day(15),
  adults: 2,
  children: 0,
  mealPlan: 'Room only',
  unitId: '107',
  discountPerNight: 0,
  extraBed: false,
  extras: [],
  advance: null,
}
const { unitId: _, extraBed: __, ...shared } = base
const stay = (change: Partial<Stay>): Stay => ({ ...shared, rooms: 1, unitIds: ['107'], extraBeds: [], ...change })

test('H-2: a guest who stayed on cannot be extended over nights somebody else had booked', () => {
  // 101 was due out on the 23rd. A second guest is booked into it for the 24th and 25th and never dealt with.
  const booked = ok(createBooking(fresh(), { ...base, unitId: '101', checkIn: day(1), checkOut: day(3) }))
  const late = on(booked, 3)
  refused(changeStay(late, 'SR-1019', { checkOut: day(3) }), /101 is taken by Isha Kale/)
  refused(changeStay(late, 'SR-1019', { checkOut: day(5) }), /101 is taken by Isha Kale/)
  // A guest in the house cannot be moved into a room where a booking for nights of their stay was never dealt with
  const stale = on(ok(createBooking(fresh(), { ...base, unitId: '107', checkIn: day(1), checkOut: day(2) })), 3)
  refused(changeStay(stale, 'SR-1020', { unitId: '107', checkOut: day(4) }), /107 is taken by Isha Kale.*no-show/)
  // With that booking out of the room, the same change is fine
  const freed = ok(changeStay(late, booked.bookings.at(-1)!.id, { unitId: '107' }))
  assert.equal(byId(ok(changeStay(freed, 'SR-1019', { checkOut: day(5) })), 'SR-1019').checkOut, day(5))
})

test('H-6: a receptionist’s move to a dearer room raises the price; the owner can keep it', () => {
  const d = fresh()
  const b = byId(d, 'SR-1030')
  assert.equal(b.pricePerNight, rs(4500))
  // Deluxe 4,500 to Family 12,000, room only: 7,500 more a night
  assert.equal(priceAfterMove(d, b, 'F4', 'Receptionist'), rs(12000))
  assert.equal(byId(ok(changeStay(d, b.id, { unitId: 'F4' }, 'Receptionist')), b.id).pricePerNight, rs(12000))
  assert.equal(byId(ok(changeStay(d, b.id, { unitId: 'F4' }, 'Owner')), b.id).pricePerNight, rs(4500))
  // The same kind of room, or a cheaper one, keeps the agreed price for everybody
  assert.equal(byId(ok(changeStay(d, b.id, { unitId: '207' }, 'Receptionist')), b.id).pricePerNight, rs(4500))
  const family = byId(d, 'SR-1040')
  assert.equal(byId(ok(changeStay(d, family.id, { unitId: 'F4' }, 'Receptionist')), family.id).pricePerNight, family.pricePerNight)
  // A price agreed below the list keeps its distance from it
  const agreed = { ...d, bookings: d.bookings.map((x) => (x.id === b.id ? { ...x, pricePerNight: rs(4000) } : x)) }
  assert.equal(byId(ok(changeStay(agreed, b.id, { unitId: 'F4' }, 'Receptionist')), b.id).pricePerNight, rs(11500))
  refused(changeStay(d, b.id, { unitId: 'NOWHERE' }, 'Receptionist'), /Choose a unit/)
})

test('H-7 and M-1: rooms cancelled together get charge numbers of their own, and no paise are left', () => {
  const made = ok(
    createStay(fresh(), stay({ rooms: 2, unitIds: ['107', '207'], adults: 4, extras: [{ extra: fresh().settings.extras[0], quantity: 1 }], advance: cash(1000.5) })),
  )
  const rooms = made.bookings.slice(-2).map((b) => b.id)
  const before = made.charges.map((c) => c.id)
  const kept = ok(cancelRooms(made, rooms, 'Cancelled', none, 'Owner'))
  const added = kept.charges.filter((c) => c.description === 'Cancellation charge' && rooms.includes(c.bookingId))
  assert.ok(added.length > 0)
  // The extras of the first room left its bill. Their numbers are not handed to the next room's charge
  assert.ok(added.every((c) => !before.includes(c.id)), `${added.map((c) => c.id)} against ${before}`)
  assert.equal(new Set(kept.charges.map((c) => c.id)).size, kept.charges.length)
  for (const id of rooms) assert.equal(billFor(kept, byId(kept, id)).balance, 0)
  assert.equal(rooms.reduce((n, id) => n + billFor(kept, byId(kept, id)).total, 0), 100050)
})

test('M-1: a refund asked for at cancellation, paise and all, can be approved', () => {
  const made = ok(createBooking(fresh(), { ...base, advance: cash(2000) }))
  const id = made.bookings.at(-1)!.id
  const asked = ok(cancelRooms(made, [id], 'Cancelled', cash(1865.03), 'Receptionist'))
  assert.equal(billFor(asked, byId(asked, id)).total, 13497)
  const paid = ok(decideRefund(asked, asked.payments.at(-1)!.id, true, 'Owner'))
  assert.equal(billFor(paid, byId(paid, id)).balance, 0)
})

test('M-8: a cancellation refund the owner rejects is kept, and nothing stays “to return”', () => {
  const made = ok(createBooking(fresh(), { ...base, advance: cash(2000) }))
  const id = made.bookings.at(-1)!.id
  const asked = ok(cancelRooms(made, [id], 'Cancelled', cash(1500), 'Receptionist'))
  const rejected = ok(decideRefund(asked, asked.payments.at(-1)!.id, false, 'Owner'))
  const bill = billFor(rejected, byId(rejected, id))
  assert.deepEqual([bill.total, bill.received, bill.refunded, bill.balance], [rs(2000), rs(2000), 0, 0])
  assert.equal(byId(rejected, id).closed?.invoiceNo, byId(asked, id).closed?.invoiceNo)

  // Everything was to go back, so there was no invoice. Now that it is kept, there is one
  const all = ok(cancelRooms(made, [id], 'Cancelled', cash(2000), 'Receptionist'))
  assert.equal(byId(all, id).closed?.invoiceNo, undefined)
  const keptAll = ok(decideRefund(all, all.payments.at(-1)!.id, false, 'Owner'))
  assert.match(byId(keptAll, id).closed?.invoiceNo ?? '', /^SR\/26-27\/\d{4}$/)
  assert.equal(billFor(keptAll, byId(keptAll, id)).balance, 0)
  // A refund refused during a stay changes nothing else: the guest is still owed it
  const d = fresh()
  const open = ok(decideRefund(d, 'p-refund', false, 'Owner'))
  assert.equal(open.charges.length >= d.charges.length, true)
})

test('M-2: only real days of the calendar, and nothing years away', () => {
  assert.deepEqual(['2027-02-28', '2028-02-29', '2027-02-29', '2027-02-30', '2027-04-31', '2027-1-5', ' 2027-01-05', '2027-13-01'].map(isDate), [true, true, false, false, false, false, false, false])
  const d = fresh()
  assert.match(datesRefusal(d, '2027-02-30', '2027-03-03') ?? '', /not a day of the calendar/)
  refused(createStay(d, stay({ checkIn: '2027-02-30', checkOut: '2027-03-03' })), /not a day of the calendar/)
  refused(createStay(d, stay({ checkIn: day(800), checkOut: day(801) })), /two years/)
  refused(createStay(d, stay({ checkIn: day(1), checkOut: day(400) })), /365 nights/)
  refused(changeStay(d, 'SR-1020', { checkOut: '9999-12-31' }), /365 nights/)
  refused(changeStay(d, 'SR-1030', { checkOut: '2999-01-01' }, 'Receptionist'), /365 nights/)
  refused(changeStay(d, 'SR-1030', { checkIn: day(900), checkOut: day(901) }), /two years/)
  refused(blockForRepair(d, '107', today, '9999-12-31', 'forever'), /365 days/)
  refused(blockForRepair(d, '107', day(900), day(901), 'far off'), /two years/)
  ok(createStay(d, stay({ checkIn: day(1), checkOut: day(366) })))
})

test('M-4 and M-10: invoice numbers are kept when a backup is put back, whatever the payments look like', () => {
  const practice = fresh()
  const used = { ...practice, settings: { ...practice.settings, invoicesUsed: { '26-27': 40 } } }
  // Practice over practice: the numbers given since the backup are not given again
  assert.equal(keepInvoiceNumbers(practice, used).settings.invoicesUsed?.['26-27'], 40)
  // Real records over practice ones start their own series
  const real = { ...practice, payments: practice.payments.map((p) => ({ ...p, reference: '' })) }
  assert.equal(keepInvoiceNumbers(real, used).settings.invoicesUsed?.['26-27'], undefined)
  // A payment that came in without a reference does not stop the restore
  const odd = { ...real, payments: real.payments.map((p, i) => (i ? p : ({ ...p, reference: undefined } as unknown as typeof p))) }
  assert.doesNotThrow(() => keepInvoiceNumbers(real, odd))
})

test('L-1 and L-4: a repair needs a real room, and its ready date comes after its start', () => {
  const d = fresh()
  refused(blockForRepair(d, 'NOWHERE', day(1), day(2), 'tap'), /no room NOWHERE/)
  const planned = ok(blockForRepair(d, '107', day(10), day(12), 'tap'))
  const block = planned.repairBlocks.at(-1)!
  refused(moveRepair(planned, block.id, day(7)), /after the start date/)
  refused(moveRepair(planned, block.id, day(10)), /after the start date/)
  assert.equal(ok(moveRepair(planned, block.id, day(13))).repairBlocks.at(-1)!.to, day(13))
  refused(saveStaff(d, { ...d.staff[0], id: 'e999' }, 'Owner'), /no longer in the staff list/)
})

test('L-2: a shorter stay never has more discount than the limit, with both kinds together', () => {
  const made = ok(createBooking(fresh(), { ...base, checkOut: day(24), discountPerNight: rs(450), discountInAll: rs(2250) }))
  const id = made.bookings.at(-1)!.id
  const short = ok(changeStay(made, id, { checkOut: day(16) }))
  const bill = billFor(short, byId(short, id))
  assert.equal(bill.room, rs(9000))
  assert.ok(bill.discount * 100 <= bill.room * made.settings.discountLimit, `${bill.discount} off ${bill.room}`)
  assert.equal(bill.discount, rs(1350))
})

test('L-3: a guest in the room ends a repair that is past its date, and cleaning stops when a repair starts', () => {
  const d = fresh()
  // 206 is under repair until 1 January, with somebody working on it
  const given = ok(giveJob(d, '206', d.staff.find((s) => s.active)!.id))
  assert.ok(openJob(given, '206', 'Repair'))
  const later = on(given, 12)
  const booked = ok(createBooking(later, { ...base, unitId: '206', checkIn: day(12), checkOut: day(13) }))
  const inRoom = ok(checkIn(booked, booked.bookings.at(-1)!.id, [{ name: 'Isha Kale', idType: 'Aadhaar', last4: '1234' }, { name: 'Ravi Kale', idType: 'Aadhaar', last4: '5678' }]))
  assert.equal(openJob(inRoom, '206', 'Repair'), undefined)
  assert.equal(inRoom.repairBlocks.find((r) => r.unitId === '206')?.done, true)

  // 106 is dirty and being cleaned by somebody. A repair from today takes the room, and the cleaning job with it
  const cleaning = ok(giveJob(d, '106', d.staff.find((s) => s.active)!.id))
  assert.ok(openJob(cleaning, '106', 'Cleaning'))
  const blocked = ok(blockForRepair(cleaning, '106', today, day(2), 'leak'))
  assert.equal(openJob(blocked, '106', 'Cleaning'), undefined)
  assert.equal(blocked.units.find((u) => u.id === '106')?.cleaning, undefined)
})

test('L-7: mobiles, names, emails and GSTINs are checked more closely', () => {
  assert.equal(cleanMobile('0012345678'), '0012345678')
  assert.equal(isGuestMobile('0012345678'), false)
  assert.equal(cleanMobile('0044 7700 900123'), '+447700900123')
  assert.equal(cleanMobile('+91 55500 00101'), '5550000101')
  const d = fresh()
  // The same person with two spaces in the name is not a second guest
  const again = ok(createBooking(d, { ...base, mobile: d.guests[0].mobile, name: d.guests[0].name.replace(' ', '  ') }))
  assert.equal(again.guests.length, d.guests.length)
  refused(saveInvoiceDetails(d, 'g1', { address: '', email: 'a@example..com', gstin: '' }), /email/)
  refused(saveInvoiceDetails(d, 'g1', { address: '', email: `${'a'.repeat(200)}@example.com`, gstin: '' }), /email/)
  refused(saveInvoiceDetails(d, 'g1', { address: '', email: '', gstin: '00AAAAA0000A1Z5' }), /GSTIN/)
  ok(saveInvoiceDetails(d, 'g1', { address: '', email: 'a.b@example.co.in', gstin: '27AAAAA0000A1Z5' }))
  refused(saveGuest(d, 'g1', { name: 'A'.repeat(101), notes: '' }), /100 letters/)
  refused(saveGuest(d, 'g1', { name: `Aarav ${'x'.repeat(41)}`, notes: '' }), /Put a space/)
  refused(createBooking(d, { ...base, name: 'B'.repeat(300) }), /100 letters/)
})

test('L-8 and L-9: settings that would break bills, bookings or the layout are refused', () => {
  const d = fresh()
  const types = d.roomTypes
  const set = (change: Partial<Data['settings']>, roomTypes = types) => saveSettings(d, { ...d.settings, ...change }, roomTypes, 'Owner')
  refused(set({ roomGstLow: 18, roomGstHigh: 5 }), /lower GST rate/)
  refused(set({}, types.map((t) => ({ ...t, withBreakfastPrice: t.roomOnlyPrice - 100 }))), /with breakfast cannot be below/)
  refused(set({ extras: [...d.settings.extras, { name: 'Cancellation charge', price: rs(100), gstRate: 18 }] }), /cannot be a service name/)
  refused(set({ extras: [...d.settings.extras, { name: 'Dinner × 2', price: rs(100), gstRate: 18 }] }), /cannot be a service name/)
  refused(set({}, types.map((t) => ({ ...t, maxGuests: 999 }))), /1 to 50/)
  // SR-1035 has six adults in a Family Room
  refused(set({}, types.map((t) => (t.id === 'family' ? { ...t, maxGuests: 4 } : t))), /SR-10\d\d has \d guests in F\d/)
  ok(set({}, types.map((t) => (t.id === 'deluxe' ? { ...t, maxGuests: 5 } : t))))
  for (const bad of ['1,2', 'A 1', '-', '<B>1</B>', 'X'.repeat(9)]) refused(addUnit(d, bad, 'deluxe', 'Owner'), /unit number/)
  assert.equal(ok(addUnit(d, 'c-12', 'deluxe', 'Owner')).units.at(-1)!.id, 'C-12')
  // A booking made before a limit was lowered can still be edited, but cannot grow
  const small = { ...d, roomTypes: types.map((t) => (t.id === 'family' ? { ...t, maxGuests: 4 } : t)) }
  const b = byId(small, 'SR-1035')
  const edit = { adults: b.adults, children: b.children, mealPlan: b.mealPlan, discountPerNight: 0, source: b.source, extraBed: false, requests: 'Late arrival' }
  assert.equal(byId(ok(editBooking(small, b.id, edit)), b.id).requests, 'Late arrival')
  refused(editBooking(small, b.id, { ...edit, children: 1 }), /holds 4 guests/)
})

test('L-11: one paisa and one guest are written as one', () => {
  assert.equal(rupeesInWords(1), 'One paisa')
  assert.equal(rupeesInWords(2), 'Two paise')
  const d = fresh()
  const one = { ...d, roomTypes: d.roomTypes.map((t) => (t.id === 'deluxe' ? { ...t, maxGuests: 1 } : t)) }
  refused(createBooking(one, base), /107 holds 1 guest at most/)
})

test('L-23 and L-5: a listed service keeps its GST rate when typed by hand, and texts have a length', () => {
  const d = fresh()
  const dinner = { ...d, settings: { ...d.settings, extras: d.settings.extras.map((e) => (e.name === 'Dinner' ? { ...e, gstRate: 5 } : e)) } }
  const add = (description: string) => ok(addCharge(dinner, 'SR-1018', { description, amount: rs(1800), gstRate: 18 })).charges.at(-1)!
  assert.equal(add('Dinner × 3').gstRate, 5)
  assert.equal(add('Dinner').gstRate, 5)
  assert.equal(add('Dinner for 3').gstRate, 18)
  refused(addCharge(d, 'SR-1018', { description: 'cancellation charge', amount: rs(100), gstRate: 18 }), /kept for cancelled bookings/)
  refused(addCharge(d, 'SR-1018', { description: 'x'.repeat(81), amount: rs(100), gstRate: 18 }), /80 letters/)
  refused(addPayment(d, 'SR-1018', { ...cash(100), reference: 'r'.repeat(61) }), /60 letters/)
})

test('a payment that money was returned out of cannot be taken off the bill', () => {
  // 101 is paid in full. A discount afterwards leaves ₹472 to return, and it is returned
  const d = fresh()
  const b = byId(d, 'SR-1019')
  const less = ok(editBooking(d, b.id, { adults: b.adults, children: b.children, mealPlan: b.mealPlan, discountPerNight: 0, discountPercent: 10, source: b.source, extraBed: false, requests: '' }))
  const payment = { kind: 'payments' as const, id: d.payments.find((p) => p.bookingId === b.id && p.kind === 'Received')!.id }
  const asked = ok(requestRefund(less, b.id, cash(472), 'Receptionist'))
  refused(correctEntry(asked, payment, 'typed twice', 'Owner'), /refund out of this money is waiting/)
  const returned = ok(decideRefund(asked, asked.payments.at(-1)!.id, true, 'Owner'))
  refused(correctEntry(returned, payment, 'typed twice', 'Owner'), /Cancel that refund first/)
  // A correction asked for before the refund is stopped when the owner comes to approve it
  const early = ok(correctEntry(less, payment, 'typed twice', 'Receptionist'))
  const then = ok(requestRefund(early, b.id, cash(472), 'Owner'))
  refused(decideCorrection(then, payment, true, 'Owner'), /Cancel that refund first, or reject this correction/)
  ok(decideCorrection(then, payment, false, 'Owner'))
  // With the refund itself taken off first, the payment can be corrected
  const undone = ok(correctEntry(returned, { kind: 'payments', id: returned.payments.at(-1)!.id }, 'not paid out after all', 'Owner'))
  ok(correctEntry(undone, payment, 'typed twice', 'Owner'))
})

test('records are looked over before they are used', () => {
  const d = fresh()
  assert.equal(recordsProblem(d), null)
  assert.equal(recordsProblem(JSON.parse(JSON.stringify(d))), null)
  const cases: [string, unknown][] = [
    ['settings', { ...d, settings: undefined }],
    ['payments', { ...d, payments: {} }],
    ['amount', { ...d, payments: [...d.payments, { ...d.payments[0], id: 'pX', amount: 'lots' }] }],
    ['amount', { ...d, payments: [...d.payments, { ...d.payments[0], id: 'pY', amount: -50000000 }] }],
    ['a room that is not', { ...d, bookings: d.bookings.map((b, i) => (i ? b : { ...b, unitId: 'ZZZ' })) }],
    ['same number', { ...d, bookings: [...d.bookings, d.bookings[0]] }],
    ['0 to 100', { ...d, settings: { ...d.settings, discountLimit: 5000 } }],
    ['0 to 100', { ...d, settings: { ...d.settings, roomGstLow: -50 } }],
    ['room type', { ...d, roomTypes: d.roomTypes.slice(1) }],
    ['bookings', { ...d, bookings: null }],
    ['not the app', null],
    ['not the app', 'text'],
  ]
  for (const [words, bad] of cases) assert.match(recordsProblem(bad) ?? 'no problem found', new RegExp(words))
})
