import type { ReactNode } from 'react'
import ActivityTerrain from '@/components/kokonutui/activity-terrain.tsx'
import { roomsInUse } from '../calendar.ts'
import {
  billFor,
  can,
  decideRefund,
  guestName,
  money,
  monthRevenue,
  roomState,
  shortDate,
  todaySummary,
} from '../rules.ts'
import type { Booking, Payment, PaymentMode } from '../types.ts'
import { Button, Card, ErrorNote, Label, Page, RoomLabel } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const sum = (payments: Payment[]) => payments.reduce((n, p) => n + p.amount, 0)
const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']

export default function Today({ data, role, save, go }: ScreenProps) {
  const s = todaySummary(data)
  const today = data.settings.demoDate
  const dues = s.dues.reduce((n, d) => n + d.balance, 0)

  return (
    <Page title="Today" aside={<span className="text-stone-600">{shortDate(today)}</span>}>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-stone-200 bg-stone-200 shadow-box md:grid-cols-5">
        <Figure label="Arrivals" value={s.arrivals.length} />
        <Figure label="Departures" value={s.departures.length} />
        <Figure
          label="Occupied"
          value={`${s.occupied} of ${s.units}`}
          note={s.outOfOrder ? `${s.outOfOrder} out of order` : undefined}
        />
        <Figure label="Dues in the house" value={money(dues)} />
        <Figure label="Money recorded today" value={money(sum(s.received) - sum(s.refunded))} wide />
      </dl>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Arrivals" aside="Tap to check in">
          <Rows empty="No arrivals left today.">
            {s.arrivals.map((b) => (
              <Row key={b.id} booking={b} name={guestName(data, b.guestId)} onOpen={() => go('check-in', b.id)}>
                {b.checkIn < today && <Label tone="amber">Due {shortDate(b.checkIn)}</Label>}
                <RoomLabel state={roomState(data, b.unitId)} />
              </Row>
            ))}
          </Rows>
        </Card>

        <Card title="Departures" aside="Tap to check out">
          <Rows empty="No departures left today.">
            {s.departures.map((b) => {
              const { balance } = billFor(data, b)
              return (
                <Row key={b.id} booking={b} name={guestName(data, b.guestId)} onOpen={() => go('check-out', b.id)}>
                  {b.checkOut < today && <Label tone="amber">Due {shortDate(b.checkOut)}</Label>}
                  <span className="tabular-nums">
                    {balance > 0 ? `${money(balance)} due` : balance < 0 ? `${money(-balance)} to return` : 'Paid'}
                  </span>
                </Row>
              )
            })}
          </Rows>
        </Card>

        <div className="min-w-0 space-y-4">
          <Activity data={data} />
          <Card title="Dues in the house" aside={money(dues)}>
            <Rows empty="Every guest in the house has paid.">
              {s.dues
                .toSorted((a, b) => b.balance - a.balance)
                .map(({ booking: b, balance }) => (
                  <Row key={b.id} booking={b} name={guestName(data, b.guestId)} onOpen={() => go('check-out', b.id)}>
                    <span className="tabular-nums">{money(balance)}</span>
                  </Row>
                ))}
            </Rows>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Money recorded today">
            <dl>
              {modes.map((mode) => (
                <Amount key={mode} label={mode} value={money(sum(s.received.filter((p) => p.mode === mode)))} />
              ))}
              <Amount label="Returned to guests" value={money(-sum(s.refunded))} />
            </dl>
          </Card>
          {can(role, 'approve refunds') && <Refunds {...{ data, role, save, go }} waiting={s.refundsWaiting} />}
          {can(role, 'revenue') && <Revenue data={data} />}
        </div>
      </div>
    </Page>
  )
}

const activityWeeks = 8

function Activity({ data }: Pick<ScreenProps, 'data'>) {
  const nights = roomsInUse(data, activityWeeks)
  const counts = nights.map((n) => n.rooms)
  const busiest = nights.reduce((a, b) => (b.rooms >= a.rooms ? b : a))
  return (
    <ActivityTerrain
      // It draws its data once, so new numbers need a new one
      key={`${data.settings.demoDate} ${counts}`}
      title="Resort activity"
      summary={`Rooms in use each night, last ${activityWeeks} weeks. ${busiest.rooms ? `Busiest: ${busiest.rooms} on ${shortDate(busiest.date)}` : 'No guests yet'}`}
      unit={['room in use', 'rooms in use']}
      data={counts}
      endDate={data.settings.demoDate}
    />
  )
}

function Figure({ label, value, note, wide }: { label: string; value: ReactNode; note?: string; wide?: boolean }) {
  return (
    <div className={`bg-white p-4 ${wide ? 'col-span-2 md:col-span-1' : ''}`}>
      <dt className="text-sm text-stone-600">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums text-stone-900">{value}</dd>
      {note && <dd className="text-sm text-stone-600">{note}</dd>}
    </div>
  )
}

function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length ? <ul className="divide-y divide-stone-200">{children}</ul> : <p>{empty}</p>
}

type RowProps = { booking: Booking; name: string; onOpen: () => void; children: ReactNode }

function Row({ booking, name, onOpen, children }: RowProps) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-stone-50"
      >
        <span className="w-10 font-semibold">{booking.unitId}</span>
        <span className="min-w-0 flex-1 font-medium text-stone-900">{name}</span>
        <span className="flex flex-wrap justify-end gap-1">{children}</span>
      </button>
    </li>
  )
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

function Refunds({ data, role, save, go, waiting }: Omit<ScreenProps, 'params'> & { waiting: Payment[] }) {
  const action = useAction(save)
  return (
    <Card title="Refunds waiting for you" aside={waiting.length || undefined}>
      {waiting.length === 0 && <p>No refunds are waiting.</p>}
      <ul className="space-y-4">
        {waiting.map((p) => {
          const booking = data.bookings.find((b) => b.id === p.bookingId)!
          return (
            <li key={p.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
                onClick={() => go('check-out', booking.id)}
              >
                <span>
                  <span className="font-medium text-stone-900 underline">{guestName(data, booking.guestId)}</span>,{' '}
                  {booking.id}, {booking.status.toLowerCase()}
                </span>
                <span className="font-semibold tabular-nums">{money(p.amount)}</span>
              </button>
              <div className="mt-1 flex gap-2">
                <Button look="primary" onClick={() => action.run(decideRefund(data, p.id, true, role))}>
                  Approve
                </Button>
                <Button look="danger" onClick={() => action.run(decideRefund(data, p.id, false, role))}>
                  Reject
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      <ErrorNote>{action.error}</ErrorNote>
    </Card>
  )
}

function Revenue({ data }: Pick<ScreenProps, 'data'>) {
  const m = monthRevenue(data)
  const month = new Date(data.settings.demoDate).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' })
  return (
    <Card title={`Revenue in ${month}`}>
      <dl>
        <Amount label="Received from guests" value={money(m.received)} />
        <Amount label="Returned to guests" value={money(-m.refunded)} />
        <Amount label={`Bills of ${m.stays} finished stays, with GST`} value={money(m.billed)} />
      </dl>
    </Card>
  )
}
