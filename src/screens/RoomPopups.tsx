// What a click on a room in the 3D or floor view opens, and the card beside the pointer.

import { type FormEvent, type ReactNode, useState } from 'react'
import { formatDate } from '../dates.ts'
import type { RoomNow } from '../property.ts'
import { addCharge, billFor, clockTime, endRepair, guestName, markRoom, money, roomTypeOf, shortDate, specsOf, startCleaning, type Result } from '../rules.ts'
import type { Booking, Data } from '../types.ts'
import { Button, ErrorNote, LookLabel, Popup, PopupButtons, Specs } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

type Props = Pick<ScreenProps, 'data' | 'save' | 'go'> & { room: RoomNow; onClose: () => void }

const people = (b: Booking) =>
  [`${b.adults} ${b.adults === 1 ? 'adult' : 'adults'}`, b.children && `${b.children} ${b.children === 1 ? 'child' : 'children'}`].filter(Boolean).join(', ')

const at = (date: string, time?: string) => `${shortDate(date)}${time ? `, ${clockTime(time)}` : ''}`

function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
      {facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-sm text-stone-600">{name}</dt>
          <dd className="text-right font-medium wrap-anywhere text-stone-900 tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function stayFacts(data: Data, b: Booking): [string, ReactNode][] {
  const bill = billFor(data, b)
  const { checkInTime, checkOutTime } = data.settings
  return [
    ['Guest', guestName(data, b.guestId)],
    ['Check-in', at(b.checkIn, checkInTime)],
    ['Check-out', at(b.checkOut, checkOutTime)],
    ['Guests', people(b)],
    ['Bill so far', money(bill.total)],
    bill.balance < 0
      ? ['To return', money(-bill.balance)]
      : ['Still to pay', <span key="due" className={bill.balance > 0 ? 'text-red-700' : 'text-emerald-800'}>{bill.balance > 0 ? money(bill.balance) : 'Paid'}</span>],
  ]
}

const clickDoes: Record<RoomNow['look'], string> = {
  Available: 'Click to book this room',
  Occupied: 'Click for the guest and bill',
  'Checkout pending': 'Click for the guest and bill',
  Reserved: 'Click for the reservation',
  Housekeeping: 'Click to manage cleaning',
  Maintenance: 'Click for the repair',
}

export function RoomCard({ data, room }: { data: Data; room: RoomNow }) {
  const type = roomTypeOf(data, room.unit.id)
  const { booking, repair, next, look } = room
  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-2xl leading-none font-bold text-stone-900">{room.unit.id}</p>
          <p className="mt-1 text-sm text-stone-600">{type.name}</p>
        </div>
        <LookLabel look={look} />
      </div>
      {booking && <Facts facts={stayFacts(data, booking)} />}
      {look === 'Available' && <Facts facts={[['Price', `${money(type.roomOnlyPrice)} a night`], ['Holds', `${type.maxGuests} guests`]]} />}
      {repair && <Facts facts={[['Repair', repair.reason], ['Ready on', shortDate(repair.to)]]} />}
      {look === 'Housekeeping' && <p>{room.unit.cleaning ? 'Being cleaned now' : 'Needs cleaning'}</p>}
      {next && next !== booking && <p className="text-sm font-medium text-primary">Next: {guestName(data, next.guestId)}</p>}
      <p className="border-t border-stone-200 pt-2 text-sm text-stone-600">{clickDoes[look]}</p>
    </div>
  )
}

/** For every room except a free one, which opens New booking. */
export function RoomPopup(props: Props) {
  const { data, save, go, room, onClose } = props
  const action = useAction(save)
  const [ordering, setOrdering] = useState(false)
  const { booking, repair, next, look } = room
  const { id, cleaning } = room.unit
  const today = data.settings.demoDate
  const change = async (result: Result) => {
    if (await action.run(result)) onClose()
  }
  if (ordering && booking) return <FoodOrder {...props} booking={booking} onClose={() => setOrdering(false)} />
  return (
    <Popup title={`Room ${id}, ${roomTypeOf(data, id).name}`} onClose={onClose}>
      <div className="space-y-4">
        <LookLabel look={look} />
        <Specs names={specsOf(data, id)} />
        {booking && <Facts facts={[['Booking', booking.id], ...stayFacts(data, booking), ['Mobile', data.guests.find((g) => g.id === booking.guestId)?.mobile]]} />}
        {booking?.requests && <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm">Asked for: {booking.requests}</p>}
        {repair && <Facts facts={[['What is wrong', repair.reason], ['Since', formatDate(repair.from)], ['Ready on', formatDate(repair.to)]]} />}
        {look === 'Housekeeping' && <p>{cleaning ? 'This room is being cleaned now.' : 'This room needs cleaning before the next guest.'}</p>}
        {look === 'Available' && <p>Nobody was in this room on this day.</p>}
        {next && next !== booking && (
          <p>
            Next guest: <span className="font-medium text-stone-900">{guestName(data, next.guestId)}</span>, {shortDate(next.checkIn)} to {shortDate(next.checkOut)}
          </p>
        )}
        <ErrorNote>{action.error}</ErrorNote>
        <div className="grid gap-2">
          {booking && look !== 'Reserved' && (
            <>
              <Button look="primary" onClick={() => go('check-out', booking.id)}>
                {look === 'Checkout pending' && booking.checkOut <= today ? 'Open bill and check out' : 'Open full bill'}
              </Button>
              {booking.status === 'Checked-in' && <Button onClick={() => setOrdering(true)}>Add food order</Button>}
            </>
          )}
          {booking && look === 'Reserved' && (
            <>
              {booking.checkIn <= today && (
                <Button look="primary" onClick={() => go('check-in', booking.id)}>
                  Check in
                </Button>
              )}
              <Button onClick={() => go('calendar', booking.id)}>Open reservation</Button>
            </>
          )}
          {look === 'Housekeeping' && (
            <>
              <Button look="primary" onClick={() => change(markRoom(data, id, true))}>
                Mark clean
              </Button>
              {!cleaning && <Button onClick={() => change(startCleaning(data, id))}>Start cleaning</Button>}
            </>
          )}
          {repair && repair.from <= today && (
            <Button look="primary" onClick={() => change(endRepair(data, repair.id))}>
              Repair finished
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Popup>
  )
}

/** Food from the owner's list of services, straight onto the bill of the guest in the room. */
export function FoodOrder({ data, save, room, booking, onClose }: Pick<ScreenProps, 'data' | 'save'> & { room: { unit: { id: string } }; onClose: () => void; booking: Booking }) {
  const action = useAction(save)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const menu = data.settings.extras.filter((e) => e.food)
  const ordered = menu.filter((e) => counts[e.name])
  const total = ordered.reduce((n, e) => n + e.price * counts[e.name], 0)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ordered.length) return action.setError('Choose at least one item')
    let result: Result = { ok: true, data }
    for (const { name, price, gstRate } of ordered) {
      if (!result.ok) break
      const n = counts[name]
      // Written the way New booking writes it, so reports count it the same
      result = addCharge(result.data, booking.id, { description: n === 1 ? name : `${name} × ${n}`, amount: price * n, gstRate })
    }
    if (await action.run(result)) onClose()
  }
  const step = (name: string, by: number) => setCounts({ ...counts, [name]: Math.min(50, Math.max(0, (counts[name] ?? 0) + by)) })
  return (
    <Popup title={`Food order for room ${room.unit.id}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p>
          Goes on the bill of <span className="font-medium text-stone-900">{guestName(data, booking.guestId)}</span>.
        </p>
        {menu.length === 0 && <p>There is no food in the list of services yet. The owner adds it in Settings, under Resort, prices and GST.</p>}
        <ul className="divide-y divide-stone-200">
          {menu.map((e) => (
            <li key={e.name} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-stone-900">{e.name}</span>
                <span className="text-sm text-stone-600">
                  {money(e.price)} + {e.gstRate}% GST
                </span>
              </span>
              <Button aria-label={`One less ${e.name}`} disabled={!counts[e.name]} onClick={() => step(e.name, -1)}>
                −
              </Button>
              <output aria-label={`${e.name}, how many`} className="w-6 text-center font-semibold tabular-nums">
                {counts[e.name] ?? 0}
              </output>
              <Button aria-label={`One more ${e.name}`} onClick={() => step(e.name, 1)}>
                +
              </Button>
            </li>
          ))}
        </ul>
        <p className="flex justify-between font-semibold text-stone-900">
          <span>Total before GST</span>
          <span className="tabular-nums">{money(total)}</span>
        </p>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Add to bill</PopupButtons>
      </form>
    </Popup>
  )
}
