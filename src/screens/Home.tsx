import { BedDouble, CirclePlus, LogIn, LogOut, type LucideIcon, Sparkles } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import ActivityTerrain from '@/components/kokonutui/activity-terrain.tsx'
import { roomsInUse } from '../calendar.ts'
import { formatDate } from '../dates.ts'
import { roomBox } from '../roomLook.ts'
import {
  billFor,
  can,
  decideCorrection,
  decideRefund,
  expectedTonight,
  guestName,
  hasStatus,
  markRoom,
  money,
  monthRevenue,
  occupant,
  repairToday,
  roomState,
  roomStatus,
  roomStatuses,
  type RoomStatus,
  shortDate,
  startCleaning,
  todaySummary,
  type WaitingCorrection,
} from '../rules.ts'
import type { Booking, Data, Payment, PaymentMode, ScreenName } from '../types.ts'
import { Button, Card, ErrorNote, Label, Page, RoomLabel } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const sum = (payments: Payment[]) => payments.reduce((n, p) => n + p.amount, 0)
const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const actions: { label: string; icon: LucideIcon; to: ScreenName; details?: Record<string, string>; main?: true }[] = [
  { label: 'New booking', icon: CirclePlus, to: 'new-booking', main: true },
  { label: 'Check in guest', icon: LogIn, to: 'check-in' },
  { label: 'Check out guest', icon: LogOut, to: 'check-out' },
  { label: 'Update room status', icon: Sparkles, to: 'rooms', details: { status: 'Dirty' } },
  { label: 'View all rooms', icon: BedDouble, to: 'rooms' },
]

export default function Home({ data, role, save, go }: ScreenProps) {
  const s = todaySummary(data)
  const today = data.settings.demoDate
  const having = (status: RoomStatus) => data.units.filter((u) => hasStatus(data, u.id, status)).length
  const notReady = data.units.filter((u) => hasStatus(data, u.id, 'Booked') && roomStatus(data, u.id) !== 'Booked').length
  const share = s.units ? Math.round((s.occupied / s.units) * 100) : 0
  const dues = s.dues.reduce((n, d) => n + d.balance, 0)
  const neededDirty = s.arrivals.filter((b) => ['Dirty', 'Cleaning'].includes(roomState(data, b.unitId))).length
  const late = (n: number) => (n ? `${n} late` : '')
  const lateIn = s.arrivals.filter((b) => b.checkIn < today).length
  const lateOut = s.departures.filter((b) => b.checkOut < today).length
  const rooms = (status: RoomStatus) => () => go('rooms', { status })

  // Beside the title on a wide screen, in a row of their own on a smaller one
  const quickActions = (show: string) => (
    <nav aria-label="Quick actions" className={`grid-cols-2 gap-2 sm:flex-wrap ${show}`}>
      {actions.map(({ label, icon: Icon, to, details, main }) => (
        <Button
          key={label}
          look={main ? 'primary' : 'secondary'}
          className={`inline-flex items-center justify-center gap-2 ${main ? 'max-sm:col-span-2' : 'max-sm:px-2 max-sm:text-sm'}`}
          onClick={() => go(to, details)}
        >
          <Icon aria-hidden className="size-4 shrink-0" />
          {label}
        </Button>
      ))}
    </nav>
  )

  return (
    <Page
      wide
      title="Home"
      aside={
        <>
          <span className="text-stone-600 sm:mr-auto sm:ml-2">{formatDate(today)}</span>
          {quickActions('hidden min-[1360px]:flex')}
        </>
      }
    >
      {quickActions('grid sm:max-[1360px]:flex min-[1360px]:hidden')}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Total rooms" value={s.units} note={having('Out of order') ? `${having('Out of order')} out of order` : ''} edge="border-t-primary" onOpen={() => go('rooms')} />
        <Stat label="Available" value={having('Available')} note="Ready to sell" edge="border-t-emerald-500" onOpen={rooms('Available')} />
        <Stat label="Booked" value={having('Booked')} note={notReady ? `${notReady} not ready` : 'Guest to arrive'} urgent={notReady > 0} edge="border-t-violet-500" onOpen={rooms('Booked')} />
        <Stat label="Occupied" value={having('Occupied')} note={`${count(s.guests, 'guest')}, ${share}% full`} edge="border-t-sky-500" onOpen={rooms('Occupied')} />
        <Stat
          label="Dirty"
          value={having('Dirty')}
          note={neededDirty ? `${neededDirty} needed today` : ''}
          urgent={neededDirty > 0}
          edge="border-t-amber-500"
          onOpen={rooms('Dirty')}
        />
        <Stat label="Being cleaned" value={having('Cleaning')} edge="border-t-cyan-500" onOpen={rooms('Cleaning')} />
        <Stat
          label="Check-ins today"
          value={s.arrivals.length}
          note={late(lateIn) || `${s.arrived} done`}
          urgent={lateIn > 0}
          edge="border-t-secondary"
          onOpen={() => go('check-in')}
        />
        <Stat
          label="Check-outs today"
          value={s.departures.length}
          note={late(lateOut) || `${s.left} done`}
          urgent={lateOut > 0}
          edge="border-t-secondary"
          onOpen={() => go('check-out')}
        />
      </div>

      {can(role, 'approve refunds') && s.refundsWaiting.length > 0 && (
        <Refunds {...{ data, role, save, go }} waiting={s.refundsWaiting} />
      )}
      {can(role, 'approve corrections') && s.correctionsWaiting.length > 0 && (
        <Corrections {...{ data, role, save, go }} waiting={s.correctionsWaiting} />
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[5fr_7fr]">
        <RoomBoard data={data} go={go} />
        <Activities data={data} save={save} go={go} />
      </div>

      {/* Not needed to run the day, so folded away */}
      <details className="rounded-xl border border-stone-200 bg-white p-4 shadow-box">
        <summary className="cursor-pointer font-semibold text-primary">
          Money and past weeks
          <span className="ml-2 font-normal text-stone-600">
            {money(sum(s.received) - sum(s.refunded))} recorded today, {money(dues)} due from guests in the house
          </span>
        </summary>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <Card title="Money recorded today">
              <dl>
                {modes.map((mode) => (
                  <Amount key={mode} label={mode} value={money(sum(s.received.filter((p) => p.mode === mode)))} />
                ))}
                <Amount label="Returned to guests" value={money(-sum(s.refunded))} />
              </dl>
            </Card>
            {can(role, 'revenue') && <Revenue data={data} />}
            <Activity data={data} />
          </div>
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
      </details>
    </Page>
  )
}

type StatProps = { label: string; value: number; note?: string; edge: string; urgent?: boolean; onOpen: () => void }

function Stat({ label, value, note, edge, urgent, onOpen }: StatProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex flex-col rounded-xl border border-t-4 border-stone-200 bg-white px-3 py-2.5 text-left shadow-box hover:bg-stone-50 ${edge}`}
    >
      <span className="text-sm text-stone-600">{label}</span>
      <span className="text-3xl leading-tight font-bold text-stone-900 tabular-nums">{value}</span>
      <span className={`min-h-5 text-sm ${urgent ? 'font-semibold text-red-700' : 'text-stone-600'}`}>{note}</span>
    </button>
  )
}

/** Every room as a small coloured block. Picking a status shows only its rooms, with who or what is in them. */
function RoomBoard({ data, go }: Pick<ScreenProps, 'data' | 'go'>) {
  const [picked, setPicked] = useState<RoomStatus>()
  const rooms = data.units.map((u) => ({ unit: u, status: roomStatus(data, u.id) }))
  const listed = rooms.filter((r) => picked && hasStatus(data, r.unit.id, picked))

  const detail = (unitId: string) => {
    const waiting = expectedTonight(data, unitId)
    if (picked === 'Booked' && waiting) {
      const status = roomStatus(data, unitId)
      return `For ${guestName(data, waiting.guestId)}${status === 'Booked' ? '' : `, ${status.toLowerCase()} now`}`
    }
    const guest = occupant(data, unitId)
    if (guest) return `${guestName(data, guest.guestId)}, until ${shortDate(guest.checkOut)}`
    const repair = repairToday(data, unitId)
    if (repair) return `${repair.reason}, ready ${shortDate(repair.to)}`
    const next = expectedTonight(data, unitId)
    return next ? `For ${guestName(data, next.guestId)}` : data.roomTypes.find((t) => t.id === data.units.find((u) => u.id === unitId)!.roomTypeId)!.name
  }

  return (
    <Card title="Room status">
      <div role="group" aria-label="Show rooms with this status" className="mb-3 flex flex-wrap gap-1.5">
        {roomStatuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={picked === status}
            onClick={() => setPicked(picked === status ? undefined : status)}
            className="flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-300 px-1.5 hover:bg-stone-50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
          >
            <RoomLabel state={status} />
            <span className="font-semibold tabular-nums">{rooms.filter((r) => hasStatus(data, r.unit.id, status)).length}</span>
          </button>
        ))}
      </div>
      {picked ? (
        <>
          <ul className="max-h-72 divide-y divide-stone-200 overflow-y-auto">
            {listed.map(({ unit }) => (
              <li key={unit.id}>
                <button
                  type="button"
                  onClick={() => go('rooms', { room: unit.id, status: picked })}
                  className="flex min-h-11 w-full items-center gap-3 text-left hover:bg-stone-50"
                >
                  <span className="w-10 font-semibold text-stone-900">{unit.id}</span>
                  <span className="min-w-0 flex-1">{detail(unit.id)}</span>
                </button>
              </li>
            ))}
            {listed.length === 0 && <li className="py-2">No rooms.</li>}
          </ul>
          <Button className="mt-3" onClick={() => setPicked(undefined)}>
            Show all rooms
          </Button>
        </>
      ) : (
        <div className="space-y-3">
          {data.roomTypes.map((type) => {
            const own = rooms.filter((r) => r.unit.roomTypeId === type.id)
            if (!own.length) return null
            return (
              <div key={type.id}>
                <h3 className="mb-1 text-sm text-stone-600">{type.name}</h3>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1">
                  {own.map(({ unit, status }) => (
                    <li key={unit.id}>
                      <button
                        type="button"
                        title={`${unit.id}: ${status}. ${detail(unit.id)}`}
                        aria-label={`${unit.id}, ${status}`}
                        onClick={() => go('rooms', { room: unit.id })}
                        className={`h-11 w-full rounded border text-sm font-semibold text-stone-900 hover:brightness-95 md:h-7 ${roomBox[status]}`}
                      >
                        {unit.id}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function Activities({ data, save, go }: Pick<ScreenProps, 'data' | 'save' | 'go'>) {
  const s = todaySummary(data)
  const today = data.settings.demoDate
  // Rooms someone is waiting for come first
  const toClean = data.units
    .filter((u) => ['Dirty', 'Cleaning'].includes(roomState(data, u.id)))
    .map((u) => ({ unit: u, next: s.arrivals.find((b) => b.unitId === u.id) }))
    .toSorted((a, b) => Number(!!b.next) - Number(!!a.next))
  const { dues } = s

  // Two columns that fill up on their own, so a short list leaves no gap above the next one
  return (
    <div className="grid items-start gap-3 max-lg:order-first xl:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <Card title="Upcoming check-ins" aside={s.arrivals.length}>
          <Rows empty="No one is left to check in today.">
            {s.arrivals.map((b) => (
              <Row key={b.id} booking={b} name={guestName(data, b.guestId)} onOpen={() => go('check-in', b.id)}>
                {b.checkIn < today && <Label tone="red">Due {shortDate(b.checkIn)}</Label>}
                <RoomLabel state={roomState(data, b.unitId)} />
              </Row>
            ))}
          </Rows>
        </Card>
      </div>
      <div className="min-w-0 space-y-3">
        <Card
          title="Expected check-outs"
          aside={
            <button type="button" className="font-medium text-primary underline" onClick={() => go('check-out')}>
              {dues.length ? `${count(dues.length, 'room')} in the house with money due` : 'Everyone in the house has paid'}
            </button>
          }
        >
          <Rows empty="No one is left to check out today.">
            {s.departures.map((b) => {
              const { balance } = billFor(data, b)
              return (
                <Row key={b.id} booking={b} name={guestName(data, b.guestId)} onOpen={() => go('check-out', b.id)}>
                  {b.checkOut < today && <Label tone="red">Due {shortDate(b.checkOut)}</Label>}
                  <span className={`tabular-nums ${balance > 0 ? 'font-semibold text-red-800' : ''}`}>
                    {balance > 0 ? `${money(balance)} due` : balance < 0 ? `${money(-balance)} to return` : 'Paid'}
                  </span>
                </Row>
              )
            })}
          </Rows>
        </Card>
        <Card title="Rooms to clean" aside={toClean.length}>
          <Cleaning data={data} save={save} rooms={toClean} />
        </Card>
      </div>
    </div>
  )
}

function Cleaning({ data, save, rooms }: { data: Data; save: ScreenProps['save']; rooms: { unit: Data['units'][number]; next?: Booking }[] }) {
  const action = useAction(save)
  return (
    <>
      <Rows empty="Every free room is clean.">
        {rooms.map(({ unit, next }) => {
          const cleaning = roomState(data, unit.id) === 'Cleaning'
          return (
            <li key={unit.id} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
              <span className="w-10 font-semibold text-stone-900">{unit.id}</span>
              <span className="min-w-0 flex-1 text-sm">
                {next ? <span className="font-semibold text-red-700">Needed for {guestName(data, next.guestId)}</span> : cleaning ? 'Being cleaned' : 'Waiting'}
              </span>
              <Button onClick={() => action.run(cleaning ? markRoom(data, unit.id, true) : startCleaning(data, unit.id))}>
                {cleaning ? 'Mark clean' : 'Start cleaning'}
              </Button>
            </li>
          )
        })}
      </Rows>
      <ErrorNote>{action.error}</ErrorNote>
    </>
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
    <Decisions label="Refunds waiting for you" error={action.error}>
      {waiting.map((p) => {
        const booking = data.bookings.find((b) => b.id === p.bookingId)!
        return (
          <Decision
            key={p.id}
            amount={p.amount}
            onOpen={() => go('check-out', booking.id)}
            onDecide={(approve) => action.run(decideRefund(data, p.id, approve, role))}
          >
            Refund waiting for you: <span className="font-medium text-stone-900 underline">{guestName(data, booking.guestId)}</span>, {booking.id},{' '}
            {booking.status.toLowerCase()}
          </Decision>
        )
      })}
    </Decisions>
  )
}

function Corrections({ data, role, save, go, waiting }: Omit<ScreenProps, 'params'> & { waiting: WaitingCorrection[] }) {
  const action = useAction(save)
  return (
    <Decisions label="Corrections waiting for you" error={action.error}>
      {waiting.map((c) => {
        const booking = data.bookings.find((b) => b.id === c.bookingId)!
        return (
          <Decision
            key={c.kind + c.id}
            amount={c.amount}
            onOpen={() => go('check-out', booking.id)}
            onDecide={(approve) => action.run(decideCorrection(data, c, approve, role))}
          >
            Cancel this entry? <span className="font-medium text-stone-900 underline">{guestName(data, booking.guestId)}</span>, {booking.id}: {c.what}.
            Reason: {c.reason}
          </Decision>
        )
      })}
    </Decisions>
  )
}

function Decisions({ label, error, children }: { label: string; error: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 shadow-box">
      <ul className="divide-y divide-amber-200">{children}</ul>
      <ErrorNote>{error}</ErrorNote>
    </section>
  )
}

function Decision(props: { amount: number; onOpen: () => void; onDecide: (approve: boolean) => void; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
      <button type="button" className="flex min-h-11 flex-1 basis-60 flex-wrap items-center gap-x-3 text-left" onClick={props.onOpen}>
        <span className="min-w-0 wrap-anywhere">{props.children}</span>
        <span className="font-semibold tabular-nums">{money(props.amount)}</span>
      </button>
      <div className="flex gap-2">
        <Button look="primary" onClick={() => props.onDecide(true)}>
          Approve
        </Button>
        <Button look="danger" onClick={() => props.onDecide(false)}>
          Reject
        </Button>
      </div>
    </li>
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
