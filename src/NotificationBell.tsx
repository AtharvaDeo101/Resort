import { BedDouble, Bell, CircleAlert, IndianRupee, LogIn, LogOut, type LucideIcon, PencilLine, RotateCcw, Wallet } from 'lucide-react'
import { useState } from 'react'
import NotificationStack from '@/components/kokonutui/notification-stack.tsx'
import { useHoverOpen } from './hoverOpen.ts'
import { type Notice, todayNotices } from './notices.ts'
import type { Data, Role } from './types.ts'

const icons: Record<Notice['kind'], [LucideIcon, string]> = {
  arrivals: [LogIn, 'bg-primary text-white'],
  rooms: [CircleAlert, 'bg-secondary text-primary-dark'],
  departures: [LogOut, 'bg-primary-dark text-white'],
  dues: [IndianRupee, 'bg-red-700 text-white'],
  refunds: [RotateCcw, 'bg-secondary text-primary-dark'],
  corrections: [PencilLine, 'bg-secondary text-primary-dark'],
  occupied: [BedDouble, 'bg-sky-700 text-white'],
  money: [Wallet, 'bg-emerald-700 text-white'],
}

export default function NotificationBell({ data, role }: { data: Data; role: Role }) {
  const { open, close, boxProps, buttonProps } = useHoverOpen()
  // Forgotten on refresh. The words are part of the id, so a notice comes back when its numbers change.
  const [dismissed, setDismissed] = useState<string[]>([])

  const all = todayNotices(data, role).map((n) => ({ ...n, id: `${n.kind}: ${n.title}. ${n.body}` }))
  const notices = all.filter((n) => !dismissed.includes(n.id))

  return (
    <div {...boxProps} className="shrink-0 md:relative md:order-last">
      <button
        {...buttonProps}
        type="button"
        aria-label={`Notifications, ${notices.length}`}
        className="relative grid size-11 cursor-pointer place-items-center rounded-full bg-white text-stone-700 hover:bg-stone-100 focus-visible:outline-white"
      >
        <Bell aria-hidden className="size-5" />
        {notices.length > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1 text-xs font-bold text-primary-dark tabular-nums">
            {notices.length}
          </span>
        )}
      </button>
      {open && (
        <div
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-[calc(100dvh-10rem)] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200 bg-stone-50 p-4 text-stone-900 shadow-2xl shadow-black/30 md:right-0 md:left-auto md:w-96"
          onClick={(e) => {
            if (!e.defaultPrevented && (e.target as Element).closest('a')) close()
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
                app: 'Home',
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
