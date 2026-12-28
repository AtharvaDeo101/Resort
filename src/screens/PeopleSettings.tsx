import { type FormEvent, useEffect, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { listPeople, type Person, savePerson } from '../cloud.ts'
import { Button, Card, ErrorNote, Field, Input, Label, Popup, PopupButtons, Select } from '../ui.tsx'

const messageOf = (problem: unknown) => (problem instanceof Error ? problem.message : 'Something went wrong. Try again')

/** Who can sign in, and as what. Only with a shared database, which checks all of this again itself. */
export default function PeopleSettings() {
  const [people, setPeople] = useState<Person[]>()
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Person>()
  const load = () =>
    listPeople().then(
      (list) => (setPeople(list), setError('')),
      (problem) => setError(messageOf(problem)),
    )
  useEffect(() => {
    load()
  }, [])
  return (
    <Card title="People who can sign in">
      <ErrorNote>{error}</ErrorNote>
      {!people && !error && <p role="status">Loading…</p>}
      <AnimatedList>
        {people?.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-52">
              <p className="font-medium">{p.name ?? 'New login'}</p>
              <p className="text-sm wrap-anywhere text-stone-600">{p.email}</p>
            </div>
            <Label tone={p.active ? 'green' : 'grey'}>{p.active ? p.role : p.role ? 'Access stopped' : 'No access yet'}</Label>
            <Button aria-label={`${p.role ? 'Change' : 'Give access to'} ${p.name ?? p.email}`} onClick={() => setOpen(p)}>
              {p.role ? 'Change' : 'Give access'}
            </Button>
          </li>
        ))}
      </AnimatedList>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={load}>Refresh</Button>
        <p className="min-w-0 flex-1 basis-64 text-sm text-stone-600">
          New logins are made in Supabase, under Authentication, Users. They then show here, and see nothing until you give access.
        </p>
      </div>
      {open && (
        <PersonPopup
          person={open}
          onClose={() => setOpen(undefined)}
          onSaved={(list) => {
            setPeople(list)
            setOpen(undefined)
          }}
        />
      )}
    </Card>
  )
}

function PersonPopup({ person, onSaved, onClose }: { person: Person; onSaved: (list: Person[]) => void; onClose: () => void }) {
  const [name, setName] = useState(person.name ?? '')
  const [role, setRole] = useState<string>(person.role ?? 'Receptionist')
  const [active, setActive] = useState(person.active || !person.role)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      onSaved(await savePerson({ id: person.id, name, role, active }))
    } catch (problem) {
      setError(messageOf(problem))
      setBusy(false)
    }
  }
  return (
    <Popup title={person.email} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name, as shown in the activity list">
          <Input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Role">
          <Select options={['Receptionist', 'Owner']} value={role} onChange={(e) => setRole(e.target.value)} />
        </Field>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 accent-primary" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Can open the records
        </label>
        <ErrorNote>{error}</ErrorNote>
        <PopupButtons onClose={onClose}>Save</PopupButtons>
      </form>
    </Popup>
  )
}
