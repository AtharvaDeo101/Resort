// Who cleans and repairs which room, and what needs attention now.

import { AlertTriangle, BrushCleaning, Clock, IndianRupee, type LucideIcon, Package, UserX, Wrench } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import type { Alert, AlertKind } from '../alerts.ts'
import { lengthOf } from '../dates.ts'
import {
  addDays, attendanceToday, clockTime, dropJob, endRepair, giveJob, markRoom, moveRepair, openJob, overdueRepairs, repairToday, shortDate, startCleaning, startJob, workOf,
} from '../rules.ts'
import type { Data, Job } from '../types.ts'
import { Button, ErrorNote, Field, Input } from '../ui.tsx'
import { useAction } from './props.ts'
import type { Tools } from './ResortPanels.tsx'

const zone = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
/** With the date, unless it was today. */
const timeOf = (at: string, today: string) => {
  const day = dayOf.format(new Date(at))
  return `${day === today ? '' : `${shortDate(day)}, `}${clockTime(zone.format(new Date(at)))}`
}
const nameOf = (data: Data, id: string) => data.staff.find((s) => s.id === id)?.name ?? 'Staff'

/** Those whose own work it is come first, and those marked absent last. */
function helpers(data: Data, kind: Job['kind']) {
  const fits = kind === 'Cleaning' ? /house|clean/i : /maint|repair|electric|plumb|technic/i
  const away = (id: string) => attendanceToday(data, id)?.present === false
  return data.staff
    .filter((s) => s.active)
    .map((s) => ({ ...s, away: away(s.id) }))
    .toSorted((a, b) => Number(fits.test(b.role)) - Number(fits.test(a.role)) || Number(a.away) - Number(b.away) || a.name.localeCompare(b.name))
}

/** The cleaning or repair of one room: who does it, since when, and the buttons for the next step. */
export function JobBox({ tools: { data, save, now }, id }: { tools: Tools; id: string }) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const [moving, setMoving] = useState(false)
  const [to, setTo] = useState(addDays(today, 1))
  const kind = workOf(data, id)
  if (!kind) return null
  const job = openJob(data, id, kind)
  const repair = kind === 'Repair' ? (repairToday(data, id) ?? overdueRepairs(data).find((r) => r.unitId === id)) : undefined
  const late = !!repair && repair.to <= today
  const cleaning = !!data.units.find((u) => u.id === id)?.cleaning
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (repair && (await action.run(moveRepair(data, repair.id, to)))) setMoving(false)
  }
  return (
    <div className="space-y-3">
      {repair && (
        <p className={late ? 'rounded-lg bg-red-100 px-3 py-2 text-red-900' : ''}>
          {repair.reason}. {late ? `It was to be ready on ${shortDate(repair.to)}. Is it finished?` : `Ready on ${shortDate(repair.to)}.`}
        </p>
      )}
      <Field label={kind === 'Cleaning' ? 'Who cleans it' : 'Who repairs it'}>
        <select className="min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-stone-900 focus-visible:outline-2 focus-visible:outline-primary" value={job?.staffId ?? ''} onChange={(e) => void action.run(e.target.value ? giveJob(data, id, e.target.value) : dropJob(data, id))}>
          <option value="">Nobody yet</option>
          {helpers(data, kind).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}, {s.role}
              {s.away ? ' (absent today)' : ''}
            </option>
          ))}
        </select>
      </Field>
      {job ? (
        <p className="text-sm text-stone-600">
          {job.started ? `Started at ${timeOf(job.started, today)}, ${lengthOf(job.started, now)} so far` : `Given at ${timeOf(job.given, today)}, not started yet`}
        </p>
      ) : (
        cleaning && <p className="text-sm text-stone-600">Being cleaned now</p>
      )}
      <ErrorNote>{action.error}</ErrorNote>
      <div className="grid gap-2">
        {kind === 'Cleaning' && !cleaning && <Button onClick={() => void action.run(startCleaning(data, id))}>Start cleaning</Button>}
        {kind === 'Repair' && job && !job.started && <Button onClick={() => void action.run(startJob(data, id))}>Start repair</Button>}
        {kind === 'Cleaning' ? (
          <Button look="primary" onClick={() => void action.run(markRoom(data, id, true))}>
            Mark clean
          </Button>
        ) : (
          repair && (
            <>
              <Button look="primary" onClick={() => void action.run(endRepair(data, repair.id))}>
                Repair finished
              </Button>
              {moving ? (
                <form onSubmit={submit} className="space-y-2 rounded-xl border border-stone-200 bg-white p-3">
                  <Field label="New ready date">
                    <Input type="date" min={addDays(today, 1)} value={to} onChange={(e) => setTo(e.target.value)} />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => setMoving(false)}>Cancel</Button>
                    <Button type="submit" look="primary">
                      Save
                    </Button>
                  </div>
                </form>
              ) : (
                <Button onClick={() => setMoving(true)}>{late ? 'Not ready, set a new date' : 'Change ready date'}</Button>
              )}
            </>
          )
        )}
      </div>
    </div>
  )
}

export function JobsPanel({ tools }: { tools: Tools }) {
  const { data, rooms, show } = tools
  const today = data.settings.demoDate
  const work = [...rooms.keys()].map((id) => ({ id, kind: workOf(data, id) }))
  const ended = data.jobs.filter((j) => j.finished && dayOf.format(new Date(j.finished)) === today).toReversed()
  const waiting = work.filter((w) => w.kind && !openJob(data, w.id, w.kind)).length
  const section = (kind: Job['kind'], title: string, empty: string) => {
    const list = work.filter((w) => w.kind === kind)
    return (
      <section>
        <h3 className="mb-1.5 font-semibold">
          {title} ({list.length})
        </h3>
        {!list.length && <p className="text-stone-600">{empty}</p>}
        <ul className="space-y-2">
          {list.map(({ id }) => {
            const next = rooms.get(id)?.upcoming
            return (
              <li key={id} className="rounded-xl border border-stone-200 bg-white p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <button type="button" onClick={() => show(id)} className="min-h-10 text-lg font-bold text-[#142138] underline underline-offset-4">
                    Room {id}
                  </button>
                  {next && <span className="text-sm text-stone-600">Next guest {next.checkIn <= today ? 'today' : shortDate(next.checkIn)}</span>}
                </div>
                <JobBox tools={tools} id={id} />
              </li>
            )
          })}
        </ul>
      </section>
    )
  }
  return (
    <>
      {waiting > 0 && <p className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950">{waiting === 1 ? 'Nobody is working on 1 room yet.' : `Nobody is working on ${waiting} rooms yet.`}</p>}
      {section('Cleaning', 'To clean', 'Every room is clean.')}
      {section('Repair', 'To repair', 'No room is under repair.')}
      <section>
        <h3 className="mb-1 font-semibold">Finished today ({ended.length})</h3>
        <ul className="divide-y divide-stone-200">
          {ended.map((j) => (
            <li key={j.id} className="py-2">
              <p className="font-medium text-stone-900">
                {j.kind} of {j.unitId}, {nameOf(data, j.staffId)}
              </p>
              <p className="text-sm text-stone-600">
                Finished at {timeOf(j.finished!, today)}
                {j.started && `, took ${lengthOf(j.started, Date.parse(j.finished!))}`}
              </p>
            </li>
          ))}
        </ul>
        {!ended.length && <p className="text-stone-600">Nothing yet.</p>}
      </section>
    </>
  )
}

const alertIcon: Record<AlertKind, LucideIcon> = { late: Clock, repair: Wrench, missing: UserX, dirty: BrushCleaning, unpaid: IndianRupee, stock: Package }

/** With a room, only what that room needs. */
export function AlertsPanel({ tools, alerts, room }: { tools: Tools; alerts: Alert[]; room?: string }) {
  const { open, show } = tools
  const list = room ? alerts.filter((a) => a.room === room) : alerts
  const deal = (a: Alert) => {
    if (a.room) show(a.room)
    open(a.kind === 'stock' ? { kind: 'inventory' } : a.bookingId ? { kind: 'booking', id: a.bookingId } : { kind: 'room', id: a.room! })
  }
  return (
    <>
      {!list.length && <p>Nothing needs attention now.</p>}
      <ul className="space-y-2">
        {list.map((a) => {
          const Icon = alertIcon[a.kind] ?? AlertTriangle
          return (
            <li key={a.id}>
              <button type="button" onClick={() => deal(a)} className="flex w-full items-start gap-3 rounded-xl border border-stone-200 bg-white p-3 text-left hover:bg-stone-50">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full ${a.urgent ? 'bg-red-700 text-white' : 'bg-amber-300 text-amber-950'}`}>
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-stone-900">
                    {a.room && `Room ${a.room}: `}
                    {a.title}
                    {a.urgent && <span className="sr-only">, urgent</span>}
                  </span>
                  <span className="block text-sm text-stone-600">{a.note}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {room && alerts.length > list.length && (
        <Button className="w-full" onClick={() => open({ kind: 'alerts' })}>
          All {alerts.length} alerts
        </Button>
      )}
    </>
  )
}
