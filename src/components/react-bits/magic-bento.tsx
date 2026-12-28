// MagicBento from React Bits (reactbits.dev), fitted to this app: our colours, cards as high as what is in them,
// and real content in place of its sample pictures. The edges light up near the pointer, a press sends a ring of
// light over the cards, and the dark cards have sparks.

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import './magic-bento.css'

export type BentoItem = {
  id: string
  content: ReactNode
  /** Columns out of all, and out of two on a narrow screen. */
  span?: number
  narrow?: number
  rows?: number
  dark?: boolean
}
type Light = { hot: number; press: number; pressing: number; stars: number; sparks?: Spark[]; drawn?: boolean }
type Spark = { x: number; y: number; vx: number; vy: number; size: number; phase: number; rate: number }

const [least, leastPair, stagger, sparksEach, reach] = [150, 140, 60, 24, 300]
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function startEngine(root: HTMLElement) {
  const moves = !matchMedia('(prefers-reduced-motion: reduce)').matches
  const cards = () => [...root.querySelectorAll<HTMLElement>(':scope > .magic-bento__cell > .magic-bento__card')]
  const pointer = { x: -1e5, y: -1e5, inside: false, down: undefined as HTMLElement | undefined }
  const light = { x: -1e5, y: -1e5, near: 0, ready: false }
  const wave = { x: 0, y: 0, t: -1, duration: 1.1, reach: 800 }
  const states = new WeakMap<HTMLElement, Light>()
  let boxes = new Map<HTMLElement, DOMRect>()
  let around = root.getBoundingClientRect()
  let [stale, visible, raf, last, timer] = [true, true, 0, 0, 0]

  const measure = () => {
    stale = false
    around = root.getBoundingClientRect()
    boxes = new Map(cards().map((card) => [card, card.parentElement!.getBoundingClientRect()]))
    const ratio = Math.min(devicePixelRatio || 1, 2)
    for (const [card, box] of boxes) {
      const canvas = card.querySelector('canvas')
      const [wide, high] = [Math.max(1, Math.round(box.width * ratio)), Math.max(1, Math.round(box.height * ratio))]
      if (canvas && (canvas.width !== wide || canvas.height !== high)) Object.assign(canvas, { width: wide, height: high })
    }
  }
  const drawSparks = (canvas: HTMLCanvasElement, box: DOMRect, state: Light, x: number, y: number, dt: number, now: number) => {
    const pen = canvas.getContext('2d')
    if (!pen) return
    const ratio = canvas.width / Math.max(1, box.width)
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, box.width, box.height)
    state.sparks ??= Array.from({ length: sparksEach }, () => ({
      x: Math.random() * box.width, y: Math.random() * box.height, vx: (Math.random() - 0.5) * 6, vy: -4 - Math.random() * 10,
      size: 0.7 + Math.random() * 1.2, phase: Math.random() * 7, rate: 1.2 + Math.random() * 2.4,
    }))
    for (const s of state.sparks) {
      s.x += s.vx * dt
      s.y += s.vy * dt
      if (s.y < -4) [s.x, s.y] = [Math.random() * box.width, box.height + 4]
      const far = Math.hypot(s.x - x, s.y - y) / (reach * 0.75)
      const alpha = far < 1 ? state.stars * (1 - far * far * (3 - 2 * far)) * (0.55 + 0.45 * Math.sin(now * 0.001 * s.rate + s.phase)) : 0
      if (alpha < 0.01) continue
      pen.fillStyle = `rgba(243, 179, 62, ${alpha.toFixed(3)})`
      pen.beginPath()
      pen.arc(s.x, s.y, s.size, 0, 7)
      pen.fill()
    }
  }
  const startWave = (x: number, y: number, duration: number) => {
    if (!moves) return
    const [w, h] = [Math.max(x - around.left, around.right - x), Math.max(y - around.top, around.bottom - y)]
    Object.assign(wave, { x, y, duration, t: 0, reach: Math.min(1600, Math.hypot(w, h)) + 140 })
  }

  const frame = (now: number) => {
    raf = 0
    const dt = Math.min(0.05, (now - last) / 1000 || 0)
    last = now
    if (stale) measure()
    let busy = false
    const ease = (from: number, to: number, seconds: number) => {
      const next = from + (to - from) * (1 - Math.exp(-dt / seconds))
      if (Math.abs(to - next) < 0.002) return to
      busy = true
      return next
    }
    const margin = reach / 2
    const near = pointer.inside && pointer.x > around.left - margin && pointer.x < around.right + margin && pointer.y > around.top - margin && pointer.y < around.bottom + margin
    if (!light.ready && near) Object.assign(light, { x: pointer.x, y: pointer.y, ready: true })
    const follow = 1 - Math.exp(-dt / 0.05)
    light.x += (pointer.x - light.x) * follow
    light.y += (pointer.y - light.y) * follow
    light.near = ease(light.near, near ? 1 : 0, near ? 0.12 : 0.4)
    if (near && Math.abs(pointer.x - light.x) + Math.abs(pointer.y - light.y) > 0.3) busy = true
    let [ring, bright] = [0, 0]
    if (wave.t >= 0) {
      wave.t += dt
      const done = Math.min(1, wave.t / wave.duration)
      ring = wave.reach * (1 - (1 - done) ** 2.2)
      bright = (1 - done) ** 1.3
      if (done >= 1) wave.t = -1
      busy = true
    }
    for (const [card, box] of boxes) {
      const state = states.get(card) ?? { hot: 0, press: 1, pressing: 0, stars: 0 }
      states.set(card, state)
      const [x, y] = [light.x - box.left, light.y - box.top]
      const inside = pointer.inside && pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
      state.hot = ease(state.hot, inside ? 1 : 0, inside ? 0.14 : 0.32)
      const to = pointer.down === card && moves ? 0.985 : 1
      const steps = Math.max(1, Math.ceil(dt * 240))
      for (let i = 0; i < steps; i++) {
        state.pressing += ((420 * (to - state.press) - 28 * state.pressing) * dt) / steps
        state.press += (state.pressing * dt) / steps
      }
      if (Math.abs(to - state.press) < 0.0002 && Math.abs(state.pressing) < 0.001) [state.press, state.pressing] = [to, 0]
      else busy = true
      const write = (name: string, value: string) => card.style.setProperty(name, value)
      write('--mb-x', `${x.toFixed(1)}px`)
      write('--mb-y', `${y.toFixed(1)}px`)
      write('--mb-near', light.near.toFixed(3))
      write('--mb-hot', state.hot.toFixed(3))
      // Nothing at all while at rest, so that text stays sharp
      card.style.transform = state.press === 1 ? '' : `scale(${state.press.toFixed(4)})`
      write('--mb-wx', `${(wave.x - box.left).toFixed(1)}px`)
      write('--mb-wy', `${(wave.y - box.top).toFixed(1)}px`)
      write('--mb-wr', `${ring.toFixed(1)}px`)
      write('--mb-wa', bright.toFixed(3))
      const canvas = card.querySelector('canvas')
      if (!canvas || !moves) continue
      state.stars = ease(state.stars, inside ? 1 : 0, inside ? 0.3 : 0.5)
      if (state.stars || state.drawn) drawSparks(canvas, box, state, x, y, dt, now)
      state.drawn = state.stars > 0
      if (state.drawn) busy = true
    }
    if (busy && visible) raf = requestAnimationFrame(frame)
  }
  const wake = () => {
    if (raf || !visible) return
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  const stop = new AbortController()
  const passive = { passive: true, signal: stop.signal }
  const at = (e: PointerEvent) => {
    Object.assign(pointer, { x: e.clientX, y: e.clientY, inside: true })
    wake()
  }
  const release = () => {
    pointer.down = undefined
    wake()
  }
  addEventListener('pointermove', at, passive)
  addEventListener('pointerup', release, passive)
  addEventListener('pointercancel', release, passive)
  document.addEventListener('pointerout', (e) => {
    if (e.relatedTarget) return
    pointer.inside = false
    release()
  }, passive)
  root.addEventListener('pointerdown', (e) => {
    pointer.down = (e.target as Element).closest<HTMLElement>('.magic-bento__card') ?? undefined
    at(e)
  }, passive)
  root.addEventListener('click', (e) => {
    if (!e.detail) return
    if (stale) measure()
    startWave(e.clientX, e.clientY, 1.1)
    wake()
  }, passive)
  const moved = () => {
    stale = true
    wake()
  }
  addEventListener('scroll', moved, { ...passive, capture: true })
  addEventListener('resize', moved, passive)
  const resized = new ResizeObserver(moved)
  resized.observe(root)

  // The cards come in one after another, the first time each is scrolled to
  if (moves) root.dataset.intro = ''
  const come = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach(({ target }, i) => {
      const cell = target as HTMLElement
      cell.style.setProperty('--mb-delay', `${i * stagger}ms`)
      cell.dataset.state = 'in'
      come.unobserve(cell)
    })
  })
  const seen = new IntersectionObserver((entries) => {
    const now = entries.at(-1)!.isIntersecting
    if (now && !visible) stale = true
    visible = now
    wake()
  })
  seen.observe(root)
  if (moves)
    timer = window.setTimeout(() => {
      if (stale) measure()
      startWave(around.left, around.top, 1.7)
      wake()
    }, 260)

  return {
    sync: () => {
      for (const cell of root.children) if (!(cell as HTMLElement).dataset.state) come.observe(cell)
      moved()
    },
    stop: () => {
      stop.abort()
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      for (const watcher of [resized, come, seen]) watcher.disconnect()
    },
  }
}

/** Cards of different sizes in one grid, which becomes two columns and then one on narrow screens. */
export default function MagicBento({ items, columns = 4, className = '' }: { items: BentoItem[]; columns?: number; className?: string }) {
  const root = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof startEngine>>(null)
  const [across, setAcross] = useState(columns)

  useLayoutEffect(() => {
    const fit = () => {
      const cell = (count: number) => (root.current!.clientWidth - 12 * (count - 1)) / count
      setAcross(cell(columns) >= least ? columns : cell(2) >= leastPair ? 2 : 1)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(root.current!)
    return () => watch.disconnect()
  }, [columns])
  useLayoutEffect(() => {
    const started = startEngine(root.current!)
    engine.current = started
    return started.stop
  }, [])
  // Cards may be new or of another size after any render
  useLayoutEffect(() => engine.current?.sync())

  return (
    <div ref={root} className={`magic-bento ${className}`} style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
      {items.map(({ id, content, span = 1, narrow = Math.min(2, span), rows = 1, dark }) => {
        const wide = clamp(across === columns ? span : narrow, 1, across)
        const place: CSSProperties = { gridColumn: `span ${wide}`, gridRow: across === columns ? `span ${rows}` : undefined }
        return (
          <div key={id} className="magic-bento__cell" style={place}>
            <div className="magic-bento__card" data-dark={dark ? '' : undefined}>
              <span aria-hidden className="magic-bento__light" />
              {dark && <canvas aria-hidden className="magic-bento__stars" />}
              <div className="magic-bento__content">{content}</div>
              <span aria-hidden className="magic-bento__border" />
            </div>
          </div>
        )
      })}
    </div>
  )
}
