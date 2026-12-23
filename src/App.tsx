import {
  BedDouble,
  CalendarDays,
  CirclePlus,
  House,
  IdCard,
  LogIn,
  LogOut,
  type LucideIcon,
  Package,
  Search as SearchIcon,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import SmoothTab from '@/components/kokonutui/smooth-tab.tsx'
import { getState, loadRole, save, saveRole, search, subscribe } from './data.ts'
import { formatDate } from './dates.ts'
import { can } from './rules.ts'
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
const icons: Record<ScreenName, LucideIcon> = {
  today: House,
  calendar: CalendarDays,
  'new-booking': CirclePlus,
  'check-in': LogIn,
  'check-out': LogOut,
  rooms: BedDouble,
  guests: Users,
  inventory: Package,
  staff: IdCard,
  settings: SlidersHorizontal,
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
  const overPhoto = !isMore && current === 'new-booking'
  const { Screen } = screens[current]
  const params = Object.fromEntries(new URLSearchParams(query))

  // Braces matter: newer browsers return a promise here, which React would treat as a clean-up.
  useEffect(() => {
    scrollTo(0, 0)
  }, [hash])

  return (
    <div className="relative flex min-h-dvh flex-col bg-stone-50 text-stone-900">
      {/* A floating card that stays put while scrolling, except on very short screens, where it would hide too much.
          New booking's photo runs underneath it, so there it takes no space of its own */}
      <header className={`pointer-events-none top-0 z-30 p-2 *:pointer-events-auto md:p-3 print:hidden ${overPhoto ? 'fixed inset-x-0 [@media(height<30rem)]:absolute' : 'sticky [@media(height<30rem)]:relative'}`}>
        <div
          className={`mx-auto max-w-7xl rounded-2xl text-white ring-1 ring-white/25 ${overPhoto ? 'bg-blue-900/80 shadow-2xl shadow-black/60 backdrop-blur-md' : 'bg-blue-900 shadow-lg shadow-blue-950/30'}`}
        >
          <div className="relative mx-auto flex max-w-7xl items-center gap-2 px-3 py-3 md:gap-4 md:px-4">
            <p className="min-w-0 flex-1 truncate text-xl font-bold">{data.settings.resortName}</p>
            <label className="flex items-center gap-2 text-sm md:order-last">
              <span className="sr-only md:not-sr-only">View as</span>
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
          </div>
          <div className="mx-auto hidden max-w-7xl px-3 pb-3 md:block">
            <SmoothTab
              label="Main"
              value={isMore ? undefined : current}
              items={allowed.map((name) => ({ id: name, title: screens[name].label, href: link(name), icon: icons[name] }))}
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="mx-auto mt-2 max-w-7xl rounded-xl bg-red-700 px-4 py-3 text-white shadow-lg">
            {error}
          </p>
        )}
      </header>

      <div className="flex-1">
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
              className="flex min-h-14 items-center justify-center border-t-2 border-transparent px-1 text-center text-xs leading-tight aria-[current=page]:border-blue-800 aria-[current=page]:font-semibold aria-[current=page]:text-blue-900"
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
    <search
      className="size-11 shrink-0 md:relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        setText('')
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      }}
    >
      {/* An icon until it has focus or text, then it slides open, across the whole bar on phones */}
      <div className="absolute top-3 right-3 z-20 w-11 transition-[width] duration-300 ease-out focus-within:w-[calc(100%-1.5rem)] has-[input:not(:placeholder-shown)]:w-[calc(100%-1.5rem)] motion-reduce:transition-none md:top-0 md:right-0 md:focus-within:w-80 md:has-[input:not(:placeholder-shown)]:w-80">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-3 left-3 size-5 text-stone-700" />
        <input
          type="search"
          className="field w-full cursor-pointer rounded-full pr-0 pl-10 focus:cursor-text focus:pr-3 focus-visible:outline-white"
          aria-label="Search by guest name, mobile or booking number"
          placeholder="Name, mobile, booking"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text.trim().length > 1 && (
          <div className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-y-auto rounded-md border border-stone-300 bg-white text-stone-900 shadow-lg">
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
      </div>
    </search>
  )
}
