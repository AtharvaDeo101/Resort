import { BedDouble, CirclePlus, LogIn, LogOut, type LucideIcon } from 'lucide-react'
import { type ReactElement, type ReactNode, useContext } from 'react'
import ActivityTerrain from '@/components/kokonutui/activity-terrain.tsx'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import photo from '../assets/resort.jpg'
import { BesideTitle } from '../besideTitle.ts'
import { roomsInUse } from '../calendar.ts'
import { formatDate } from '../dates.ts'
import { roomBox } from '../roomLook.ts'
import {
  billFor,
  can,
  decideCorrection,
  decideRefund,
  guestName,
  hasStatus,
  markRoom,
  money,
  monthRevenue,
  roomState,
  type RoomState,
  type RoomStatus,
  shortDate,
  startCleaning,
  todaySummary,
  type WaitingCorrection,
} from '../rules.ts'
import type { Payment, PaymentMode } from '../types.ts'
import { Button, Card, ErrorNote } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const sum = (payments: Payment[]) => payments.reduce((n, p) => n + p.amount, 0)
const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** In words anyone understands on their first day. */
const roomWords: [RoomStatus, string][] = [
  ['Available', 'Free to give to a guest'],
  ['Booked', 'A guest is coming today'],
  ['Occupied', 'A guest is staying'],
  ['Dirty', 'Needs cleaning'],
  ['Cleaning', 'Being cleaned now'],
  ['Out of order', 'Under repair, do not give'],
]
/** What an arriving guest's room is like. Only a ready one can be checked in to. */
const readiness: Record<RoomState, string> = {
  Clean: 'Room is ready',
  Dirty: 'Room needs cleaning first',
  Cleaning: 'Room is being cleaned',
  Occupied: 'Last guest is still in the room',
  'Out of order': 'Room is under repair, choose another',
}
/** A list longer than this ends with a button to the page that has them all. */
const listed = 5

/** Made for someone new to the job: what to do, today's work, then the rooms. */
export default function Home({ data, role, save, go }: ScreenProps) {
  const owner = can(role, 'revenue')
  const s = todaySummary(data)
  const today = data.settings.demoDate
  const having = (status: RoomStatus) => data.units.filter((u) => hasStatus(data, u.id, status)).length
  const dues = s.dues.reduce((n, d) => n + d.balance, 0)
  const rings = useContext(BesideTitle)

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-stone-800">
      <section aria-labelledby="start" className="relative rounded-2xl p-4 text-white sm:p-6">
        {/* Clipped on its own, so the room rings can open past the edge */}
        <div aria-hidden className="absolute inset-0 overflow-hidden rounded-2xl bg-primary-dark">
          <img src={photo} alt="" className="size-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-r from-primary-dark from-45% to-primary-dark/55" />
        </div>
        <div className="relative z-10 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p>{formatDate(today)}</p>
            <h1 id="start" className="text-2xl font-bold sm:text-3xl">
              What do you want to do?
            </h1>
          </div>
          {rings}
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Task main icon={CirclePlus} title="New booking" note="A guest wants a room" onOpen={() => go('new-booking')} />
          <Task icon={LogIn} title="Check in" note={s.arrivals.length ? `${count(s.arrivals.length, 'guest')} to arrive` : 'No one left to arrive'} onOpen={() => go('check-in')} />
          <Task icon={LogOut} title="Check out" note={s.departures.length ? `${count(s.departures.length, 'guest')} to leave` : 'No one left to leave'} onOpen={() => go('check-out')} />
          <Task icon={BedDouble} title="See rooms" note={`${having('Available')} rooms are free`} onOpen={() => go('rooms')} />
        </div>
      </section>

      {can(role, 'approve refunds') && s.refundsWaiting.length > 0 && (
        <Refunds {...{ data, role, save, go }} waiting={s.refundsWaiting} />
      )}
      {can(role, 'approve corrections') && s.correctionsWaiting.length > 0 && (
        <Corrections {...{ data, role, save, go }} waiting={s.correctionsWaiting} />
      )}

      <section aria-labelledby="work">
        <Heading id="work">Today’s work</Heading>
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <Work title="Guests arriving" total={s.arrivals.length} empty="No one is left to check in today." all={() => go('check-in')}>
            {s.arrivals
              .toSorted((a, b) => a.checkIn.localeCompare(b.checkIn))
              .map((b) => {
                const state = roomState(data, b.unitId)
                return (
                  <Job key={b.id} room={b.unitId} name={guestName(data, b.guestId)} button="Check in" onDo={() => go('check-in', b.id)}>
                    {b.checkIn < today && <Late>Was due on {shortDate(b.checkIn)}</Late>}
                    <span className={state === 'Clean' ? 'text-emerald-700' : 'font-medium text-red-700'}>{readiness[state]}</span>
                  </Job>
                )
              })}
          </Work>
          <Work title="Guests leaving" total={s.departures.length} empty="No one is left to check out today." all={() => go('check-out')}>
            {s.departures
              .toSorted((a, b) => a.checkOut.localeCompare(b.checkOut))
              .map((b) => {
                const { balance } = billFor(data, b)
                return (
                  <Job key={b.id} room={b.unitId} name={guestName(data, b.guestId)} button="Check out" onDo={() => go('check-out', b.id)}>
                    {b.checkOut < today && <Late>Was due to leave on {shortDate(b.checkOut)}</Late>}
                    <span className={balance > 0 ? 'font-medium text-red-700' : 'text-emerald-700'}>
                      {balance > 0 ? `Take ${money(balance)}` : balance < 0 ? `Give back ${money(-balance)}` : 'Bill is paid'}
                    </span>
                  </Job>
                )
              })}
          </Work>
          <Cleaning data={data} save={save} go={go} />
        </div>
      </section>

      <section aria-labelledby="all-rooms">
        <Heading id="all-rooms">All rooms</Heading>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {roomWords.map(([status, words]) => (
            <li key={status}>
              <button
                type="button"
                onClick={() => go('rooms', { status })}
                className={`flex size-full flex-col rounded-2xl border p-4 text-left hover:brightness-95 ${roomBox[status]}`}
              >
                <span className="text-3xl leading-tight font-bold text-stone-900 tabular-nums">{having(status)}</span>
                <span className="font-semibold text-stone-900">{status}</span>
                <span className="text-sm text-stone-700">{words}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Not needed to run the day, so folded away */}
      <details className="rounded-2xl border border-stone-200 bg-white p-4 shadow-box">
        <summary className="cursor-pointer font-semibold text-primary">
          {owner ? 'Money and past weeks' : 'Dues and what was done'}
          <span className="ml-2 font-normal text-stone-600">
            {/* The day's takings are for the owner, here as in the 3D resort */}
            {owner && `${money(sum(s.received) - sum(s.refunded))} recorded today, `}
            {money(dues)} due from guests in the house
          </span>
        </summary>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
            {owner && (
            <Card title="Money recorded today">
              <dl>
                {modes.map((mode) => (
                  <Amount key={mode} label={mode} value={money(sum(s.received.filter((p) => p.mode === mode)))} />
                ))}
                <Amount label="Returned to guests" value={money(-sum(s.refunded))} />
              </dl>
            </Card>
            )}
            {owner && <Revenue data={data} />}
            <Activity data={data} />
          </div>
          <Card title="Dues in the house" aside={money(dues)}>
            {s.dues.length ? (
              <AnimatedList>
                {s.dues
                  .toSorted((a, b) => b.balance - a.balance)
                  .map(({ booking: b, balance }) => (
                    <li key={b.id}>
                      <button type="button" onClick={() => go('check-out', b.id)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-stone-50">
                        <span className="w-10 font-semibold">{b.unitId}</span>
                        <span className="min-w-0 flex-1 font-medium text-stone-900">{guestName(data, b.guestId)}</span>
                        <span className="tabular-nums">{money(balance)}</span>
                      </button>
                    </li>
                  ))}
              </AnimatedList>
            ) : (
              <p>Every guest in the house has paid.</p>
            )}
          </Card>
        </div>
      </details>
    </div>
  )
}

const Heading = ({ id, children }: { id: string; children: ReactNode }) => (
  <h2 id={id} className="mb-3 text-xl font-bold text-primary-dark">
    {children}
  </h2>
)

const Late = ({ children }: { children: ReactNode }) => <span className="block font-medium text-red-700">{children}</span>

type TaskProps = { icon: LucideIcon; title: string; note: string; main?: true; onOpen: () => void }

function Task({ icon: Icon, title, note, main, onOpen }: TaskProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex flex-col gap-3 rounded-2xl p-4 text-left text-primary-dark shadow-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-white motion-reduce:transition-none sm:flex-row sm:items-center ${main ? 'bg-secondary' : 'bg-white'}`}
    >
      <span className={`grid size-12 shrink-0 place-items-center rounded-xl ${main ? 'bg-primary-dark text-white' : 'bg-primary-50 text-primary'}`}>
        <Icon aria-hidden className="size-6" />
      </span>
      <span className="min-w-0">
        <span className="block text-lg leading-tight font-bold">{title}</span>
        <span className={`text-sm ${main ? '' : 'text-stone-600'}`}>{note}</span>
      </span>
    </button>
  )
}

function Work(props: { title: string; total: number; empty: string; all: () => void; error?: string; children: ReactElement[] }) {
  const { title, total, empty, all, error, children } = props
  return (
    <section aria-label={title} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-box">
      <h3 className="mb-1 flex items-center justify-between gap-3 text-lg font-semibold text-stone-900">
        {title}
        <span className="grid h-8 min-w-8 place-items-center rounded-full bg-primary-50 px-2 text-base text-primary tabular-nums">{total}</span>
      </h3>
      {total ? <AnimatedList>{children.slice(0, listed).map((job) => <li key={job.key} className="py-2.5">{job}</li>)}</AnimatedList> : <p className="py-2 text-stone-600">{empty}</p>}
      {total > listed && (
        <Button className="mt-2 w-full" onClick={all}>
          See all {total}
        </Button>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  )
}

/** One guest or room, and the one thing to do about it. */
function Job(props: { room: string; name: string; button: string; onDo: () => void; children: ReactNode }) {
  const { room, name, button, onDo, children } = props
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 min-w-12 place-items-center rounded-lg bg-stone-100 px-1 font-bold text-stone-900">{room}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold wrap-anywhere text-stone-900">{name}</span>
        <span className="block text-sm">{children}</span>
      </span>
      <Button className="shrink-0 px-3" aria-label={`${button}, ${room} ${name}`} onClick={onDo}>
        {button}
      </Button>
    </div>
  )
}

function Cleaning({ data, save, go }: Pick<ScreenProps, 'data' | 'save' | 'go'>) {
  const action = useAction(save)
  const { arrivals } = todaySummary(data)
  // Rooms someone is waiting for come first
  const rooms = data.units
    .filter((u) => ['Dirty', 'Cleaning'].includes(roomState(data, u.id)))
    .map((u) => ({ unit: u, next: arrivals.find((b) => b.unitId === u.id) }))
    .toSorted((a, b) => Number(!!b.next) - Number(!!a.next))
  return (
    <Work title="Rooms to clean" total={rooms.length} empty="Every free room is clean." all={() => go('rooms', { status: 'Dirty' })} error={action.error}>
      {rooms.map(({ unit, next }) => {
        const cleaning = roomState(data, unit.id) === 'Cleaning'
        return (
          <Job
            key={unit.id}
            room={unit.id}
            name={cleaning ? 'Being cleaned' : 'Needs cleaning'}
            button={cleaning ? 'Mark clean' : 'Start cleaning'}
            onDo={() => action.run(cleaning ? markRoom(data, unit.id, true) : startCleaning(data, unit.id))}
          >
            {next ? <span className="font-medium text-red-700">First: {guestName(data, next.guestId)} is coming</span> : 'No one is waiting for it'}
          </Job>
        )
      })}
    </Work>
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
