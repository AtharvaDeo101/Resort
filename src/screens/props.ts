import { useRef, useState } from 'react'
import { getState } from '../data.ts'
import type { Result } from '../rules.ts'
import type { Data } from '../types.ts'

export type { ScreenProps } from '../types.ts'

/** Saves a rule's result, or keeps its reason to show. `run` gives true when it saved. */
export function useAction(save: (next: Data) => Promise<boolean>) {
  const [error, setError] = useState('')
  const busy = useRef(false)
  const run = async (result: Result): Promise<boolean> => {
    // A second press while the first is still being saved would do it twice
    if (busy.current) return false
    busy.current = true
    try {
      const problem = !result.ok ? result.reason : (await save(result.data)) ? '' : getState().error || 'Not saved. Try again'
      setError(problem)
      return !problem
    } finally {
      busy.current = false
    }
  }
  return { error, setError, run }
}
