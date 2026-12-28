import type { ISODate } from './types.ts'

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

/** Months are 'YYYY-MM'. */
export const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}

/** '2026-12' as 'December 2026'. */
export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** From a saved time until `to`, in words: "1 hr 20 min". */
export function lengthOf(from: string, to: number): string {
  const minutes = Math.max(0, Math.round((to - Date.parse(from)) / 60000))
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)]
  return [days && `${days} ${days === 1 ? 'day' : 'days'}`, hours && `${hours} hr`, !days && (minutes % 60 || !hours) && `${minutes % 60} min`].filter(Boolean).join(' ')
}
