import { CloudError, isShared, loadChanges, onSignIn, sendChanges } from './cloud.ts'
import { deviceToday } from './dates.ts'
import { changes, withLog } from './log.ts'
import { cleanMobile } from './newBooking.ts'
import { allRecords, changedRecords, type Loaded, type Records, toData, withChanges } from './records.ts'
import { clearRecords, closeOldBookings } from './rules.ts'
import { sampleData, startingResort, startingSpecs, startingTwoSided } from './sample.ts'
import type { Data, Extra, Role, RoomSpec, Unit } from './types.ts'

// Keeps the records: in the shared database when it is set up (see cloud.ts), otherwise in this browser.
// Change the version when the record types change, so old saved data is not loaded into new screens.
const KEY = 'sagar-demo-v2'
const ROLE_KEY = 'sagar-demo-role'
const LOCK_KEY = 'sagar-owner-lock'
const DRAFT_KEY = 'sagar-booking-draft'

type State = {
  data: Data
  error: string
  /** With a shared database, the records can be used only when this is 'open'. */
  place: 'open' | 'starting' | 'signed-out' | 'no-access' | 'empty'
  /** Only with a shared database: who is signed in, whether a save is on its way, and whether the internet is gone. */
  user?: { name: string; role: Role }
  saving?: boolean
  offline?: boolean
}

let state: State = isShared ? { data: sampleData(deviceToday()), error: '', place: 'starting' } : load()
const listeners = new Set<() => void>()

function load(): State {
  try {
    const saved = localStorage.getItem(KEY)
    if (!saved) return { data: sampleData(deviceToday()), error: '', place: 'open' }
    const data = withNewFields(JSON.parse(saved))
    // Saved on an earlier day: move on to today. Never back, or saved records could sit in the future.
    if (data.settings.demoDate < deviceToday()) data.settings.demoDate = deviceToday()
    return { data: withoutRemovedStock(data), error: '', place: 'open' }
  } catch {
    return { data: sampleData(deviceToday()), error: 'Saved data could not be read. Showing the starting data.', place: 'open' }
  }
}

/** Records saved before a feature existed get its starting values here. Nothing saved is lost. */
export function withNewFields(data: Data): Data {
  return withJobs(withResort(withIdScans(withSpecs(data))))
}

/** Who cleans and repairs. */
function withJobs(data: Data): Data {
  return data.jobs ? data : { ...data, jobs: [] }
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

/** Gives false, with nothing changed and the reason in `error`, if it could not save. What changed goes in the activity log. */
export async function save(next: Data): Promise<boolean> {
  if (isShared) return saveShared(next)
  return store(withLog(next, changes(state.data, next), { at: new Date().toISOString(), role: loadRole() }))
}

/** Every record at once, for a backup and for starting fresh. The activity log gets only the note. */
export async function replaceAll(next: Data, note: string): Promise<boolean> {
  if (isShared) return saveShared(next, note)
  return store(withLog(next, [note], { at: new Date().toISOString(), role: loadRole() }))
}

function store(data: Data): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...data, revision: undefined }))
  } catch {
    setState({ ...state, error: 'Not saved. This browser refused to store the change, so nothing was changed.' })
    return false
  }
  setState({ data, error: '', place: 'open' })
  return true
}

// ---------- The shared database ----------

let records: Records = new Map()
let userId: string | null = null
/**
 * The records as they were after recent saves. A screen may have worked from slightly older ones, and what it changed
 * can only be told by comparing with those.
 */
const recent = new Map<number, Data>()

/** Loading and saving one after the other, so an answer never lands on newer records. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work)
  queue = result.catch(() => {})
  return result
}

function forget(place: State['place']) {
  records = new Map()
  recent.clear()
  // Nobody's records stay on the screen or in this tab after signing out
  setState({ data: sampleData(deviceToday()), error: '', place })
}

function take(loaded: Loaded) {
  const user = { name: loaded.name, role: loaded.role }
  const { data: old, place, offline } = state
  const today = deviceToday()
  const news = loaded.all || loaded.records.length > 0 || loaded.log.some((e) => e.id! > (old.log.at(-1)?.id ?? 0))
  const sameUser = user.name === state.user?.name && user.role === state.user.role
  if (!news && place !== 'starting' && sameUser && old.settings.demoDate === today) {
    if (offline) setState({ ...state, offline: false })
    return
  }
  records = withChanges(records, loaded)
  const seen = loaded.all ? [] : old.log
  const last = seen.at(-1)?.id ?? 0
  const log = [...seen, ...loaded.log.filter((e) => e.id! > last)].slice(-2000)
  const data = toData(records, log, today, loaded.revision)
  if (!data) return setState({ ...state, user, place: 'empty', offline: false, data: { ...old, revision: loaded.revision } })
  recent.set(loaded.revision, data)
  if (recent.size > 30) recent.delete(recent.keys().next().value!)
  setState({ ...state, data, user, place: 'open', offline: false })
}

/** What a failed load or save means for what is on the screen. */
function trouble(e: unknown): string {
  if (!(e instanceof CloudError)) throw e
  if (e.kind === 'no-access') forget('no-access')
  else if (e.kind === 'signed-out') forget('signed-out')
  else if (e.kind === 'no-answer') setState({ ...state, offline: true })
  return e.message
}

async function fetchNews() {
  if (!userId) return
  const who = userId
  try {
    const role = state.user?.role
    let loaded = await loadChanges(records.size ? state.data.revision! : 0)
    // An owner sees more than a receptionist, so a new role needs everything again
    if (!loaded.all && role && role !== loaded.role) loaded = await loadChanges(0)
    if (who === userId) take(loaded)
  } catch (e) {
    if (who === userId) trouble(e)
  }
}

export const refresh = () => inTurn(fetchNews)

const saveShared = (next: Data, replaceNote?: string): Promise<boolean> =>
  inTurn(async () => {
    const replace = replaceNote !== undefined
    const before = recent.get(next.revision ?? -1)
    if (!before && !replace) {
      setState({ ...state, error: 'Not saved, because the records have changed since. Check the screen and try again.' })
      return false
    }
    const sending = replace ? allRecords(next) : changedRecords(before!, next)
    if (!sending.length) return true
    setState({ ...state, error: '', saving: true })
    try {
      take(await sendChanges(replace ? 0 : before!.revision!, sending, replaceNote))
      setState({ ...state, saving: false })
      return true
    } catch (e) {
      const reason = trouble(e)
      const unsure = e instanceof CloudError && e.kind === 'no-answer'
      await fetchNews()
      setState({ ...state, saving: false, error: unsure ? 'No answer from the internet, so this may not be saved. Check before trying again.' : reason })
      return false
    }
  })

/** The first records in a new database: this resort's rooms and prices, with made-up guests or none. */
export function startShared(withSamples: boolean): Promise<boolean> {
  const data = sampleData(deviceToday())
  const empty = clearRecords(data, 'Owner', true)
  if (withSamples || !empty.ok) return replaceAll(data, 'Started with made-up guests')
  return replaceAll(empty.data, 'Started with no records')
}

if (isShared) {
  onSignIn((id) => {
    // Also told when a sign-in is only renewed
    if (id === userId && state.place !== 'starting' && state.place !== 'signed-out') return
    userId = id
    if (!id) {
      saveDraft(null)
      return forget('signed-out')
    }
    forget('starting')
    refresh()
  })
  const look = () => {
    if (userId && !document.hidden) refresh()
  }
  // Another computer's changes show within a few seconds
  setInterval(look, 5000)
  document.addEventListener('visibilitychange', look)
  addEventListener('online', look)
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
  if (!isShared && (e.key === KEY || e.key === null)) setState(load())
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
