import {
  addCharge,
  addPayment,
  type Bill,
  calculateBill,
  checkGuestDetails,
  clashReason,
  discountRefusal,
  farRefusal,
  findClash,
  guestCount,
  type GuestDetails,
  isDate,
  nightsBetween,
  noExtraBed,
  percentOf,
  roomHolds,
  takesExtraBed,
  tooLong,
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
  /** Used in place of `discountPerNight`, on the price of each room. */
  discountPercent?: number
  /** Off the whole booking once, shared by its rooms. */
  discountInAll?: Paise
  extraBed: boolean
  extras: { extra: Extra; quantity: number }[]
  advance: NewPayment | null
  requests?: string
}

const refuse = (reason: string): Result => ({ ok: false, reason })

/** '+91 55500 00101' and '05550000101' become '5550000101'. '+44 7700 900123' becomes '+447700900123'. */
export function cleanMobile(text: string): string {
  const digits = text.replace(/\D/g, '')
  // 00 is another way to write +, but only in front of a whole number with its country code
  if (/^\s*\+/.test(text) || (/^\s*00/.test(text) && digits.length >= 12)) {
    const full = text.trim().startsWith('+') ? digits : digits.slice(2)
    return full.startsWith('91') ? full.slice(2) : `+${full}`
  }
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits
}

/** 10 digits for India, or a country code and 7 to 15 digits in all. */
export const isGuestMobile = (mobile: string) => /^([1-9]\d{9}|\+[1-9]\d{6,14})$/.test(mobile)
export const badMobile = 'Enter a 10-digit mobile number, or + and the country code for another country'

/** As it is dialled from anywhere. */
export const fullMobile = (mobile: string) => (mobile.startsWith('+') ? mobile : `+91 ${mobile}`)

/** Usually one guest, or none. More when a family or an office shares the number. */
export const guestsByMobile = (data: Data, mobile: string): Guest[] =>
  data.guests.filter((g) => g.mobile === cleanMobile(mobile))

/** As it is saved: no spaces at the ends, and one between the words. */
export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim()

const sameName = (a: string, b: string) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase()

/** Someone already saved: the one picked, or the same name on the same mobile, or with no name typed, whoever has the mobile. */
function knownGuest(data: Data, n: NewBooking, mobile: string): Guest | undefined {
  if (n.guestId) return data.guests.find((g) => g.id === n.guestId)
  const sharing = guestsByMobile(data, mobile)
  return n.name.trim() ? sharing.find((g) => sameName(g.name, n.name)) : sharing[0]
}

export function nextBookingId(data: Data): string {
  const numbers = data.bookings.map((b) => Number(b.id.split('-').at(-1)) || 0)
  return `${data.settings.resort.prefix}-${Math.max(1000, ...numbers) + 1}`
}

export function datesRefusal(data: Data, checkIn: ISODate, checkOut: ISODate): string | null {
  if (!checkIn || !checkOut) return 'Enter both dates'
  if (!isDate(checkIn) || !isDate(checkOut)) return 'One of the dates is not a day of the calendar. Choose the dates again'
  if (checkIn < data.settings.demoDate) return 'Check-in cannot be in the past'
  if (checkOut <= checkIn) return 'Check-out must be after check-in'
  return farRefusal(data.settings.demoDate, checkIn, checkOut, 'stay')
}

/** Why the chosen unit cannot take this stay, or null if it can. */
export function unitRefusal(data: Data, n: NewBooking): string | null {
  if (!data.units.some((u) => u.id === n.unitId)) return 'Choose a unit'
  if (n.extraBed && !takesExtraBed(data, n.unitId)) return noExtraBed(n.unitId)
  const most = roomHolds(data, n.unitId, n.extraBed)
  if (n.adults + n.children > most) return `${n.unitId} holds ${guestCount(most)} at most`
  const clash = findClash(data, n.unitId, n.checkIn, n.checkOut)
  return clash && clashReason(data, clash)
}

const priceOf = (data: Data, n: NewBooking) => {
  const type = roomTypeOf(data, n.unitId)
  const pricePerNight = n.mealPlan === 'With breakfast' ? type.withBreakfastPrice : type.roomOnlyPrice
  return {
    pricePerNight,
    discountPerNight: n.discountPercent === undefined ? n.discountPerNight : percentOf(pricePerNight, n.discountPercent),
    ...(n.discountInAll ? { discountInAll: n.discountInAll } : {}),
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
  if (!isGuestMobile(mobile)) return refuse(badMobile)
  const known = knownGuest(data, n, mobile)
  if (!known && !n.name.trim()) return refuse('Enter the guest’s name')
  const long = (known ? null : tooLong(cleanName(n.name), 100, 'the guest’s name')) ?? tooLong(n.requests?.trim() ?? '', 300, 'the requests') ?? tooLong(n.details?.notes.trim() ?? '', 300, 'the notes')
  if (long) return refuse(long)
  const checked = checkGuestDetails(n.details ?? { address: '', email: '', gstin: '' })
  if (!known && !checked.ok) return checked
  if (!Number.isInteger(n.adults) || n.adults < 1) return refuse('A booking needs at least one adult')
  if (!Number.isInteger(n.children) || n.children < 0) return refuse('Enter the number of children')
  // The clash check runs again here, whatever the screen listed as free.
  const stay = datesRefusal(data, n.checkIn, n.checkOut) ?? unitRefusal(data, n)
  if (stay) return refuse(stay)
  const price = priceOf(data, n)
  const nights = nightsBetween(n.checkIn, n.checkOut)
  const discount = discountRefusal(price.pricePerNight * nights, price.discountPerNight * nights + (price.discountInAll ?? 0), data.settings.discountLimit)
  if (discount) return refuse(discount)
  if (n.advance && previewBill(data, n).balance < 0) return refuse('The advance is more than the whole bill')

  const guest: Guest = known ?? {
    id: `g${Math.max(0, ...data.guests.map((g) => Number(g.id.slice(1)) || 0)) + 1}`,
    name: cleanName(n.name),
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
export function shareGuests(data: Data, unitIds: string[], adults: number, children: number, extraBeds: string[] = []) {
  const rooms = unitIds.map((unitId) => ({ unitId, adults: 1, children: 0, most: roomHolds(data, unitId, extraBeds.includes(unitId)) }))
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

/** The extra beds staff ticked, and any more it takes to fit everyone in, one for each room that can take it. */
export function bedsFor(data: Data, stay: Stay): string[] {
  const ticked = stay.extraBeds.filter((id) => stay.unitIds.includes(id) && takesExtraBed(data, id))
  const beds = [...ticked]
  const fits = () => shareGuests(data, stay.unitIds, stay.adults, stay.children, beds)
  for (const id of stay.unitIds) {
    if (fits()) return beds
    if (!beds.includes(id) && takesExtraBed(data, id)) beds.push(id)
  }
  return fits() ? beds : ticked
}

/** Extras go on the first room's bill. The advance settles the first room, then the next, so nothing is paid twice. */
export function splitStay(data: Data, stay: Stay): NewBooking[] {
  const shared = shareGuests(data, stay.unitIds, stay.adults, stay.children, stay.extraBeds)
  let left = stay.advance?.amount ?? 0
  // Dearer rooms take more of the discount, so none goes above the limit, and together they come to exactly the amount
  const prices = stay.unitIds.map((unitId) => priceOf(data, { ...stay, unitId, extraBed: false }).pricePerNight)
  const upTo = (rooms: number) => prices.slice(0, rooms).reduce((n, p) => n + p, 0)
  const share = (rooms: number) => Math.floor(((stay.discountInAll ?? 0) * upTo(rooms)) / upTo(prices.length))
  return stay.unitIds.map((unitId, i) => {
    const own = shared?.[i] ?? { adults: stay.adults, children: stay.children }
    const room: NewBooking = {
      ...stay,
      unitId,
      adults: own.adults,
      children: own.children,
      extraBed: stay.extraBeds.includes(unitId),
      discountInAll: share(i + 1) - share(i),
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
  const noBed = stay.extraBeds.find((id) => unitIds.includes(id) && !takesExtraBed(data, id))
  if (noBed) return noExtraBed(noBed)
  if (shareGuests(data, unitIds, adults, children, stay.extraBeds)) return null
  const most = unitIds.reduce((n, id) => n + roomHolds(data, id, stay.extraBeds.includes(id)), 0)
  return unitIds.length === 1
    ? `${unitIds[0]} holds ${guestCount(most)} at most`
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
