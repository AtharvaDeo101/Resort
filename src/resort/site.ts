// Where everything stands at the resort, and the way from one place to another. Metres; +x is right, +z is towards the road.

import type { Block } from '../types.ts'

export type Point = [x: number, y: number, z: number]

export const pitch = 4.7
export const inside = 5.4
export const gallery = 1.6
export const rise = 3.3
/** Each floor stands this much further back than the one below, like steps, so no floor hides another. */
export const setback = inside + gallery
export const base = 0.15
/** Where a room's door is, from the middle of the room. */
export const doorAt = 1.55

export type Spot = { id: string; block: string; floor: number; x: number; y: number; z: number; cottage: boolean }
export type House = { id: string; name: string; x0: number; x1: number; floors: { name: string; from: number; to: number; gaps: number[] }[] }
export type Site = { spots: Spot[]; houses: House[]; cottages: { id: string; name: string; x: number }[]; x0: number; x1: number; back: number }

export const reception = { x: 0, z: 20, wide: 20, deep: 10 }
export const restaurant = { x: -27, z: 20, wide: 17, deep: 11 }
export type Area = 'reception' | 'restaurant' | 'inventory' | 'owner'
/** The room beside the reception where the stock is kept. */
export const store = { x: -14.4, z: 19.6, wide: 6.4, deep: 8.4 }
/** The owner's room, on the other side of the reception. */
export const office = { x: 14.9, z: 19.6, wide: 6.4, deep: 8.4 }
export const areas: Record<Area, { x: number; z: number; wide: number; deep: number }> = { reception, restaurant, inventory: store, owner: office }
export const pool = { x: 35, z: 20, wide: 20, deep: 10 }
export const promenade = 9.5
export const gate = { x: 8, z: 52 }
export const road = 60

export function siteOf(layout: Block[]): Site {
  const spots: Spot[] = []
  const houses: House[] = []
  const cottages: Site['cottages'] = []
  let left = 0
  let back = 0
  for (const b of layout) {
    if (b.kind === 'Cottages') {
      const from = left
      let widest = left
      b.floors.forEach((f, row) => {
        f.rooms.forEach((id, i) => {
          const x = from + 5 + i * 9.5
          widest = Math.max(widest, x + 5)
          if (id) spots.push({ id, block: b.id, floor: row, x, y: base, z: -row * 13, cottage: true })
        })
        back = Math.min(back, -row * 13 - 5)
      })
      cottages.push({ id: b.id, name: b.name, x: (from + widest) / 2 })
      left = widest + 3
    } else {
      const across = Math.max(...b.floors.map((f) => f.rooms.length))
      const x0 = left + 4
      b.floors.forEach((f, floor) =>
        f.rooms.forEach((id, i) => {
          if (id) spots.push({ id, block: b.id, floor, x: x0 + pitch * (i + 0.5), y: base + floor * rise, z: -floor * setback, cottage: false })
        }),
      )
      houses.push({
        id: b.id, name: b.name, x0, x1: x0 + across * pitch,
        floors: b.floors.map((f) => ({ name: f.name, from: x0, to: x0 + f.rooms.length * pitch, gaps: f.rooms.flatMap((id, i) => (id ? [] : [x0 + pitch * (i + 0.5)])) })),
      })
      back = Math.min(back, -b.floors.length * setback)
      left = x0 + across * pitch + 7
    }
  }
  // The middle of the rooms stands behind the reception
  const shift = -(left - 3) / 2
  for (const s of spots) s.x += shift
  for (const h of houses) {
    h.x0 += shift
    h.x1 += shift
    for (const f of h.floors) {
      f.from += shift
      f.to += shift
      f.gaps = f.gaps.map((x) => x + shift)
    }
  }
  for (const c of cottages) c.x += shift
  const half = Math.max(52, -shift + 10)
  return { spots, houses, cottages, x0: -half, x1: half, back }
}

/** From a room's own measurements to the resort's. */
export const placed = (s: Spot, x: number, z: number): Point => [s.x + x, s.y, s.z + z]

/** Just outside the door, then just inside it. */
export const threshold = (s: Spot): Point[] => [placed(s, doorAt, inside / 2 + 0.75), placed(s, doorAt, inside / 2 - 0.5)]

/** From the walk along the front, up the stairs at the side of the building, and along the floor to the door. */
export function wayToRoom(site: Site, s: Spot): Point[] {
  if (s.cottage) {
    const side = s.x - 4.75
    const front = s.z + inside / 2 + 2
    return [...(s.floor ? ([[side, 0, promenade], [side, 0, front]] as Point[]) : ([[s.x + doorAt, 0, promenade]] as Point[])), [s.x + doorAt, 0, front], ...threshold(s)]
  }
  const house = site.houses.find((h) => h.id === s.block)!
  const stairs = house.x0 - 1.6
  const outside = (floor: number) => -floor * setback + inside / 2 + 0.75
  return [[stairs, 0, promenade], [stairs, base, outside(0)], ...(s.floor ? ([[stairs, s.y, outside(s.floor)]] as Point[]) : []), ...threshold(s)]
}

const lobbyBack: Point[] = [[4, 0.1, reception.z - 3.4], [4, 0, reception.z - reception.deep / 2 - 1.2], [4, 0, promenade]]
export const deskToRoom = (site: Site, s: Spot): Point[] => [[1, 0.1, 19.4], ...lobbyBack, ...wayToRoom(site, s)]
export const roomToDesk = (site: Site, s: Spot): Point[] => deskToRoom(site, s).toReversed()
export const kitchenToRoom = (site: Site, s: Spot): Point[] => [
  [restaurant.x + 5, 0.1, restaurant.z - 3], [restaurant.x + 5, 0, restaurant.z - restaurant.deep / 2 - 1], [restaurant.x + 5, 0, promenade], ...wayToRoom(site, s),
]
export const lobbyDoor: Point[] = [[0, 0, reception.z + reception.deep / 2 + 1.5], [0, 0.1, reception.z + reception.deep / 2 - 1]]

// ---------- Vehicles. They keep to the left, come in from the left and go out to the right, so none crosses another ----------

export const stopAt: Point = [0, 0, 31]
export const bays: Point[] = [...Array.from({ length: 8 }, (_, i): Point => [15.5 + i * 3, 0, 43]), ...Array.from({ length: 8 }, (_, i): Point => [-13.5 - i * 3, 0, 43])]
const through: Point = [gate.x - 1.8, 0, gate.z]
export const driveIn: Point[] = [[-120, 0, road - 1.8], [gate.x - 6, 0, road - 1.8], [gate.x - 2.6, 0, road - 3.4], through, [gate.x - 1.8, 0, 35], [gate.x - 3.4, 0, 31.8], [gate.x - 6, 0, 31], stopAt]
export const stopToBay = (bay: Point): Point[] => [stopAt, [-9, 0, 31], [-11.5, 0, 32.4], [-11.5, 0, 35.6], [-9, 0, 37], [bay[0] + (bay[0] < 0 ? 2.4 : -2.4), 0, 37], [bay[0], 0, 39.4], bay]
export const bayToStop = (bay: Point): Point[] => [bay, [bay[0], 0, 39.4], [bay[0] + (bay[0] < 0 ? 2.4 : -2.4), 0, 37], [2, 0, 37], [4.6, 0, 34], [2.6, 0, 31], stopAt]
export const driveOut: Point[] = [
  stopAt, [-9, 0, 31], [-11.5, 0, 32.4], [-11.5, 0, 35.6], [-9, 0, 37], [gate.x - 0.8, 0, 37], [gate.x + 1.8, 0, 39.4], [gate.x + 1.8, 0, gate.z],
  [gate.x + 2.6, 0, road - 3.4], [gate.x + 6, 0, road - 1.8], [120, 0, road - 1.8],
]

/** Where each party stands at the desk, then where the rest wait. */
export const queue: Point[] = [[-7, 0.1, 19.4], [-3.4, 0.1, 19.4], [-7, 0.1, 22.2], [-3.4, 0.1, 22.2], [0.3, 0.1, 20.4], [0.3, 0.1, 22.8]]
/** Sofas for those who wait: the middle of each, the way it faces, and the way to it from the front door. */
export const sofas: { x: number; z: number; turn: number; via: [number, number][] }[] = [
  { x: 7.2, z: 20.85, turn: 0, via: [[4.4, 21.8]] },
  { x: 7.2, z: 24.05, turn: Math.PI, via: [[4.4, 23.15]] },
  { x: -3.9, z: 24.4, turn: Math.PI, via: [] },
  { x: -7.2, z: 24.4, turn: Math.PI, via: [] },
  { x: 7.3, z: 18.2, turn: 0, via: [[4.6, 22], [4.6, 19.1]] },
  { x: 7.3, z: 15.65, turn: 0, via: [[4.6, 22], [4.6, 16.5]] },
  { x: -9.35, z: 20.9, turn: Math.PI / 2, via: [[-8.3, 23.4]] },
]
export const chairs: { at: Point; turn: number; via: Point[] }[] = sofas.flatMap(({ x, z, turn, via }) =>
  [-1, 0, 1].map((k) => {
    const [ahead, side] = [[Math.sin(turn), Math.cos(turn)], [Math.cos(turn), -Math.sin(turn)]]
    const out = (far: number): Point => [x + side[0] * k + ahead[0] * far, 0.1, z + side[1] * k + ahead[1] * far]
    return { at: out(0.15), turn, via: [...via.map(([a, b]): Point => [a, 0.1, b]), out(0.9)] }
  }),
)
