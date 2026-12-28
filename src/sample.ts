import { addDays, calculateBill, closeOldBookings } from './rules.ts'
import type {
  Booking,
  BookingSource,
  BookingStatus,
  Charge,
  Data,
  Extra,
  GuestId,
  IdType,
  ISODate,
  Paise,
  Payment,
  Resort,
  PaymentMode,
  RoomSpec,
  RoomType,
  Settings,
  StockMovement,
} from './types.ts'

// Everyone here is invented. Mobiles start with 5 because no real Indian mobile does.

const rs = (rupees: number): Paise => rupees * 100

// From the owner: the four types, their beds, and 14 Deluxe, 56 Executive and 21 Suite rooms.
// PLACEHOLDER until the owner confirms: every price, maximum guests, room numbers, how many
// Family rooms there are, the extra-bed price and every extra except Bonfire.
const kingAndSofas = 'King-size bed + 2 sofa-cum-beds'
const roomTypes: RoomType[] = [
  { id: 'deluxe', name: 'Deluxe Room', beds: kingAndSofas, roomOnlyPrice: rs(4500), withBreakfastPrice: rs(5100), maxGuests: 4 },
  { id: 'executive', name: 'Executive Room', beds: kingAndSofas, roomOnlyPrice: rs(8400), withBreakfastPrice: rs(9200), maxGuests: 4 },
  { id: 'suite', name: 'Suite Room', beds: kingAndSofas, roomOnlyPrice: rs(10000), withBreakfastPrice: rs(11000), maxGuests: 4 },
  { id: 'family', name: 'Family Room', beds: 'Two beds + sofa lounge', roomOnlyPrice: rs(12000), withBreakfastPrice: rs(13200), maxGuests: 6 },
]

const bonfire: Extra = { name: 'Bonfire', price: rs(800), gstRate: 18 }
const dinner: Extra = { name: 'Dinner', price: rs(600), gstRate: 18, food: true }
const extras: Extra[] = [
  bonfire,
  dinner,
  { name: 'Lunch', price: rs(500), gstRate: 18, food: true },
  { name: 'Laundry', price: rs(300), gstRate: 18 },
]

// Which rooms have which is for the owner to fill in, so no sample room has any.
export const startingSpecs: RoomSpec[] = [
  'Corner Room',
  'Window Room',
  'Balcony Room',
  'Pool View',
  'Garden View',
  'Extra Bed Available',
].map((name, i) => ({ id: `x${i + 1}`, name, ...(name === 'Extra Bed Available' ? { extraBed: true as const } : {}) }))

export const startingResort: Resort = {
  address: 'Plot No. C-3, MIDC Industrial Area, Chikalthana,\nChhatrapati Sambhajinagar, Maharashtra 431210',
  phones: ['+91 93593 61415', '0240-2472372 / 73'],
  email: 'ajmerahotels@gmail.com',
  tagline: 'The ideal choice for stays and celebrations in Chhatrapati Sambhajinagar.',
  prefix: 'SR',
}

/** An Aadhaar card has the address on the back. The owner turns on any others in Settings. */
export const startingTwoSided: IdType[] = ['Aadhaar']

const numbered = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`)
const unitIds = [
  ...numbered('10', 7),
  ...numbered('20', 7),
  ...numbered('E', 56),
  ...numbered('S', 21),
  ...numbered('F', 4),
]
const dirtyUnits = ['106', '204']

const typeOf = (unitId: string) =>
  roomTypes['ESF'.indexOf(unitId[0]) + 1]

// Guest number in the booking list below = position here, starting at 1.
const guestList: [name: string, notes?: string][] = [
  ['Aarav Kulkarni', 'Prefers a ground-floor room'],
  ['Meera Joshi', 'Vegetarian meals'],
  ['Rohan Patil'],
  ['Sneha Desai'],
  ['Vikram Shetty', 'Travels with parents'],
  ['Priya Nair'],
  ['Imran Shaikh'],
  ['Kavita Rao'],
  ['Sandeep Gaikwad'],
  ['Ananya Iyer', 'Allergic to peanuts'],
  ['Nikhil Jadhav'],
  ['Farah Khan'],
  ['Deepak Sawant'],
  ['Pooja Bhosale'],
  ['Harish Menon', 'Asked for a late check-out'],
  ['Ritu Agarwal'],
  ['Joseph Fernandes'],
  ['Swati Chavan'],
  ['Manish Gupta'],
  ['Lakshmi Pillai'],
  ['Omkar Naik'],
  ['Tanvi Shah'],
  ['Suresh Kamble'],
  ['Neha Mishra', 'Arriving by the afternoon bus'],
  ['Arjun Reddy'],
  ['Divya Salunkhe', 'Birthday during the stay'],
  ['Karan Mehta'],
  ['Shalini Verma'],
  ['Ganesh More'],
  ['Zoya Ansari'],
]

type Row = {
  guest: number
  unit: string
  /** Check-in, in days from today. */
  from: number
  nights: number
  adults: number
  children?: number
  status: BookingStatus
  source?: BookingSource
  breakfast?: true
  discount?: number
  extraBed?: true
  extras?: Extra[]
  /** Rupees paid in advance, or 'full' to settle the whole bill. */
  paid?: number | 'full'
}

const rows: Row[] = [
  // Past stays, all settled
  { guest: 1, unit: '101', from: -40, nights: 2, adults: 2, status: 'Checked-out', paid: 'full' },
  { guest: 2, unit: '102', from: -30, nights: 1, adults: 2, status: 'Checked-out', paid: 'full' },
  { guest: 3, unit: '103', from: -25, nights: 3, adults: 3, status: 'Checked-out', extraBed: true, paid: 'full' },
  { guest: 4, unit: 'E2', from: -21, nights: 2, adults: 2, children: 1, status: 'Checked-out', source: 'Travel site', paid: 'full' },
  { guest: 5, unit: 'F1', from: -18, nights: 2, adults: 4, children: 1, status: 'Checked-out', extras: [bonfire, dinner], paid: 'full' },
  { guest: 1, unit: 'E1', from: -15, nights: 2, adults: 2, status: 'Checked-out', breakfast: true, paid: 'full' },
  { guest: 6, unit: '104', from: -14, nights: 1, adults: 1, status: 'Checked-out', source: 'Walk-in', paid: 'full' },
  // The plan's first test bill: ₹5,144
  { guest: 7, unit: '201', from: -12, nights: 1, adults: 2, status: 'Checked-out', discount: 500, extras: [bonfire], paid: 'full' },
  { guest: 8, unit: 'E3', from: -10, nights: 3, adults: 2, children: 2, status: 'Checked-out', source: 'Agent', paid: 'full' },
  { guest: 9, unit: '202', from: -8, nights: 2, adults: 2, status: 'Checked-out', paid: 'full' },
  { guest: 2, unit: '105', from: -7, nights: 2, adults: 2, status: 'Checked-out', breakfast: true, paid: 'full' },
  { guest: 10, unit: 'F2', from: -6, nights: 2, adults: 5, status: 'Checked-out', source: 'Travel site', paid: 'full' },
  { guest: 8, unit: '203', from: -5, nights: 1, adults: 2, status: 'No-show' },
  { guest: 11, unit: 'S1', from: -4, nights: 2, adults: 2, status: 'Checked-out', extras: [bonfire], paid: 'full' },
  { guest: 12, unit: '203', from: -3, nights: 2, adults: 2, children: 1, status: 'Checked-out', paid: 'full' },
  { guest: 13, unit: '106', from: -2, nights: 1, adults: 1, status: 'Checked-out', source: 'Walk-in', paid: 'full' },
  // Left this morning, so 204 is still dirty
  { guest: 14, unit: '204', from: -2, nights: 2, adults: 2, status: 'Checked-out', paid: 'full' },

  // Staying now
  // Unpaid departure today, and the plan's second test bill: ₹20,768 with ₹15,768 due
  { guest: 15, unit: 'E5', from: -2, nights: 2, adults: 2, status: 'Checked-in', extras: [bonfire], paid: 5000 },
  { guest: 17, unit: '101', from: -1, nights: 1, adults: 1, status: 'Checked-in', source: 'Walk-in', paid: 'full' },
  { guest: 18, unit: '102', from: -1, nights: 3, adults: 2, status: 'Checked-in', breakfast: true, paid: 3000 },
  { guest: 19, unit: 'E1', from: -2, nights: 4, adults: 2, children: 2, status: 'Checked-in', source: 'Agent', extras: [dinner], paid: 10000 },
  { guest: 20, unit: 'F1', from: -1, nights: 2, adults: 4, children: 2, status: 'Checked-in', extras: [bonfire, dinner], paid: 8000 },
  { guest: 21, unit: '205', from: -3, nights: 4, adults: 3, status: 'Checked-in', extraBed: true, paid: 4000 },
  { guest: 22, unit: 'S2', from: 0, nights: 2, adults: 2, status: 'Checked-in', source: 'Walk-in', paid: 6000 },
  { guest: 23, unit: '103', from: -1, nights: 2, adults: 2, children: 1, status: 'Checked-in', source: 'Travel site' },

  // Arriving today
  { guest: 24, unit: '204', from: 0, nights: 2, adults: 2, status: 'Confirmed', paid: 2000 }, // dirty room
  { guest: 16, unit: 'E5', from: 0, nights: 2, adults: 2, children: 1, status: 'Confirmed', paid: 5000 }, // same-day turnover
  { guest: 25, unit: '104', from: 0, nights: 1, adults: 1, status: 'Confirmed', source: 'Travel site' },
  { guest: 26, unit: 'F2', from: 0, nights: 3, adults: 4, status: 'Confirmed', breakfast: true, discount: 1000, paid: 10000 },

  // Coming up
  { guest: 27, unit: '201', from: 1, nights: 2, adults: 2, status: 'Confirmed' },
  { guest: 10, unit: '206', from: 2, nights: 1, adults: 2, status: 'Cancelled' },
  { guest: 28, unit: '105', from: 2, nights: 3, adults: 2, status: 'Confirmed', source: 'Agent', paid: 3000 },
  { guest: 6, unit: 'E4', from: 3, nights: 2, adults: 2, status: 'Cancelled', paid: 5000 }, // refund requested below
  { guest: 29, unit: 'E3', from: 3, nights: 2, adults: 3, status: 'Confirmed', paid: 4000 },
  { guest: 30, unit: 'F3', from: 4, nights: 2, adults: 6, status: 'Confirmed', source: 'Travel site', paid: 8000 },
  { guest: 1, unit: 'E2', from: 5, nights: 2, adults: 2, status: 'Confirmed', paid: 4000 }, // returning guest
  { guest: 3, unit: '202', from: 6, nights: 2, adults: 2, status: 'Confirmed' },
  { guest: 12, unit: 'S3', from: 7, nights: 3, adults: 2, children: 1, status: 'Confirmed', paid: 5000 },
  { guest: 9, unit: '106', from: 9, nights: 1, adults: 2, status: 'Confirmed' },
  { guest: 5, unit: 'F1', from: 10, nights: 2, adults: 4, children: 1, status: 'Confirmed', paid: 10000 },
]

// Other adults in the party, for the ID records.
const companions = ['Asha', 'Rahul', 'Sunita', 'Amit', 'Leela', 'Varun', 'Geeta']
const idTypes: IdType[] = ['Aadhaar', 'Driving licence', 'Passport', 'Voter ID']
const modes: PaymentMode[] = ['UPI', 'Cash', 'Card', 'Bank']

// opening quantity, then what was used or damaged since
const stockList: [name: string, unit: string, low: number, opening: number, used: number, damaged?: number][] = [
  ['Bath towels', 'pieces', 30, 80, 12, 3],
  ['Bed sheets', 'pieces', 30, 90, 20, 2],
  ['Pillow covers', 'pieces', 40, 100, 24],
  ['Bath soap', 'pieces', 50, 200, 164], // low
  ['Shampoo sachets', 'pieces', 50, 250, 120],
  ['Toilet rolls', 'rolls', 30, 120, 65],
  ['Drinking water', 'bottles', 48, 240, 150],
  ['Tea bags', 'pieces', 60, 300, 140],
  ['Coffee sachets', 'pieces', 60, 300, 110],
  ['Sugar sachets', 'pieces', 100, 500, 220],
  ['Laundry powder', 'kg', 5, 25, 21], // low
  ['Light bulbs', 'pieces', 10, 30, 6, 2],
  ['Firewood', 'kg', 40, 200, 90],
]

const staffList: [name: string, role: string, shift: 'Morning' | 'Evening' | 'Night'][] = [
  ['Sunil Tambe', 'Manager', 'Morning'],
  ['Rekha Pawar', 'Receptionist', 'Morning'],
  ['Ajay Lokhande', 'Receptionist', 'Evening'],
  ['Mangal Shinde', 'Housekeeping', 'Morning'],
  ['Savita Mane', 'Housekeeping', 'Morning'],
  ['Prakash Koli', 'Housekeeping', 'Evening'],
  ['Dinesh Thakur', 'Cook', 'Morning'],
  ['Raju Waghmare', 'Maintenance', 'Morning'],
  ['Bharat Salvi', 'Security', 'Night'],
  ['Vijay Dalvi', 'Gardener', 'Morning'], // has left
]

/** The full starting data, dated around `today`. Returns fresh objects on every call. */
export function sampleData(today: ISODate): Data {
  const day = (offset: number) => addDays(today, offset)

  const settings: Settings = {
    resortName: 'Sagar Resort',
    resort: startingResort,
    demoDate: today,
    roomGstLow: 5,
    roomGstHigh: 18,
    roomGstLimit: rs(7500),
    discountLimit: 15,
    extraBedPrice: rs(1000),
    extras,
    twoSidedIds: startingTwoSided,
  }

  const bookings: Booking[] = []
  const guestIds: GuestId[] = []
  const charges: Charge[] = []
  const payments: Payment[] = []

  rows.forEach((r, i) => {
    const type = typeOf(r.unit)
    const booking: Booking = {
      id: `SR-${1001 + i}`,
      guestId: `g${r.guest}`,
      unitId: r.unit,
      checkIn: day(r.from),
      checkOut: day(r.from + r.nights),
      adults: r.adults,
      children: r.children ?? 0,
      mealPlan: r.breakfast ? 'With breakfast' : 'Room only',
      pricePerNight: r.breakfast ? type.withBreakfastPrice : type.roomOnlyPrice,
      discountPerNight: rs(r.discount ?? 0),
      extraBedPerNight: r.extraBed ? settings.extraBedPrice : 0,
      source: r.source ?? 'Phone',
      status: r.status,
    }
    bookings.push(booking)

    const ownCharges = (r.extras ?? []).map((e, n): Charge => ({
      id: `c${i + 1}-${n + 1}`,
      bookingId: booking.id,
      date: booking.checkIn,
      description: e.name,
      amount: e.price,
      gstRate: e.gstRate,
    }))
    charges.push(...ownCharges)

    if (r.status === 'Checked-in' || r.status === 'Checked-out') {
      for (let a = 0; a < r.adults; a++) {
        const name = guestList[r.guest - 1][0]
        guestIds.push({
          id: `id${i + 1}-${a + 1}`,
          bookingId: booking.id,
          name: a === 0 ? name : `${companions[(i + a) % companions.length]} ${name.split(' ')[1]}`,
          idType: idTypes[(i + a) % idTypes.length],
          last4: String(1000 + ((i * 731 + a * 377) % 9000)),
        })
      }
    }

    if (r.paid) {
      const mode = modes[i % modes.length]
      const paidOn =
        r.status === 'Checked-out' ? r.from + r.nights : r.source === 'Walk-in' ? r.from : Math.min(r.from, 0) - 3
      payments.push({
        id: `p${i + 1}`,
        bookingId: booking.id,
        date: day(paidOn),
        amount: r.paid === 'full' ? calculateBill(booking, ownCharges, [], settings).total : rs(r.paid),
        mode,
        reference: mode === 'Cash' ? '' : `DEMO${5001 + i}`,
        kind: 'Received',
      })
    }
  })

  // ₹5,000 advance on a cancelled booking: ₹2,000 kept, ₹3,000 waiting for the owner.
  // ponytail: 0% GST on the cancellation charge until the CA answers.
  const cancelled = bookings.find((b) => b.status === 'Cancelled' && b.guestId === 'g6')!
  charges.push({ id: 'c-cancel', bookingId: cancelled.id, date: today, description: 'Cancellation charge', amount: rs(2000), gstRate: 0 })
  payments.push({ id: 'p-refund', bookingId: cancelled.id, date: today, amount: rs(3000), mode: 'UPI', reference: '', kind: 'Refunded', approval: 'Requested' })

  const stockMovements = stockList.flatMap(([, , , opening, used, damaged], i): StockMovement[] => {
    const itemId = `s${i + 1}`
    const moves: StockMovement[] = [
      { id: `${itemId}-1`, itemId, date: day(-30), quantity: opening, reason: 'Stock in' },
      { id: `${itemId}-2`, itemId, date: day(-3), quantity: -used, reason: 'Used' },
    ]
    if (damaged) moves.push({ id: `${itemId}-3`, itemId, date: day(-1), quantity: -damaged, reason: 'Damaged' })
    return moves
  })

  const staff = staffList.map(([name, role, shift], i) => ({
    id: `e${i + 1}`,
    name,
    role,
    shift,
    mobile: `55500002${String(i + 1).padStart(2, '0')}`,
    active: name !== 'Vijay Dalvi',
  }))

  const data: Data = {
    log: [],
    settings,
    roomTypes,
    roomSpecs: startingSpecs,
    units: unitIds.map((id) => ({ id, roomTypeId: typeOf(id).id, clean: !dirtyUnits.includes(id), specIds: [] })),
    repairBlocks: [{ id: 'r1', unitId: '206', from: day(-1), to: day(3), reason: 'AC repair' }],
    jobs: [],
    guests: guestList.map(([name, notes = ''], i) => ({
      id: `g${i + 1}`,
      name,
      mobile: `55500001${String(i + 1).padStart(2, '0')}`,
      notes,
    })),
    bookings,
    guestIds,
    idDocuments: [],
    charges,
    payments,
    stockItems: stockList.map(([name, unitOfMeasure, lowStockLevel], i) => ({ id: `s${i + 1}`, name, unitOfMeasure, lowStockLevel })),
    stockMovements,
    staff,
    // 8 of the 9 active staff are present today
    attendance: staff.filter((p) => p.active).map((p) => ({ staffId: p.id, date: today, present: p.name !== 'Prakash Koli' })),
  }
  return structuredClone(closeOldBookings(data))
}
