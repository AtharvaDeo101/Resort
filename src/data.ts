import { deviceToday } from './dates.ts'
import { changes, withLog } from './log.ts'
import { cleanMobile } from './newBooking.ts'
import { closeOldBookings } from './rules.ts'
import { sampleData, startingResort, startingSpecs, startingTwoSided } from './sample.ts'
import type { Data, Extra, Role, RoomSpec, Unit } from './types.ts'

// The only file that touches browser storage.
// Change the version when the record types change, so old saved data is not loaded into new screens.
const KEY = 'sagar-demo-v2'
const ROLE_KEY = 'sagar-demo-role'
const LOCK_KEY = 'sagar-owner-lock'
const DRAFT_KEY = 'sagar-booking-draft'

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
  return withResort(withIdScans(withSpecs(data)))
}

/** The resort's own details, the activity log, which rooms take an extra bed, and invoice numbers for old bookings. */
function withResort(data: Data): Data {
  if (data.settings.resort) return data
  const bed = (s: RoomSpec): RoomSpec => (s.id === 'x6' || /^extra bed/i.test(s.name) ? { ...s, extraBed: true } : s)
  return closeOldBookings({
    ...data,
    log: [],
    settings: { ...data.settings, resort: startingResort },
    roomSpecs: data.roomSpecs.map(bed),
  })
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

/**
 * Returns false, with nothing changed, if the browser could not save.
 * What changed goes in the activity log, or `note` instead when everything is replaced at once.
 */
export function save(next: Data, note?: string): boolean {
  const who = { at: new Date().toISOString(), role: loadRole() }
  const data = withLog(next, note === undefined ? changes(state.data, next) : [note], who)
  return store(data)
}

function store(data: Data): boolean {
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
export const reset = (): boolean => store(sampleData(deviceToday()))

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

// ---------- Owner's password ----------

// This stops staff switching to the owner's view on this computer. It is not a login: the records are still in this
// browser, readable by anyone who knows how. Only a server with accounts can protect them.

type Lock = { salt: string; hash: string }

function loadLock(): Lock | null {
  try {
    return JSON.parse(localStorage.getItem(LOCK_KEY) ?? 'null')
  } catch {
    return null
  }
}

export const hasOwnerPassword = () => loadLock() !== null

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

async function hashOf(password: string, salt: string): Promise<string> {
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: 300_000 }, key, 256)
  return hex(new Uint8Array(bits))
}

export async function isOwnerPassword(password: string): Promise<boolean> {
  const lock = loadLock()
  return !lock || (await hashOf(password, lock.salt)) === lock.hash
}

/** An empty password takes the lock off. */
export async function setOwnerPassword(password: string) {
  if (!password) return localStorage.removeItem(LOCK_KEY)
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  localStorage.setItem(LOCK_KEY, JSON.stringify({ salt, hash: await hashOf(password, salt) }))
}

// ---------- A booking being typed ----------

// Kept only until the browser tab is closed, because it holds a guest's details that nobody has saved yet.

export function loadDraft<T>(): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null')
  } catch {
    return null
  }
}

export function saveDraft(draft: unknown) {
  try {
    if (draft === null) sessionStorage.removeItem(DRAFT_KEY)
    else sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // The form still works; it is only not kept.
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
  const digits = /^[\d\s+-]+$/.test(q) ? cleanMobile(q).replace(/\D/g, '') : ''
  return {
    guests: data.guests.filter((g) => g.name.toLowerCase().includes(q) || (digits.length > 1 && g.mobile.includes(digits))),
    bookings: data.bookings.filter((b) => b.id.toLowerCase().includes(q)),
  }
}
