/**
 * Smooth Tab by @dorianbaffier, MIT license, https://kokonutui.com
 * Changed for this app: the tabs are links between screens, they can wrap onto a second line,
 * and the swipe panels and demo content are gone.
 */
import type { LucideIcon } from 'lucide-react'
import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

export interface SmoothTabItem {
  id: string
  title: string
  href: string
  icon: LucideIcon
}

type Rect = { left: number; top: number; width: number; height: number }

const SPRING = { type: 'spring', stiffness: 420, damping: 38 } as const
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const track = 'flex flex-wrap gap-1 p-1'
const tab = 'flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-medium whitespace-nowrap'

type Props = {
  items: SmoothTabItem[]
  /** The open screen's id, or undefined when none of these is open. */
  value?: string
  label: string
}

export default function SmoothTab({ items, value, label }: Props) {
  const selected = items.findIndex((item) => item.id === value)
  const count = items.length
  const reducedMotion = useReducedMotion()
  // Position between tabs, such as 1.5. It moves the highlight without re-rendering React.
  const progress = useMotionValue(Math.max(selected, 0))
  const navRef = useRef<HTMLElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const rects = useRef<Rect[]>([])

  const paint = useCallback((position: number) => {
    const nav = navRef.current
    const last = rects.current.length - 1
    if (!nav || !overlayRef.current || last < 0) return
    const p = Math.min(Math.max(position, 0), last)
    const a = rects.current[Math.floor(p)]
    const b = rects.current[Math.ceil(p)]
    const t = p % 1
    const left = lerp(a.left, b.left, t)
    const top = lerp(a.top, b.top, t)
    const right = nav.clientWidth - left - lerp(a.width, b.width, t)
    const bottom = nav.clientHeight - top - a.height
    overlayRef.current.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${a.height / 2}px)`
  }, [])

  // Measure before the first paint, and again when the bar changes size or its fonts load.
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const measure = () => {
      const box = nav.getBoundingClientRect()
      rects.current = [...nav.querySelectorAll('a')].map((link) => {
        const r = link.getBoundingClientRect()
        return { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height }
      })
      paint(progress.get())
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    document.fonts.ready.then(measure)
    return () => observer.disconnect()
  }, [count, paint, progress])

  useEffect(() => progress.on('change', paint), [paint, progress])

  useEffect(() => {
    if (selected < 0) return
    const animation = animate(progress, selected, reducedMotion ? { duration: 0 } : SPRING)
    return () => animation.stop()
  }, [selected, progress, reducedMotion])

  return (
    <nav ref={navRef} aria-label={label} className={`relative w-fit rounded-3xl bg-white/10 ${track}`}>
      {items.map(({ id, title, href, icon: Icon }) => (
        <a
          key={id}
          href={href}
          aria-current={id === value ? 'page' : undefined}
          className={`${tab} hover:bg-white/10 focus-visible:outline-white`}
        >
          <Icon aria-hidden className="size-5" />
          {title}
        </a>
      ))}
      {/* The same labels in the highlight's colours, cut to its shape, so text changes colour as it slides past */}
      <div
        ref={overlayRef}
        aria-hidden
        className={`pointer-events-none absolute inset-0 bg-white text-primary-dark ${track} ${selected < 0 ? 'invisible' : ''}`}
      >
        {items.map(({ id, title, icon: Icon }) => (
          <span key={id} className={tab}>
            <Icon className="size-5" />
            {title}
          </span>
        ))}
      </div>
    </nav>
  )
}
