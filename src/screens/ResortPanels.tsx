// What opens beside the 3D resort: a guest, a room, reception, the restaurant, cleaning, payments and the graphs.

import { ArrowLeft, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { roomsInUse, daysFrom } from '../calendar.ts'
import { Bars, Columns } from '../charts.tsx'
import { addMonths, formatDate } from '../dates.ts'
import { comingNights, figures, owing, percent, trend } from '../insights.ts'
import { leftOf, type Marks, personName, type RoomInfo, type State, states, todayStatus } from '../resort/guests.ts'
import { stateStyle } from '../roomLook.ts'
import {
  addDays, billFor, blockForRepair, can, clockTime, guestName, markRoom, money, nightsBetween, roomTypeOf, shortDate, stockLeft, todaySummary,
} from '../rules.ts'
import { roomsOn } from '../property.ts'
import type { Booking, Data, Role, ScreenProps } from '../types.ts'
import { Button, ErrorNote, Field, Input } from '../ui.tsx'
import { useAction } from './props.ts'
import { JobBox } from './ResortJobs.tsx'

export type Open =
  | { kind: 'booking'; id: string; person?: number }
  | { kind: 'room'; id: string }
  | { kind: 'reception'; tab?: Desk }
  | { kind: 'alerts'; room?: string }
  | { kind: 'restaurant' | 'inventory' | 'owner' | 'housekeeping' | 'payments' }
export type Tools = Pick<ScreenProps, 'data' | 'role' | 'save' | 'go'> & {
  /** Today. */
  rooms: Map<string, RoomInfo>
  /** The day the picture shows, and the rooms on it. */
  day: string
  dayRooms: Map<string, RoomInfo>
  /** The time, in milliseconds. */
  now: number
  marks: Marks
  mark: (booking: string, mark: Marks[string] | undefined) => void
  open: (what: Open) => void
  /** The pop-ups the rest of the app already has. */
  edit: (booking: string) => void
  food: (booking: string) => void
  show: (room: string) => void
}

export function StateLabel({ state }: { state: State }) {
  const { colour, ink, Icon } = stateStyle[state]
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold whitespace-nowrap" style={{ background: colour, color: ink }}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {state}
    </span>
  )
}

export function Panel({ title, onClose, onBack, children }: { title: string; onClose: () => void; onBack?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex max-h-full flex-col overflow-hidden rounded-2xl border border-white/60 bg-white/92 shadow-2xl backdrop-blur-md">
      <div className="flex items-center gap-1 border-b border-stone-200 py-1.5 pr-1.5 pl-4">
        {onBack && (
          <button type="button" aria-label="Back" onClick={onBack} className="-ml-3 grid size-11 place-items-center rounded-lg hover:bg-stone-100">
            <ArrowLeft aria-hidden className="size-5" />
          </button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-[#142138]">{title}</h2>
        <button type="button" aria-label="Close this panel" onClick={onClose} className="grid size-11 place-items-center rounded-lg hover:bg-stone-100">
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className="space-y-4 overflow-y-auto p-4">{children}</div>
    </section>
  )
}

function Facts({ title, facts }: { title?: string; facts: ([string, ReactNode] | false | undefined)[] }) {
  return (
    <div>
      {title && <h3 className="mb-1.5 font-semibold text-[#142138]">{title}</h3>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        {facts.map(
          (f) =>
            f && (
              <div key={f[0]} className="contents">
                <dt className="text-sm text-stone-600">{f[0]}</dt>
                <dd className="text-right font-medium wrap-anywhere text-stone-900 tabular-nums">{f[1]}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  )
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const when = (date: string, time?: string) => `${shortDate(date)}${time ? `, ${clockTime(time)}` : ''}`

export function BookingPanel({ tools, id, person }: { tools: Tools; id: string; person?: number }) {
  const { data, go, marks, mark, edit, food } = tools
  const b = data.bookings.find((x) => x.id === id)
  if (!b) return <p>This booking is no longer in the records.</p>
  const bill = billFor(data, b)
  const guest = data.guests.find((g) => g.id === b.guestId)
  const name = personName(data, b, person ?? 0)
  const ids = data.guestIds.filter((i) => i.bookingId === b.id)
  const proof = ids[person ?? 0]
  const meals = new Set(data.settings.extras.filter((e) => e.food).map((e) => e.name))
  const eaten = bill.extras.filter((e) => meals.has(e.description.replace(/ × \d+$/, '')))
  const add = (list: typeof bill.extras) => list.reduce((n, e) => n + e.amount, 0)
  const paid = bill.received - bill.refunded
  const today = data.settings.demoDate
  const { checkInTime, checkOutTime } = data.settings
  const inside = b.status === 'Checked-in'
  const due = b.status === 'Confirmed' && b.checkIn <= today
  const state = tools.rooms.get(b.unitId)?.state
  return (
    <>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-[#142138] text-xl font-semibold text-white">
          {name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('')}
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-stone-900">{name}</p>
          <p className="text-sm text-stone-600">
            {b.id}, {b.status === 'Confirmed' ? 'booked, not checked in' : b.status.toLowerCase()}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-[#142138] px-2.5 py-1 font-bold text-white">Room {b.unitId}</span>
        {state && inside && tools.day === today && <StateLabel state={state} />}
      </div>

      {due && (
        <div className="grid gap-2">
          <Button look="primary" onClick={() => go('check-in', b.id)}>
            Check in
          </Button>
          <Button onClick={() => mark(b.id, marks[b.id] ? undefined : 'arrived')}>{marks[b.id] ? 'Not here yet after all' : 'Guest has arrived'}</Button>
          <RoomWork tools={tools} id={b.unitId} />
        </div>
      )}
      {inside && (
        <div className="grid grid-cols-2 gap-2 *:px-2">
          <Button onClick={() => edit(b.id)}>View booking</Button>
          <Button onClick={() => edit(b.id)}>Edit booking</Button>
          <Button onClick={() => food(b.id)}>Order food</Button>
          <Button onClick={() => go('check-out', b.id)}>Add expenses</Button>
          <Button onClick={() => edit(b.id)}>Extend stay</Button>
          <Button onClick={() => edit(b.id)}>Change room</Button>
          <Button onClick={() => go('check-out', b.id)}>Receive payment</Button>
          <Button onClick={() => go('check-out', b.id)}>Generate invoice</Button>
          <Button className="col-span-2" onClick={() => mark(b.id, marks[b.id] ? undefined : 'leaving')}>
            {marks[b.id] ? 'Guest is staying after all' : 'Guest is leaving the room'}
          </Button>
          <Button look="primary" className="col-span-2" onClick={() => go('check-out', b.id)}>
            Check out
          </Button>
        </div>
      )}
      {!inside && !due && <Button className="w-full" onClick={() => edit(b.id)}>View booking</Button>}

      <Facts
        title="Guest"
        facts={[
          !!person && ['Booked by', guest?.name],
          ['Mobile', guest?.mobile],
          ['ID', proof ? `${proof.idType}, ends ${proof.last4}` : 'Not recorded'],
          ['Adults', b.adults],
          ['Children', b.children],
          ['Guest number', b.guestId],
        ]}
      />
      <Facts
        title="Stay"
        facts={[
          ['Room type', roomTypeOf(data, b.unitId).name],
          ['Check-in', when(b.checkIn, checkInTime)],
          ['Check-out', when(b.checkOut, checkOutTime)],
          ['Length', plural(nightsBetween(b.checkIn, b.checkOut), 'night')],
          inside && ['Time left', leftOf(data, b)],
          ['Meals', b.mealPlan],
          ['Booked through', b.source],
        ]}
      />
      <Facts
        title="Bill"
        facts={[
          ['Room', money(bill.room - bill.discount + bill.extraBed)],
          ['Food', money(add(eaten))],
          ['Other expenses', money(add(bill.extras) - add(eaten))],
          ['Total with GST', money(bill.total)],
          ['Paid', money(paid)],
          bill.balance < 0
            ? ['To return', money(-bill.balance)]
            : ['Still to pay', <span key="due" className={bill.balance > 0 ? 'text-red-700' : 'text-emerald-800'}>{money(bill.balance)}</span>],
          ['Payment', bill.balance <= 0 ? 'Fully paid' : paid > 0 ? 'Part paid' : 'Not paid'],
        ]}
      />
      {b.requests && <p className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950">Asked for: {b.requests}</p>}
    </>
  )
}

export function RoomPanel({ tools, id }: { tools: Tools; id: string }) {
  const { data, go, day, dayRooms, open } = tools
  const info = dayRooms.get(id)
  if (!info) return null
  const { state, upcoming, now } = info
  const type = roomTypeOf(data, id)
  const today = data.settings.demoDate
  const isToday = day === today
  const guest = isToday ? undefined : now.booking
  return (
    <>
      {!isToday && <p className="font-semibold text-stone-900">On {formatDate(day)}</p>}
      <StateLabel state={state} />
      <Facts
        facts={[
          ['Room type', type.name],
          ['Price', `${money(type.roomOnlyPrice)} a night`],
          ['Holds', plural(type.maxGuests, 'guest')],
          guest && ['Guest', guestName(data, guest.guestId)],
          guest && ['Stay', `${shortDate(guest.checkIn)} to ${shortDate(guest.checkOut)}`],
          now.repair && ['What is wrong', now.repair.reason],
          now.repair && ['Ready on', shortDate(now.repair.to)],
          upcoming && ['Next guest', guestName(data, upcoming.guestId)],
          upcoming && ['Arrives', shortDate(upcoming.checkIn)],
        ]}
      />
      {state === 'Available' && <p>{isToday ? 'This room is clean and free.' : day > today ? 'Nobody has booked this night.' : 'Nobody stayed on this night.'}</p>}
      {state === 'Housekeeping' && <p>{now.unit.cleaning ? 'This room is being cleaned now.' : 'This room needs cleaning before the next guest.'}</p>}
      {isToday && <JobBox tools={tools} id={id} />}
      <div className="grid gap-2">
        {(isToday ? state === 'Available' || state === 'Reserved' : day > today && state === 'Available') && (
          <Button look="primary" onClick={() => go('new-booking', { unit: id, ...(!isToday && { date: day }) })}>
            {upcoming ? `Book until ${shortDate(upcoming.checkIn)}` : 'Book this room'}
          </Button>
        )}
        {(upcoming ?? now.booking) && <Button onClick={() => open({ kind: 'booking', id: (upcoming ?? now.booking)!.id })}>Open the reservation</Button>}
        {isToday && <RoomWork tools={tools} id={id} />}
      </div>
    </>
  )
}

/** Sending a room to housekeeping, or out of use for a repair. Only for a room with nobody in it. */
function RoomWork({ tools: { data, save, rooms }, id }: { tools: Tools; id: string }) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [to, setTo] = useState(addDays(today, 1))
  const info = rooms.get(id)
  if (!info || info.people || info.state === 'Maintenance') return null
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(blockForRepair(data, id, today, to, reason))) setAsking(false)
  }
  return (
    <>
      {info.state !== 'Housekeeping' && <Button onClick={() => void action.run(markRoom(data, id, false))}>Mark dirty for housekeeping</Button>}
      {asking ? (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-stone-200 bg-white p-3">
          <Field label="What is wrong">
            <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Such as: tap is leaking" />
          </Field>
          <Field label="Ready on">
            <Input type="date" min={addDays(today, 1)} value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button type="submit" look="primary">
              Save
            </Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => setAsking(true)}>Send for maintenance</Button>
      )}
      <ErrorNote>{action.error}</ErrorNote>
    </>
  )
}

function Rows({ list, empty }: { list: { key: string; name: string; note: string; amount?: string; onClick: () => void }[]; empty: string }) {
  if (!list.length) return <p className="text-stone-600">{empty}</p>
  return (
    <ul className="divide-y divide-stone-200">
      {list.map((r) => (
        <li key={r.key}>
          <button type="button" onClick={r.onClick} className="flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-stone-100">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-stone-900">{r.name}</span>
              <span className="block truncate text-sm text-stone-600">{r.note}</span>
            </span>
            {r.amount && <span className="font-semibold text-stone-900 tabular-nums">{r.amount}</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

const desks = ['Arrivals', 'Booked', 'Departures', 'Payments', 'Find guest', 'History'] as const
type Desk = (typeof desks)[number]
export function ReceptionPanel({ tools, start = 'Arrivals' }: { tools: Tools; start?: Desk }) {
  const { data, go, open, marks } = tools
  const [tab, setTab] = useState<Desk>(start)
  const [text, setText] = useState('')
  const today = data.settings.demoDate
  const s = todaySummary(data)
  const row = (b: Booking, note: string, amount?: string) => ({ key: b.id, name: guestName(data, b.guestId), note, amount, onClick: () => open({ kind: 'booking', id: b.id }) })
  const came = data.bookings.filter((b) => (b.status === 'Checked-in' || b.status === 'Checked-out') && b.checkIn === today)
  const booked = data.bookings.filter((b) => b.status === 'Confirmed').toSorted((a, b) => a.checkIn.localeCompare(b.checkIn))
  const left = data.bookings.filter((b) => b.status === 'Checked-out' && b.checkOut === today)
  const q = text.trim().toLowerCase()
  const found = q.length > 1 ? data.bookings.filter((b) => [guestName(data, b.guestId), data.guests.find((g) => g.id === b.guestId)?.mobile, b.id, b.unitId].some((t) => t?.toLowerCase().includes(q))).toReversed().slice(0, 30) : []
  return (
    <>
      <Button look="primary" className="w-full" onClick={() => go('new-booking')}>
        New booking
      </Button>
      <div role="group" aria-label="Lists" className="flex flex-wrap gap-1.5">
        {desks.map((d) => (
          <button key={d} type="button" aria-pressed={tab === d} onClick={() => setTab(d)} className="min-h-10 rounded-lg bg-stone-100 px-3 font-medium text-stone-800 hover:bg-stone-200 aria-pressed:bg-[#142138] aria-pressed:text-white">
            {d}
          </button>
        ))}
      </div>
      {tab === 'Arrivals' && (
        <>
          <div>
            <h3 className="mb-1 font-semibold">Waiting to check in ({s.arrivals.length})</h3>
            <Rows list={s.arrivals.map((b) => row(b, `Room ${b.unitId}, ${marks[b.id] ? 'at the desk now' : b.checkIn < today ? `due ${shortDate(b.checkIn)}` : 'due today'}`))} empty="Nobody is waiting to check in." />
          </div>
          <div>
            <h3 className="mb-1 font-semibold">Came today ({came.length})</h3>
            <Rows list={came.map((b) => row(b, `Room ${b.unitId}`))} empty="Nobody has checked in yet today." />
          </div>
        </>
      )}
      {tab === 'Booked' && (
        <div>
          <h3 className="font-semibold">Booked, not checked in ({booked.length})</h3>
          <p className="mb-1 text-sm text-stone-600">Guests due in the next 7 days sit at reception in the picture, as long as there are seats.</p>
          <Rows list={booked.map((b) => row(b, `Room ${b.unitId}, ${b.checkIn < today ? `was due ${shortDate(b.checkIn)}` : b.checkIn === today ? 'comes today' : `comes ${shortDate(b.checkIn)}`}, ${plural(b.adults + b.children, 'guest')}`))} empty="Everyone who booked has checked in." />
        </div>
      )}
      {tab === 'Departures' && (
        <>
          <div>
            <h3 className="mb-1 font-semibold">Still to check out ({s.departures.length})</h3>
            <Rows list={s.departures.map((b) => row(b, `Room ${b.unitId}, ${leftOf(data, b).toLowerCase()}`))} empty="Nobody is due to leave." />
          </div>
          <div>
            <h3 className="mb-1 font-semibold">Left today ({left.length})</h3>
            <Rows list={left.map((b) => row(b, `Room ${b.unitId}`))} empty="Nobody has left yet today." />
          </div>
        </>
      )}
      {tab === 'Payments' && <Owed tools={tools} />}
      {tab === 'Find guest' && (
        <>
          <Input type="search" autoFocus autoComplete="off" aria-label="Name, mobile, booking or room" placeholder="Name, mobile, booking or room" value={text} onChange={(e) => setText(e.target.value)} />
          {q.length > 1 && <Rows list={found.map((b) => row(b, `Room ${b.unitId}, ${shortDate(b.checkIn)}, ${b.status.toLowerCase()}`))} empty="No guest found." />}
        </>
      )}
      {tab === 'History' && <Rows list={data.bookings.filter((b) => b.status !== 'Confirmed').toReversed().slice(0, 40).map((b) => row(b, `Room ${b.unitId}, ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}, ${b.status.toLowerCase()}`))} empty="No bookings yet." />}
    </>
  )
}

export function Owed({ tools: { data, open } }: { tools: Tools }) {
  const list = useMemo(() => owing(data), [data])
  return (
    <>
      <p>
        <span className="text-2xl font-bold text-stone-900 tabular-nums">{money(list.reduce((n, o) => n + o.balance, 0))}</span> still to come from {plural(list.length, 'bill')}
      </p>
      <Rows list={list.map(({ booking: b, balance }) => ({ key: b.id, name: guestName(data, b.guestId), note: `Room ${b.unitId}, ${b.status.toLowerCase()}`, amount: money(balance), onClick: () => open({ kind: 'booking', id: b.id }) }))} empty="Every bill is paid." />
    </>
  )
}

export function RestaurantPanel({ tools: { data, rooms, food } }: { tools: Tools }) {
  const here = [...rooms.values()].flatMap((r) => (r.people && r.now.booking ? [r.now.booking] : []))
  return (
    <>
      <p>Choose the room the food is for. It goes on that guest’s bill, and staff carry it up.</p>
      <Rows list={here.map((b) => ({ key: b.id, name: `Room ${b.unitId}`, note: `${guestName(data, b.guestId)}, ${plural(b.adults + b.children, 'guest')}`, onClick: () => food(b.id) }))} empty="No room has a guest now." />
    </>
  )
}

/** Today's room status. Anyone may see it; the money is only for the owner. */
export function OwnerPanel({ tools }: { tools: Tools }) {
  const { data, role, rooms, show, open, go } = tools
  const [state, setState] = useState<State>()
  const day = todayStatus(data, rooms)
  const list = [...rooms.values()].filter((r) => r.state === state)
  const sees = can(role, 'revenue')
  const summary = todaySummary(data)
  const row = (b: Booking, note: string) => ({ key: b.id, name: guestName(data, b.guestId), note, onClick: () => open({ kind: 'booking', id: b.id }) })
  const tiles: [string, ReactNode][] = [
    ['Checked in today', day.checkedIn], ['Still to come', day.toCome.length], ['Checked out today', day.checkedOut], ['Still to leave', day.toLeave.length],
    ...(sees ? ([['Received today', money(summary.received.reduce((n, p) => n + p.amount, 0))], ['To collect', money(summary.dues.reduce((n, d) => n + d.balance, 0))]] as [string, ReactNode][]) : []),
  ]
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        {tiles.map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse rounded-xl border border-stone-200 bg-white px-3 py-2">
            <dt className="text-sm text-stone-600">{name}</dt>
            <dd className="text-xl font-bold text-stone-900 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="mb-1 font-semibold">All {rooms.size} rooms, {plural(day.guests, 'guest')} staying</h3>
        <ul className="space-y-1">
          {states.map((s) => (
            <li key={s}>
              <button type="button" aria-expanded={state === s} onClick={() => setState(state === s ? undefined : s)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-1 text-left hover:bg-stone-100">
                <StateLabel state={s} />
                <span className="text-lg font-bold text-stone-900 tabular-nums">{day.count[s]}</span>
              </button>
              {state === s && (
                <div className="flex flex-wrap gap-1.5 px-1 py-2">
                  {list.length ? list.map((r) => <Button key={r.now.unit.id} aria-label={`Show room ${r.now.unit.id}`} onClick={() => show(r.now.unit.id)}>{r.now.unit.id}</Button>) : <p className="text-stone-600">No rooms.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-semibold">Still to come today</h3>
        <Rows list={day.toCome.map((b) => row(b, `Room ${b.unitId}, ${plural(b.adults + b.children, 'guest')}`))} empty="Nobody else is expected." />
      </div>
      <div>
        <h3 className="font-semibold">Still to leave today</h3>
        <Rows list={day.toLeave.map((b) => row(b, `Room ${b.unitId}, ${plural(b.adults + b.children, 'guest')}`))} empty="Nobody else is leaving." />
      </div>
      {sees && (
        <Button look="primary" className="w-full" onClick={() => go('dashboard')}>
          Open dashboard
        </Button>
      )}
    </>
  )
}

export function InventoryPanel({ tools: { data, go } }: { tools: Tools }) {
  const items = data.stockItems.map((item) => ({ item, left: stockLeft(data, item.id) })).map((x) => ({ ...x, low: x.left <= x.item.lowStockLevel }))
  const low = items.filter((x) => x.low).length
  return (
    <>
      <Button look="primary" className="w-full" onClick={() => go('inventory')}>
        Open inventory
      </Button>
      <p>{low ? `${plural(low, 'item')} ${low === 1 ? 'is' : 'are'} running low.` : items.length ? 'Nothing is running low.' : 'No items in the inventory yet.'}</p>
      <ul className="divide-y divide-stone-200">
        {items
          .toSorted((a, b) => Number(b.low) - Number(a.low) || a.item.name.localeCompare(b.item.name))
          .map(({ item, left, low: short }) => (
            <li key={item.id} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
              <span className="font-medium text-stone-900">
                {item.name}
                {short && <span className="ml-2 rounded-md bg-amber-200 px-1.5 py-0.5 text-sm text-amber-950">Low</span>}
              </span>
              <span className="text-right tabular-nums">
                <span className="font-semibold text-stone-900">{left}</span> {item.unitOfMeasure}
              </span>
            </li>
          ))}
      </ul>
    </>
  )
}

const rupees = (v: number) => (Math.abs(v) >= 1e7 ? `₹${v / 1e7}L` : `₹${v / 1e5}k`)

export function Graphs({ data, role }: { data: Data; role: Role }) {
  const today = data.settings.demoDate
  const owner = can(role, 'revenue')
  const g = useMemo(() => {
    const units = Math.max(1, data.units.length)
    const days = daysFrom(addDays(today, -6), 14)
    const stays = data.bookings.filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')
    const month = figures(data, { from: `${today.slice(0, 7)}-01`, to: today })
    return {
      rooms: roomsInUse(data, 3).slice(-14).map((d) => ({ label: shortDate(d.date), full: `${shortDate(d.date)}, ${plural(d.rooms, 'room')}`, value: d.rooms / units })),
      ahead: comingNights(data, 14).map((d) => ({ label: shortDate(d.date), full: shortDate(d.date), value: d.rooms })),
      ins: days.map((d) => ({ label: shortDate(d), full: shortDate(d), value: stays.filter((b) => b.checkIn === d).length })),
      outs: days.map((d) => ({ label: shortDate(d), full: shortDate(d), value: stays.filter((b) => b.checkOut === d).length })),
      daily: owner ? trend(data, { from: addDays(today, -13), to: today }).map((p) => ({ label: p.label, full: p.full, value: p.collected })) : [],
      monthly: owner ? trend(data, { from: `${addMonths(today.slice(0, 7), -5)}-01`, to: today }).map((p) => ({ label: p.label, full: p.full, value: p.collected })) : [],
      best: owner ? month.byRoom.filter((r) => r.sales).toSorted((a, b) => b.sales - a.sales).slice(0, 8).map((r) => ({ name: `Room ${r.unit.id}`, value: r.sales, text: money(r.sales), note: plural(r.nights, 'night') })) : [],
      modes: owner ? month.byMode.map((x) => ({ name: x.name, value: x.amount, text: money(x.amount) })) : [],
      free: (() => {
        const line = daysFrom(today, 10)
        const each = line.map((d) => roomsOn(data, d))
        return {
          line,
          types: data.roomTypes.map((t) => {
            const own = data.units.filter((u) => u.roomTypeId === t.id)
            return { name: t.name, of: own.length, free: each.map((day) => own.filter((u) => day.get(u.id)!.look === 'Available').length) }
          }),
        }
      })(),
    }
  }, [data, today, owner])
  const box = (title: string, note: string, chart: ReactNode) => (
    <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4">
      <h3 className="font-semibold text-[#142138]">{title}</h3>
      <p className="mb-4 text-sm text-stone-600">{note}</p>
      {chart}
    </section>
  )
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {box('Rooms occupied', 'Last 14 nights', <Columns title="Rooms occupied on the last 14 nights" columns={g.rooms} show={percent} least={0.1} />)}
      {box('Rooms booked ahead', 'Next 14 nights', <Columns title="Rooms booked for the next 14 nights" columns={g.ahead} show={(v) => String(v)} least={4} />)}
      {box('Arrivals', 'Last week and the week ahead', <Columns title="Arrivals each day" columns={g.ins} show={(v) => String(v)} least={4} />)}
      {box('Departures', 'Last week and the week ahead', <Columns title="Departures each day" columns={g.outs} show={(v) => String(v)} least={4} />)}
      {owner && box('Money received by day', 'Last 14 days', <Columns title="Money received on the last 14 days" columns={g.daily} show={money} axis={rupees} />)}
      {owner && box('Money received by month', 'Last 6 months', <Columns title="Money received in the last 6 months" columns={g.monthly} show={money} axis={rupees} />)}
      {owner && box('Rooms that earned most', 'This month, before GST', <Bars bars={g.best} empty="No room sales yet this month." />)}
      {owner && box('How guests paid', 'This month', <Bars bars={g.modes} empty="No payments yet this month." />)}
      <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 md:col-span-2 xl:col-span-3">
        <h3 className="font-semibold text-[#142138]">Rooms free to book</h3>
        <p className="mb-3 text-sm text-stone-600">Each night for the next 10 days</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-xl text-center tabular-nums">
            <thead>
              <tr className="text-sm text-stone-600">
                <th className="text-left font-normal">Room type</th>
                {g.free.line.map((d) => (
                  <th key={d} className="px-1 font-normal">
                    {shortDate(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.free.types.map((t) => (
                <tr key={t.name}>
                  <th scope="row" className="py-1 pr-3 text-left font-medium">
                    {t.name}
                  </th>
                  {t.free.map((n, i) => (
                    <td key={i} className="p-0.5">
                      <span className={`block rounded-md py-1.5 font-semibold ${n === 0 ? 'bg-red-100 text-red-900' : n / t.of < 0.3 ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950'}`}>{n || 'Full'}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
