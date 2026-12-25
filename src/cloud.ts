// The only file that talks to the shared database (Supabase). Its rules are in supabase/setup.sql.
// Without the two lines in .env.local the app works as before, with records in this browser only.

import { createClient } from '@supabase/supabase-js'
import type { Change, Loaded } from './records.ts'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_KEY: key } = (import.meta.env ?? {}) as Record<string, string | undefined>

/** True when the records are in the shared database and everyone signs in. */
export const isShared = Boolean(url && key)

const client = isShared ? createClient(url!, key!, { auth: { detectSessionInUrl: false } }) : null
const db = () => client ?? fail('The shared database is not set up', 'refused')

export type Trouble = 'no-answer' | 'no-access' | 'signed-out' | 'changed' | 'refused'

/** The message can be shown to staff as it is. */
export class CloudError extends Error {
  kind: Trouble
  constructor(message: string, kind: Trouble) {
    super(message)
    this.kind = kind
  }
}
function fail(message: string, kind: Trouble): never {
  throw new CloudError(message, kind)
}

const kinds: Trouble[] = ['no-access', 'changed', 'refused']

async function call<T>(name: string, args: object = {}): Promise<T> {
  const { data, error, status } = await db().rpc(name, args).abortSignal(AbortSignal.timeout(20_000))
  if (!error) return data as T
  if (status === 401) fail('Your sign-in has ended. Sign in again.', 'signed-out')
  const kind = kinds.find((k) => k === error.hint)
  if (kind) fail(error.message, kind)
  if (!status || status >= 500) fail('No answer from the shared records. Check the internet.', 'no-answer')
  console.error(error)
  return fail('The shared database could not do this. Nothing was saved.', 'refused')
}

export const loadChanges = (since: number) => call<Loaded>('load_changes', { p_since: since })

/** With a note, these become all the records there are. Otherwise the database writes what was done by itself. */
export const sendChanges = (seen: number, changes: Change[], replaceNote?: string) =>
  call<Loaded>('save_changes', { p_seen: seen, p_changes: changes, p_replace: replaceNote !== undefined, p_note: replaceNote ?? '' })

// ---------- Signing in ----------

/** Tells who is signed in, now and whenever it changes. Null means nobody. */
export function onSignIn(tell: (userId: string | null) => void) {
  // Supabase must not be called from inside this, so the news is passed on a moment later
  client?.auth.onAuthStateChange((_, session) => void setTimeout(() => tell(session?.user.id ?? null)))
}

export async function signIn(email: string, password: string) {
  const { error } = await db().auth.signInWithPassword({ email: email.trim(), password })
  if (!error) return
  if (error.code === 'invalid_credentials') fail('The email or password is wrong', 'refused')
  if (error.status === 429) fail('Too many tries. Wait a few minutes', 'refused')
  if (!error.status || error.status >= 500) fail('No answer. Check the internet and try again', 'no-answer')
  fail('This login cannot be used. Ask the owner', 'refused')
}

/** Only on this computer. */
export const signOut = () => db().auth.signOut({ scope: 'local' })

export async function changePassword(password: string) {
  const { error } = await db().auth.updateUser({ password })
  if (error?.code === 'weak_password') fail('That password is too easy to guess. Use a longer one', 'refused')
  if (error?.code === 'same_password') fail('That is already the password', 'refused')
  if (error) fail('The password was not changed. Sign out, sign in again and retry', 'refused')
}

export type Person = { id: string; email: string; name: string | null; role: 'Owner' | 'Receptionist' | null; active: boolean }

export const listPeople = () => call<Person[]>('list_people')

export const savePerson = (p: { id: string; name: string; role: string; active: boolean }) =>
  call<Person[]>('save_person', { p_id: p.id, p_name: p.name, p_role: p.role, p_active: p.active })

// ---------- Scanned IDs ----------

const scans = () => db().storage.from('id-scans')
/** Kind to a slow connection. */
const together = 4

async function each<T, R>(all: T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < all.length; i += together) out.push(...(await Promise.all(all.slice(i, i + together).map(work))))
  return out
}

export const uploadScans = (images: { key: string; image: Blob }[]) =>
  each(images, async ({ key, image }) => {
    const { error } = await scans().upload(key, image, { contentType: image.type })
    // Already there when a backup is put back over the same records
    if (error && !/exists/i.test(error.message)) throw error
  })

export async function downloadScan(key: string): Promise<Blob | undefined> {
  const { data } = await scans().download(key)
  return data ?? undefined
}

export async function removeScans(keys: string[]) {
  for (let i = 0; i < keys.length; i += 100) {
    const { error } = await scans().remove(keys.slice(i, i + 100))
    if (error) throw error
  }
}

export async function scanKeys(): Promise<string[]> {
  const keys: string[] = []
  for (;;) {
    const { data, error } = await scans().list('', { limit: 1000, offset: keys.length })
    if (error) throw error
    keys.push(...data.map((file) => file.name))
    if (data.length < 1000) return keys
  }
}

/** For a backup. Stops if any is missing, so a backup is never quietly incomplete. */
export const downloadScans = (keys: string[]) =>
  each(keys, async (key) => ({ key, image: (await downloadScan(key)) ?? fail('A scanned ID could not be read', 'no-answer') }))
