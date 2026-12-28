// Every business rule. No screen code and no saving here, so this file moves to the full app as it is.
//
// Functions that change something never edit the data they are given. They return either
// { ok: true, data } with a new copy to save, or { ok: false, reason } with a sentence to show.

import type {
  Attendance,
  Booking,
  BookingStatus,
  Charge,
  Correction,
  Data,
  Guest,
  Job,
  GuestId,
  IdDocument,
  IdSide,
  IdType,
  ISODate,
  Paise,
  Payment,
  PaymentMode,
  Percent,
  RepairBlock,
  Resort,
  Role,
  RoomSpec,
  RoomType,
  Settings,
  Staff,
  StockItem,
  StockMovement,
  Unit,
} from './types.ts'

export type Result = { ok: true; data: Data } | { ok: false; reason: string }

const done = (data: Data): Result => ({ ok: true, data })
const refuse = (reason: string): Result => ({ ok: false, reason })

// ---------- Dates, money and ids ----------

const DAY = 86_400_000

export const addDays = (date: ISODate, days: number): ISODate =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

export const nightsBetween = (from: ISODate, to: ISODate) => (Date.parse(to) - Date.parse(from)) / DAY

const isDate = (date: ISODate) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))

/** '2026-12-23' becomes '23 Dec'. */
export const shortDate = (date: ISODate) =>
  new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** 2076800 becomes '₹20,768'. Paise are shown only when there are some. */
export function money(amount: Paise): string {
  const digits = amount % 100 === 0 ? 0 : 2
  const text = (Math.abs(amount) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `${amount < 0 ? '-' : ''}₹${text}`
}

const small =
  ' one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')

function words(n: number): string {
  if (n < 20) return small[n]
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? `-${small[n % 10]}` : '')
  // The Indian way of counting: hundred, thousand, lakh, crore
  const [size, name] = n < 1000 ? [100, 'hundred'] : n < 100_000 ? [1000, 'thousand'] : n < 10_000_000 ? [100_000, 'lakh'] : [10_000_000, 'crore']
  return [words(Math.floor(n / Number(size))), name, words(n % Number(size))].filter(Boolean).join(' ')
}

/** 2076800 becomes 'Rupees twenty thousand seven hundred sixty-eight only'. For totals, which are whole rupees. */
export const amountInWords = (amount: Paise) => `Rupees ${words(Math.round(Math.abs(amount) / 100)) || 'zero'} only`

/** What was typed for an amount, with the commas an Indian amount has: '150000' becomes '1,50,000'. */
export function withCommas(typed: string): string {
  const [whole, ...rest] = typed.replace(/[^\d.]/g, '').split('.')
  const digits = whole.replace(/^0+(?=\d)/, '')
  const grouped = digits.length > 3 ? `${digits.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ',')},${digits.slice(-3)}` : digits
  return rest.length ? `${grouped}.${rest.join('').slice(0, 2)}` : grouped
}

/** 100050 becomes 'One thousand rupees and fifty paise', to check an amount while typing it. */
export function rupeesInWords(amount: Paise): string {
  const [rupees, paise] = [Math.floor(amount / 100), amount % 100]
  const text = [
    (rupees || !paise) && `${words(rupees) || 'zero'} ${rupees === 1 ? 'rupee' : 'rupees'}`,
    paise && `${words(paise)} paise`,
  ].filter(Boolean).join(' and ')
  return text[0].toUpperCase() + text.slice(1)
}

/** '13:00' becomes '1 PM', and '10:30' becomes '10:30 AM'. */
export function clockTime(time: string): string {
  const [hours, minutes] = time.split(':')
  return `${Number(hours) % 12 || 12}${minutes === '00' ? '' : `:${minutes}`} ${Number(hours) < 12 ? 'AM' : 'PM'}`
}

/** Reads rupees typed by staff. Returns null for anything that is not a plain amount. */
export function parseRupees(text: string): Paise | null {
  const clean = text.replaceAll(',', '').trim()
  return /^\d{1,9}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null
}

const isPositive = (n: number) => Number.isSafeInteger(n) && n > 0
const isPercent = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100
const isMobile = (mobile: string) => /^\d{10}$/.test(mobile)

export function newId(prefix: string, existing: { id: string }[]): string {
  const used = new Set(existing.map((x) => x.id))
  let n = existing.length + 1
  while (used.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

// ---------- Permissions ----------

export type OwnerArea = 'revenue' | 'approve refunds' | 'approve corrections' | 'manage stock' | 'staff' | 'settings'

/** Bookings, check-in, check-out, payments, rooms and guests are open to both, so they are not listed. */
export const can = (role: Role, _area: OwnerArea) => role === 'Owner'

const ownerOnly = (what: string) => refuse(`Only the owner can ${what}`)

// ---------- Availability ----------

export type Clash = { kind: 'booking'; booking: Booking } | { kind: 'repair'; block: RepairBlock }

/** A check-out and a check-in on the same day do not overlap. */
const overlaps = (a: { from: ISODate; to: ISODate }, from: ISODate, to: ISODate) => from < a.to && to > a.from

const isActive = (b: Booking) => b.status === 'Confirmed' || b.status === 'Checked-in'

/** The day the unit is free again. A guest who should have left but has not still holds it tonight. */
export const heldUntil = (data: Data, b: Booking): ISODate =>
  b.status === 'Checked-in' && b.checkOut < data.settings.demoDate ? addDays(data.settings.demoDate, 1) : b.checkOut

export function findClash(
  data: Data,
  unitId: string,
  from: ISODate,
  to: ISODate,
  ignoreBookingId?: string,
): Clash | null {
  const booking = data.bookings.find(
    (b) =>
      b.unitId === unitId &&
      b.id !== ignoreBookingId &&
      isActive(b) &&
      overlaps({ from: b.checkIn, to: heldUntil(data, b) }, from, to),
  )
  if (booking) return { kind: 'booking', booking }
  const block = data.repairBlocks.find((r) => r.unitId === unitId && overlaps(r, from, to))
  return block ? { kind: 'repair', block } : null
}

export function clashReason(data: Data, clash: Clash): string {
  if (clash.kind === 'repair') {
    const { unitId, from, to, reason } = clash.block
    return `${unitId} is blocked for repair (${reason}) from ${shortDate(from)} to ${shortDate(to)}`
  }
  const { id, unitId, guestId, checkIn, checkOut } = clash.booking
  if (heldUntil(data, clash.booking) !== checkOut)
    return `${unitId} is still occupied by ${guestName(data, guestId)} (${id}), who was due out on ${shortDate(checkOut)}`
  return `${unitId} is taken by ${guestName(data, guestId)} (${id}) from ${shortDate(checkIn)} to ${shortDate(checkOut)}`
}

/** Units with no clash that hold this many guests, adults and children together. */
export function freeUnits(
  data: Data,
  from: ISODate,
  to: ISODate,
  guests: number,
  ignoreBookingId?: string,
  extraBed = false,
): Unit[] {
  if (!(from < to)) return []
  return data.units.filter(
    (u) =>
      roomHolds(data, u.id, extraBed) >= guests &&
      (!extraBed || takesExtraBed(data, u.id)) &&
      !findClash(data, u.id, from, to, ignoreBookingId),
  )
}

/** Only the rooms the owner marked. Until any room is marked, every room can. */
export function takesExtraBed(data: Data, unitId: string): boolean {
  const ids = data.roomSpecs.filter((s) => s.extraBed).map((s) => s.id)
  const marked = data.units.filter((u) => u.specIds.some((id) => ids.includes(id)))
  return !marked.length || marked.some((u) => u.id === unitId)
}

/** An extra bed is for one more guest. */
export const roomHolds = (data: Data, unitId: string, extraBed: boolean) =>
  roomTypeOf(data, unitId).maxGuests + (extraBed ? 1 : 0)

export const noExtraBed = (unitId: string) => `An extra bed does not fit in ${unitId}`

// ---------- Looking things up ----------

export const guestName = (data: Data, guestId: string) =>
  data.guests.find((g) => g.id === guestId)?.name ?? 'Unknown guest'

export function roomTypeOf(data: Data, unitId: string): RoomType {
  const unit = data.units.find((u) => u.id === unitId)
  const type = data.roomTypes.find((t) => t.id === unit?.roomTypeId)
  if (!type) throw new Error(`Unit ${unitId} has no room type`)
  return type
}

function bookingOf(data: Data, bookingId: string): Booking {
  const booking = data.bookings.find((b) => b.id === bookingId)
  if (!booking) throw new Error(`No booking ${bookingId}`)
  return booking
}

const withBooking = (data: Data, booking: Booking): Data => ({
  ...data,
  bookings: data.bookings.map((b) => (b.id === booking.id ? booking : b)),
})

/** Clean or dirty, and in either case no longer being cleaned. */
const withClean = (data: Data, unitId: string, clean: boolean): Data => ({
  ...data,
  units: data.units.map((u) => (u.id === unitId ? { id: u.id, roomTypeId: u.roomTypeId, clean, specIds: u.specIds } : u)),
})

// ---------- Rooms ----------

export type RoomState = 'Clean' | 'Occupied' | 'Dirty' | 'Cleaning' | 'Out of order'

export const occupant = (data: Data, unitId: string) =>
  data.bookings.find((b) => b.unitId === unitId && b.status === 'Checked-in')

export const repairToday = (data: Data, unitId: string) =>
  data.repairBlocks.find(
    (r) => r.unitId === unitId && r.from <= data.settings.demoDate && r.to > data.settings.demoDate,
  )

export function roomState(data: Data, unitId: string): RoomState {
  if (occupant(data, unitId)) return 'Occupied'
  if (repairToday(data, unitId)) return 'Out of order'
  const unit = data.units.find((u) => u.id === unitId)
  return unit?.clean ? 'Clean' : unit?.cleaning ? 'Cleaning' : 'Dirty'
}

/** Like RoomState, but a clean room is split by whether a guest is still to come for tonight. */
export type RoomStatus = 'Available' | 'Booked' | Exclude<RoomState, 'Clean'>
export const roomStatuses: RoomStatus[] = ['Available', 'Booked', 'Occupied', 'Dirty', 'Cleaning', 'Out of order']

/** The guest expected in this room tonight who has not arrived yet. */
export const expectedTonight = (data: Data, unitId: string) =>
  data.bookings.find(
    (b) =>
      b.unitId === unitId &&
      b.status === 'Confirmed' &&
      b.checkIn <= data.settings.demoDate &&
      b.checkOut > data.settings.demoDate,
  )

/**
 * For counting and filtering. A room waiting for tonight's guest counts as Booked even while it is dirty or
 * the last guest is still in it, so Booked always matches the arrivals.
 */
export const hasStatus = (data: Data, unitId: string, status: RoomStatus) =>
  roomStatus(data, unitId) === status || (status === 'Booked' && !!expectedTonight(data, unitId))

/** The room's one main status, which sets its colour. */
export function roomStatus(data: Data, unitId: string): RoomStatus {
  const state = roomState(data, unitId)
  if (state !== 'Clean') return state
  return expectedTonight(data, unitId) ? 'Booked' : 'Available'
}

/** What a room is like for these dates. Dirty and Cleaning matter only to someone arriving today. */
export function statusForStay(data: Data, unitId: string, from: ISODate, to: ISODate): RoomStatus {
  const clash = findClash(data, unitId, from, to)
  if (clash?.kind === 'repair') return 'Out of order'
  if (clash) return clash.booking.status === 'Checked-in' ? 'Occupied' : 'Booked'
  const state = roomState(data, unitId)
  return from <= data.settings.demoDate && (state === 'Dirty' || state === 'Cleaning') ? state : 'Available'
}

/** The names of a room's specifications, in the order of the owner's list. */
export function specsOf(data: Data, unitId: string): string[] {
  const ids = data.units.find((u) => u.id === unitId)?.specIds ?? []
  return data.roomSpecs.filter((s) => ids.includes(s.id)).map((s) => s.name)
}
/** Why a guest cannot be put in this unit right now, or null if they can. */
export function roomRefusal(data: Data, unitId: string): string | null {
  switch (roomState(data, unitId)) {
    case 'Clean':
      return null
    case 'Dirty':
      return `${unitId} is dirty. Mark it clean or swap the unit`
    case 'Cleaning':
      return `${unitId} is being cleaned. Mark it clean when it is ready, or swap the unit`
    case 'Out of order':
      return `${unitId} is out of order. Swap the unit`
    case 'Occupied': {
      const { guestId, checkOut } = occupant(data, unitId)!
      const late = checkOut < data.settings.demoDate
      return `${unitId} is still occupied by ${guestName(data, guestId)}${late ? ', who was due out on' : ' until'} ${shortDate(checkOut)}`
    }
  }
}

export function markRoom(data: Data, unitId: string, clean: boolean, at = new Date().toISOString()): Result {
  if (occupant(data, unitId)) return refuse(`${unitId} is occupied, so it cannot be marked clean or dirty`)
  // Clean means the job is over. Dirty again means it has to be started again
  return done(changeJob(withClean(data, unitId, clean), unitId, 'Cleaning', (job) => (clean ? { ...job, finished: at } : { ...job, started: undefined })))
}

export function startCleaning(data: Data, unitId: string, at = new Date().toISOString()): Result {
  if (roomState(data, unitId) !== 'Dirty') return refuse(`${unitId} is not waiting to be cleaned`)
  const cleaning: Data = { ...data, units: data.units.map((u) => (u.id === unitId ? { ...u, cleaning: true } : u)) }
  return done(changeJob(cleaning, unitId, 'Cleaning', (job) => ({ ...job, started: at })))
}

export function blockForRepair(data: Data, unitId: string, from: ISODate, to: ISODate, reason: string): Result {
  if (!isDate(from) || !isDate(to)) return refuse('Enter both dates')
  if (from < data.settings.demoDate) return refuse('A repair cannot start in the past')
  if (to <= from) return refuse('The day it is ready must be after the start date')
  if (!reason.trim()) return refuse('Enter the reason for the repair')
  if (from === data.settings.demoDate && occupant(data, unitId)) return refuse(roomRefusal(data, unitId)!)
  const clash = findClash(data, unitId, from, to)
  if (clash) return refuse(clashReason(data, clash))
  const block = { id: newId('r', data.repairBlocks), unitId, from, to, reason: reason.trim() }
  return done({ ...data, repairBlocks: [...data.repairBlocks, block] })
}

/** Frees the unit from today. A block that has not started is removed completely. */
export function endRepair(data: Data, blockId: string, at = new Date().toISOString()): Result {
  const today = data.settings.demoDate
  const block = data.repairBlocks.find((r) => r.id === blockId)
  const left = block ? changeJob(data, block.unitId, 'Repair', (job) => ({ ...job, finished: at })) : data
  return done({
    ...left,
    repairBlocks: data.repairBlocks.flatMap((r) => {
      if (r.id !== blockId) return [r]
      // One that is past its date already gave the room back then
      return r.from < today ? [{ ...r, to: r.to < today ? r.to : today, done: true as const }] : []
    }),
  })
}

/** A new ready date, for a repair going on or one that is past its date and not finished. */
export function moveRepair(data: Data, blockId: string, to: ISODate): Result {
  const today = data.settings.demoDate
  const block = data.repairBlocks.find((r) => r.id === blockId)
  if (!block || block.done) return refuse('This repair is already finished')
  if (!isDate(to)) return refuse('Enter the date')
  if (to <= today) return refuse('The day it is ready must be after today')
  if (block.to <= today && occupant(data, block.unitId)) return refuse(roomRefusal(data, block.unitId)!)
  const clash = to > block.to ? findClash(data, block.unitId, block.to, to) : null
  if (clash) return refuse(clashReason(data, clash))
  return done({ ...data, repairBlocks: data.repairBlocks.map((r) => (r.id === blockId ? { ...r, to } : r)) })
}

/** Past the ready date with nobody saying it is finished. A guest who has stayed since then shows that it was. */
export const overdueRepairs = (data: Data): RepairBlock[] =>
  data.repairBlocks.filter(
    (r) =>
      !r.done && r.to <= data.settings.demoDate && r.to >= addDays(data.settings.demoDate, -30) &&
      !repairToday(data, r.unitId) &&
      !data.bookings.some((b) => b.unitId === r.unitId && b.checkIn >= r.to && (b.status === 'Checked-in' || b.status === 'Checked-out')),
  )

// ---------- Who cleans and who repairs ----------

export const openJob = (data: Data, unitId: string, kind: Job['kind']): Job | undefined => data.jobs.find((j) => j.unitId === unitId && j.kind === kind && !j.finished)

const changeJob = (data: Data, unitId: string, kind: Job['kind'], change: (job: Job) => Job): Data => {
  const job = openJob(data, unitId, kind)
  return job ? { ...data, jobs: data.jobs.map((j) => (j === job ? change(j) : j)) } : data
}

/** The work a room needs now, if any. */
export function workOf(data: Data, unitId: string): Job['kind'] | null {
  const state = roomState(data, unitId)
  return state === 'Dirty' || state === 'Cleaning' ? 'Cleaning' : state === 'Out of order' || overdueRepairs(data).some((r) => r.unitId === unitId) ? 'Repair' : null
}

/** Gives the room's work to somebody. If it was someone else's, the new person starts it again. */
export function giveJob(data: Data, unitId: string, staffId: string, at = new Date().toISOString()): Result {
  const kind = workOf(data, unitId)
  if (!kind) return refuse(`${unitId} does not need cleaning or repair`)
  if (!data.staff.find((s) => s.id === staffId)?.active) return refuse('This person is not active')
  const job = openJob(data, unitId, kind)
  if (job?.staffId === staffId) return done(data)
  // Being cleaned by somebody else is over too
  const units = kind === 'Cleaning' && job?.started ? withClean(data, unitId, false).units : data.units
  if (job) return done({ ...data, units, jobs: data.jobs.map((j) => (j === job ? { id: j.id, kind, unitId, staffId, given: at } : j)) })
  // Already being cleaned when somebody says by whom
  const started = kind === 'Cleaning' && roomState(data, unitId) === 'Cleaning' ? { started: at } : {}
  return done({ ...data, jobs: [...data.jobs, { id: newId('j', data.jobs), kind, unitId, staffId, given: at, ...started }] })
}

export function startJob(data: Data, unitId: string, at = new Date().toISOString()): Result {
  const kind = workOf(data, unitId)
  if (kind === 'Cleaning') return startCleaning(data, unitId, at)
  const job = openJob(data, unitId, 'Repair')
  if (!kind || !job) return refuse('Choose who does it first')
  if (job.started) return refuse('This work has already started')
  return done(changeJob(data, unitId, 'Repair', (j) => ({ ...j, started: at })))
}

/** Nobody does it after all. */
export function dropJob(data: Data, unitId: string): Result {
  const kind = workOf(data, unitId)
  const job = kind && openJob(data, unitId, kind)
  if (!job) return done(data)
  const units = kind === 'Cleaning' && job.started ? withClean(data, unitId, false).units : data.units
  return done({ ...data, units, jobs: data.jobs.filter((j) => j !== job) })
}

// ---------- Bill ----------

/** Both are for the whole stay. */
export function discountRefusal(price: Paise, discount: Paise, limit: Percent): string | null {
  if (!Number.isSafeInteger(discount) || discount < 0) return 'Enter a discount of zero or more'
  return discount * 100 > price * limit ? `The most discount you can give is ${money(Math.floor((price * limit) / 100))} (${limit}% of the room price)` : null
}

/** Paise off, or NaN for a percentage that is not a number. */
export const percentOf = (price: Paise, percent: number): Paise => Math.round((price * percent) / 100)

/** '10', '7.5' or '10%'. Null for anything else, or above 100. */
export function parsePercent(text: string): number | null {
  const plain = text.trim().replace(/\s*%$/, '')
  return /^\d{1,3}(\.\d{1,2})?$/.test(plain) && Number(plain) <= 100 ? Number(plain) : null
}

type Discounted = Pick<Booking, 'checkIn' | 'checkOut' | 'pricePerNight' | 'discountPerNight' | 'discountInAll'>

/** For the whole stay. */
export const discountOf = (b: Discounted): Paise => b.discountPerNight * nightsBetween(b.checkIn, b.checkOut) + (b.discountInAll ?? 0)

/** The percentage a discount was given as, or undefined when it was an amount. */
export const discountPercent = (b: Discounted): number | undefined =>
  b.discountPerNight > 0 && !b.discountInAll && (b.discountPerNight * 10000) % b.pricePerNight === 0 ? (b.discountPerNight * 100) / b.pricePerNight : undefined

export type DiscountKind = 'Amount' | 'Percentage'
/** As it is typed. */
export type Discount = { discountIn: DiscountKind; discount: string }

/** The discount of a saved booking, ready to be changed. */
export function givenAs(b: Discounted): Discount {
  const percent = discountPercent(b)
  if (percent !== undefined) return { discountIn: 'Percentage', discount: String(percent) }
  return { discountIn: 'Amount', discount: discountOf(b) ? String(discountOf(b) / 100) : '' }
}

/** The rate depends on the price per night after discount, including any extra bed. */
export const roomGstRate = (perNight: Paise, s: Settings): Percent =>
  perNight <= s.roomGstLimit ? s.roomGstLow : s.roomGstHigh

/** Half the GST, in whole paise. CGST and SGST are always equal, so work out one and double it. */
const halfGst = (amount: Paise, rate: Percent): Paise => Math.round((amount * rate) / 200)

export type Bill = {
  nights: number
  /** Price for all nights, before discount. */
  room: Paise
  discount: Paise
  extraBed: Paise
  roomGstRate: Percent
  roomGst: Paise
  extras: { id: string; date: ISODate; description: string; amount: Paise; gstRate: Percent; gst: Paise }[]
  cgst: Paise
  sgst: Paise
  /** Added to reach a whole rupee. Can be negative. */
  rounding: Paise
  total: Paise
  received: Paise
  refunded: Paise
  /** Refunds waiting for the owner. They do not change the balance yet. */
  refundsWaiting: Paise
  /** Above zero, the guest owes it. Below zero, the resort does. */
  balance: Paise
}

type StayPrice = Pick<
  Booking,
  'checkIn' | 'checkOut' | 'pricePerNight' | 'discountPerNight' | 'discountInAll' | 'extraBedPerNight' | 'status'
>

/** False once the owner has taken a wrong charge or payment off. */
export const counts = (entry: { correction?: Correction }) => entry.correction?.state !== 'Approved'

/** Works for a booking that is not saved yet too, so New booking can show the price live. */
export function calculateBill(stay: StayPrice, allCharges: Charge[], allPayments: Payment[], s: Settings): Bill {
  const charges = allCharges.filter(counts)
  const payments = allPayments.filter(counts)
  // A stay that never happened has no room charge, only a cancellation charge if one was kept.
  const stayed = stay.status !== 'Cancelled' && stay.status !== 'No-show'
  const nights = stayed ? nightsBetween(stay.checkIn, stay.checkOut) : 0

  const discount = nights ? discountOf(stay) : 0
  const taxable = (stay.pricePerNight + stay.extraBedPerNight) * nights - discount
  const rate = roomGstRate(nights ? taxable / nights : stay.pricePerNight - stay.discountPerNight + stay.extraBedPerNight, s)
  const roomHalf = halfGst(taxable, rate)

  const extras = charges.map(({ id, date, description, amount, gstRate }) => ({
    id,
    date,
    description,
    amount,
    gstRate,
    gst: halfGst(amount, gstRate) * 2,
  }))

  const half = extras.reduce((n, e) => n + e.gst / 2, roomHalf)
  const exact = taxable + extras.reduce((n, e) => n + e.amount, 0) + half * 2
  const total = Math.round(exact / 100) * 100

  const add = (match: (p: Payment) => boolean) => payments.filter(match).reduce((n, p) => n + p.amount, 0)
  const received = add((p) => p.kind === 'Received')
  const refunded = add((p) => p.kind === 'Refunded' && p.approval === 'Approved')

  return {
    nights,
    room: stay.pricePerNight * nights,
    discount,
    extraBed: stay.extraBedPerNight * nights,
    roomGstRate: rate,
    roomGst: roomHalf * 2,
    extras,
    cgst: half,
    sgst: half,
    rounding: total - exact,
    total,
    received,
    refunded,
    refundsWaiting: add((p) => p.kind === 'Refunded' && p.approval === 'Requested'),
    balance: total - received + refunded,
  }
}

export const billFor = (data: Data, booking: Booking): Bill =>
  calculateBill(
    booking,
    data.charges.filter((c) => c.bookingId === booking.id),
    data.payments.filter((p) => p.bookingId === booking.id),
    { ...data.settings, ...booking.closed?.gst },
  )

// ---------- Invoice numbers ----------

/** April to March: '2026-12-25' is in '26-27'. */
export function financialYear(date: ISODate): string {
  const start = Number(date.slice(2, 4)) - (date.slice(5, 7) < '04' ? 1 : 0)
  return [start, start + 1].map((y) => String((y + 100) % 100).padStart(2, '0')).join('-')
}

/** The highest number given in each financial year, including those of bookings that were cleared since. */
export function invoicesUsed(data: Data): Record<string, number> {
  const used = { ...data.settings.invoicesUsed }
  for (const b of data.bookings) {
    const [, year, number] = b.closed?.invoiceNo?.split('/') ?? []
    if (Number(number)) used[year] = Math.max(used[year] ?? 0, Number(number))
  }
  return used
}

/** One unbroken series for each financial year, such as SR/26-27/0042. At most 16 characters, as GST asks. */
export function nextInvoiceNo(data: Data, date: ISODate): string {
  const year = financialYear(date)
  return `${data.settings.resort.prefix}/${year}/${String((invoicesUsed(data)[year] ?? 0) + 1).padStart(4, '0')}`
}

/** The made-up guests the app starts with. Their invoices were never given to anyone. */
const isPractice = (data: Data) => data.payments.some((p) => p.reference.startsWith('DEMO'))

/** For a backup put back over newer records: numbers given since the backup was made are not given again. */
export function keepInvoiceNumbers(next: Data, present: Data): Data {
  if (isPractice(present)) return next
  const used = invoicesUsed(next)
  for (const [year, number] of Object.entries(invoicesUsed(present))) used[year] = Math.max(used[year] ?? 0, number)
  return { ...next, settings: { ...next.settings, invoicesUsed: used } }
}

/** Fixes the date, GST rates and invoice number of these bookings for good. They share one invoice. */
function close(data: Data, bookingIds: string[], date = data.settings.demoDate): Data {
  const { roomGstLow, roomGstHigh, roomGstLimit } = data.settings
  const invoiceNo = nextInvoiceNo(data, date)
  return {
    ...data,
    bookings: data.bookings.map((b) => {
      if (!bookingIds.includes(b.id)) return b
      const closed = { date, gst: { roomGstLow, roomGstHigh, roomGstLimit } }
      return { ...b, closed: billFor(data, b).total > 0 ? { ...closed, invoiceNo } : closed }
    }),
  }
}

/** For bookings that ended before invoices had their own numbers. Numbered in the order they ended. */
export function closeOldBookings(data: Data): Data {
  const endOf = (b: Booking) =>
    b.status === 'Checked-out'
      ? b.checkOut
      : (data.charges.find((c) => c.bookingId === b.id)?.date ??
        (b.checkIn < data.settings.demoDate ? b.checkIn : data.settings.demoDate))
  return data.bookings
    .filter((b) => !isActive(b) && !b.closed)
    .map((b) => ({ id: b.id, date: endOf(b) }))
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .reduce((next, { id, date }) => close(next, [id], date), data)
}

/** The name for one or more rooms on one paper. Rooms invoiced apart already have their invoices, so this is only a summary. */
export function printTitle(bookings: Booking[]): string {
  const [first, ...rest] = bookings
  if (rest.every((b) => b.closed?.invoiceNo === first.closed?.invoiceNo && b.status === first.status)) return invoiceTitle(first)
  return 'Combined bill'
}

/** 'SR-1001', or 'SR-1001 to SR-1004' for a group. */
export const numbersOf = (bookings: Booking[]) =>
  bookings.length === 1 ? bookings[0].id : `${bookings[0].id} to ${bookings.at(-1)!.id}`

/** At the bottom of every page, printed or in the PDF. */
export function pageFooter(data: Data, bookings: Booking[]): string {
  const title = printTitle(bookings)
  return `${data.settings.resortName}  |  ${title} ${(title === 'Tax Invoice' && bookings[0].closed?.invoiceNo) || numbersOf(bookings)}`
}

/** The rooms printed together: all that share this booking's invoice, or just this one. */
export const invoiceRooms = (data: Data, booking: Booking): Booking[] =>
  booking.closed?.invoiceNo ? data.bookings.filter((b) => b.closed?.invoiceNo === booking.closed?.invoiceNo) : [booking]

/** Extras can be added any time during the stay, or in advance. */
export function addCharge(
  data: Data,
  bookingId: string,
  charge: { description: string; amount: Paise; gstRate: Percent },
): Result {
  const booking = bookingOf(data, bookingId)
  if (!isActive(booking)) return refuse(`${booking.id} is ${booking.status}, so charges cannot be added`)
  if (!charge.description.trim()) return refuse('Enter what the charge is for')
  if (!isPositive(charge.amount)) return refuse('Enter an amount above zero')
  if (!isPercent(charge.gstRate)) return refuse('Enter a GST rate from 0 to 100')
  const saved: Charge = {
    id: newId('c', data.charges),
    bookingId,
    date: data.settings.demoDate,
    description: charge.description.trim(),
    amount: charge.amount,
    gstRate: charge.gstRate,
  }
  return done({ ...data, charges: [...data.charges, saved] })
}

export type NewPayment = { amount: Paise; mode: PaymentMode; reference: string }

export const addPayment = (data: Data, bookingId: string, payment: NewPayment): Result =>
  payRooms(data, [bookingId], payment)

/** One payment for one or more rooms. It settles the first room, then the next. Never more than is due. */
export function payRooms(data: Data, bookingIds: string[], payment: NewPayment): Result {
  const bookings = bookingIds.map((id) => bookingOf(data, id))
  const closed = bookings.find((b) => !isActive(b))
  if (closed) return refuse(`${closed.id} is ${closed.status}, so payments cannot be added`)
  if (!isPositive(payment.amount)) return refuse('Enter an amount above zero')
  const dues = bookings.map((b) => ({ id: b.id, due: Math.max(0, billFor(data, b).balance) }))
  const total = dues.reduce((n, d) => n + d.due, 0)
  if (payment.amount > total) return refuse(total ? `Only ${money(total)} is due` : 'Nothing is due, so no payment can be added')
  let left = payment.amount
  let next = data
  for (const { id, due } of dues) {
    const amount = Math.min(left, due)
    left -= amount
    if (amount) next = withPayment(next, id, { ...payment, amount }, { kind: 'Received' })
  }
  return done(next)
}

type PaymentKind = { kind: 'Received' } | { kind: 'Refunded'; approval: 'Requested' | 'Approved' | 'Rejected' }

const withPayment = (data: Data, bookingId: string, p: NewPayment, kind: PaymentKind): Data => ({
  ...data,
  payments: [
    ...data.payments,
    {
      id: newId('p', data.payments),
      bookingId,
      date: data.settings.demoDate,
      amount: p.amount,
      mode: p.mode,
      reference: p.reference.trim(),
      ...kind,
    },
  ],
})

/** The owner's own refund needs no second approval. The receptionist's waits for the owner. */
const refundKind = (role: Role): PaymentKind => ({
  kind: 'Refunded',
  approval: can(role, 'approve refunds') ? 'Approved' : 'Requested',
})

/** What the printed bill is called. Its invoice number is given at check-out, so until then it shows only the booking number. */
export function invoiceTitle(booking: Booking): string {
  if (booking.closed) return booking.closed.invoiceNo ? 'Tax Invoice' : 'Booking closed'
  return booking.status === 'Confirmed' ? 'Reservation confirmation' : 'Tax Invoice'
}

/** The resort's GST number, used until the owner saves a different one in Settings. */
export const resortGstin = (settings: Settings) => settings.gstin ?? '27AAJPA2111R2ZQ'

const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const isGstin = (gstin: string) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)
const cleanGstin = (text: string) => text.replace(/\s/g, '').toUpperCase()
const badGstin = 'A GSTIN has 15 letters and numbers. Check it, or leave it blank'

export type GuestDetails = { address: string; email: string; gstin: string }

/** Tidies what staff typed. All optional, so a blank one is simply missing. */
export function checkGuestDetails(
  details: GuestDetails,
): { ok: true; details: Pick<Guest, keyof GuestDetails> } | { ok: false; reason: string } {
  const address = details.address.replace(/\s+/g, ' ').trim()
  const email = details.email.trim()
  const gstin = cleanGstin(details.gstin)
  if (email && !isEmail(email))
    return { ok: false, reason: 'Enter a full email address, or leave it blank' }
  if (gstin && !isGstin(gstin)) return { ok: false, reason: badGstin }
  return { ok: true, details: { address: address || undefined, email: email || undefined, gstin: gstin || undefined } }
}

/** They belong to the guest, so they show on all their invoices. */
export function saveInvoiceDetails(data: Data, guestId: string, typed: GuestDetails): Result {
  const checked = checkGuestDetails(typed)
  if (!checked.ok) return checked
  return done({ ...data, guests: data.guests.map((g) => (g.id === guestId ? { ...g, ...checked.details } : g)) })
}

/** What is still owed to the guest and not already waiting for approval. */
export const refundDue = (bill: Bill): Paise => Math.max(0, -bill.balance - bill.refundsWaiting)

export function requestRefund(data: Data, bookingId: string, refund: NewPayment, role: Role): Result {
  const due = refundDue(billFor(data, bookingOf(data, bookingId)))
  if (!isPositive(refund.amount)) return refuse('Enter an amount above zero')
  if (refund.amount > due) return refuse(due ? `Only ${money(due)} can be returned` : 'There is nothing to return')
  return done(withPayment(data, bookingId, refund, refundKind(role)))
}

export function decideRefund(data: Data, paymentId: string, approve: boolean, role: Role): Result {
  if (!can(role, 'approve refunds')) return ownerOnly('approve a refund')
  const refund = data.payments.find((p) => p.id === paymentId)
  if (refund?.kind !== 'Refunded' || refund.approval !== 'Requested') return refuse('This refund is not waiting for approval')
  // An extra charge or a longer stay may have used up the money since it was requested.
  if (approve && refund.amount > -billFor(data, bookingOf(data, refund.bookingId)).balance)
    return refuse('The guest is no longer owed this much. Reject it and ask for a new request')
  // Money leaves the desk on the day it is approved, so date it then.
  const decided: Payment = {
    ...refund,
    date: approve ? data.settings.demoDate : refund.date,
    approval: approve ? 'Approved' : 'Rejected',
  }
  return done({ ...data, payments: data.payments.map((p) => (p.id === paymentId ? decided : p)) })
}

// ---------- Wrong charges and payments ----------

/** One line on a bill that staff can say is wrong. */
export type Entry = { kind: 'charges' | 'payments'; id: string }

const entryOf = (data: Data, { kind, id }: Entry): Charge | Payment | undefined => data[kind].find((x) => x.id === id)

function withCorrection(data: Data, { kind, id }: Entry, correction: Correction): Data {
  const mark = <T extends Charge | Payment>(list: T[]) => list.map((x) => (x.id === id ? { ...x, correction } : x))
  return kind === 'charges' ? { ...data, charges: mark(data.charges) } : { ...data, payments: mark(data.payments) }
}

/** Why this line cannot be corrected, or null if it can. */
export function correctionRefusal(data: Data, entry: Entry): string | null {
  const found = entryOf(data, entry)
  if (!found) return 'This entry is no longer there'
  const booking = bookingOf(data, found.bookingId)
  if (!isActive(booking)) return `${booking.id} is ${booking.status}, so its bill cannot be changed`
  if (!counts(found)) return 'This entry is already cancelled'
  if (found.correction?.state === 'Requested') return 'This correction is already waiting for the owner'
  if ('kind' in found && found.kind === 'Refunded' && found.approval !== 'Approved') return 'This refund was not paid out, so there is nothing to correct'
  return null
}

/** Takes a wrong charge or payment off the bill. The owner's own correction counts at once; the receptionist's waits. */
export function correctEntry(data: Data, entry: Entry, reason: string, role: Role): Result {
  const refusal = correctionRefusal(data, entry)
  if (refusal) return refuse(refusal)
  if (!reason.trim()) return refuse('Enter what was wrong')
  return done(withCorrection(data, entry, { state: can(role, 'approve corrections') ? 'Approved' : 'Requested', reason: reason.trim() }))
}

export function decideCorrection(data: Data, entry: Entry, approve: boolean, role: Role): Result {
  if (!can(role, 'approve corrections')) return ownerOnly('approve a correction')
  const found = entryOf(data, entry)
  if (found?.correction?.state !== 'Requested') return refuse('This correction is not waiting for approval')
  return done(withCorrection(data, entry, { ...found.correction, state: approve ? 'Approved' : 'Rejected' }))
}

export type WaitingCorrection = Entry & { bookingId: string; what: string; amount: Paise; reason: string }

/** Corrections the owner has not decided yet, for every booking or just one. */
export function correctionsWaiting(data: Data, bookingId?: string): WaitingCorrection[] {
  const waiting = <T extends Charge | Payment>(kind: Entry['kind'], list: T[], what: (x: T) => string) =>
    list
      .filter((x) => x.correction?.state === 'Requested' && (!bookingId || x.bookingId === bookingId))
      .map((x) => ({ kind, id: x.id, bookingId: x.bookingId, what: what(x), amount: x.amount, reason: x.correction!.reason }))
  return [
    ...waiting('charges', data.charges, (c) => c.description),
    ...waiting('payments', data.payments, (p) => `${p.kind === 'Received' ? 'Payment' : 'Refund'} by ${p.mode}`),
  ]
}

// ---------- Booking statuses ----------

const nextStatuses: Record<BookingStatus, BookingStatus[]> = {
  Confirmed: ['Checked-in', 'Cancelled', 'No-show'],
  'Checked-in': ['Checked-out'],
  'Checked-out': [],
  Cancelled: [],
  'No-show': [],
}

export const statusRefusal = (from: BookingStatus, to: BookingStatus): string | null =>
  nextStatuses[from].includes(to) ? null : `A ${from} booking cannot become ${to}`

/** Change dates or move unit. The price per night stays as agreed when booked. */
export function changeStay(
  data: Data,
  bookingId: string,
  change: Partial<Pick<Booking, 'unitId' | 'checkIn' | 'checkOut'>>,
): Result {
  const booking = bookingOf(data, bookingId)
  const next = { ...booking, ...change }
  const today = data.settings.demoDate
  if (!isActive(booking)) return refuse(`${booking.id} is ${booking.status}, so it cannot be changed`)
  if (!isDate(next.checkIn) || !isDate(next.checkOut)) return refuse('Enter both dates')
  if (next.checkOut <= next.checkIn) return refuse('Check-out must be after check-in')
  if (next.checkIn !== booking.checkIn) {
    if (booking.status === 'Checked-in') return refuse('The guest has already checked in, so check-in cannot change')
    if (next.checkIn < today) return refuse('Check-in cannot be in the past')
  }
  if (next.checkOut !== booking.checkOut && next.checkOut < today) return refuse('Check-out cannot be in the past')
  const bed = next.extraBedPerNight > 0
  if (bed && next.unitId !== booking.unitId && !takesExtraBed(data, next.unitId)) return refuse(noExtraBed(next.unitId))
  const most = roomHolds(data, next.unitId, bed)
  if (next.adults + next.children > most)
    return refuse(`${next.unitId} holds ${most} guests; this booking has ${next.adults + next.children}`)
  // Nights already spent in the house cannot clash with anything, only the ones still to come.
  const from = booking.status === 'Checked-in' && next.checkIn < today ? today : next.checkIn
  const clash = findClash(data, next.unitId, from, next.checkOut, booking.id)
  if (clash) return refuse(clashReason(data, clash))

  // An amount agreed for more nights cannot be above the limit for fewer
  if (next.discountInAll && nightsBetween(next.checkIn, next.checkOut) < nightsBetween(booking.checkIn, booking.checkOut)) {
    const most = Math.floor((next.pricePerNight * nightsBetween(next.checkIn, next.checkOut) * data.settings.discountLimit) / 100)
    next.discountInAll = Math.min(next.discountInAll, most) || undefined
  }

  const moved = next.unitId !== booking.unitId
  if (moved && booking.status === 'Checked-in') {
    const refusal = roomRefusal(data, next.unitId)
    if (refusal) return refuse(refusal)
    // The room the guest just left needs cleaning.
    return done(withClean(withBooking(data, next), booking.unitId, false))
  }
  return done(withBooking(data, next))
}

export type BookingEdit = Pick<Booking, 'adults' | 'children' | 'mealPlan' | 'discountPerNight' | 'discountInAll' | 'source'> & {
  /** Used in place of `discountPerNight`, so it is right after a change of meals too. */
  discountPercent?: number
  extraBed: boolean
  requests: string
}

/** Everything about a booking except its room and dates, which changeStay handles. A new price covers every night. */
export function editBooking(data: Data, bookingId: string, edit: BookingEdit): Result {
  const booking = bookingOf(data, bookingId)
  if (!isActive(booking)) return refuse(`${booking.id} is ${booking.status}, so it cannot be changed`)
  if (!Number.isInteger(edit.adults) || edit.adults < 1) return refuse('A booking needs at least one adult')
  if (!Number.isInteger(edit.children) || edit.children < 0) return refuse('Enter the number of children')
  if (booking.status === 'Checked-in' && edit.adults !== booking.adults)
    return refuse('IDs are already recorded for the adults, so their number cannot change after check-in')
  const hadBed = booking.extraBedPerNight > 0
  if (edit.extraBed && !hadBed && !takesExtraBed(data, booking.unitId)) return refuse(noExtraBed(booking.unitId))
  const most = roomHolds(data, booking.unitId, edit.extraBed)
  if (edit.adults + edit.children > most)
    return refuse(`${booking.unitId} holds ${most} guests${edit.extraBed ? ' with an extra bed' : ''}`)

  // The price agreed when booked stays, plus or minus what breakfast costs now.
  const type = roomTypeOf(data, booking.unitId)
  const breakfast = type.withBreakfastPrice - type.roomOnlyPrice
  const change = edit.mealPlan === booking.mealPlan ? 0 : edit.mealPlan === 'With breakfast' ? breakfast : -breakfast
  const pricePerNight = booking.pricePerNight + change
  if (!isPositive(pricePerNight)) return refuse('This meal plan does not suit the agreed price')
  const nights = nightsBetween(booking.checkIn, booking.checkOut)
  const discountPerNight = edit.discountPercent === undefined ? edit.discountPerNight : percentOf(pricePerNight, edit.discountPercent)
  const discountInAll = edit.discountInAll || undefined
  if (change || discountPerNight !== booking.discountPerNight || discountInAll !== booking.discountInAll) {
    const refusal = discountRefusal(pricePerNight * nights, discountPerNight * nights + (discountInAll ?? 0), data.settings.discountLimit)
    if (refusal) return refuse(refusal)
  }
  return done(
    withBooking(data, {
      ...booking,
      adults: edit.adults,
      children: edit.children,
      mealPlan: edit.mealPlan,
      source: edit.source,
      pricePerNight,
      discountPerNight,
      ...(discountInAll || booking.discountInAll ? { discountInAll } : {}),
      extraBedPerNight: !edit.extraBed ? 0 : hadBed ? booking.extraBedPerNight : data.settings.extraBedPrice,
      requests: edit.requests.trim() || undefined,
    }),
  )
}

/** At check-in, when more or fewer adults came than were booked. The price stays. */
export function addAdult(data: Data, bookingId: string): Result {
  return withAdults(data, bookingId, 1)
}

export function removeAdult(data: Data, bookingId: string, adult: number): Result {
  // Scans are kept by the adult's place in the list, which this would move
  if (data.idDocuments.some((d) => d.bookingId === bookingId && d.adult >= adult))
    return refuse('An ID is already scanned for this adult or one after. The owner must delete that scan first')
  return withAdults(data, bookingId, -1)
}

function withAdults(data: Data, bookingId: string, more: number): Result {
  const b = bookingOf(data, bookingId)
  return editBooking(data, bookingId, { ...b, adults: b.adults + more, extraBed: b.extraBedPerNight > 0, requests: b.requests ?? '' })
}

/** The last day charged if the guest leaves today: nights stayed, at least one. */
export function earlyCheckOut(data: Data, booking: Booking): ISODate {
  const firstNight = addDays(booking.checkIn, 1)
  return data.settings.demoDate > firstNight ? data.settings.demoDate : firstNight
}

export const leaveEarly = (data: Data, bookingId: string): Result =>
  changeStay(data, bookingId, { checkOut: earlyCheckOut(data, bookingOf(data, bookingId)) })

/** Nights the guest has stayed past the booked check-out. None once they are charged, or waived up to today. */
export function overstay(data: Data, booking: Booking): number {
  const today = data.settings.demoDate
  if (booking.status !== 'Checked-in' || (booking.waived && booking.waived.until >= today)) return 0
  return Math.max(0, nightsBetween(booking.checkOut, today))
}

/** Adds the extra nights to the bill, at the agreed price. */
export function chargeOverstay(data: Data, bookingIds: string[]): Result {
  let next = data
  for (const id of bookingIds) {
    const booking = bookingOf(next, id)
    if (!overstay(next, booking)) continue
    // Someone who was due in this room on those nights, and could not have it
    const clash = findClash(next, booking.unitId, booking.checkOut, data.settings.demoDate, id)
    if (clash) return refuse(`${clashReason(next, clash)}. Move or end that first`)
    const result = changeStay(next, id, { checkOut: data.settings.demoDate })
    if (!result.ok) return result
    next = result.data
  }
  return done(next)
}

/** Lets the guest off the extra nights. The reason stays with the booking and goes in the activity log. */
export function waiveOverstay(data: Data, bookingId: string, reason: string): Result {
  const booking = bookingOf(data, bookingId)
  if (!overstay(data, booking)) return refuse('There are no extra nights to waive')
  if (!reason.trim()) return refuse('Enter why the extra nights are free')
  return done(withBooking(data, { ...booking, waived: { until: data.settings.demoDate, reason: reason.trim() } }))
}

export function checkInRefusal(data: Data, bookingId: string): string | null {
  const booking = bookingOf(data, bookingId)
  const today = data.settings.demoDate
  const status = statusRefusal(booking.status, 'Checked-in')
  if (status) return status
  if (booking.checkIn > today) return `This booking starts on ${shortDate(booking.checkIn)}`
  if (booking.checkOut <= today) return `This booking ended on ${shortDate(booking.checkOut)}`
  return roomRefusal(data, booking.unitId)
}

export const idTypes: IdType[] = ['Aadhaar', 'PAN card', 'Driving licence', 'Passport', 'Voter ID', 'Other ID']

/** A PAN ends in a letter, such as 234F, and other IDs can hold anything. The rest end in digits. */
function last4Refusal({ idType, last4 }: Pick<GuestId, 'idType' | 'last4'>): string | null {
  if (idType === 'PAN card') return /^\d{3}[A-Z]$/i.test(last4) ? null : 'Enter exactly the last 4 of the PAN, such as 234F'
  if (idType === 'Other ID') return /^[A-Z\d]{4}$/i.test(last4) ? null : 'Enter exactly the last 4 letters or digits of each ID'
  return /^\d{4}$/.test(last4) ? null : 'Enter exactly the last 4 digits of each ID'
}

export function checkIn(data: Data, bookingId: string, ids: Pick<GuestId, 'name' | 'idType' | 'last4'>[]): Result {
  const refusal = checkInRefusal(data, bookingId)
  if (refusal) return refuse(refusal)
  const booking = bookingOf(data, bookingId)
  if (ids.length !== booking.adults) return refuse(`Record an ID for each of the ${booking.adults} adults`)
  if (ids.some((g) => !g.name.trim())) return refuse('Enter the name on each ID')
  const badLast4 = ids.map(last4Refusal).find((r) => r !== null)
  if (badLast4) return refuse(badLast4)
  const guestIds = [...data.guestIds]
  for (const { name, idType, last4 } of ids)
    guestIds.push({ id: newId('id', guestIds), bookingId, name: name.trim(), idType, last4: last4.toUpperCase() })
  return done({ ...withBooking(data, { ...booking, status: 'Checked-in' }), guestIds })
}

// ---------- Scanned IDs ----------

/** The sides to scan for this kind of ID, in order. Set by the owner. */
export const requiredSides = (settings: Settings, idType: IdType): IdSide[] =>
  settings.twoSidedIds.includes(idType) ? ['front', 'back'] : ['front']

export const sideName: Record<IdSide, string> = { front: 'Front Side', back: 'Back Side' }

/** The first side still to scan, or undefined when all are there. */
export const missingSide = (settings: Settings, idType: IdType, scanned: IdSide[]) =>
  requiredSides(settings, idType).find((side) => !scanned.includes(side))

/** All sides of one ID go in as one record, under the booking and the guest who made it. */
export function saveIdDocument(data: Data, doc: Omit<IdDocument, 'id' | 'guestId' | 'date'>): Result {
  const booking = data.bookings.find((b) => b.id === doc.bookingId)
  if (!booking) return refuse('This booking is no longer there')
  if (!isActive(booking)) return refuse(`${booking.id} is ${booking.status}, so documents cannot be added`)
  if (!(doc.adult >= 0 && doc.adult < booking.adults)) return refuse('Choose which adult this ID belongs to')
  const name = doc.name.trim()
  if (!name) return refuse('Enter the name on the ID')
  const missing = missingSide(data.settings, doc.idType, doc.pages.map((p) => p.side))
  if (missing) return refuse(`Scan the ${sideName[missing]} first`)
  const pages = requiredSides(data.settings, doc.idType).map((side) => doc.pages.find((p) => p.side === side)!)
  if (doc.pages.length > pages.length) return refuse(`${doc.idType} is scanned on the front only. Remove the extra side`)
  const saved: IdDocument = {
    ...doc,
    id: newId('d', data.idDocuments),
    guestId: booking.guestId,
    name,
    date: data.settings.demoDate,
    pages,
  }
  return done({ ...data, idDocuments: [...data.idDocuments, saved] })
}

export function removeIdDocument(data: Data, id: string, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('delete a scanned ID')
  return done({ ...data, idDocuments: data.idDocuments.filter((d) => d.id !== id) })
}

/** Documents already saved keep the sides they have. */
export function setTwoSided(data: Data, idType: IdType, on: boolean, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change scanner settings')
  const twoSidedIds = idTypes.filter((t) => (t === idType ? on : data.settings.twoSidedIds.includes(t)))
  return done({ ...data, settings: { ...data.settings, twoSidedIds } })
}

/** Off while there is no working scanner. Check-in then only asks for the typed ID details. Saved scans stay. */
export function setScanner(data: Data, on: boolean, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change scanner settings')
  const { scannerOff: _, ...settings } = data.settings
  return done({ ...data, settings: on ? settings : { ...settings, scannerOff: true } })
}

export function checkOutRefusal(data: Data, bookingId: string): string | null {
  const booking = bookingOf(data, bookingId)
  const status = statusRefusal(booking.status, 'Checked-out')
  if (status) return status
  if (booking.checkOut > earlyCheckOut(data, booking))
    return `This stay runs until ${shortDate(booking.checkOut)}. Choose “Leaving today” first`
  const extra = overstay(data, booking)
  if (extra) return `The guest stayed ${extra} ${extra === 1 ? 'night' : 'nights'} past ${shortDate(booking.checkOut)}. Charge or waive ${extra === 1 ? 'it' : 'them'} first`
  if (correctionsWaiting(data, bookingId).length) return 'A correction is waiting for the owner'
  const { balance, refundsWaiting } = billFor(data, booking)
  if (balance > 0) return `${money(balance)} is still to be paid`
  if (balance < 0)
    return refundsWaiting
      ? `${money(-balance)} must be returned first. A refund is waiting for the owner`
      : `${money(-balance)} must be returned to the guest first`
  return null
}

export const checkOut = (data: Data, bookingId: string): Result => checkOutRooms(data, [bookingId])

/** All of these rooms leave together, on one invoice, or none do. */
export function checkOutRooms(data: Data, bookingIds: string[]): Result {
  let next = data
  for (const id of bookingIds) {
    const booking = bookingOf(data, id)
    const refusal = checkOutRefusal(data, id)
    if (refusal) return refuse(bookingIds.length > 1 ? `${booking.unitId}: ${refusal}` : refusal)
    next = withClean(withBooking(next, { ...booking, status: 'Checked-out' }), booking.unitId, false)
  }
  return done(close(next, bookingIds))
}

type Ending = 'Cancelled' | 'No-show'

export const cancelBooking = (data: Data, bookingId: string, status: Ending, refund: NewPayment, role: Role): Result =>
  cancelRooms(data, [bookingId], status, refund, role)

/** Cancels all of these rooms or none. The refund comes out of the first room's advance, then the next. */
export function cancelRooms(data: Data, bookingIds: string[], status: Ending, refund: NewPayment, role: Role): Result {
  const paid = bookingIds.map((id) => paidSoFar(data, bookingOf(data, id)))
  const all = paid.reduce((n, p) => n + p, 0)
  if (refund.amount > all) return refuse(`The guest has paid ${money(all)}, so no more than that can be returned`)
  let left = refund.amount
  let next = data
  for (const [i, id] of bookingIds.entries()) {
    // A bad amount goes to cancelRoom as it is, which refuses it
    const amount = left > 0 ? Math.min(left, paid[i]) : left
    left -= amount
    const result = cancelRoom(next, id, status, { ...refund, amount }, role)
    if (!result.ok) return result
    next = result.data
  }
  return done(close(next, bookingIds))
}

function paidSoFar(data: Data, booking: Booking): Paise {
  const { received, refunded } = billFor(data, booking)
  return received - refunded
}

/** Staff choose how much of the advance to return. The rest is kept as a cancellation charge. */
function cancelRoom(data: Data, bookingId: string, status: Ending, refund: NewPayment, role: Role): Result {
  const booking = bookingOf(data, bookingId)
  const refusal = statusRefusal(booking.status, status)
  if (refusal) return refuse(refusal)
  if (status === 'No-show' && booking.checkIn > data.settings.demoDate)
    return refuse(`The guest is not due until ${shortDate(booking.checkIn)}`)
  const bill = billFor(data, booking)
  if (bill.refundsWaiting) return refuse('A refund is already waiting for the owner. Decide that one first')
  if (correctionsWaiting(data, bookingId).length) return refuse('A correction is waiting for the owner. Decide that one first')
  const paid = paidSoFar(data, booking)
  if (!Number.isSafeInteger(refund.amount) || refund.amount < 0) return refuse('Enter a refund of zero or more')

  // Extras ordered in advance were never served, so they leave the bill. Corrected ones already have.
  const charges = data.charges.filter((c) => c.bookingId !== bookingId || !counts(c))
  if (paid > refund.amount)
    charges.push({
      id: newId('c', data.charges),
      bookingId,
      date: data.settings.demoDate,
      description: 'Cancellation charge',
      amount: paid - refund.amount,
      gstRate: 0, // Same assumption as the sample data, until the CA answers.
    })
  const cancelled = { ...withBooking(data, { ...booking, status }), charges }
  return done(refund.amount ? withPayment(cancelled, bookingId, refund, refundKind(role)) : cancelled)
}

/** All the bookings made together with this one, itself included. Just itself when it was one room. */
export const groupOf = (data: Data, booking: Booking): Booking[] =>
  booking.groupId ? data.bookings.filter((b) => b.groupId === booking.groupId) : [booking]

// ---------- Home ----------

export function todaySummary(data: Data) {
  const today = data.settings.demoDate
  const { bookings, payments, units } = data
  const staying = bookings.filter((b) => b.status === 'Checked-in')
  const isToday = (p: Payment) => p.date === today && counts(p)
  return {
    // Anyone still expected or still here from an earlier day stays on the list until dealt with.
    arrivals: bookings.filter((b) => b.status === 'Confirmed' && b.checkIn <= today),
    departures: staying.filter((b) => b.checkOut <= today),
    // Already done today
    arrived: bookings.filter((b) => (b.status === 'Checked-in' || b.status === 'Checked-out') && b.checkIn === today).length,
    left: bookings.filter((b) => b.status === 'Checked-out' && b.checkOut === today).length,
    guests: staying.reduce((n, b) => n + b.adults + b.children, 0),
    occupied: units.filter((u) => roomState(data, u.id) === 'Occupied').length,
    outOfOrder: units.filter((u) => roomState(data, u.id) === 'Out of order').length,
    units: units.length,
    dues: staying
      .map((booking) => ({ booking, balance: billFor(data, booking).balance }))
      .filter((d) => d.balance > 0),
    received: payments.filter((p) => p.kind === 'Received' && isToday(p)),
    refunded: payments.filter((p) => p.kind === 'Refunded' && p.approval === 'Approved' && isToday(p)),
    refundsWaiting: payments.filter((p) => p.kind === 'Refunded' && p.approval === 'Requested'),
    correctionsWaiting: correctionsWaiting(data),
  }
}

/** Totals for the calendar month of the demo date. */
export function monthRevenue(data: Data) {
  const month = data.settings.demoDate.slice(0, 7)
  const inMonth = data.payments.filter((p) => p.date.startsWith(month) && counts(p))
  const stays = data.bookings.filter((b) => b.status === 'Checked-out' && b.checkOut.startsWith(month))
  const sum = (list: Payment[]) => list.reduce((n, p) => n + p.amount, 0)
  return {
    received: sum(inMonth.filter((p) => p.kind === 'Received')),
    refunded: sum(inMonth.filter((p) => p.kind === 'Refunded' && p.approval === 'Approved')),
    stays: stays.length,
    billed: stays.reduce((n, b) => n + billFor(data, b).total, 0),
  }
}

// ---------- Stock ----------

/** Always added up from the movements, never stored. */
export const stockLeft = (data: Data, itemId: string) =>
  data.stockMovements.filter((m) => m.itemId === itemId).reduce((n, m) => n + m.quantity, 0)

/** `quantity` is what staff type, always positive. The reason decides whether it goes in or out. */
export function recordStock(
  data: Data,
  itemId: string,
  quantity: number,
  reason: StockMovement['reason'],
  role: Role,
): Result {
  if (reason !== 'Used' && !can(role, 'manage stock')) return ownerOnly('record stock in or damaged stock')
  const item = data.stockItems.find((s) => s.id === itemId)
  if (!item) return refuse('Choose an item')
  if (!isPositive(quantity)) return refuse('Enter a whole number above zero')
  const left = stockLeft(data, itemId)
  if (reason !== 'Stock in' && quantity > left) return refuse(`Only ${left} ${item.unitOfMeasure} of ${item.name} left`)
  const movement: StockMovement = {
    id: newId('m', data.stockMovements),
    itemId,
    date: data.settings.demoDate,
    quantity: reason === 'Stock in' ? quantity : -quantity,
    reason,
  }
  return done({ ...data, stockMovements: [...data.stockMovements, movement] })
}

/** A new item, with what is on the shelf now as its first stock in. */
export function addStockItem(data: Data, item: Omit<StockItem, 'id'>, quantity: number, role: Role): Result {
  if (!can(role, 'manage stock')) return ownerOnly('add stock items')
  const name = item.name.trim()
  const unitOfMeasure = item.unitOfMeasure.trim()
  if (!name) return refuse('Enter the item name')
  if (data.stockItems.some((s) => s.name.toLowerCase() === name.toLowerCase())) return refuse(`${name} is already in the list`)
  if (!unitOfMeasure) return refuse('Enter how it is counted, such as pieces or kg')
  if (!Number.isSafeInteger(quantity) || quantity < 0) return refuse('Enter the quantity in stock as a whole number, 0 or more')
  if (!Number.isSafeInteger(item.lowStockLevel) || item.lowStockLevel < 0)
    return refuse('Enter the low stock level as a whole number, 0 or more')
  const id = newId('s', data.stockItems)
  const next = { ...data, stockItems: [...data.stockItems, { ...item, id, name, unitOfMeasure }] }
  return quantity ? recordStock(next, id, quantity, 'Stock in', role) : done(next)
}

// ---------- Staff ----------

/** Adds the person when `id` is empty, otherwise updates them. */
export function saveStaff(data: Data, person: Staff, role: Role): Result {
  if (!can(role, 'staff')) return ownerOnly('change the staff list')
  const saved = { ...person, name: person.name.trim(), role: person.role.trim(), mobile: person.mobile.trim() }
  if (!saved.name) return refuse('Enter a name')
  if (!saved.role) return refuse('Enter a role')
  if (!isMobile(saved.mobile)) return refuse('Enter a 10-digit mobile number')
  const sameMobile = data.staff.find((s) => s.mobile === saved.mobile && s.id !== saved.id)
  if (sameMobile) return refuse(`${sameMobile.name} already has this mobile number`)
  if (!saved.id) return done({ ...data, staff: [...data.staff, { ...saved, id: newId('e', data.staff) }] })
  return done({ ...data, staff: data.staff.map((s) => (s.id === saved.id ? saved : s)) })
}

export const attendanceToday = (data: Data, staffId: string): Attendance | undefined =>
  data.attendance.find((a) => a.staffId === staffId && a.date === data.settings.demoDate)

export function markAttendance(data: Data, staffId: string, present: boolean, role: Role): Result {
  if (!can(role, 'staff')) return ownerOnly('mark attendance')
  if (!data.staff.find((s) => s.id === staffId)?.active) return refuse('This person is not active')
  const date = data.settings.demoDate
  const others = data.attendance.filter((a) => !(a.staffId === staffId && a.date === date))
  return done({ ...data, attendance: [...others, { staffId, date, present }] })
}

export function presentCount(data: Data) {
  const active = data.staff.filter((s) => s.active)
  return { present: active.filter((s) => attendanceToday(data, s.id)?.present).length, active: active.length }
}

// ---------- Settings ----------

/** Tidied, or why it cannot be saved. */
function checkResort(resort: Resort): { ok: true; resort: Resort } | { ok: false; reason: string } {
  const prefix = resort.prefix.trim().toUpperCase()
  // 4 letters at most, so an invoice number stays within the 16 characters GST allows
  if (!/^[A-Z]{1,4}$/.test(prefix)) return { ok: false, reason: 'Booking numbers start with 1 to 4 letters, such as SR' }
  const address = resort.address
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
  if (!address) return { ok: false, reason: 'Enter the resort’s address' }
  const phones = resort.phones.map((p) => p.trim()).filter(Boolean)
  if (!phones.length) return { ok: false, reason: 'Enter a phone number for the resort' }
  const email = resort.email.trim()
  if (email && !isEmail(email)) return { ok: false, reason: 'Enter the resort’s full email address, or leave it blank' }
  return { ok: true, resort: { ...resort, prefix, address, phones, email, tagline: resort.tagline.trim() } }
}

/** A type with an empty id is new. One that is left out is removed, if no room uses it. */
function checkRoomTypes(data: Data, roomTypes: RoomType[]): { ok: true; roomTypes: RoomType[] } | { ok: false; reason: string } {
  if (!roomTypes.length) return { ok: false, reason: 'Keep at least one room type' }
  const saved: RoomType[] = []
  for (const type of roomTypes) {
    const name = type.name.replace(/\s+/g, ' ').trim()
    if (!name) return { ok: false, reason: 'Enter a name for every room type' }
    if (saved.some((t) => t.name.toLowerCase() === name.toLowerCase())) return { ok: false, reason: `${name} is in the room types twice` }
    saved.push({ ...type, name, beds: type.beds.trim(), id: type.id || newId('t', [...data.roomTypes, ...saved]) })
  }
  const gone = data.roomTypes.find((t) => !saved.some((s) => s.id === t.id) && data.units.some((u) => u.roomTypeId === t.id))
  if (gone) return { ok: false, reason: `${gone.name} still has rooms. Give them another type first` }
  return { ok: true, roomTypes: saved }
}

/** Saved bookings keep their price per night, and closed ones their GST rates. Open bills follow the new rates. */
export function saveSettings(data: Data, settings: Settings, roomTypes: RoomType[], role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change settings')
  if (!settings.resortName.trim()) return refuse('Enter the resort name')
  if (![settings.checkInTime, settings.checkOutTime].every((t) => !t || /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
    return refuse('Enter the check-in and check-out times as hours and minutes')
  const gstin = cleanGstin(settings.gstin ?? '')
  if (gstin && !isGstin(gstin)) return refuse(badGstin)
  const website = settings.website?.trim() || undefined
  const names = settings.extras.map((e) => e.name.trim())
  if (names.some((n) => !n)) return refuse('Enter a name for every service')
  const twice = names.find((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i)
  if (twice) return refuse(`${twice} is in the services twice`)
  const extras = settings.extras.map((e, i) => ({ ...e, name: names[i] }))
  const rates = [settings.roomGstLow, settings.roomGstHigh, settings.discountLimit, ...settings.extras.map((e) => e.gstRate)]
  if (!rates.every(isPercent)) return refuse('GST rates and the discount limit must be whole numbers from 0 to 100')
  const prices = [
    settings.roomGstLimit,
    settings.extraBedPrice,
    ...settings.extras.map((e) => e.price),
    ...roomTypes.flatMap((t) => [t.roomOnlyPrice, t.withBreakfastPrice]),
  ]
  if (!prices.every(isPositive)) return refuse('Every price must be above zero')
  if (!roomTypes.every((t) => isPositive(t.maxGuests))) return refuse('Maximum guests must be a whole number above zero')
  const types = checkRoomTypes(data, roomTypes)
  if (!types.ok) return types
  const own = checkResort(settings.resort)
  if (!own.ok) return own
  return done({
    ...data,
    settings: { ...settings, resortName: settings.resortName.trim(), resort: own.resort, website, gstin: gstin || undefined, extras, invoicesUsed: data.settings.invoicesUsed },
    roomTypes: types.roomTypes,
  })
}

/**
 * Removes every guest, booking, bill, scan, repair, stock movement and staff record. The resort itself stays set up.
 * Invoice numbers go on from the last one, unless every bill so far was only for `practice`.
 */
export function clearRecords(data: Data, role: Role, practice = false): Result {
  if (!can(role, 'settings')) return ownerOnly('clear the records')
  return done({
    ...data,
    settings: { ...data.settings, invoicesUsed: practice ? undefined : invoicesUsed(data) },
    log: [],
    units: data.units.map(({ id, roomTypeId, specIds }) => ({ id, roomTypeId, specIds, clean: true })),
    repairBlocks: [],
    jobs: [],
    guests: [],
    bookings: [],
    guestIds: [],
    idDocuments: [],
    charges: [],
    payments: [],
    stockItems: [],
    stockMovements: [],
    staff: [],
    attendance: [],
  })
}

/** Only ones still on the owner's list, each once. */
const knownSpecs = (data: Data, specIds: string[]) => data.roomSpecs.map((s) => s.id).filter((id) => specIds.includes(id))

export function addUnit(data: Data, id: string, roomTypeId: string, role: Role, specIds: string[] = []): Result {
  if (!can(role, 'settings')) return ownerOnly('add a unit')
  const unitId = id.trim().toUpperCase()
  if (!unitId) return refuse('Enter the unit number')
  if (data.units.some((u) => u.id === unitId)) return refuse(`${unitId} already exists`)
  if (!data.roomTypes.some((t) => t.id === roomTypeId)) return refuse('Choose a room type')
  const unit: Unit = { id: unitId, roomTypeId, clean: true, specIds: knownSpecs(data, specIds) }
  return done({ ...data, units: [...data.units, unit] })
}

/** The number stays, because old bookings and invoices carry it. Saved bookings keep their agreed price. */
export function saveUnit(data: Data, unitId: string, change: { roomTypeId: string; specIds: string[] }, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change a room')
  const type = data.roomTypes.find((t) => t.id === change.roomTypeId)
  if (!type) return refuse('Choose a room type')
  const tooMany = data.bookings.find(
    (b) => b.unitId === unitId && isActive(b) && b.adults + b.children > type.maxGuests + (b.extraBedPerNight ? 1 : 0),
  )
  if (tooMany && roomTypeOf(data, unitId).id !== type.id)
    return refuse(`${tooMany.id} has ${tooMany.adults + tooMany.children} guests in ${unitId}, but ${type.name} holds ${type.maxGuests}`)
  const specIds = knownSpecs(data, change.specIds)
  return done({ ...data, units: data.units.map((u) => (u.id === unitId ? { ...u, roomTypeId: type.id, specIds } : u)) })
}

/** Adds a specification when `id` is empty, otherwise renames it. */
export function saveSpec(data: Data, spec: RoomSpec, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change room specifications')
  const name = spec.name.replace(/\s+/g, ' ').trim()
  if (!name) return refuse('Enter the specification')
  if (name.length > 40) return refuse('Keep the specification to 40 letters')
  if (data.roomSpecs.some((s) => s.id !== spec.id && s.name.toLowerCase() === name.toLowerCase()))
    return refuse(`${name} is already in the list`)
  if (!spec.id) return done({ ...data, roomSpecs: [...data.roomSpecs, { id: newId('x', data.roomSpecs), name }] })
  return done({ ...data, roomSpecs: data.roomSpecs.map((s) => (s.id === spec.id ? { ...s, name } : s)) })
}

/** Takes it off every room as well. */
export function removeSpec(data: Data, specId: string, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change room specifications')
  return done({
    ...data,
    roomSpecs: data.roomSpecs.filter((s) => s.id !== specId),
    units: data.units.map((u) => (u.specIds.includes(specId) ? { ...u, specIds: u.specIds.filter((id) => id !== specId) } : u)),
  })
}

/** Gives the specification to exactly these rooms. */
export function setSpecRooms(data: Data, specId: string, unitIds: string[], role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('change room specifications')
  if (!data.roomSpecs.some((s) => s.id === specId)) return refuse('Choose a specification')
  return done({
    ...data,
    units: data.units.map((u) => {
      const others = u.specIds.filter((id) => id !== specId)
      return { ...u, specIds: knownSpecs(data, unitIds.includes(u.id) ? [...others, specId] : others) }
    }),
  })
}

export function removeUnit(data: Data, unitId: string, role: Role): Result {
  if (!can(role, 'settings')) return ownerOnly('remove a unit')
  if (data.bookings.some((b) => b.unitId === unitId) || data.repairBlocks.some((r) => r.unitId === unitId))
    return refuse(`${unitId} has bookings or repairs on record, so it cannot be removed`)
  return done({ ...data, units: data.units.filter((u) => u.id !== unitId) })
}
