// How rooms look on screen, shared by the booking steps, Rooms and Home.

import { BedDouble, BrushCleaning, CalendarCheck, CircleCheck, LogIn, LogOut, type LucideIcon, Wrench } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { Look } from './property.ts'
import type { State } from './resort/guests.ts'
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

/** The 3D and floor views have their own blue. The last one is the writing on a filled button. */
export const blueLook = {
  '--color-primary': '#0f62fe',
  '--color-primary-50': '#edf5ff',
  '--color-secondary': '#0f62fe',
  '--color-secondary-dark': '#0043ce',
  '--color-primary-dark': '#ffffff',
} as CSSProperties

/** The six colours of the 3D and floor views. Each always comes with its icon and its name. */
export const lookStyle: Record<Look, { colour: string; ink: string; Icon: LucideIcon }> = {
  Available: { colour: '#198038', ink: '#ffffff', Icon: CircleCheck },
  Occupied: { colour: '#da1e28', ink: '#ffffff', Icon: BedDouble },
  Reserved: { colour: '#0f62fe', ink: '#ffffff', Icon: CalendarCheck },
  Housekeeping: { colour: '#f1c21b', ink: '#161616', Icon: BrushCleaning },
  Maintenance: { colour: '#6f6f6f', ink: '#ffffff', Icon: Wrench },
  'Checkout pending': { colour: '#ff832b', ink: '#161616', Icon: LogOut },
}

/** The seven of the 3D resort: the same colours, and purple for a guest expected today. */
export const stateStyle: Record<State, { colour: string; ink: string; Icon: LucideIcon }> = {
  Available: lookStyle.Available,
  Occupied: lookStyle.Occupied,
  Reserved: lookStyle.Reserved,
  'Check-in pending': { colour: '#8a3ffc', ink: '#ffffff', Icon: LogIn },
  'Checkout due': lookStyle['Checkout pending'],
  Housekeeping: lookStyle.Housekeeping,
  Maintenance: lookStyle.Maintenance,
}

/** Old computers, and some remote desktops, cannot draw 3D, or only very slowly without a graphics card. */
export function draws3d(well = false): boolean {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: well })
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl
}
