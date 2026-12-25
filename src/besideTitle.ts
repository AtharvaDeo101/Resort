import { createContext, type ReactNode } from 'react'

/** What the app puts beside every page's title: the room rings, on smaller screens. */
export const BesideTitle = createContext<ReactNode>(null)
