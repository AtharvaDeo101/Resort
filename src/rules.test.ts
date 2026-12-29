import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addAdult,
  amountInWords,
  removeAdult,
  rupeesInWords,
  withCommas,
  addCharge,
  addDays,
  addPayment,
  addUnit,
  billFor,
  blockForRepair,
  calculateBill,
  cancelBooking,
  cancelRooms,
  changeStay,
  chargeOverstay,
  checkIn,
  checkOut,
  checkOutRefusal,
  checkOutRooms,
  clearRecords,
  closeOldBookings,
  correctEntry,
  correctionsWaiting,
  decideCorrection,
  decideRefund,
  discountRefusal,
  editBooking,
  endRepair,
  extraLines,
  financialYear,
  findClash,
  clashReason,
  clockTime,
  freeUnits,
  hasStatus,
  invoiceRooms,
  invoiceTitle,
  keepInvoiceNumbers,
  leaveEarly,
  markAttendance,
  markRoom,
  money,
  monthRevenue,
  nextInvoiceNo,
  overstay,
  parseRupees,
  payRooms,
  presentCount,
  printTitle,
  addStockItem,
  recordStock,
  refundDue,
  removeUnit,
  requestRefund,
  type Result,
  removeSpec,
  removeIdDocument,
  requiredSides,
  saveIdDocument,
  setTwoSided,
  roomRefusal,
  roomState,
  roomStatus,
  roomStatuses,
  saveInvoiceDetails,
  saveSettings,
  saveSpec,
  saveStaff,
  saveUnit,
  setSpecRooms,
  specsOf,
  startCleaning,
  statusForStay,
  statusRefusal,
  stockLeft,
  takesExtraBed,
  todaySummary,
  waiveOverstay,
} from './rules.ts'
import { sampleData } from './sample.ts'
import type { Booking, BookingStatus, Data } from './types.ts'

const today = '2026-12-23'
const rs = (rupees: number) => rupees * 100
const day = (n: number) => addDays(today, n)
const fresh = () => sampleData(today)

function ok(result: Result): Data {
  assert.ok(result.ok, result.ok ? '' : result.reason)
  return result.data
}
function refused(result: Result, reason: RegExp) {
  assert.ok(!result.ok, 'expected a refusal')
  assert.match(result.reason, reason)
}
const find = (d: Data, match: (b: Booking) => boolean) => {
  const b = d.bookings.find(match)
  assert.ok(b)
  return b
}
const byId = (d: Data, id: string) => find(d, (b) => b.id === id)
const cash = (rupees: number) => ({ amount: rs(rupees), mode: 'Cash' as const, reference: '' })
const upi = (rupees: number) => ({ amount: rs(rupees), mode: 'UPI' as const, reference: 'T1' })

const unpaidDeparture = (d: Data) => find(d, (b) => b.unitId === 'E5' && b.status === 'Checked-in')
const dirtyArrival = (d: Data) => find(d, (b) => b.unitId === '204' && b.status === 'Confirmed')
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `Adult ${i}`, idType: 'Passport' as const, last4: '1234' }))

const rateFor = (price: number, discount = 0, extraBed = 0) =>
  calculateBill(
    {
      checkIn: today,
      checkOut: day(1),
      pricePerNight: rs(price),
      discountPerNight: rs(discount),
      extraBedPerNight: rs(extraBed),
      status: 'Confirmed',
    },
    [],
    [],
    fresh().settings,
  ).roomGstRate

// ---------- Bill ----------

test('test bill 1: Deluxe, 1 night, discount and bonfire', () => {
  const d = fresh()
  const bill = billFor(d, find(d, (b) => b.guestId === 'g7'))
  assert.equal(bill.room, rs(4500))
  assert.equal(bill.discount, rs(500))
  assert.equal(bill.roomGst, rs(200))
  assert.equal(bill.extras[0].amount, rs(800))
  assert.equal(bill.extras[0].gst, rs(144))
  assert.equal(bill.total, rs(5144))
  assert.equal(bill.balance, 0)
})

test('test bill 2: Executive, 2 nights, part paid', () => {
  const d = fresh()
  const bill = billFor(d, unpaidDeparture(d))
  assert.equal(bill.room, rs(16800))
  assert.equal(bill.roomGst, rs(3024))
  assert.equal(bill.extras[0].gst, rs(144))
  assert.equal(bill.total, rs(20768))
  assert.equal(bill.received, rs(5000))
  assert.equal(bill.balance, rs(15768))
})

test('room GST changes just above ₹7,500 a night, after discount and extra bed', () => {
  assert.equal(rateFor(7500), 5)
  assert.equal(rateFor(7501), 18)
  assert.equal(rateFor(8000, 500), 5)
  assert.equal(rateFor(7000, 0, 1000), 18)
})

test('CGST equals SGST, and the lines plus rounding add up to a whole-rupee total', () => {
  const d = fresh()
  const booking = { ...unpaidDeparture(d), pricePerNight: 123_457 }
  const bill = billFor(d, booking)
  assert.equal(bill.cgst, bill.sgst)
  assert.notEqual(bill.rounding, 0)
  assert.ok(Math.abs(bill.rounding) <= 50)
  assert.equal(bill.total % 100, 0)
  const extras = bill.extras.reduce((n, e) => n + e.amount, 0)
  assert.equal(bill.room - bill.discount + bill.extraBed + extras + bill.cgst + bill.sgst + bill.rounding, bill.total)
})

test('a 15% discount is accepted and anything above is refused', () => {
  assert.equal(discountRefusal(rs(4500), rs(675), 15), null)
  assert.equal(discountRefusal(rs(4500), rs(675) + 1, 15), 'The most discount you can give is ₹675 (15% of the room price)')
  assert.ok(discountRefusal(rs(4500), -1, 15))
})

test('every sample stay that has ended is settled', () => {
  const d = fresh()
  for (const b of d.bookings) if (b.status === 'Checked-out') assert.equal(billFor(d, b).balance, 0, b.id)
})

// ---------- Availability ----------

test('same-day turnover is allowed and a one-night overlap is refused', () => {
  const d = fresh()
  // 102 is taken from yesterday until day 2
  assert.equal(findClash(d, '102', day(2), day(3)), null)
  assert.equal(findClash(d, '102', day(-3), day(-1)), null)
  assert.equal(findClash(d, '102', day(1), day(3))?.kind, 'booking')
  assert.equal(findClash(d, '102', day(-3), day(5))?.kind, 'booking')
})

test('a guest who has not left still holds the unit tonight', () => {
  const late = sampleData(today)
  late.settings.demoDate = day(1) // 101 was due out on day 0
  const clash = findClash(late, '101', day(1), day(2))
  assert.equal(clash?.kind, 'booking')
  assert.match(clashReason(late, clash!), /101 is still occupied by Joseph Fernandes .* due out on 23 Dec/)
  assert.ok(!freeUnits(late, day(1), day(2), 1).some((u) => u.id === '101'))
  assert.equal(findClash(late, '101', day(2), day(3)), null)
})

test('repair blocks clash; cancelled, no-show and checked-out bookings do not', () => {
  const d = fresh()
  assert.equal(findClash(d, '206', day(2), day(4))?.kind, 'repair')
  assert.equal(findClash(d, '206', day(3), day(4)), null)
  assert.equal(findClash(d, 'E4', day(3), day(5)), null) // cancelled
  assert.equal(findClash(d, '203', day(-5), day(-4)), null) // no-show
  assert.equal(findClash(d, '101', day(-40), day(-38)), null) // checked out
})

test('free units fit the guests and leave out taken and blocked ones', () => {
  const d = fresh()
  const list = freeUnits(d, today, day(1), 4).map((u) => u.id)
  assert.ok(list.includes('E2') && list.includes('F3'))
  for (const id of ['103', '206', 'E1', 'F1', 'F2']) assert.ok(!list.includes(id), id)
  assert.deepEqual(freeUnits(d, today, day(1), 5).map((u) => u.id), ['F3', 'F4']) // only Family holds 5
  assert.ok(!freeUnits(d, today, day(1), 1).some((u) => u.id === '206'))
  assert.deepEqual(freeUnits(d, today, today, 1), [])
})

test('moving a booking onto a taken unit is refused and names the booking in the way', () => {
  const d = fresh()
  const booking = find(d, (b) => b.unitId === '201' && b.status === 'Confirmed')
  const inWay = find(d, (b) => b.unitId === '102' && b.status === 'Checked-in')
  refused(changeStay(d, booking.id, { unitId: '102' }), new RegExp(`Swati Chavan \\(${inWay.id}\\)`))
  refused(changeStay(d, booking.id, { unitId: '206' }), /AC repair/)
  assert.equal(byId(ok(changeStay(d, booking.id, { unitId: '203' })), booking.id).unitId, '203')
})

test('bad dates and too many guests are refused', () => {
  const d = fresh()
  const booking = find(d, (b) => b.unitId === 'F3' && b.status === 'Confirmed') // 6 guests
  refused(changeStay(d, booking.id, { checkOut: booking.checkIn }), /after check-in/)
  refused(changeStay(d, booking.id, { checkIn: day(-1) }), /past/)
  refused(changeStay(d, booking.id, { checkOut: '' }), /both dates/)
  refused(changeStay(d, booking.id, { unitId: 'E2' }), /holds 4 guests/)
})

// ---------- Statuses, check-in and check-out ----------

test('only the allowed status changes are accepted', () => {
  const all: BookingStatus[] = ['Confirmed', 'Checked-in', 'Checked-out', 'Cancelled', 'No-show']
  const allowed = all.flatMap((a) => all.filter((b) => !statusRefusal(a, b)).map((b) => `${a} > ${b}`))
  assert.deepEqual(allowed, [
    'Confirmed > Checked-in',
    'Confirmed > Cancelled',
    'Confirmed > No-show',
    'Checked-in > Checked-out',
  ])
})

test('check-in to a dirty unit is refused, then works after cleaning or a swap', () => {
  const d = fresh()
  const { id } = dirtyArrival(d)
  refused(checkIn(d, id, ids(2)), /dirty/)
  const cleaned = ok(checkIn(ok(markRoom(d, '204', true)), id, ids(2)))
  assert.equal(roomState(cleaned, '204'), 'Occupied')
  assert.equal(cleaned.guestIds.length, d.guestIds.length + 2)
  assert.equal(new Set(cleaned.guestIds.map((g) => g.id)).size, cleaned.guestIds.length)
  const swapped = ok(checkIn(ok(changeStay(d, id, { unitId: '203' })), id, ids(2)))
  assert.equal(roomState(swapped, '203'), 'Occupied')
})

test('check-in is refused while blocked, still occupied, too early or without proper IDs', () => {
  const d = fresh()
  const { id } = dirtyArrival(d)
  const blocked = {
    ...d,
    repairBlocks: [...d.repairBlocks, { id: 'rx', unitId: '204', from: today, to: day(1), reason: 'Leak' }],
  }
  refused(checkIn(blocked, id, ids(2)), /out of order/)
  refused(checkIn(d, find(d, (b) => b.unitId === 'E5' && b.status === 'Confirmed').id, ids(2)), /still occupied/)
  refused(checkIn(d, find(d, (b) => b.unitId === '201' && b.status === 'Confirmed').id, ids(2)), /starts on/)
  const clean = ok(markRoom(d, '204', true))
  refused(checkIn(clean, id, ids(1)), /each of the 2 adults/)
  for (const last4 of ['123', '12345', '12a4', ''])
    refused(checkIn(clean, id, [...ids(1), { ...ids(1)[0], last4 }]), /last 4 digits/)
})

test('check-out waits for a zero balance; cash plus UPI settles it and the room turns dirty', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  refused(checkOut(d, id), /₹15,768 is still to be paid/)
  const part = ok(addPayment(d, id, cash(10000)))
  refused(checkOut(part, id), /₹5,768/)
  const paid = ok(addPayment(part, id, upi(5768)))
  assert.equal(billFor(paid, byId(paid, id)).balance, 0)
  const left = ok(checkOut(paid, id))
  assert.equal(byId(left, id).status, 'Checked-out')
  assert.equal(roomState(left, 'E5'), 'Dirty')
  refused(checkOut(left, id), /cannot become/)
})

test('leaving early charges nights stayed, at least one, and frees the rest', () => {
  const d = fresh()
  const fourNights = find(d, (b) => b.unitId === 'E1' && b.status === 'Checked-in') // here 2 nights of 4
  assert.match(checkOutRefusal(d, fourNights.id)!, /Leaving today/)
  const early = ok(leaveEarly(d, fourNights.id))
  assert.equal(billFor(early, byId(early, fourNights.id)).nights, 2)
  assert.equal(findClash(early, 'E1', today, day(2)), null)

  const arrivedToday = find(d, (b) => b.unitId === 'S2' && b.status === 'Checked-in')
  const sameDay = ok(leaveEarly(d, arrivedToday.id))
  assert.equal(billFor(sameDay, byId(sameDay, arrivedToday.id)).nights, 1)
})

test('staying longer checks the extra nights; a guest in the house can move to a clean unit', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d) // C5 has an arrival today
  refused(changeStay(d, id, { checkOut: day(1) }), /Ritu Agarwal/)
  refused(changeStay(d, id, { checkOut: day(1), unitId: '204' }), /Deepak|taken|dirty/)
  const moved = ok(changeStay(d, id, { checkOut: day(1), unitId: 'E2' }))
  assert.equal(billFor(moved, byId(moved, id)).nights, 3)
  assert.equal(roomState(moved, 'E2'), 'Occupied')
  assert.equal(roomState(moved, 'E5'), 'Dirty')
  refused(changeStay(d, id, { checkIn: day(-1) }), /already checked in/)
  // A repair that ended today overlaps nights already spent, not the ones to come
  const repaired = ok(endRepair(d, 'r1'))
  assert.equal(byId(ok(changeStay(repaired, id, { checkOut: day(1), unitId: '206' })), id).unitId, '206')
})

test('charges and payments are refused when invalid or after check-out', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  const dinner = { description: 'Dinner', amount: rs(600), gstRate: 18 }
  assert.equal(billFor(ok(addCharge(d, id, dinner)), byId(d, id)).balance, rs(15768 + 708))
  refused(addCharge(d, id, { ...dinner, amount: 0 }), /above zero/)
  refused(addCharge(d, id, { ...dinner, description: ' ' }), /what the charge/)
  refused(addPayment(d, id, cash(0)), /above zero/)
  refused(addPayment(d, id, cash(-5)), /above zero/)
  const past = find(d, (b) => b.status === 'Checked-out').id
  refused(addCharge(d, past, dinner), /Checked-out/)
  refused(addPayment(d, past, cash(1)), /Checked-out/)
})

test('the same charge added again is one line with a count, and the bill still charges for each', () => {
  let d = fresh()
  const { id } = unpaidDeparture(d)
  const before = billFor(d, byId(d, id))
  const dinner = { description: 'Dinner', amount: rs(600), gstRate: 18 }
  for (const charge of [dinner, { ...dinner, amount: rs(500) }, dinner]) d = ok(addCharge(d, id, charge))
  const bill = billFor(d, byId(d, id))
  const lines = extraLines(bill.extras).slice(before.extras.length)
  assert.deepEqual(
    lines.map((l) => [l.description, l.amount, l.gst]),
    [['Dinner × 2', rs(1200), rs(216)], ['Dinner', rs(500), rs(90)]],
  )
  assert.equal(bill.total, before.total + rs(1700 + 306))
})

// ---------- Refunds and cancelling ----------

test('an overpayment blocks check-out until the owner approves the refund', () => {
  let d = fresh()
  const { id } = unpaidDeparture(d)
  // Paid in full, then ₹232 was taken off the bill
  d = ok(addPayment(d, id, cash(15768)))
  d = { ...d, payments: [...d.payments, { ...cash(232), id: 'over', bookingId: id, date: today, kind: 'Received' }] }
  assert.equal(refundDue(billFor(d, byId(d, id))), rs(232))
  refused(checkOut(d, id), /₹232 must be returned/)
  refused(requestRefund(d, id, cash(233), 'Receptionist'), /Only ₹232/)
  d = ok(requestRefund(d, id, cash(232), 'Receptionist'))
  refused(checkOut(d, id), /waiting for the owner/)
  refused(requestRefund(d, id, cash(1), 'Receptionist'), /nothing to return/)
  const refund = d.payments.at(-1)!
  refused(decideRefund(d, refund.id, true, 'Receptionist'), /Only the owner/)
  const approved = ok(decideRefund(d, refund.id, true, 'Owner'))
  assert.equal(billFor(approved, byId(approved, id)).balance, 0)
  ok(checkOut(approved, id))
  refused(decideRefund(approved, refund.id, true, 'Owner'), /not waiting/)
  // Rejected: still owed, so it can be asked for again
  const rejected = ok(decideRefund(d, refund.id, false, 'Owner'))
  assert.equal(refundDue(billFor(rejected, byId(rejected, id))), rs(232))
  // A charge added after the request uses the money up
  const later = ok(addCharge(d, id, { description: 'Laundry', amount: rs(300), gstRate: 18 }))
  refused(decideRefund(later, refund.id, true, 'Owner'), /no longer owed/)
})

test('cancelling returns the chosen refund and keeps the rest as a cancellation charge', () => {
  const d = fresh()
  const { id } = find(d, (b) => b.guestId === 'g29') // ₹4,000 paid
  refused(cancelBooking(d, id, 'Cancelled', cash(4001), 'Owner'), /no more than that/)
  refused(cancelBooking(d, id, 'No-show', cash(0), 'Owner'), /not due until/)

  const asked = ok(cancelBooking(d, id, 'Cancelled', upi(1500), 'Receptionist'))
  assert.equal(billFor(asked, byId(asked, id)).total, rs(2500))
  assert.equal(billFor(asked, byId(asked, id)).balance, -rs(1500))
  assert.equal(findClash(asked, 'E3', day(3), day(5)), null)
  const settled = ok(decideRefund(asked, asked.payments.at(-1)!.id, true, 'Owner'))
  assert.equal(billFor(settled, byId(settled, id)).balance, 0)

  const kept = ok(cancelBooking(d, id, 'Cancelled', cash(0), 'Receptionist'))
  assert.equal(billFor(kept, byId(kept, id)).balance, 0)
  assert.equal(kept.payments.length, d.payments.length)

  const full = ok(cancelBooking(d, id, 'Cancelled', cash(4000), 'Owner'))
  assert.equal(billFor(full, byId(full, id)).balance, 0)
  assert.equal(billFor(full, byId(full, id)).total, 0)
})

test('no-show works on the day, and a guest in the house cannot be cancelled', () => {
  const d = fresh()
  const { id } = dirtyArrival(d)
  assert.equal(byId(ok(cancelBooking(d, id, 'No-show', cash(0), 'Receptionist')), id).status, 'No-show')
  refused(cancelBooking(d, unpaidDeparture(d).id, 'Cancelled', cash(0), 'Owner'), /cannot become/)
})

// ---------- Rooms ----------

test('room state comes from bookings and repair blocks', () => {
  const d = fresh()
  assert.deepEqual(
    ['101', '206', '204', '203'].map((u) => roomState(d, u)),
    ['Occupied', 'Out of order', 'Dirty', 'Clean'],
  )
  refused(markRoom(d, '101', true), /occupied/)
})

test('a repair block needs a reason, valid dates and an empty unit, and can end early', () => {
  const d = fresh()
  refused(blockForRepair(d, '203', today, day(1), ' '), /reason/)
  refused(blockForRepair(d, '203', today, today, 'Leak'), /after the start/)
  refused(blockForRepair(d, '203', day(-1), day(1), 'Leak'), /past/)
  refused(blockForRepair(d, '101', today, day(1), 'Leak'), /occupied/)
  refused(blockForRepair(d, '201', today, day(2), 'Leak'), /Karan Mehta/)
  const blocked = ok(blockForRepair(d, '203', today, day(2), 'Leak'))
  assert.equal(roomState(blocked, '203'), 'Out of order')
  const ended = ok(endRepair(blocked, blocked.repairBlocks.at(-1)!.id))
  assert.equal(roomState(ended, '203'), 'Clean')
  const old = ok(endRepair(d, 'r1'))
  assert.equal(roomState(old, '206'), 'Clean')
  assert.equal(old.repairBlocks[0].from, day(-1)) // the days already lost stay on record
})

// ---------- Today ----------

test('Today matches a hand count of the sample data', () => {
  const s = todaySummary(fresh())
  assert.equal(s.arrivals.length, 4)
  assert.equal(s.departures.length, 2)
  assert.deepEqual([s.occupied, s.outOfOrder, s.units], [8, 1, 95])
  assert.ok(s.dues.some((x) => x.balance === rs(15768)))
  assert.ok(!s.dues.some((x) => x.booking.unitId === '101')) // paid in full
  assert.equal(s.refundsWaiting.length, 1)
})

test('arrivals and departures not dealt with stay on the list the next day', () => {
  const d = fresh()
  const next = { ...d, settings: { ...d.settings, demoDate: day(1) } }
  const s = todaySummary(next)
  assert.ok(s.arrivals.some((b) => b.id === dirtyArrival(d).id))
  assert.ok(s.departures.some((b) => b.id === unpaidDeparture(d).id))
})

test('month revenue counts approved refunds only, on the day they are approved', () => {
  const d = fresh()
  const before = monthRevenue(d)
  const after = monthRevenue(ok(decideRefund(d, 'p-refund', true, 'Owner')))
  assert.equal(before.refunded, 0)
  assert.equal(after.refunded, rs(3000))
  assert.equal(after.received, before.received)
})

// ---------- Stock, staff, settings ----------

test('stock is the sum of its movements and never goes below zero', () => {
  const d = fresh()
  assert.equal(stockLeft(d, 's4'), 36)
  refused(recordStock(d, 's4', 37, 'Used', 'Owner'), /Only 36 pieces/)
  refused(recordStock(d, 's4', 0, 'Used', 'Owner'), /above zero/)
  refused(recordStock(d, 's4', 1.5, 'Used', 'Owner'), /whole number/)
  assert.equal(stockLeft(ok(recordStock(d, 's4', 36, 'Used', 'Receptionist')), 's4'), 0)
  assert.equal(stockLeft(ok(recordStock(d, 's4', 10, 'Stock in', 'Owner')), 's4'), 46)
})

test('a new stock item starts with the quantity on the shelf', () => {
  const d = fresh()
  const tea = { name: ' Green tea ', unitOfMeasure: 'boxes', lowStockLevel: 5, photo: 'data:image/jpeg;base64,x' }
  const added = ok(addStockItem(d, tea, 20, 'Owner'))
  const item = added.stockItems.at(-1)!
  assert.equal(item.name, 'Green tea')
  assert.equal(item.photo, tea.photo)
  assert.equal(stockLeft(added, item.id), 20)
  assert.equal(ok(addStockItem(d, tea, 0, 'Owner')).stockMovements.length, d.stockMovements.length)
  refused(addStockItem(added, { ...tea, name: 'green TEA' }, 1, 'Owner'), /already in the list/)
  refused(addStockItem(d, { ...tea, name: ' ' }, 1, 'Owner'), /item name/)
  refused(addStockItem(d, { ...tea, unitOfMeasure: '' }, 1, 'Owner'), /counted/)
  refused(addStockItem(d, tea, NaN, 'Owner'), /whole number/)
  refused(addStockItem(d, { ...tea, lowStockLevel: -1 }, 1, 'Owner'), /low stock/)
  refused(addStockItem(d, tea, 1, 'Receptionist'), /Only the owner/)
})

test('the receptionist can only record stock used, and cannot change staff or settings', () => {
  const d = fresh()
  refused(recordStock(d, 's4', 1, 'Stock in', 'Receptionist'), /Only the owner/)
  refused(recordStock(d, 's4', 1, 'Damaged', 'Receptionist'), /Only the owner/)
  refused(saveStaff(d, d.staff[0], 'Receptionist'), /Only the owner/)
  refused(markAttendance(d, 'e1', true, 'Receptionist'), /Only the owner/)
  refused(saveSettings(d, d.settings, d.roomTypes, 'Receptionist'), /Only the owner/)
  refused(addUnit(d, 'E99', 'executive', 'Receptionist'), /Only the owner/)
  refused(removeUnit(d, 'E8', 'Receptionist'), /Only the owner/)
})

test('present count covers active staff on the demo date', () => {
  const d = fresh()
  assert.deepEqual(presentCount(d), { present: 8, active: 9 })
  assert.equal(presentCount(ok(markAttendance(d, 'e6', true, 'Owner'))).present, 9)
  assert.equal(presentCount(ok(markAttendance(d, 'e1', false, 'Owner'))).present, 7)
  assert.deepEqual(presentCount(ok(saveStaff(d, { ...d.staff[0], active: false }, 'Owner'))), { present: 7, active: 8 })
  refused(markAttendance(d, 'e10', true, 'Owner'), /not active/)
})

test('staff are added and edited with a valid, unused mobile', () => {
  const d = fresh()
  const person = { id: '', name: 'New Person', role: 'Cook', mobile: '5555555555', shift: 'Night' as const, active: true }
  const added = ok(saveStaff(d, person, 'Owner'))
  assert.equal(added.staff.length, 11)
  assert.equal(new Set(added.staff.map((s) => s.id)).size, 11)
  refused(saveStaff(d, { ...person, mobile: '123' }, 'Owner'), /10-digit/)
  refused(saveStaff(d, { ...person, mobile: d.staff[0].mobile }, 'Owner'), /Sunil Tambe/)
  refused(saveStaff(d, { ...person, name: ' ' }, 'Owner'), /name/)
})

test('settings refuse bad values; a price change leaves saved bookings alone', () => {
  const d = fresh()
  refused(saveSettings(d, { ...d.settings, roomGstLow: 101 }, d.roomTypes, 'Owner'), /0 to 100/)
  refused(saveSettings(d, { ...d.settings, resortName: '' }, d.roomTypes, 'Owner'), /resort name/)
  const dearer = d.roomTypes.map((t) => ({ ...t, roomOnlyPrice: rs(9999), withBreakfastPrice: rs(10999) }))
  const saved = ok(saveSettings(d, d.settings, dearer, 'Owner'))
  assert.equal(billFor(saved, unpaidDeparture(saved)).total, rs(20768))
  refused(addUnit(d, 'e1', 'executive', 'Owner'), /already exists/)
  refused(removeUnit(d, 'E1', 'Owner'), /on record/)
  assert.equal(ok(removeUnit(d, 'E8', 'Owner')).units.length, 94)
})

test('invoice details: address, email and GSTIN are optional, checked, and kept for one guest only', () => {
  const d = fresh()
  const { guestId } = unpaidDeparture(d)
  const guest = (data: Data) => data.guests.find((g) => g.id === guestId)
  const saved = ok(saveInvoiceDetails(d, guestId, { address: ' 1 Test Road,\n Pune ', email: ' a@example.com ', gstin: '27aaaaa0000a1z5' }))
  assert.equal(guest(saved)?.address, '1 Test Road, Pune')
  assert.equal(guest(saved)?.email, 'a@example.com')
  assert.equal(guest(saved)?.gstin, '27AAAAA0000A1Z5')
  assert.equal(saved.guests.filter((g) => g.gstin).length, 1)
  assert.equal(guest(ok(saveInvoiceDetails(saved, guestId, { address: '', email: '', gstin: '' })))?.gstin, undefined)
  refused(saveInvoiceDetails(d, guestId, { address: '', email: 'a@b', gstin: '' }), /email/)
  refused(saveInvoiceDetails(d, guestId, { address: '', email: '', gstin: '27AAAAA0000A1Z' }), /GSTIN/)
})

test('the resort’s times, website and GSTIN can be blank, and times are shown as staff say them', () => {
  const d = fresh()
  const withTime = (checkInTime?: string) => saveSettings(d, { ...d.settings, checkInTime }, d.roomTypes, 'Owner')
  ok(withTime(undefined))
  assert.equal(ok(withTime('13:00')).settings.checkInTime, '13:00')
  refused(withTime('25:00'), /times/)
  refused(saveSettings(d, { ...d.settings, gstin: '27AAAAA' }, d.roomTypes, 'Owner'), /GSTIN/)
  const resort = ok(saveSettings(d, { ...d.settings, gstin: '27aaaaa0000a1z5', website: ' ' }, d.roomTypes, 'Owner')).settings
  assert.deepEqual([resort.gstin, resort.website], ['27AAAAA0000A1Z5', undefined])
  assert.deepEqual(['13:00', '10:30', '00:00', '12:00'].map(clockTime), ['1 PM', '10:30 AM', '12 AM', '12 PM'])
})

test('rules never edit the data they are given', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  ok(addPayment(d, id, cash(1)))
  ok(changeStay(d, id, { unitId: 'E2' }))
  ok(cancelBooking(d, dirtyArrival(d).id, 'Cancelled', cash(500), 'Owner'))
  ok(recordStock(d, 's1', 1, 'Used', 'Owner'))
  assert.deepEqual(d, fresh())
})

test('money is read and shown in rupees', () => {
  assert.equal(money(2076800), '₹20,768')
  assert.equal(money(-1050), '-₹10.50')
  assert.equal(parseRupees('20,768.5'), 2076850)
  for (const bad of ['', '-5', '1.234', 'abc', '1e3']) assert.equal(parseRupees(bad), null)
})

// ---------- Room specifications, cleaning and Home ----------

const owner = 'Owner' as const
const spec = (d: Data, name: string) => d.roomSpecs.find((s) => s.name === name)!

test('the owner adds, renames, gives to rooms and deletes specifications', () => {
  let d = sampleData('2026-12-23')
  d = ok(saveSpec(d, { id: '', name: '  Bath  tub ' }, owner))
  assert.equal(d.roomSpecs.at(-1)!.name, 'Bath tub')
  d = ok(setSpecRooms(d, d.roomSpecs.at(-1)!.id, ['107', '102'], owner))
  d = ok(saveUnit(d, '107', { roomTypeId: 'deluxe', specIds: [d.roomSpecs.at(-1)!.id, spec(d, 'Pool View').id, 'gone'] }, owner))
  assert.deepEqual([specsOf(d, '107'), specsOf(d, '102')], [['Pool View', 'Bath tub'], ['Bath tub']])
  d = ok(saveSpec(d, { ...spec(d, 'Bath tub'), name: 'Bathtub' }, owner))
  assert.deepEqual(specsOf(d, '102'), ['Bathtub'])
  assert.deepEqual(specsOf(ok(markRoom(d, '107', false)), '107'), ['Pool View', 'Bathtub'])
  d = ok(removeSpec(d, spec(d, 'Bathtub').id, owner))
  assert.deepEqual([specsOf(d, '107'), specsOf(d, '102')], [['Pool View'], []])
  const why = (r: Result) => (r.ok ? assert.fail('should be refused') : r.reason)
  assert.match(why(saveSpec(d, { id: '', name: 'pool view' }, owner)), /already in the list/)
  assert.match(why(saveSpec(d, { id: '', name: ' ' }, owner)), /Enter the spec/)
  for (const r of [
    saveSpec(d, { id: '', name: 'Sofa' }, 'Receptionist'),
    removeSpec(d, 'x1', 'Receptionist'),
    setSpecRooms(d, 'x1', [], 'Receptionist'),
    saveUnit(d, '101', { roomTypeId: 'deluxe', specIds: [] }, 'Receptionist'),
  ])
    assert.match(why(r), /Only the owner/)
  // F3 is booked for 6, and a deluxe room holds 4
  assert.match(why(saveUnit(d, 'F3', { roomTypeId: 'deluxe', specIds: [] }, owner)), /6 guests in F3, but Deluxe Room holds 4/)
})

test('a dirty room can be put under cleaning, and only then marked clean or left', () => {
  const d = sampleData('2026-12-23')
  const busy = ok(startCleaning(d, '204'))
  assert.equal(roomState(busy, '204'), 'Cleaning')
  assert.match(roomRefusal(busy, '204')!, /being cleaned/)
  assert.equal(roomState(ok(markRoom(busy, '204', true)), '204'), 'Clean')
  assert.equal(roomState(ok(markRoom(busy, '204', false)), '204'), 'Dirty')
  assert.equal(startCleaning(d, '101').ok, false)
  assert.equal(startCleaning(busy, '204').ok, false)
})

test('every room has one status on Home, hand counted, and the counts add up', () => {
  const d = ok(startCleaning(sampleData('2026-12-23'), '106'))
  const count = Object.fromEntries(roomStatuses.map((s) => [s, d.units.filter((u) => roomStatus(d, u.id) === s).length]))
  // Arrivals: 204 is dirty and E5 still occupied, so only 104 and F2 are ready and booked
  assert.deepEqual(count, { Available: 82, Booked: 2, Occupied: 8, Dirty: 1, Cleaning: 1, 'Out of order': 1 })
  const s = todaySummary(d)
  assert.deepEqual([s.arrivals.length, s.arrived, s.departures.length, s.left], [4, 1, 2, 1])
  assert.equal(s.guests, 23) // 2 + 1 + 2 + 4 + 6 + 3 + 2 + 3
})

test('a room is described for the dates asked, not only for now', () => {
  const d = sampleData('2026-12-23')
  const on = (unit: string, from: number, to: number) => statusForStay(d, unit, addDays('2026-12-23', from), addDays('2026-12-23', to))
  assert.equal(on('204', 0, 1), 'Booked')
  assert.equal(on('106', 0, 1), 'Dirty')
  assert.equal(on('106', 1, 2), 'Available')
  assert.equal(on('102', 1, 2), 'Occupied')
  assert.equal(on('102', 2, 3), 'Available')
  assert.equal(on('206', 1, 2), 'Out of order')
})

test('services need a name, once each', () => {
  const d = sampleData('2026-12-23')
  const named = (name: string) =>
    saveSettings(d, { ...d.settings, extras: [...d.settings.extras, { name, price: 10000, gstRate: 5 }] }, d.roomTypes, owner)
  assert.equal(ok(named(' Spa ')).settings.extras.at(-1)!.name, 'Spa')
  assert.equal(named(' ').ok, false)
  assert.equal(named('dinner').ok, false)
})

test('a total is written in words the Indian way', () => {
  const cases: [number, string][] = [
    [0, 'zero'],
    [20768, 'twenty thousand seven hundred sixty-eight'],
    [115000, 'one lakh fifteen thousand'],
    [30000019, 'three crore nineteen'],
    [5140, 'five thousand one hundred forty'],
  ]
  for (const [amount, text] of cases) assert.equal(amountInWords(rs(amount)), `Rupees ${text} only`)
})

// ---------- Scanned IDs ----------

const page = (side: 'front' | 'back') => ({ side, imageKey: `k-${side}` })
const scanned = (d: Data, change: Partial<Parameters<typeof saveIdDocument>[1]> = {}) =>
  saveIdDocument(d, { bookingId: dirtyArrival(d).id, adult: 1, name: ' Test Name ', idType: 'Aadhaar', pages: [page('front'), page('back')], ...change })

test('both sides are one record under the right booking, guest and kind of ID', () => {
  const d = fresh()
  const saved = ok(scanned(d, { pages: [page('back'), page('front')] }))
  const { pages, ...doc } = saved.idDocuments[0]
  assert.deepEqual(doc, { id: 'd1', bookingId: dirtyArrival(d).id, guestId: 'g24', adult: 1, name: 'Test Name', idType: 'Aadhaar', date: today })
  assert.deepEqual(pages.map((p) => p.side), ['front', 'back'])
  assert.deepEqual(ok(removeIdDocument(saved, 'd1', 'Owner')), d)
  refused(removeIdDocument(saved, 'd1', 'Receptionist'), /Only the owner/)
})

test('the owner decides which IDs need both sides, one kind at a time', () => {
  const d = fresh()
  assert.deepEqual(requiredSides(d.settings, 'Aadhaar'), ['front', 'back'])
  refused(scanned(d, { pages: [page('front')] }), /Back Side/)
  refused(scanned(d, { pages: [page('back')] }), /Front Side/)
  // PAN starts OFF: the front alone is enough, and a second side is refused
  assert.equal(ok(scanned(d, { idType: 'PAN card', pages: [page('front')] })).idDocuments.length, 1)
  refused(scanned(d, { idType: 'PAN card' }), /front only/)
  const on = ok(setTwoSided(d, 'PAN card', true, 'Owner'))
  assert.deepEqual(on.settings.twoSidedIds, ['Aadhaar', 'PAN card'])
  refused(scanned(on, { idType: 'PAN card', pages: [page('front')] }), /Back Side/)
  assert.deepEqual(ok(setTwoSided(on, 'Aadhaar', false, 'Owner')).settings.twoSidedIds, ['PAN card'])
  refused(setTwoSided(d, 'PAN card', true, 'Receptionist'), /Only the owner/)
})

test('a scan is refused for a closed booking, an adult who is not there, or no name', () => {
  const d = fresh()
  refused(scanned(d, { bookingId: find(d, (b) => b.status === 'Checked-out').id }), /cannot be added/)
  refused(scanned(d, { adult: 2 }), /which adult/)
  refused(scanned(d, { name: ' ' }), /name/)
})

test('check-in takes the letter at the end of a PAN, and only there', () => {
  const d = ok(markRoom(fresh(), '204', true))
  const [a, b] = ids(2)
  const pan = ok(checkIn(d, dirtyArrival(d).id, [a, { ...b, idType: 'PAN card', last4: '234f' }]))
  assert.equal(pan.guestIds.at(-1)!.last4, '234F')
  refused(checkIn(d, dirtyArrival(d).id, [a, { ...b, idType: 'PAN card' }]), /PAN/)
  refused(checkIn(d, dirtyArrival(d).id, [a, { ...b, last4: '234F' }]), /4 digits/)
})

// ---------- Final invoices ----------

test('a finished stay keeps its date, GST rate and invoice number for good', () => {
  let d = fresh()
  const { id } = unpaidDeparture(d)
  d = ok(checkOut(ok(addPayment(d, id, cash(15768))), id))
  const before = byId(d, id)
  assert.equal(before.closed?.date, today)
  assert.match(before.closed!.invoiceNo!, /^SR\/26-27\/\d{4}$/)
  // A later day, and other rates
  const later = ok(saveSettings({ ...d, settings: { ...d.settings, demoDate: day(40) } }, { ...d.settings, demoDate: day(40), roomGstLow: 12, roomGstHigh: 28 }, d.roomTypes, 'Owner'))
  assert.deepEqual(byId(later, id).closed, before.closed)
  for (const b of later.bookings) if (b.closed) assert.equal(billFor(later, b).total, billFor(d, byId(d, b.id)).total, b.id)
  // A bill still open does follow the new rate
  const open = find(d, (b) => b.unitId === '102' && b.status === 'Checked-in')
  assert.notEqual(billFor(later, byId(later, open.id)).total, billFor(d, open).total)
})

test('invoice numbers never repeat or skip, and start again each April', () => {
  const d = fresh()
  const numbers = d.bookings.flatMap((b) => (b.closed?.invoiceNo ? [Number(b.closed.invoiceNo.split('/')[2])] : []))
  assert.deepEqual(numbers.toSorted((a, b) => a - b), numbers.map((_, i) => i + 1))
  assert.equal(nextInvoiceNo(d, today), `SR/26-27/${String(numbers.length + 1).padStart(4, '0')}`)
  assert.equal(nextInvoiceNo(d, '2027-04-01'), 'SR/27-28/0001')
  assert.deepEqual(['2027-03-31', '2027-04-01', '2099-05-01'].map(financialYear), ['26-27', '27-28', '99-00'])
  assert.equal(closeOldBookings(d), d)
  // Nothing was charged for the no-show, so it takes no number
  const noShow = find(d, (b) => b.status === 'No-show')
  assert.ok(noShow.closed && !noShow.closed.invoiceNo)
})

test('the paper is an invoice only once the bill is final', () => {
  const d = fresh()
  const title = (status: BookingStatus) => invoiceTitle(find(d, (b) => b.status === status))
  assert.deepEqual([title('Confirmed'), title('Checked-in'), title('Checked-out'), title('No-show')], ['Reservation confirmation', 'Tax Invoice', 'Tax Invoice', 'Booking closed'])
})

test('no payment above what is due is taken', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  refused(addPayment(d, id, cash(999999)), /Only ₹15,768 is due/)
  refused(addPayment(ok(addPayment(d, id, cash(15768))), id, cash(1)), /Nothing is due/)
})

// ---------- Rooms booked together ----------

/** 101 and 102 as one group, both in the house and due out today. */
const pair = () => {
  const d = fresh()
  const rooms = d.bookings.filter((b) => b.status === 'Checked-in' && ['E5', '103'].includes(b.unitId)).map((b) => b.id)
  const bookings = d.bookings.map((b) => (rooms.includes(b.id) ? { ...b, groupId: rooms[0], checkOut: today } : b))
  return { d: { ...d, bookings }, rooms }
}

test('one payment settles all the rooms, and they leave on one invoice', () => {
  const { d, rooms } = pair()
  const due = rooms.reduce((n, id) => n + billFor(d, byId(d, id)).balance, 0)
  refused(payRooms(d, rooms, cash(due / 100 + 1)), /Only/)
  refused(checkOutRooms(d, rooms), /: ₹.* is still to be paid/)
  const part = ok(payRooms(d, rooms, cash(16000)))
  assert.deepEqual(rooms.map((id) => billFor(part, byId(part, id)).balance), [0, due - rs(16000)])
  const left = ok(checkOutRooms(ok(payRooms(d, rooms, cash(due / 100))), rooms))
  const [a, b] = rooms.map((id) => byId(left, id))
  assert.equal(a.closed?.invoiceNo, b.closed?.invoiceNo)
  assert.deepEqual(invoiceRooms(left, b).map((x) => x.id), rooms)
  assert.equal(printTitle([a, b]), 'Tax Invoice')
  assert.deepEqual([roomState(left, 'E5'), roomState(left, '103')], ['Dirty', 'Dirty'])
  // Left apart: two invoices, so both on one paper are only a summary
  const paid = ok(payRooms(d, rooms, cash(due / 100)))
  const apart = ok(checkOut(ok(checkOut(paid, rooms[0])), rooms[1]))
  assert.equal(printTitle(rooms.map((id) => byId(apart, id))), 'Combined bill')
})

test('rooms are cancelled together, with one refund shared over their advances', () => {
  const d = fresh()
  const rooms = [find(d, (b) => b.guestId === 'g29').id, find(d, (b) => b.guestId === 'g30').id] // ₹4,000 and ₹8,000 paid
  refused(cancelRooms(d, rooms, 'Cancelled', cash(12001), 'Owner'), /₹12,000, so no more/)
  refused(cancelRooms(d, rooms, 'Cancelled', cash(-1), 'Owner'), /zero or more/)
  const done = ok(cancelRooms(d, rooms, 'Cancelled', cash(5000), 'Owner'))
  assert.deepEqual(rooms.map((id) => billFor(done, byId(done, id)).total), [0, rs(7000)])
  assert.deepEqual(rooms.map((id) => billFor(done, byId(done, id)).balance), [0, 0])
  assert.deepEqual(rooms.map((id) => !!byId(done, id).closed?.invoiceNo), [false, true])
  assert.deepEqual(d, fresh())
})

// ---------- Changing a booking, and extra beds ----------

const editOf = (b: Booking) => ({
  adults: b.adults, children: b.children, mealPlan: b.mealPlan, discountPerNight: b.discountPerNight, source: b.source, extraBed: b.extraBedPerNight > 0, requests: b.requests ?? '',
})

test('guests, meals, discount and requests of a saved booking can be changed', () => {
  const d = fresh()
  const b = find(d, (x) => x.unitId === '201' && x.status === 'Confirmed')
  const edited = (change: Partial<ReturnType<typeof editOf>>) => editBooking(d, b.id, { ...editOf(b), ...change })
  const next = byId(ok(edited({ adults: 3, children: 1, mealPlan: 'With breakfast', discountPerNight: rs(100), requests: ' Quiet ' })), b.id)
  assert.deepEqual([next.adults, next.children, next.pricePerNight, next.discountPerNight, next.requests], [3, 1, rs(5100), rs(100), 'Quiet'])
  assert.deepEqual(byId(ok(edited({})), b.id), { ...b, requests: undefined })
  refused(edited({ adults: 0 }), /one adult/)
  refused(edited({ adults: 5 }), /holds 4 guests/)
  assert.equal(byId(ok(edited({ adults: 5, extraBed: true })), b.id).extraBedPerNight, rs(1000))
  refused(edited({ discountPerNight: rs(700) }), /most discount/)
  const here = unpaidDeparture(d)
  refused(editBooking(d, here.id, { ...editOf(here), adults: 1 }), /after check-in/)
  refused(editBooking(d, find(d, (x) => x.status === 'Checked-out').id, editOf(b)), /cannot be changed/)
})

test('once the owner marks rooms for an extra bed, only those take one', () => {
  const d = fresh()
  assert.ok(takesExtraBed(d, '107'))
  const marked = ok(setSpecRooms(d, spec(d, 'Extra Bed Available').id, ['201'], 'Owner'))
  assert.deepEqual(['201', '107'].map((id) => takesExtraBed(marked, id)), [true, false])
  assert.deepEqual(freeUnits(marked, day(1), day(2), 1, find(d, (b) => b.unitId === '201' && b.status === 'Confirmed').id, true).map((u) => u.id), ['201'])
  // Renamed, it still means the same
  const renamed = ok(saveSpec(marked, { ...spec(marked, 'Extra Bed Available'), name: 'Cot' }, 'Owner'))
  assert.equal(takesExtraBed(renamed, '107'), false)
  const inBed = find(marked, (b) => b.unitId === '205' && b.status === 'Checked-in') // has an extra bed already
  refused(changeStay(marked, inBed.id, { unitId: '107' }), /does not fit in 107/)
})

test('Booked counts every room with a guest to come tonight, whatever its state now', () => {
  const d = fresh()
  const booked = d.units.filter((u) => hasStatus(d, u.id, 'Booked')).map((u) => u.id)
  assert.deepEqual(booked.toSorted(), ['104', '204', 'E5', 'F2'])
  assert.equal(booked.length, todaySummary(d).arrivals.length)
})

// ---------- The resort's own details ----------

test('room types can be added, renamed and removed, but not while they have rooms', () => {
  const d = fresh()
  const tent = { id: '', name: ' Garden  Tent ', beds: '1 bed', roomOnlyPrice: rs(3000), withBreakfastPrice: rs(3300), maxGuests: 2 }
  const added = ok(saveSettings(d, d.settings, [...d.roomTypes, tent], 'Owner'))
  const type = added.roomTypes.at(-1)!
  assert.ok(type.id && type.name === 'Garden Tent')
  assert.equal(ok(addUnit(added, 'T1', type.id, 'Owner')).units.at(-1)!.roomTypeId, type.id)
  assert.equal(ok(saveSettings(added, d.settings, d.roomTypes, 'Owner')).roomTypes.length, 4)
  refused(saveSettings(d, d.settings, d.roomTypes.slice(1), 'Owner'), /Deluxe Room still has rooms/)
  refused(saveSettings(d, d.settings, [...d.roomTypes, { ...tent, name: 'deluxe room' }], 'Owner'), /twice/)
  refused(saveSettings(d, d.settings, [...d.roomTypes, { ...tent, name: ' ' }], 'Owner'), /name/)
})

test('another resort can put in its own details, and numbers follow its letters', () => {
  const d = fresh()
  const resort = (change: object) => saveSettings(d, { ...d.settings, resort: { ...d.settings.resort, ...change } }, d.roomTypes, 'Owner')
  const own = ok(resort({ address: ' 1 Beach Road \n\n Goa ', phones: ['0832 1', ' '], email: '', prefix: 'bay' }))
  assert.deepEqual([own.settings.resort.address, own.settings.resort.phones, own.settings.resort.prefix], ['1 Beach Road\nGoa', ['0832 1'], 'BAY'])
  assert.equal(nextInvoiceNo(own, '2027-05-01'), 'BAY/27-28/0001')
  refused(resort({ prefix: 'SAGAR' }), /1 to 4 letters/)
  refused(resort({ address: ' ' }), /address/)
  refused(resort({ phones: [''] }), /phone/)
  refused(resort({ email: 'x' }), /email/)
})

test('starting fresh leaves the rooms and prices, and nothing about people', () => {
  const d = fresh()
  const empty = ok(clearRecords(d, 'Owner'))
  const { invoicesUsed: used, ...settings } = empty.settings
  assert.deepEqual([empty.units.length, settings, empty.roomTypes, empty.roomSpecs], [95, d.settings, d.roomTypes, d.roomSpecs])
  // Numbers already on a guest's paper are never given again
  assert.deepEqual([nextInvoiceNo(empty, today), Object.keys(used!)], [nextInvoiceNo(d, today), ['26-27']])
  assert.equal(nextInvoiceNo(ok(clearRecords(d, 'Owner', true)), today), 'SR/26-27/0001')
  assert.ok(empty.units.every((u) => u.clean))
  const { settings: _, roomTypes: _t, roomSpecs: _s, units: _u, ...people } = empty
  assert.ok(Object.values(people).every((list) => Array.isArray(list) && list.length === 0))
  refused(clearRecords(d, 'Receptionist'), /Only the owner/)
})

test('a guest who stays longer than booked is charged, or let off with a reason, before check-out', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  const late = { ...d, settings: { ...d.settings, demoDate: day(3) } }
  const settled = ok(addPayment(late, id, cash(15768)))
  assert.equal(overstay(late, byId(late, id)), 3)
  refused(checkOut(settled, id), /stayed 3 nights past 23 Dec/)

  // The next guest of that room is still booked in it, on nights this guest was really there
  refused(chargeOverstay(settled, [id]), /is taken by/)
  refused(waiveOverstay(settled, id, 'Road closed'), /is taken by/)
  refused(changeStay(settled, id, { checkOut: day(4) }), /is taken by/)
  const moved = d.bookings.filter((b) => b.unitId === 'E5' && b.status === 'Confirmed').reduce((x, b) => ok(changeStay(x, b.id, { unitId: 'E9' })), settled)
  const charged = ok(chargeOverstay(moved, [id]))
  assert.equal(byId(charged, id).checkOut, day(3))
  assert.equal(billFor(charged, byId(charged, id)).nights, billFor(d, byId(d, id)).nights + 3)
  refused(checkOut(charged, id), /still to be paid/)

  refused(waiveOverstay(moved, id, ' '), /why/)
  const waived = ok(waiveOverstay(moved, id, 'Road closed'))
  // The stay runs to today, as it really did, and the nights let off are not on the bill
  assert.deepEqual(byId(waived, id).waived, { until: day(3), reason: 'Road closed', nights: 3 })
  assert.equal(byId(waived, id).checkOut, day(3))
  const bill = billFor(waived, byId(waived, id))
  assert.deepEqual([bill.nights, bill.freeNights, bill.balance], [2, 3, 0])
  assert.equal(byId(ok(checkOut(waived, id)), id).status, 'Checked-out')
  // Another night later it is asked again, for that night only
  const nextDay = { ...waived, settings: { ...waived.settings, demoDate: day(4) } }
  refused(checkOut(nextDay, id), /stayed 1 night past 26 Dec/)
  const oneMore = billFor(ok(chargeOverstay(nextDay, [id])), byId(ok(chargeOverstay(nextDay, [id])), id))
  assert.deepEqual([oneMore.nights, oneMore.freeNights], [3, 3])
  // Let off again: the nights add up and both reasons are kept
  assert.deepEqual(byId(ok(waiveOverstay(nextDay, id, 'Still closed')), id).waived, { until: day(4), reason: 'Road closed; Still closed', nights: 4 })
  // Staying on after being let off charges only the new nights
  const longer = ok(changeStay(waived, id, { checkOut: day(5) }))
  assert.deepEqual([billFor(longer, byId(longer, id)).nights, billFor(longer, byId(longer, id)).total], [4, rs(40592)])
  refused(changeStay(nextDay, id, { checkOut: day(2) }), /in the past/)
  assert.equal(overstay(d, byId(d, id)), 0)
})

test('a wrong charge or payment is cancelled by the owner, and never deleted', () => {
  const d = fresh()
  const { id } = unpaidDeparture(d)
  const paid = ok(addPayment(ok(addCharge(d, id, { description: 'Lunch', amount: rs(500), gstRate: 18 })), id, cash(4000)))
  const payment = { kind: 'payments' as const, id: paid.payments.at(-1)!.id }
  const charge = { kind: 'charges' as const, id: paid.charges.at(-1)!.id }
  const balance = (x: Data) => billFor(x, byId(x, id)).balance

  refused(correctEntry(paid, payment, '', 'Owner'), /what was wrong/)
  const asked = ok(correctEntry(paid, payment, 'It was 400', 'Receptionist'))
  assert.equal(balance(asked), balance(paid))
  assert.deepEqual(correctionsWaiting(asked).map((c) => [c.what, c.amount, c.reason]), [['Payment by Cash', rs(4000), 'It was 400']])
  refused(checkOut(asked, id), /correction is waiting/)
  refused(decideCorrection(asked, payment, true, 'Receptionist'), /Only the owner/)
  refused(correctEntry(asked, payment, 'Again', 'Receptionist'), /already waiting/)
  const approved = ok(decideCorrection(asked, payment, true, 'Owner'))
  assert.equal(balance(approved), balance(paid) + rs(4000))
  assert.equal(approved.payments.length, paid.payments.length)
  assert.equal(todaySummary(approved).received.length, todaySummary(d).received.length)
  assert.equal(monthRevenue(approved).received, monthRevenue(d).received)
  assert.equal(balance(ok(decideCorrection(asked, payment, false, 'Owner'))), balance(paid))
  refused(correctEntry(approved, payment, 'Again', 'Owner'), /already cancelled/)
  assert.equal(balance(ok(correctEntry(paid, charge, 'Wrong room', 'Owner'))), balance(paid) - rs(590))

  const old = d.bookings.find((b) => b.status === 'Checked-out' && d.payments.some((p) => p.bookingId === b.id))!
  refused(correctEntry(d, { kind: 'payments', id: d.payments.find((p) => p.bookingId === old.id)!.id }, 'Late', 'Owner'), /cannot be changed/)
})

test('a backup put back never brings an invoice number round again', () => {
  const real = (d: Data): Data => ({ ...d, payments: d.payments.map((p) => ({ ...p, reference: '' })) })
  const backup = real(fresh())
  const { id } = unpaidDeparture(backup)
  const later = ok(checkOut(ok(addPayment(backup, id, cash(15768))), id))
  assert.equal(nextInvoiceNo(keepInvoiceNumbers(backup, later), today), nextInvoiceNo(later, today))
  // The made-up guests of a new computer do not count
  assert.equal(nextInvoiceNo(keepInvoiceNumbers(ok(clearRecords(backup, 'Owner', true)), fresh()), today), 'SR/26-27/0001')
})

test('an amount gets Indian commas while it is typed, and is said in words', () => {
  const typed: [string, string][] = [
    ['', ''], ['5', '5'], ['1000', '1,000'], ['150000', '1,50,000'], ['12345678', '1,23,45,678'], ['1,0000', '10,000'],
    ['₹ 2500.505', '2,500.50'], ['0500', '500'], ['0', '0'], ['1000.', '1,000.'], ['abc', ''],
  ]
  for (const [text, shown] of typed) assert.equal(withCommas(text), shown, text)
  assert.equal(parseRupees(withCommas('150000')), rs(150000))
  const said: [number, string][] = [
    [0, 'Zero rupees'], [100, 'One rupee'], [100000, 'One thousand rupees'], [15000000, 'One lakh fifty thousand rupees'],
    [100050, 'One thousand rupees and fifty paise'], [50, 'Fifty paise'],
  ]
  for (const [amount, words] of said) assert.equal(rupeesInWords(amount), words)
})

test('the number of adults can be put right at check-in, and the price stays', () => {
  const data = sampleData(today)
  const booking = data.bookings.find((b) => b.status === 'Confirmed' && b.adults === 2)!
  const one = ok(removeAdult(data, booking.id, 1))
  const now = one.bookings.find((b) => b.id === booking.id)!
  assert.deepEqual(now, { ...booking, adults: 1, requests: undefined })
  refused(removeAdult(one, booking.id, 0), /at least one adult/)
  assert.equal(ok(addAdult(one, booking.id)).bookings.find((b) => b.id === booking.id)!.adults, 2)
  let full: Data = one
  for (let i = 0; i < 10; i++) {
    const next = addAdult(full, booking.id)
    if (!next.ok) break
    full = next.data
  }
  refused(addAdult(full, booking.id), /holds/)
  const scan = { id: 'dx', bookingId: booking.id, guestId: booking.guestId, adult: 1, name: 'A', idType: 'Passport' as const, date: today, pages: [] }
  refused(removeAdult({ ...data, idDocuments: [scan] }, booking.id, 1), /already scanned/)
})
