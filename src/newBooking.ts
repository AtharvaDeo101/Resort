import {
  addCharge,
  addPayment,
  type Bill,
  calculateBill,
  checkGuestDetails,
  clashReason,
  discountRefusal,
  findClash,
  type GuestDetails,
  type NewPayment,
  type Result,
  roomTypeOf,
} from './rules.ts'
import type { Booking, BookingSource, Data, Extra, Guest, ISODate, MealPlan, Paise } from './types.ts'

/** One room for one stay. */
export type NewBooking = {
  mobile: string
  /** The guest picked by staff. Without it, the guest is found by mobile, or added. */
  guestId?: string
  name: string
  /** For a new guest only. */
  details?: GuestDetails & { notes: string }
  source: BookingSource
  checkIn: ISODate
  checkOut: ISODate
  adults: number
  children: number
  mealPlan: MealPlan
  unitId: string
  discountPerNight: Paise
  extraBed: boolean
  extras: { extra: Extra; quantity: number }[]
  advance: NewPayment | null
  requests?: string
}

const refuse = (reason: string): Result => ({ ok: false, reason })

/** '+91 55500 00101' and '05550000101' become '5550000101'. */
export function cleanMobile(text: string): string {
  const digits = text.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits
}

/** Usually one guest, or none. More when a family or an office shares the number. */
export const guestsByMobile = (data: Data, mobile: string): Guest[] =>
  data.guests.filter((g) => g.mobile === cleanMobile(mobile))

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Someone already saved: the one picked, or the same name on the same mobile, or with no name typed, whoever has the mobile. */
function knownGuest(data: Data, n: NewBooking, mobile: string): Guest | undefined {
  if (n.guestId) return data.guests.find((g) => g.id === n.guestId)
  const sharing = guestsByMobile(data, mobile)
  return n.name.trim() ? sharing.find((g) => sameName(g.name, n.name)) : sharing[0]
}

export function nextBookingId(data: Data): string {
  return `SR-${Math.max(1000, ...data.bookings.map((b) => Number(b.id.slice(3)) || 0)) + 1}`
}

export function datesRefusal(data: Data, checkIn: ISODate, checkOut: ISODate): string | null {
  if (!checkIn || !checkOut) return 'Enter both dates'
  if (checkIn < data.settings.demoDate) return 'Check-in cannot be in the past'
  return checkOut <= checkIn ? 'Check-out must be after check-in' : null
}

/** Why the chosen unit cannot take this stay, or null if it can. */
export function unitRefusal(data: Data, n: NewBooking): string | null {
  if (!data.units.some((u) => u.id === n.unitId)) return 'Choose a unit'
  const { maxGuests } = roomTypeOf(data, n.unitId)
  if (n.adults + n.children > maxGuests) return `${n.unitId} holds ${maxGuests} guests at most`
  const clash = findClash(data, n.unitId, n.checkIn, n.checkOut)
  return clash && clashReason(data, clash)
}

const priceOf = (data: Data, n: NewBooking) => {
  const type = roomTypeOf(data, n.unitId)
  return {
    pricePerNight: n.mealPlan === 'With breakfast' ? type.withBreakfastPrice : type.roomOnlyPrice,
    discountPerNight: n.discountPerNight,
    extraBedPerNight: n.extraBed ? data.settings.extraBedPrice : 0,
  }
}

const chargesOf = (n: NewBooking) =>
  n.extras
    .filter((e) => e.quantity > 0)
    .map(({ extra, quantity }) => ({
      description: quantity === 1 ? extra.name : `${extra.name} × ${quantity}`,
      amount: extra.price * quantity,
      gstRate: extra.gstRate,
    }))

/** The bill before saving. Needs valid dates and a chosen unit. */
export function previewBill(data: Data, n: NewBooking): Bill {
  const date = data.settings.demoDate
  return calculateBill(
    { ...priceOf(data, n), checkIn: n.checkIn, checkOut: n.checkOut, status: 'Confirmed' },
    chargesOf(n).map((c, i) => ({ ...c, id: String(i), bookingId: '', date })),
    n.advance ? [{ ...n.advance, id: '', bookingId: '', date, kind: 'Received' }] : [],
    data.settings,
  )
}

/** Saves the guest (once per mobile), booking, extras and advance together, or refuses all of it. */
export function createBooking(data: Data, n: NewBooking): Result {
  const mobile = cleanMobile(n.mobile)
  if (!/^\d{10}$/.test(mobile)) return refuse('Enter a 10-digit mobile number')
  const known = knownGuest(data, n, mobile)
  if (!known && !n.name.trim()) return refuse('Enter the guest’s name')
  const checked = checkGuestDetails(n.details ?? { address: '', email: '', gstin: '' })
  if (!known && !checked.ok) return checked
  if (!Number.isInteger(n.adults) || n.adults < 1) return refuse('A booking needs at least one adult')
  if (!Number.isInteger(n.children) || n.children < 0) return refuse('Enter the number of children')
  // The clash check runs again here, whatever the screen listed as free.
  const stay = datesRefusal(data, n.checkIn, n.checkOut) ?? unitRefusal(data, n)
  if (stay) return refuse(stay)
  const price = priceOf(data, n)
  const discount = discountRefusal(price.pricePerNight, price.discountPerNight, data.settings.discountLimit)
  if (discount) return refuse(discount)
  if (n.advance && previewBill(data, n).balance < 0) return refuse('The advance is more than the whole bill')

  const guest: Guest = known ?? {
    id: `g${Math.max(0, ...data.guests.map((g) => Number(g.id.slice(1)) || 0)) + 1}`,
    name: n.name.trim(),
    mobile,
    notes: n.details?.notes.trim() ?? '',
    ...(n.details && checked.ok ? checked.details : {}),
  }
  const requests = n.requests?.trim()
  const booking: Booking = {
    id: nextBookingId(data),
    guestId: guest.id,
    unitId: n.unitId,
    checkIn: n.checkIn,
    checkOut: n.checkOut,
    adults: n.adults,
    children: n.children,
    mealPlan: n.mealPlan,
    ...price,
    source: n.source,
    status: 'Confirmed',
    ...(requests ? { requests } : {}),
  }
  let result: Result = {
    ok: true,
    data: { ...data, guests: known ? data.guests : [...data.guests, guest], bookings: [...data.bookings, booking] },
  }
  for (const charge of chargesOf(n)) if (result.ok) result = addCharge(result.data, booking.id, charge)
  if (result.ok && n.advance) result = addPayment(result.data, booking.id, n.advance)
  return result
}

// ---------- One or more rooms together ----------

/** What the booking steps collect. Every room becomes its own booking, so it can be moved, billed and checked out alone. */
export type Stay = Omit<NewBooking, 'unitId' | 'extraBed'> & {
  /** How many rooms the guest wants. */
  rooms: number
  unitIds: string[]
  /** The chosen rooms that get an extra bed. */
  extraBeds: string[]
}

/** Spreads the guests over the rooms: an adult in each, then the rest wherever there is most space. Null if they do not fit. */
export function shareGuests(data: Data, unitIds: string[], adults: number, children: number) {
  const rooms = unitIds.map((unitId) => ({ unitId, adults: 1, children: 0, most: roomTypeOf(data, unitId).maxGuests }))
  if (!rooms.length || adults < rooms.length) return null
  const add = (who: 'adults' | 'children') => {
    const space = (r: (typeof rooms)[number]) => r.most - r.adults - r.children
    const room = rooms.reduce((best, r) => (space(r) > space(best) ? r : best))
    if (space(room) < 1) return false
    room[who]++
    return true
  }
  for (let i = rooms.length; i < adults; i++) if (!add('adults')) return null
  for (let i = 0; i < children; i++) if (!add('children')) return null
  return rooms.map(({ unitId, adults, children }) => ({ unitId, adults, children }))
}

/** Extras go on the first room's bill. The advance settles the first room, then the next, so nothing is paid twice. */
export function splitStay(data: Data, stay: Stay): NewBooking[] {
  const shared = shareGuests(data, stay.unitIds, stay.adults, stay.children)
  let left = stay.advance?.amount ?? 0
  return stay.unitIds.map((unitId, i) => {
    const own = shared?.[i] ?? { adults: stay.adults, children: stay.children }
    const room: NewBooking = {
      ...stay,
      unitId,
      adults: own.adults,
      children: own.children,
      extraBed: stay.extraBeds.includes(unitId),
      extras: i === 0 ? stay.extras : [],
      advance: null,
    }
    if (!stay.advance) return room
    const isLast = i === stay.unitIds.length - 1
    // Whatever is too much stays on the last room, where createBooking refuses it.
    const amount = isLast ? left : Math.min(left, previewBill(data, room).total)
    left -= amount
    return amount || stay.unitIds.length === 1 ? { ...room, advance: { ...stay.advance, amount } } : room
  })
}

/** Why the chosen rooms do not suit the stay, or null if they do. */
export function roomsRefusal(data: Data, stay: Stay): string | null {
  const { unitIds, rooms, adults, children } = stay
  if (unitIds.length === 0) return rooms === 1 ? 'Choose a room' : `Choose ${rooms} rooms`
  for (const unitId of unitIds) {
    if (!data.units.some((u) => u.id === unitId)) return `${unitId} is no longer in the list. Choose another room`
    const clash = findClash(data, unitId, stay.checkIn, stay.checkOut)
    if (clash) return clashReason(data, clash)
  }
  if (unitIds.length < rooms) return `Choose ${rooms - unitIds.length} more, or change the number of rooms`
  if (unitIds.length > rooms) return `Remove ${unitIds.length - rooms}, or change the number of rooms`
  if (adults < rooms) return 'Each room needs at least one adult'
  if (shareGuests(data, unitIds, adults, children)) return null
  const most = unitIds.reduce((n, id) => n + roomTypeOf(data, id).maxGuests, 0)
  return unitIds.length === 1
    ? `${unitIds[0]} holds ${most} guests at most`
    : `These rooms hold ${most} guests at most, and this booking has ${adults + children}`
}

/** Saves every room or none of them. The first booking is number nextBookingId(data). */
export function createStay(data: Data, stay: Stay): Result {
  const refusal = datesRefusal(data, stay.checkIn, stay.checkOut) ?? roomsRefusal(data, stay)
  if (refusal) return refuse(refusal)
  const groupId = nextBookingId(data)
  let next = data
  let guestId = stay.guestId
  for (const room of splitStay(data, stay)) {
    const result = createBooking(next, { ...room, guestId })
    if (!result.ok) return result
    guestId = result.data.bookings.at(-1)!.guestId
    next = result.data
  }
  if (stay.unitIds.length === 1) return { ok: true, data: next }
  const made = next.bookings.slice(data.bookings.length).map((b) => b.id)
  return {
    ok: true,
    data: { ...next, bookings: next.bookings.map((b) => (made.includes(b.id) ? { ...b, groupId } : b)) },
  }
}
