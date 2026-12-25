import { billFor, checkGuestDetails, type GuestDetails, type Result } from './rules.ts'
import { cleanMobile } from './newBooking.ts'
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

/** Changes only what is given. The same person cannot be saved twice: one mobile, one name. */
export function saveGuest(
  data: Data,
  guestId: string,
  change: { name: string; notes: string; mobile?: string } & Partial<GuestDetails>,
): Result {
  const guest = data.guests.find((g) => g.id === guestId)!
  const name = change.name.trim()
  if (!name) return { ok: false, reason: 'Enter the guest’s name' }
  const mobile = change.mobile === undefined ? guest.mobile : cleanMobile(change.mobile)
  if (!/^\d{10}$/.test(mobile)) return { ok: false, reason: 'Enter a 10-digit mobile number' }
  if (data.guests.some((g) => g.id !== guestId && g.mobile === mobile && g.name.toLowerCase() === name.toLowerCase()))
    return { ok: false, reason: `${name} is already saved with ${mobile}` }
  const { address, email, gstin } = change
  const typed = address !== undefined || email !== undefined || gstin !== undefined
  const checked = checkGuestDetails({
    address: address ?? guest.address ?? '',
    email: email ?? guest.email ?? '',
    gstin: gstin ?? guest.gstin ?? '',
  })
  if (typed && !checked.ok) return checked
  const details = typed && checked.ok ? checked.details : {}
  const guests = data.guests.map((g) => (g.id === guestId ? { ...g, name, mobile, notes: change.notes.trim(), ...details } : g))
  return { ok: true, data: { ...data, guests } }
}
