import { useState } from 'react'
import type { Result } from '../rules.ts'
import type { Data } from '../types.ts'

export type { ScreenProps } from '../types.ts'

/** Saves a rule's result, or keeps its reason to show. `run` returns true when it saved. */
export function useAction(save: (next: Data) => boolean | void) {
  const [error, setError] = useState('')
  const run = (result: Result): boolean => {
    const problem = !result.ok
      ? result.reason
      : save(result.data) === false
        ? 'Not saved. This browser refused to store the change'
        : ''
    setError(problem)
    return !problem
  }
  return { error, setError, run }
}
