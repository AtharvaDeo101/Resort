// The 3D and floor views of Rooms: the same rooms and the same clicks, with the day's figures beside them.

import { lazy, type ReactNode, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { roomsInUse } from '../calendar.ts'
import { Columns } from '../charts.tsx'
import { addMonths, formatDate } from '../dates.ts'
import { owing, percent, trend } from '../insights.ts'
import { countLook, hasLook, type Look, looks, movesOn, propertyOf, type RoomNow, roomsOn } from '../property.ts'
import { blueLook, lookStyle } from '../roomLook.ts'
import { can, guestName, money, shortDate } from '../rules.ts'
import type { Block, Data, ISODate, Role } from '../types.ts'
import { Button, Field, Input } from '../ui.tsx'
import type { ScreenProps } from './props.ts'
import { RoomCard, RoomPopup } from './RoomPopups.tsx'

const Building3D = lazy(() => import('../building/Building3D.tsx'))

type Props = ScreenProps & { view: '3d' | 'floors'; onFail: () => void }

export default function RoomViews(props: Props) {
  const { data, role, go, save, view, onFail } = props
  const today = data.settings.demoDate
  const [date, setDate] = useState<ISODate>(today)
  const [text, setText] = useState('')
  const [look, setLook] = useState<Look | ''>('')
  /** 'suite' is a whole building, 'suite/1' its second floor. */
  const [place, setPlace] = useState('')
  const [open, setOpen] = useState<string>()
  const box = useRef<HTMLDivElement>(null)

  const layout = useMemo(() => propertyOf(data), [data])
  const rooms = useMemo(() => roomsOn(data, date), [data, date])
  const [blockId, level] = place.split('/')
  const floor = level === undefined ? undefined : Number(level)

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase()
    const inPlace = new Set(layout.filter((b) => !blockId || b.id === blockId).flatMap((b) => b.floors.filter((_, i) => floor === undefined || i === floor).flatMap((f) => f.rooms)))
    const exact = rooms.has(q.toUpperCase())
    const named = (r: RoomNow) => {
      if (!q) return true
      if (exact) return r.unit.id.toLowerCase() === q
      return r.unit.id.toLowerCase().startsWith(q) || (q.length > 1 && !!r.booking && guestName(data, r.booking.guestId).toLowerCase().includes(q))
    }
    return new Set([...rooms.values()].filter((r) => inPlace.has(r.unit.id) && (!look || hasLook(r, look)) && named(r)).map((r) => r.unit.id))
  }, [data, layout, rooms, text, look, blockId, floor])
  const isShown = useCallback((id: string) => shown.has(id), [shown])
  // One room left by the search: go to it
  const found = text.trim() && shown.size === 1 ? [...shown][0] : undefined

  const pick = (id: string) => {
    if (rooms.get(id)!.look === 'Available' && date >= today) go('new-booking', { unit: id, date })
    else setOpen(id)
  }
  const opened = open === undefined ? undefined : rooms.get(open)
  const filtered = text || look || place || date !== today

  return (
    <div ref={box} style={blueLook} className="space-y-3 bg-stone-50 text-stone-800 [&:fullscreen]:overflow-y-auto [&:fullscreen]:p-4">
      <div className="grid grid-cols-2 items-end gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-box md:grid-cols-4 xl:grid-cols-[1.2fr_1.3fr_1fr_1fr_auto_auto]">
        <Field label="Find a room or guest">
          <Input type="search" autoComplete="off" placeholder="Such as 204" value={text}
            onChange={(e) => {
              setText(e.target.value)
              // Looked for on every floor, whichever one was open
              setPlace('')
            }}
          />
        </Field>
        <Field label="Floor">
          <select className="field w-full" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">All floors</option>
            {layout.map((b) => (
              <optgroup key={b.id} label={b.name}>
                <option value={b.id}>All of {b.name}</option>
                {b.floors.length > 1 &&
                  b.floors.map((f, i) => (
                    <option key={i} value={`${b.id}/${i}`}>
                      {b.name}, {f.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className="field w-full" value={look} onChange={(e) => setLook(e.target.value as Look | '')}>
            <option value="">Every status</option>
            {looks.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value || today)} />
        </Field>
        <Button
          disabled={!filtered}
          onClick={() => {
            setText('')
            setLook('')
            setPlace('')
            setDate(today)
          }}
        >
          Show all
        </Button>
        <Button look="primary" onClick={() => go('new-booking', date > today ? { date } : undefined)}>
          + New booking
        </Button>
      </div>
      {date !== today && (
        <p role="status" className="rounded-lg bg-primary-50 px-3 py-2 text-stone-900">
          Showing {formatDate(date)}, not today. {date > today ? 'Rooms free on this day can be booked.' : 'Who stayed that night.'}
        </p>
      )}
      {shown.size === 0 && (
        <p role="status" className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950">
          No room matches. Press Show all to see every room.
        </p>
      )}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {/* The building stays in view while the figures beside it scroll */}
        <div className={`min-w-0 space-y-3 ${view === '3d' ? 'lg:sticky lg:top-48 xl:top-38 lg:in-[:fullscreen]:top-0 xl:in-[:fullscreen]:top-0' : ''}`}>
          {view === '3d' ? (
            <>
              <div className="relative h-[50dvh] min-h-80 lg:h-[max(25rem,calc(100dvh-22.5rem))] lg:in-[:fullscreen]:h-[calc(100dvh-10.5rem)]">
                <Suspense fallback={<Waiting />}>
                  <Building3D
                    layout={layout}
                    rooms={rooms}
                    shown={isShown}
                    aim={found ? { room: found } : { block: blockId || undefined, floor }}
                    card={(room) => <RoomCard data={data} room={room} />}
                    onPick={pick}
                    onAim={(aim) => {
                      setPlace(aim.block ? `${aim.block}/${aim.floor}` : '')
                      if (!aim.block) setText('')
                    }}
                    onFail={onFail}
                    full={box}
                  />
                </Suspense>
              </div>
              <p className="text-sm text-stone-600">Drag to turn. Scroll or pinch to zoom. Press a floor’s name to go to it, or a room to open it.</p>
            </>
          ) : (
            <FloorPlan data={data} layout={layout} rooms={rooms} shown={isShown} onPick={pick} />
          )}
        </div>
        <Figures data={data} role={role} date={date} rooms={rooms} look={look} onLook={(l) => setLook(l === look ? '' : l)} />
      </div>
      {opened && <RoomPopup data={data} save={save} go={go} room={opened} onClose={() => setOpen(undefined)} />}
    </div>
  )
}

const Waiting = () => (
  <p role="status" className="grid h-full place-items-center rounded-xl border border-stone-200 bg-[#eef1f5] font-medium text-stone-700">
    Getting the building ready…
  </p>
)

/** Every floor as a row of buttons, the top floor first. */
function FloorPlan(props: { data: Data; layout: Block[]; rooms: Map<string, RoomNow>; shown: (id: string) => boolean; onPick: (id: string) => void }) {
  const { data, layout, rooms, shown, onPick } = props
  return layout.map((b) => {
    const floors = b.floors.map((f) => ({ ...f, rooms: f.rooms.filter((id) => id && shown(id)) })).filter((f) => f.rooms.length)
    if (!floors.length) return null
    return (
      <section key={b.id} aria-label={b.name} className="rounded-xl border border-stone-200 bg-white p-4 shadow-box">
        <h2 className="mb-2 font-semibold text-primary">{b.name}</h2>
        <div className="divide-y divide-stone-200">
          {floors.toReversed().map((f, i) => (
            <div key={i} className="gap-3 py-3 sm:flex">
              <h3 className="w-20 shrink-0 pb-2 font-medium text-stone-900 sm:pt-3">{f.name}</h3>
              <ul className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
                {f.rooms.map((id) => {
                  const room = rooms.get(id)!
                  const { colour, ink, Icon } = lookStyle[room.look]
                  return (
                    <li key={id}>
                      <button type="button" onClick={() => onPick(id)} className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-stone-300 text-left hover:shadow-md">
                        <span className="flex w-full items-center justify-between px-2.5 py-1.5 text-lg font-bold" style={{ background: colour, color: ink }}>
                          {id}
                          <Icon aria-hidden className="size-5" />
                        </span>
                        <span className="px-2.5 py-1.5 text-sm">
                          <span className="block font-medium text-stone-900">{room.look}</span>
                          {room.booking && <span className="block truncate text-stone-600">{guestName(data, room.booking.guestId)}</span>}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>
    )
  })
}

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-3 shadow-box">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="font-semibold text-stone-900">{title}</h2>
        {aside && <span className="text-sm text-stone-600">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function Figures(props: { data: Data; role: Role; date: ISODate; rooms: Map<string, RoomNow>; look: Look | ''; onLook: (look: Look) => void }) {
  const { data, role, date, rooms, look, onLook } = props
  const today = data.settings.demoDate
  const total = rooms.size
  const used = countLook(rooms.values(), 'Occupied')
  const share = total ? used / total : 0
  const moves = movesOn(data, date)
  const seesRevenue = can(role, 'revenue')
  // Every payment on record is added up here, so only when a record changes
  const { week, months, due } = useMemo(() => {
    const units = Math.max(1, data.units.length)
    return {
      week: roomsInUse(data, 2)
        .slice(-7)
        .map((d) => ({ label: shortDate(d.date).split(' ')[0], full: `${shortDate(d.date)}, ${d.rooms} rooms`, value: d.rooms / units })),
      months: seesRevenue ? trend(data, { from: `${addMonths(today.slice(0, 7), -5)}-01`, to: today }).map((p) => ({ label: p.label, full: p.full, value: p.collected })) : [],
      due: owing(data).filter((o) => o.balance > 0),
    }
  }, [data, today, seesRevenue])
  const round = 2 * Math.PI * 42

  return (
    <aside aria-label="Figures" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
      <Panel title="Rooms" aside={`${total} in all`}>
        <ul className="grid gap-1">
          {looks.map((l) => {
            const { colour, ink, Icon } = lookStyle[l]
            return (
              <li key={l}>
                <button
                  type="button"
                  aria-pressed={look === l}
                  title={`Show only ${l.toLowerCase()} rooms`}
                  onClick={() => onLook(l)}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-1.5 text-left hover:bg-stone-100 aria-pressed:bg-primary-50 aria-pressed:ring-2 aria-pressed:ring-primary lg:min-h-9"
                >
                  <span className="grid size-7 shrink-0 place-items-center rounded-md" style={{ background: colour, color: ink }}>
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <span className="flex-1">{l}</span>
                  <span className="text-lg font-bold text-stone-900 tabular-nums">{countLook(rooms.values(), l)}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-stone-600">Occupied includes checkout pending. Reserved includes rooms still in use or being cleaned.</p>
      </Panel>
      <Panel title="Occupancy" aside={date === today ? 'Now' : shortDate(date)}>
        <div className="flex items-center gap-4">
          <svg viewBox="0 0 100 100" className="size-24 shrink-0" role="img" aria-label={`${percent(share)} of rooms occupied`}>
            <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" className="stroke-primary-50" />
            <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" className="stroke-primary" strokeDasharray={`${share * round} ${round}`} transform="rotate(-90 50 50)" />
            <text x="50" y="51" textAnchor="middle" dominantBaseline="middle" className="fill-stone-900 text-xl font-bold">
              {percent(share)}
            </text>
          </svg>
          <p>
            <span className="font-semibold text-stone-900">{used}</span> of {total} rooms have guests
          </p>
        </div>
      </Panel>
      <Panel title={date === today ? 'Today' : shortDate(date)}>
        <dl className="grid grid-cols-2 gap-2">
          {[
            ['Check-ins', moves.ins, `${moves.came} done`],
            ['Check-outs', moves.outs, `${moves.left} done`],
          ].map(([name, n, done]) => (
            <div key={name} className="rounded-lg bg-stone-100 px-3 py-2">
              <dt className="text-sm text-stone-600">{name}</dt>
              <dd className="text-2xl font-bold text-stone-900 tabular-nums">{n}</dd>
              {date <= today && <dd className="text-sm text-stone-600">{done}</dd>}
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Payments pending" aside={`${due.length} ${due.length === 1 ? 'bill' : 'bills'}`}>
        <p className="text-2xl font-bold text-stone-900 tabular-nums">{money(due.reduce((n, d) => n + d.balance, 0))}</p>
      </Panel>
      <Panel title="Last 7 days" aside="Rooms occupied">
        <Columns title="Rooms occupied on each of the last 7 days" columns={week} show={percent} least={0.1} />
      </Panel>
      {seesRevenue && (
        <Panel title="Money received" aside="By month">
          <Columns title="Money received in each of the last 6 months" columns={months} show={money} axis={(v) => (Math.abs(v) >= 1e7 ? `₹${v / 1e7}L` : `₹${v / 1e5}k`)} />
        </Panel>
      )}
    </aside>
  )
}
