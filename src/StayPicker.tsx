import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { formatDate } from './dates.ts'
import { addDays, nightsBetween, shortDate } from './rules.ts'
import type { ISODate } from './types.ts'
import { Button } from './ui.tsx'

// Both pop-ups use the browser's own popover: a click outside or Escape closes them.
// They open under their box on a computer and in the middle of the screen on a phone.
const popup =
  'm-auto max-h-[95dvh] overflow-y-auto rounded-xl border border-stone-200 bg-white p-4 text-stone-900 shadow-2xl md:supports-[position-area:bottom]:m-0 md:[position-try-fallbacks:flip-block]'
const box =
  'flex min-h-14 w-full items-center gap-3 rounded-md bg-white px-4 py-2 text-left text-stone-900 hover:bg-stone-50'

const icon = (path: ReactNode) => (
  <svg viewBox="0 0 24 24" className="size-7 shrink-0 text-stone-500" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
    {path}
  </svg>
)

const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}

type DateRangeProps = {
  today: ISODate
  checkIn: ISODate
  checkOut: ISODate
  /** `checkOut` is empty while the second date is still to be picked. */
  onChange: (checkIn: ISODate, checkOut: ISODate) => void
}

/** Check-in and check-out from one calendar: the first tap is check-in, the second is check-out. */
export function DateRange({ today, checkIn, checkOut, onChange }: DateRangeProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [month, setMonth] = useState(checkIn.slice(0, 7))
  const nights = checkOut ? nightsBetween(checkIn, checkOut) : 0

  const pick = (day: ISODate) => {
    if (checkOut || day <= checkIn) return onChange(day, '')
    onChange(checkIn, day)
    ref.current?.hidePopover()
  }
  const moveFocus = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    const day = (e.target as HTMLElement).dataset.day
    if (!step || !day) return
    e.preventDefault()
    ref.current?.querySelector<HTMLElement>(`[data-day="${addDays(day, step)}"]`)?.focus()
  }

  return (
    <>
      <button type="button" popoverTarget="stay-dates" className={`${box} [anchor-name:--stay-dates]`}>
        {icon(<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />)}
        <span className="min-w-0">
          <span className="block text-sm text-stone-600">Select dates</span>
          <span className="block font-medium">
            {shortDate(checkIn)} — {checkOut ? shortDate(checkOut) : 'Check-out date'}
          </span>
        </span>
      </button>
      <div
        ref={ref}
        id="stay-dates"
        popover="auto"
        role="dialog"
        aria-label="Select dates"
        className={`${popup} w-[calc(100vw-1.5rem)] max-w-sm [position-anchor:--stay-dates] md:w-auto md:max-w-none md:[position-area:bottom_span-right]`}
        onKeyDown={moveFocus}
        onToggle={(e) => e.newState === 'open' && setMonth(checkIn.slice(0, 7))}
      >
        <div className="grid gap-8 md:grid-cols-2">
          {[month, addMonths(month, 1)].map((m, i) => (
            <div key={m} className={i === 1 ? 'hidden md:block' : ''}>
              <div className="mb-2 flex min-h-11 items-center justify-between">
                <MonthButton
                  label="Previous month"
                  hidden={i === 1}
                  disabled={month <= today.slice(0, 7)}
                  onClick={() => setMonth(addMonths(month, -1))}
                >
                  ‹
                </MonthButton>
                <h3 className="font-semibold">
                  {new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
                </h3>
                {/* On a phone only the first month shows, so it needs the next button too */}
                <MonthButton
                  label="Next month"
                  hidden={false}
                  className={i === 0 ? 'md:invisible' : ''}
                  onClick={() => setMonth(addMonths(month, 1))}
                >
                  ›
                </MonthButton>
              </div>
              <div className="grid grid-cols-7 text-center">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <span key={d} className="pb-1 text-sm text-stone-600">
                    {d}
                  </span>
                ))}
                {Array.from({ length: nightsBetween(`${m}-01`, `${addMonths(m, 1)}-01`) }, (_, n) => {
                  const day = addDays(`${m}-01`, n)
                  const edge = day === checkIn ? ', check-in' : day === checkOut ? ', check-out' : ''
                  const between = day > checkIn && day < checkOut
                  return (
                    <button
                      key={day}
                      type="button"
                      data-day={day}
                      disabled={day < today}
                      aria-label={`${formatDate(day)}${edge}`}
                      aria-pressed={edge !== ''}
                      style={n === 0 ? { gridColumnStart: new Date(day).getUTCDay() + 1 } : undefined}
                      className={`h-11 min-w-10 tabular-nums disabled:text-stone-400 md:w-12 ${
                        edge
                          ? 'rounded-md bg-blue-800 font-semibold text-white'
                          : between
                            ? 'bg-blue-100 text-blue-950'
                            : `rounded-md enabled:hover:bg-stone-100 ${day === today ? 'font-bold text-blue-700' : ''}`
                      }`}
                      onClick={() => pick(day)}
                    >
                      {n + 1}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <p role="status" className="mt-3 border-t border-stone-200 pt-3 text-sm">
          {checkOut
            ? `${shortDate(checkIn)} to ${shortDate(checkOut)}, ${nights} ${nights === 1 ? 'night' : 'nights'}. Tap a day to start again.`
            : `Check-in ${shortDate(checkIn)}. Now tap the check-out day.`}
        </p>
      </div>
    </>
  )
}

function MonthButton(props: {
  label: string
  hidden: boolean
  disabled?: boolean
  className?: string
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`size-11 rounded-full text-2xl leading-none enabled:hover:bg-stone-100 disabled:text-stone-300 ${props.hidden ? 'invisible' : ''} ${props.className ?? ''}`}
    >
      {props.children}
    </button>
  )
}

type OccupancyProps = {
  adults: number
  kids: number
  /** The most guests any unit holds. */
  most: number
  onChange: (next: { adults?: number; children?: number }) => void
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function Occupancy({ adults, kids, most, onChange }: OccupancyProps) {
  const ref = useRef<HTMLDivElement>(null)
  const isFull = adults + kids >= most
  return (
    <>
      <button type="button" popoverTarget="stay-guests" className={`${box} [anchor-name:--stay-guests]`}>
        {icon(<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21c0-4 3-6 7-6s7 2 7 6" />)}
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-stone-600">Select occupancy</span>
          <span className="block font-medium">
            {count(adults, 'adult', 'adults')} · {count(kids, 'child', 'children')}
          </span>
        </span>
        <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div
        ref={ref}
        id="stay-guests"
        popover="auto"
        role="dialog"
        aria-label="Select occupancy"
        className={`${popup} w-80 [position-anchor:--stay-guests] md:[position-area:bottom_span-right]`}
      >
        <div className="space-y-3">
          <Stepper label="Adults" value={adults} min={1} isFull={isFull} onChange={(n) => onChange({ adults: n })} />
          <Stepper label="Children" value={kids} min={0} isFull={isFull} onChange={(n) => onChange({ children: n })} />
          <p className="text-sm text-stone-600">The largest unit holds {most} guests.</p>
          <Button className="w-full" onClick={() => ref.current?.hidePopover()}>
            Done
          </Button>
        </div>
      </div>
    </>
  )
}

function Stepper(props: { label: string; value: number; min: number; isFull: boolean; onChange: (n: number) => void }) {
  const { label, value, min, isFull, onChange } = props
  const button = 'size-11 text-2xl leading-none text-blue-800 enabled:hover:bg-stone-100 disabled:text-stone-300'
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between">
      <span className="font-medium">{label}</span>
      <span className="flex items-center rounded-md border border-stone-400">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} className={button} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <output className="w-10 text-center font-medium tabular-nums">{value}</output>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} className={button} disabled={isFull} onClick={() => onChange(value + 1)}>
          +
        </button>
      </span>
    </div>
  )
}
