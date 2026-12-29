// The living 3D resort: the first screen on a computer. The picture is drawn by src/resort; the records come and go through the same rules as everywhere else.

import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, BedDouble, Bird, Box, BrushCleaning, CalendarDays, ChartColumn, CirclePlus, Eye, FileText, Footprints, House, IndianRupee, LayoutGrid, LogIn, LogOut, type LucideIcon, Maximize, Minimize, Moon,
  Orbit, Package, RotateCcw, Search, Settings2, Sun, SunMoon, TriangleAlert, User, UtensilsCrossed, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { lazy, type RefObject, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { type Alert, alertsOf } from '../alerts.ts'
import { getState } from '../data.ts'
import { formatDate, lengthOf } from '../dates.ts'
import { owing, percent } from '../insights.ts'
import { screenLogo } from '../logos.ts'
import { movesOn, propertyOf } from '../property.ts'
import { hourFor, hourNow, type Mode, phaseName, phaseOf } from '../resort/clock.ts'
import { keepMarks, leftOf, type Marks, partiesOf, personName, roomsNow, type State, states } from '../resort/guests.ts'
import type { Hit, Quality, Target, ViewName, Weather, World } from '../resort/world.ts'
import { blueLook, draws3d, stateStyle } from '../roomLook.ts'
import { billFor, can, guestName, money, openJob, shortDate, todaySummary } from '../rules.ts'
import type { ScreenName, ScreenProps } from '../types.ts'
import BookingDetails from './BookingDetails.tsx'
import { BookingPanel, Graphs, InventoryPanel, type Open, Owed, OwnerPanel, Panel, ReceptionPanel, RestaurantPanel, RoomPanel, StateLabel, type Tools } from './ResortPanels.tsx'
import { DayBar } from './ResortDay.tsx'
import { AlertsPanel, JobsPanel } from './ResortJobs.tsx'
import { FoodOrder } from './RoomPopups.tsx'

const Stage = lazy(() => import('../resort/Stage.tsx'))

const marksKey = 'sagar-resort-marks'
const lookKey = 'sagar-resort-look'
const read = <T,>(key: string, otherwise: T): T => {
  try {
    return { ...otherwise, ...JSON.parse(localStorage.getItem(key) ?? '{}') }
  } catch {
    return otherwise
  }
}
type Choices = { quality: Quality; weather: Weather; steady: boolean; mode: Mode }
const modes: { id: Mode; Icon: LucideIcon }[] = [{ id: 'Auto', Icon: SunMoon }, { id: 'Day', Icon: Sun }, { id: 'Night', Icon: Moon }]
const cameras: { id: ViewName; name: string; Icon: LucideIcon }[] = [{ id: 'iso', name: 'Resort', Icon: Box }, { id: 'bird', name: 'From above', Icon: Bird }, { id: 'front', name: 'Front', Icon: Eye }, { id: 'walk', name: 'Walk', Icon: Footprints }]
const small = 'grid size-10 shrink-0 place-items-center rounded-lg text-white/90 hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-[#142138]'

export default function Resort(props: ScreenProps) {
  const { data, role, go, save } = props
  const [works, setWorks] = useState(() => draws3d())
  const [choices, setChoices] = useState(() => read<Choices>(lookKey, { quality: 'Medium', weather: 'Clear', steady: matchMedia('(prefers-reduced-motion: reduce)').matches, mode: 'Auto' }))
  const [marks, setMarks] = useState(() => read<Marks>(marksKey, {}))
  const [open, setOpen] = useState<Open>()
  const [graphs, setGraphs] = useState(false)
  const [editing, setEditing] = useState<string>()
  const [ordering, setOrdering] = useState<string>()
  const [text, setText] = useState('')
  const [only, setOnly] = useState<State>()
  const [floor, setFloor] = useState('')
  const [view, setView] = useState<ViewName>('iso')
  const [tour, setTour] = useState(false)
  const [setup, setSetup] = useState(false)
  const [over, setOver] = useState<{ hit: Hit; x: number; y: number; doing: string }>()
  const [news, setNews] = useState('')
  const [isFull, setIsFull] = useState(false)
  const [hour, setHour] = useState(hourNow)
  const [now, setNow] = useState(Date.now)
  const box = useRef<HTMLDivElement>(null)
  const world = useRef<World>(null)

  const layout = useMemo(() => propertyOf(data), [data])
  const today = data.settings.demoDate
  // A day that has become the past while the page stayed open is still the one that was chosen
  const [chosen, setDay] = useState<string>()
  const day = useDeferredValue(chosen ?? today)
  const isToday = day === today
  const rooms = useMemo(() => roomsNow(data), [data])
  const dayRooms = useMemo(() => (day === data.settings.demoDate ? rooms : roomsNow(data, day)), [data, rooms, day])
  const kept = useMemo(() => keepMarks(data, marks), [data, marks])
  const parties = useMemo(() => partiesOf(data, kept, day), [data, kept, day])
  // Looked at again every minute, for those who are late by the clock
  const minute = Math.floor(hour * 60) / 60
  const alerts = useMemo(() => alertsOf(data, minute), [data, minute])
  const s = useMemo(() => todaySummary(data), [data])
  const owed = useMemo(() => owing(data).reduce((n, o) => n + o.balance, 0), [data])
  const owner = can(role, 'revenue')

  useEffect(() => localStorage.setItem(marksKey, JSON.stringify(kept)), [kept])
  const choose = (part: Partial<Choices>) => {
    const next = { ...choices, ...part }
    setChoices(next)
    localStorage.setItem(lookKey, JSON.stringify(next))
  }
  useEffect(() => {
    const timer = setInterval(() => (setHour(hourNow()), setNow(Date.now())), 5000)
    const full = () => setIsFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', full)
    return () => {
      clearInterval(timer)
      document.removeEventListener('fullscreenchange', full)
    }
  }, [])
  useEffect(() => {
    if (!news) return
    const timer = setTimeout(() => setNews(''), 6000)
    return () => clearTimeout(timer)
  }, [news])
  // Rooms shows the same rooms as a grid, and says why
  useEffect(() => {
    if (!works) go('rooms')
  }, [works, go])

  const visit = (what: Target) => {
    setFloor(what.floor === undefined || what.floor < 0 ? '' : `${what.block}/${what.floor}`)
    setTour(false)
    world.current?.tour(false)
    if (view === 'walk') setView('iso')
    world.current?.focus(what)
  }
  const openPanel = (what: Open | undefined) => {
    setOpen(what)
    setOver(undefined)
    if (!what) return world.current?.choose(undefined, undefined)
    if (what.kind === 'booking') {
      const b = data.bookings.find((x) => x.id === what.id)
      world.current?.choose(what.person === undefined ? undefined : `${what.id}/${what.person}`, b?.status === 'Checked-in' ? b.unitId : undefined)
    } else world.current?.choose(undefined, what.kind === 'room' ? what.id : undefined)
  }
  const pickRoom = (id: string) => {
    const info = dayRooms.get(id)
    if (!info) return
    if (isToday && (info.people || info.state === 'Check-in pending') && info.now.booking) openPanel({ kind: 'booking', id: info.now.booking.id })
    else openPanel({ kind: 'room', id })
  }
  const pick = (hit: Hit) => {
    const { person, room, place, list, floor, alert } = hit
    if (alert && place) openPanel({ kind: 'inventory' })
    else if (alert) openPanel({ kind: 'alerts', room })
    else if (person?.bookingId) openPanel({ kind: 'booking', id: person.bookingId, person: person.index })
    else if (person?.id.startsWith('desk')) openPanel({ kind: 'reception' })
    else if (person?.id === 'owner') openPanel({ kind: 'owner' })
    else if (person?.id === 'storekeeper') openPanel({ kind: 'inventory' })
    else if (room) pickRoom(room)
    else if (place) openPanel(list ? { kind: 'reception', tab: 'Booked' } : { kind: place })
    else if (floor) visit(floor)
    else openPanel(undefined)
  }
  const look = (name: ViewName) => {
    setFloor('')
    setView(name)
    setTour(false)
    world.current?.tour(false)
    world.current?.look(name)
  }

  // ---------- Finding a guest or a room ----------
  const q = text.trim().toLowerCase()
  const found = useMemo(() => {
    if (!q) return []
    const byRoom = [...rooms.keys()].filter((id) => id.toLowerCase().startsWith(q)).map((room) => ({ room, booking: undefined }))
    // Guests in their rooms first, then those who have booked and not checked in, the soonest first
    const byGuest = data.bookings
      .filter((b) => {
        if (b.status !== 'Checked-in' && b.status !== 'Confirmed') return false
        if (b.unitId.toLowerCase() === q) return true
        const guest = data.guests.find((g) => g.id === b.guestId)
        // Numbers from four characters on, or a room number would find half the bookings
        return (q.length > 1 && !!guest?.name.toLowerCase().includes(q)) || (q.length > 3 && [guest?.mobile, b.id].some((t) => t?.toLowerCase().includes(q)))
      })
      .toSorted((a, b) => Number(b.status === 'Checked-in') - Number(a.status === 'Checked-in') || a.checkIn.localeCompare(b.checkIn))
      .map((booking) => ({ room: booking.unitId, booking }))
    return [...byRoom, ...byGuest]
  }, [q, rooms, data])
  const toFound = ({ room, booking }: (typeof found)[number]) => {
    if (!booking) return toRoom(room)
    // Those who sit at reception are shown there, with a ring around whoever booked
    const waits = parties.some((p) => p.booking.id === booking.id && p.place !== 'room')
    visit(waits ? { place: 'reception' } : { room })
    openPanel({ kind: 'booking', id: booking.id, person: 0 })
  }
  const toRoom = (id: string) => {
    world.current?.choose(undefined, id, true)
    visit({ room: id })
  }
  const floorRooms = useMemo(() => {
    const cut = floor.lastIndexOf('/')
    return cut < 0 ? undefined : layout.find((b) => b.id === floor.slice(0, cut))?.floors[Number(floor.slice(cut + 1))]?.rooms
  }, [floor, layout])
  const shown = useCallback((id: string) => (!floorRooms || floorRooms.includes(id)) && (!only || dayRooms.get(id)?.state === only) && (!q || found.some((f) => f.room === id)), [floorRooms, only, dayRooms, q, found])

  useEffect(() => {
    const cut = floor.lastIndexOf('/')
    world.current?.only(cut < 0 ? undefined : { block: floor.slice(0, cut), floor: Number(floor.slice(cut + 1)) })
  }, [floor, layout])

  const tools: Tools = {
    data, role, save, go, rooms, day, dayRooms, now, marks: kept, open: openPanel, edit: setEditing, food: setOrdering,
    show: toRoom,
    mark: (id, mark) => {
      const next = { ...kept }
      if (mark) next[id] = mark
      else delete next[id]
      setMarks(next)
    },
  }
  const editBooking = data.bookings.find((b) => b.id === editing)
  const orderFor = data.bookings.find((b) => b.id === ordering)

  const received = [...s.received.map((p) => p.amount), ...s.refunded.map((p) => -p.amount)].reduce((n, a) => n + a, 0)
  const count = (state: State) => [...dayRooms.values()].filter((r) => r.state === state).length
  const moves = movesOn(data, day)
  const taken = count('Occupied') + count('Checkout due') + count('Reserved')
  const dayStats: [string, string][] = [
    ['Rooms', String(s.units)], ['Available', String(count('Available'))], ['Occupied', String(count('Occupied') + count('Checkout due'))], ['Reserved', String(count('Reserved'))],
    ['Maintenance', String(count('Maintenance'))], ['Check-ins', String(moves.ins)], ['Check-outs', String(moves.outs)], ['Rooms taken', percent(s.units ? taken / s.units : 0)],
  ]
  const stats: [string, string][] = !isToday ? dayStats : [
    ['Rooms', String(s.units)],
    ['Available', String(count('Available'))],
    ['Occupied', String(count('Occupied') + count('Checkout due'))],
    ['Reserved', String(count('Reserved') + count('Check-in pending'))],
    ['Guests', String(s.guests)],
    ['Check-ins', `${s.arrived} of ${s.arrived + s.arrivals.length}`],
    ['Check-outs', `${s.left} of ${s.left + s.departures.length}`],
    ...(owner ? ([['Received today', money(received)]] as [string, string][]) : []),
    ['To collect', money(owed)],
    ['Occupancy', percent(s.units ? s.occupied / s.units : 0)],
  ]
  const menu: { name: string; Icon: LucideIcon; run: () => void; on?: boolean }[] = [
    ...(owner ? [{ name: 'Dashboard', Icon: ChartColumn, run: () => go('dashboard') }] : []),
    { name: 'New booking', Icon: CirclePlus, run: () => go('new-booking') },
    { name: 'Reservations', Icon: CalendarDays, run: () => go('calendar') },
    { name: 'Check-in', Icon: LogIn, run: () => go('check-in') },
    { name: 'Check-out', Icon: LogOut, run: () => go('check-out') },
    { name: 'Restaurant', Icon: UtensilsCrossed, run: () => (openPanel({ kind: 'restaurant' }), visit({ place: 'restaurant' })), on: open?.kind === 'restaurant' },
    { name: 'Inventory', Icon: Package, run: () => (openPanel({ kind: 'inventory' }), visit({ place: 'inventory' })), on: open?.kind === 'inventory' },
    { name: 'Housekeeping', Icon: BrushCleaning, run: () => openPanel({ kind: 'housekeeping' }), on: open?.kind === 'housekeeping' },
    { name: 'Payments', Icon: IndianRupee, run: () => openPanel({ kind: 'payments' }), on: open?.kind === 'payments' },
    ...(owner ? [{ name: 'Reports', Icon: FileText, run: () => go('settings') }] : []),
    { name: 'Room grid', Icon: LayoutGrid, run: () => (localStorage.setItem('sagar-rooms-view', 'grid'), go('rooms' as ScreenName)) },
    { name: 'All pages', Icon: House, run: () => go('home') },
  ]
  const h = Math.floor(hour)
  const clock = `${h % 12 || 12}:${String(Math.round((hour - h) * 60)).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  const title = !open ? '' : open.kind === 'booking' ? 'Guest and booking' : open.kind === 'room' ? `Room ${open.id}` : { reception: 'Reception', restaurant: 'Restaurant', inventory: 'Inventory', owner: 'Owner room: today', housekeeping: 'Housekeeping', payments: 'Payments', alerts: 'Needs attention' }[open.kind]

  if (!works) return null
  return (
    <div ref={box} style={blueLook} className="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-[#142138] text-stone-800 md:grid-cols-[6rem_minmax(0,1fr)]">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 text-white md:col-span-2">
        <img src={screenLogo(data.settings.resort)} alt={data.settings.resortName} className="h-11 w-auto max-w-28 object-contain" />
        <div className="leading-tight">
          <p className="text-xl font-semibold tabular-nums">{clock}</p>
          <p className="text-sm text-white/80">
            {formatDate(today)}, {phaseName[phaseOf(hourFor(choices.mode))].toLowerCase()}
          </p>
        </div>
        <div role="group" aria-label="Time of day" className="flex rounded-lg bg-white/10 p-0.5">
          {modes.map(({ id, Icon }) => (
            <button key={id} type="button" aria-pressed={choices.mode === id} onClick={() => choose({ mode: id })} className="flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-[#142138]">
              <Icon aria-hidden className="size-4" />
              <span className="max-sm:sr-only">{id}</span>
            </button>
          ))}
        </div>
        <dl className="order-last flex min-w-0 basis-full gap-x-1 overflow-x-auto [scrollbar-width:none] xl:order-none xl:flex-1 xl:basis-0 xl:justify-between">
          {stats.map(([name, value]) => (
            <div key={name} className="flex shrink-0 flex-col-reverse rounded-lg px-2 py-0.5">
              <dt className="text-xs whitespace-nowrap text-white/75">{name}</dt>
              <dd className="font-semibold whitespace-nowrap tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <button type="button" aria-pressed={open?.kind === 'alerts'} onClick={() => (setDay(undefined), openPanel(open?.kind === 'alerts' ? undefined : { kind: 'alerts' }))} className="ml-auto flex min-h-10 items-center gap-2 rounded-lg bg-white/10 px-3 text-sm font-medium hover:bg-white/20 xl:ml-0">
          <TriangleAlert aria-hidden className="size-4" />
          Alerts
          {alerts.length > 0 && <span className={`min-w-6 rounded-full px-1.5 text-center font-bold tabular-nums ${alerts.some((a) => a.urgent) ? 'bg-red-700' : 'bg-amber-300 text-amber-950'}`}>{alerts.length}</span>}
        </button>
        <button type="button" aria-expanded={graphs} onClick={() => setGraphs(!graphs)} className="flex min-h-10 items-center gap-2 rounded-lg bg-white/10 px-3 text-sm font-medium hover:bg-white/20">
          <BarChart3 aria-hidden className="size-4" />
          Graphs
        </button>
      </header>

      {/* Side menu */}
      <nav aria-label="Main" className="hidden min-h-0 flex-col gap-0.5 overflow-y-auto px-1.5 pb-2 text-white md:flex">
        {menu.map(({ name, Icon, run, on }) => (
          <button key={name} type="button" onClick={run} aria-pressed={on} className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-xs font-medium text-white/90 hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-[#142138] [@media(max-height:46rem)]:min-h-11">
            <Icon aria-hidden className="size-5" />
            {name}
          </button>
        ))}
      </nav>

      {/* The resort */}
      <main className="relative min-h-0 overflow-hidden bg-[#cfe4f5] md:rounded-tl-2xl md:rounded-bl-2xl">
        <h1 className="sr-only">3D resort</h1>
        <Suspense fallback={<Waiting />}>
          <Stage
            ref={world}
            layout={layout}
            rooms={dayRooms}
            roomsToday={rooms}
            day={day}
            alerts={alerts}
            parties={parties}
            data={data}
            shown={shown}
            {...choices}
            waiting={<Waiting />}
            onHover={(hit, x, y, doing) => setOver(hit.person || hit.room ? { hit, x, y, doing } : undefined)}
            onPick={pick}
            onEnter={(room) => {
              world.current?.choose(undefined, undefined)
              visit({ room, inside: true })
            }}
            onNews={setNews}
            onSlow={(quality) => {
              choose({ quality })
              setNews(`The picture is now simpler, so it moves smoothly on this computer`)
            }}
            onFail={() => setWorks(false)}
          />
        </Suspense>

        {/* Find */}
        <form
          role="search"
          className="absolute top-3 left-3 w-64"
          onSubmit={(e) => {
            e.preventDefault()
            if (found.length) toFound(found[0])
          }}
        >
          <Search aria-hidden className="pointer-events-none absolute top-3 left-3 z-10 size-5 text-stone-600" />
          <input type="search" autoComplete="off" aria-label="Find a guest or room" placeholder="Find a guest or room" value={text} onChange={(e) => setText(e.target.value)} className="min-h-11 w-full rounded-xl border border-white/60 bg-white/92 pr-3 pl-10 shadow-lg backdrop-blur-md focus-visible:outline-2 focus-visible:outline-primary" />
          {q && (
            <ul className="mt-1 max-h-72 overflow-y-auto rounded-xl bg-white/95 p-1 shadow-lg">
              {!found.length && <li className="px-3 py-2">No room or guest found</li>}
              {found.slice(0, 30).map((f) => (
                <li key={f.booking?.id ?? f.room}>
                  <button type="button" onClick={() => toFound(f)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-stone-100">
                    <span className="min-w-0">
                      <span className="block truncate font-bold text-stone-900">{f.booking ? guestName(data, f.booking.guestId) : `Room ${f.room}`}</span>
                      <span className="block text-sm text-stone-600">
                        {!f.booking
                          ? rooms.get(f.room)?.state
                          : f.booking.status === 'Checked-in'
                            ? `Room ${f.room}, checked in`
                            : `Room ${f.room}, not checked in, ${f.booking.checkIn < data.settings.demoDate ? `was due ${shortDate(f.booking.checkIn)}` : f.booking.checkIn === data.settings.demoDate ? 'comes today' : `comes ${shortDate(f.booking.checkIn)}`}`}
                      </span>
                    </span>
                    <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: stateStyle[!f.booking ? rooms.get(f.room)!.state : f.booking.status === 'Confirmed' ? (f.booking.checkIn > data.settings.demoDate ? 'Reserved' : 'Check-in pending') : rooms.get(f.room)!.state].colour }} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>

        {floor && (
          <button type="button" onClick={() => look('iso')} className="absolute top-3 left-1/2 hidden min-h-11 -translate-x-1/2 items-center gap-2 rounded-xl bg-white/95 px-4 font-medium text-stone-900 shadow-lg hover:bg-white sm:flex">
            <X aria-hidden className="size-4" /> Show all floors
          </button>
        )}
        {news && (
          <p role="status" className="absolute bottom-28 left-1/2 -translate-x-1/2 rounded-full bg-[#142138]/90 px-4 py-2 text-white shadow-lg">
            {news}
          </p>
        )}
        {view === 'walk' ? (
          <WalkPad world={world} />
        ) : (
          <div className="absolute right-3 bottom-3 left-3 sm:right-auto sm:w-108">
            <DayBar today={today} day={chosen ?? today} set={(d) => setDay(d === today ? undefined : d)} />
          </div>
        )}
        {over && !open && <HoverCard {...over} tools={tools} alerts={alerts} box={box} />}

        {open && (
          <div className="absolute inset-x-2 top-16 bottom-2 z-10 sm:left-auto sm:w-88 md:top-3 [&>section]:pointer-events-auto pointer-events-none">
            <Panel title={title} onClose={() => openPanel(undefined)}>
              {open.kind === 'booking' && <BookingPanel key={`${open.id}/${open.person}`} tools={tools} id={open.id} person={open.person} />}
              {open.kind === 'room' && <RoomPanel key={open.id} tools={tools} id={open.id} />}
              {open.kind === 'reception' && <ReceptionPanel key={open.tab} tools={tools} start={open.tab} />}
              {open.kind === 'owner' && <OwnerPanel tools={tools} />}
              {open.kind === 'inventory' && <InventoryPanel tools={tools} />}
              {open.kind === 'restaurant' && <RestaurantPanel tools={tools} />}
              {open.kind === 'housekeeping' && <JobsPanel tools={tools} />}
              {open.kind === 'alerts' && <AlertsPanel tools={tools} alerts={alerts} room={open.room} />}
              {open.kind === 'payments' && <Owed tools={tools} />}
            </Panel>
          </div>
        )}
        {graphs && (
          <div className="absolute inset-2 z-20 [&>section]:h-full">
            <Panel title="Graphs" onClose={() => setGraphs(false)}>
              <Graphs data={data} role={role} />
            </Panel>
          </div>
        )}
        {setup && (
          <div className="absolute right-3 bottom-3 z-10 w-72 space-y-3 rounded-2xl bg-white/95 p-4 shadow-2xl">
            <Choice name="Picture quality" options={['Low', 'Medium', 'High']} value={choices.quality} set={(quality) => choose({ quality: quality as Quality })} />
            <Choice name="Weather" options={['Clear', 'Rain', 'Fog']} value={choices.weather} set={(weather) => choose({ weather: weather as Weather })} />
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 accent-primary" checked={choices.steady} onChange={(e) => choose({ steady: e.target.checked })} />
              Move less: people and cars stand still. Also for a slow computer
            </label>
          </div>
        )}
      </main>

      {/* Bottom bar */}
      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-white md:col-span-2">
        <div role="group" aria-label="Show only rooms that are" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-lg:basis-full">
          {states.map((state) => {
            const { colour, ink, Icon } = stateStyle[state]
            return (
              <button key={state} type="button" aria-pressed={only === state} title={`Show only: ${state}`} onClick={() => setOnly(only === state ? undefined : state)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-1 text-sm hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-[#142138]">
                <span className="grid size-6 place-items-center rounded-md" style={{ background: colour, color: ink }}>
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="grid text-left text-xs leading-tight">
                  <span className="text-sm font-bold tabular-nums">{count(state)}</span>
                  {state}
                </span>
              </button>
            )
          })}
        </div>
        <select aria-label="Go to a floor" className="min-h-10 max-w-36 rounded-lg bg-white px-2 text-sm text-stone-900" value={floor} onChange={(e) => {
          const cut = e.target.value.lastIndexOf('/')
          if (cut < 0) look('iso')
          else visit({ block: e.target.value.slice(0, cut), floor: Number(e.target.value.slice(cut + 1)) })
        }}>
          <option value="">{floor ? 'All floors' : 'Go to a floor'}</option>
          {layout.map((b) => (
            <optgroup key={b.id} label={b.name}>
              {b.floors.map((f, i) => (
                <option key={i} value={`${b.id}/${i}`}>
                  {f.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <div role="group" aria-label="View" className="flex rounded-lg bg-white/10 p-0.5">
          {cameras.map(({ id, name, Icon }) => (
            <button key={id} type="button" aria-pressed={view === id} aria-label={name} title={name} onClick={() => look(id)} className={small}>
              <Icon aria-hidden className="size-5" />
            </button>
          ))}
          <button type="button" aria-pressed={tour} aria-label="Turn all the way round" title="Turn all the way round" className={small} onClick={() => {
            if (view === 'walk') setView('iso')
            setTour(!tour)
            world.current?.tour(!tour)
          }}>
            <Orbit aria-hidden className="size-5" />
          </button>
        </div>
        <div className="flex">
          <button type="button" aria-label="Zoom in" title="Zoom in" className={small} onClick={() => world.current?.zoom(0.7)}>
            <ZoomIn aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label="Zoom out" title="Zoom out" className={small} onClick={() => world.current?.zoom(1.4)}>
            <ZoomOut aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label="Reset view" title="Reset view" className={small} onClick={() => {
            setText('')
            setOnly(undefined)
            openPanel(undefined)
            look('iso')
          }}>
            <RotateCcw aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label="Picture settings" title="Picture settings" aria-pressed={setup} className={small} onClick={() => setSetup(!setup)}>
            <Settings2 aria-hidden className="size-5" />
          </button>
          {document.fullscreenEnabled && (
            <button type="button" aria-label={isFull ? 'Leave full screen' : 'Full screen'} title={isFull ? 'Leave full screen' : 'Full screen'} className={small} onClick={() => void (isFull ? document.exitFullscreen() : box.current?.requestFullscreen())}>
              {isFull ? <Minimize aria-hidden className="size-5" /> : <Maximize aria-hidden className="size-5" />}
            </button>
          )}
          <button type="button" aria-label="All pages" title="All pages" className={`${small} md:hidden`} onClick={() => go('home')}>
            <House aria-hidden className="size-5" />
          </button>
        </div>
      </footer>

      {editBooking && (
        <BookingDetails
          key={editBooking.id}
          booking={editBooking}
          data={data}
          role={role}
          go={go}
          onClose={() => setEditing(undefined)}
          save={async (result, done) => {
            if (!result.ok) return result.reason
            if (!(await save(result.data))) return getState().error || 'Not saved. Try again.'
            setNews(done)
            setEditing(undefined)
            return ''
          }}
        />
      )}
      {orderFor && <FoodOrder data={data} save={save} room={{ unit: { id: orderFor.unitId } }} booking={orderFor} onClose={() => setOrdering(undefined)} />}
    </div>
  )
}

const Waiting = () => (
  <p role="status" className="absolute inset-0 grid place-items-center bg-[#cfe4f5] text-lg font-medium text-[#142138]">
    <span className="flex items-center gap-3">
      <span aria-hidden className="size-6 animate-spin rounded-full border-3 border-white border-t-[#142138]" />
      Opening the resort…
    </span>
  </p>
)

function Choice({ name, options, value, set }: { name: string; options: string[]; value: string; set: (value: string) => void }) {
  return (
    <div role="group" aria-label={name}>
      <p className="mb-1 text-sm text-stone-600">{name}</p>
      <div className="grid grid-cols-3 gap-1">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => set(o)} className="min-h-10 rounded-lg bg-stone-100 font-medium hover:bg-stone-200 aria-pressed:bg-[#142138] aria-pressed:text-white">
            {o}
          </button>
        ))}
      </div>
    </div>
  )
}

function WalkPad({ world }: { world: RefObject<World | null> }) {
  const key = (dir: 'up' | 'down' | 'left' | 'right', label: string, Icon: LucideIcon, place: string) => (
    <button
      type="button" aria-label={label}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), world.current?.press(dir, true))}
      onPointerUp={() => world.current?.press(dir, false)}
      onPointerCancel={() => world.current?.press(dir, false)}
      className={`grid size-12 touch-none place-items-center rounded-xl bg-white/90 text-[#142138] shadow-lg ${place}`}
    >
      <Icon aria-hidden className="size-6" />
    </button>
  )
  return (
    <div className="absolute bottom-3 left-3">
      <div className="grid w-fit grid-cols-3 gap-1">
        {key('up', 'Walk forward', ArrowUp, 'col-start-2')}
        {key('left', 'Turn left', ArrowLeft, 'col-start-1 row-start-2')}
        {key('down', 'Walk back', ArrowDown, 'row-start-2')}
        {key('right', 'Turn right', ArrowRight, 'row-start-2')}
      </div>
      <p className="mt-2 rounded-lg bg-[#142138]/85 px-3 py-1.5 text-sm text-white">Arrow keys walk. Drag to look round.</p>
    </div>
  )
}

function HoverCard({ hit: { person, room }, x, y, doing, tools: { data, day, dayRooms, now }, alerts, box }: { hit: Hit; x: number; y: number; doing: string; tools: Tools; alerts: Alert[]; box: RefObject<HTMLDivElement | null> }) {
  const [wide, high] = [box.current?.clientWidth ?? 1200, box.current?.clientHeight ?? 700]
  const beside = { ...(x < wide * 0.6 ? { left: x + 20 } : { right: wide - x - (wide >= 768 ? 96 : 0) + 20 }), ...(y < high * 0.45 ? { top: Math.max(8, y - 20) } : { bottom: Math.max(8, high - y - 160) }) }
  const b = person?.bookingId ? data.bookings.find((k) => k.id === person.bookingId) : undefined
  const info = room ? dayRooms.get(room) : undefined
  const isToday = day === data.settings.demoDate
  const needs = room && !person && isToday ? alerts.filter((a) => a.room === room) : []
  const rows: [string, string][] = []
  if (person) {
    if (b) rows.push(['Room', b.unitId], ['Booking', b.status === 'Confirmed' ? 'Not checked in' : b.status])
    if (b?.status === 'Confirmed') rows.push(['Check-in', b.checkIn === data.settings.demoDate ? 'Today' : shortDate(b.checkIn)])
    if (doing) rows.push(['Shown', doing])
  } else if (info) {
    const own = info.now.booking
    if (own && info.people) {
      const due = billFor(data, own).balance
      rows.push(['Guest', guestName(data, own.guestId)], ['Stay', isToday ? leftOf(data, own) : `${shortDate(own.checkIn)} to ${shortDate(own.checkOut)}`], ['Still to pay', due > 0 ? money(due) : 'Paid'])
    }
    if (info.now.repair) rows.push(['Repair', info.now.repair.reason])
    const job = isToday && room ? (openJob(data, room, 'Cleaning') ?? openJob(data, room, 'Repair')) : undefined
    if (job && info.worker) rows.push([job.kind, info.worker], ['Time', job.started ? `${lengthOf(job.started, now)} so far` : 'Not started'])
    const next = info.upcoming ?? (info.people ? undefined : own)
    if (isToday || next) rows.push([isToday ? 'Next booking' : 'Booked by', next ? `${guestName(data, next.guestId)}, ${shortDate(next.checkIn)}` : 'None this week'])
  }
  return (
    <div className="pointer-events-none absolute z-10 w-68 rounded-xl border border-white/60 bg-white/94 p-3 shadow-xl backdrop-blur-md" style={beside}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-lg leading-tight font-bold text-[#142138]">{person ? (b ? personName(data, b, person.index ?? 0) : person.title) : `Room ${room}`}</p>
        {!person && info && <StateLabel state={info.state} />}
      </div>
      {!person && !!info?.people && (
        <p className="mt-1 flex items-center gap-1.5 text-sm">
          <User aria-hidden className="size-4" />
          {info.people} {info.people === 1 ? 'guest' : 'guests'}
        </p>
      )}
      {!person && !info?.people && info?.state === 'Available' && day >= data.settings.demoDate && (
        <p className="mt-1 flex items-center gap-1.5 text-sm">
          <BedDouble aria-hidden className="size-4" />
          {isToday ? 'Click to book, clean or repair' : 'Click to book'}
        </p>
      )}
      {needs.map((a) => (
        <p key={a.id} className={`mt-1.5 rounded-md px-2 py-1 text-sm font-medium ${a.urgent ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-950'}`}>
          {a.title}: {a.note}
        </p>
      ))}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-stone-600">{name}</dt>
            <dd className="text-right font-medium text-stone-900 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
