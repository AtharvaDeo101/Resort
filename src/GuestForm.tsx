// What the resort keeps about a guest. The same boxes are used for a new guest and for correcting a saved one.

import { useState } from 'react'
import { saveGuest } from './guests.ts'
import { useAction } from './screens/props.ts'
import type { Data, Guest } from './types.ts'
import { Button, ErrorNote, Field, Input } from './ui.tsx'

export type GuestText = { name: string; email: string; address: string; gstin: string; notes: string }

const area = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900'

export function GuestFields({ value, onChange }: { value: GuestText; onChange: (next: Partial<GuestText>) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Full name *">
        <Input autoComplete="off" value={value.name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <Field label="Email">
        <Input type="email" autoComplete="off" value={value.email} onChange={(e) => onChange({ email: e.target.value })} />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Address">
          <Input autoComplete="off" value={value.address} onChange={(e) => onChange({ address: e.target.value })} />
        </Field>
      </div>
      <Field label="GSTIN, for a business guest">
        <Input
          autoComplete="off"
          autoCapitalize="characters"
          value={value.gstin}
          onChange={(e) => onChange({ gstin: e.target.value })}
        />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Notes, such as food or room preferences">
          <textarea rows={2} className={area} value={value.notes} onChange={(e) => onChange({ notes: e.target.value })} />
        </Field>
      </div>
    </div>
  )
}

type Props = {
  data: Data
  save: (next: Data) => Promise<boolean>
  guest: Guest
  onSaved?: (mobile: string) => void
  onCancel?: () => void
}

/** Not a <form>, because New booking shows it inside its own form. Enter still saves. */
export function EditGuest({ data, save, guest, onSaved, onCancel }: Props) {
  const action = useAction(save)
  const start = {
    mobile: guest.mobile,
    name: guest.name,
    email: guest.email ?? '',
    address: guest.address ?? '',
    gstin: guest.gstin ?? '',
    notes: guest.notes,
  }
  const [text, setText] = useState(start)
  const changed = JSON.stringify(text) !== JSON.stringify(start)
  const submit = async () => {
    const result = saveGuest(data, guest.id, text)
    if (!(await action.run(result))) return
    // Show what was saved, which may be written differently from what was typed: '+91 55500 00101' is kept as 5550000101
    const saved = result.ok ? result.data.guests.find((g) => g.id === guest.id) : undefined
    if (saved) setText({ mobile: saved.mobile, name: saved.name, email: saved.email ?? '', address: saved.address ?? '', gstin: saved.gstin ?? '', notes: saved.notes })
    onSaved?.(saved?.mobile ?? text.mobile)
  }
  return (
    <div
      role="group"
      aria-label={`Details of ${guest.name}`}
      className="space-y-3"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        if (changed) submit()
      }}
    >
      <Field label="Mobile *">
        <Input type="tel" autoComplete="off" value={text.mobile} onChange={(e) => setText({ ...text, mobile: e.target.value })} />
      </Field>
      <GuestFields value={text} onChange={(next) => setText({ ...text, ...next })} />
      <ErrorNote>{action.error}</ErrorNote>
      <div className="flex gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button look="primary" className="flex-1" disabled={!changed} onClick={submit}>
          Save guest
        </Button>
      </div>
    </div>
  )
}
