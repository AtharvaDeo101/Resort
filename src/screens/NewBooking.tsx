import { type FormEvent, Fragment, type ReactNode, useRef, useState } from 'react'
import { BedDouble } from 'lucide-react'
import AICheckout from '@/components/kokonutui/ai-checkout.tsx'
import scene from '../assets/resort.jpg'
import { createBooking, datesRefusal, guestByMobile, type NewBooking as Draft, nextBookingId, previewBill, unitRefusal } from '../newBooking.ts'
import {
  addDays,
  type Bill,
  discountRefusal,
  freeUnits,
  money,
  occupant,
  parseRupees,
  roomRefusal,
  type RoomState,
  roomState,
  roomTypeOf,
  shortDate,
} from '../rules.ts'
import type { BookingSource, Data, Guest, MealPlan, PaymentMode, RoomType, ScreenProps, Unit } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, RoomLabel, Select } from '../ui.tsx'
import { DateRange, Occupancy } from '../StayPicker.tsx'
import { useAction } from './props.ts'

// A room type's photo is src/assets/rooms/<type id>.jpg: deluxe, executive, suite or family.
const photos = import.meta.glob<string>('../assets/rooms/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' })
const photoOf = (typeId: string) =>
  Object.entries(photos).find(([path]) => path.split('/').at(-1)!.split('.')[0].toLowerCase() === typeId)?.[1]
const roomStates: RoomState[] = ['Clean', 'Dirty', 'Occupied', 'Out of order']
const noFilters = { types: [] as string[], states: [] as RoomState[], number: '' }
type Filters = typeof noFilters
const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))

export default function NewBooking({ data, params, go, save }: ScreenProps) {
  const today = data.settings.demoDate
  const { extras, extraBedPrice, discountLimit } = data.settings
  const action = useAction(save)
  const units = useRef<HTMLDivElement>(null)

  const [form, setForm] = useState(() => {
    const checkIn = params.date >= today ? params.date : today
    return {
      mobile: data.guests.find((g) => g.id === params.guest)?.mobile ?? '',
      name: '',
      source: 'Phone' as BookingSource,
      checkIn,
      checkOut: addDays(checkIn, 1),
      adults: 2,
      children: 0,
      mealPlan: 'Room only' as MealPlan,
      unitId: params.unit ?? '',
      discount: '',
      extraBed: false,
      quantities: {} as Record<string, number>,
      advance: '',
      mode: 'UPI' as PaymentMode,
      reference: '',
    }
  })
  const [filters, setFilters] = useState(noFilters)
  const change = (next: Partial<typeof form>) => {
    action.setError('')
    setForm({ ...form, ...next })
  }

  const guest = guestByMobile(data, form.mobile)
  const discount = form.discount.trim() === '' ? 0 : parseRupees(form.discount)
  const advance = form.advance.trim() === '' ? 0 : parseRupees(form.advance)
  const draft: Draft = {
    ...form,
    discountPerNight: discount ?? 0,
    extras: extras.map((extra) => ({ extra, quantity: form.quantities[extra.name] ?? 0 })),
    advance: advance ? { amount: advance, mode: form.mode, reference: form.mode === 'Cash' ? '' : form.reference } : null,
  }

  const badDates = datesRefusal(data, form.checkIn, form.checkOut)
  const free = badDates ? [] : freeUnits(data, form.checkIn, form.checkOut, form.adults + form.children)
  // Nothing ticked in a group means all of it
  const shown = free.filter(
    (u) =>
      (filters.types.length === 0 || filters.types.includes(u.roomTypeId)) &&
      (filters.states.length === 0 || filters.states.includes(roomState(data, u.id))) &&
      u.id.includes(filters.number.trim().toUpperCase()),
  )
  const hiddenChoice = free.some((u) => u.id === form.unitId) && !shown.some((u) => u.id === form.unitId)
  const badUnit = badDates ? null : unitRefusal(data, draft)
  const bill = badDates || badUnit ? null : previewBill(data, draft)
  const badDiscount =
    discount === null
      ? 'Enter the discount in rupees'
      : bill && discountRefusal(bill.room / bill.nights, discount, discountLimit)
  const largestUnit = Math.max(...data.roomTypes.map((t) => t.maxGuests))

  const submit = (then: 'calendar' | 'check-in') => {
    if (discount === null) return action.setError('Enter the discount in rupees')
    if (advance === null) return action.setError('Enter the advance in rupees')
    // Stop before saving: the guest in the room has to leave first. A dirty room can be cleaned at check-in.
    if (then === 'check-in' && occupant(data, form.unitId)) return action.setError(roomRefusal(data, form.unitId)!)
    const id = nextBookingId(data)
    if (action.run(createBooking(data, draft))) go(then, id)
  }

  return (
    <>
      <div className="relative h-88 overflow-hidden bg-primary-dark shadow-2xl shadow-black/60 md:h-[620px]">
        {/* Starts just under the pinned bar, so the sign shows. A mirrored copy fills the strip behind the bar. */}
        <div className="absolute inset-x-0 top-20 bottom-0 md:top-46 xl:top-32">
          <img src={scene} alt="" className="absolute size-full -translate-y-full -scale-y-100 object-cover object-top md:object-[35%_0%]" />
          <img src={scene} alt="" className="absolute size-full object-cover object-top md:object-[35%_0%]" />
        </div>
        <div className="absolute inset-x-0 top-0 h-20 bg-linear-to-b from-primary-dark from-20% to-transparent" />
        <div className="absolute inset-0 bg-linear-to-r from-black/70 via-black/30 to-transparent" />
        <div className="relative mx-auto flex h-full max-w-7xl flex-col justify-center px-4 pt-30 pb-8 text-white md:pt-32">
          <h1 className="text-3xl font-bold md:text-5xl">New booking</h1>
          <p className="mt-2 max-w-xl text-balance md:text-xl">Pick the dates and guests to see which units are free.</p>
        </div>
      </div>
      <div className="relative mx-auto -mt-8 max-w-7xl px-4">
        <div className="grid gap-1 rounded-lg bg-primary p-1 shadow-lg md:grid-cols-[1fr_1fr_auto]">
          <DateRange
            today={today}
            checkIn={form.checkIn}
            checkOut={form.checkOut}
            onChange={(checkIn, checkOut) => change({ checkIn, checkOut })}
          />
          <Occupancy adults={form.adults} kids={form.children} most={largestUnit} onChange={change} />
          <button
            type="button"
            disabled={!!badDates}
            className="min-h-14 rounded-md bg-secondary px-6 text-lg font-semibold text-primary-dark hover:bg-secondary-dark disabled:bg-stone-200 disabled:text-stone-600"
            onClick={() => units.current?.scrollIntoView({ behavior: 'smooth' })}
          >
            {badDates ? 'Show free units' : `Show ${free.length} free`}
          </button>
        </div>
        {/* An empty check-out only means the second date is still being picked */}
        {form.checkOut && badDates && (
          <div className="mt-3">
            <ErrorNote>{badDates}</ErrorNote>
          </div>
        )}
      </div>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          submit('calendar')
        }}
        className="mx-auto grid max-w-7xl items-start gap-4 p-4 text-stone-800 md:grid-cols-[11rem_1fr] lg:grid-cols-[11rem_1fr_17rem]"
      >
        <FilterPanel data={data} free={free} filters={filters} onChange={setFilters} />
        <div className="min-w-0 space-y-4">
          <Card title="Guest">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Mobile *">
                <Input
                  required
                  type="tel"
                  autoComplete="off"
                  value={form.mobile}
                  onChange={(e) => change({ mobile: e.target.value })}
                />
              </Field>
              <Field label="Name *">
                <Input
                  required
                  autoComplete="off"
                  readOnly={!!guest}
                  value={guest?.name ?? form.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </Field>
            </div>
            {guest && <PastStays data={data} guest={guest} />}
          </Card>

          <div ref={units} className="scroll-mt-4">
            <Card title="Unit" aside={badDates ? undefined : `${shown.length < free.length ? `${shown.length} of ` : ''}${free.length} free, state as of now`}>
              {form.unitId && badUnit && (
                <div className="mb-3">
                  <ErrorNote>{badUnit}. Choose another unit</ErrorNote>
                </div>
              )}
              {badDates && <p>Enter valid dates to see free units.</p>}
              {!badDates && free.length === 0 && <p>No unit is free for these dates and this many guests.</p>}
              {free.length > 0 && shown.length === 0 && <p>No free room matches these filters.</p>}
              {hiddenChoice && (
                <p className="mb-3 rounded-lg bg-primary-50 px-3 py-2 text-sm text-primary-dark">
                  {form.unitId} is still chosen, but your filters are hiding it.
                </p>
              )}
              <div className="space-y-4">
                {data.roomTypes.map((type) => {
                  const ofType = shown.filter((u) => u.roomTypeId === type.id)
                  if (ofType.length === 0) return null
                  const price = form.mealPlan === 'With breakfast' ? type.withBreakfastPrice : type.roomOnlyPrice
                  const photo = photoOf(type.id)
                  return (
                    <fieldset key={type.id} className="min-w-0 rounded-2xl border border-stone-300 p-3">
                      <legend className="sr-only">{type.name}</legend>
                      <div className="grid gap-3 sm:grid-cols-[13rem_1fr]">
                        <div className="self-start overflow-hidden rounded-xl border border-stone-200 shadow-sm">
                          {photo ? (
                            <img src={photo} alt={type.name} className="aspect-4/3 w-full object-cover" />
                          ) : (
                            <div className="flex aspect-4/3 flex-col items-center justify-center gap-1 bg-primary-50 text-sm text-primary">
                              <BedDouble aria-hidden className="size-8" />
                              Photo to come
                            </div>
                          )}
                          <div className="space-y-1 p-3 text-sm text-stone-600">
                            <h3 className="text-lg leading-tight font-bold text-primary-dark">{type.name}</h3>
                            <p>{type.beds}</p>
                            <p>
                              Up to {type.maxGuests} guests · {free.filter((u) => u.roomTypeId === type.id).length} free
                            </p>
                            <p className="pt-1">
                              <span className="text-lg font-bold text-stone-900">{money(price)}</span> per night
                            </p>
                          </div>
                        </div>
                        {/* Beside the card the list is as tall as the card and scrolls; on a phone it sits below */}
                        <div className="relative">
                          <div className="grid max-h-72 auto-rows-min grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 overflow-y-auto p-1 sm:absolute sm:inset-0 sm:max-h-none">
                            {ofType.map((u) => (
                              <label
                                key={u.id}
                                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 px-3 hover:bg-stone-50 has-checked:border-primary has-checked:bg-primary-50"
                              >
                                <input
                                  type="radio"
                                  name="unit"
                                  className="size-4 accent-primary"
                                  checked={form.unitId === u.id}
                                  onChange={() => change({ unitId: u.id })}
                                />
                                <span className="mr-auto font-semibold">{u.id}</span>
                                <span className="text-right">
                                  <RoomLabel state={roomState(data, u.id)} />
                                  {occupant(data, u.id) && (
                                    <span className="block text-xs text-stone-600">
                                      until {shortDate(occupant(data, u.id)!.checkOut)}
                                    </span>
                                  )}
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      </div>
                    </fieldset>
                  )
                })}
              </div>
            </Card>
          </div>

          <Card title="Extras and discount">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {extras.map((e) => (
                <Field key={e.name} label={`${e.name}, ${money(e.price)} each`}>
                  <Select
                    options={upTo(0, 20)}
                    value={form.quantities[e.name] ?? 0}
                    onChange={(ev) => change({ quantities: { ...form.quantities, [e.name]: Number(ev.target.value) } })}
                  />
                </Field>
              ))}
              <Field label="Discount per night (₹)">
                <Input inputMode="decimal" value={form.discount} onChange={(e) => change({ discount: e.target.value })} />
              </Field>
            </div>
            <label className="mt-3 flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={form.extraBed}
                onChange={(e) => change({ extraBed: e.target.checked })}
              />
              Extra bed, {money(extraBedPrice)} a night
            </label>
            <ErrorNote>{badDiscount}</ErrorNote>
          </Card>
        </div>

        <div className="min-w-0 space-y-4 md:col-start-2 lg:sticky lg:col-start-3 lg:top-48 xl:top-38">
          <Card title="Advance" aside="Optional">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (₹)">
                <Input inputMode="decimal" value={form.advance} onChange={(e) => change({ advance: e.target.value })} />
              </Field>
              <Field label="Mode">
                <Select options={modes} value={form.mode} onChange={(e) => change({ mode: e.target.value as PaymentMode })} />
              </Field>
            </div>
            {form.mode !== 'Cash' && (
              <div className="mt-3">
                <Field label="Reference (optional)">
                  <Input value={form.reference} onChange={(e) => change({ reference: e.target.value })} />
                </Field>
              </div>
            )}
          </Card>

          <Card title="Price">
            {bill ? (
              <Price
                bill={bill}
                type={roomTypeOf(data, form.unitId)}
                draft={draft}
                canAdd={!unitRefusal(data, { ...draft, checkOut: addDays(form.checkOut, 1) })}
                onNights={(nights) => change({ checkOut: addDays(form.checkIn, nights) })}
              />
            ) : (
              <p>Choose a unit to see the price.</p>
            )}
            <div className="mt-4 space-y-2">
              <ErrorNote>{action.error}</ErrorNote>
              <Button type="submit" look="primary" className="w-full">
                Save booking
              </Button>
              {form.checkIn === today && (
                <Button className="w-full" onClick={(e) => e.currentTarget.form!.reportValidity() && submit('check-in')}>
                  Save and check in
                </Button>
              )}
            </div>
          </Card>
        </div>
      </form>
    </>
  )
}

function FilterPanel(props: { data: Data; free: Unit[]; filters: Filters; onChange: (next: Filters) => void }) {
  const { data, free, filters, onChange } = props
  // Folded on a phone, where it sits above the form
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches)
  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])
  const tick = (label: ReactNode, count: number, checked: boolean, onTick: () => void) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm md:min-h-9">
      <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} onChange={onTick} />
      <span className="mr-auto">{label}</span>
      <span className="text-stone-600 tabular-nums">{count}</span>
    </label>
  )
  return (
    <details
      open={wide}
      className="min-w-0 rounded-xl border border-stone-200 bg-white shadow-box p-4 md:sticky md:top-48 xl:top-38"
    >
      <summary className="cursor-pointer font-semibold text-primary">Filters</summary>
      <div className="mt-3 space-y-4">
        <Field label="Room number">
          <Input
            type="search"
            autoComplete="off"
            value={filters.number}
            onChange={(e) => onChange({ ...filters, number: e.target.value })}
            // Enter here must not save the booking
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
        </Field>
        <fieldset>
          <legend className="text-sm font-semibold text-stone-900">Room type</legend>
          {data.roomTypes.map((t) => (
            <Fragment key={t.id}>
              {tick(t.name, free.filter((u) => u.roomTypeId === t.id).length, filters.types.includes(t.id), () =>
                onChange({ ...filters, types: toggle(filters.types, t.id) }),
              )}
            </Fragment>
          ))}
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold text-stone-900">Room state</legend>
          {roomStates.map((state) => (
            <Fragment key={state}>
              {tick(
                <RoomLabel state={state} />,
                free.filter((u) => roomState(data, u.id) === state).length,
                filters.states.includes(state),
                () => onChange({ ...filters, states: toggle(filters.states, state) }),
              )}
            </Fragment>
          ))}
        </fieldset>
        <Button className="w-full" onClick={() => onChange(noFilters)}>
          Clear filters
        </Button>
      </div>
    </details>
  )
}

function PastStays({ data, guest }: { data: Data; guest: Guest }) {
  const own = data.bookings
    .filter((b) => b.guestId === guest.id && b.status !== 'Cancelled')
    .toSorted((a, b) => b.checkIn.localeCompare(a.checkIn))
  return (
    <div className="mt-3 rounded-lg bg-primary-50 px-3 py-2 text-sm text-primary-dark">
      <p className="font-medium">Returning guest{guest.notes && `: ${guest.notes}`}</p>
      <ul>
        {own.map((b) => (
          <li key={b.id}>
            {shortDate(b.checkIn)} to {shortDate(b.checkOut)}, {roomTypeOf(data, b.unitId).name} {b.unitId},{' '}
            {b.status.toLowerCase()}
          </li>
        ))}
      </ul>
    </div>
  )
}

type PriceProps = { bill: Bill; type: RoomType; draft: Draft; canAdd: boolean; onNights: (nights: number) => void }

function Price({ bill, type, draft, canAdd, onNights }: PriceProps) {
  const line = (label: string, amount: number) => ({ label, value: money(amount), amount })
  const used = (lines: ReturnType<typeof line>[]) => lines.filter((l) => l.amount !== 0)
  return (
    <AICheckout
      title={`${type.name} ${draft.unitId}`}
      subtitle={`${shortDate(draft.checkIn)} to ${shortDate(draft.checkOut)}, ${money(bill.room / bill.nights)} a night`}
      photo={photoOf(type.id)}
      nights={bill.nights}
      canAdd={canAdd}
      onNights={onNights}
      lines={used([
        line('Room', bill.room),
        line('Discount', -bill.discount),
        line('Extra bed', bill.extraBed),
        ...bill.extras.map((e) => line(e.description, e.amount)),
        line('CGST', bill.cgst),
        line('SGST', bill.sgst),
        line('Rounding', bill.rounding),
      ])}
      total={money(bill.total)}
      after={bill.received ? [line(`${draft.advance!.mode} advance`, -bill.received), line('Balance', bill.balance)] : []}
      note={`Room GST is ${bill.roomGstRate}% at this price per night.`}
    />
  )
}
