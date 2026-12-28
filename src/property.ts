// Where each room is on the property, and what it is like on a date. The 3D and floor views are drawn from these.

import { can, heldUntil, type Result } from './rules.ts'
import type { Block, Booking, Data, ISODate, RepairBlock, Role, Unit } from './types.ts'

/**
 * One building, for a property nobody has laid out yet. 101 and 107 go on floor 1, 203 on floor 2. Numbers such as E12
 * say nothing about the floor, so those rooms fill the building up in order, about twice as wide as it is high.
 */
function guessLayout(data: Data): Block[] {
  if (!data.units.length) return []
  const floors: string[][] = []
  const rest: string[] = []
  for (const type of data.roomTypes)
    for (const { id } of data.units.filter((u) => u.roomTypeId === type.id)) {
      const floor = /^[1-9]\d\d$/.test(id) ? Number(id[0]) - 1 : -1
      if (floor < 0) rest.push(id)
      else (floors[floor] ??= []).push(id)
    }
  const across = Math.max(...floors.map((f) => f?.length ?? 0), Math.ceil(Math.sqrt(data.units.length * 2.05)))
  for (let i = 0; rest.length; i++) {
    floors[i] ??= []
    floors[i].push(...rest.splice(0, Math.max(0, across - floors[i].length)))
  }
  return [{ id: 'main', name: data.settings.resortName, kind: 'Building', floors: Array.from(floors, (rooms, i) => ({ name: `Floor ${i + 1}`, rooms: rooms ?? [] })).filter((f) => f.rooms.length) }]
}

/**
 * The owner's layout, or a guess. A room that is gone is left out. One not placed yet stands at the end of the floor
 * that has the most of its type, so a room added in Settings shows at once.
 */
export function propertyOf(data: Data): Block[] {
  const saved = data.settings.layout
  if (!saved?.length) return guessLayout(data)
  const typeOf = new Map(data.units.map((u) => [u.id, u.roomTypeId]))
  const blocks = saved.map((b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, rooms: f.rooms.filter((id) => !id || typeOf.has(id)) })) }))
  const placed = new Set(blocks.flatMap((b) => b.floors.flatMap((f) => f.rooms)))
  for (const unit of data.units) {
    if (placed.has(unit.id)) continue
    const floors = blocks.flatMap((b) => b.floors)
    const alike = (rooms: string[]) => rooms.filter((id) => typeOf.get(id) === unit.roomTypeId).length
    floors.reduce((best, f) => (alike(f.rooms) >= alike(best.rooms) ? f : best)).rooms.push(unit.id)
  }
  return blocks
}

export const unplaced = (data: Data, layout: Block[]): string[] => {
  const placed = new Set(layout.flatMap((b) => b.floors.flatMap((f) => f.rooms)))
  return data.units.map((u) => u.id).filter((id) => !placed.has(id))
}

/** "101, 102, -, 103" from left to right. A dash is a gap, such as the stairs or a lift. */
export const readRooms = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((id) => (/^-+$/.test(id) ? '' : id.toUpperCase()))
export const writeRooms = (rooms: string[]) => rooms.map((id) => id || '-').join(', ')

export function saveLayout(data: Data, layout: Block[] | undefined, role: Role): Result {
  if (!can(role, 'settings')) return { ok: false, reason: 'Only the owner can change the building layout' }
  if (!layout) return { ok: true, data: { ...data, settings: { ...data.settings, layout: undefined } } }
  const refuse = (reason: string): Result => ({ ok: false, reason })
  const tidy = layout.map((b) => ({ ...b, name: b.name.trim(), floors: b.floors.map((f) => ({ ...f, name: f.name.trim() })) }))
  if (!tidy.length) return refuse('Keep at least one building')
  if (tidy.some((b) => !b.name)) return refuse('Enter a name for every building')
  const seen = new Set<string>()
  for (const { name, floors } of tidy) {
    if (!floors.length) return refuse(`Add a floor to ${name}`)
    for (const floor of floors) {
      if (!floor.name) return refuse(`Enter a name for every floor of ${name}`)
      if (!floor.rooms.some(Boolean)) return refuse(`Enter the rooms of ${floor.name} in ${name}`)
      for (const id of floor.rooms) {
        if (!id) continue
        if (!data.units.some((u) => u.id === id)) return refuse(`There is no room ${id}. Add it under Rooms first`)
        if (seen.has(id)) return refuse(`${id} is in the layout twice`)
        seen.add(id)
      }
    }
  }
  return { ok: true, data: { ...data, settings: { ...data.settings, layout: tidy } } }
}

// ---------- What a room is like ----------

export type Look = 'Available' | 'Occupied' | 'Reserved' | 'Housekeeping' | 'Maintenance' | 'Checkout pending'
export const looks: Look[] = ['Available', 'Occupied', 'Reserved', 'Housekeeping', 'Maintenance', 'Checkout pending']

export type RoomNow = {
  unit: Unit
  look: Look
  /** The guest in the room, or else the one it is held for. */
  booking?: Booking
  /** Someone else due to arrive on this day, while the room is still in use. */
  next?: Booking
  repair?: RepairBlock
}

/** Every room on one day. Cleaning is only known for today. */
export function roomsOn(data: Data, date: ISODate): Map<string, RoomNow> {
  const today = data.settings.demoDate
  const inside = new Map<string, Booking>()
  const expected = new Map<string, Booking>()
  for (const b of data.bookings) {
    const stays = b.checkIn <= date && heldUntil(data, b) > date
    if (b.status === 'Confirmed' && stays && date >= today) expected.set(b.unitId, b)
    // Today, whoever is checked in is in the room, even on the day they leave
    else if (b.status === 'Checked-in' && (stays || date === today || (date > today && b.checkOut === date))) inside.set(b.unitId, b)
    else if (b.status === 'Checked-out' && stays && date < today) inside.set(b.unitId, b)
  }
  const repairs = new Map(data.repairBlocks.filter((r) => r.from <= date && r.to > date).map((r) => [r.unitId, r]))
  return new Map(
    data.units.map((unit) => {
      const [guest, next, repair] = [inside.get(unit.id), expected.get(unit.id), repairs.get(unit.id)]
      const leaving = guest?.status === 'Checked-in' && guest.checkOut <= date
      const now = (): RoomNow => {
        // On a day to come, a guest leaving that morning matters less than the one arriving
        if (guest && !(leaving && date > today && (next || repair))) return { unit, look: leaving ? 'Checkout pending' : 'Occupied', booking: guest, next }
        if (repair) return { unit, look: 'Maintenance', repair, next }
        if (date === today && !unit.clean) return { unit, look: 'Housekeeping', next }
        return next ? { unit, look: 'Reserved', booking: next } : { unit, look: 'Available' }
      }
      return [unit.id, now()]
    }),
  )
}

/**
 * For counting and filtering, by the same rule as `hasStatus`. A guest about to check out still occupies the room, and a
 * room waiting for its next guest is reserved even while it is in use, so some rooms count twice.
 */
export const hasLook = (room: RoomNow, look: Look) =>
  room.look === look || (look === 'Occupied' && room.look === 'Checkout pending') || (look === 'Reserved' && !!room.next)

export const countLook = (rooms: Iterable<RoomNow>, look: Look) => [...rooms].filter((r) => hasLook(r, look)).length

/** Guests due in and out on a day, and how many of them have already come or gone. */
export function movesOn(data: Data, date: ISODate) {
  const today = data.settings.demoDate
  const real = data.bookings.filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')
  // Today also has everyone who is late
  const on = (due: ISODate, waiting: boolean) => due === date || (date === today && waiting && due < date)
  const ins = real.filter((b) => on(b.checkIn, b.status === 'Confirmed'))
  const outs = real.filter((b) => on(b.checkOut, b.status === 'Checked-in'))
  return {
    ins: ins.length,
    came: ins.filter((b) => b.status !== 'Confirmed').length,
    outs: outs.length,
    left: outs.filter((b) => b.status === 'Checked-out').length,
  }
}
