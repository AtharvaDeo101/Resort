// What goes into each of the owner's reports. ReportPaper.tsx lays it out, and invoicePdf.ts makes the file.

import { billsOf, figures, grouped, isReceived, isReturned, modes, percent, type Range } from './insights.ts'
import { type Bill, guestName, money, roomState, roomTypeOf, shortDate, stockLeft } from './rules.ts'
import type { Booking, Data, ISODate } from './types.ts'

export const reportKinds = ['Complete report', 'Clients', 'Bookings', 'Payments and sales', 'GST invoices', 'Rooms', 'Staff', 'Inventory'] as const
export type ReportKind = (typeof reportKinds)[number]

export type Section = {
  title: string
  note?: string
  figures?: [label: string, value: string][]
  /** A column name starting with '#' holds numbers, and lines up on the right. */
  columns?: string[]
  rows?: string[][]
  total?: string[]
  empty?: string
}

export const reportDate = (d: ISODate) => `${shortDate(d)} ${d.slice(0, 4)}`
const add = <T,>(list: T[], of: (item: T) => number) => list.reduce((n, item) => n + of(item), 0)
const within = (date: ISODate, { from, to }: Range) => date >= from && date <= to

function overview(data: Data, range: Range): Section {
  const f = figures(data, range)
  return {
    title: 'Overview',
    figures: [
      ['Money received, less refunds', money(f.collected)],
      ['Room sales, before GST', money(f.roomSales)],
      ['Services and other charges, before GST', money(f.serviceSales)],
      ['Occupancy', percent(f.occupancy)],
      ['Average price a night', money(f.averagePrice)],
      ['Bookings that arrived', String(f.arrivals)],
      ['Guests in them', String(f.guests)],
      ['Cancelled or did not come', String(f.lost)],
    ],
  }
}

function clients(data: Data, range: Range, everyone: boolean): Section {
  const bills = new Map(billsOf(data, data.bookings.filter((b) => within(b.checkIn, range))).map(({ booking, bill }) => [booking, bill]))
  const own = grouped(bills.keys(), (b) => b.guestId)
  const rows = data.guests
    .map((guest) => ({ guest, bookings: own.get(guest.id) ?? [] }))
    .filter((r) => everyone || r.bookings.length)
    .map(({ guest, bookings }) => {
      const kept = bookings.filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')
      const all = bookings.map((b) => bills.get(b)!)
      return {
        guest,
        kept,
        nights: add(all, (b) => b.nights),
        billed: add(all, (b) => b.total),
        balance: add(all, (b) => b.balance),
        last: kept.reduce((d, b) => (b.checkIn > d ? b.checkIn : d), ''),
      }
    })
    .toSorted((a, b) => a.guest.name.localeCompare(b.guest.name))
  return {
    title: 'Clients',
    note: 'Bookings that begin in these dates. A minus balance is money to return.',
    columns: ['Name', 'Mobile', 'Email, address, GST No.', '#Bookings', '#Nights', '#Billed', '#Balance', 'Last booking'],
    rows: rows.map(({ guest: g, kept, nights, billed, balance, last }) => [
      g.name,
      g.mobile,
      [g.email, g.address?.replaceAll('\n', ', '), g.gstin].filter(Boolean).join(', ') || '–',
      String(kept.length),
      String(nights),
      money(billed),
      money(balance),
      last ? reportDate(last) : '–',
    ]),
    total: [`${rows.length} clients`, '', '', String(add(rows, (r) => r.kept.length)), String(add(rows, (r) => r.nights)), money(add(rows, (r) => r.billed)), money(add(rows, (r) => r.balance)), ''],
    empty: 'No clients in these dates.',
  }
}

function bookings(data: Data, range: Range): Section {
  const list = billsOf(data, data.bookings.filter((b) => within(b.checkIn, range))).toSorted(
    (a, b) => a.booking.checkIn.localeCompare(b.booking.checkIn) || a.booking.id.localeCompare(b.booking.id),
  )
  return {
    title: 'Bookings',
    note: 'Bookings that begin in these dates. A minus balance is money to return.',
    columns: ['Booking', 'Guest', 'Room', 'Check-in', 'Check-out', '#Nights', 'Status', 'Came by', '#Bill', '#Balance'],
    rows: list.map(({ booking: b, bill }) => [
      b.id,
      guestName(data, b.guestId),
      b.unitId,
      reportDate(b.checkIn),
      reportDate(b.checkOut),
      String(bill.nights),
      b.status,
      b.source,
      money(bill.total),
      money(bill.balance),
    ]),
    total: [`${list.length} bookings`, '', '', '', '', String(add(list, (r) => r.bill.nights)), '', '', money(add(list, (r) => r.bill.total)), money(add(list, (r) => r.bill.balance))],
    empty: 'No bookings in these dates.',
  }
}

function payments(data: Data, range: Range): Section[] {
  const f = figures(data, range)
  const list = data.payments
    .filter((p) => within(p.date, range) && (isReceived(p) || isReturned(p)))
    .toSorted((a, b) => a.date.localeCompare(b.date))
  const guests = new Map(data.bookings.map((b) => [b.id, b.guestId]))
  const names = new Map(data.guests.map((g) => [g.id, g.name]))
  const guestOf = (id: string) => names.get(guests.get(id) ?? '') ?? ''
  return [
    {
      title: 'Payments',
      figures: [
        ['Received', money(f.received)],
        ['Returned to guests', money(f.returned)],
        ['Received, less refunds', money(f.collected)],
        ...modes.map((mode, i): [string, string] => [mode, money(f.byMode[i].amount)]),
      ],
      columns: ['Date', 'Booking', 'Guest', 'Paid by', 'Reference', '#Received', '#Returned'],
      rows: list.map((p) => [
        reportDate(p.date),
        p.bookingId,
        guestOf(p.bookingId),
        p.mode,
        p.reference || '–',
        p.kind === 'Received' ? money(p.amount) : '',
        p.kind === 'Refunded' ? money(p.amount) : '',
      ]),
      total: [`${list.length} payments`, '', '', '', '', money(f.received), money(f.returned)],
      empty: 'No payments in these dates.',
    },
    {
      title: 'Sales',
      note: 'Before GST, on the nights and days they were for, up to today. So they differ from the money received.',
      columns: ['Sold', '#Quantity', '#Amount'],
      rows: [
        ...f.byType.filter((t) => t.nights || t.sales).map((t) => [`${t.name}, nights used`, String(t.nights), money(t.sales)]),
        ...f.services.map((s) => [s.name, String(s.quantity), money(s.amount)]),
      ],
      total: ['Total', '', money(f.roomSales + f.serviceSales)],
      empty: 'No sales in these dates.',
    },
  ]
}

function gst(data: Data, range: Range): Section[] {
  const invoices = new Map<string, { date: ISODate; rooms: Booking[]; bills: Bill[] }>()
  for (const { booking, bill } of billsOf(data, data.bookings.filter((b) => b.closed?.invoiceNo && within(b.closed.date, range)))) {
    const { invoiceNo, date } = booking.closed!
    const one = invoices.get(invoiceNo!) ?? { date, rooms: [], bills: [] }
    one.rooms.push(booking)
    one.bills.push(bill)
    invoices.set(invoiceNo!, one)
  }
  const list = [...invoices]
    .map(([no, { date, rooms, bills }]) => {
      const guest = data.guests.find((g) => g.id === rooms[0].guestId)
      const of = (pick: (b: Bill) => number) => add(bills, pick)
      return { no, date, guest, bills, cgst: of((b) => b.cgst), sgst: of((b) => b.sgst), rounding: of((b) => b.rounding), total: of((b) => b.total) }
    })
    .toSorted((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no))
  const taxable = (i: (typeof list)[number]) => i.total - i.rounding - i.cgst - i.sgst

  const rates = new Map<number, { taxable: number; gst: number }>()
  const more = (rate: number, amount: number, tax: number) => {
    const r = rates.get(rate) ?? { taxable: 0, gst: 0 }
    rates.set(rate, { taxable: r.taxable + amount, gst: r.gst + tax })
  }
  for (const bill of list.flatMap((i) => i.bills)) {
    const room = bill.room - bill.discount + bill.extraBed
    if (room) more(bill.roomGstRate, room, bill.roomGst)
    for (const e of bill.extras) more(e.gstRate, e.amount, e.gst)
  }
  const byRate = [...rates].toSorted(([a], [b]) => a - b)
  return [
    {
      title: 'GST invoices',
      note: 'Bills closed in these dates. Give this to your CA to check before filing.',
      columns: ['Invoice', 'Date', 'Guest', 'Guest GST No.', '#Taxable', '#CGST', '#SGST', '#Round off', '#Total'],
      rows: list.map((i) => [i.no, reportDate(i.date), i.guest?.name ?? '', i.guest?.gstin || '–', money(taxable(i)), money(i.cgst), money(i.sgst), money(i.rounding), money(i.total)]),
      total: [
        `${list.length} invoices`,
        '',
        '',
        '',
        money(add(list, taxable)),
        money(add(list, (i) => i.cgst)),
        money(add(list, (i) => i.sgst)),
        money(add(list, (i) => i.rounding)),
        money(add(list, (i) => i.total)),
      ],
      empty: 'No invoices in these dates.',
    },
    ...(byRate.length
      ? [
          {
            title: 'GST by rate',
            columns: ['Rate', '#Taxable', '#CGST', '#SGST'],
            rows: byRate.map(([rate, r]) => [`${rate}%`, money(r.taxable), money(r.gst / 2), money(r.gst / 2)]),
            total: ['Total', money(add(byRate, ([, r]) => r.taxable)), money(add(byRate, ([, r]) => r.gst) / 2), money(add(byRate, ([, r]) => r.gst) / 2)],
          },
        ]
      : []),
  ]
}

function rooms(data: Data, range: Range): Section[] {
  const f = figures(data, range)
  return [
    {
      title: 'Room types',
      note: 'Nights guests were in the rooms, up to today. Sales are before GST.',
      columns: ['Room type', '#Rooms', '#Nights used', '#Occupancy', '#Room sales'],
      rows: f.byType.map((t) => [t.name, String(t.rooms), String(t.nights), percent(t.occupancy), money(t.sales)]),
      total: ['All rooms', String(data.units.length), String(f.used), percent(f.occupancy), money(f.roomSales)],
    },
    {
      title: 'Rooms',
      columns: ['Room', 'Room type', 'Now', '#Nights used', '#Occupancy', '#Room sales'],
      rows: f.byRoom.map((r) => [r.unit.id, roomTypeOf(data, r.unit.id).name, roomState(data, r.unit.id), String(r.nights), percent(r.occupancy), money(r.sales)]),
      empty: 'No rooms yet.',
    },
  ]
}

function staff(data: Data, range: Range): Section {
  const days = data.attendance.filter((a) => within(a.date, range))
  const marked = (id: string, present: boolean) => days.filter((a) => a.staffId === id && a.present === present).length
  const people = data.staff.toSorted((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
  return {
    title: 'Staff',
    note: 'Days count only where attendance was marked.',
    columns: ['Name', 'Role', 'Mobile', 'Shift', 'Works here', '#Days present', '#Days absent'],
    rows: people.map((p) => [p.name, p.role, p.mobile, p.shift, p.active ? 'Yes' : 'Has left', String(marked(p.id, true)), String(marked(p.id, false))]),
    total: [`${people.filter((p) => p.active).length} working here`, '', '', '', '', String(days.filter((a) => a.present).length), String(days.filter((a) => !a.present).length)],
    empty: 'No staff yet.',
  }
}

function inventory(data: Data, range: Range): Section {
  const moves = data.stockMovements.filter((m) => within(m.date, range))
  const of = (id: string, reason: string) => Math.abs(add(moves.filter((m) => m.itemId === id && m.reason === reason), (m) => m.quantity)).toLocaleString('en-IN')
  const items = data.stockItems.map((item) => ({ item, left: stockLeft(data, item.id) }))
  const low = items.filter((i) => i.left <= i.item.lowStockLevel).length
  return {
    title: 'Inventory',
    note: 'Added, used and damaged are for these dates. In stock is now.',
    columns: ['Item', 'Counted in', '#Added', '#Used', '#Damaged', '#In stock', '#Low at', 'Stock'],
    rows: items.map(({ item: s, left }) => [
      s.name,
      s.unitOfMeasure,
      of(s.id, 'Stock in'),
      of(s.id, 'Used'),
      of(s.id, 'Damaged'),
      left.toLocaleString('en-IN'),
      String(s.lowStockLevel),
      left <= s.lowStockLevel ? 'Low' : 'Enough',
    ]),
    total: [`${items.length} items`, '', '', '', '', '', '', `${low} low`],
    empty: 'No stock items yet.',
  }
}

/** `everyone` lists clients without a booking too, for a report on all records. */
export function buildReport(data: Data, kind: ReportKind, range: Range, everyone = false): Section[] {
  switch (kind) {
    case 'Clients':
      return [clients(data, range, everyone)]
    case 'Bookings':
      return [bookings(data, range)]
    case 'Payments and sales':
      return payments(data, range)
    case 'GST invoices':
      return gst(data, range)
    case 'Rooms':
      return rooms(data, range)
    case 'Staff':
      return [staff(data, range)]
    case 'Inventory':
      return [inventory(data, range)]
    case 'Complete report':
      return [overview(data, range), ...reportKinds.slice(1).flatMap((k) => buildReport(data, k, range, everyone))]
  }
}
