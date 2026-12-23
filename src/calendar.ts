import { shortDate } from './dates.ts'
import type { Booking, Data, ISODate, Paise, Payment, PaymentMode, Role } from './types.ts'

// ponytail: the clash check belongs in B's rules.ts. Swap findClash for B's version when that is merged.

type Stay = { unitId: string; checkIn: ISODate; checkOut: ISODate }
export type Result = { data: Data } | { refused: string }

export const rupees = (amount: Paise) => `₹${(amount / 100).toLocaleString('en-IN')}`

const dates = (from: ISODate, to: ISODate) => `${shortDate(from)} to ${shortDate(to)}`

/** Why the unit is not free for these dates, or null if it is. Same-day turnover is allowed. */
export function findClash(data: Data, stay: Stay, ignoreBookingId?: string): string | null {
  const overlaps = (from: ISODate, to: ISODate) => stay.checkIn < to && stay.checkOut > from

  const booking = data.bookings.find(
    (b) =>
      b.id !== ignoreBookingId &&
      b.unitId === stay.unitId &&
      (b.status === 'Confirmed' || b.status === 'Checked-in') &&
      overlaps(b.checkIn, b.checkOut),
  )
  if (booking) {
    const guest = data.guests.find((g) => g.id === booking.guestId)?.name
    return `${stay.unitId} is taken by ${booking.id}, ${guest}, ${dates(booking.checkIn, booking.checkOut)}.`
  }
  const block = data.repairBlocks.find((r) => r.unitId === stay.unitId && overlaps(r.from, r.to))
  return block ? `${stay.unitId} is blocked for repair, ${dates(block.from, block.to)}: ${block.reason}.` : null
}

/** Why this booking cannot take these dates and unit, or null if it can. */
export function whyNotChange(data: Data, booking: Booking, next: Stay): string | null {
  const today = data.settings.demoDate
  const staying = booking.status === 'Checked-in'
  if (!staying && booking.status !== 'Confirmed') return `A ${booking.status} booking cannot be changed.`
  if (!next.checkIn || !next.checkOut) return 'Enter both dates.'
  if (next.checkOut <= next.checkIn) return 'Check-out must be after check-in.'
  if (next.checkIn !== booking.checkIn) {
    if (staying) return 'The guest has already checked in, so the check-in date cannot change.'
    if (next.checkIn < today) return 'Check-in cannot be in the past.'
  }
  if (staying && next.checkOut !== booking.checkOut && next.checkOut < today) return 'Check-out cannot be in the past.'

  const unit = data.units.find((u) => u.id === next.unitId)
  const type = data.roomTypes.find((t) => t.id === unit?.roomTypeId)
  if (!unit || !type) return 'Choose a unit.'
  if (booking.adults + booking.children > type.maxGuests) return `${unit.id} takes ${type.maxGuests} guests at most.`

  // Nights already spent do not need the new unit to have been free.
  const from = staying && next.checkIn < today ? today : next.checkIn
  const clash = findClash(data, { ...next, checkIn: from }, booking.id)
  if (clash) return clash

  if (staying && next.unitId !== booking.unitId) {
    const other = data.bookings.find((b) => b.unitId === unit.id && b.status === 'Checked-in')
    if (other) return `${unit.id} is still occupied by ${other.id}.`
    if (!unit.clean) return `${unit.id} is dirty. Mark it clean before moving the guest.`
  }
  return null
}

/** Change dates or unit. The agreed price per night stays the same. */
export function changeBooking(data: Data, id: string, next: Stay): Result {
  const booking = data.bookings.find((b) => b.id === id)
  if (!booking) return { refused: `${id} was not found.` }
  const refused = whyNotChange(data, booking, next)
  if (refused) return { refused }

  const leftUnit = booking.status === 'Checked-in' && next.unitId !== booking.unitId ? booking.unitId : null
  const { unitId, checkIn, checkOut } = next
  return {
    data: {
      ...data,
      bookings: data.bookings.map((b) => (b.id === id ? { ...b, unitId, checkIn, checkOut } : b)),
      // The guest has used the old room, so it needs cleaning.
      units: data.units.map((u) => (u.id === leftUnit ? { ...u, clean: false } : u)),
    },
  }
}

/** Money held: received, less refunds approved or waiting for approval. */
export const amountHeld = (data: Data, bookingId: string): Paise =>
  data.payments
    .filter((p) => p.bookingId === bookingId)
    .reduce((sum, p) => (p.kind === 'Received' ? sum + p.amount : p.approval === 'Rejected' ? sum : sum - p.amount), 0)

/** Cancel or mark no-show. Whatever is not refunded becomes a cancellation charge. */
export function endBooking(
  data: Data,
  id: string,
  status: 'Cancelled' | 'No-show',
  refund: { amount: Paise; mode: PaymentMode },
  role: Role,
): Result {
  const booking = data.bookings.find((b) => b.id === id)
  const today = data.settings.demoDate
  if (booking?.status !== 'Confirmed') return { refused: 'Only a Confirmed booking can be cancelled or marked no-show.' }
  if (status === 'No-show' && booking.checkIn > today)
    return { refused: `The guest is not due until ${shortDate(booking.checkIn)}.` }
  const held = amountHeld(data, id)
  if (!Number.isInteger(refund.amount) || refund.amount < 0) return { refused: 'Enter the refund amount, or 0 for none.' }
  if (refund.amount > held) return { refused: `Only ${rupees(held)} was paid, so no more than that can be refunded.` }

  // Planned extras are dropped: the guest never came, so the cancellation charge is the whole bill.
  const charges = data.charges.filter((c) => c.bookingId !== id)
  const kept = held - refund.amount
  if (kept > 0)
    // ponytail: 0% GST until the CA answers, same as the sample data.
    charges.push({ id: `cancel-${id}`, bookingId: id, date: today, description: 'Cancellation charge', amount: kept, gstRate: 0 })
  const refunds: Payment[] =
    refund.amount > 0
      ? [{ id: `refund-${id}`, bookingId: id, date: today, ...refund, reference: '', kind: 'Refunded', approval: role === 'Owner' ? 'Approved' : 'Requested' }]
      : []
  return {
    data: {
      ...data,
      bookings: data.bookings.map((b) => (b.id === id ? { ...b, status } : b)),
      charges,
      payments: [...data.payments, ...refunds],
    },
  }
}
