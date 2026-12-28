// The owner's figures: the Dashboard and the reports use the same ones, so they always agree.

import { dayFacts, daysFrom } from './calendar.ts'
import { addMonths, monthName } from './dates.ts'
import { addDays, type Bill, billFor, counts, discountOf, money, nightsBetween, roomTypeOf, shortDate } from './rules.ts'
import type { Booking, Data, ISODate, Paise, Payment, PaymentMode } from './types.ts'

/** Both days are included. */
export type Range = { from: ISODate; to: ISODate }

export const periods = ['Today', 'Last 7 days', 'Last 30 days', 'This month', 'Last month', 'This financial year', 'All records'] as const
export type Period = (typeof periods)[number]

const monthEnd = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1)
const earlier = (a: ISODate, b: ISODate) => (a < b ? a : b)
const later = (a: ISODate, b: ISODate) => (a > b ? a : b)
const lengthOf = ({ from, to }: Range) => Math.max(0, nightsBetween(from, to) + 1)
const within = (date: ISODate, { from, to }: Range) => date >= from && date <= to

export function rangeOf(data: Data, period: Period): Range {
  const today = data.settings.demoDate
  const month = today.slice(0, 7)
  switch (period) {
    case 'Today':
      return { from: today, to: today }
    case 'Last 7 days':
      return { from: addDays(today, -6), to: today }
    case 'Last 30 days':
      return { from: addDays(today, -29), to: today }
    case 'This month':
      return { from: `${month}-01`, to: monthEnd(month) }
    case 'Last month':
      return { from: `${addMonths(month, -1)}-01`, to: monthEnd(addMonths(month, -1)) }
    case 'This financial year': {
      const year = Number(today.slice(0, 4)) - (month.slice(5) < '04' ? 1 : 0)
      return { from: `${year}-04-01`, to: `${year + 1}-03-31` }
    }
    case 'All records': {
      const dates = [
        today,
        ...data.bookings.flatMap((b) => [b.checkIn, b.checkOut]),
        ...data.payments.map((p) => p.date),
        ...data.stockMovements.map((m) => m.date),
        ...data.attendance.map((a) => a.date),
      ]
      return { from: dates.reduce(earlier), to: dates.reduce(later) }
    }
  }
}

/** The same stretch of time just before, to compare with. This month so far goes against the same days of last month. */
export function rangeBefore(data: Data, period: Period): Range {
  const range = upToToday(data, rangeOf(data, period))
  if (period === 'This month' || period === 'Last month') {
    const month = addMonths(range.from.slice(0, 7), -1)
    const last = monthEnd(month)
    return { from: `${month}-01`, to: period === 'Last month' ? last : earlier(last, addDays(`${month}-01`, lengthOf(range) - 1)) }
  }
  return { from: addDays(range.from, -lengthOf(range)), to: addDays(range.from, -1) }
}

export const upToToday = (data: Data, { from, to }: Range): Range => ({ from, to: earlier(to, data.settings.demoDate) })

const cameIn = (b: Booking) => b.status === 'Checked-in' || b.status === 'Checked-out'
const add = <T,>(list: T[], of: (item: T) => number) => list.reduce((n, item) => n + of(item), 0)
/** Map.groupBy, for browsers that do not have it yet. */
export function grouped<T>(list: Iterable<T>, of: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of list) {
    const group = groups.get(of(item))
    if (group) group.push(item)
    else groups.set(of(item), [item])
  }
  return groups
}
const share = (part: number, whole: number) => (whole ? part / whole : 0)

/** Nights in the range up to today. `used`: the guest was in the room. `sold`: the night is on the bill. */
function nightsIn(data: Data, b: Booking, range: Range): { used: number; sold: number } {
  if (!cameIn(b) || b.checkIn > range.to || (b.status === 'Checked-out' && b.checkOut <= range.from)) return { used: 0, sold: 0 }
  const start = later(b.checkIn, range.from)
  const end = addDays(earlier(range.to, data.settings.demoDate), 1)
  const until = (date: ISODate) => Math.max(0, nightsBetween(start, earlier(date, end)))
  return { used: until(b.status === 'Checked-in' ? end : b.checkOut), sold: until(b.checkOut) }
}

/** The part of a discount that belongs to this many of the nights. */
const discountFor = (b: Booking, nights: number): Paise => Math.round((discountOf(b) * nights) / nightsBetween(b.checkIn, b.checkOut))

export const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']
export const isReceived = (p: Payment) => counts(p) && p.kind === 'Received'
export const isReturned = (p: Payment) => counts(p) && p.kind === 'Refunded' && p.approval === 'Approved'

export type Figures = ReturnType<typeof figures>

/** Room sales and services are before GST, on the nights and days they were for. Money is what was really paid, on the day. */
export function figures(data: Data, wanted: Range) {
  const range = upToToday(data, wanted)
  const days = lengthOf(range)
  const stays = data.bookings.map((booking) => ({ booking, ...nightsIn(data, booking, range) })).filter((s) => s.used || s.sold)
  const sales = (list: typeof stays) => add(list, ({ booking: b, sold }) => sold * (b.pricePerNight + b.extraBedPerNight) - discountFor(b, sold))
  const payments = data.payments.filter((p) => within(p.date, range))
  const received = add(payments.filter(isReceived), (p) => p.amount)
  const returned = add(payments.filter(isReturned), (p) => p.amount)
  const used = add(stays, (s) => s.used)
  const sold = add(stays, (s) => s.sold)
  const roomSales = sales(stays)
  const arrived = data.bookings.filter((b) => cameIn(b) && within(b.checkIn, range))
  const due = data.bookings.filter((b) => within(b.checkIn, range))

  const services = new Map<string, { name: string; quantity: number; amount: Paise }>()
  for (const c of data.charges) {
    if (!counts(c) || !within(c.date, range)) continue
    const [, name, times] = c.description.match(/^(.*?)(?: × (\d+))?$/)!
    const line = services.get(name) ?? { name, quantity: 0, amount: 0 }
    services.set(name, { name, quantity: line.quantity + Number(times ?? 1), amount: line.amount + c.amount })
  }

  const first = new Map<string, ISODate>()
  for (const b of data.bookings) if (cameIn(b)) first.set(b.guestId, earlier(first.get(b.guestId) ?? b.checkIn, b.checkIn))
  return {
    range,
    days,
    received,
    returned,
    collected: received - returned,
    byMode: modes.map((mode) => ({
      name: mode as string,
      amount: add(payments.filter((p) => p.mode === mode && isReceived(p)), (p) => p.amount) - add(payments.filter((p) => p.mode === mode && isReturned(p)), (p) => p.amount),
    })),
    used,
    sold,
    occupancy: share(used, data.units.length * days),
    roomSales,
    /** For one night that was charged, to the rupee. */
    averagePrice: sold ? Math.round(roomSales / sold / 100) * 100 : 0,
    discounts: add(stays, (s) => discountFor(s.booking, s.sold)),
    byType: data.roomTypes.map((type) => {
      const own = stays.filter((s) => roomTypeOf(data, s.booking.unitId).id === type.id)
      const rooms = data.units.filter((u) => u.roomTypeId === type.id).length
      const nights = add(own, (s) => s.used)
      return { name: type.name, rooms, nights, occupancy: share(nights, rooms * days), sales: sales(own) }
    }),
    byRoom: data.units.map((unit) => {
      const own = stays.filter((s) => s.booking.unitId === unit.id)
      const nights = add(own, (s) => s.used)
      return { unit, nights, occupancy: share(nights, days), sales: sales(own) }
    }),
    bySource: (['Walk-in', 'Phone', 'Travel site', 'Agent'] as const).map((source) => ({
      name: source as string,
      bookings: arrived.filter((b) => b.source === source).length,
    })),
    services: [...services.values()].toSorted((a, b) => b.amount - a.amount),
    serviceSales: add([...services.values()], (s) => s.amount),
    /** Bookings that began, and the people in them. */
    arrivals: arrived.length,
    guests: add(arrived, (b) => b.adults + b.children),
    returning: arrived.filter((b) => first.get(b.guestId)! < b.checkIn).length,
    /** Of the bookings that were to begin in these days. */
    expected: due.length,
    lost: due.filter((b) => b.status === 'Cancelled' || b.status === 'No-show').length,
  }
}

export type Point = { label: string; full: string; collected: Paise; occupancy: number }

/** Day by day, or by week or month when there would be too many bars to read. */
export function trend(data: Data, wanted: Range): Point[] {
  const range = upToToday(data, wanted)
  const days = lengthOf(range)
  const parts: (Range & { label: string; full: string })[] = []
  if (days <= 31) for (const d of daysFrom(range.from, days)) parts.push({ from: d, to: d, label: shortDate(d), full: shortDate(d) })
  else if (days <= 120)
    for (let from = range.from; from <= range.to; from = addDays(from, 7)) {
      const to = earlier(addDays(from, 6), range.to)
      parts.push({ from, to, label: shortDate(from), full: `${shortDate(from)} to ${shortDate(to)}` })
    }
  else
    for (let month = range.from.slice(0, 7); month <= range.to.slice(0, 7); month = addMonths(month, 1))
      parts.push({
        from: later(`${month}-01`, range.from),
        to: earlier(monthEnd(month), range.to),
        label: monthName(month).slice(0, 3),
        full: monthName(month),
      })
  return parts.map(({ label, full, ...part }) => {
    const paid = data.payments.filter((p) => within(p.date, part))
    return {
      label,
      full,
      collected: add(paid.filter(isReceived), (p) => p.amount) - add(paid.filter(isReturned), (p) => p.amount),
      occupancy: share(add(data.bookings, (b) => nightsIn(data, b, part).used), data.units.length * lengthOf(part)),
    }
  })
}

/** Rooms already booked for each of the next nights, tonight first. */
export function comingNights(data: Data, nights: number) {
  const open = data.bookings.filter((b) => b.status === 'Confirmed' || b.status === 'Checked-in')
  return daysFrom(data.settings.demoDate, nights).map((date) => ({ date, rooms: dayFacts(data, open, date).occupied }))
}

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const percent = (n: number) => (n > 0 && n < 0.005 ? 'under 1%' : `${Math.round(n * 100)}%`)
/** As a share of the earlier figure. Nothing when that was too small for a percentage to mean much. */
export const changeOf = (now: number, past: number) => (past > 0 && now <= past * 5 ? (now - past) / past : null)
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What the figures say, in plain sentences. Nothing is said where there is too little to go by. */
export function insights(data: Data, now: Figures, past: Figures): string[] {
  const lines: string[] = []
  const change = changeOf(now.collected, past.collected)
  if (change) lines.push(`Money received is ${percent(Math.abs(change))} ${change > 0 ? 'higher' : 'lower'} than in the time before: ${money(now.collected)}, was ${money(past.collected)}.`)
  const types = now.byType.filter((t) => t.rooms).toSorted((a, b) => b.occupancy - a.occupancy)
  if (now.used >= 5 && types.length > 1) {
    const [best, worst] = [types[0], types.at(-1)!]
    // A close second is not worth acting on
    if (best.occupancy - worst.occupancy >= 0.03)
      lines.push(`${best.name} is the fullest type, ${percent(best.occupancy)} of its nights used. ${worst.name} is the emptiest, ${percent(worst.occupancy)}.`)
  }
  // A few guests by chance are not a pattern
  if (now.days >= 28 && now.used >= 40) {
    const perNightUsed = new Map<ISODate, number>()
    for (const b of data.bookings) {
      const from = later(b.checkIn, now.range.from)
      for (const d of daysFrom(from, nightsIn(data, b, now.range).used)) perNightUsed.set(d, (perNightUsed.get(d) ?? 0) + 1)
    }
    const byDay = weekdays.map((name, day) => {
      const dates = daysFrom(now.range.from, now.days).filter((d) => new Date(d).getUTCDay() === day)
      const nights = add(dates, (d) => perNightUsed.get(d) ?? 0)
      return { name, rooms: share(nights, dates.length) }
    })
    const sorted = byDay.toSorted((a, b) => b.rooms - a.rooms)
    const [most, least] = [sorted[0], sorted.at(-1)!]
    if (Math.round(most.rooms) > Math.round(least.rooms) + 1)
      lines.push(`${most.name} is the busiest night, about ${count(Math.round(most.rooms), 'room')}. ${least.name} is the quietest, about ${Math.round(least.rooms)}. An offer on ${least.name}s could fill more rooms.`)
  }
  if (now.arrivals >= 5) {
    const top = now.bySource.toSorted((a, b) => b.bookings - a.bookings)[0]
    lines.push(`${top.name} brings the most guests: ${top.bookings} of ${count(now.arrivals, 'booking')}.`)
    lines.push(`${now.returning} of ${count(now.arrivals, 'booking')} came from guests who have stayed before.`)
  }
  if (now.expected >= 5 && now.lost) lines.push(`${now.lost} of ${count(now.expected, 'booking')} cancelled or did not come (${percent(share(now.lost, now.expected))}).`)
  if (now.discounts) lines.push(`Discounts took ${money(now.discounts)} off room sales of ${money(now.roomSales + now.discounts)} (${percent(share(now.discounts, now.roomSales + now.discounts))}).`)
  const unused = now.byRoom.filter((r) => !r.nights).length
  if (now.days >= 7 && now.used && unused) lines.push(`${unused} of ${count(data.units.length, 'room')} had no guest in this time.`)
  return lines
}

/** The bills of many bookings. Each one alone would look through every payment there is. */
export function billsOf(data: Data, bookings: Booking[]): { booking: Booking; bill: Bill }[] {
  const charges = grouped(data.charges, (c) => c.bookingId)
  const payments = grouped(data.payments, (p) => p.bookingId)
  return bookings.map((booking) => ({
    booking,
    bill: billFor({ ...data, charges: charges.get(booking.id) ?? [], payments: payments.get(booking.id) ?? [] }, booking),
  }))
}

/** Balances still to come from guests who are here or have left, largest first. */
export const owing = (data: Data) =>
  billsOf(data, data.bookings.filter(cameIn))
    .map(({ booking, bill }) => ({ booking, balance: bill.balance }))
    .filter((d) => d.balance > 0)
    .toSorted((a, b) => b.balance - a.balance)
