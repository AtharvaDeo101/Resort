// Looks over a whole set of records before the app uses it: what this browser saved, or a backup being put back.
// It asks only for what the screens need in order to work. Records that fail are never shown and never saved over.

type Row = Record<string, unknown>

const isRow = (x: unknown): x is Row => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string'
const isId = (x: unknown): x is string => isText(x) && x.length > 0
const isWhole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x)
const isAmount = (x: unknown) => isWhole(x) && x >= 0
const isRate = (x: unknown) => typeof x === 'number' && x >= 0 && x <= 100
/** A day that every date sum in the app can work with. */
const isDay = (x: unknown) => isText(x) && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x))
const oneOf = (...values: string[]) => (x: unknown) => isText(x) && values.includes(x)
/** For a part that may be missing. */
const maybe = (check: (x: unknown) => boolean) => (x: unknown) => x === undefined || check(x)

const lists = [
  'log', 'roomTypes', 'roomSpecs', 'units', 'repairBlocks', 'jobs', 'guests', 'bookings', 'guestIds', 'idDocuments',
  'charges', 'payments', 'stockItems', 'stockMovements', 'staff', 'attendance',
] as const

/** What each record of a list must have. A missing optional part is fine. */
const shape: Partial<Record<(typeof lists)[number], [string, Record<string, (x: unknown) => boolean>]>> = {
  roomTypes: ['Room type', { id: isId, name: isText, roomOnlyPrice: (x) => isWhole(x) && x > 0, withBreakfastPrice: (x) => isWhole(x) && x > 0, maxGuests: (x) => isWhole(x) && x > 0 }],
  roomSpecs: ['Room specification', { id: isId, name: isText }],
  units: ['Room', { id: isId, roomTypeId: isId, clean: (x) => typeof x === 'boolean', specIds: Array.isArray }],
  repairBlocks: ['Repair', { id: isId, unitId: isId, from: isDay, to: isDay, reason: isText }],
  jobs: ['Job', { id: isId, kind: oneOf('Cleaning', 'Repair'), unitId: isId, staffId: isId, given: isText }],
  guests: ['Guest', { id: isId, name: isText, mobile: isText }],
  bookings: ['Booking', {
    id: isId, guestId: isId, unitId: isId, checkIn: isDay, checkOut: isDay,
    adults: (x) => isWhole(x) && x >= 1, children: isAmount,
    mealPlan: oneOf('Room only', 'With breakfast'),
    pricePerNight: (x) => isWhole(x) && x > 0, discountPerNight: isAmount, extraBedPerNight: isAmount,
    status: oneOf('Confirmed', 'Checked-in', 'Checked-out', 'Cancelled', 'No-show'),
    discountInAll: maybe(isAmount),
    waived: maybe((x) => isRow(x) && isDay(x.until) && isText(x.reason) && maybe(isAmount)(x.nights)),
    closed: maybe((x) => isRow(x) && isDay(x.date) && maybe(isRow)(x.gst) && maybe(isText)(x.invoiceNo)),
  }],
  guestIds: ['Guest ID', { id: isId, bookingId: isId, name: isText, idType: isText, last4: isText }],
  idDocuments: ['Scanned ID', { id: isId, bookingId: isId, adult: isAmount, name: isText, idType: isText, date: isDay, pages: Array.isArray }],
  charges: ['Charge', { id: isId, bookingId: isId, date: isDay, description: isText, amount: isAmount, gstRate: isRate }],
  payments: ['Payment', {
    id: isId, bookingId: isId, date: isDay, amount: (x) => isWhole(x) && x > 0,
    mode: oneOf('Cash', 'UPI', 'Card', 'Bank'), kind: oneOf('Received', 'Refunded'), reference: maybe(isText),
  }],
  stockItems: ['Stock item', { id: isId, name: isText, unitOfMeasure: isText, lowStockLevel: isAmount }],
  stockMovements: ['Stock record', { id: isId, itemId: isId, date: isDay, quantity: isWhole }],
  staff: ['Staff member', { id: isId, name: isText, role: isText, mobile: isText, active: (x) => typeof x === 'boolean' }],
  attendance: ['Attendance', { staffId: isId, date: isDay, present: (x) => typeof x === 'boolean' }],
}

/** Which other list a record points at. */
const links: [(typeof lists)[number], string, (typeof lists)[number], string][] = [
  ['units', 'roomTypeId', 'roomTypes', 'a room type'],
  ['bookings', 'guestId', 'guests', 'a guest'],
  ['bookings', 'unitId', 'units', 'a room'],
  ['charges', 'bookingId', 'bookings', 'a booking'],
  ['payments', 'bookingId', 'bookings', 'a booking'],
  ['guestIds', 'bookingId', 'bookings', 'a booking'],
  ['idDocuments', 'bookingId', 'bookings', 'a booking'],
  ['stockMovements', 'itemId', 'stockItems', 'a stock item'],
]

function settingsProblem(s: unknown): string | null {
  if (!isRow(s)) return 'The resort’s settings are missing'
  const resort = s.resort
  if (!isText(s.resortName) || !isRow(resort)) return 'The resort’s name and address are missing'
  if (![resort.address, resort.email, resort.tagline, resort.prefix].every(isText) || !Array.isArray(resort.phones) || !resort.phones.every(isText))
    return 'The resort’s address and phone numbers are not complete'
  if (!isDay(s.demoDate)) return 'The date of the records is missing'
  if (![s.roomGstLow, s.roomGstHigh, s.discountLimit].every(isRate)) return 'A GST rate or the discount limit is not from 0 to 100'
  if (![s.roomGstLimit, s.extraBedPrice].every((x) => isWhole(x) && x > 0)) return 'A price in the settings is not an amount'
  if (!Array.isArray(s.extras) || !s.extras.every((e) => isRow(e) && isText(e.name) && isWhole(e.price) && e.price > 0 && isRate(e.gstRate)))
    return 'The list of services is not complete'
  if (!Array.isArray(s.twoSidedIds)) return 'The ID scanning settings are missing'
  if (s.layout !== undefined && !Array.isArray(s.layout)) return 'The layout of the rooms cannot be read'
  if (s.invoicesUsed !== undefined && !(isRow(s.invoicesUsed) && Object.values(s.invoicesUsed).every(isAmount))) return 'The invoice numbers used so far cannot be read'
  return null
}

/** One sentence about the first thing wrong, or null when the records can be used. */
export function recordsProblem(data: unknown): string | null {
  if (!isRow(data)) return 'These are not the app’s records'
  const settings = settingsProblem(data.settings)
  if (settings) return settings
  const missing = lists.find((name) => !Array.isArray(data[name]))
  if (missing) return `The list of ${missing} is missing`

  const ids = {} as Record<(typeof lists)[number], Set<unknown>>
  for (const name of lists) {
    const rows = data[name] as unknown[]
    const [what, parts] = shape[name] ?? ['Record', {}]
    for (const row of rows) {
      if (!isRow(row)) return `${what}: one is not a record`
      const bad = Object.keys(parts).find((part) => !parts[part](row[part]))
      if (bad) return `${what}${isId(row.id) ? ` ${row.id.slice(0, 40)}` : ''}: “${bad}” is missing or wrong`
    }
    ids[name] = new Set(rows.map((row) => (row as Row).id))
    // Attendance and the log have no numbers of their own
    if (name !== 'attendance' && name !== 'log' && ids[name].size !== rows.length) return `${what}: two have the same number`
  }

  for (const [from, part, to, what] of links) {
    const lost = (data[from] as Row[]).find((row) => !ids[to].has(row[part]))
    if (lost) return `${shape[from]![0]} ${String(lost.id).slice(0, 40)} belongs to ${what} that is not in the records`
  }
  const backwards = (data.bookings as Row[]).find((b) => !((b.checkIn as string) < (b.checkOut as string)))
  if (backwards) return `Booking ${String(backwards.id).slice(0, 40)} ends before it starts`
  const entry = (data.log as unknown[]).find((e) => !isRow(e) || !isText(e.at) || !isText(e.text))
  if (entry !== undefined) return 'The activity log cannot be read'
  return null
}
