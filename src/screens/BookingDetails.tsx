import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  discountOf,
  discountPercent,
  givenAs,
  parsePercent,
  billFor,
  can,
  cancelRooms,
  changeStay,
  chargedNights,
  editBooking,
  findClash,
  groupOf,
  money,
  nightsBetween,
  parseRupees,
  priceAfterMove,
  type Result,
  shortDate,
  specsOf,
  takesExtraBed,
} from '../rules.ts'
import type { Booking, BookingSource, MealPlan, PaymentMode, ScreenProps } from '../types.ts'
import { DiscountInput } from '../DiscountInput.tsx'
import { MoneyInput } from '../ui.tsx'

const sources: BookingSource[] = ['Walk-in', 'Phone', 'Travel site', 'Agent']
const meals: MealPlan[] = ['Room only', 'With breakfast']

/** The pop-up for one booking: its details, moving or changing the stay, and cancelling. */
export default function BookingDetails({
  booking: b,
  data,
  role,
  go,
  save,
  onClose,
}: Pick<ScreenProps, 'data' | 'role' | 'go'> & {
  booking: Booking
  /** Returns why it was refused, or '' once saved. */
  save: (result: Result, done: string) => Promise<string>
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
  const [together, setTogether] = useState(true)
  const start = {
    adults: String(b.adults),
    children: String(b.children),
    mealPlan: b.mealPlan,
    ...givenAs(b),
    extraBed: b.extraBedPerNight > 0,
    source: b.source,
    requests: b.requests ?? '',
  }
  const [edit, setEdit] = useState(start)
  const change = (part: Partial<typeof start>) => setEdit({ ...edit, ...part })
  const edited = JSON.stringify(edit) !== JSON.stringify(start)

  const guest = data.guests.find((g) => g.id === b.guestId)
  const typeOf = (unitId: string) =>
    data.roomTypes.find((t) => t.id === data.units.find((u) => u.id === unitId)?.roomTypeId)
  const bill = billFor(data, b)
  const paidOn = (x: Booking) => billFor(data, x).received - billFor(data, x).refunded
  const paid = bill.received - bill.refunded
  // Rooms booked together can be cancelled together. A no-show is only for rooms due by now.
  const endable = groupOf(data, b).filter((x) => x.status === 'Confirmed' && (ending !== 'No-show' || x.checkIn <= data.settings.demoDate))
  const endingRooms = together && endable.length > 1 ? endable : [b]
  const held = endingRooms.reduce((n, x) => n + paidOn(x), 0)
  const today = data.settings.demoDate
  const stayNights = nightsBetween(b.checkIn, b.checkOut)
  // The nights on the bill: extra nights that were let off are not among them
  const nights = chargedNights(b)
  const changed = next.unitId !== b.unitId || next.checkIn !== b.checkIn || next.checkOut !== b.checkOut
  const movedPrice = next.unitId === b.unitId ? b.pricePerNight : priceAfterMove(data, b, next.unitId, role)
  const amount = held > 0 ? parseRupees(refund) : 0
  // As changeStay looks: nights the stay already has cannot clash, new ones can
  const stillHere = b.status !== 'Checked-in' ? next.checkIn : b.checkOut < today ? b.checkOut : today

  const submitChange = async (e: FormEvent) => {
    e.preventDefault()
    setProblem(
      await save(
        changeStay(data, b.id, next, role),
        `${b.id} saved: ${next.unitId}, ${shortDate(next.checkIn)} to ${shortDate(next.checkOut)}.`,
      ),
    )
  }
  const submitEnd = async (e: FormEvent) => {
    e.preventDefault()
    if (!ending) return
    if (amount === null) return setProblem('Enter the refund in rupees, or 0 for none')
    const refundNote = amount > 0 ? ` Refund of ${money(amount)} ${can(role, 'approve refunds') ? 'approved' : 'sent to the owner for approval'}.` : ''
    setProblem(
      await save(
        cancelRooms(data, endingRooms.map((x) => x.id), ending, { amount, mode, reference: '' }, role),
        `${endingRooms.map((x) => x.id).join(', ')} marked ${ending.toLowerCase()}.${refundNote}`,
      ),
    )
  }
  const submitEdit = async (e: FormEvent) => {
    e.preventDefault()
    const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN)
    const byPercent = edit.discountIn === 'Percentage'
    const discount = edit.discount.trim() === '' ? 0 : byPercent ? parsePercent(edit.discount) : parseRupees(edit.discount)
    if (discount === null) return setProblem(byPercent ? 'Enter the discount as a number from 0 to 100' : 'Enter the discount in rupees')
    // One that was agreed for each night before stays as it is, until it is changed here
    const same = edit.discount === start.discount && edit.discountIn === start.discountIn
    const off = byPercent ? { discountPerNight: 0, discountPercent: discount } : same ? { discountPerNight: b.discountPerNight, discountInAll: b.discountInAll } : { discountPerNight: 0, discountInAll: discount }
    const { mealPlan, extraBed, source, requests } = edit
    setProblem(
      await save(
        editBooking(data, b.id, { adults: whole(edit.adults), children: whole(edit.children), mealPlan, ...off, extraBed, source, requests }),
        `${b.id} saved.`,
      ),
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
          ['Unit', [b.unitId, typeOf(b.unitId)?.name, ...specsOf(data, b.unitId)].join(', ')],
          ...(b.groupId ? [['Booked with', groupOf(data, b).filter((x) => x !== b).map((x) => `${x.unitId} (${x.id})`).join(', ')]] : []),
          ['Stay', `${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}, ${stayNights} night${stayNights === 1 ? '' : 's'}${stayNights > nights ? `, ${stayNights - nights} not charged` : ''}`],
          ['Guests', `${b.adults} adult${b.adults === 1 ? '' : 's'}${b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''}`],
          ['Plan', `${b.mealPlan}, ${money(b.pricePerNight)} a night before GST`],
          ...(discountOf(b) ? [['Discount', `${money(discountOf(b))} off the stay${discountPercent(b) ? `, ${discountPercent(b)}%` : ''}`]] : []),
          ...(b.extraBedPerNight ? [['Extra bed', `${money(b.extraBedPerNight)} a night`]] : []),
          ['Paid', money(paid)],
          [bill.balance < 0 ? 'To return' : 'Balance', money(Math.abs(bill.balance))],
          ['Source', b.source],
          ...(b.requests ? [['Requests', b.requests]] : []),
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
                  {[u.id, typeOf(u.id)?.name, ...specsOf(data, u.id)].join(', ')}
                  {findClash(data, u.id, stillHere, next.checkOut, b.id) ? ' (not free)' : ''}
                </option>
              ))}
            </select>
          </label>
          {typeOf(next.unitId) !== typeOf(b.unitId) &&
            (movedPrice === b.pricePerNight ? (
              <p className="col-span-2 text-sm">The agreed price stays at {money(b.pricePerNight)} a night.</p>
            ) : (
              <p className="col-span-2 text-sm">
                This is a dearer room, so the price becomes {money(movedPrice)} a night. Only the owner can move a booking to a dearer room at the
                agreed price.
              </p>
            ))}
          <button className="btn btn-primary col-span-2" disabled={!changed}>
            Save changes
          </button>
        </form>
      )}

      {(b.status === 'Confirmed' || b.status === 'Checked-in') && !ending && (
        <details className="mt-4 border-t border-stone-200 pt-2">
          <summary className="min-h-11 cursor-pointer content-center font-medium">Change guests, meals, discount or requests</summary>
          <form onSubmit={submitEdit} noValidate className="grid grid-cols-2 gap-3 pt-2 pb-1">
            <label className="grid min-w-0 gap-1 text-sm">
              Adults
              <input
                inputMode="numeric"
                className="field w-full min-w-0 disabled:bg-stone-100"
                disabled={b.status === 'Checked-in'}
                value={edit.adults}
                onChange={(e) => change({ adults: e.target.value })}
              />
            </label>
            <label className="grid min-w-0 gap-1 text-sm">
              Children
              <input inputMode="numeric" className="field w-full min-w-0" value={edit.children} onChange={(e) => change({ children: e.target.value })} />
            </label>
            <label className="grid min-w-0 content-start gap-1 text-sm">
              Meals
              <select className="field w-full min-w-0" value={edit.mealPlan} onChange={(e) => change({ mealPlan: e.target.value as MealPlan })}>
                {meals.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm">
              Booking type
              <select className="field w-full min-w-0" value={edit.source} onChange={(e) => change({ source: e.target.value as BookingSource })}>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end text-sm">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                disabled={!edit.extraBed && !takesExtraBed(data, b.unitId)}
                checked={edit.extraBed}
                onChange={(e) => change({ extraBed: e.target.checked })}
              />
              Extra bed{!takesExtraBed(data, b.unitId) && !edit.extraBed && ', does not fit here'}
            </label>
            <div className="col-span-2">
              <DiscountInput value={edit} onChange={change} price={edit.mealPlan === b.mealPlan ? b.pricePerNight * nights : undefined} limit={data.settings.discountLimit} />
            </div>
            <label className="col-span-2 grid gap-1 text-sm">
              Special requests
              <textarea rows={2} className="field w-full py-2" value={edit.requests} onChange={(e) => change({ requests: e.target.value })} />
            </label>
            <p className="col-span-2 text-sm text-stone-600">
              A new price covers every night of the stay.
              {b.status === 'Checked-in' && ' Adults cannot change after check-in, because their IDs are recorded.'}
            </p>
            <button className="btn btn-primary col-span-2" disabled={!edited}>
              Save booking details
            </button>
          </form>
        </details>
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
          {endable.length > 1 && (
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5 accent-primary" checked={together} onChange={(e) => setTogether(e.target.checked)} />
              All {endable.length} rooms booked together: {endable.map((x) => x.unitId).join(', ')}
            </label>
          )}
          {held > 0 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid min-w-0 gap-1 text-sm">
                  Refund (₹)
                  <MoneyInput required value={refund} onChange={setRefund} />
                </label>
                <label className="grid min-w-0 content-start gap-1 text-sm">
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
