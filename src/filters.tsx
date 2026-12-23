import { type ReactNode, useState } from 'react'
import { daysFrom, monthWeeks } from './calendar.ts'
import { addMonths, formatDate, monthName } from './dates.ts'
import { billFor, roomTypeOf } from './rules.ts'
import type { Booking, Data, ISODate } from './types.ts'
import { Button, Card, Page } from './ui.tsx'

/** `marked` days get a dot. */
export function MiniMonth(props: {
  month: string
  setMonth: (m: string) => void
  date?: ISODate
  today: ISODate
  marked?: ISODate[]
  onPick: (d: ISODate) => void
}) {
  const { month, setMonth, date, today, marked = [], onPick } = props
  const arrow = 'size-11 rounded-full text-xl hover:bg-stone-100 lg:size-8'
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-stone-900">{monthName(month)}</span>
        <span>
          <button aria-label="Show earlier month" className={arrow} onClick={() => setMonth(addMonths(month, -1))}>
            ‹
          </button>
          <button aria-label="Show later month" className={arrow} onClick={() => setMonth(addMonths(month, 1))}>
            ›
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center text-xs">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} aria-hidden className="py-1 text-stone-600">
            {d}
          </span>
        ))}
        {monthWeeks(month)
          .flatMap((w) => daysFrom(w, 7))
          .map((d) => (
            <button
              key={d}
              aria-label={`Go to ${formatDate(d)}${marked.includes(d) ? ', has guests' : ''}`}
              aria-current={d === today ? 'date' : undefined}
              className={`relative mx-auto size-10 rounded-full tabular-nums lg:size-7 ${
                d === today
                  ? 'bg-primary font-semibold text-white'
                  : d === date
                    ? 'bg-primary-100 font-semibold text-primary-dark'
                    : `hover:bg-stone-100 ${d.startsWith(month) ? '' : 'text-stone-500'}`
              }`}
              onClick={() => onPick(d)}
            >
              {Number(d.slice(8))}
              {marked.includes(d) && <span className="absolute inset-x-0 bottom-0.5 mx-auto size-1 rounded-full bg-current" />}
            </button>
          ))}
      </div>
    </div>
  )
}

/** `all` holds one value per item, for the counts. */
export function Ticks(props: { title: string; options: string[]; all: string[]; ticked: string[]; onChange: (next: string[]) => void }) {
  const { title, options, all, ticked, onChange } = props
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-stone-900">{title}</legend>
      {options.map((o) => (
        <label key={o} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm md:min-h-9">
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-primary"
            checked={ticked.includes(o)}
            onChange={() => onChange(ticked.includes(o) ? ticked.filter((x) => x !== o) : [...ticked, o])}
          />
          <span className="mr-auto min-w-0 break-words first-letter:uppercase">{o}</span>
          <span className="text-stone-600 tabular-nums">{all.filter((x) => x === o).length}</span>
        </label>
      ))}
    </fieldset>
  )
}

type Group = { title: string; options: string[]; of: (b: Booking) => string }

const guestGroups = (data: Data): Group[] => [
  { title: 'Room type', options: data.roomTypes.map((t) => t.name), of: (b) => roomTypeOf(data, b.unitId).name },
  {
    title: 'Payment',
    options: ['Due', 'Paid', 'To return'],
    of: (b) => {
      const { balance } = billFor(data, b)
      return balance > 0 ? 'Due' : balance < 0 ? 'To return' : 'Paid'
    },
  },
]

/** A guest list with a calendar and filters on its left. `list` is what the chosen day holds, before the ticks. */
export function GuestListPage(props: {
  data: Data
  title: string
  heading: string
  count: string
  none: string
  list: Booking[]
  /** Filters besides room type and payment. */
  extra?: Group[]
  date?: ISODate
  marked: ISODate[]
  onDate: (d: ISODate) => void
  /** Goes back to the list the page opens with. Left out when it is already showing. */
  reset?: { label: string; run: () => void }
  row: (b: Booking) => ReactNode
}) {
  const { data, title, heading, count, none, list, extra = [], date, marked, onDate, reset, row } = props
  const today = data.settings.demoDate
  const groups = [...guestGroups(data), ...extra]
  // Folded on a phone, where it sits above the list
  const [wide] = useState(() => matchMedia('(min-width: 64rem)').matches)
  const [month, setMonth] = useState((date ?? today).slice(0, 7))
  // Nothing ticked in a group means everything in it
  const [ticked, setTicked] = useState<Record<string, string[]>>({})
  const shown = list.filter((b) => groups.every((g) => !ticked[g.title]?.length || ticked[g.title].includes(g.of(b))))
  return (
    <Page title={title} wide>
      <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <details open={wide} className="card">
          <summary className="cursor-pointer font-semibold text-primary">Calendar and filters</summary>
          <MiniMonth month={month} setMonth={setMonth} date={date} today={today} marked={marked} onPick={onDate} />
          {reset && (
            <Button
              className="mt-2 w-full"
              onClick={() => {
                reset.run()
                setMonth(today.slice(0, 7))
              }}
            >
              {reset.label}
            </Button>
          )}
          <div className="mt-4 space-y-4">
            {groups.map((g) => (
              <Ticks
                key={g.title}
                title={g.title}
                options={g.options}
                all={list.map(g.of)}
                ticked={ticked[g.title] ?? []}
                onChange={(next) => setTicked({ ...ticked, [g.title]: next })}
              />
            ))}
            <Button className="w-full" onClick={() => setTicked({})}>
              Clear filters
            </Button>
          </div>
        </details>
        <Card title={heading} aside={<span role="status">{shown.length < list.length ? `Showing ${shown.length} of ${list.length}` : count}</span>}>
          {shown.length === 0 && <p>{list.length ? 'No guests match. Clear the filters to see everyone.' : none}</p>}
          <ul className="divide-y divide-stone-200">
            {shown.map((b) => (
              <li key={b.id}>{row(b)}</li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  )
}
