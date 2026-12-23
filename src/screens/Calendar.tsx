import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatDate } from '../dates.ts'
import {
  addDays,
  billFor,
  can,
  cancelBooking,
  changeStay,
  findClash,
  heldUntil,
  money,
  nightsBetween,
  parseRupees,
  type Result,
  shortDate,
} from '../rules.ts'
import type { Booking, Data, ISODate, PaymentMode, ScreenProps } from '../types.ts'
import { Page } from '../ui.tsx'

const DAYS = 14
const row = 'grid grid-cols-[6rem_repeat(28,minmax(0,1fr))]'
const look: Partial<Record<Booking['status'], string>> = {
  Confirmed: 'border-blue-700 bg-blue-100 text-blue-950',
  'Checked-in': 'border-blue-800 bg-blue-800 text-white',
  'Checked-out': 'border-stone-400 border-dashed bg-white text-stone-600',
}
const repairLook = 'border-stone-400 bg-stone-300 text-stone-900'

const weekday = (date: ISODate) => formatDate(date).slice(0, 3)
const guestOf = (data: Data, b: Booking) => data.guests.find((g) => g.id === b.guestId)
/** Cancelled and no-show bookings hold no unit, so they are not drawn. */
const drawn = (b: Booking) => b.status in look

export default function Calendar({ data, role, params, go, save }: ScreenProps) {
  const today = data.settings.demoDate
  const linked = data.bookings.find((b) => b.id === params.booking)
  // Counted from the demo date, so the calendar moves along each day.
  const [offset, setOffset] = useState(linked ? nightsBetween(today, linked.checkIn) : 0)
  const [picked, setPicked] = useState(0)
  const [openId, setOpenId] = useState(linked?.id)
  const [notice, setNotice] = useState('')

  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, offset + i))
  const open = data.bookings.find((b) => b.id === openId)
  const show = (id: string) => {
    setNotice('')
    setOpenId(id)
  }
  const book = (unit: string, date: ISODate) => go('new-booking', { unit, date })
  const canBook = (unitId: string, date: ISODate) =>
    date >= today && !findClash(data, unitId, date, addDays(date, 1))

  return (
    <Page title="Calendar">
      <div className="mb-3 flex items-center gap-2">
        <button className="btn px-3" aria-label="Previous week" onClick={() => setOffset(offset - 7)}>
          ‹
        </button>
        <button className="btn px-3" aria-label="Next week" onClick={() => setOffset(offset + 7)}>
          ›
        </button>
        <input
          type="date"
          className="field min-w-0 flex-1 md:flex-none"
          aria-label="Show from date"
          value={days[0]}
          onChange={(e) => {
            if (!e.target.value) return
            setOffset(nightsBetween(today, e.target.value))
            setPicked(0)
          }}
        />
        <button
          className="btn px-3"
          onClick={() => {
            setOffset(0)
            setPicked(0)
          }}
        >
          Today
        </button>
      </div>

      <p role="status" className={notice && 'mb-3 rounded-md bg-blue-50 px-3 py-2 text-blue-950'}>
        {notice}
      </p>

      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {[...Object.entries(look), ['Repair', repairLook]].map(([name, colours]) => (
          <li key={name} className="flex items-center gap-1.5">
            <span className={`size-4 rounded-sm border ${colours}`} />
            {name}
          </li>
        ))}
      </ul>

      {/* Computer: units down, days across. A bar runs from midday to midday, so a same-day turnover fits in one square. */}
      <div className="card hidden max-h-[75dvh] overflow-auto p-0 md:block">
        <div className="min-w-4xl">
          <div className={`${row} sticky top-0 z-20 border-b border-stone-300 bg-white text-center text-sm`}>
            <span className="sticky left-0 z-10 bg-white" />
            {days.map((d) => (
              <span
                key={d}
                className={`col-span-2 border-l border-stone-200 py-1 ${d === today ? 'bg-amber-100 font-semibold' : ''}`}
              >
                <span className="block text-xs">{weekday(d)}</span>
                {shortDate(d)}
              </span>
            ))}
          </div>

          {data.units.map((u) => (
            <div key={u.id} className={`${row} relative h-11 border-b border-stone-200`}>
              <span className="sticky left-0 z-10 row-start-1 flex flex-col justify-center bg-white px-3 leading-tight">
                <strong>{u.id}</strong>
                <span className="text-xs text-stone-600">{data.roomTypes.find((t) => t.id === u.roomTypeId)?.name}</span>
              </span>
              {days.map((d, i) => {
                const style = { gridColumn: `${2 + i * 2} / span 2` }
                const base = `row-start-1 border-l border-stone-200 ${d === today ? 'bg-amber-50' : ''}`
                return canBook(u.id, d) ? (
                  <button
                    key={d}
                    // Out of the Tab order: 336 stops would bury the bookings, and New booking is in the menu.
                    tabIndex={-1}
                    aria-label={`Book ${u.id} from ${formatDate(d)}`}
                    className={`${base} cursor-pointer text-blue-800 hover:bg-blue-50`}
                    style={style}
                    onClick={() => book(u.id, d)}
                  />
                ) : (
                  <span key={d} className={base} style={style} />
                )
              })}
              {data.repairBlocks
                .filter((r) => r.unitId === u.id)
                .map((r) => (
                  <Bar key={r.id} start={days[0]} from={r.from} to={r.to} colours={repairLook} label={`Repair: ${r.reason}`} />
                ))}
              {data.bookings
                .filter((b) => b.unitId === u.id && drawn(b))
                .map((b) => (
                  <Bar
                    key={b.id}
                    start={days[0]}
                    from={b.checkIn}
                    to={heldUntil(data, b)}
                    colours={look[b.status]!}
                    label={guestOf(data, b)?.name ?? b.id}
                    detail={`${b.id}, ${b.status}, ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}`}
                    onClick={() => show(b.id)}
                  />
                ))}
            </div>
          ))}
        </div>
      </div>

      {/* Phone: one day as a list, with a strip of days to swipe */}
      <div className="md:hidden">
        <div className="mb-3 flex snap-x gap-2 overflow-x-auto pb-2">
          {days.map((d, i) => (
            <button
              key={d}
              aria-pressed={i === picked}
              className="btn min-w-16 shrink-0 snap-start flex-col px-2 py-1 text-sm aria-pressed:border-blue-800 aria-pressed:bg-blue-800 aria-pressed:text-white"
              onClick={() => setPicked(i)}
            >
              <span className="text-xs">{d === today ? 'Today' : weekday(d)}</span>
              {shortDate(d)}
            </button>
          ))}
        </div>
        <h2 className="mb-2 font-semibold">{formatDate(days[picked])}</h2>
        <ul className="card divide-y divide-stone-200 p-0">
          {data.units.map((u) => {
            const d = days[picked]
            const stays = data.bookings
              .filter((b) => b.unitId === u.id && drawn(b) && b.checkIn <= d && heldUntil(data, b) >= d)
              .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
            const repair = data.repairBlocks.find((r) => r.unitId === u.id && r.from <= d && r.to > d)
            return (
              <li key={u.id} className="flex gap-3 p-2">
                <strong className="w-10 shrink-0 pt-2.5 pl-1">{u.id}</strong>
                <div className="grid min-w-0 flex-1 gap-1">
                  {stays.map((b) => (
                    <button
                      key={b.id}
                      className={`min-h-11 rounded-md border px-3 py-1 text-left leading-tight ${look[b.status]}`}
                      onClick={() => show(b.id)}
                    >
                      <span className="block truncate font-medium">{guestOf(data, b)?.name}</span>
                      <span className="text-sm">
                        {b.status}
                        {b.checkOut === d ? ' · leaves this day' : b.checkIn === d ? ' · arrives this day' : ''}
                      </span>
                    </button>
                  ))}
                  {repair && <p className={`flex min-h-11 items-center rounded-md border px-3 ${repairLook}`}>Repair: {repair.reason}</p>}
                  {canBook(u.id, d) && (
                    <button
                      className="min-h-11 rounded-md px-3 text-left text-blue-900 hover:bg-blue-50"
                      onClick={() => book(u.id, d)}
                    >
                      Free: book
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      {open && (
        <Details
          key={open.id}
          booking={open}
          data={data}
          role={role}
          go={go}
          onClose={() => setOpenId(undefined)}
          save={(result, done) => {
            if (!result.ok) return result.reason
            if (!save(result.data)) return 'Not saved. This browser refused to store the change.'
            setNotice(done)
            setOpenId(undefined)
            return ''
          }}
        />
      )}
    </Page>
  )
}

function Bar(props: {
  start: ISODate
  from: ISODate
  to: ISODate
  colours: string
  label: string
  detail?: string
  onClick?: () => void
}) {
  // Two columns per day; +1 puts both ends at midday.
  const from = nightsBetween(props.start, props.from) * 2 + 1
  const to = nightsBetween(props.start, props.to) * 2 + 1
  if (to <= 0 || from >= DAYS * 2) return null
  const text = props.detail ? `${props.label}, ${props.detail}` : props.label
  const shared = {
    title: text,
    style: { gridColumn: `${2 + Math.max(from, 0)} / ${2 + Math.min(to, DAYS * 2)}` },
    className: `z-[1] row-start-1 mx-px my-1 truncate rounded border px-1.5 text-left text-sm ${props.colours}`,
  }
  return props.onClick ? (
    <button {...shared} aria-label={text} onClick={props.onClick}>
      {props.label}
    </button>
  ) : (
    <span {...shared} className={`${shared.className} flex items-center`}>
      <span className="truncate">{props.label}</span>
    </span>
  )
}

function Details({
  booking: b,
  data,
  role,
  go,
  save,
  onClose,
}: Pick<ScreenProps, 'data' | 'role' | 'go'> & {
  booking: Booking
  /** Returns why it was refused, or '' once saved. */
  save: (result: Result, done: string) => string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  const [next, setNext] = useState({ unitId: b.unitId, checkIn: b.checkIn, checkOut: b.checkOut })
  const [ending, setEnding] = useState<'Cancelled' | 'No-show'>()
  const [refund, setRefund] = useState('')
  const [mode, setMode] = useState<PaymentMode>('UPI')
  const [problem, setProblem] = useState('')

  const guest = guestOf(data, b)
  const typeOf = (unitId: string) =>
    data.roomTypes.find((t) => t.id === data.units.find((u) => u.id === unitId)?.roomTypeId)
  const bill = billFor(data, b)
  const held = bill.received - bill.refunded
  const today = data.settings.demoDate
  const nights = nightsBetween(b.checkIn, b.checkOut)
  const changed = next.unitId !== b.unitId || next.checkIn !== b.checkIn || next.checkOut !== b.checkOut
  const amount = held > 0 ? parseRupees(refund) : 0
  const stillHere = b.status === 'Checked-in' && next.checkIn < today ? today : next.checkIn

  const submitChange = (e: FormEvent) => {
    e.preventDefault()
    setProblem(
      save(
        changeStay(data, b.id, next),
        `${b.id} saved: ${next.unitId}, ${shortDate(next.checkIn)} to ${shortDate(next.checkOut)}.`,
      ),
    )
  }
  const submitEnd = (e: FormEvent) => {
    e.preventDefault()
    if (!ending) return
    if (amount === null) return setProblem('Enter the refund in rupees, or 0 for none')
    const refundNote = amount > 0 ? ` Refund of ${money(amount)} ${can(role, 'approve refunds') ? 'approved' : 'sent to the owner for approval'}.` : ''
    setProblem(
      save(cancelBooking(data, b.id, ending, { amount, mode, reference: '' }, role), `${b.id} marked ${ending.toLowerCase()}.${refundNote}`),
    )
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="booking-title"
      className="m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-lg p-4 text-stone-900 backdrop:bg-black/50"
      onClose={onClose}
    >
      <div className="flex items-start gap-3">
        <div className="mr-auto min-w-0">
          <h2 id="booking-title" className="text-xl font-semibold">
            {guest?.name}
          </h2>
          <p className="text-stone-600">
            {b.id} · {b.status}
          </p>
        </div>
        <button className="btn px-3" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>

      <dl className="my-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {[
          ['Mobile', guest?.mobile],
          ['Unit', `${b.unitId}, ${typeOf(b.unitId)?.name}`],
          ['Stay', `${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}, ${nights} night${nights === 1 ? '' : 's'}`],
          ['Guests', `${b.adults} adult${b.adults === 1 ? '' : 's'}${b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''}`],
          ['Plan', `${b.mealPlan}, ${money(b.pricePerNight)} a night before GST`],
          ['Paid', money(held)],
          [bill.balance < 0 ? 'To return' : 'Balance', money(Math.abs(bill.balance))],
          ['Source', b.source],
        ].map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-stone-600">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {b.status === 'Confirmed' && b.checkIn <= today && (
        <button className="btn btn-primary mb-4 w-full" onClick={() => go('check-in', { booking: b.id })}>
          Go to check-in
        </button>
      )}
      {b.status === 'Checked-in' && (
        <button className="btn btn-primary mb-4 w-full" onClick={() => go('check-out', { booking: b.id })}>
          Go to check-out
        </button>
      )}

      {problem && (
        <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-red-900">
          {problem}
        </p>
      )}

      {(b.status === 'Confirmed' || b.status === 'Checked-in') && !ending && (
        <form onSubmit={submitChange} className="grid grid-cols-2 gap-3 border-t border-stone-200 pt-4">
          <label className="grid min-w-0 gap-1 text-sm">
            Check-in
            <input
              type="date"
              required
              className="field w-full min-w-0 disabled:bg-stone-100"
              disabled={b.status === 'Checked-in'}
              value={next.checkIn}
              onChange={(e) => setNext({ ...next, checkIn: e.target.value })}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            Check-out
            <input
              type="date"
              required
              className="field w-full min-w-0"
              value={next.checkOut}
              onChange={(e) => setNext({ ...next, checkOut: e.target.value })}
            />
          </label>
          <label className="col-span-2 grid gap-1 text-sm">
            Unit
            <select className="field" value={next.unitId} onChange={(e) => setNext({ ...next, unitId: e.target.value })}>
              {data.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id}, {typeOf(u.id)?.name}
                  {findClash(data, u.id, stillHere, next.checkOut, b.id) ? ' (not free)' : ''}
                </option>
              ))}
            </select>
          </label>
          {typeOf(next.unitId) !== typeOf(b.unitId) && (
            <p className="col-span-2 text-sm">The agreed price stays at {money(b.pricePerNight)} a night.</p>
          )}
          <button className="btn btn-primary col-span-2" disabled={!changed}>
            Save changes
          </button>
        </form>
      )}

      {b.status === 'Confirmed' && !ending && (
        <div className="mt-3 flex gap-3">
          <button className="btn flex-1" onClick={() => (setProblem(''), setEnding('Cancelled'))}>
            Cancel booking
          </button>
          {b.checkIn <= today && (
            <button className="btn flex-1" onClick={() => (setProblem(''), setEnding('No-show'))}>
              Mark no-show
            </button>
          )}
        </div>
      )}

      {ending && (
        <form onSubmit={submitEnd} className="grid gap-3 border-t border-stone-200 pt-4">
          <h3 className="font-semibold">{ending === 'Cancelled' ? 'Cancel this booking?' : 'Mark as no-show?'}</h3>
          {held > 0 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid min-w-0 gap-1 text-sm">
                  Refund (₹)
                  <input
                    type="number"
                    inputMode="decimal"
                    required
                    min={0}
                    max={held / 100}
                    step="0.01"
                    className="field w-full min-w-0"
                    value={refund}
                    onChange={(e) => setRefund(e.target.value)}
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-sm">
                  Refund by
                  <select className="field" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
                    {(['UPI', 'Cash', 'Card', 'Bank'] satisfies PaymentMode[]).map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-sm">
                {money(held)} paid.
                {amount !== null && amount <= held && ` ${money(held - amount)} will be kept as a cancellation charge.`}
                {!can(role, 'approve refunds') && ' The owner must approve any refund.'}
              </p>
            </>
          )}
          <div className="flex gap-3">
            <button type="button" className="btn flex-1" onClick={() => (setProblem(''), setEnding(undefined))}>
              Go back
            </button>
            <button className="btn flex-1 border-red-800 bg-red-800 text-white hover:bg-red-900">
              {ending === 'Cancelled' ? 'Cancel booking' : 'Mark no-show'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
