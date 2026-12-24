import { deviceToday } from './dates.ts'
import { sampleData, startingSpecs, startingTwoSided } from './sample.ts'
import type { Data, Extra, Role, Unit } from './types.ts'

// The only file that touches browser storage.
// Change the version when the record types change, so old saved data is not loaded into new screens.
const KEY = 'sagar-demo-v2'
const ROLE_KEY = 'sagar-demo-role'

type State = { data: Data; error: string }

let state = load()
const listeners = new Set<() => void>()

function load(): State {
  try {
    const saved = localStorage.getItem(KEY)
    if (!saved) return { data: sampleData(deviceToday()), error: '' }
    const data = withNewFields(JSON.parse(saved))
    // Saved on an earlier day: move on to today. Never back, or saved records could sit in the future.
    if (data.settings.demoDate < deviceToday()) data.settings.demoDate = deviceToday()
    return { data: withoutRemovedStock(data), error: '' }
  } catch {
    return { data: sampleData(deviceToday()), error: 'Saved data could not be read. Showing the starting data.' }
  }
}

/** Records saved before a feature existed get its starting values here. Nothing saved is lost. */
export function withNewFields(data: Data): Data {
  return withIdScans(withSpecs(data))
}

function withIdScans(data: Data): Data {
  if (data.idDocuments) return data
  return { ...data, idDocuments: [], settings: { ...data.settings, twoSidedIds: startingTwoSided } }
}

/** Room specifications, and which extras are food. */
function withSpecs(data: Data): Data {
  if (data.roomSpecs) return data
  const food = (e: Extra): Extra => (['Lunch', 'Dinner'].includes(e.name) ? { ...e, food: true } : e)
  return {
    ...data,
    settings: { ...data.settings, extras: data.settings.extras.map(food) },
    roomSpecs: startingSpecs,
    units: data.units.map((u: Unit) => ({ ...u, specIds: u.specIds ?? [] })),
  }
}

/** These two left the starting list. Only starting items have a '<id>-1' movement, so one added by hand is kept. */
export function withoutRemovedStock(data: Data): Data {
  const gone = data.stockItems
    .filter((s) => ['Floor cleaner', 'Room freshener'].includes(s.name) && data.stockMovements.some((m) => m.id === `${s.id}-1`))
    .map((s) => s.id)
  if (!gone.length) return data
  return {
    ...data,
    stockItems: data.stockItems.filter((s) => !gone.includes(s.id)),
    stockMovements: data.stockMovements.filter((m) => !gone.includes(m.itemId)),
  }
}

function setState(next: State) {
  state = next
  listeners.forEach((notify) => notify())
}

/** Returns false, with nothing changed, if the browser could not save. */
export function save(data: Data): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data))
  } catch {
    setState({ ...state, error: 'Not saved. This browser refused to store the change, so nothing was changed.' })
    return false
  }
  setState({ data, error: '' })
  return true
}

export const getState = () => state

export function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}

/** Back to the starting data, dated from today. */
export const reset = (): boolean => save(sampleData(deviceToday()))

export function loadRole(): Role {
  try {
    return localStorage.getItem(ROLE_KEY) === 'Receptionist' ? 'Receptionist' : 'Owner'
  } catch {
    return 'Owner'
  }
}

export function saveRole(role: Role) {
  try {
    localStorage.setItem(ROLE_KEY, role)
  } catch {
    // Only the view is forgotten on refresh; no records are lost.
  }
}

// Another tab saved: reload, so this tab cannot overwrite its change with old data.
globalThis.addEventListener?.('storage', (e) => {
  if (e.key === KEY || e.key === null) setState(load())
})

/** Guests by name or mobile, bookings by number. Needs at least two characters. */
export function search(data: Data, text: string) {
  const q = text.trim().toLowerCase()
  if (q.length < 2) return { guests: [], bookings: [] }
  const digits = /^[\d\s+-]+$/.test(q) ? q.replace(/\D/g, '') : ''
  return {
    guests: data.guests.filter((g) => g.name.toLowerCase().includes(q) || (digits.length > 1 && g.mobile.includes(digits))),
    bookings: data.bookings.filter((b) => b.id.toLowerCase().includes(q)),
  }
}
