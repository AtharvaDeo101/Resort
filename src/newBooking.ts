import {
  addCharge,
  addPayment,
  type Bill,
  calculateBill,
  clashReason,
  discountRefusal,
  findClash,
  type NewPayment,
  type Result,
  roomTypeOf,
} from './rules.ts'
import type { Booking, BookingSource, Data, Extra, Guest, ISODate, MealPlan, Paise } from './types.ts'

export type NewBooking = {
  mobile: string
  name: string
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
}

const refuse = (reason: string): Result => ({ ok: false, reason })

/** '+91 55500 00101' and '05550000101' become '5550000101'. */
export function cleanMobile(text: string): string {
  const digits = text.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits
}

export const guestByMobile = (data: Data, mobile: string): Guest | undefined =>
  data.guests.find((g) => g.mobile === cleanMobile(mobile))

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
  const known = guestByMobile(data, mobile)
  if (!known && !n.name.trim()) return refuse('Enter the guest’s name')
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
    notes: '',
  }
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
  }
  let result: Result = {
    ok: true,
    data: { ...data, guests: known ? data.guests : [...data.guests, guest], bookings: [...data.bookings, booking] },
  }
  for (const charge of chargesOf(n)) if (result.ok) result = addCharge(result.data, booking.id, charge)
  if (result.ok && n.advance) result = addPayment(result.data, booking.id, n.advance)
  return result
}
