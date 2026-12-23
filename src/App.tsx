import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { getState, loadRole, reset, save, saveRole, search, subscribe } from './data.ts'
import { formatDate } from './dates.ts'
import { addDays, can } from './rules.ts'
import Calendar from './screens/Calendar.tsx'
import CheckIn from './screens/CheckIn.tsx'
import CheckOut from './screens/CheckOut.tsx'
import Guests from './screens/Guests.tsx'
import Inventory from './screens/Inventory.tsx'
import NewBooking from './screens/NewBooking.tsx'
import Rooms from './screens/Rooms.tsx'
import Settings from './screens/Settings.tsx'
import Staff from './screens/Staff.tsx'
import Today from './screens/Today.tsx'
import type { Data, Role, ScreenName, ScreenProps } from './types.ts'
import { Page } from './ui.tsx'

const screens: Record<ScreenName, { label: string; Screen: ComponentType<ScreenProps> }> = {
  today: { label: 'Today', Screen: Today },
  calendar: { label: 'Calendar', Screen: Calendar },
  'new-booking': { label: 'New booking', Screen: NewBooking },
  'check-in': { label: 'Check-in', Screen: CheckIn },
  'check-out': { label: 'Check-out', Screen: CheckOut },
  rooms: { label: 'Rooms', Screen: Rooms },
  guests: { label: 'Guests', Screen: Guests },
  inventory: { label: 'Inventory', Screen: Inventory },
  staff: { label: 'Staff', Screen: Staff },
  settings: { label: 'Settings', Screen: Settings },
}
const phoneBar: ScreenName[] = ['today', 'calendar', 'new-booking', 'rooms']

const canOpen = (name: ScreenName, role: Role) => (name !== 'staff' && name !== 'settings') || can(role, name)

const link = (name: ScreenName, params: Record<string, string> = {}) => {
  const query = new URLSearchParams(params).toString()
  return `#/${name}${query && `?${query}`}`
}
const go: ScreenProps['go'] = (name, details) => {
  location.hash = link(name, typeof details === 'string' ? { booking: details } : details)
}

const onHashChange = (notify: () => void) => {
  addEventListener('hashchange', notify)
  return () => removeEventListener('hashchange', notify)
}

export default function App() {
  const { data, error } = useSyncExternalStore(subscribe, getState)
  const hash = useSyncExternalStore(onHashChange, () => location.hash)
  const [role, setRole] = useState(loadRole)

  const [path, query] = hash.replace(/^#\/?/, '').split('?')
  const allowed = (Object.keys(screens) as ScreenName[]).filter((name) => canOpen(name, role))
  const isMore = path === 'more'
  const current = allowed.find((name) => name === path) ?? 'today'
  const { Screen } = screens[current]
  const params = Object.fromEntries(new URLSearchParams(query))

  // Braces matter: newer browsers return a promise here, which React would treat as a clean-up.
  useEffect(() => {
    scrollTo(0, 0)
  }, [hash])

  return (
    <div className="flex min-h-dvh flex-col bg-stone-50 text-stone-900">
      <div className="flex items-center gap-2 bg-amber-100 px-4 py-1 text-sm print:hidden">
        <p className="mr-auto">
          <strong>Demo: sample data only</strong>
          <span className="block sm:ml-3 sm:inline">{formatDate(data.settings.demoDate)}</span>
        </p>
        <button
          className="btn shrink-0 px-3"
          onClick={() =>
            save({ ...data, settings: { ...data.settings, demoDate: addDays(data.settings.demoDate, 1) } })
          }
        >
          Next day
        </button>
        <button
          className="btn shrink-0 px-3"
          onClick={() => confirm('Erase all changes on this device and restore the starting data?') && reset()}
        >
          Reset
        </button>
      </div>

      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-200 bg-white px-4 py-2 print:hidden">
        <p className="mr-auto font-semibold">{data.settings.resortName}</p>
        <label className="flex items-center gap-2 text-sm md:order-last">
          View as
          <select
            className="field"
            value={role}
            onChange={(e) => {
              const next = e.target.value as Role
              setRole(next)
              saveRole(next)
            }}
          >
            <option>Owner</option>
            <option>Receptionist</option>
          </select>
        </label>
        <Search key={hash} data={data} />
      </header>

      {error && (
        <p role="alert" className="bg-red-700 px-4 py-3 text-white print:hidden">
          {error}
        </p>
      )}

      <div className="flex flex-1">
        <nav aria-label="Main" className="hidden w-48 shrink-0 border-r border-stone-200 bg-white p-2 md:block print:hidden">
          {allowed.map((name) => (
            <a
              key={name}
              href={link(name)}
              aria-current={!isMore && name === current ? 'page' : undefined}
              className="flex min-h-11 items-center rounded-md px-3 hover:bg-stone-100 aria-[current=page]:bg-teal-50 aria-[current=page]:font-semibold aria-[current=page]:text-teal-900"
            >
              {screens[name].label}
            </a>
          ))}
        </nav>

        <main className="min-w-0 flex-1 pb-20 md:pb-0">
          {isMore ? (
            <Page title="More">
              <ul className="card divide-y divide-stone-200 py-0">
                {allowed
                  .filter((name) => !phoneBar.includes(name))
                  .map((name) => (
                    <li key={name}>
                      <a href={link(name)} className="flex min-h-12 items-center">
                        {screens[name].label}
                      </a>
                    </li>
                  ))}
              </ul>
            </Page>
          ) : (
            // The key gives each address a fresh screen, so an old form never shows for a new link.
            <Screen
              key={hash}
              data={data}
              role={role}
              params={params}
              bookingId={params.booking}
              go={go}
              save={save}
            />
          )}
        </main>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 grid grid-cols-5 border-t border-stone-300 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        {[...phoneBar, 'more' as const].map((name) => {
          const active = name === 'more' ? isMore || !phoneBar.includes(current) : !isMore && name === current
          return (
            <a
              key={name}
              href={name === 'more' ? '#/more' : link(name)}
              aria-current={active ? 'page' : undefined}
              className="flex min-h-14 items-center justify-center border-t-2 border-transparent px-1 text-center text-xs leading-tight aria-[current=page]:border-teal-800 aria-[current=page]:font-semibold aria-[current=page]:text-teal-900"
            >
              {name === 'more' ? 'More' : screens[name].label}
            </a>
          )
        })}
      </nav>
    </div>
  )
}

function Search({ data }: { data: Data }) {
  const [text, setText] = useState('')
  const { guests, bookings } = search(data, text)
  const nameOf = (guestId: string) => data.guests.find((g) => g.id === guestId)?.name
  const results = [
    ...guests.map((g) => ({ href: link('guests', { guest: g.id }), title: g.name, detail: g.mobile })),
    ...bookings.map((b) => ({
      href: link('calendar', { booking: b.id }),
      title: `${b.id} · ${nameOf(b.guestId)}`,
      detail: `${b.unitId} · ${formatDate(b.checkIn)} · ${b.status}`,
    })),
  ]

  return (
    <search className="relative w-full md:w-80" onKeyDown={(e) => e.key === 'Escape' && setText('')}>
      <input
        type="search"
        className="field w-full"
        aria-label="Search by guest name, mobile or booking number"
        placeholder="Name, mobile or booking no."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text.trim().length > 1 && (
        <div className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-y-auto rounded-md border border-stone-300 bg-white shadow-lg">
          <p role="status" className="px-3 py-2 text-sm text-stone-600">
            {results.length === 0 ? 'No guest or booking found' : `${results.length} found`}
          </p>
          {results.map((r) => (
            <a key={r.href} href={r.href} onClick={() => setText('')} className="block border-t border-stone-200 px-3 py-2 hover:bg-stone-100">
              <span className="block font-medium">{r.title}</span>
              <span className="block text-sm text-stone-600">{r.detail}</span>
            </a>
          ))}
        </div>
      )}
    </search>
  )
}
