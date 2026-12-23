import { deviceToday } from './dates.ts'
import { sampleData } from './sample.ts'
import type { Data, Role } from './types.ts'

// The only file that touches browser storage.
// Change the version when the record types change, so old saved data is not loaded into new screens.
const KEY = 'sagar-demo-v1'
const ROLE_KEY = 'sagar-demo-role'

type State = { data: Data; error: string }

let state = load()
const listeners = new Set<() => void>()

function load(): State {
  try {
    const saved = localStorage.getItem(KEY)
    if (!saved) return { data: sampleData(deviceToday()), error: '' }
    const data: Data = JSON.parse(saved)
    // Saved on an earlier day: move on to today. Never back, or saved records could sit in the future.
    if (data.settings.demoDate < deviceToday()) data.settings.demoDate = deviceToday()
    return { data, error: '' }
  } catch {
    return { data: sampleData(deviceToday()), error: 'Saved data could not be read. Showing the starting data.' }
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
