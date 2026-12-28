// Turns everything the app holds into single records for the shared database, and back.
// Only what changed is sent, so two people working at once do not overwrite each other.

import type { Attendance, Data, Settings } from './types.ts'

/** What it is, its id, and the record itself, or null once deleted. */
export type Change = [kind: Kind, id: string, record: object | null]

const lists = [
  'roomTypes',
  'roomSpecs',
  'units',
  'repairBlocks',
  'jobs',
  'guests',
  'bookings',
  'guestIds',
  'idDocuments',
  'charges',
  'payments',
  'stockItems',
  'stockMovements',
  'staff',
  'attendance',
] as const
type List = (typeof lists)[number]
export type Kind = 'settings' | List

/** What load_changes in supabase/setup.sql gives back. */
export type Loaded = {
  revision: number
  /** Everything is here, not only what changed. */
  all: boolean
  name: string
  role: 'Owner' | 'Receptionist'
  records: Change[]
  log: Data['log']
}

export type Records = Map<Kind, Map<string, object>>

const idOf = (kind: List, row: object): string =>
  kind === 'attendance' ? `${(row as Attendance).staffId} ${(row as Attendance).date}` : (row as { id: string }).id

const theOnly = 'resort'

/** Today comes from each computer's own clock, so it is not shared. */
const sharedSettings = (settings: Settings): object => ({ ...settings, demoDate: undefined })

const same = (a: object | undefined, b: object) => a === b || (a !== undefined && JSON.stringify(a) === JSON.stringify(b))

export function allRecords(data: Data): Change[] {
  return [
    ['settings', theOnly, sharedSettings(data.settings)],
    ...lists.flatMap((kind) => data[kind].map((row): Change => [kind, idOf(kind, row), row])),
  ]
}

export function changedRecords(before: Data, after: Data): Change[] {
  const changes: Change[] = []
  const settings = sharedSettings(after.settings)
  if (before.settings !== after.settings && !same(sharedSettings(before.settings), settings)) changes.push(['settings', theOnly, settings])
  for (const kind of lists) {
    if (before[kind] === after[kind]) continue
    const old = new Map<string, object>(before[kind].map((row) => [idOf(kind, row), row]))
    for (const row of after[kind]) {
      const id = idOf(kind, row)
      if (!same(old.get(id), row)) changes.push([kind, id, row])
      old.delete(id)
    }
    for (const id of old.keys()) changes.push([kind, id, null])
  }
  return changes
}

/** A new set of records with the changes in. Lists that did not change stay the very same ones. */
export function withChanges(records: Records, loaded: Loaded): Records {
  const next: Records = new Map(loaded.all ? [] : records)
  const copied = new Set<Kind>()
  for (const [kind, id, record] of loaded.records) {
    if (!copied.has(kind)) next.set(kind, new Map(next.get(kind)))
    copied.add(kind)
    if (record) next.get(kind)!.set(id, record)
    else next.get(kind)!.delete(id)
  }
  return next
}

/** Null while the database has no resort in it yet. */
export function toData(records: Records, log: Data['log'], today: string, revision: number): Data | null {
  const settings = records.get('settings')?.get(theOnly)
  if (!settings) return null
  const rows = Object.fromEntries(lists.map((kind) => [kind, [...(records.get(kind)?.values() ?? [])]]))
  return { ...rows, log, settings: { ...settings, demoDate: today }, revision } as unknown as Data
}
