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

/** Still to check in on a date. Today also holds anyone expected earlier who has not come. */
export const arrivalsOn = (data: Data, date: ISODate) =>
  data.bookings.filter(
    (b) => b.status === 'Confirmed' && (b.checkIn === date || (date === data.settings.demoDate && b.checkIn < date)),
  )

/** In the house and leaving on a date. Today also holds anyone who should have left earlier. */
export const leavingOn = (data: Data, date: ISODate) =>
  data.bookings.filter(
    (b) => b.status === 'Checked-in' && (b.checkOut === date || (date === data.settings.demoDate && b.checkOut < date)),
  )
