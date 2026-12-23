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

/** Occupied and out of order are worked out from bookings and repair blocks, never stored. */
export type Unit = { id: string; roomTypeId: string; clean: boolean }

/** `to` is the day the unit is usable again, so it works like a check-out date. */
export type RepairBlock = { id: string; unitId: string; from: ISODate; to: ISODate; reason: string }

export type Guest = { id: string; name: string; mobile: string; notes: string }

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
  /** Kept here, not as a Charge, because it counts towards the room GST rate. */
  extraBedPerNight: Paise
  source: BookingSource
  status: BookingStatus
}

export type IdType = 'Aadhaar' | 'Driving licence' | 'Passport' | 'Voter ID'
export type GuestId = { id: string; bookingId: string; name: string; idType: IdType; last4: string }

export type Charge = {
  id: string
  bookingId: string
  date: ISODate
  description: string
  amount: Paise
  gstRate: Percent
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
export type Extra = { name: string; price: Paise; gstRate: Percent }

export type Settings = {
  resortName: string
  demoDate: ISODate
  roomGstLow: Percent
  roomGstHigh: Percent
  /** Up to and including this price per night takes the low rate. */
  roomGstLimit: Paise
  discountLimit: Percent
  extraBedPrice: Paise
  extras: Extra[]
}

/** Everything the app saves. */
export type Data = {
  settings: Settings
  roomTypes: RoomType[]
  units: Unit[]
  repairBlocks: RepairBlock[]
  guests: Guest[]
  bookings: Booking[]
  guestIds: GuestId[]
  charges: Charge[]
  payments: Payment[]
  stockItems: StockItem[]
  stockMovements: StockMovement[]
  staff: Staff[]
  attendance: Attendance[]
}

export type Role = 'Owner' | 'Receptionist'

export type ScreenName =
  | 'today'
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
  /** Returns false if the browser could not save; App.tsx shows the error. */
  save: (next: Data) => boolean
}
