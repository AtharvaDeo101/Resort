import { Building2, CalendarDays, LayoutGrid, Palmtree, Rotate3d } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Ticks } from '../filters.tsx'
import { blueLook, draws3d, roomBox } from '../roomLook.ts'
import {
  addDays,
  blockForRepair,
  endRepair,
  guestName,
  markRoom,
  occupant,
  repairToday,
  type RoomStatus,
  expectedTonight,
  hasStatus,
  roomStatus,
  roomStatuses,
  roomTypeOf,
  shortDate,
  specsOf,
  startCleaning,
} from '../rules.ts'
import type { Unit } from '../types.ts'
import { Button, ErrorNote, Field, Input, Page, Popup, PopupButtons, RoomLabel, Specs } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'
import RoomViews from './RoomViews.tsx'

const views = [
  { id: '3d', name: '3D view of Room', Icon: Rotate3d },
  { id: 'grid', name: 'Grid view', Icon: LayoutGrid },
  { id: 'floors', name: 'Floor view', Icon: Building2 },
] as const
type View = (typeof views)[number]['id']

/** Remembered on this computer, so each desk keeps the view it likes. */
const viewKey = 'sagar-rooms-view'

export default function Rooms(props: ScreenProps) {
  const { params, go } = props
  const [can3d, setCan3d] = useState(draws3d)
  const [view, setView] = useState<View>(() => {
    // A link to one status or room, such as from Home, is to the grid
    if (params.status || params.room) return 'grid'
    const kept = views.find((v) => v.id === localStorage.getItem(viewKey))?.id
    // Too many rooms to tell apart in 3D on a phone, unless it was chosen there
    return kept ?? (matchMedia('(min-width: 48rem)').matches ? '3d' : 'grid')
  })
  const choose = (next: View) => {
    localStorage.setItem(viewKey, next)
    setView(next)
  }
  const now = view === '3d' && !can3d ? 'grid' : view
  const tab = 'flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 font-medium text-stone-700 hover:bg-stone-100 aria-pressed:bg-primary aria-pressed:text-white'
  return (
    <Page
      wide
      title="Room status"
      aside={
        <div style={blueLook} role="group" aria-label="How to show the rooms" className="grid w-full grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-box sm:flex sm:w-auto">
          <button type="button" disabled={!can3d} onClick={() => go('resort')} className={`${tab} disabled:cursor-not-allowed disabled:opacity-50`}>
            <Palmtree aria-hidden className="size-5 shrink-0" />
            3D resort
          </button>
          {views.map(({ id, name, Icon }) => (
            <button key={id} type="button" aria-pressed={now === id} disabled={id === '3d' && !can3d} onClick={() => choose(id)} className={`${tab} disabled:cursor-not-allowed disabled:opacity-50`}>
              <Icon aria-hidden className="size-5 shrink-0" />
              {name}
            </button>
          ))}
          <button type="button" onClick={() => go('calendar')} className={tab}>
            <CalendarDays aria-hidden className="size-5 shrink-0" />
            Booking calendar
          </button>
        </div>
      }
    >
      {!can3d && <p className="rounded-lg bg-stone-200 px-3 py-2">This computer cannot show the 3D view, so the rooms are shown as a grid. Everything else works the same.</p>}
      {now === 'grid' ? <RoomGrid {...props} /> : <RoomViews {...props} view={now} onFail={() => setCan3d(false)} />}
    </Page>
  )
}

function RoomGrid(props: ScreenProps) {
  const { data, save, params } = props
  const [blocking, setBlocking] = useState<string | null>(null)
  const count = (status: RoomStatus) => data.units.filter((u) => hasStatus(data, u.id, status)).length

  // Home opens this screen with a status or a room already picked
  // Nothing ticked in a group means everything in it
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches)
  const [number, setNumber] = useState(params.room ?? '')
  const [types, setTypes] = useState<string[]>([])
  const [ticked, setTicked] = useState<string[]>(roomStatuses.filter((s) => s === params.status))
  const [specs, setSpecs] = useState<string[]>([])
  const shown = data.units.filter(
    (u) =>
      u.id.toLowerCase().includes(number.trim().toLowerCase()) &&
      (!types.length || types.includes(roomTypeOf(data, u.id).name)) &&
      (!ticked.length || ticked.some((s) => hasStatus(data, u.id, s as RoomStatus))) &&
      specs.every((s) => specsOf(data, u.id).includes(s)),
  )

  return (
    <>
      <p role="status" className="text-right">
        Showing {shown.length} of {data.units.length} rooms
      </p>
      <div role="group" aria-label="Show rooms by status" className="flex flex-wrap gap-2">
        {roomStatuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={ticked.includes(status)}
            onClick={() => setTicked(ticked.includes(status) ? ticked.filter((s) => s !== status) : [...ticked, status])}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-stone-300 bg-white px-2 hover:bg-stone-50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
          >
            <RoomLabel state={status} /> <span className="font-semibold tabular-nums">{count(status)}</span>
          </button>
        ))}
      </div>
      <div className="grid items-start gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
        {/* Folded on a phone, where it sits above the rooms */}
        <details open={wide} className="rounded-xl border border-stone-200 bg-white shadow-box p-4 md:sticky md:top-48 xl:top-38">
          <summary className="cursor-pointer font-semibold text-primary">Filters</summary>
          <div className="mt-3 space-y-4">
            <Field label="Room number">
              <Input type="search" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
            </Field>
            <Ticks
              title="Room type"
              options={data.roomTypes.map((t) => t.name)}
              all={data.units.map((u) => roomTypeOf(data, u.id).name)}
              ticked={types}
              onChange={setTypes}
            />
            <Ticks
              title="Room status"
              options={roomStatuses}
              all={data.units.flatMap((u) => roomStatuses.filter((s) => hasStatus(data, u.id, s)))}
              ticked={ticked}
              onChange={setTicked}
            />
            {data.roomSpecs.length > 0 && (
              <Ticks
                title="Specifications"
                options={data.roomSpecs.map((s) => s.name)}
                all={data.units.flatMap((u) => specsOf(data, u.id))}
                ticked={specs}
                onChange={setSpecs}
              />
            )}
            <Button
              className="w-full"
              onClick={() => {
                setNumber('')
                setTypes([])
                setTicked([])
                setSpecs([])
              }}
            >
              Clear filters
            </Button>
          </div>
        </details>
        <div className="min-w-0 space-y-4">
          {shown.length === 0 && <p>No rooms match. Clear the filters to see every room.</p>}
          {data.roomTypes.map((type) => {
            const units = shown.filter((u) => u.roomTypeId === type.id)
            const total = data.units.filter((u) => u.roomTypeId === type.id).length
            if (!units.length) return null
            return (
              <details key={type.id} open>
                <summary className="mb-2 min-h-11 cursor-pointer content-center">
                  <h2 className="inline font-semibold text-primary">{type.name}</h2>{' '}
                  <span className="text-sm text-stone-600">
                    {units.length < total && `${units.length} of `}
                    {total} rooms, {type.beds}
                  </span>
                </summary>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {units.map((unit) => (
                    <UnitCard key={unit.id} {...props} unit={unit} onBlock={() => setBlocking(unit.id)} />
                  ))}
                </ul>
              </details>
            )
          })}
        </div>
      </div>
      {blocking && <BlockPopup data={data} save={save} unitId={blocking} onClose={() => setBlocking(null)} />}
    </>
  )
}

function UnitCard({ data, save, go, unit, onBlock }: ScreenProps & { unit: Unit; onBlock: () => void }) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const status = roomStatus(data, unit.id)
  const ready = status === 'Available' || status === 'Booked'
  const guest = occupant(data, unit.id)
  const repair = repairToday(data, unit.id)
  const arrival = expectedTonight(data, unit.id)
  const planned = data.repairBlocks.filter((r) => r.unitId === unit.id && r.from > today)

  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-3 shadow-box ${roomBox[status]}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-stone-900">{unit.id}</h3>
        <span className="flex gap-1">
          {status !== 'Booked' && hasStatus(data, unit.id, 'Booked') && <RoomLabel state="Booked" />}
          <RoomLabel state={status} />
        </span>
      </div>
      <Specs names={specsOf(data, unit.id)} />
      <div className="flex-1 text-sm">
        {guest && (
          <p>
            {guestName(data, guest.guestId)}, until {shortDate(guest.checkOut)}
          </p>
        )}
        {repair && (
          <p>
            {repair.reason}, ready {shortDate(repair.to)}
          </p>
        )}
        {arrival && <p>Arriving today: {guestName(data, arrival.guestId)}</p>}
        {planned.map((r) => (
          <p key={r.id}>
            Repair {shortDate(r.from)} to {shortDate(r.to)}: {r.reason}{' '}
            <button
              type="button"
              className="min-h-11 px-1 font-medium underline"
              onClick={() => action.run(endRepair(data, r.id))}
            >
              Remove
            </button>
          </p>
        ))}
      </div>
      <ErrorNote>{action.error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        {guest && <Button onClick={() => go('check-out', guest.id)}>Open bill</Button>}
        {repair && !guest && <Button onClick={() => action.run(endRepair(data, repair.id))}>Repair finished</Button>}
        {status === 'Dirty' && (
          <Button onClick={() => action.run(startCleaning(data, unit.id))}>Start cleaning</Button>
        )}
        {(status === 'Dirty' || status === 'Cleaning') && (
          <Button look="primary" onClick={() => action.run(markRoom(data, unit.id, true))}>
            Mark clean
          </Button>
        )}
        {ready && <Button onClick={() => action.run(markRoom(data, unit.id, false))}>Mark dirty</Button>}
        {(ready || status === 'Dirty') && <Button onClick={onBlock}>Block for repair</Button>}
      </div>
    </li>
  )
}

type BlockPopupProps = Pick<ScreenProps, 'data' | 'save'> & { unitId: string; onClose: () => void }

function BlockPopup({ data, save, unitId, onClose }: BlockPopupProps) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(addDays(today, 1))
  const [reason, setReason] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(blockForRepair(data, unitId, from, to, reason))) onClose()
  }
  return (
    <Popup title={`Block ${unitId} for repair`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="From">
          <Input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Ready for guests on">
          <Input type="date" min={today} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Block unit</PopupButtons>
      </form>
    </Popup>
  )
}
