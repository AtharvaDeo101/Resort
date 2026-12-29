import { billFor, bookingsOfGuest, checkGuestDetails, type GuestDetails, type Result, tooLong } from './rules.ts'
import { badMobile, cleanMobile, cleanName, isGuestMobile } from './newBooking.ts'
import type { Booking, Data, GuestId, IdDocument } from './types.ts'

export type PastId = Pick<GuestId, 'name' | 'idType' | 'last4'> & { stay: Booking; scan?: IdDocument }

/** The IDs shown on this guest's earlier stays, newest first and each person once, with the scan if there is one. */
export function pastIds(data: Data, booking: Booking): PastId[] {
  const stays = data.bookings
    .filter((b) => b.guestId === booking.guestId && b.id !== booking.id)
    .toSorted((a, b) => b.checkIn.localeCompare(a.checkIn))
  const found: PastId[] = []
  for (const stay of stays)
    for (const { name, idType, last4 } of data.guestIds.filter((g) => g.bookingId === stay.id)) {
      const same = (other: string) => other.trim().toLowerCase() === name.toLowerCase()
      if (found.some((f) => same(f.name))) continue
      const scan = data.idDocuments.findLast((d) => d.guestId === booking.guestId && d.idType === idType && same(d.name))
      found.push({ name, idType, last4, stay, scan })
    }
  return found
}

/** A guest's bookings, grouped as the desk thinks of them. Every booking lands in exactly one group. */
export function guestHistory(data: Data, guestId: string) {
  const own = bookingsOfGuest(data, guestId).toSorted((a, b) => a.checkIn.localeCompare(b.checkIn))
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
  const name = cleanName(change.name)
  if (!name) return { ok: false, reason: 'Enter the guest’s name' }
  const long = tooLong(name, 100, 'the guest’s name') ?? tooLong(change.notes.trim(), 300, 'the notes')
  if (long) return { ok: false, reason: long }
  const mobile = change.mobile === undefined ? guest.mobile : cleanMobile(change.mobile)
  if (!isGuestMobile(mobile)) return { ok: false, reason: badMobile }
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
