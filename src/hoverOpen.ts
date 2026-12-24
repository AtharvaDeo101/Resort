import { type FocusEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'

/** A button with a panel that opens while the mouse is over it. A click or tap keeps it open until the next one. */
export function useHoverOpen() {
  const [open, setOpen] = useState<'no' | 'hover' | 'kept'>('no')
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const leaving = useRef(0)

  useEffect(() => {
    if (open === 'no') return
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen('no')
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (box.current?.contains(document.activeElement)) button.current?.focus()
      setOpen('no')
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  useEffect(() => () => clearTimeout(leaving.current), [])

  return {
    open: open !== 'no',
    close: () => setOpen('no'),
    boxProps: {
      ref: box,
      onPointerEnter: (e: ReactPointerEvent) => {
        if (e.pointerType !== 'mouse') return
        clearTimeout(leaving.current)
        setOpen((now) => (now === 'no' ? 'hover' : now))
      },
      onPointerLeave: (e: ReactPointerEvent) => {
        if (e.pointerType !== 'mouse') return
        // Time to cross the gap between the button and the panel
        leaving.current = window.setTimeout(() => setOpen((now) => (now === 'hover' ? 'no' : now)), 250)
      },
      onBlur: (e: FocusEvent) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen('no')
      },
    },
    buttonProps: {
      ref: button,
      'aria-expanded': open !== 'no',
      onClick: () => setOpen(open === 'kept' ? 'no' : 'kept'),
    },
  }
}
