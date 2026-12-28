// Who is drawn at the resort, from the bookings. Nothing here is saved with the records.

import { addDays, nightsBetween, occupant, openJob, todaySummary } from '../rules.ts'
import { roomsOn, type RoomNow } from '../property.ts'
import type { Booking, Data } from '../types.ts'

/** Seven, unlike the building view: a guest due today is shown apart from one due later. */
export type State = 'Available' | 'Occupied' | 'Reserved' | 'Housekeeping' | 'Checkout due' | 'Maintenance' | 'Check-in pending'
export const states: State[] = ['Available', 'Occupied', 'Reserved', 'Check-in pending', 'Checkout due', 'Housekeeping', 'Maintenance']

/** A free room with a booking in the next week is blue, but it can still be sold until then. */
export type RoomInfo = { now: RoomNow; state: State; people: number; upcoming?: Booking; /** Whoever cleans or repairs it. */ worker?: string }

/** Days ahead that a booking shows at the resort. */
const soon = 7

/** The rooms today, or on another day. Then a room is reserved only if that very night is booked, and cleaning is not known. */
export function roomsNow(data: Data, date = data.settings.demoDate): Map<string, RoomInfo> {
  const today = data.settings.demoDate
  if (date !== today)
    return new Map(
      [...roomsOn(data, date)].map(([id, now]) => {
        const state = now.look === 'Checkout pending' ? 'Checkout due' : now.look
        const inside = state === 'Occupied' || state === 'Checkout due'
        return [id, { now, state, people: inside && now.booking ? now.booking.adults + now.booking.children : 0, upcoming: now.next }]
      }),
    )
  const ahead = new Map<string, Booking>()
  for (const b of data.bookings) {
    if (b.status !== 'Confirmed' || b.checkIn <= today || b.checkIn > addDays(today, soon)) continue
    const known = ahead.get(b.unitId)
    if (!known || b.checkIn < known.checkIn) ahead.set(b.unitId, b)
  }
  return new Map(
    [...roomsOn(data, today)].map(([id, now]) => {
      const upcoming = now.next ?? ahead.get(id)
      const state: State =
        now.look === 'Reserved' ? 'Check-in pending' : now.look === 'Checkout pending' ? 'Checkout due' : now.look === 'Available' && upcoming ? 'Reserved' : now.look
      const people = now.booking?.status === 'Checked-in' ? now.booking.adults + now.booking.children : 0
      const kind = state === 'Housekeeping' ? 'Cleaning' : state === 'Maintenance' ? 'Repair' : undefined
      const job = kind && openJob(data, id, kind)
      return [id, { now, state, people, upcoming, worker: job && data.staff.find((s) => s.id === job.staffId)?.name }]
    }),
  )
}

export type Person = { key: string; bookingId: string; room: string; index: number; child: boolean }

/** One for every registered guest, adults first. */
export const peopleOf = (b: Booking): Person[] =>
  Array.from({ length: b.adults + b.children }, (_, index) => ({ key: `${b.id}/${index}`, bookingId: b.id, room: b.unitId, index, child: index >= b.adults }))

/** The guest who booked, then whoever's ID was taken, then a number. */
export function personName(data: Data, b: Booking, index: number): string {
  const lead = data.guests.find((g) => g.id === b.guestId)?.name ?? 'Guest'
  if (!index) return lead
  if (index >= b.adults) return `Child ${index - b.adults + 1} of ${lead}`
  return data.guestIds.filter((i) => i.bookingId === b.id)[index]?.name || `Guest ${index + 1} with ${lead}`
}

// ---------- Where each party is ----------

/** Booked but not checked in, at the desk to check in, in the room, at the desk to pay, or not here. */
export type Place = 'booked' | 'desk' | 'room' | 'paying' | 'away'
/** Marked by staff in the resort view, on this computer only. It moves the people on the screen and nothing else. */
export type Marks = Record<string, 'arrived' | 'leaving'>
export type Party = { booking: Booking; place: Exclude<Place, 'away'>; people: Person[]; later?: boolean }

/** Everyone with a room, and those who have booked one: the whole party when it is due, and until then whoever booked it. */
export function partiesOf(data: Data, marks: Marks, date = data.settings.demoDate): Party[] {
  if (date !== data.settings.demoDate)
    return [...roomsNow(data, date).values()].flatMap(({ people, now: { booking } }) => (people && booking ? [{ booking, place: 'room' as const, people: peopleOf(booking) }] : []))
  const parties: Party[] = []
  const booked: Party[] = []
  const today = data.settings.demoDate
  for (const booking of data.bookings) {
    // One room holds one party, so two bookings can never fill the same beds
    if (booking.status === 'Checked-in' && occupant(data, booking.unitId)?.id === booking.id)
      parties.push({ booking, place: marks[booking.id] === 'leaving' ? 'paying' : 'room', people: peopleOf(booking) })
    else if (booking.status !== 'Confirmed') continue
    else if (booking.checkIn > today) {
      if (booking.checkIn <= addDays(today, soon)) booked.push({ booking, place: 'booked', people: peopleOf(booking).slice(0, 1), later: true })
    } else if (marks[booking.id] === 'arrived') parties.push({ booking, place: 'desk', people: peopleOf(booking) })
    else booked.push({ booking, place: 'booked', people: peopleOf(booking) })
  }
  // The first to come get the seats
  return [...parties, ...booked.toSorted((a, b) => a.booking.checkIn.localeCompare(b.booking.checkIn))]
}

/** Marks for bookings that have moved on are dropped. */
export const keepMarks = (data: Data, marks: Marks): Marks =>
  Object.fromEntries(
    Object.entries(marks).filter(([id, mark]) => {
      const status = data.bookings.find((b) => b.id === id)?.status
      return status === (mark === 'arrived' ? 'Confirmed' : 'Checked-in')
    }),
  )

/** What was on the screen last time, to tell who has come, gone or ordered food since. */
export type Seen = { date: string; parties: Record<string, { place: Place; room: string; adults: number; children: number }>; food: Record<string, number> }

export function seenNow(data: Data, parties: Party[], date = data.settings.demoDate): Seen {
  const names = new Set(data.settings.extras.filter((e) => e.food).map((e) => e.name))
  const here = new Set(parties.map((p) => p.booking.id))
  const food: Seen['food'] = {}
  for (const c of data.charges) if (here.has(c.bookingId) && names.has(c.description.replace(/ × \d+$/, ''))) food[c.bookingId] = (food[c.bookingId] ?? 0) + 1
  return {
    date,
    parties: Object.fromEntries(parties.map(({ booking: b, place }) => [b.id, { place, room: b.unitId, adults: b.adults, children: b.children }])),
    food,
  }
}

/** Fresh sample records, or a first look, are not a crowd arriving: beyond this many at once, everyone is just put in place. */
export const mostMoves = 8
export function movesBetween(before: Seen | undefined, now: Seen): { id: string; from: Place; to: Place }[] {
  if (!before || before.date !== now.date) return []
  const ids = new Set([...Object.keys(before.parties), ...Object.keys(now.parties)])
  const moves = [...ids].map((id) => ({ id, from: before.parties[id]?.place ?? 'away', to: now.parties[id]?.place ?? 'away' })).filter((m) => m.from !== m.to)
  return moves.length > mostMoves ? [] : moves
}

/** Today at a glance, for the owner's room: who comes and goes, and how many rooms are in each state. */
export function todayStatus(data: Data, rooms: Map<string, RoomInfo>) {
  const s = todaySummary(data)
  const count = Object.fromEntries(states.map((state) => [state, 0])) as Record<State, number>
  for (const { state } of rooms.values()) count[state]++
  return { checkedIn: s.arrived, toCome: s.arrivals, checkedOut: s.left, toLeave: s.departures, guests: s.guests, count }
}

/** How much of the stay is left, in words. */
export function leftOf(data: Data, b: Booking): string {
  const n = nightsBetween(data.settings.demoDate, b.checkOut)
  const nights = Math.abs(n) === 1 ? '' : 's'
  return n > 0 ? `${n} night${nights} left` : n === 0 ? 'Leaves today' : `${-n} day${nights} late`
}
