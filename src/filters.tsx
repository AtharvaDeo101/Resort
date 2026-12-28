import { type ReactNode, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { byDay, daysFrom, monthWeeks } from './calendar.ts'
import { search } from './data.ts'
import { addMonths, formatDate, monthName } from './dates.ts'
import { usePages } from './pages.ts'
import { billFor, roomTypeOf } from './rules.ts'
import type { Booking, Data, ISODate } from './types.ts'
import { Button, Input, Page, PageButtons } from './ui.tsx'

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

/** Guests under a header for each day, with a calendar and filters on the left. */
export function GuestListPage(props: {
  data: Data
  title: string
  list: Booking[]
  /** The end of the stay that decides the day. */
  end: 'checkIn' | 'checkOut'
  count: (n: number) => string
  none: string
  /** Filters besides room type and payment. '' means it does not apply to that booking. */
  extra?: Group[]
  row: (b: Booking) => ReactNode
}) {
  const { data, title, list, end, count, none, extra = [], row } = props
  const today = data.settings.demoDate
  // Folded on a phone, where it sits above the list
  const [wide] = useState(() => matchMedia('(min-width: 64rem)').matches)
  const [month, setMonth] = useState(today.slice(0, 7))
  // No date means every day
  const [date, setDate] = useState<ISODate>()
  // Nothing ticked in a group means everything in it
  const [ticked, setTicked] = useState<Record<string, string[]>>({})
  const [text, setText] = useState('')

  // The shared search needs two characters; until then show everyone. A whole room number shows only that room.
  const q = text.trim().toLowerCase()
  const found = search(data, text)
  const wholeRoom = data.units.some((u) => u.id.toLowerCase() === q)
  const named = (b: Booking) => {
    const room = b.unitId.toLowerCase()
    if (q.length < 2) return true
    if (wholeRoom) return room === q
    return room.startsWith(q) || found.bookings.includes(b) || found.guests.some((g) => g.id === b.guestId)
  }

  const every = byDay(list, end, today)
  const onDate = date ? every.filter(([day]) => day === date) : every
  const guests = onDate.flatMap(([, bookings]) => bookings)
  const groups = [...guestGroups(data), ...extra.filter((g) => guests.some((b) => g.of(b)))]
  const fits = (b: Booking) =>
    named(b) && groups.every((g) => !ticked[g.title]?.length || ticked[g.title].includes(g.of(b)))
  const days = onDate.map(([day, bookings]) => [day, bookings.filter(fits)] as const).filter(([, bookings]) => bookings.length)
  const matching = days.flatMap(([, bookings]) => bookings)
  const shown = matching.length
  const { onPage, top, buttons } = usePages(matching, JSON.stringify([date, ticked, text]))
  // An empty today, or an empty day that was picked, still gets its header. Not when it is the search or ticks that emptied it.
  const asked = date ?? today
  if (!onDate.some(([day]) => day === asked)) days.unshift([asked, []])
  const daysOnPage = days.filter(([, bookings]) => (bookings.length ? bookings.some((b) => onPage.includes(b)) : buttons.page === 0))

  return (
    <Page
      title={title}
      wide
      aside={<span role="status">{shown < guests.length ? `Showing ${shown} of ${guests.length}` : count(shown)}</span>}
    >
      <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <details open={wide} className="card">
          <summary className="cursor-pointer font-semibold text-primary">Calendar and filters</summary>
          <MiniMonth month={month} setMonth={setMonth} date={date} today={today} marked={every.map(([day]) => day)} onPick={setDate} />
          {date && (
            <Button
              className="mt-2 w-full"
              onClick={() => {
                setDate(undefined)
                setMonth(today.slice(0, 7))
              }}
            >
              Show all dates
            </Button>
          )}
          <div className="mt-4 space-y-4">
            {groups.map((g) => (
              <Ticks
                key={g.title}
                title={g.title}
                options={g.options}
                all={guests.map(g.of)}
                ticked={ticked[g.title] ?? []}
                onChange={(next) => setTicked({ ...ticked, [g.title]: next })}
              />
            ))}
            <Button
              className="w-full"
              onClick={() => {
                setTicked({})
                setText('')
              }}
            >
              Clear filters
            </Button>
          </div>
        </details>
        <div ref={top} className="min-w-0 scroll-mt-3 space-y-4">
          <div className="sm:w-80">
            <Input
              type="search"
              aria-label="Search by guest name, mobile, room or booking number"
              placeholder="Name, mobile, room or booking"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          {guests.length > 0 && shown === 0 && <p>No guests match{date && ' on this date'}. Change the search or clear the filters.</p>}
          {daysOnPage.map(([day, bookings]) => (
            <section key={day} aria-labelledby={`day-${day}`} className="rounded-xl border border-stone-200 bg-white shadow-box">
              <div
                className={`flex flex-wrap items-baseline justify-between gap-x-3 rounded-t-xl px-4 py-3 ${day === today ? 'bg-primary text-white' : 'bg-primary-100 text-primary-dark'}`}
              >
                <h2 id={`day-${day}`} className="text-lg font-semibold">
                  {day === today && 'Today, '}
                  {formatDate(day)}
                  {/* Its first guests are on the page before */}
                  {bookings.length > 0 && !onPage.includes(bookings[0]) && ', continued'}
                </h2>
                <span className="text-sm">{count(bookings.length)}</span>
              </div>
              {bookings.length === 0 && <p className="px-4 py-3">{none}</p>}
              <AnimatedList className={bookings.length ? 'p-3' : ''}>
                {bookings.filter((b) => onPage.includes(b)).map((b) => (
                  <li key={b.id}>{row(b)}</li>
                ))}
              </AnimatedList>
            </section>
          ))}
          <PageButtons label={`${title} pages`} {...buttons} />
        </div>
      </div>
    </Page>
  )
}
