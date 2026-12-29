// A double-click, or a second tap, is meant for the button that stood there at the first press. If the page changed in
// between (a save, a form made new, a row gone from a list), the second press would land on something nobody chose:
// a payment of the whole balance, the next refund in the list, "Mark clean" where "Start cleaning" stood.
// Such a press is dropped. It costs a deliberate second press half a second at most.

/** The double-click time of Windows, in milliseconds. */
const GAP = 500
/** How far apart, in pixels, two presses can be and still be one double-click. */
const NEAR = 40

export type Press = { at: number; x: number; y: number; target: unknown; byKey: boolean }

/** True when `next` should be dropped. `savedAt` is when records were last saved. */
export function isStray(last: Press | null, next: Press, savedAt: number): boolean {
  const justSaved = next.at - savedAt < GAP
  // Enter or Space has no place on the screen, so only a save tells that the page has changed
  if (next.byKey) return justSaved
  if (!last || next.at - last.at >= GAP) return false
  if (Math.hypot(next.x - last.x, next.y - last.y) > NEAR) return false
  return justSaved || next.target !== last.target
}

let last: Press | null = null
let savedAt = -Infinity

/** Told by data.ts each time records have been saved. */
export function noteSaved() {
  savedAt = performance.now()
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
      const stray = isStray(last, press, savedAt)
      if (!press.byKey) last = press
      if (!stray) return
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )
}
