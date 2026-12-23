import type { ISODate } from './types.ts'

export function addDays(date: ISODate, days: number): ISODate {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Today on this device's own clock, not in UTC. */
export function deviceToday(): ISODate {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** '2026-12-23' as 'Wed, 23 Dec 2026'. */
export function formatDate(date: ISODate): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** '2026-12-23' as '23 Dec'. */
export function shortDate(date: ISODate): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Whole days from one date to another; negative if `to` is earlier. */
export const daysBetween = (from: ISODate, to: ISODate) => (Date.parse(to) - Date.parse(from)) / 86_400_000
