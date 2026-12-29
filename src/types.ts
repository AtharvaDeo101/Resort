// Shared record types. Change only when both developers agree.

/** Whole paise, never rupees: ₹4,500 is 450000. */
export type Paise = number
/** Plain calendar date, 'YYYY-MM-DD'. Compares correctly with < and >. */
export type ISODate = string
/** Whole percent: 18 means 18%. */
export type Percent = number

export type RoomType = {
  id: string
  name: string
  beds: string
  roomOnlyPrice: Paise
  withBreakfastPrice: Paise
  maxGuests: number
}

/** Something about a room worth knowing when choosing it, e.g. Pool View. The owner keeps the list in Settings. */
export type RoomSpec = {
  id: string
  name: string
  /** Marks the rooms an extra bed fits in. It stays with the specification when that is renamed. */
  extraBed?: true
}

/**
 * Occupied and out of order are worked out from bookings and repair blocks, never stored.
 * `cleaning` is set only on a room that is not clean yet and is being cleaned now.
 */
export type Unit = { id: string; roomTypeId: string; clean: boolean; cleaning?: true; specIds: string[] }

/**
 * `to` is the day the unit is usable again, so it works like a check-out date.
 * `done` once somebody has said the repair is finished. Without it, a repair past `to` may still be going on.
 */
export type RepairBlock = { id: string; unitId: string; from: ISODate; to: ISODate; reason: string; done?: true }

/** Who cleans or repairs a room. The times are full ones, such as '2026-12-28T05:30:00.000Z'. */
export type Job = { id: string; kind: 'Cleaning' | 'Repair'; unitId: string; staffId: string; given: string; started?: string; finished?: string }

/**
 * Found by `mobile`: 10 digits for India, or '+' and the country code for anywhere else. A family can share one number, so two guests may have the same mobile, but never the same name too.
 * `address`, `email` and `gstin` are missing when the guest has not given them.
 */
export type Guest = { id: string; name: string; mobile: string; notes: string; address?: string; email?: string; gstin?: string }

export type BookingStatus = 'Confirmed' | 'Checked-in' | 'Checked-out' | 'Cancelled' | 'No-show'
export type BookingSource = 'Walk-in' | 'Phone' | 'Travel site' | 'Agent'
export type MealPlan = 'Room only' | 'With breakfast'

export type Booking = {
  /** The booking number staff see, e.g. SR-1001. */
  id: string
  guestId: string
  unitId: string
  checkIn: ISODate
  checkOut: ISODate
  adults: number
  children: number
  mealPlan: MealPlan
  /** Price agreed when booked, so later price edits do not change old bills. */
  pricePerNight: Paise
  discountPerNight: Paise
  /** An amount off the room price once, however many nights. Missing when there is none. */
  discountInAll?: Paise
  /** Kept here, not as a Charge, because it counts towards the room GST rate. */
  extraBedPerNight: Paise
  source: BookingSource
  status: BookingStatus
  /** Rooms booked together share this: the number of the first booking. Missing for one room on its own. */
  groupId?: string
  /** What the guest asked for, in the guest's own words. */
  requests?: string
  /**
   * The guest stayed on, and `nights` extra nights up to `until` are not charged. Always with a reason. The check-out is
   * moved to `until` at the same time, so the nights let off lie inside the stay. Records from before `nights` was kept
   * have it missing, and their check-out is still the booked one.
   */
  waived?: { until: ISODate; reason: string; nights?: number }
  /** Set once, when the guest leaves or the booking is cancelled, so the invoice never changes afterwards. */
  closed?: Closing
}

/** A wrong charge or payment. It is never deleted: once the owner has approved this, it no longer counts. */
export type Correction = { state: 'Requested' | 'Approved' | 'Rejected'; reason: string }

/** `invoiceNo` is missing when there was nothing to charge. Rooms that leave together share one. */
export type Closing = { date: ISODate; gst: RoomGst; invoiceNo?: string }

export type IdType = 'Aadhaar' | 'PAN card' | 'Driving licence' | 'Passport' | 'Voter ID' | 'Other ID'
export type GuestId = { id: string; bookingId: string; name: string; idType: IdType; last4: string }

export type IdSide = 'front' | 'back'

/** Scanned pages of one ID. The pictures themselves are kept apart, in idImages.ts, under each page's `imageKey`. */
export type IdDocument = {
  id: string
  bookingId: string
  /** Who made the booking. `name` is the person on the ID, who may be someone else in the party. */
  guestId: string
  /** Which adult of the booking, from 0. */
  adult: number
  name: string
  idType: IdType
  date: ISODate
  pages: { side: IdSide; imageKey: string }[]
}

export type Charge = {
  id: string
  bookingId: string
  date: ISODate
  description: string
  amount: Paise
  gstRate: Percent
  correction?: Correction
}

export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank'

/** `amount` is always positive. Only an Approved refund changes the balance. */
export type Payment = {
  id: string
  bookingId: string
  date: ISODate
  amount: Paise
  mode: PaymentMode
  reference: string
  correction?: Correction
} & ({ kind: 'Received' } | { kind: 'Refunded'; approval: 'Requested' | 'Approved' | 'Rejected' })

/** `photo` is a small picture as a data URL, for items added in the app. */
export type StockItem = { id: string; name: string; unitOfMeasure: string; lowStockLevel: number; photo?: string }

/** `quantity` is positive for stock in, negative for used or damaged. */
export type StockMovement = {
  id: string
  itemId: string
  date: ISODate
  quantity: number
  reason: 'Stock in' | 'Used' | 'Damaged'
}

export type Staff = {
  id: string
  name: string
  role: string
  mobile: string
  shift: 'Morning' | 'Evening' | 'Night'
  active: boolean
}

export type Attendance = { staffId: string; date: ISODate; present: boolean }

/** An extra staff can pick from a list, e.g. Bonfire. Becomes a Charge when added. */
export type Extra = { name: string; price: Paise; gstRate: Percent; food?: true }

/** What makes the app this resort's own: on every screen's header and footer, and on invoices. */
export type Resort = {
  /** Printed as typed, line by line. */
  address: string
  phones: string[]
  email: string
  tagline: string
  /** Starts every booking and invoice number, such as SR. */
  prefix: string
  /** Pictures as data URLs. Missing means the logo that comes with the app. */
  logo?: string
  /** For white paper. */
  paperLogo?: string
}

/** A row of rooms from left to right. '' is a gap, such as the stairs. */
export type Floor = { name: string; rooms: string[] }
/** Floors from the ground up. Cottages stand apart, each on its own, side by side. */
export type Block = { id: string; name: string; kind: 'Building' | 'Cottages'; floors: Floor[] }

export type RoomGst = Pick<Settings, 'roomGstLow' | 'roomGstHigh' | 'roomGstLimit'>

export type Settings = {
  resortName: string
  resort: Resort
  demoDate: ISODate
  roomGstLow: Percent
  roomGstHigh: Percent
  /** Up to and including this price per night takes the low rate. */
  roomGstLimit: Paise
  discountLimit: Percent
  extraBedPrice: Paise
  extras: Extra[]
  /** 24-hour 'HH:MM', shown on the invoice. Missing until the owner sets them. */
  checkInTime?: string
  checkOutTime?: string
  /** The resort's own, printed at the top of the invoice. Missing until the owner sets them. */
  website?: string
  gstin?: string
  /** The kinds of ID that must be scanned on both sides. Any other is scanned on the front only. */
  twoSidedIds: IdType[]
  /** The owner has switched the ID scanner off, so check-in does not offer to scan. */
  scannerOff?: true
  /** Where the rooms are, for the 3D view. Missing until the owner sets it, and then it is guessed from the room types. */
  layout?: Block[]
  /** The highest invoice number of each financial year, kept when the bookings themselves are cleared. */
  invoicesUsed?: Record<string, number>
}

/** One thing that was done. With a shared database, `name` is who was signed in. Without, `role` is only the view the app was in. */
export type LogEntry = { at: string; role: Role; text: string; id?: number; name?: string }

/** Everything the app saves. */
export type Data = {
  /** The last save in the shared database that these records include. Missing when they are only in this browser. */
  revision?: number
  /** Oldest first. */
  log: LogEntry[]
  settings: Settings
  roomTypes: RoomType[]
  roomSpecs: RoomSpec[]
  units: Unit[]
  repairBlocks: RepairBlock[]
  jobs: Job[]
  guests: Guest[]
  bookings: Booking[]
  guestIds: GuestId[]
  idDocuments: IdDocument[]
  charges: Charge[]
  payments: Payment[]
  stockItems: StockItem[]
  stockMovements: StockMovement[]
  staff: Staff[]
  attendance: Attendance[]
}

export type Role = 'Owner' | 'Receptionist'

export type ScreenName =
  | 'resort'
  | 'home'
  | 'dashboard'
  | 'calendar'
  | 'new-booking'
  | 'check-in'
  | 'check-out'
  | 'rooms'
  | 'guests'
  | 'inventory'
  | 'staff'
  | 'settings'

/** What App.tsx gives every screen. */
export type ScreenProps = {
  data: Data
  role: Role
  /** From the address: #/new-booking?unit=C1 gives { unit: 'C1' }. */
  params: Record<string, string>
  /** The booking in the address, the same as params.booking. */
  bookingId?: string
  /** Opens a screen, with a booking number or other details where the screen needs them. */
  go: (screen: ScreenName, details?: string | Record<string, string>) => void
  /** Gives false if it could not save; App.tsx shows the error. */
  save: (next: Data) => Promise<boolean>
}
