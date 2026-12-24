import { type FormEvent, useState } from 'react'
import { search } from '../data.ts'
import { Ticks } from '../filters.tsx'
import { guestHistory, saveGuest } from '../guests.ts'
import { usePages } from '../pages.ts'
import { billFor, money, roomTypeOf, shortDate } from '../rules.ts'
import type { Booking, Guest, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Label, Page, PageButtons } from '../ui.tsx'
import { useAction } from './props.ts'

export default function Guests(props: ScreenProps) {
  const guest = props.data.guests.find((g) => g.id === props.params.guest)
  return guest ? <GuestPage {...props} guest={guest} /> : <GuestList {...props} />
}

function GuestList({ data, go }: ScreenProps) {
  const [text, setText] = useState('')
  // The shared search needs two characters; until then show everyone.
  const found = text.trim().length < 2 ? data.guests : search(data, text).guests

  // Nothing ticked in a group means everything in it
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches)
  const [stays, setStays] = useState<string[]>([])
  const [kinds, setKinds] = useState<string[]>([])
  const everyone = data.guests.map((guest) => {
    const history = guestHistory(data, guest.id)
    // A guest can be staying now and have another booking coming up
    const now = [history.staying.length && 'Staying now', history.upcoming.length && 'Upcoming'].filter((x) => typeof x === 'string')
    return { guest, ...history, now: now.length ? now : ['No booking now'], kind: history.past.length ? 'Returning' : 'No past stays' }
  })
  const guests = everyone
    .filter(
      (g) =>
        found.includes(g.guest) &&
        (!stays.length || g.now.some((n) => stays.includes(n))) &&
        (!kinds.length || kinds.includes(g.kind)),
    )
    .toSorted((a, b) => a.guest.name.localeCompare(b.guest.name))
  const { onPage, top, showing, buttons } = usePages(guests, JSON.stringify([text, stays, kinds]))
  return (
    <Page wide title="Guests" aside={<span role="status">Showing {showing(data.guests.length)} guests</span>}>
      <div className="grid items-start gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
        {/* Folded on a phone, where it sits above the list */}
        <details open={wide} className="rounded-xl border border-stone-200 bg-white shadow-box p-4 md:sticky md:top-48 xl:top-38">
          <summary className="cursor-pointer font-semibold text-primary">Filters</summary>
          <div className="mt-3 space-y-4">
            <Ticks
              title="Booking"
              options={['Staying now', 'Upcoming', 'No booking now']}
              all={everyone.flatMap((g) => g.now)}
              ticked={stays}
              onChange={setStays}
            />
            <Ticks
              title="Past stays"
              options={['Returning', 'No past stays']}
              all={everyone.map((g) => g.kind)}
              ticked={kinds}
              onChange={setKinds}
            />
            <Button
              className="w-full"
              onClick={() => {
                setText('')
                setStays([])
                setKinds([])
              }}
            >
              Clear filters
            </Button>
          </div>
        </details>
        <div ref={top} className="min-w-0 scroll-mt-3 space-y-3">
          <div className="sm:w-64">
            <Field label="Name or mobile">
              <Input type="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
          {guests.length === 0 && <Card>No guests match. Change the search or clear the filters.</Card>}
          {/* Cards on a phone, one ruled list on a computer */}
          <ul className="grid gap-3 md:gap-0 md:divide-y md:divide-stone-200 md:rounded-xl md:border md:border-stone-200 md:bg-white md:shadow-box">
            {onPage.map(({ guest: g, staying, upcoming, past }) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => go('guests', { guest: g.id })}
                  className="grid min-h-14 w-full grid-cols-[1fr_auto] items-center gap-x-4 rounded-xl border border-stone-200 bg-white shadow-box px-4 py-2 md:shadow-none text-left hover:bg-stone-50 md:grid-cols-[2fr_1fr_1fr_2fr] md:border-0"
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
            ))}
          </ul>
          <PageButtons label="Guest pages" {...buttons} />
        </div>
      </div>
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
