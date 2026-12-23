import { type FormEvent, useState } from 'react'
import { search } from '../data.ts'
import { guestHistory, saveGuest } from '../guests.ts'
import { billFor, money, roomTypeOf, shortDate } from '../rules.ts'
import type { Booking, Guest, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Label, Page } from '../ui.tsx'
import { useAction } from './props.ts'

export default function Guests(props: ScreenProps) {
  const guest = props.data.guests.find((g) => g.id === props.params.guest)
  return guest ? <GuestPage {...props} guest={guest} /> : <GuestList {...props} />
}

function GuestList({ data, go }: ScreenProps) {
  const [text, setText] = useState('')
  // The shared search needs two characters; until then show everyone.
  const found = text.trim().length < 2 ? data.guests : search(data, text).guests
  const guests = found.toSorted((a, b) => a.name.localeCompare(b.name))
  return (
    <Page title="Guests" aside={<span className="text-stone-600">{guests.length} shown</span>}>
      <Field label="Name or mobile">
        <Input type="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {guests.length === 0 && <Card>No guest found.</Card>}
      {/* Cards on a phone, one ruled list on a computer */}
      <ul className="grid gap-3 md:gap-0 md:divide-y md:divide-stone-200 md:rounded-xl md:border md:border-stone-200 md:bg-white">
        {guests.map((g) => {
          const { staying, upcoming, past } = guestHistory(data, g.id)
          return (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => go('guests', { guest: g.id })}
                className="grid min-h-14 w-full grid-cols-[1fr_auto] items-center gap-x-4 rounded-xl border border-stone-200 bg-white px-4 py-2 text-left hover:bg-stone-50 md:grid-cols-[2fr_1fr_1fr_2fr] md:border-0"
              >
                <span className="font-medium text-stone-900">{g.name}</span>
                <span className="text-stone-600 tabular-nums">{g.mobile}</span>
                <span className="text-sm text-stone-600">
                  {past.length} past {past.length === 1 ? 'stay' : 'stays'}
                </span>
                <span className="flex flex-wrap justify-end gap-1">
                  {staying.map((b) => (
                    <Label key={b.id} tone="blue">
                      Staying, {b.unitId}
                    </Label>
                  ))}
                  {upcoming[0] && <Label tone="green">Next {shortDate(upcoming[0].checkIn)}</Label>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </Page>
  )
}

function GuestPage({ data, go, save, guest }: ScreenProps & { guest: Guest }) {
  const { staying, upcoming, past, notStayed, spent } = guestHistory(data, guest.id)
  const groups: [string, Booking[]][] = [
    ['Staying now', staying],
    ['Upcoming', upcoming],
    ['Past stays', past],
    ['Cancelled or no-show', notStayed],
  ]
  return (
    <Page title={guest.name} aside={<Button onClick={() => go('guests')}>All guests</Button>}>
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-4">
          {groups.map(([title, bookings]) =>
            // Past stays always shows, so a first-time guest is not a blank page.
            bookings.length > 0 || title === 'Past stays' ? (
              <Card key={title} title={title} aside={bookings.length || undefined}>
                {bookings.length === 0 && <p>No past stays yet.</p>}
                <ul className="divide-y divide-stone-200">
                  {bookings.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        // A booking still to come is changed on the calendar; any other opens its bill.
                        onClick={() => go(b.status === 'Confirmed' ? 'calendar' : 'check-out', b.id)}
                        className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:bg-stone-50"
                      >
                        <span className="w-10 font-semibold">{b.unitId}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-stone-900">
                            {shortDate(b.checkIn)} to {shortDate(b.checkOut)} {b.checkOut.slice(0, 4)}
                          </span>
                          <span className="text-sm text-stone-600">
                            {b.id}, {roomTypeOf(data, b.unitId).name}
                            {title === 'Cancelled or no-show' && `, ${b.status.toLowerCase()}`}
                          </span>
                        </span>
                        <span className="tabular-nums">{money(billFor(data, b).total)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null,
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Card>
            <dl className="mb-4 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-stone-600">Mobile</dt>
                <dd className="font-semibold text-stone-900 tabular-nums">{guest.mobile}</dd>
              </div>
              <div>
                <dt className="text-sm text-stone-600">Total spent</dt>
                <dd className="font-semibold text-stone-900 tabular-nums">{money(spent)}</dd>
              </div>
            </dl>
            <Button look="primary" className="w-full" onClick={() => go('new-booking', { guest: guest.id })}>
              New booking
            </Button>
          </Card>
          <DetailsForm data={data} save={save} guest={guest} />
        </div>
      </div>
    </Page>
  )
}

function DetailsForm({ data, save, guest }: Pick<ScreenProps, 'data' | 'save'> & { guest: Guest }) {
  const action = useAction(save)
  const [name, setName] = useState(guest.name)
  const [notes, setNotes] = useState(guest.notes)
  const changed = name.trim() !== guest.name || notes.trim() !== guest.notes
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.run(saveGuest(data, guest.id, { name, notes }))
  }
  return (
    <Card title="Name and notes">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name">
          <Input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea
            rows={3}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <ErrorNote>{action.error}</ErrorNote>
        <Button type="submit" className="w-full" disabled={!changed}>
          Save
        </Button>
      </form>
    </Card>
  )
}
