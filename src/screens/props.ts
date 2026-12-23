import { useState } from 'react'
import type { Result, Role } from '../rules.ts'
import type { Data } from '../types.ts'

export type Screen =
  | 'today'
  | 'calendar'
  | 'new-booking'
  | 'check-in'
  | 'check-out'
  | 'rooms'
  | 'guests'
  | 'inventory'
  | 'staff'
  | 'settings'

/** What the app shell gives every screen. */
export type ScreenProps = {
  data: Data
  role: Role
  save: (next: Data) => void
  /** Opens a screen, with a booking number where the screen needs one. */
  go: (screen: Screen, bookingId?: string) => void
}

/** Saves a rule's result, or keeps its reason to show. `run` returns true when it saved. */
export function useAction(save: (next: Data) => void) {
  const [error, setError] = useState('')
  const run = (result: Result): boolean => {
    setError(result.ok ? '' : result.reason)
    if (result.ok) save(result.data)
    return result.ok
  }
  return { error, setError, run }
}
