// The five steps of New booking. NewBooking.tsx keeps what was typed and decides when a step is finished.

import { BedDouble } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { search } from '../data.ts'
import { formatDate } from '../dates.ts'
import { EditGuest, GuestFields } from '../GuestForm.tsx'
import { guestHistory } from '../guests.ts'
import { cleanMobile, isGuestMobile, shareGuests, type Stay } from '../newBooking.ts'
import { type Filters, noFilters, photoOf, roomBox } from '../roomLook.ts'
import {
  type Bill,
  clashReason,
  findClash,
  money,
  nightsBetween,
  occupant,
  roomHolds,
  roomStatuses,
  type RoomStatus,
  roomTypeOf,
  shortDate,
  specsOf,
  statusForStay,
  takesExtraBed,
} from '../rules.ts'
import { DateRange, Occupancy } from '../StayPicker.tsx'
import type { BookingSource, Data, Guest, MealPlan, PaymentMode, RoomType } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Label, RoomLabel, Select, Specs } from '../ui.tsx'
import type { BookingForm } from './NewBooking.tsx'

const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']
const sources: BookingSource[] = ['Walk-in', 'Phone', 'Travel site', 'Agent']
const meals: MealPlan[] = ['Room only', 'With breakfast']
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const priceOf = (type: RoomType, meal: MealPlan) => (meal === 'With breakfast' ? type.withBreakfastPrice : type.roomOnlyPrice)
const mostGuests = 40
const mostRooms = 20

type StepProps = {
  data: Data
  form: BookingForm
  change: (next: Partial<BookingForm>) => void
  /** The rooms that get an extra bed: those ticked, and those that need one to fit everyone. */
  beds: string[]
}

// ---------- 1. Guest ----------

type GuestStepProps = StepProps & {
  save: (next: Data) => Promise<boolean>
  guest?: Guest
  /** Everyone saved with this mobile. */
  matches: Guest[]
  largest: number
}

export function GuestStep({ data, form, change, save, guest, matches, largest }: GuestStepProps) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const digits = form.mobile.replace(/\D/g, '')
  const complete = digits.length >= 10 || isGuestMobile(cleanMobile(form.mobile))
  const pick = (g: Guest) => {
    change({ mobile: g.mobile, guestId: g.id, isNew: false })
    setName('')
    setEditing(false)
  }
  const typed = name.trim().length > 1 ? name : !complete && digits.length > 2 ? digits : ''
  const suggested = typed ? search(data, typed).guests.slice(0, 6) : []

  return (
    <>
      <Card title="Mobile number and guests">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Mobile number *">
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              autoFocus
              value={form.mobile}
              onChange={(e) => {
                change({ mobile: e.target.value, guestId: undefined, isNew: false })
                setEditing(false)
              }}
            />
          </Field>
          <Field label="Or search saved guests by name">
            <Input
              type="search"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              // Enter here must not move to the next step
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
          </Field>
          <div className="rounded-lg bg-primary p-1">
            <Occupancy
              adults={form.adults}
              kids={form.children}
              most={mostGuests}
              largest={largest}
              onChange={(next) => {
                const people = (next.adults ?? form.adults) + (next.children ?? form.children)
                // More people than the rooms could hold means more rooms
                change({ ...next, rooms: Math.max(form.rooms, Math.ceil(people / largest)) })
              }}
            />
          </div>
        </div>
        {typed && (
          <div className="mt-3">
            <p role="status" className="text-sm text-stone-600">
              {suggested.length ? 'Saved guests, tap one to use it:' : 'No saved guest matches.'}
            </p>
            <GuestButtons data={data} guests={suggested} pick={pick} />
          </div>
        )}
      </Card>

      {matches.length > 1 && !guest && !form.isNew && (
        <Card title={`${matches.length} guests share this number`}>
          <p>Who is this booking for?</p>
          <GuestButtons data={data} guests={matches} pick={pick} />
          <Button className="mt-3" onClick={() => change({ isNew: true, guestId: undefined })}>
            Someone new on this number
          </Button>
        </Card>
      )}

      {guest &&
        (editing ? (
          <Card title={`Update ${guest.name}`}>
            <EditGuest
              data={data}
              save={save}
              guest={guest}
              onCancel={() => setEditing(false)}
              onSaved={(mobile) => {
                change({ mobile, guestId: guest.id, isNew: false })
                setEditing(false)
              }}
            />
          </Card>
        ) : (
          <SavedGuest data={data} guest={guest}>
            <Button onClick={() => setEditing(true)}>Edit details</Button>
            <Button onClick={() => change({ isNew: true, guestId: undefined })}>Someone else on this number</Button>
          </SavedGuest>
        ))}

      {complete && !guest && (matches.length === 0 || form.isNew) && (
        <Card title="New guest" aside="Saved with the booking">
          <GuestFields value={form} onChange={change} />
          {form.isNew && (
            <Button className="mt-3" onClick={() => change({ isNew: false })}>
              Use the saved guest instead
            </Button>
          )}
        </Card>
      )}
    </>
  )
}

function GuestButtons({ data, guests, pick }: { data: Data; guests: Guest[]; pick: (g: Guest) => void }) {
  return (
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
      {guests.map((g) => {
        const stays = guestHistory(data, g.id).past.length
        return (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => pick(g)}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-stone-300 px-3 py-2 text-left hover:border-primary hover:bg-primary-50"
            >
              <span className="min-w-0">
                <span className="block font-medium text-stone-900">{g.name}</span>
                <span className="block text-sm text-stone-600 tabular-nums">{g.mobile}</span>
              </span>
              <span className="shrink-0 text-sm text-stone-600">{count(stays, 'past stay')}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function SavedGuest({ data, guest, children }: { data: Data; guest: Guest; children: ReactNode }) {
  const { staying, upcoming, past, notStayed, spent } = guestHistory(data, guest.id)
  const history = [...staying, ...upcoming, ...past, ...notStayed]
  const facts = [
    ['Mobile', guest.mobile],
    ['Email', guest.email],
    ['Address', guest.address],
    ['GSTIN', guest.gstin],
    ['Notes', guest.notes],
    ['Total spent', spent ? money(spent) : ''],
  ].filter(([, value]) => value)
  return (
    <Card title={guest.name} aside={<Label tone="green">{past.length ? 'Returning guest' : 'Saved guest'}</Label>}>
      <div className="grid gap-4 md:grid-cols-2">
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-stone-600">{name}</dt>
              <dd className="font-medium wrap-anywhere text-stone-900">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Bookings so far</h3>
          <ul className="max-h-40 overflow-y-auto text-sm">
            {history.map((b) => (
              <li key={b.id} className="py-0.5">
                {shortDate(b.checkIn)} to {shortDate(b.checkOut)} {b.checkOut.slice(0, 4)}, {roomTypeOf(data, b.unitId).name} {b.unitId},{' '}
                {b.status.toLowerCase()}
              </li>
            ))}
            {history.length === 0 && <li>None yet</li>}
          </ul>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">{children}</div>
    </Card>
  )
}

// ---------- 2. Booking details ----------

export function DetailsStep({ data, form, change, badDates }: StepProps & { badDates: string | null }) {
  const nights = form.checkOut ? nightsBetween(form.checkIn, form.checkOut) : 0
  return (
    <>
      <Card title="Dates" aside={nights > 0 ? count(nights, 'night') : undefined}>
        <div className="max-w-md rounded-lg bg-primary p-1">
          <DateRange
            today={data.settings.demoDate}
            checkIn={form.checkIn}
            checkOut={form.checkOut}
            onChange={(checkIn, checkOut) => change({ checkIn, checkOut })}
          />
        </div>
        {badDates && (
          <div className="mt-3">
            <ErrorNote>{badDates}</ErrorNote>
          </div>
        )}
      </Card>
      <Card title="Rooms and booking type">
        <div className="grid gap-4 sm:grid-cols-3">
          <RoomsWanted form={form} change={change} />
          <Field label="Booking type">
            <Select options={sources} value={form.source} onChange={(e) => change({ source: e.target.value as BookingSource })} />
          </Field>
          <Field label="Meals">
            <Select options={meals} value={form.mealPlan} onChange={(e) => change({ mealPlan: e.target.value as MealPlan })} />
          </Field>
        </div>
        <p className="mt-3 text-sm text-stone-600">
          For {count(form.adults, 'adult')}
          {form.children > 0 && ` and ${count(form.children, 'child', 'children')}`}.
        </p>
      </Card>
    </>
  )
}

const RoomsWanted = ({ form, change }: Pick<StepProps, 'form' | 'change'>) => (
  <Field label="Number of rooms">
    <Select options={upTo(1, mostRooms)} value={form.rooms} onChange={(e) => change({ rooms: Number(e.target.value) })} />
  </Field>
)

// ---------- 3. Rooms ----------

const canTake: RoomStatus[] = ['Available', 'Dirty', 'Cleaning']

export function RoomStep(props: StepProps & { filters: Filters; setFilters: (next: Filters) => void }) {
  const { data, form, change, beds, filters, setFilters } = props
  const { checkIn, checkOut, unitIds } = form
  const statuses = new Map(data.units.map((u) => [u.id, statusForStay(data, u.id, checkIn, checkOut)]))
  const usedSpecs = data.roomSpecs.filter((s) => data.units.some((u) => u.specIds.includes(s.id)))
  const shown = data.units.filter(
    (u) =>
      (!filters.status || statuses.get(u.id) === filters.status) &&
      (!filters.typeId || u.roomTypeId === filters.typeId) &&
      filters.specIds.every((id) => u.specIds.includes(id)) &&
      u.id.includes(filters.number.trim().toUpperCase()),
  )
  const hidden = unitIds.filter((id) => !shown.some((u) => u.id === id))
  const people = form.adults + form.children

  const toggle = (id: string) => {
    if (unitIds.includes(id)) return change({ unitIds: unitIds.filter((x) => x !== id) })
    // With one room wanted, choosing another swaps it
    change({ unitIds: form.rooms === 1 ? [id] : [...unitIds, id] })
  }
  const chip =
    'min-h-11 rounded-full border border-stone-300 bg-white px-3 text-sm hover:bg-stone-100 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white'

  return (
    <>
      <Card>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <RoomsWanted form={form} change={change} />
            <Field label="Room type">
              <select
                className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base text-stone-900"
                value={filters.typeId}
                onChange={(e) => setFilters({ ...filters, typeId: e.target.value })}
              >
                <option value="">All types</option>
                {data.roomTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Room number">
              <Input
                type="search"
                autoComplete="off"
                value={filters.number}
                onChange={(e) => setFilters({ ...filters, number: e.target.value })}
                // Enter here must not move to the next step
                onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              />
            </Field>
          </div>
          <div role="group" aria-label="Room status for these dates" className="flex flex-wrap gap-2">
            {roomStatuses.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={filters.status === s}
                onClick={() => setFilters({ ...filters, status: filters.status === s ? '' : s })}
                className="flex min-h-11 items-center gap-2 rounded-lg border border-stone-300 bg-white px-2 hover:bg-stone-50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
              >
                <RoomLabel state={s} />
                <span className="font-semibold tabular-nums">{[...statuses.values()].filter((x) => x === s).length}</span>
              </button>
            ))}
          </div>
          {usedSpecs.length > 0 && (
            <div role="group" aria-label="Specifications wanted" className="flex flex-wrap gap-2">
              {usedSpecs.map((s) => {
                const on = filters.specIds.includes(s.id)
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    className={chip}
                    onClick={() =>
                      setFilters({ ...filters, specIds: on ? filters.specIds.filter((id) => id !== s.id) : [...filters.specIds, s.id] })
                    }
                  >
                    {s.name}
                  </button>
                )
              })}
            </div>
          )}
          {beds.some((id) => !form.extraBeds.includes(id)) && (
            <p role="status" className="rounded-lg bg-primary-50 px-3 py-2 text-sm text-primary-dark">
              An extra bed is added in {beds.filter((id) => !form.extraBeds.includes(id)).join(', ')} so that everyone fits, for{' '}
              {money(data.settings.extraBedPrice)} a night each.
            </p>
          )}
          {hidden.length > 0 && (
            <p className="rounded-lg bg-primary-50 px-3 py-2 text-sm text-primary-dark">
              {hidden.join(', ')} {hidden.length === 1 ? 'is' : 'are'} chosen, but your filters are hiding {hidden.length === 1 ? 'it' : 'them'}.
            </p>
          )}
        </div>
      </Card>

      {shown.length === 0 && (
        <Card>
          <p className="mb-3">No room matches.</p>
          <Button onClick={() => setFilters(noFilters)}>Clear filters</Button>
        </Card>
      )}
      {data.roomTypes.map((type) => {
        const units = shown.filter((u) => u.roomTypeId === type.id)
        if (!units.length) return null
        const photo = photoOf(type.id)
        const small = (id: string) => form.rooms === 1 && people > roomHolds(data, id, takesExtraBed(data, id))
        return (
          <section key={type.id} aria-labelledby={`type-${type.id}`} className="rounded-xl border border-stone-200 bg-white p-4 shadow-box">
            <div className="mb-3 flex items-center gap-3">
              {photo ? (
                <img src={photo} alt="" className="h-16 w-22 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="grid h-16 w-22 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary">
                  <BedDouble aria-hidden className="size-7" />
                </span>
              )}
              <div className="min-w-0">
                <h3 id={`type-${type.id}`} className="font-bold text-primary-dark">
                  {type.name}
                </h3>
                <p className="text-sm text-stone-600">
                  {type.beds}, up to {type.maxGuests} guests
                </p>
                <p className="text-sm">
                  <span className="font-bold text-stone-900">{money(priceOf(type, form.mealPlan))}</span> a night
                </p>
              </div>
            </div>
            {units.every((u) => small(u.id)) && (
              <p className="mb-3 text-sm text-stone-700">
                Too small for {people} guests in one room. Ask for more rooms to use these.
              </p>
            )}
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {units.map((u) => {
                const status = statuses.get(u.id)!
                const chosen = unitIds.includes(u.id)
                const inRoom = occupant(data, u.id)
                const clash = canTake.includes(status) ? null : findClash(data, u.id, checkIn, checkOut)
                return (
                  <li key={u.id}>
                    <label
                      title={clash ? clashReason(data, clash) : undefined}
                      className={`flex h-full min-h-20 cursor-pointer flex-col gap-1 rounded-lg border p-2.5 has-checked:border-primary has-checked:ring-2 has-checked:ring-primary has-disabled:cursor-not-allowed has-disabled:opacity-75 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary ${roomBox[status]}`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary outline-none"
                          checked={chosen}
                          // A chosen room can always be given back, even if new dates made it unavailable
                          disabled={!chosen && (!!clash || small(u.id))}
                          onChange={() => toggle(u.id)}
                        />
                        <span className="mr-auto font-bold text-stone-900">{u.id}</span>
                        <RoomLabel state={status} />
                      </span>
                      <span className="text-sm text-stone-700">
                        {clash
                          ? `until ${shortDate(clash.kind === 'booking' ? clash.booking.checkOut : clash.block.to)}`
                          : `${money(priceOf(type, form.mealPlan))} a night`}
                      </span>
                      {inRoom && !clash && (
                        <span className="text-xs text-stone-700">Occupied now, guest leaves {shortDate(inRoom.checkOut)}</span>
                      )}
                      <Specs names={specsOf(data, u.id)} />
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </>
  )
}

// ---------- 4. Services ----------

export function ServicesStep({ data, form, change, beds }: StepProps) {
  const { extras, extraBedPrice, discountLimit } = data.settings
  const groups = [
    { title: 'Food and drink', list: extras.filter((e) => e.food) },
    { title: 'Other services', list: extras.filter((e) => !e.food) },
  ].filter((g) => g.list.length)
  return (
    <>
      {groups.map(({ title, list }) => (
        <Card key={title} title={title}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {list.map((e) => (
              <Field key={e.name} label={`${e.name}, ${money(e.price)} each`}>
                <Select
                  options={upTo(0, 50)}
                  value={form.quantities[e.name] ?? 0}
                  onChange={(ev) => change({ quantities: { ...form.quantities, [e.name]: Number(ev.target.value) } })}
                />
              </Field>
            ))}
          </div>
        </Card>
      ))}
      <Card title="Extra bed" aside={`${money(extraBedPrice)} a night`}>
        <div className="flex flex-wrap gap-2">
          {form.unitIds.map((id) => (
            <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 px-3 has-checked:border-primary has-checked:bg-primary-50">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={beds.includes(id)}
                // One that everyone needs to fit cannot be taken away here
                disabled={!takesExtraBed(data, id) || (beds.includes(id) && !form.extraBeds.includes(id))}
                onChange={(e) =>
                  change({ extraBeds: e.target.checked ? [...form.extraBeds, id] : form.extraBeds.filter((x) => x !== id) })
                }
              />
              Room {id}
              {!takesExtraBed(data, id)
                ? ', does not fit'
                : beds.includes(id) && !form.extraBeds.includes(id) && ', needed for this many guests'}
            </label>
          ))}
        </div>
      </Card>
      <Card title="Discount and requests">
        <div className="space-y-3">
          <div className="sm:w-64">
            <Field label={`Discount per ${form.unitIds.length > 1 ? 'room per ' : ''}night (₹), up to ${discountLimit}%`}>
              <Input inputMode="decimal" value={form.discount} onChange={(e) => change({ discount: e.target.value })} />
            </Field>
          </div>
          <Field label="Special requests">
            <textarea
              rows={3}
              placeholder="Such as a quiet room, or late arrival"
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900"
              value={form.requests}
              onChange={(e) => change({ requests: e.target.value })}
            />
          </Field>
        </div>
      </Card>
    </>
  )
}

// ---------- 5. Summary ----------

type SummaryProps = StepProps & { guest?: Guest; stay: Stay; bills: Bill[]; edit: (step: number) => void }

export function SummaryStep({ data, form, change, guest, stay, bills, edit }: SummaryProps) {
  const rooms = shareGuests(data, stay.unitIds, stay.adults, stay.children, stay.extraBeds) ?? []
  const who = guest ?? form
  const services = stay.extras.filter((e) => e.quantity > 0)
  const nights = nightsBetween(stay.checkIn, stay.checkOut)
  const change1 = (step: number, what: string) => (
    <button type="button" className="min-h-11 px-1 text-sm font-medium text-primary underline" onClick={() => edit(step)}>
      Change<span className="sr-only"> {what}</span>
    </button>
  )
  return (
    <>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card title="Guest" aside={change1(0, 'guest')}>
          <Facts
            rows={[
              ['Name', `${who.name}${guest ? '' : ' (new)'}`],
              ['Mobile', form.mobile],
              ['Email', who.email],
              ['Address', who.address],
              ['GSTIN', who.gstin],
              ['Guests', `${count(stay.adults, 'adult')}${stay.children ? `, ${count(stay.children, 'child', 'children')}` : ''}`],
            ]}
          />
        </Card>
        <Card title="Stay" aside={change1(1, 'stay')}>
          <Facts
            rows={[
              ['Check-in', formatDate(stay.checkIn)],
              ['Check-out', formatDate(stay.checkOut)],
              ['Duration', count(nights, 'night')],
              ['Booking type', stay.source],
              ['Meals', stay.mealPlan],
            ]}
          />
        </Card>
      </div>
      <Card title={rooms.length === 1 ? 'Room' : `${rooms.length} rooms`} aside={change1(2, 'rooms')}>
        <ul className="divide-y divide-stone-200">
          {rooms.map((r, i) => (
            <li key={r.unitId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <span className="font-semibold text-stone-900">{r.unitId}</span>
              <span>{roomTypeOf(data, r.unitId).name}</span>
              <span className="text-sm text-stone-600">
                {count(r.adults, 'adult')}
                {r.children > 0 && `, ${count(r.children, 'child', 'children')}`}
                {stay.extraBeds.includes(r.unitId) && ', extra bed'}
              </span>
              <Specs names={specsOf(data, r.unitId)} />
              {bills[i] && (
                <span className="ml-auto text-right tabular-nums">
                  {money(bills[i].total)} <span className="text-sm text-stone-600">with GST</span>
                </span>
              )}
            </li>
          ))}
        </ul>
        {rooms.length > 1 && (
          <p className="mt-2 text-sm text-stone-600">
            Each room gets its own booking number and bill. Services are on the bill for {rooms[0].unitId}.
          </p>
        )}
      </Card>
      <Card title="Services and requests" aside={change1(3, 'services')}>
        {services.length === 0 && !stay.requests?.trim() && <p>None.</p>}
        {services.length > 0 && <p>{services.map((e) => `${e.extra.name} × ${e.quantity}`).join(', ')}</p>}
        {stay.requests?.trim() && <p className="whitespace-pre-line">{stay.requests}</p>}
      </Card>
      <Card title="Advance" aside="Optional">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Amount (₹)">
            <Input inputMode="decimal" value={form.advance} onChange={(e) => change({ advance: e.target.value })} />
          </Field>
          <Field label="Mode">
            <Select options={modes} value={form.mode} onChange={(e) => change({ mode: e.target.value as PaymentMode })} />
          </Field>
          {form.mode !== 'Cash' && (
            <Field label="Reference (optional)">
              <Input value={form.reference} onChange={(e) => change({ reference: e.target.value })} />
            </Field>
          )}
        </div>
        {rooms.length > 1 && <p className="mt-2 text-sm text-stone-600">It settles {rooms[0].unitId} first, then the next room.</p>}
      </Card>
    </>
  )
}

function Facts({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {rows
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-stone-600">{name}</dt>
            <dd className="font-medium wrap-anywhere text-stone-900">{value}</dd>
          </div>
        ))}
    </dl>
  )
}
