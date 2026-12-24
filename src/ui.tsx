// Shared look for every screen: buttons, fields, cards, labels and pop-ups.
// Buttons and fields are at least 44 px high so they work on a phone.

import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'
import type { RoomState } from './rules.ts'

const buttonStyles = {
  primary: 'bg-secondary font-semibold text-primary-dark hover:bg-secondary-dark',
  secondary: 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-100',
  danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
}

export function Button({
  look = 'secondary',
  className = '',
  ...rest
}: ComponentProps<'button'> & { look?: keyof typeof buttonStyles }) {
  return (
    <button
      type="button"
      className={`min-h-11 rounded-lg px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-transparent disabled:bg-stone-200 disabled:text-stone-500 ${buttonStyles[look]} ${className}`}
      {...rest}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-sm text-stone-600">{label}</span>
      {children}
    </label>
  )
}

const control =
  'min-h-11 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 text-base text-stone-900 focus-visible:outline-2 focus-visible:outline-primary'

export const Input = (props: ComponentProps<'input'>) => <input className={control} {...props} />

export function Select({ options, ...rest }: ComponentProps<'select'> & { options: readonly string[] }) {
  return (
    <select className={control} {...rest}>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  )
}

export function Card({ title, aside, children }: { title?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white shadow-box p-4">
      {title && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="font-semibold text-primary">{title}</h2>
          {aside && <span className="text-sm text-stone-600">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Below a list shown with `usePages`. Nothing when it all fits on one page. */
export function PageButtons({ label, page, pages, turn }: { label: string; page: number; pages: number; turn: (to: number) => void }) {
  if (pages === 1) return null
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3 whitespace-nowrap">
      <Button disabled={page === 0} onClick={() => turn(page - 1)}>
        Previous
      </Button>
      <span className="text-center text-sm text-stone-600">
        Page {page + 1} of {pages}
      </span>
      <Button look="primary" disabled={page === pages - 1} onClick={() => turn(page + 1)}>
        Next page
      </Button>
    </nav>
  )
}

export function Page(props: { title: string; aside?: ReactNode; wide?: boolean; children: ReactNode }) {
  const { title, aside, wide, children } = props
  return (
    <div className={`mx-auto space-y-4 p-4 text-stone-800 ${wide ? 'max-w-7xl' : 'max-w-6xl'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="border-l-4 border-secondary pl-3 text-2xl font-bold text-primary-dark">{title}</h1>
        {aside}
      </div>
      {children}
    </div>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
      {children}
    </p>
  )
}

const tones = {
  green: 'bg-emerald-100 text-emerald-900',
  blue: 'bg-sky-100 text-sky-900',
  amber: 'bg-amber-100 text-amber-900',
  grey: 'bg-stone-200 text-stone-800',
}

export function Label({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${tones[tone]}`}>{children}</span>
}

const roomTones = { Clean: 'green', Occupied: 'blue', Dirty: 'amber', 'Out of order': 'grey' } as const

export const RoomLabel = ({ state }: { state: RoomState }) => <Label tone={roomTones[state]}>{state}</Label>

export function OwnerOnly({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Card>Only the owner can open this screen.</Card>
    </Page>
  )
}

/** The browser's own pop-up. Escape and Cancel both call onClose. */
export function Popup({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // Closing a file picker inside the pop-up also sends "cancel" here
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl p-5 text-stone-800 backdrop:bg-stone-900/40"
    >
      <h2 className="mb-4 text-lg font-semibold text-primary">{title}</h2>
      {children}
    </dialog>
  )
}

export function PopupButtons({ onClose, children }: { onClose: () => void; children: string }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button onClick={onClose}>Cancel</Button>
      <Button look="primary" type="submit">
        {children}
      </Button>
    </div>
  )
}
