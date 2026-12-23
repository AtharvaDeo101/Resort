import { billFor, type Result } from './rules.ts'
import type { Booking, Data } from './types.ts'

/** A guest's bookings, grouped as the desk thinks of them. Every booking lands in exactly one group. */
export function guestHistory(data: Data, guestId: string) {
  const own = data.bookings.filter((b) => b.guestId === guestId).toSorted((a, b) => a.checkIn.localeCompare(b.checkIn))
  const has = (...statuses: Booking['status'][]) => own.filter((b) => statuses.includes(b.status))
  const past = has('Checked-out').reverse()
  const notStayed = has('Cancelled', 'No-show').reverse()
  return {
    staying: has('Checked-in'),
    upcoming: has('Confirmed'),
    past,
    notStayed,
    /** Closed bills only, with GST and any cancellation charge kept. Advances are not spent yet. */
    spent: [...past, ...notStayed].reduce((n, b) => n + billFor(data, b).total, 0),
  }
}

export function saveGuest(data: Data, guestId: string, change: { name: string; notes: string }): Result {
  const name = change.name.trim()
  if (!name) return { ok: false, reason: 'Enter the guest’s name' }
  const guests = data.guests.map((g) => (g.id === guestId ? { ...g, name, notes: change.notes.trim() } : g))
  return { ok: true, data: { ...data, guests } }
}
