// Shared look for every screen: buttons, fields, cards, labels and pop-ups.
// Buttons and fields are at least 44 px high so they work on a phone.

import { type ChangeEvent, type ComponentProps, type ReactNode, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { BesideTitle } from './besideTitle.ts'
import type { Look } from './property.ts'
import { lookStyle } from './roomLook.ts'
import { parseRupees, type RoomState, type RoomStatus, rupeesInWords, withCommas } from './rules.ts'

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

type MoneyInputProps = Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: string; onChange: (value: string) => void }

/** For every amount: puts in the commas while typing, and says the amount in words below. `onChange` gives it without commas. */
export function MoneyInput({ value, onChange, ...rest }: MoneyInputProps) {
  const input = useRef<HTMLInputElement>(null)
  const words = useId()
  // How much of the amount, commas aside, is before the cursor. A new object each time, so it is always put back.
  const [cursor, setCursor] = useState<{ after: number }>()
  const shown = withCommas(value)
  const amount = parseRupees(shown)
  const [leftOut, setLeftOut] = useState(false)

  useLayoutEffect(() => {
    if (!cursor || !input.current) return
    const { value: text } = input.current
    let at = 0
    for (let left = cursor.after; left > 0 && at < text.length; at++) if (text[at] !== ',') left--
    input.current.setSelectionRange(at, at)
  }, [cursor])

  const type = (e: ChangeEvent<HTMLInputElement>) => {
    const plain = (text: string) => text.replace(/[^\d.]/g, '')
    const { value: text, selectionStart } = e.target
    // What was put in, between the parts of the box that stayed as they were
    let head = 0
    while (head < shown.length && head < text.length && shown[head] === text[head]) head++
    let tail = 0
    while (tail < shown.length - head && tail < text.length - head && shown[shown.length - 1 - tail] === text[text.length - 1 - tail]) tail++
    const put = text.slice(head, text.length - tail)
    // More than one letter at once is a paste, a drop or a suggestion filled in, and could hold anything. Dropping what
    // is not a digit would turn '-500' into 500 and '1e5' into 15, so it goes in only when all of it is a plain amount.
    if (put.length > 1) {
      const amount = put.trim().replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/\s*\/-$/, '').replace(/[,\s]/g, '')
      const whole = (shown.slice(0, head) + amount + shown.slice(shown.length - tail)).replaceAll(',', '')
      const fits = /^\d{1,9}(\.\d{1,2})?$/.test(amount) && /^\d{1,9}(\.\d{0,2})?$/.test(whole)
      setLeftOut(!fits)
      // Put back by hand: nothing changed for React to draw again
      if (!fits) return void (e.target.value = shown)
      onChange(withCommas(whole).replaceAll(',', ''))
      return setCursor({ after: plain(shown.slice(0, head) + amount).length })
    }
    const at = selectionStart ?? text.length
    let [before, after] = [plain(text.slice(0, at)), plain(text.slice(at))]
    // Only a comma was deleted, so the digit beside it goes instead
    if (before + after === plain(shown) && text.length < shown.length) {
      if ((e.nativeEvent as InputEvent).inputType === 'deleteContentForward') after = after.slice(1)
      else before = before.slice(0, -1)
    }
    const next = withCommas(before + after).replaceAll(',', '')
    setLeftOut(false)
    onChange(next)
    // Zeros dropped from the front move it back
    setCursor({ after: Math.max(0, before.length - Math.max(0, before.length + after.length - next.length)) })
  }

  return (
    <>
      <input ref={input} className={control} inputMode="decimal" autoComplete="off" aria-describedby={words} {...rest} value={shown} onChange={type} />
      {/* Hidden from the box's name, and read out as its description */}
      <span id={words} aria-hidden className="mt-1 block text-sm font-medium text-red-700 empty:hidden">
        {leftOut ? 'What you pasted is not a plain amount, so it was left out. Type the amount.' : amount !== null && rupeesInWords(amount)}
      </span>
    </>
  )
}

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
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          <h1 className="border-l-4 border-secondary pl-3 text-2xl font-bold text-primary-dark">{title}</h1>
          {aside}
        </div>
        {useContext(BesideTitle)}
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
  violet: 'bg-violet-100 text-violet-900',
  teal: 'bg-cyan-100 text-cyan-900',
  red: 'bg-red-100 text-red-900',
}

export function Label({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${tones[tone]}`}>{children}</span>
}

const roomTones = {
  Clean: 'green',
  Available: 'green',
  Booked: 'violet',
  Occupied: 'blue',
  Dirty: 'amber',
  Cleaning: 'teal',
  'Out of order': 'grey',
} as const

/** The same colour for a status on every screen. */
export const RoomLabel = ({ state }: { state: RoomState | RoomStatus }) => <Label tone={roomTones[state]}>{state}</Label>

/** A room's status in the 3D and floor views. */
export function LookLabel({ look }: { look: Look }) {
  const { colour, ink, Icon } = lookStyle[look]
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-semibold whitespace-nowrap" style={{ background: colour, color: ink }}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {look}
    </span>
  )
}

/** A room's specifications, e.g. Pool View. Nothing when it has none. */
export function Specs({ names }: { names: string[] }) {
  if (!names.length) return null
  return (
    <ul aria-label="Specifications" className="flex flex-wrap gap-1">
      {names.map((name) => (
        <li key={name} className="rounded border border-stone-300 bg-white px-1.5 text-xs leading-5 text-stone-700">
          {name}
        </li>
      ))}
    </ul>
  )
}

export function OwnerOnly({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Card>Only the owner can open this screen.</Card>
    </Page>
  )
}

/** The browser's own pop-up. Escape and Cancel both call onClose. */
export function Popup(props: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const { title, wide, onClose, children } = props
  const ref = useRef<HTMLDialogElement>(null)
  // A layout effect, so the pop-up is closed while it is still on the page and the focus can go back
  useLayoutEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      // Back to the button that opened it, so the keyboard carries on from there and not from the top of the page
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={(e) => {
        // A second Escape straight after one that was turned into a question is not offered to the page: the browser
        // closes the pop-up itself. Open it again, so what is on the screen and what the app thinks stay the same.
        const dialog = e.currentTarget
        if (e.target !== dialog || !dialog.isConnected || dialog.open) return
        dialog.showModal()
        onClose()
      }}
      onCancel={(e) => {
        // Closing a file picker inside the pop-up also sends "cancel" here
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      className={`m-auto rounded-xl p-5 text-stone-800 backdrop:bg-stone-900/40 ${wide ? 'w-[min(44rem,calc(100vw-2rem))]' : 'w-[min(26rem,calc(100vw-2rem))]'}`}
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
