import paper from './assets/sagar-logo-dark.png'
import screen from './assets/sagar-logo.png'
import type { Resort } from './types.ts'

// A resort that added only one of its logos gets that one everywhere, never another resort's.
export const screenLogo = (resort: Resort) => resort.logo ?? resort.paperLogo ?? screen
export const paperLogo = (resort: Resort) => resort.paperLogo ?? resort.logo ?? paper
