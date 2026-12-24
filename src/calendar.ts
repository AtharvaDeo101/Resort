import { addMonths } from './dates.ts'
import { addDays, heldUntil, nightsBetween } from './rules.ts'
import type { Booking, Data, ISODate } from './types.ts'

/** The Sunday on or before a date. */
export const weekStart = (date: ISODate) => addDays(date, -new Date(date).getUTCDay())

export const daysFrom = (start: ISODate, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i))

/** The Sundays that start each week shown for a 'YYYY-MM' month. */
export function monthWeeks(month: string): ISODate[] {
  const first = weekStart(`${month}-01`)
  return daysFrom(first, Math.ceil(nightsBetween(first, `${addMonths(month, 1)}-01`) / 7)).map((_, i) => addDays(first, i * 7))
}

export type Placed<T> = { item: T; lane: number; left: number; right: number; starts: boolean; ends: boolean }

/**
 * Stacks stays into lanes so none overlap. `left` and `right` count half days from `start`:
 * a stay runs from midday to midday, so one can leave and the next arrive in the same lane.
 */
export function stack<T extends { from: ISODate; to: ISODate }>(items: T[], start: ISODate, days: number): Placed<T>[] {
  const laneEnds: number[] = []
  return items
    .map((item) => {
      const from = nightsBetween(start, item.from) * 2 + 1
      const to = nightsBetween(start, item.to) * 2 + 1
      return { item, left: Math.max(from, 0), right: Math.min(to, days * 2), starts: from >= 0, ends: to <= days * 2 }
    })
    .filter((s) => s.right > s.left)
    .sort((a, b) => a.left - b.left || b.right - a.right)
    .map((s) => {
      const free = laneEnds.findIndex((end) => end <= s.left)
      const lane = free === -1 ? laneEnds.length : free
      laneEnds[lane] = s.right
      return { ...s, lane }
    })
}

/** Who arrives, leaves and stays on a date. `occupied` counts the units in use that night. */
export function dayFacts(data: Data, bookings: Booking[], date: ISODate) {
  return {
    arrivals: bookings.filter((b) => b.checkIn === date),
    departures: bookings.filter((b) => b.checkOut === date),
    staying: bookings.filter((b) => b.checkIn < date && b.checkOut !== date && heldUntil(data, b) > date),
    occupied: bookings.filter((b) => b.checkIn <= date && heldUntil(data, b) > date).length,
  }
}

/**
 * Rooms guests slept in each night, for whole weeks up to today. Today counts everyone in the house now, as the Today
 * screen does. Only guests who really came count, so no-shows and arrivals still to come are left out.
 */
export function roomsInUse(data: Data, weeks: number): { date: ISODate; rooms: number }[] {
  const today = data.settings.demoDate
  const start = addDays(weekStart(today), -7 * (weeks - 1))
  const came = data.bookings.filter((b) => b.status === 'Checked-in' || b.status === 'Checked-out')
  return daysFrom(start, nightsBetween(start, today) + 1).map((date) => ({
    date,
    rooms: came.filter((b) => b.checkIn <= date && (b.status === 'Checked-in' || date < b.checkOut)).length,
  }))
}

/** Bookings under the day they arrive or leave, earliest first. Anyone late is under today, so nobody is missed. */
export function byDay(bookings: Booking[], end: 'checkIn' | 'checkOut', today: ISODate): [ISODate, Booking[]][] {
  const days = new Map<ISODate, Booking[]>()
  for (const b of bookings.toSorted((x, y) => x[end].localeCompare(y[end]))) {
    const day = b[end] < today ? today : b[end]
    days.set(day, [...(days.get(day) ?? []), b])
  }
  return [...days]
}
