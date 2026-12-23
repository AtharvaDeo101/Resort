import { BedDouble, Bell, CircleAlert, IndianRupee, LogIn, LogOut, type LucideIcon, RotateCcw, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import NotificationStack from '@/components/kokonutui/notification-stack.tsx'
import { type Notice, todayNotices } from './notices.ts'
import type { Data, Role } from './types.ts'

const icons: Record<Notice['kind'], [LucideIcon, string]> = {
  arrivals: [LogIn, 'bg-primary text-white'],
  rooms: [CircleAlert, 'bg-secondary text-primary-dark'],
  departures: [LogOut, 'bg-primary-dark text-white'],
  dues: [IndianRupee, 'bg-red-700 text-white'],
  refunds: [RotateCcw, 'bg-secondary text-primary-dark'],
  occupied: [BedDouble, 'bg-sky-700 text-white'],
  money: [Wallet, 'bg-emerald-700 text-white'],
}

/** Opens while the mouse is over it. A click or tap keeps it open until the next one. */
export default function NotificationBell({ data, role }: { data: Data; role: Role }) {
  const [open, setOpen] = useState<'no' | 'hover' | 'kept'>('no')
  // Forgotten on refresh. The words are part of the id, so a notice comes back when its numbers change.
  const [dismissed, setDismissed] = useState<string[]>([])
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const leaving = useRef(0)

  const all = todayNotices(data, role).map((n) => ({ ...n, id: `${n.kind}: ${n.title}. ${n.body}` }))
  const notices = all.filter((n) => !dismissed.includes(n.id))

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

  return (
    <div
      ref={box}
      className="shrink-0 md:relative md:order-last"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return
        clearTimeout(leaving.current)
        setOpen((now) => (now === 'no' ? 'hover' : now))
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return
        // Time to cross the gap between the button and the panel
        leaving.current = window.setTimeout(() => setOpen((now) => (now === 'hover' ? 'no' : now)), 250)
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen('no')
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={`Notifications, ${notices.length}`}
        aria-expanded={open !== 'no'}
        className="relative grid size-11 cursor-pointer place-items-center rounded-full bg-white text-stone-700 hover:bg-stone-100 focus-visible:outline-white"
        onClick={() => setOpen(open === 'kept' ? 'no' : 'kept')}
      >
        <Bell aria-hidden className="size-5" />
        {notices.length > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1 text-xs font-bold text-primary-dark tabular-nums">
            {notices.length}
          </span>
        )}
      </button>
      {open !== 'no' && (
        <div
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-[calc(100dvh-10rem)] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200 bg-stone-50 p-4 text-stone-900 shadow-2xl shadow-black/30 md:right-0 md:left-auto md:w-96"
          onClick={(e) => {
            if (!e.defaultPrevented && (e.target as Element).closest('a')) setOpen('no')
          }}
        >
          <NotificationStack
            // It keeps its own copy of the list, so new numbers need a new one
            key={all.map((n) => n.id).join()}
            fanOut
            className="max-w-none"
            onDismiss={(id) => setDismissed((ids) => [...ids, id])}
            notifications={notices.map((n) => {
              const [Icon, colour] = icons[n.kind]
              return {
                id: n.id,
                app: 'Today',
                title: n.title,
                body: n.body,
                time: n.time,
                href: `#/${n.to}`,
                icon: (
                  <span className={`grid size-9 place-items-center rounded-lg ${colour}`}>
                    <Icon aria-hidden className="size-4" />
                  </span>
                ),
              }
            })}
          />
        </div>
      )}
    </div>
  )
}
