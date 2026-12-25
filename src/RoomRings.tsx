import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import AppleActivityCard from '@/components/kokonutui/apple-activity-card.tsx'
import { useHoverOpen } from './hoverOpen.ts'
import { type RoomState, roomState } from './rules.ts'
import type { Data } from './types.ts'

// Outermost first, in the colours of the room labels
const rings: { state: RoomState; color: string; size: number }[] = [
  { state: 'Occupied', color: '#0284c7', size: 144 },
  { state: 'Dirty', color: '#f59e0b', size: 108 },
  { state: 'Clean', color: '#059669', size: 72 },
]

/** Small rings that open into the full card: in the bottom left corner, or beside a page's title where the corner has no room. */
export default function RoomRings({ data, byTitle = false }: { data: Data; byTitle?: boolean }) {
  const { open, boxProps, buttonProps } = useHoverOpen()
  const states = data.units.map((u) => roomState(data, u.id))
  const count = (state: RoomState) => states.filter((s) => s === state).length
  const broken = count('Out of order')
  const cleaning = count('Cleaning')
  const others = [broken && `${broken} out of order`, cleaning && `${cleaning} being cleaned`].filter(Boolean).join(', ')

  return (
    // In the corner only where it fits beside the page. On a smaller screen it would cover what is being typed.
    <div
      {...boxProps}
      className={`z-20 shrink-0 print:hidden ${byTitle ? 'relative ml-auto min-[1360px]:hidden' : 'fixed bottom-4 left-4 hidden min-[1360px]:block'}`}
    >
      {/* Slides out of the rings and back. It only fades for anyone who has asked for less movement. */}
      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, y: byTitle ? -48 : 48, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: byTitle ? -48 : 48, scale: 0.94 }}
              transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
              className={`absolute w-84 max-w-[calc(100vw-2rem)] rounded-2xl border border-stone-200 bg-white text-stone-900 shadow-2xl shadow-black/30 ${byTitle ? 'top-full right-0 mt-2 origin-top-right' : 'bottom-full left-0 mb-2 origin-bottom-left'}`}
            >
              <AppleActivityCard
                title="Rooms now"
                activities={rings.map(({ state, ...ring }) => ({
                  ...ring,
                  label: state,
                  current: count(state),
                  target: states.length,
                  unit: 'rooms',
                }))}
              />
              {others && <p className="-mt-2 pb-4 text-center text-sm text-stone-600">{others}</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </MotionConfig>
      <button
        {...buttonProps}
        type="button"
        aria-label={`Rooms now: ${rings.map((r) => `${count(r.state)} ${r.state.toLowerCase()}`).join(', ')}`}
        className="block size-14 cursor-pointer md:size-16 rounded-full border border-stone-200 bg-white p-1 shadow-lg shadow-black/20 hover:bg-stone-50"
      >
        <svg aria-hidden viewBox="0 0 144 144" className="-rotate-90" fill="none" strokeWidth="14" strokeLinecap="round">
          {rings.map((r) => (
            <g key={r.state}>
              <circle cx="72" cy="72" r={r.size / 2 - 8} className="stroke-stone-200" />
              {count(r.state) > 0 && (
                <circle
                  cx="72"
                  cy="72"
                  r={r.size / 2 - 8}
                  stroke={r.color}
                  pathLength={states.length}
                  strokeDasharray={`${count(r.state)} ${states.length}`}
                />
              )}
            </g>
          ))}
        </svg>
      </button>
    </div>
  )
}
