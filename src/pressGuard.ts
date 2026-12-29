// A double-click, or a second tap, is meant for the button that stood there at the first press. If the page changed in
// between (a save, a form made new, a row gone from a list), the second press would land on something nobody chose:
// a payment of the whole balance, the next refund in the list, "Mark clean" where "Start cleaning" stood.
// Such a press is dropped. It costs a deliberate second press at the same spot one second at most.

/** The double-click time of Windows, in milliseconds. */
const GAP = 500
/**
 * How long a changed page must have been on the screen before a press at the same spot counts, in milliseconds. A second
 * press can come later than a double-click: the page seems slow, so it is pressed again just as it changes. Nobody can
 * have read what stands there now and chosen it in less than this.
 */
const READ = 1000
/** How far apart, in pixels, two presses can be and still be one double-click. */
const NEAR = 40

export type Press = { at: number; x: number; y: number; target: unknown; byKey: boolean }

/**
 * True when `next` should be dropped. `shownAt` is when the page last showed a save: Infinity while one is saved but
 * not on the screen yet, so a press made at the old page is dropped too.
 */
export function isStray(last: Press | null, next: Press, shownAt: number): boolean {
  const shownFor = next.at - shownAt
  // Enter or Space has no place on the screen, so only a save tells that the page has changed
  if (next.byKey) return shownFor < GAP
  if (!last || Math.hypot(next.x - last.x, next.y - last.y) > NEAR) return false
  return shownFor < READ || (next.at - last.at < GAP && next.target !== last.target)
}

let last: Press | null = null
let shownAt = -Infinity
let saves = 0

/** Told by data.ts each time records have been saved, just before the page is drawn again. */
export function noteSaved() {
  if (typeof requestAnimationFrame !== 'function') return
  const save = ++saves
  shownAt = Infinity
  const shown = () => {
    // A later save has its own drawing to wait for
    if (save === saves && shownAt === Infinity) shownAt = performance.now()
  }
  // After the next frame, which has the change in it. A page in the background draws none, so not for ever
  requestAnimationFrame(() => setTimeout(shown))
  setTimeout(shown, 3000)
}

/** Call once, before the app is drawn. Only real presses count: one made by code is never a double-click. */
export function guardPresses(page: Document) {
  page.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return
      // A press on a label is passed on by the browser to its box, as a second press: both count as the box
      const label = e.target instanceof Element ? e.target.closest('label') : null
      // When the button was pressed, not when the page got round to it: on a slow computer a save and the drawing
      // after it can take longer than a double-click, and the second press was still made at the old page
      const press: Press = { at: e.timeStamp || performance.now(), x: e.clientX, y: e.clientY, target: label?.control ?? e.target, byKey: e.detail === 0 }
      const stray = isStray(last, press, shownAt)
      if (!press.byKey) last = press
      if (!stray) return
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )
}
