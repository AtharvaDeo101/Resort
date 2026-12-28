import assert from 'node:assert/strict'
import test from 'node:test'
import { roomsInUse } from './calendar.ts'
import { comingNights, figures, insights, owing, periods, rangeBefore, rangeOf, trend } from './insights.ts'
import { addDays, billFor, monthRevenue, setScanner, todaySummary } from './rules.ts'
import { buildReport, reportKinds } from './reports.ts'
import { sampleData } from './sample.ts'
import type { Booking, Data } from './types.ts'

const today = '2026-12-23'
const data = sampleData(today)
const sum = (list: number[]) => list.reduce((n, x) => n + x, 0)
const at = (demoDate: string): Data => ({ ...data, settings: { ...data.settings, demoDate } })

test('each period covers the right days, and is compared with the time before it', () => {
  assert.deepEqual(rangeOf(data, 'Last 7 days'), { from: '2026-12-17', to: today })
  assert.deepEqual(rangeBefore(data, 'Last 7 days'), { from: '2026-12-10', to: '2026-12-16' })
  assert.deepEqual(rangeOf(data, 'This month'), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(rangeBefore(data, 'This month'), { from: '2026-11-01', to: '2026-11-23' })
  assert.deepEqual(rangeBefore(at('2027-03-31'), 'This month'), { from: '2027-02-01', to: '2027-02-28' })
  assert.deepEqual(rangeOf(at('2027-01-05'), 'Last month'), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(rangeBefore(at('2027-01-05'), 'Last month'), { from: '2026-11-01', to: '2026-11-30' })
  assert.equal(rangeOf(at('2027-03-31'), 'This financial year').from, '2026-04-01')
  assert.equal(rangeOf(at('2027-04-01'), 'This financial year').from, '2027-04-01')
})

test('nights, sales and occupancy of a small resort, worked out by hand', () => {
  const [unit] = data.units
  const stay = (id: string, from: number, nights: number, status: Booking['status'], more: Partial<Booking> = {}): Booking => ({
    ...data.bookings[0], id, unitId: unit.id, guestId: 'g1', checkIn: addDays(today, from), checkOut: addDays(today, from + nights), status,
    adults: 2, children: 1, pricePerNight: 100000, discountPerNight: 10000, extraBedPerNight: 5000, source: 'Phone', closed: undefined, ...more,
  })
  const small: Data = {
    ...data,
    units: [unit],
    bookings: [
      stay('a', -10, 5, 'Checked-out'), // 13 to 17 Dec, so one night is in the last 7 days
      stay('b', -3, 2, 'Checked-in'), // was to leave on 22 Dec: 4 nights in the room, 2 on the bill
      stay('c', -2, 1, 'Cancelled'),
      stay('d', 1, 3, 'Confirmed'),
    ],
    charges: [
      { id: 'c1', bookingId: 'b', date: today, description: 'Laundry × 3', amount: 90000, gstRate: 18 },
      { id: 'c2', bookingId: 'b', date: today, description: 'Laundry', amount: 30000, gstRate: 18 },
      { id: 'c3', bookingId: 'b', date: today, description: 'Bonfire', amount: 80000, gstRate: 18, correction: { state: 'Approved', reason: 'wrong' } },
    ],
    payments: [
      { id: 'p1', bookingId: 'b', date: today, amount: 50000, mode: 'UPI', reference: '', kind: 'Received' },
      { id: 'p2', bookingId: 'b', date: today, amount: 70000, mode: 'UPI', reference: '', kind: 'Received', correction: { state: 'Approved', reason: 'wrong' } },
      { id: 'p3', bookingId: 'b', date: today, amount: 20000, mode: 'Cash', reference: '', kind: 'Refunded', approval: 'Approved' },
      { id: 'p4', bookingId: 'b', date: today, amount: 10000, mode: 'Cash', reference: '', kind: 'Refunded', approval: 'Requested' },
    ],
  }
  const f = figures(small, rangeOf(small, 'Last 7 days'))
  assert.equal(f.used, 5)
  assert.equal(f.sold, 3)
  assert.equal(f.roomSales, 3 * 95000)
  assert.equal(f.averagePrice, 95000)
  assert.equal(f.discounts, 30000)
  assert.equal(f.occupancy, 5 / 7)
  assert.deepEqual([f.received, f.returned, f.collected], [50000, 20000, 30000])
  assert.deepEqual(f.services, [{ name: 'Laundry', quantity: 4, amount: 120000 }])
  assert.deepEqual([f.arrivals, f.guests, f.returning, f.expected, f.lost], [1, 3, 1, 2, 1])
  assert.deepEqual(comingNights(small, 3).map((n) => n.rooms), [1, 1, 1])
  assert.deepEqual(owing(small).map((d) => d.booking.id), ['a', 'b'])
})

test('the parts add up to the whole, and agree with Home and the calendar', () => {
  for (const period of periods) {
    const f = figures(data, rangeOf(data, period))
    assert.equal(sum(f.byType.map((t) => t.sales)), f.roomSales, period)
    assert.equal(sum(f.byRoom.map((r) => r.nights)), f.used, period)
    assert.equal(sum(f.byMode.map((m) => m.amount)), f.collected, period)
    assert.equal(sum(f.bySource.map((s) => s.bookings)), f.arrivals, period)
    assert.equal(sum(trend(data, f.range).map((p) => p.collected)), f.collected, period)
    assert.ok(f.occupancy >= 0 && f.occupancy <= 1, period)
  }
  const month = monthRevenue(data)
  assert.equal(figures(data, rangeOf(data, 'This month')).collected, month.received - month.refunded)
  const week = figures(data, rangeOf(data, 'Last 7 days'))
  assert.equal(week.used, sum(roomsInUse(data, 2).slice(-7).map((n) => n.rooms)))
  assert.equal(figures(data, rangeOf(data, 'Today')).used, todaySummary(data).occupied)
})

test('a long time is shown by week or month, with no day lost or counted twice', () => {
  const long = trend(data, { from: '2026-04-01', to: '2027-03-31' })
  assert.deepEqual([long.length, long[0].full, long.at(-1)!.full], [9, 'April 2026', 'December 2026'])
  assert.equal(trend(data, { from: addDays(today, -89), to: today }).length, 13)
})

test('an empty resort gives no insights and no broken numbers', () => {
  const none: Data = { ...data, units: [], bookings: [], payments: [], charges: [], guests: [], staff: [], attendance: [], stockItems: [], stockMovements: [] }
  const f = figures(none, rangeOf(none, 'Last 30 days'))
  assert.deepEqual([f.occupancy, f.averagePrice, f.collected], [0, 0, 0])
  assert.deepEqual(insights(none, f, f), [])
  assert.doesNotMatch(JSON.stringify(reportKinds.map((k) => buildReport(none, k, rangeOf(none, 'All records'), true))), /NaN|undefined|Infinity/)
})

test('every report has a value for each column, and never the numbers on an ID', () => {
  for (const kind of reportKinds)
    for (const s of buildReport(data, kind, rangeOf(data, 'All records'), true)) {
      for (const row of [...(s.rows ?? []), ...(s.total ? [s.total] : [])]) assert.equal(row.length, s.columns!.length, `${kind}, ${s.title}`)
      assert.doesNotMatch(JSON.stringify(s), /NaN|undefined|Infinity/)
    }
  const all = rangeOf(data, 'All records')
  assert.equal(buildReport(data, 'Clients', all, true)[0].rows!.length, data.guests.length)
  assert.equal(buildReport(data, 'Bookings', all)[0].rows!.length, data.bookings.length)
  assert.equal(buildReport(data, 'Staff', all)[0].rows!.length, data.staff.length)
  assert.equal(buildReport(data, 'Inventory', all)[0].rows!.length, data.stockItems.length)
  assert.ok(!buildReport(data, 'Complete report', all, true).some((s) => s.columns?.some((c) => /last 4|ID/.test(c))))
})

test('the GST report adds up to the bills, and rooms that share an invoice are one line', () => {
  const amount = (text: string) => Math.round(Number(text.replace(/[₹,]/g, '')) * 100)
  const all = rangeOf(data, 'All records')
  const [invoices, rates] = buildReport(data, 'GST invoices', all)
  const closed = data.bookings.filter((b) => b.closed?.invoiceNo)
  assert.equal(invoices.rows!.length, new Set(closed.map((b) => b.closed!.invoiceNo)).size)
  assert.equal(amount(invoices.total!.at(-1)!), sum(closed.map((b) => billFor(data, b).total)))
  assert.deepEqual(rates.total!.slice(1), invoices.total!.slice(4, 7))
  const [one, two] = closed
  const shared = { ...data, bookings: data.bookings.map((b) => (b.id === two.id ? { ...b, closed: { ...b.closed!, invoiceNo: one.closed!.invoiceNo, date: one.closed!.date } } : b)) }
  assert.equal(buildReport(shared, 'GST invoices', all)[0].rows!.length, invoices.rows!.length - 1)
})

test('only the owner switches the scanner, and off and on again leaves the settings as they were', () => {
  assert.equal(setScanner(data, false, 'Receptionist').ok, false)
  const off = setScanner(data, false, 'Owner')
  assert.ok(off.ok && off.data.settings.scannerOff)
  const on = setScanner(off.data, true, 'Owner')
  assert.ok(on.ok)
  assert.deepEqual(on.data.settings, data.settings)
})
