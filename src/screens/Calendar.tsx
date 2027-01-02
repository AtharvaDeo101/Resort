import { type ReactNode, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { daysFrom, dayFacts, monthWeeks, type Placed, stack, weekStart } from '../calendar.ts'
import { getState } from '../data.ts'
import { addMonths, formatDate, monthName } from '../dates.ts'
import { addDays, billFor, findClash, guestName, heldUntil, money, nightsBetween, roomTypeOf, shortDate } from '../rules.ts'
import type { Booking, Data, ISODate, RepairBlock, ScreenProps } from '../types.ts'
import { Button, Card, Page } from '../ui.tsx'
import { MiniMonth } from '../filters.tsx'
import BookingDetails from './BookingDetails.tsx'

const ROOM_DAYS = 14
const MONTH_LANES = 4
const views = ['Day', 'Week', 'Month', 'Rooms'] as const
type View = (typeof views)[number]

/** Cancelled and no-show bookings hold no unit, so they are not drawn. */
const look = {
  Confirmed: 'border-primary bg-primary-100 text-primary-dark',
  'Checked-in': 'border-primary bg-primary text-white',
  'Checked-out': 'border-stone-400 border-dashed bg-white text-stone-600',
  Repair: 'border-stone-400 bg-stone-300 text-stone-900',
}
type Kind = keyof typeof look
const kinds = Object.keys(look) as Kind[]

type Entry = { id: string; unitId: string; from: ISODate; to: ISODate; kind: Kind; label: string; title: string; booking?: Booking }

const weekday = (date: ISODate) => formatDate(date).slice(0, 3)
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])

const bookingEntry = (data: Data, b: Booking): Entry => {
  const label = guestName(data, b.guestId)
  return {
    id: b.id,
    unitId: b.unitId,
    from: b.checkIn,
    to: heldUntil(data, b),
    kind: b.status as Kind,
    label,
    title: `${label}, ${b.unitId}, ${b.id}, ${b.status}, ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}`,
    booking: b,
  }
}
const repairEntry = (r: RepairBlock): Entry => ({
  id: r.id,
  unitId: r.unitId,
  from: r.from,
  to: r.to,
  kind: 'Repair',
  label: `Repair: ${r.reason}`,
  title: `${r.unitId}, repair: ${r.reason}, ${shortDate(r.from)} to ${shortDate(r.to)}`,
})

export default function Calendar({ data, role, params, go, save }: ScreenProps) {
  const today = data.settings.demoDate
  const linked = data.bookings.find((b) => b.id === params.booking)
  const [wide] = useState(() => matchMedia('(min-width: 64rem)').matches)
  const [date, setDate] = useState(linked?.checkIn ?? today)
  const [miniMonth, setMiniMonth] = useState(date.slice(0, 7))
  const [view, setView] = useState<View>('Rooms')
  const [hidden, setHidden] = useState<Kind[]>([])
  const [hiddenTypes, setHiddenTypes] = useState<string[]>([])
  const [openId, setOpenId] = useState(linked?.id)
  const [notice, setNotice] = useState('')

  const goTo = (next: ISODate, nextView = view) => {
    setDate(next)
    setMiniMonth(next.slice(0, 7))
    setView(nextView)
  }
  const step = (way: 1 | -1) =>
    goTo(view === 'Month' ? `${addMonths(date.slice(0, 7), way)}-01` : addDays(date, way * (view === 'Day' ? 1 : 7)))
  const show = (id: string) => {
    setNotice('')
    setOpenId(id)
  }

  const units = data.units.filter((u) => !hiddenTypes.includes(u.roomTypeId))
  const unitIds = new Set(units.map((u) => u.id))
  // The counts follow the room types ticked, but not the statuses, so hiding a status never looks like an empty resort.
  const bookings = data.bookings.filter((b) => b.status in look && unitIds.has(b.unitId))
  const month = date.slice(0, 7)
  const days = {
    Day: [date],
    Week: daysFrom(weekStart(date), 7),
    Month: daysFrom(`${month}-01`, nightsBetween(`${month}-01`, `${addMonths(month, 1)}-01`)),
    Rooms: daysFrom(date, ROOM_DAYS),
  }[view]
  const last = days.at(-1)!
  // Only what touches the days on the screen is made ready to draw: with years of bookings, the rest is most of them.
  // A month also shows the last days of the month before and the first of the next, so a week either side is kept.
  const [early, late] = [addDays(days[0], -7), addDays(last, 8)]
  const near = (from: ISODate, to: ISODate) => from <= late && to >= early
  const entries = [
    ...bookings.filter((b) => near(b.checkIn, heldUntil(data, b))).map((b) => bookingEntry(data, b)),
    ...data.repairBlocks.filter((r) => unitIds.has(r.unitId) && near(r.from, r.to)).map(repairEntry),
  ].filter((e) => !hidden.includes(e.kind))
  const heading =
    view === 'Month' ? monthName(month) : view === 'Day' ? formatDate(date) : `${shortDate(days[0])} – ${shortDate(last)} ${last.slice(0, 4)}`

  const facts = days.map((d) => dayFacts(data, bookings, d))
  const sum = (of: (f: (typeof facts)[number]) => number) => facts.reduce((n, f) => n + of(f), 0)
  const nights = sum((f) => f.occupied)
  const totals = [
    ['Arrivals', sum((f) => f.arrivals.length)],
    ['Departures', sum((f) => f.departures.length)],
    ['Room nights booked', nights],
    ['Occupancy', units.length ? `${Math.round((nights / (units.length * days.length)) * 100)}%` : '0%'],
  ]

  const shared = { data, entries, today, show, openDay: (d: ISODate) => goTo(d, 'Day'), book: (d: ISODate) => go('new-booking', { date: d }) }
  const open = data.bookings.find((b) => b.id === openId)

  return (
    <Page title="Calendar" wide>
      <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="space-y-3">
          <Button look="primary" className="hidden w-full shadow-md lg:block" onClick={() => go('new-booking', { date: date > today ? date : today })}>
            + New booking
          </Button>
          <details open={wide} className="card">
            <summary className="cursor-pointer font-semibold text-primary">Month and filters</summary>
            <MiniMonth month={miniMonth} setMonth={setMiniMonth} date={date} today={today} onPick={(d) => goTo(d)} />
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold text-stone-900">Show</legend>
              {kinds.map((kind) => (
                <Tick key={kind} checked={!hidden.includes(kind)} onTick={() => setHidden(toggle(hidden, kind))}>
                  <span className={`size-4 rounded-sm border ${look[kind]}`} /> {kind}
                </Tick>
              ))}
            </fieldset>
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold text-stone-900">Room types</legend>
              {data.roomTypes.map((t) => (
                <Tick key={t.id} checked={!hiddenTypes.includes(t.id)} onTick={() => setHiddenTypes(toggle(hiddenTypes, t.id))}>
                  {t.name}
                </Tick>
              ))}
            </fieldset>
          </details>
        </aside>

        <div className="isolate min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn px-4" onClick={() => goTo(today)}>
              Today
            </button>
            <button className="btn rounded-full px-4" aria-label={`Previous ${view === 'Day' || view === 'Month' ? view.toLowerCase() : 'week'}`} onClick={() => step(-1)}>
              ‹
            </button>
            <button className="btn rounded-full px-4" aria-label={`Next ${view === 'Day' || view === 'Month' ? view.toLowerCase() : 'week'}`} onClick={() => step(1)}>
              ›
            </button>
            <h2 aria-live="polite" className="mr-auto text-xl font-semibold text-primary-dark">
              {heading}
            </h2>
            <div role="group" aria-label="View" className="flex w-full rounded-lg border border-stone-300 bg-white p-0.5 sm:w-auto">
              {views.map((v) => (
                <button
                  key={v}
                  aria-pressed={v === view}
                  className="min-h-11 flex-auto whitespace-nowrap rounded-md px-3 font-medium hover:bg-stone-100 aria-pressed:bg-primary aria-pressed:text-white sm:px-4"
                  onClick={() => setView(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <p role="status" className={notice && 'rounded-md bg-primary-50 px-3 py-2 text-primary-dark'}>
            {notice}
          </p>

          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-box sm:grid-cols-4">
            {totals.map(([name, value]) => (
              <div key={name} className="bg-white px-4 py-2">
                <dt className="text-sm text-stone-600">{name}</dt>
                <dd className="text-xl font-semibold text-stone-900 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          {view === 'Month' && (
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-box">
              <div className="grid grid-cols-7 border-b border-stone-200 text-center text-xs font-medium text-stone-600 uppercase">
                {daysFrom(weekStart(date), 7).map((d) => (
                  <span key={d} className="py-2">
                    {weekday(d)}
                  </span>
                ))}
              </div>
              {monthWeeks(month).map((start) => (
                <Week key={start} {...shared} start={start} month={month} lanes={MONTH_LANES} />
              ))}
            </div>
          )}

          {view === 'Week' && (
            <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white shadow-box">
              <div className="min-w-2xl">
                <div className="grid grid-cols-7 border-b border-stone-200 text-center">
                  {days.map((d, i) => (
                    <button key={d} aria-label={`Open ${formatDate(d)}`} className="border-l border-stone-200 py-2 first:border-l-0 hover:bg-stone-50" onClick={() => goTo(d, 'Day')}>
                      <span className="block text-xs font-medium text-stone-600 uppercase">{weekday(d)}</span>
                      <span className={`mx-auto my-1 grid size-10 place-items-center rounded-full text-xl ${d === today ? 'bg-primary font-semibold text-white' : ''}`}>
                        {Number(d.slice(8))}
                      </span>
                      <span className="block text-xs text-stone-600">
                        {facts[i].arrivals.length} in · {facts[i].departures.length} out
                      </span>
                      <span className="block text-xs text-stone-600">
                        {facts[i].occupied} of {units.length} booked
                      </span>
                    </button>
                  ))}
                </div>
                <Week {...shared} start={days[0]} />
              </div>
            </div>
          )}

          {view === 'Day' && <Day {...shared} date={date} hidden={hidden} bookings={bookings} hiddenTypes={hiddenTypes} />}

          {view === 'Rooms' && (
            <Rooms key={date} data={data} entries={entries} units={units} days={days} today={today} show={show} book={(unit, d) => go('new-booking', { unit, date: d })} />
          )}
        </div>
      </div>

      {open && (
        <BookingDetails
          key={open.id}
          booking={open}
          data={data}
          role={role}
          go={go}
          onClose={() => setOpenId(undefined)}
          save={async (result, done) => {
            if (!result.ok) return result.reason
            if (!(await save(result.data))) return getState().error || 'Not saved. Try again.'
            setNotice(done)
            setOpenId(undefined)
            return ''
          }}
        />
      )}
    </Page>
  )
}

function Tick(props: { checked: boolean; onTick: () => void; children: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm lg:min-h-8">
      <input type="checkbox" className="size-4 accent-primary" checked={props.checked} onChange={props.onTick} />
      {props.children}
    </label>
  )
}

type Shared = {
  data: Data
  entries: Entry[]
  today: ISODate
  show: (id: string) => void
  openDay: (d: ISODate) => void
  book: (d: ISODate) => void
}

/** One week of bars. In the month view it has day numbers and a limit on lanes; in the week view it shows everything. */
function Week({ entries, today, show, openDay, book, start, month, lanes }: Shared & { start: ISODate; month?: string; lanes?: number }) {
  const placed = stack(entries, start, 7)
  const rows = lanes ?? Math.max(12, ...placed.map((p) => p.lane + 2))
  return (
    <div
      className="grid grid-cols-[repeat(14,minmax(0,1fr))] border-b border-stone-200 last:border-b-0"
      style={{ gridTemplateRows: `${month ? '2rem' : '0.5rem'} repeat(${rows}, 1.75rem) ${month ? '1.75rem' : '0.5rem'}` }}
    >
      {daysFrom(start, 7).map((d, i) => {
        const column = `${i * 2 + 1} / span 2`
        const more = placed.filter((p) => p.lane >= rows && p.left < i * 2 + 2 && p.right > i * 2).length
        const cell = `border-l border-stone-200 ${i === 0 ? 'border-l-0' : ''} ${month && !d.startsWith(month) ? 'bg-stone-50' : ''}`
        const style = { gridColumn: column, gridRow: '1 / -1' }
        return (
          <div key={d} className="contents">
            {d >= today ? (
              // Out of the Tab order: New booking is a button of its own, and these would bury the bookings.
              <button tabIndex={-1} aria-label={`New booking from ${formatDate(d)}`} className={`${cell} hover:bg-primary-50`} style={style} onClick={() => book(d)} />
            ) : (
              <span className={cell} style={style} />
            )}
            {month && (
              <button
                aria-label={`Open ${formatDate(d)}`}
                className={`z-[1] m-auto h-7 min-w-7 rounded-full px-1 text-sm tabular-nums ${
                  d === today ? 'bg-primary font-semibold text-white' : `hover:bg-stone-200 ${d.startsWith(month) ? '' : 'text-stone-500'}`
                }`}
                style={{ gridColumn: column, gridRow: 1 }}
                onClick={() => openDay(d)}
              >
                {d.endsWith('-01') ? shortDate(d) : Number(d.slice(8))}
              </button>
            )}
            {more > 0 && (
              <button
                className="z-[1] mx-0.5 truncate rounded px-1 text-left text-xs font-medium text-primary-dark hover:bg-stone-200"
                style={{ gridColumn: column, gridRow: rows + 2 }}
                onClick={() => openDay(d)}
              >
                +{more} more
              </button>
            )}
          </div>
        )
      })}
      {placed
        .filter((p) => p.lane < rows)
        .map((p) => (
          <Bar key={p.item.id} placed={p} row={p.lane + 2} offset={1} label={`${p.item.unitId} ${p.item.label}`} show={show} />
        ))}
    </div>
  )
}

function Bar(props: { placed: Placed<Entry>; row: number; offset: number; label: string; show: (id: string) => void }) {
  const { item, left, right, starts, ends } = props.placed
  const shared = {
    title: item.title,
    style: { gridColumn: `${left + props.offset} / ${right + props.offset}`, gridRow: props.row },
    className: `z-[1] my-0.5 content-center truncate border px-1.5 text-left text-sm leading-tight ${look[item.kind]} ${starts ? 'ml-px rounded-l' : 'border-l-0'} ${ends ? 'mr-px rounded-r' : 'border-r-0'}`,
  }
  return item.booking ? (
    <button {...shared} aria-label={item.title} onClick={() => props.show(item.id)}>
      {props.label}
    </button>
  ) : (
    <span {...shared}>{props.label}</span>
  )
}

function Day(props: Shared & { date: ISODate; bookings: Booking[]; hidden: Kind[]; hiddenTypes: string[] }) {
  const { data, entries, today, show, book, date, hidden, hiddenTypes } = props
  const facts = dayFacts(
    data,
    props.bookings.filter((b) => !hidden.includes(b.status as Kind)),
    date,
  )
  const repairs = entries.filter((e) => e.kind === 'Repair' && e.from <= date && e.to > date)
  const lists: [string, Booking[], string][] = [
    ['Arrivals', facts.arrivals, 'No one arrives this day.'],
    ['Departures', facts.departures, 'No one leaves this day.'],
    ['Staying over', facts.staying, 'No one is staying over.'],
  ]
  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      {lists.map(([title, list, none]) => (
        <Card key={title} title={title} aside={list.length}>
          {list.length === 0 && <p className="text-sm text-stone-600">{none}</p>}
          <AnimatedList>
            {list.map((b) => {
              const { balance } = billFor(data, b)
              const people = b.adults + b.children
              return (
                <li key={b.id}>
                  <button className={`flex min-h-11 w-full items-center gap-3 rounded-md border px-3 py-1.5 text-left leading-tight ${look[b.status as Kind]}`} onClick={() => show(b.id)}>
                    <strong className="w-9 shrink-0">{b.unitId}</strong>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{guestName(data, b.guestId)}</span>
                      <span className="block text-sm">
                        {roomTypeOf(data, b.unitId).name} · {people} {people === 1 ? 'guest' : 'guests'} · {shortDate(b.checkIn)} to {shortDate(b.checkOut)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm">
                      <span className="block">{b.status}</span>
                      {balance > 0 && <span className="block font-semibold">{money(balance)} due</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </AnimatedList>
        </Card>
      ))}
      <Card title="Free rooms this night">
        <AnimatedList>
          {data.roomTypes
            .filter((t) => !hiddenTypes.includes(t.id))
            .map((t) => {
              const all = data.units.filter((u) => u.roomTypeId === t.id)
              const free = all.filter((u) => !findClash(data, u.id, date, addDays(date, 1))).length
              return (
                <li key={t.id} className="flex justify-between py-2">
                  <span>{t.name}</span>
                  <span className="font-semibold tabular-nums">
                    {free} of {all.length}
                  </span>
                </li>
              )
            })}
        </AnimatedList>
        {date >= today && (
          <Button className="mt-3 w-full" onClick={() => book(date)}>
            Book from this day
          </Button>
        )}
        {repairs.length > 0 && (
          <>
            <h3 className="mt-4 mb-1 text-sm font-semibold text-stone-900">Under repair</h3>
            <AnimatedList>
              {repairs.map((r) => (
                <li key={r.id} className={`rounded-md border px-3 py-2 text-sm ${look.Repair}`}>
                  <strong>{r.unitId}</strong> {r.label.replace('Repair: ', '')}, ready {shortDate(r.to)}
                </li>
              ))}
            </AnimatedList>
          </>
        )}
      </Card>
    </div>
  )
}

const row = 'grid grid-cols-[6rem_repeat(28,minmax(0,1fr))]'

/** Every room down the side, two weeks across. On a phone, one day as a list. */
function Rooms(props: {
  data: Data
  entries: Entry[]
  units: Data['units']
  days: ISODate[]
  today: ISODate
  show: (id: string) => void
  book: (unit: string, date: ISODate) => void
}) {
  const { data, entries, units, days, today, show, book } = props
  const [picked, setPicked] = useState(days[0])
  const canBook = (unitId: string, d: ISODate) => d >= today && !findClash(data, unitId, d, addDays(d, 1))
  return (
    <>
      <div className="card hidden max-h-[75dvh] overflow-auto p-0 md:block">
        <div className="min-w-4xl">
          <div className={`${row} sticky top-0 z-20 border-b border-stone-300 bg-white text-center text-sm`}>
            <span className="sticky left-0 z-10 bg-white" />
            {days.map((d) => (
              <span key={d} className={`col-span-2 border-l border-stone-200 py-1 ${d === today ? 'bg-amber-100 font-semibold' : ''}`}>
                <span className="block text-xs">{weekday(d)}</span>
                {shortDate(d)}
              </span>
            ))}
          </div>
          {units.map((u) => (
            <div key={u.id} className={`${row} relative h-11 border-b border-stone-200`}>
              <span className="sticky left-0 z-10 row-start-1 flex flex-col justify-center bg-white px-3 leading-tight">
                <strong>{u.id}</strong>
                <span className="text-xs text-stone-600">{roomTypeOf(data, u.id).name}</span>
              </span>
              {days.map((d, i) => {
                const style = { gridColumn: `${2 + i * 2} / span 2` }
                const base = `row-start-1 border-l border-stone-200 ${d === today ? 'bg-amber-50' : ''}`
                return canBook(u.id, d) ? (
                  <button
                    key={d}
                    // Out of the Tab order: over a thousand stops would bury the bookings, and New booking is in the menu.
                    tabIndex={-1}
                    aria-label={`Book ${u.id} from ${formatDate(d)}`}
                    className={`${base} cursor-pointer hover:bg-primary-50`}
                    style={style}
                    onClick={() => book(u.id, d)}
                  />
                ) : (
                  <span key={d} className={base} style={style} />
                )
              })}
              {stack(
                entries.filter((e) => e.unitId === u.id),
                days[0],
                days.length,
              ).map((p) => (
                <Bar key={p.item.id} placed={p} row={1} offset={2} label={p.item.label} show={show} />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="md:hidden">
        <div className="mb-3 flex snap-x gap-2 overflow-x-auto pb-2">
          {days.map((d) => (
            <button
              key={d}
              aria-pressed={d === picked}
              className="btn min-w-16 shrink-0 snap-start flex-col px-2 py-1 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white"
              onClick={() => setPicked(d)}
            >
              <span className="text-xs">{d === today ? 'Today' : weekday(d)}</span>
              {shortDate(d)}
            </button>
          ))}
        </div>
        <h3 className="mb-2 font-semibold">{formatDate(picked)}</h3>
        <AnimatedList>
          {units.map((u) => (
            <li key={u.id} className="flex gap-3 p-2">
              <strong className="w-10 shrink-0 pt-2.5 pl-1">{u.id}</strong>
              <div className="grid min-w-0 flex-1 gap-1">
                {entries
                  .filter((e) => e.unitId === u.id && e.from <= picked && (e.booking ? e.to >= picked : e.to > picked))
                  .toSorted((a, b) => a.from.localeCompare(b.from))
                  .map((e) =>
                    e.booking ? (
                      <button key={e.id} className={`min-h-11 rounded-md border px-3 py-1 text-left leading-tight ${look[e.kind]}`} onClick={() => show(e.id)}>
                        <span className="block truncate font-medium">{e.label}</span>
                        <span className="text-sm">
                          {e.kind}
                          {e.booking.checkOut === picked ? ' · leaves this day' : e.from === picked ? ' · arrives this day' : ''}
                        </span>
                      </button>
                    ) : (
                      <p key={e.id} className={`flex min-h-11 items-center rounded-md border px-3 ${look.Repair}`}>
                        {e.label}
                      </p>
                    ),
                  )}
                {canBook(u.id, picked) && (
                  <button className="min-h-11 rounded-md px-3 text-left text-primary-dark hover:bg-primary-50" onClick={() => book(u.id, picked)}>
                    Free: book
                  </button>
                )}
              </div>
            </li>
          ))}
        </AnimatedList>
      </div>
    </>
  )
}
