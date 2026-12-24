// How rooms look on screen, shared by the booking steps, Rooms and Home.

import type { RoomStatus } from './rules.ts'

/** Box colours, matching RoomLabel in ui.tsx. */
export const roomBox: Record<RoomStatus, string> = {
  Available: 'border-emerald-300 bg-emerald-50',
  Booked: 'border-violet-300 bg-violet-50',
  Occupied: 'border-sky-300 bg-sky-50',
  Dirty: 'border-amber-400 bg-amber-50',
  Cleaning: 'border-cyan-400 bg-cyan-50',
  'Out of order': 'border-stone-400 bg-stone-100',
}

// A room type's photo is src/assets/rooms/<type id>.jpg: deluxe, executive, suite or family.
const photos = import.meta.glob<string>('./assets/rooms/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' })
export const photoOf = (typeId: string) =>
  Object.entries(photos).find(([path]) => path.split('/').at(-1)!.split('.')[0].toLowerCase() === typeId)?.[1]

/** What New booking shows when nothing is filtered. */
export const noFilters = { status: '' as RoomStatus | '', typeId: '', specIds: [] as string[], number: '' }
export type Filters = typeof noFilters
