import { type KeyboardEvent, type PointerEvent, useId, useState } from 'react'

export type Column = { label: string; full: string; value: number }

/** The next round number at or above the highest value, so the lines on the chart are easy to read. */
function roundUp(value: number): number {
  if (value <= 0) return 1
  const size = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map((n) => n * size).find((n) => n >= value * 0.999)!
}

/**
 * One measure over time. Moving over it, or the arrow keys, reads out each column, and the same numbers are in a table.
 * The scale never ends below `least`, so small numbers do not look large.
 */
export function Columns(props: { title: string; columns: Column[]; show: (value: number) => string; axis?: (value: number) => string; least?: number }) {
  const { title, columns, show, axis = show, least = 0 } = props
  const [at, setAt] = useState<number>()
  const hint = useId()
  const highest = Math.max(0, ...columns.map((c) => c.value))
  const lowest = Math.min(0, ...columns.map((c) => c.value))
  const top = roundUp(Math.max(highest, -lowest, least))
  const bottom = lowest < 0 ? -top : 0
  const height = (value: number) => (Math.abs(value) / (top - bottom)) * 100
  const zero = (-bottom / (top - bottom)) * 100
  const marks = bottom ? [top, 0, bottom] : [top, top / 2, 0]
  // Only as many names as fit side by side
  const every = Math.ceil(columns.length / 5)
  const picked = at === undefined ? undefined : columns[at]

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.min(columns.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * columns.length))))
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    setAt(Math.min(columns.length - 1, Math.max(0, (at ?? (step > 0 ? -1 : columns.length)) + step)))
  }

  return (
    <div>
      <div className="flex gap-2">
        <div aria-hidden className="relative h-44 w-12 shrink-0 text-right text-xs text-stone-600 tabular-nums">
          {marks.map((m, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ top: `${((top - m) / (top - bottom)) * 100}%` }}>
              {axis(m)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="img"
            aria-label={title}
            aria-describedby={hint}
            tabIndex={0}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(undefined)}
            onKeyDown={keys}
            onBlur={() => setAt(undefined)}
            className="relative h-44 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            {marks.map((m, i) => (
              <span key={i} className={`absolute inset-x-0 border-t ${m === 0 ? 'border-stone-400' : 'border-stone-200'}`} style={{ top: `${((top - m) / (top - bottom)) * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {columns.map((c, i) => (
                <div key={i} className={`relative h-full min-w-0 flex-1 ${at === i ? 'bg-primary-50' : ''}`}>
                  {c.value !== 0 && (
                    <span
                      className={`absolute inset-x-px mx-auto max-w-6 bg-primary ${c.value > 0 ? 'rounded-t-sm' : 'rounded-b-sm'} ${at !== undefined && at !== i ? 'opacity-60' : ''}`}
                      style={{ height: `max(2px, ${height(c.value)}%)`, ...(c.value > 0 ? { bottom: `${zero}%` } : { top: `${100 - zero}%` }) }}
                    />
                  )}
                </div>
              ))}
            </div>
            {picked && (
              <div
                className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm whitespace-nowrap shadow-lg"
                style={at! < columns.length / 2 ? { left: `${(at! / columns.length) * 100}%` } : { right: `${(1 - (at! + 1) / columns.length) * 100}%` }}
              >
                <span className="font-semibold text-stone-900">{show(picked.value)}</span> <span className="text-stone-600">{picked.full}</span>
              </div>
            )}
          </div>
          <div aria-hidden className="mt-1 flex text-xs text-stone-600">
            {columns.map((c, i) => (
              <span key={i} className="relative h-4 min-w-0 flex-1">
                {i % every === 0 && <span className="absolute left-0 whitespace-nowrap">{c.label}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p id={hint} className="sr-only">
        Use the left and right arrow keys to read each one.
      </p>
      <p role="status" className="sr-only">
        {picked && `${picked.full}: ${show(picked.value)}`}
      </p>
      <details className="mt-2 text-sm">
        <summary className="w-fit cursor-pointer text-stone-600 underline">Show as a table</summary>
        <div className="mt-2 max-h-60 overflow-y-auto">
          <table className="w-full">
            <caption className="sr-only">{title}</caption>
            <tbody>
              {columns.map((c) => (
                <tr key={c.full} className="border-t border-stone-200">
                  <th scope="row" className="py-1 text-left font-normal">
                    {c.full}
                  </th>
                  <td className="py-1 pr-2 text-right font-medium text-stone-900 tabular-nums">{show(c.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

/** Named amounts side by side. The value is always written out, so the bar only helps to compare. */
export function Bars({ bars, empty }: { bars: { name: string; value: number; text: string; note?: string }[]; empty: string }) {
  const most = Math.max(...bars.map((b) => b.value), 0)
  if (!most) return <p>{empty}</p>
  return (
    <ul className="space-y-3">
      {bars.map((b) => (
        <li key={b.name}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-stone-900">{b.name}</span>
            <span className="font-semibold whitespace-nowrap text-stone-900 tabular-nums">{b.text}</span>
          </div>
          <div className="mt-1 h-2 rounded-r-sm bg-primary-50">
            <div className="h-full rounded-r-sm bg-primary" style={{ width: `${Math.max(0, (b.value / most) * 100)}%` }} />
          </div>
          {b.note && <p className="mt-0.5 text-sm text-stone-600">{b.note}</p>}
        </li>
      ))}
    </ul>
  )
}
