import { type FormEvent, useState } from 'react'
import { Ticks } from '../filters.tsx'
import {
  addDays,
  blockForRepair,
  endRepair,
  guestName,
  markRoom,
  occupant,
  repairToday,
  roomTypeOf,
  type RoomState,
  roomState,
  shortDate,
} from '../rules.ts'
import type { Unit } from '../types.ts'
import { Button, ErrorNote, Field, Input, Page, Popup, PopupButtons, RoomLabel } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const states: RoomState[] = ['Clean', 'Occupied', 'Dirty', 'Out of order']
const edges: Record<RoomState, string> = {
  Clean: 'border-emerald-300 bg-emerald-50',
  Occupied: 'border-sky-300 bg-sky-50',
  Dirty: 'border-amber-400 bg-amber-50',
  'Out of order': 'border-stone-400 bg-stone-100',
}

export default function Rooms(props: ScreenProps) {
  const { data, save } = props
  const [blocking, setBlocking] = useState<string | null>(null)
  const count = (state: RoomState) => data.units.filter((u) => roomState(data, u.id) === state).length

  // Nothing ticked in a group means everything in it
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches)
  const [number, setNumber] = useState('')
  const [types, setTypes] = useState<string[]>([])
  const [ticked, setTicked] = useState<string[]>([])
  const shown = data.units.filter(
    (u) =>
      u.id.toLowerCase().includes(number.trim().toLowerCase()) &&
      (!types.length || types.includes(roomTypeOf(data, u.id).name)) &&
      (!ticked.length || ticked.includes(roomState(data, u.id))),
  )

  return (
    <Page wide title="Room status" aside={<span role="status">Showing {shown.length} of {data.units.length} rooms</span>}>
      <ul className="flex flex-wrap gap-x-5 gap-y-2">
        {states.map((state) => (
          <li key={state} className="flex items-center gap-2">
            <RoomLabel state={state} /> <span className="font-semibold tabular-nums">{count(state)}</span>
          </li>
        ))}
      </ul>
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
              title="Room state"
              options={states}
              all={data.units.map((u) => roomState(data, u.id))}
              ticked={ticked}
              onChange={setTicked}
            />
            <Button
              className="w-full"
              onClick={() => {
                setNumber('')
                setTypes([])
                setTicked([])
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
    </Page>
  )
}

function UnitCard({ data, save, go, unit, onBlock }: ScreenProps & { unit: Unit; onBlock: () => void }) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const state = roomState(data, unit.id)
  const guest = occupant(data, unit.id)
  const repair = repairToday(data, unit.id)
  const arrival = data.bookings.find((b) => b.unitId === unit.id && b.status === 'Confirmed' && b.checkIn === today)
  const planned = data.repairBlocks.filter((r) => r.unitId === unit.id && r.from > today)

  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-3 shadow-box ${edges[state]}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-stone-900">{unit.id}</h3>
        <RoomLabel state={state} />
      </div>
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
        {state === 'Dirty' && (
          <Button look="primary" onClick={() => action.run(markRoom(data, unit.id, true))}>
            Mark clean
          </Button>
        )}
        {state === 'Clean' && <Button onClick={() => action.run(markRoom(data, unit.id, false))}>Mark dirty</Button>}
        {(state === 'Clean' || state === 'Dirty') && <Button onClick={onBlock}>Block for repair</Button>}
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
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (action.run(blockForRepair(data, unitId, from, to, reason))) onClose()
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
