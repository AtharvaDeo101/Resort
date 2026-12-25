import { type FormEvent, useState } from 'react'
import { attendanceToday, can, markAttendance, presentCount, saveStaff } from '../rules.ts'
import type { Staff as Person } from '../types.ts'
import { Button, ErrorNote, Field, Input, Label, OwnerOnly, Page, Popup, PopupButtons, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const shifts: Person['shift'][] = ['Morning', 'Evening', 'Night']
const blank: Person = { id: '', name: '', role: '', mobile: '', shift: 'Morning', active: true }

export default function Staff(props: ScreenProps) {
  const { data, role, save } = props
  const action = useAction(save)
  const [editing, setEditing] = useState<Person | null>(null)
  if (!can(role, 'staff')) return <OwnerOnly title="Staff" />

  const { present, active } = presentCount(data)
  const people = data.staff.toSorted((a, b) => Number(b.active) - Number(a.active))
  const mark = (person: Person, here: boolean) => {
    const marked = attendanceToday(data, person.id)?.present === here
    return (
      <Button
        look={marked ? 'primary' : 'secondary'}
        aria-pressed={marked}
        onClick={() => action.run(markAttendance(data, person.id, here, role))}
      >
        {here ? 'Present' : 'Absent'}
      </Button>
    )
  }

  return (
    <Page
      title="Staff"
      aside={
        <Button look="primary" onClick={() => setEditing(blank)}>
          Add person
        </Button>
      }
    >
      <p>
        <span className="font-semibold text-stone-900">
          {present} of {active}
        </span>{' '}
        present today
      </p>
      <ErrorNote>{action.error}</ErrorNote>
      <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white shadow-box px-4">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-48 flex-1">
              <h2 className="font-medium text-stone-900">
                {p.name} {!p.active && <Label tone="grey">Not active</Label>}
              </h2>
              <p className="text-sm text-stone-600">
                {p.role}, {p.shift.toLowerCase()} shift, {p.mobile}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {p.active && mark(p, true)}
              {p.active && mark(p, false)}
              <Button onClick={() => setEditing(p)}>Edit</Button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <PersonPopup {...props} person={editing} onClose={() => setEditing(null)} />}
    </Page>
  )
}

function PersonPopup({ data, role, save, person, onClose }: ScreenProps & { person: Person; onClose: () => void }) {
  const action = useAction(save)
  const [form, setForm] = useState(person)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(saveStaff(data, form, role))) onClose()
  }
  return (
    <Popup title={person.id ? `Edit ${person.name}` : 'Add a person'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Role">
          <Input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
        </Field>
        <Field label="Mobile">
          <Input inputMode="tel" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
        </Field>
        <Field label="Shift">
          <Select
            options={shifts}
            value={form.shift}
            onChange={(e) => setForm({ ...form, shift: e.target.value as Person['shift'] })}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={form.active}
            onChange={(e) => setForm({ ...form, active: e.target.checked })}
          />
          Works here now
        </label>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Save</PopupButtons>
      </form>
    </Popup>
  )
}
