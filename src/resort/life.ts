// Who is where and where they are going. It follows the records: it never changes one.

import { Vector3 } from 'three'
import { activitiesFor, type Activity, activityName, chance, phaseOf, spell } from './clock.ts'
import { type Body, type Doing, type Look, lookFor, uniform } from './figures.ts'
import type { Booking } from '../types.ts'
import { movesBetween, peopleOf, type Party, type Place, type RoomInfo, type Seen } from './guests.ts'
import {
  bays, bayToStop, chairs, deskToRoom, driveIn, driveOut, gate, inside, kitchenToRoom, lobbyDoor, office, placed, type Point, pool, promenade, queue, reception, restaurant, road, store,
  roomToDesk, type Site, type Spot, stopAt, stopToBay,
} from './site.ts'

export type Person = Body & {
  id: string
  kind: 'guest' | 'staff' | 'scenery'
  /** For the card beside the pointer. */
  title: string
  bookingId?: string
  index?: number
  room?: string
}
type Step = { path: Point[]; speed: number; hint?: Doing } | { do: Doing; for: number; turn?: number } | { call: () => void }
type Agent = Person & { steps: Step[]; leg: number; left: number; slot?: string; chair?: number }
export type Vehicle = { id: string; at: Vector3; turn: number; colour: string; lights: boolean; bike?: boolean; speed: number; path: Point[]; leg: number; done?: () => void; bay?: number; waits?: boolean }

const v = (p: Point) => new Vector3(...p)
const paints = ['#e9ebee', '#8f1d22', '#20344f', '#c3c8cd', '#33373c', '#5c6f63', '#f4f3ef', '#7a838c']
const hash = (text: string) => [...text].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 7) >>> 0

// ---------- Places inside a room ----------

type Seat = { at: [x: number, y: number, z: number]; turn: number; seat?: number; via: [number, number][] }
const right = -Math.PI / 2
const hub: [number, number] = [0.15, 1.75]
const seats: Record<string, Seat> = {
  desk: { at: [1.3, 0, -inside / 2 + 1.12], turn: Math.PI, seat: 0.47, via: [[0.35, 0.6], [0.55, -1]] },
  sofa1: { at: [1.72, 0, -0.05], turn: right, seat: 0.5, via: [[0.32, 0.4]] },
  sofa2: { at: [1.72, 0, 0.88], turn: right, seat: 0.5, via: [[0.32, 1.1]] },
  bed1: { at: [-1.42, 0.52, -1.75], turn: 0, via: [[-0.9, 0.35]] },
  bed2: { at: [-0.54, 0.52, -1.75], turn: 0, via: [[-0.3, 0.2]] },
  // The foot of the bed
  foot: { at: [-0.95, 0, -0.32], turn: 0, seat: 0.52, via: [[-0.6, 0.6]] },
  floor: { at: [-0.75, 0, 0.75], turn: -1.2, via: [] },
  open: { at: [0, 0, 2.05], turn: 0.3, via: [] },
  rail1: { at: [-1.3, 0, inside / 2 + 1.12], turn: 0, via: [[1.55, 2], [1.55, 3.3]] },
  rail2: { at: [-0.3, 0, inside / 2 + 1.12], turn: 0, via: [[1.55, 2], [1.55, 3.3]] },
}
const wants: Record<Activity, string[]> = {
  laptop: ['desk'], tv: ['sofa1', 'sofa2', 'foot'], paper: ['sofa2', 'sofa1', 'foot'], talk: ['foot', 'sofa1', 'sofa2'], phone: ['open', 'floor', 'rail2'], tea: ['sofa2', 'sofa1', 'foot'],
  walk: ['open', 'floor'], window: ['desk', 'foot'], rest: ['bed1', 'bed2'], eat: ['sofa1', 'sofa2', 'foot'], balcony: ['rail1', 'rail2'], sleep: [], stretch: ['floor', 'open'], play: ['floor', 'open'],
}
/** Two in the bed, one on the sofa, then mattresses on the floor. */
const beds: { at: [number, number, number]; turn: number }[] = [
  { at: [-1.42, 0.58, -1.45], turn: 0 }, { at: [-0.54, 0.58, -1.45], turn: 0 }, { at: [1.75, 0.52, 0.42], turn: 0 }, { at: [-0.72, 0.14, 0.95], turn: right },
  { at: [-0.72, 0.14, 1.7], turn: right }, { at: [-0.72, 0.14, 0.2], turn: right }, { at: [-0.72, 0.14, 2.4], turn: right },
]

export function createLife(site: Site, changed: (doing: string) => void) {
  const spots = new Map(site.spots.map((s) => [s.id, s]))
  const agents = new Map<string, Agent>()
  const vehicles = new Map<string, Vehicle>()
  const parties = new Map<string, { party: Party; place: Place; busy: boolean; members: Agent[]; bay: number; slot: number; room: string }>()
  let rooms = new Map<string, RoomInfo>()
  let day = ''
  let hour = 12
  let now = 0
  let turn = 0
  let lamps = 0

  const agent = (id: string, kind: Person['kind'], title: string, look: Look, at: Point, facing = 0): Agent => {
    const a: Agent = { id, kind, title, look, at: v(at), turn: facing, doing: 'stand', clock: chance(hash(id)) * 60, walked: 0, lit: 0, steps: [], leg: 0, left: 0 }
    agents.set(id, a)
    return a
  }
  const go = (path: Point[], speed = 1.5, hint: Doing = 'go'): Step => ({ path, speed, hint })
  const act = (what: Doing, seconds = Infinity, facing?: number): Step => ({ do: what, for: seconds, turn: facing })
  const call = (fn: () => void): Step => ({ call: fn })
  const told = (a: Agent, ...steps: Step[]) => {
    a.steps = steps
    a.leg = 0
    a.left = 0
  }
  /** A little to the side and behind, so a family does not walk inside one another. */
  const beside = (path: Point[], i: number): Point[] => path.map(([x, y, z]) => [x + (i % 2 ? 0.34 : i ? -0.34 : 0), y, z + Math.floor(i / 2) * 0.3])
  /** Long ways are walked briskly, so staff need not wait long to see them arrive. */
  const pace = (path: Point[]) => Math.min(3.1, Math.max(1.5, path.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - path[i - 1][0], p[2] - path[i - 1][2]) : 0), 0) / 32))

  // ---------- Vehicles ----------

  const usedBay = () => new Set([...vehicles.values()].map((c) => c.bay))
  const freeBay = () => bays.findIndex((_, i) => !usedBay().has(i))
  const car = (id: string, at: Point, extra: Partial<Vehicle> = {}): Vehicle => {
    const c: Vehicle = { id, at: v(at), turn: 0, colour: paints[hash(id) % paints.length], lights: false, speed: 0, path: [], leg: 0, ...extra }
    vehicles.set(id, c)
    return c
  }
  /** Only one car at a time uses the place in front of the door. The others wait for it out of the way. */
  let atDoor: string | undefined
  const toDoor = (c: Vehicle, path: Point[], done: () => void) => {
    drive(c, path, done)
    c.waits = true
  }
  const fromDoor = (c: Vehicle, path: Point[], done?: () => void) => {
    drive(c, path, done)
    if (atDoor === c.id) atDoor = undefined
  }
  const drive = (c: Vehicle, path: Point[], done?: () => void) => {
    c.path = path
    c.leg = 1
    c.done = done
  }

  // ---------- Parties of guests ----------

  const membersOf = (id: string) => parties.get(id)?.members ?? []
  function settle(p: { party: Party; members: Agent[]; room: string }) {
    const spot = spots.get(p.room)
    if (!spot) return
    const doing = activitiesFor(hash(p.room), p.members.map((m) => m.look.height < 0.8), hour, turn)
    const taken = new Set<string>()
    p.members.forEach((a, i) => {
      if (doing[i] === 'sleep') {
        if (a.slot === `sleep${i}`) return
        const bed = beds[i % beds.length]
        const there = a.slot === undefined
        const walk = there ? [] : [go(route(spot, a, [[bed.at[0], bed.at[2] + 0.9]]), 1)]
        a.slot = `sleep${i}`
        told(a, ...walk, call(() => {
          a.at.set(spot.x + bed.at[0], spot.y + bed.at[1], spot.z + bed.at[2])
          a.turn = bed.turn
        }), act('sleep'))
        return
      }
      const name = wants[doing[i]].find((s) => !taken.has(s)) ?? Object.keys(seats).find((s) => !taken.has(s))!
      taken.add(name)
      const seat = seats[name]
      if (a.slot === name && a.doing === doing[i]) return
      const here = placed(spot, seat.at[0], seat.at[2])
      here[1] = spot.y + seat.at[1]
      const sit = call(() => {
        a.at.set(...here)
        a.seat = seat.seat
      })
      const fresh = a.slot === undefined
      const from = a.slot
      a.slot = name
      const doIt = doing[i] === 'walk' ? pacing(spot, a) : [act(doing[i], Infinity, seat.turn)]
      told(a, ...(fresh || from === name ? [] : [go(route(spot, a, seat.via, seats[from ?? '']?.via), 0.95)]), sit, ...doIt)
    })
  }
  const pacing = (spot: Spot, a: Agent): Step[] => [
    go([placed(spot, 0.2, 2.1), placed(spot, 0.25, 0.2)], 0.8), act('stand', 3), go([placed(spot, -0.6, 0.6), placed(spot, 0.2, 2.1)], 0.8), act('phone', 5, 0.4), call(() => a.slot === 'open' || a.slot === 'floor' ? a.steps.push(...pacing(spot, a)) : undefined),
  ]
  const route = (spot: Spot, a: Agent, to: [number, number][], from: [number, number][] = []): Point[] => {
    a.seat = undefined
    a.at.y = spot.y
    // Those outside come in by the door first
    const way = [...from.toReversed(), ...(a.at.z > spot.z + inside / 2 ? ([[1.55, 3.3], [1.55, 2]] as [number, number][]) : []), hub, ...to]
    return way.map(([x, z]) => placed(spot, x, z))
  }
  const stand = (slot: number, i: number): Point => {
    const [x, y, z] = queue[slot % queue.length]
    return [x + [0, 0.75, 0.05, 0.8, -0.7, 1.45][i % 6], y, z + [0, 0.1, 0.85, 0.9, 0.5, 0.55][i % 6]]
  }
  const freeSlot = () => {
    const used = new Set([...parties.values()].filter((p) => p.place === 'desk' || p.place === 'paying').map((p) => p.slot))
    for (let i = 0; ; i++) if (!used.has(i)) return i
  }

  const newParty = (party: Party, place: Place) => {
    const members: Agent[] = party.people.map((g) => {
      const a = agent(g.key, 'guest', '', lookFor(hash(g.key), g.child), stopAt)
      return Object.assign(a, { bookingId: g.bookingId, index: g.index, room: g.room })
    })
    const p = { party, place, busy: false, members, bay: -1, slot: 0, room: party.booking.unitId }
    parties.set(party.booking.id, p)
    return p
  }
  type Group = ReturnType<typeof newParty>
  const carOf = (p: Group) => vehicles.get(`car ${p.party.booking.id}`)
  const parkedCar = (p: Group) => {
    p.bay = freeBay()
    if (p.bay >= 0) car(`car ${p.party.booking.id}`, bays[p.bay], { bay: p.bay })
  }
  const takeChair = (a: Agent) => {
    const used = new Set([...agents.values()].map((o) => o.chair))
    const free = chairs.findIndex((_, i) => !used.has(i))
    a.chair = free < 0 ? undefined : free
    return a.chair === undefined ? undefined : chairs[a.chair]
  }
  const sitDown = (a: Agent, chair: (typeof chairs)[number]): Step[] => [
    call(() => {
      a.at.copy(v(chair.at))
      a.seat = 0.48
      a.carry = undefined
    }),
    act('sit', Infinity, chair.turn),
  ]
  /** Up from the sofa, and the way out from between the others. */
  const rise = (a: Agent): Point[] => {
    const chair = a.chair === undefined ? undefined : chairs[a.chair]
    a.chair = undefined
    a.seat = undefined
    a.hidden = false
    return chair ? chair.via.toReversed() : []
  }
  const seat = (p: Group) => {
    p.members.forEach((a, i) => {
      if (p.place === 'booked') {
        // Those who find no seat are in the list at reception
        const chair = takeChair(a)
        a.hidden = !chair
        told(a, ...(chair ? sitDown(a, chair) : []))
        return
      }
      a.carry = i < 2 ? 'bag' : undefined
      a.at.copy(v(stand(p.slot, i)))
      told(a, act('wait', Infinity, Math.PI + (i % 2 ? 0.25 : -0.2)))
    })
  }
  /** Straight to where they should be, with nothing to watch. */
  const put = (p: Group) => {
    if (p.place === 'booked') return seat(p)
    parkedCar(p)
    if (p.place === 'room') settle(p)
    else {
      p.slot = freeSlot()
      seat(p)
    }
  }
  const everyone = (p: Group, steps: (a: Agent, i: number) => Step[], then: () => void) => {
    p.busy = true
    let still = p.members.length
    p.members.forEach((a, i) => told(a, ...steps(a, i), call(() => {
      if (--still) return
      p.busy = false
      then()
    })))
  }

  /** Everyone stays sitting where they sat down. */
  const seated = (p: Group) => p.members.forEach((a) => a.chair !== undefined && told(a, ...sitDown(a, chairs[a.chair])))

  /** One move at a time. When it is over, it looks again at what the records say. */
  function next(p: Group, want: Place) {
    if (p.busy || p.place === want) return
    const spot = spots.get(p.room)
    const name = `room ${p.room}`
    const again = () => next(p, goal(p))
    const sits = want === 'booked'
    const waits = () => {
      if (!sits) p.members.forEach((a, i) => told(a, act('wait', Infinity, Math.PI + (i % 2 ? 0.25 : -0.2))))
      again()
    }
    /** To a sofa while they have only booked, else to the desk. */
    const toPlace = (a: Agent, i: number, from: Point[]): Step[] => {
      const chair = sits ? takeChair(a) : undefined
      if (sits && !chair) return [go(beside(from, i), 1.5), call(() => (a.hidden = true))]
      return [go([...beside(from, i), ...(chair ? chair.via : [stand(p.slot, i)])], 1.5), ...(chair ? sitDown(a, chair).slice(0, 1) : [])]
    }
    if (p.place === 'booked' && want === 'away') {
      // Cancelled, or did not come
      for (const a of p.members) agents.delete(a.id)
      parties.delete(p.party.booking.id)
    } else if (p.place === 'booked' && want === 'desk') {
      p.slot = freeSlot()
      p.place = 'desk'
      everyone(p, (a, i) => {
        const out = rise(a)
        a.carry = i < 2 ? 'bag' : undefined
        return [act('stand', 0.4 + i * 0.6), go([...out, stand(p.slot, i)], 1.4)]
      }, waits)
    } else if (p.place === 'desk' && sits) {
      p.place = 'booked'
      everyone(p, (a, i) => toPlace(a, i, []), () => {
        seated(p)
        again()
      })
    } else if (sits && p.place !== 'away') {
      return
    } else if (p.place === 'away') {
      p.busy = true
      changed(`Guests for ${name} are arriving`)
      p.members.forEach((a) => (a.hidden = true))
      const c = car(`car ${p.party.booking.id}`, driveIn[0], { lights: true })
      toDoor(c, driveIn, () => {
        if (!sits) p.slot = freeSlot()
        p.place = sits ? 'booked' : 'desk'
        // Everyone is out: the car makes room for the next one
        const park = () => {
          p.bay = freeBay()
          c.bay = p.bay < 0 ? undefined : p.bay
          if (p.bay < 0) fromDoor(c, driveOut, () => vehicles.delete(c.id))
          else fromDoor(c, stopToBay(bays[p.bay]))
        }
        everyone(p, (a, i) => {
          a.hidden = false
          a.carry = i < 2 ? 'bag' : undefined
          a.at.copy(v([c.at.x + (i % 2 ? 1 : -1) * 0.9, 0, c.at.z - 1.4 - Math.floor(i / 2) * 0.5]))
          return [act('wait', 1.5 + i * 0.7, Math.PI), ...(i === p.members.length - 1 ? [call(park)] : []), ...toPlace(a, i, lobbyDoor)]
        }, () => {
          if (sits) seated(p)
          waits()
        })
      })
    } else if (want === 'room' && spot) {
      const way = deskToRoom(site, spot)
      const speed = pace(way)
      changed(`Guests are going to ${name}`)
      p.place = 'room'
      if (!carOf(p)) parkedCar(p)
      const guide = agent(`guide ${p.party.booking.id}`, 'staff', 'Staff showing guests their room', uniform(hash(p.room), '#8a2f3b'), [-1.2, 0.1, 17.6])
      told(guide, go(way.slice(0, -1), speed), act('stand', 3, 0), go(way.slice(0, -1).toReversed(), 1.9), call(() => agents.delete(guide.id)))
      everyone(p, (a, i) => {
        a.slot = undefined
        const out = rise(a)
        a.carry = i < 2 ? 'bag' : undefined
        return [act('wait', 1.6 + i * 0.75), go([...out, ...beside(way.slice(0, -2), i), ...way.slice(-2)], speed)]
      }, () => {
        p.members.forEach((a) => {
          a.carry = undefined
          a.slot = 'open'
        })
        settle(p)
        again()
      })
    } else if (want === 'paying' && spot) {
      changed(`Guests of ${name} are leaving their room`)
      p.slot = freeSlot()
      p.place = 'paying'
      const way = roomToDesk(site, spot)
      everyone(p, (a, i) => {
        const from = seats[a.slot ?? '']?.via
        const out = route(spot, a, [[1.55, 2]], from)
        a.slot = undefined
        return [act('pack', 4 + i, Math.PI), call(() => (a.carry = i < 2 ? 'bag' : undefined)), go(out, 1.1), act('wait', i * 0.8), go([...way.slice(0, 2), ...beside(way.slice(2, -2), i), stand(p.slot, i)], pace(way))]
      }, () => {
        p.members.forEach((a, i) => told(a, act('wait', Infinity, Math.PI + (i % 2 ? 0.25 : -0.2))))
        again()
      })
    } else if (want === 'away') {
      const leave = () => {
        changed(`Guests of ${name} are going to their car`)
        const c = carOf(p) ?? car(`car ${p.party.booking.id}`, bays[0])
        const board = () => {
          c.lights = lamps > 0.5
          everyone(p, (a, i) => [act('wait', i * 0.6), go([...beside(lobbyDoor.toReversed(), i), [c.at.x + (i % 2 ? 0.9 : -0.9), 0, c.at.z - 1.2]], 1.6), act('stand', 0.8), call(() => (a.hidden = true))], () => {
            for (const a of p.members) agents.delete(a.id)
            parties.delete(p.party.booking.id)
            c.bay = undefined
            fromDoor(c, driveOut, () => vehicles.delete(c.id))
            clean()
          })
        }
        p.busy = true
        if (c.bay === undefined) toDoor(c, driveIn, board)
        else {
          const from = bays[c.bay]
          c.bay = undefined
          toDoor(c, bayToStop(from), board)
        }
        p.place = 'away'
      }
      if (p.place === 'room') {
        next(p, 'paying')
        return
      }
      leave()
    }
  }
  const wanted = new Map<string, Place>()
  const goal = (p: Group): Place => wanted.get(p.party.booking.id) ?? 'away'

  // ---------- Rooms being cleaned ----------

  function clean() {
    for (const [id, info] of rooms) {
      const key = `clean ${id}`
      const spot = spots.get(id)
      const needs = info.state === 'Housekeeping' && !!spot && ![...parties.values()].some((p) => p.room === id && p.place !== 'desk' && p.place !== 'booked')
      const has = agents.get(key)
      if (needs && !has) {
        const a = agent(key, 'staff', `Housekeeping in ${id}`, uniform(hash(id), '#4f8fa3', '#e9e6de', 'bun'), placed(spot, 0.2, 1.7))
        a.room = id
        const work = (): Step[] => [
          go([placed(spot, 0.1, 1.9)], 0.9), act('mop', 9, 2.4), go([placed(spot, -0.2, 0.3)], 0.9), act('dust', 8, 2.7), go([placed(spot, 0.4, -0.9)], 0.9), act('dust', 6, Math.PI / 2), go([placed(spot, 0.2, 1.2)], 0.9), act('mop', 8, 0.4),
          call(() => a.steps.push(...work())),
        ]
        told(a, ...work())
      } else if (!needs && has && spot) {
        agents.delete(key)
      }
      const cleaner = agents.get(key)
      if (cleaner) cleaner.title = info.worker ? `${info.worker}, cleaning ${id}` : `Housekeeping in ${id}`
    }
  }

  /** Somebody at work in every room that is out of use, so it is seen as easily as a room being cleaned. */
  function repair() {
    for (const [id, info] of rooms) {
      const key = `repair ${id}`
      const spot = spots.get(id)
      const needs = info.state === 'Maintenance'
      const has = agents.has(key)
      if (needs && !has && spot) {
        const a = agent(key, 'staff', `Repair work in ${id}`, uniform(hash(id) + 5, '#d9822b', '#2f3b4c', 'cap'), placed(spot, -0.1, 0.9))
        a.room = id
        loop(a, () => [act('dust', 10, 2.6), go([placed(spot, 0.2, 1.8)], 0.9), act('type', 7, -0.6), go([placed(spot, 0.3, -0.7)], 0.9), act('dust', 9, Math.PI), go([placed(spot, -0.1, 0.9)], 0.9)])
      } else if (!needs && has) agents.delete(key)
      const worker = agents.get(key)
      if (worker) worker.title = info.worker ? `${info.worker}, repairing ${id}` : `Repair work in ${id}`
    }
  }

  // ---------- Staff and scenery ----------

  const loop = (a: Agent, make: () => Step[]) => {
    const round = (): Step[] => [...make(), call(() => a.steps.push(...round()))]
    told(a, ...round())
  }
  const desk = { x: -5, z: reception.z - 2.75 }
  const tables: Point[] = [[-4.6, 0.1, -1.6], [-1.2, 0.1, -1.6], [2.2, 0.1, -1.6], [-4.6, 0.1, 2.6], [-1.2, 0.1, 2.6], [2.2, 0.1, 2.6]].map(([x, y, z]) => [restaurant.x + x, y, restaurant.z + z])
  function staff() {
    const phase = phaseOf(hour)
    const want = new Set<string>()
    const need = (id: string, yes: boolean, title: string, look: Look, at: Point, start: (a: Agent) => void, kind: Person['kind'] = 'staff') => {
      if (yes) want.add(id)
      if (yes && !agents.has(id)) start(agent(id, kind, title, look, at))
    }
    const night = phase === 'late'
    need('desk 1', true, 'Receptionist', uniform(3, '#20344f', '#20242b', 'bun'), [desk.x - 1.6, 0.1, desk.z], (a) => loop(a, () => [act('type', 14, 0), act('stand', 5, 0)]))
    need('desk 2', !night, 'Receptionist', uniform(8, '#20344f', '#20242b', 'short'), [desk.x + 1.7, 0.1, desk.z], (a) => loop(a, () => [act('stand', 7, 0), act('type', 11, 0)]))
    need('gate guard', true, 'Security at the gate', uniform(11, '#5a5f4a', '#33382c', 'cap'), [gate.x + 4.4, 0, gate.z - 1.5], (a) => loop(a, () => [act('guard', 18, 0), go([[gate.x + 5.4, 0, gate.z - 4]], 1), act('guard', 8, -1.2), go([[gate.x + 4.4, 0, gate.z - 1.5]], 1)]))
    const beat: Point[] = [[4, 0, 34], [-20, 0, 34], [-39, 0, 28], [-39, 0, promenade], [0, 0, promenade], [pool.x + 13, 0, promenade], [pool.x + 13, 0, 28], [14, 0, 34]]
    need('patrol', night || phase === 'night', 'Security on their round', uniform(14, '#5a5f4a', '#33382c', 'cap'), beat[0], (a) => loop(a, () => [go(beat, 1.2), act('guard', 6, 0)]))
    const day = phase === 'day' || phase === 'morning'
    need('gardener 1', day, 'Gardener', uniform(21, '#6f8a4a', '#6d5f4d', 'cap'), [-10, 0, 11.5], (a) => loop(a, () => [act('water', 12, 0.4), go([[-3, 0, 11.5]], 0.9), act('water', 12, 0.3), go([[-10, 0, 11.5]], 0.9)]))
    need('owner', day || phase === 'evening', 'Owner’s room', uniform(52, '#f4f2ec', '#22304a', 'short'), [office.x, 0.1, office.z - 1.85], (a) => {
      a.seat = 0.5
      loop(a, () => [act('type', 16, 0), act('phone', 7, 0), act('tea', 9, 0)])
    })
    need('storekeeper', day, 'Inventory staff', uniform(27, '#4a6a7f', '#2b3038', 'short'), [store.x + 0.6, 0.1, store.z + 1.2], (a) => loop(a, () => [act('type', 9, Math.PI), go([[store.x - 1.6, 0.1, store.z + 0.6]], 0.9), act('dust', 8, right), go([[store.x + 1.4, 0.1, store.z - 1.4]], 0.9), act('dust', 7, Math.PI), go([[store.x + 0.6, 0.1, store.z + 1.2]], 0.9)]))
    need('gardener 2', phase === 'morning' || hour > 14 && hour < 17, 'Gardener', uniform(24, '#6f8a4a', '#6d5f4d', 'cap'), [pool.x + 11.8, 0, 12.6], (a) => loop(a, () => [act('water', 14, 2.6), go([[pool.x + 11.8, 0, 26.6]], 0.9), act('water', 12, 1.8), go([[pool.x + 11.8, 0, 12.6]], 0.9)]))
    need('chef', !night, 'Restaurant staff', { ...uniform(31, '#f7f6f2', '#33363a', 'cap'), hair: '#ffffff' }, [restaurant.x + 6.3, 0.1, restaurant.z - 3.6], (a) => loop(a, () => [act('dust', 7, 0), act('type', 6, 0)]))
    need('waiter', !night, 'Restaurant staff', uniform(35, '#f4f2ec', '#1d1f22', 'short'), [restaurant.x + 4.4, 0.1, restaurant.z - 2], (a) =>
      loop(a, () => {
        const t = tables[Math.floor(chance(turn, 5, Math.floor(now)) * 6)]
        const by: Point = [t[0] + 1.1, 0.1, t[2] + 0.2]
        return [call(() => (a.carry = 'tray')), go([[restaurant.x + 4.4, 0.1, restaurant.z + 0.4], [t[0] + 1.1, 0.1, restaurant.z + 0.4], by], 1.2), act('serve', 4, -1.5), call(() => (a.carry = undefined)), go([[t[0] + 1.1, 0.1, restaurant.z + 0.4], [restaurant.x + 4.4, 0.1, restaurant.z + 0.4], [restaurant.x + 4.4, 0.1, restaurant.z - 2]], 1.2), act('stand', 5, 0)]
      }))
    // Meals: more tables are taken at meal times
    const meal = (hour > 7 && hour < 10) || (hour > 12.3 && hour < 15) || (hour > 19 && hour < 22)
    const diners = night ? 0 : meal ? 9 : phase === 'evening' ? 4 : 2
    for (let i = 0; i < 9; i++) {
      const t = tables[[0, 0, 4, 4, 2, 5, 5, 3, 3][i]]
      const west = i % 2 === 0
      need(`diner ${i}`, i < diners, 'Restaurant visitor (scenery)', lookFor(500 + i), [t[0] + (west ? -0.82 : 0.82), 0.1, t[2]], (a) => {
        a.seat = 0.5
        loop(a, () => [act(i % 3 ? 'eat' : 'talk', 20, west ? Math.PI / 2 : right), act(i % 2 ? 'talk' : 'tea', 14, west ? Math.PI / 2 : right)])
      }, 'scenery')
    }
    const sunny = phase === 'day' || phase === 'evening'
    for (let i = 0; i < 5; i++)
      need(`pool ${i}`, sunny && i < (phase === 'evening' ? 5 : 3), 'Pool visitor (scenery)', { ...lookFor(600 + i), long: false }, [pool.x - 7 + i * 3.5, 0.28, pool.z - pool.deep / 2 - 1.95], (a) => told(a, act(i % 2 ? 'lounge' : 'rest', Infinity, 0)), 'scenery')
    const walkers = phase === 'evening' ? 5 : night ? 0 : 3
    for (let i = 0; i < 5; i++) {
      const z = [promenade - 0.6, 27.6, promenade + 0.7, 33.9, promenade][i]
      const [from, to] = i % 2 ? [36, -36] : [-36, 36]
      need(`walker ${i}`, i < walkers, 'Out for a walk (scenery)', lookFor(700 + i), [from * (0.2 + chance(i, 4) * 0.7), 0, z], (a) => loop(a, () => [go([[to, 0, z]], 1.05 + i * 0.06), act('phone', 4), go([[from, 0, z]], 1.05 + i * 0.06), act('stand', 5)]), 'scenery')
    }
    for (const [id, a] of agents) if (!a.bookingId && !want.has(id) && !/^(clean|repair|guide|food) /.test(id)) agents.delete(id)
  }

  let trafficAt = 4
  function traffic() {
    if (now < trafficAt) return
    const quiet = phaseOf(hour) === 'late'
    trafficAt = now + (quiet ? 38 : 11) * (0.6 + chance(Math.floor(now), 3) * 0.9)
    const id = `road ${Math.floor(now)}`
    const west = chance(Math.floor(now), 8) > 0.5
    const z = west ? road + 1.8 : road - 1.8
    drive(car(id, [west ? 120 : -120, 0, z], { lights: lamps > 0.3, bike: chance(Math.floor(now), 9) > 0.72 }), [[west ? 120 : -120, 0, z], [west ? -120 : 120, 0, z]], () => vehicles.delete(id))
  }

  const deliver = (room: string) => {
    const spot = spots.get(room)
    if (!spot) return
    changed(`Food is on its way to room ${room}`)
    const way = kitchenToRoom(site, spot)
    const id = `food ${room} ${now}`
    const a = agent(id, 'staff', `Taking food to room ${room}`, uniform(41, '#f4f2ec', '#1d1f22', 'short'), way[0])
    a.carry = 'tray'
    told(a, go(way, pace(way)), act('serve', 4, Math.PI), call(() => (a.carry = undefined)), go(way.toReversed(), pace(way)), call(() => agents.delete(id)))
  }

  // ---------- Moving everything along ----------

  const facing = (a: { turn: number }, dx: number, dz: number, share: number) => {
    let by = Math.atan2(dx, dz) - a.turn
    by = Math.atan2(Math.sin(by), Math.cos(by))
    a.turn += by * Math.min(1, share)
  }
  function step(a: Agent, dt: number) {
    a.clock += dt
    let left = dt
    for (let guard = 0; guard < 12 && a.steps.length && left >= 0; guard++) {
      const s = a.steps[0]
      if ('call' in s) {
        a.steps.shift()
        s.call()
      } else if ('do' in s) {
        if (a.left <= 0) a.left = s.for
        a.doing = s.do
        if (s.turn !== undefined) facing(a, Math.sin(s.turn), Math.cos(s.turn), s.do === 'sleep' ? 1 : dt * 6)
        a.left -= left
        if (a.left > 0) return
        left = -a.left
        a.left = 0
        a.steps.shift()
      } else {
        const to = s.path[a.leg]
        if (!to) {
          a.leg = 0
          a.steps.shift()
          continue
        }
        a.doing = 'go'
        const [dx, dz] = [to[0] - a.at.x, to[2] - a.at.z]
        const far = Math.hypot(dx, dz)
        const can = s.speed * left
        if (far > 0.02) facing(a, dx, dz, dt * 9)
        const part = far > can ? can / far : 1
        a.at.set(a.at.x + dx * part, a.at.y + (to[1] - a.at.y) * part, a.at.z + dz * part)
        a.walked += Math.min(far, can)
        if (far > can) return
        left -= far / s.speed
        a.leg++
      }
    }
  }
  const ahead = new Vector3()
  function roll(c: Vehicle, dt: number, others: Vehicle[]) {
    // Cars set off one behind the other, and wait at the gate
    const arriving = c.path[0] === driveIn[0]
    if (arriving && c.leg === 1 && others.some((o) => o.id < c.id && o.path[0] === driveIn[0] && o.at.distanceTo(c.at) < 8)) return
    if (c.waits && (!arriving || c.leg > 3)) {
      c.speed = 0
      if (atDoor && atDoor !== c.id && vehicles.has(atDoor)) return
      atDoor = c.id
      c.waits = false
    }
    const to = c.path[c.leg]
    if (!to) return
    const inRoad = Math.abs(c.at.z - road) < 3 && !c.path.includes(driveIn[3]) && !c.path.includes(driveOut[7])
    const end = c.path.at(-1)!
    const remaining = c.leg === c.path.length - 1 ? Math.hypot(end[0] - c.at.x, end[2] - c.at.z) : 99
    ahead.set(Math.sin(c.turn), 0, Math.cos(c.turn))
    // Room to stop behind whoever is in front
    const blocked = others.some((o) => {
      if (o === c || o.bay !== undefined) return false
      const [x, z] = [o.at.x - c.at.x, o.at.z - c.at.z]
      const along = x * ahead.x + z * ahead.z
      return along > 0 && along < 7 && Math.abs(x * ahead.z - z * ahead.x) < 1.3
    })
    const top = blocked ? 0 : inRoad ? 13 : Math.min(7, 1 + remaining * 0.9)
    c.speed += (top - c.speed) * Math.min(1, dt * 1.8)
    const [dx, dz] = [to[0] - c.at.x, to[2] - c.at.z]
    const far = Math.hypot(dx, dz)
    facing(c, dx, dz, dt * (c.speed / 2.4))
    const by = Math.min(far, c.speed * dt)
    if (far > 0.001) {
      c.at.x += (dx / far) * by
      c.at.z += (dz / far) * by
    }
    if (far - by > (c.leg === c.path.length - 1 ? 0.12 : 0.5)) return
    if (++c.leg < c.path.length) return
    c.path = []
    c.speed = 0
    if (c.bay !== undefined) c.lights = false
    const done = c.done
    c.done = undefined
    done?.()
  }

  const update = (dt: number) => {
    now += dt
    const t = Math.floor(now / spell)
    if (t !== turn) {
      turn = t
      staff()
      for (const p of parties.values()) if (p.place === 'room' && !p.busy) settle(p)
    }
    traffic()
    const list = [...vehicles.values()]
    for (const c of list) roll(c, dt, list)
    for (const a of [...agents.values()]) step(a, dt)
  }

  return {
    agents,
    vehicles,
    update,
    /** The records as they are now. `before` is what was on the screen last time, if anything. */
    sync(next_: Map<string, RoomInfo>, list: Party[], seen: Seen, before: Seen | undefined) {
      // Another day: everybody is put where they were or will be, and nobody walks out of the last one
      if (day && day !== seen.date) {
        for (const [id, a] of agents) if (a.bookingId || /^(guide|food) /.test(id)) agents.delete(id)
        for (const id of vehicles.keys()) if (id.startsWith('car ')) vehicles.delete(id)
        parties.clear()
        atDoor = undefined
      }
      day = seen.date
      rooms = next_
      wanted.clear()
      for (const p of list) wanted.set(p.booking.id, p.place)
      const moves = new Map(movesBetween(before, seen).map((m) => [m.id, m]))
      for (const party of list) {
        const { id, unitId } = party.booking
        let p = parties.get(id)
        // Moved to another room, or more people: drawn afresh
        if (p && !p.busy && p.place === party.place && (p.room !== unitId || p.members.length !== party.people.length)) {
          for (const a of p.members) agents.delete(a.id)
          vehicles.delete(`car ${id}`)
          parties.delete(id)
          p = undefined
        }
        if (p) {
          p.party = party
          if (moves.has(id) || p.place !== party.place) next(p, party.place)
          continue
        }
        // Nobody comes by car for a booking that starts another day
        const move = party.later ? undefined : moves.get(id)
        p = newParty(party, move ? move.from : party.place)
        if (!move) put(p)
        else {
          if (move.from !== 'away') put(p)
          next(p, party.place)
        }
      }
      for (const [id, p] of parties) if (!wanted.has(id)) next(p, 'away')
      // Left while another page was open
      if (before)
        for (const { id, to } of moves.values()) {
          const old = before.parties[id]
          if (to !== 'away' || parties.has(id) || !old || old.place === 'booked' || !spots.has(old.room)) continue
          const booking = { id, unitId: old.room, adults: old.adults, children: old.children } as Booking
          const ghost: Party = { booking, place: 'paying', people: peopleOf(booking) }
          const p = newParty(ghost, 'paying')
          put(p)
          next(p, 'away')
        }
      if (before) for (const [id, count] of Object.entries(seen.food)) if (count > (before.food[id] ?? 0) && before.parties[id] && seen.parties[id]) deliver(seen.parties[id].room)
      // A seat that has come free is for whoever has none
      for (const p of parties.values()) {
        if (p.place !== 'booked' || p.busy || !p.members.some((a) => a.hidden)) continue
        for (const a of p.members) a.chair = undefined
        seat(p)
      }
      clean()
      repair()
    },
    setHour(h: number, on: number) {
      const same = phaseOf(h) === phaseOf(hour)
      hour = h
      lamps = on
      staff()
      if (!same) for (const p of parties.values()) if (p.place === 'room' && !p.busy) settle(p)
    },
    /** What a guest is drawn doing, in words. */
    doingNow: (a: Person) => (a.doing in activityName ? activityName[a.doing as Activity] : a.doing === 'go' ? 'Walking' : a.doing === 'wait' ? 'Waiting at reception' : a.doing === 'pack' ? 'Packing' : ''),
    /** Rooms where someone is asleep, watching television or at the desk. */
    inRoom: (id: string) => {
      const p = [...parties.values()].find((x) => x.room === id && x.place === 'room')
      return p && !p.busy ? membersOf(p.party.booking.id) : []
    },
    partyAt: (id: string) => parties.get(id)?.place,
  }
}
export type Life = ReturnType<typeof createLife>
