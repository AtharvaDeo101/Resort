// AnimatedList from React Bits (reactbits.dev), fitted to this app: our colours, real <ul> and <li> with buttons
// inside, and rows that follow the page's own scrolling.

import { Children, cloneElement, type KeyboardEvent, type ReactElement, type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react'
import './animated-list.css'

type Shown = 'above' | 'in' | 'below'
type Row = ReactElement<{ className?: string; ref?: Ref<HTMLLIElement>; onPointerEnter?: () => void; onFocus?: () => void }, 'li'>

const hiddenPose = {
  pop: { above: 'translate3d(0, -12px, 0) scale(0.8)', below: 'translate3d(0, 12px, 0) scale(0.8)' },
  // For anyone who has asked for less movement
  fade: { above: 'translate3d(0, -4px, 0)', below: 'translate3d(0, 4px, 0)' },
}
const spring =
  'linear(0, 0.0603, 0.2033, 0.3821, 0.5633, 0.7258, 0.8584, 0.9574, 1.0242, 1.0634, 1.0809, 1.0828, 1.0747, 1.0613, 1.046, 1.0313, 1.0186, 1.0085, 1.0012, 0.9965, 0.994, 0.9931, 0.9933, 0.9941, 0.9953, 0.9966, 0.9978, 0.9988, 1)'
/** Seconds between one row and the next when a list opens. */
const stagger = 0.04
const lessMovement = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Springs rows in and out as they are scrolled to, and glides the ring to the picked row. */
function startEngine(viewport: HTMLElement, rows: () => HTMLElement[], indicator: HTMLElement, ring: HTMLElement) {
  const reduced = lessMovement()
  const poses = hiddenPose[reduced ? 'fade' : 'pop']
  const ease = CSS.supports('transition-timing-function', 'linear(0, 1)') ? spring : 'cubic-bezier(0.34, 1.4, 0.64, 1)'
  const transition = `transform 620ms ${ease}, opacity 300ms cubic-bezier(0.22, 1, 0.36, 1)`
  const motion = { y: 0, h: 0, vy: 0, vh: 0, ty: 0, th: 0, ready: false }
  let entered = false
  let picked = -1
  let raf = 0
  let last = 0

  const apply = (element: HTMLElement, state: Shown) => {
    element.dataset.state = state
    element.style.transform = state === 'in' ? '' : poses[state]
    element.style.opacity = state === 'in' ? '' : '0'
  }

  const write = () => {
    indicator.style.transform = `translate3d(0, ${motion.y.toFixed(2)}px, 0)`
    indicator.style.height = `${motion.h.toFixed(2)}px`
  }
  const settle = () => {
    motion.y = motion.ty
    motion.h = motion.th
    motion.vy = motion.vh = 0
  }
  const frame = (now: number) => {
    raf = 0
    const dt = Math.min(0.05, (now - last) / 1000 || 0)
    last = now
    const [omega, zeta] = [30, 0.78]
    const steps = Math.max(1, Math.ceil(dt * 240))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      motion.vy += (omega * omega * (motion.ty - motion.y) - 2 * zeta * omega * motion.vy) * h
      motion.vh += (omega * omega * (motion.th - motion.h) - 2 * zeta * omega * motion.vh) * h
      motion.y += motion.vy * h
      motion.h += motion.vh * h
    }
    const moving = Math.abs(motion.ty - motion.y) > 0.05 || Math.abs(motion.th - motion.h) > 0.05 || Math.abs(motion.vy) + Math.abs(motion.vh) > 0.5
    if (!moving) settle()
    write()
    if (moving) raf = requestAnimationFrame(frame)
  }
  const place = (snap: boolean) => {
    const row = rows()[picked]
    indicator.style.opacity = row ? '1' : '0'
    if (!row) {
      motion.ready = false
      return
    }
    motion.ty = row.offsetTop
    motion.th = row.offsetHeight
    if (snap || reduced || !motion.ready) {
      settle()
      motion.ready = true
      write()
    } else if (!raf) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  const reveal = (opening: boolean) => {
    if (!entered) return
    const track = ring.parentElement!.parentElement!
    // Rows are measured from the track, which does not move with their own animation
    const from = track.getBoundingClientRect().top
    const height = innerHeight
    // All read first, then written, so the browser lays the page out once
    const states = rows().map((row) => {
      const [top, tall] = [from + row.offsetTop, row.offsetHeight]
      const seen = Math.min(height, top + tall) - Math.max(0, top)
      // Never hidden while someone is using it
      const hidden = seen < Math.min(tall, height) * 0.5 && !row.contains(document.activeElement)
      return hidden ? (top + tall / 2 < height / 2 ? 'above' : 'below') : 'in'
    })
    let order = 0
    rows().forEach((row, i) => {
      if (states[i] === row.dataset.state) return
      row.style.transitionDelay = opening && states[i] === 'in' ? `${(order++ * stagger).toFixed(2)}s` : ''
      apply(row, states[i])
    })
  }

  const sync = () => {
    const fresh = rows().filter((row) => !row.dataset.state)
    for (const row of fresh) {
      row.style.transition = 'none'
      apply(row, 'below')
    }
    if (fresh.length) void viewport.offsetHeight
    for (const row of fresh) row.style.transition = transition
    reveal(fresh.length > 0)
  }

  let waiting = 0
  const onScroll = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0
      reveal(false)
    })
  }
  const gate = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return
    gate.disconnect()
    entered = true
    reveal(true)
  })
  const resized = new ResizeObserver(() => {
    place(true)
    reveal(false)
  })
  sync()
  gate.observe(viewport)
  resized.observe(viewport)
  resized.observe(ring.parentElement!.parentElement!)
  addEventListener('scroll', onScroll, { passive: true })
  addEventListener('resize', onScroll)

  return {
    sync,
    pick: (index: number) => {
      picked = index
      place(false)
    },
    stop: () => {
      cancelAnimationFrame(raf)
      cancelAnimationFrame(waiting)
      gate.disconnect()
      resized.disconnect()
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onScroll)
    },
  }
}

type AnimatedListProps = {
  className?: string
  /** `<li>` elements, each with a key. */
  children: ReactNode
}

/** Every list in the app. The arrow keys, Home and End move between rows once a row's button has focus. */
export default function AnimatedList({ className = '', children }: AnimatedListProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const indicator = useRef<HTMLSpanElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const engine = useRef<ReturnType<typeof startEngine>>(null)
  const [picked, setPicked] = useState(-1)

  useLayoutEffect(() => {
    const rows = () => [...list.current!.children] as HTMLElement[]
    const started = startEngine(viewport.current!, rows, indicator.current!, ring.current!)
    engine.current = started
    return started.stop
  }, [])
  // Rows may be new after any render
  useLayoutEffect(() => engine.current?.sync())
  useEffect(() => engine.current?.pick(picked), [picked])

  const keys = (e: KeyboardEvent) => {
    const from = document.activeElement
    const rows = [...list.current!.children]
    const index = rows.findIndex((row) => row.contains(from))
    if (index < 0 || !from?.matches('button, a') || e.altKey || e.ctrlKey || e.metaKey) return
    const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    // The same button in the next row, or its last one
    const controls = (row?: Element) => [...(row?.querySelectorAll<HTMLElement>('button:enabled, a[href]') ?? [])]
    const next = controls(rows[Math.min(rows.length - 1, Math.max(0, to))])
    const target = next[Math.min(controls(rows[index]).indexOf(from as HTMLElement), next.length - 1)]
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest', behavior: lessMovement() ? 'auto' : 'smooth' })
  }

  return (
    <div
      ref={viewport}
      className={`animated-list__viewport ${className}`}
      onPointerLeave={() => setPicked(-1)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setPicked(-1)}
      onKeyDown={keys}
    >
      <div className="animated-list__track">
        <ul ref={list} className="animated-list__rows">
          {(Children.toArray(children) as Row[]).map((row, i) =>
            cloneElement(row, {
              className: `animated-list__item ${row.props.className ?? ''}`,
              onPointerEnter: () => setPicked(i),
              onFocus: () => setPicked(i),
            }),
          )}
        </ul>
        <span ref={indicator} aria-hidden className="animated-list__indicator">
          <span ref={ring} className="animated-list__ring" />
        </span>
      </div>
    </div>
  )
}
