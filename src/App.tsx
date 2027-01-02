import {
  BedDouble,
  CalendarDays,
  ChartColumn,
  CirclePlus,
  House,
  IdCard,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Package,
  Phone,
  Search as SearchIcon,
  SlidersHorizontal,
  Smartphone,
  type LucideIcon,
  Palmtree,
  UserRound,
  Users,
} from 'lucide-react'
import { type FormEvent, useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import SmoothTab from '@/components/kokonutui/smooth-tab.tsx'
import magnumOpus from './assets/magnum-opus-logo.png'
import { BesideTitle } from './besideTitle.ts'
import { clearError, getState, hasOwnerPassword, isOwnerPassword, loadRole, save, saveRole, search, subscribe } from './data.ts'
import { isShared } from './cloud.ts'
import { formatDate } from './dates.ts'
import ErrorBoundary from './ErrorBoundary.tsx'
import Gate, { AccountPopup } from './Login.tsx'
import { screenLogo } from './logos.ts'
import NotificationBell from './NotificationBell.tsx'
import { draws3d } from './roomLook.ts'
import { can } from './rules.ts'
import RoomRings from './RoomRings.tsx'
import Calendar from './screens/Calendar.tsx'
import CheckIn from './screens/CheckIn.tsx'
import CheckOut from './screens/CheckOut.tsx'
import Dashboard from './screens/Dashboard.tsx'
import Guests from './screens/Guests.tsx'
import Home from './screens/Home.tsx'
import Inventory from './screens/Inventory.tsx'
import NewBooking from './screens/NewBooking.tsx'
import Resort3D from './screens/Resort.tsx'
import Rooms from './screens/Rooms.tsx'
import Settings from './screens/Settings.tsx'
import Staff from './screens/Staff.tsx'
import type { Data, Role, ScreenName, ScreenProps } from './types.ts'
import Unread from './Unread.tsx'
import { ErrorNote, Field, Input, Page, Popup, PopupButtons } from './ui.tsx'

const screens: Record<ScreenName, { label: string; Screen: ComponentType<ScreenProps> }> = {
  home: { label: 'Home', Screen: Home },
  resort: { label: '3D resort', Screen: Resort3D },
  dashboard: { label: 'Dashboard', Screen: Dashboard },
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
  home: House,
  resort: Palmtree,
  dashboard: ChartColumn,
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
const footerLink = 'flex min-h-11 items-center gap-3 hover:underline focus-visible:outline-white md:min-h-9'
const phoneBar: ScreenName[] = ['home', 'calendar', 'new-booking', 'rooms']

/** '0240-2472372 / 73' is dialled as 02402472372. */
const dial = (phone: string) => `tel:${phone.split(/[/,]/)[0].replace(/[^\d+]/g, '')}`

const canOpen = (name: ScreenName, role: Role) =>
  name === 'dashboard' ? can(role, 'revenue') : name === 'staff' || name === 'settings' ? can(role, name) : true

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

/**
 * Keeps the top bar's real height in --bar, for whatever has to stay clear of it. The bar grows when the menu wraps onto a
 * second line, as the owner's does, and when a notice shows under it.
 */
const keepBarHeight = (bar: HTMLElement | null) => {
  if (!bar) return
  const measure = () => document.documentElement.style.setProperty('--bar', `${bar.offsetHeight}px`)
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(bar)
  return () => observer.disconnect()
}

/** The living resort is the first thing a computer shows. A phone, or a computer that cannot draw it well, starts on Home. */
const firstScreen: ScreenName = matchMedia('(min-width: 64rem)').matches && draws3d(true) ? 'resort' : 'home'

export default function App() {
  const { data, error, place, user, offline, saving } = useSyncExternalStore(subscribe, getState)
  if (place === 'open') return <Resort />
  if (place === 'unread') return <Unread note={error} />
  return <Gate place={place} settings={data.settings} role={user?.role} error={error} offline={offline} saving={saving} />
}

function Resort() {
  const { data, error, user, offline, saving, space = 0 } = useSyncExternalStore(subscribe, getState)
  const hash = useSyncExternalStore(onHashChange, () => location.hash)
  const [viewAs, setRole] = useState(loadRole)
  const role = user?.role ?? viewAs
  const [asking, setAsking] = useState(false)
  const [account, setAccount] = useState(false)
  const { resortName, resort } = data.settings
  const logo = screenLogo(resort)
  const view = (next: Role) => {
    setRole(next)
    saveRole(next)
  }

  const [path, query] = hash.replace(/^#\/?/, '').split('?')
  const allowed = (Object.keys(screens) as ScreenName[]).filter((name) => canOpen(name, role))
  const isMore = path === 'more'
  const current = allowed.find((name) => name === path) ?? (path ? 'home' : firstScreen)
  const overPhoto = !isMore && current === 'new-booking'
  const { Screen } = screens[current]
  const params = Object.fromEntries(new URLSearchParams(query))

  // Braces matter: newer browsers return a promise here, which React would treat as a clean-up.
  useEffect(() => {
    scrollTo(0, 0)
  }, [hash])

  // Only when the page itself changes. Closing a booking's window changes the address too, and the reason may be behind that window.
  const page = isMore ? path : current
  useEffect(() => clearError, [page])

  const title = `${isMore ? 'More' : screens[current].label} · ${data.settings.resortName}`
  useEffect(() => {
    document.title = title
  }, [title])

  // It fills the whole screen, with a menu of its own
  if (current === 'resort' && !isMore)
    return (
      <>
        <ErrorBoundary key={hash} whole>
          <Screen data={data} role={role} params={params} go={go} save={save} />
        </ErrorBoundary>
        {(offline || error) && (
          <p role="alert" className="fixed top-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-red-700 px-4 py-3 text-white shadow-lg">
            {error || 'No internet. Nothing can be saved until it is back.'}
          </p>
        )}
      </>
    )

  return (
    <div className="relative flex min-h-dvh flex-col bg-stone-50 text-stone-900">
      {/* The first stop of the Tab key, so the keyboard need not go through the whole menu on every page */}
      <button
        type="button"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:text-primary-dark focus:shadow-lg print:hidden"
        onClick={() => document.querySelector('main')?.focus()}
      >
        Skip to the page
      </button>
      {/* A floating card that stays put while scrolling, except on very short screens, where it would hide too much.
          New booking's photo runs underneath it, so there it takes no space of its own */}
      <header ref={keepBarHeight} className={`pointer-events-none top-0 z-30 p-2 *:pointer-events-auto md:p-3 print:hidden ${overPhoto ? 'fixed inset-x-0 [@media(height<30rem)]:absolute' : 'sticky [@media(height<30rem)]:relative'}`}>
        <div
          className={`mx-auto max-w-7xl rounded-2xl text-white ring-1 ring-white/25 ${overPhoto ? 'bg-primary-dark/80 shadow-2xl shadow-black/60 backdrop-blur-md' : 'bg-primary-dark shadow-lg shadow-primary-dark/30'}`}
        >
          <div className="relative mx-auto flex max-w-7xl items-center gap-2 px-3 py-3 md:gap-4 md:px-4">
            {/* Taller than the row, into its padding, so the bar keeps its height */}
            <a href={link('home')} className="-my-1.5 mr-auto shrink-0 focus-visible:outline-white">
              <img src={logo} alt={resortName} className="h-14 w-auto max-w-32 object-contain" />
            </a>
            {isShared ? (
              <button
                type="button"
                aria-label={`${user?.name}, ${role}. Your account`}
                onClick={() => setAccount(true)}
                className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-white/40 px-3 text-left hover:bg-white/10 focus-visible:outline-white md:order-last"
              >
                <UserRound aria-hidden className="size-5 shrink-0" />
                <span className="hidden max-w-40 truncate sm:block">{user?.name}</span>
              </button>
            ) : (
            <label className="flex items-center gap-2 text-sm md:order-last">
              <span className="sr-only md:not-sr-only">View as</span>
              <select
                className="field"
                value={role}
                onChange={(e) => {
                  const next = e.target.value as Role
                  if (next === 'Owner' && hasOwnerPassword()) setAsking(true)
                  else view(next)
                }}
              >
                <option>Owner</option>
                <option>Receptionist</option>
              </select>
            </label>
            )}
            <Search key={hash} data={data} />
            <NotificationBell data={data} role={role} />
          </div>
          <div className="mx-auto hidden max-w-7xl px-3 pb-3 md:block">
            <SmoothTab
              label="Main"
              value={isMore ? undefined : current}
              items={allowed.map((name) => ({ id: name, title: screens[name].label, href: link(name), icon: icons[name] }))}
            />
          </div>
        </div>
        {offline && (
          <p role="alert" className="mx-auto mt-2 max-w-7xl rounded-xl bg-amber-200 px-4 py-3 text-amber-950 shadow-lg">
            No internet. You can look at the last records, but nothing can be saved until it is back.
          </p>
        )}
        {error && (
          <p role="alert" className="mx-auto mt-2 max-w-7xl rounded-xl bg-red-700 px-4 py-3 text-white shadow-lg">
            {error}
          </p>
        )}
        {space >= 0.8 && (
          <p role="status" className="mx-auto mt-2 max-w-7xl rounded-xl bg-amber-200 px-4 py-3 text-amber-950 shadow-lg">
            This browser’s space for records is {Math.min(99, Math.floor(space * 100))}% full. When it is full, nothing more can be saved.{' '}
            {can(role, 'settings') ? 'Make a backup in Settings now, and move to the shared database, which has no such limit.' : 'Tell the owner today.'}
          </p>
        )}
      </header>

      <div className="flex-1">
        <main tabIndex={-1} className="min-w-0 flex-1 focus:outline-none">
          <BesideTitle value={<RoomRings data={data} byTitle />}>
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
              <ErrorBoundary key={hash}>
                <Screen data={data} role={role} params={params} bookingId={params.booking} go={go} save={save} />
              </ErrorBoundary>
            )}
          </BesideTitle>
        </main>
      </div>

      <RoomRings data={data} />

      {/* The space at the bottom clears the fixed menu on a phone */}
      <footer className="mt-8 border-t-4 border-secondary bg-primary-dark pb-[calc(4rem+env(safe-area-inset-bottom))] text-white md:pb-0 print:hidden">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 md:grid-cols-[1.2fr_1fr_1.3fr]">
          <div>
            <img src={logo} alt={resortName} className="h-24 w-auto max-w-56 object-contain object-left" />
            {resort.tagline && <p className="mt-4 max-w-xs text-white/80">{resort.tagline}</p>}
          </div>
          <nav aria-labelledby="footer-pages">
            <h2 id="footer-pages" className="mb-2 font-semibold text-secondary">
              Explore pages
            </h2>
            <ul className="grid grid-cols-2 gap-x-6">
              {allowed.map((name) => (
                <li key={name}>
                  <a href={link(name)} className={footerLink}>
                    {screens[name].label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <address className="not-italic">
            <h2 className="mb-2 font-semibold text-secondary">Visit us</h2>
            <ul>
              <li className="flex gap-3 py-1.5">
                <MapPin aria-hidden className="mt-0.5 size-5 shrink-0 text-secondary" />
                {resort.address.replaceAll('\n', ' ')}
              </li>
              {resort.phones.map((phone, i) => {
                const Icon = i ? Phone : Smartphone
                return (
                  <li key={phone}>
                    <a href={dial(phone)} className={footerLink}>
                      <Icon aria-hidden className="size-5 shrink-0 text-secondary" />
                      {phone}
                    </a>
                  </li>
                )
              })}
              {resort.email && (
                <li>
                  <a href={`mailto:${resort.email}`} className={footerLink}>
                    <Mail aria-hidden className="size-5 shrink-0 text-secondary" />
                    {resort.email}
                  </a>
                </li>
              )}
            </ul>
          </address>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/80 md:col-span-2 md:col-start-2 md:-mt-4">
            Developed By - Magnum Opus Business Solutions
            {/* The logo is dark on white, made for paper. Turned round and blended, only its letters show */}
            <img src={magnumOpus} alt="" className="h-9 w-auto mix-blend-screen grayscale invert" />
          </p>
        </div>
        <div className="border-t border-white/15">
          <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-sm text-white/80 md:flex-row md:justify-between">
            <p>
              © {data.settings.demoDate.slice(0, 4)} {resortName}
            </p>
            <p>Bookings and events are subject to availability and confirmation.</p>
          </div>
        </div>
      </footer>

      {account && user && <AccountPopup {...user} onClose={() => setAccount(false)} />}
      {saving && (
        <p role="status" className="fixed top-3 left-1/2 z-50 -translate-x-1/2 rounded-full bg-stone-900 px-4 py-2 text-white shadow-lg print:hidden">
          Saving…
        </p>
      )}
      {asking && (
        <OwnerPassword
          onClose={() => setAsking(false)}
          onOpen={() => {
            view('Owner')
            setAsking(false)
          }}
        />
      )}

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
              className="flex min-h-14 items-center justify-center border-t-2 border-transparent px-1 text-center text-xs leading-tight aria-[current=page]:border-secondary aria-[current=page]:font-semibold aria-[current=page]:text-primary-dark"
            >
              {name === 'more' ? 'More' : screens[name].label}
            </a>
          )
        })}
      </nav>
    </div>
  )
}

function OwnerPassword({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await isOwnerPassword(password)) onOpen()
    else setError('That is not the owner’s password')
  }
  return (
    <Popup title="Open the owner’s view" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Owner’s password">
          <Input type="password" autoComplete="off" autoFocus value={password} onChange={(e) => (setPassword(e.target.value), setError(''))} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <PopupButtons onClose={onClose}>Open</PopupButtons>
      </form>
    </Popup>
  )
}

/** How many search results are drawn at once. */
const most = 30

function Search({ data }: { data: Data }) {
  const [text, setText] = useState('')
  const { guests, bookings } = search(data, text)
  const nameOf = (guestId: string) => data.guests.find((g) => g.id === guestId)?.name
  const found = guests.length + bookings.length
  // A short word can match thousands. Only the first few are drawn: typing more narrows them down
  const results = [
    ...guests.slice(0, most).map((g) => ({ href: link('guests', { guest: g.id }), title: g.name, detail: g.mobile })),
    ...bookings.slice(0, Math.max(0, most - guests.length)).map((b) => ({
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
      <div className="absolute top-3 right-16 z-20 w-11 transition-[width] duration-300 ease-out focus-within:w-[calc(100%-4.75rem)] has-[input:not(:placeholder-shown)]:w-[calc(100%-4.75rem)] motion-reduce:transition-none md:top-0 md:right-0 md:focus-within:w-80 md:has-[input:not(:placeholder-shown)]:w-80">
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
              {found === 0 ? 'No guest or booking found' : found > most ? `${found} found. Showing the first ${most}: type more to narrow it down` : `${found} found`}
            </p>
            {results.map((r) => (
              <a key={r.href} href={r.href} onClick={() => setText('')} className="block border-t border-stone-200 px-3 py-2 hover:bg-stone-100">
                <span className="block font-medium break-words">{r.title}</span>
                <span className="block text-sm break-words text-stone-600">{r.detail}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </search>
  )
}
