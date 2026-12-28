// The day the 3D resort shows. It changes only the picture: work is always done on today's records.

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatDate } from '../dates.ts'
import { addDays, nightsBetween } from '../rules.ts'

const [back, ahead] = [30, 120]

export function DayBar({ today, day, set }: { today: string; day: string; set: (day: string) => void }) {
  const at = nightsBetween(today, day)
  const go = (n: number) => set(addDays(today, Math.max(-back, Math.min(ahead, n))))
  const step = 'grid size-11 shrink-0 place-items-center rounded-lg hover:bg-stone-200 disabled:text-stone-400'
  return (
    <div role="group" aria-label="Date shown" className={`w-full max-w-108 rounded-2xl px-2 py-1.5 shadow-lg backdrop-blur-md ${at ? 'bg-amber-100 ring-2 ring-amber-500' : 'bg-white/92'}`}>
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Day before" className={step} disabled={at <= -back} onClick={() => go(at - 1)}>
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <label className="relative min-w-0 flex-1 rounded-lg text-center hover:bg-stone-200/70">
          <span className="block truncate font-semibold text-stone-900">{at ? formatDate(day) : `Today, ${formatDate(day)}`}</span>
          <input
            type="date" aria-label="Choose a date" min={addDays(today, -back)} max={addDays(today, ahead)} value={day}
            onClick={(e) => e.currentTarget.showPicker?.()}
            onChange={(e) => e.target.value && go(nightsBetween(today, e.target.value))}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
        <button type="button" aria-label="Day after" className={step} disabled={at >= ahead} onClick={() => go(at + 1)}>
          <ChevronRight aria-hidden className="size-5" />
        </button>
        {at !== 0 && (
          <button type="button" onClick={() => set(today)} className="min-h-11 shrink-0 rounded-lg bg-[#142138] px-3 font-medium text-white">
            Back to today
          </button>
        )}
      </div>
      <input type="range" aria-label="Date" aria-valuetext={formatDate(day)} min={-back} max={ahead} value={at} onChange={(e) => go(Number(e.target.value))} className="block h-6 w-full cursor-pointer accent-[#142138]" />
      {at !== 0 && <p className="pb-0.5 text-center text-sm text-amber-950">{at > 0 ? 'What is booked for this night so far' : 'Who stayed on this night'}. Cleaning is shown only for today.</p>}
    </div>
  )
}
