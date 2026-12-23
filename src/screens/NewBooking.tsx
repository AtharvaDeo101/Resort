import { type FormEvent, type ReactNode, useRef, useState } from 'react'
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
  roomState,
  roomTypeOf,
  shortDate,
} from '../rules.ts'
import type { BookingSource, Data, Guest, MealPlan, PaymentMode, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, RoomLabel, Select } from '../ui.tsx'
import { DateRange, Occupancy } from '../StayPicker.tsx'
import { useAction } from './props.ts'

const sources: BookingSource[] = ['Phone', 'Walk-in', 'Travel site', 'Agent']
const mealPlans: MealPlan[] = ['Room only', 'With breakfast']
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
      <div className="relative h-88 overflow-hidden bg-blue-950 md:h-140">
        <img src={scene} alt="" className="absolute inset-0 size-full object-cover object-[50%_80%]" />
        <div className="absolute inset-0 bg-linear-to-r from-black/70 via-black/30 to-transparent" />
        <div className="relative mx-auto flex h-full max-w-6xl flex-col justify-center px-4 pt-20 pb-8 text-white md:pt-32">
          <h1 className="text-3xl font-bold md:text-5xl">New booking</h1>
          <p className="mt-2 max-w-xl text-balance md:text-xl">Pick the dates and guests to see which units are free.</p>
        </div>
      </div>
      <div className="relative mx-auto -mt-8 max-w-6xl px-4">
        <div className="grid gap-1 rounded-lg bg-amber-400 p-1 shadow-lg md:grid-cols-[1fr_1fr_auto]">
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
            className="min-h-14 rounded-md bg-blue-700 px-6 text-lg font-semibold text-white hover:bg-blue-800 disabled:bg-stone-500"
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
        className="mx-auto grid max-w-6xl items-start gap-4 p-4 text-stone-800 lg:grid-cols-[3fr_2fr]"
      >
        <div className="min-w-0 space-y-4">
          <Card title="Guest">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Mobile">
                <Input
                  type="tel"
                  autoComplete="off"
                  value={form.mobile}
                  onChange={(e) => change({ mobile: e.target.value })}
                />
              </Field>
              <Field label="Name">
                <Input
                  autoComplete="off"
                  readOnly={!!guest}
                  value={guest?.name ?? form.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </Field>
            </div>
            {guest && <PastStays data={data} guest={guest} />}
          </Card>

          <Card title="Booking">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Source">
                <Select
                  options={sources}
                  value={form.source}
                  onChange={(e) => change({ source: e.target.value as BookingSource })}
                />
              </Field>
              <Field label="Meal plan">
                <Select
                  options={mealPlans}
                  value={form.mealPlan}
                  onChange={(e) => change({ mealPlan: e.target.value as MealPlan })}
                />
              </Field>
            </div>
          </Card>

          <div ref={units} className="scroll-mt-4">
            <Card title="Unit" aside={badDates ? undefined : `${free.length} free, state as of now`}>
              {form.unitId && badUnit && (
                <div className="mb-3">
                  <ErrorNote>{badUnit}. Choose another unit</ErrorNote>
                </div>
              )}
              {badDates && <p>Enter valid dates to see free units.</p>}
              {!badDates && free.length === 0 && <p>No unit is free for these dates and this many guests.</p>}
              <div className="space-y-4">
                {data.roomTypes.map((type) => {
                  const ofType = free.filter((u) => u.roomTypeId === type.id)
                  if (ofType.length === 0) return null
                  const price = form.mealPlan === 'With breakfast' ? type.withBreakfastPrice : type.roomOnlyPrice
                  return (
                    <fieldset key={type.id}>
                      <legend className="mb-2 text-sm text-stone-600">
                        {type.name}, {money(price)} a night, up to {type.maxGuests} guests
                      </legend>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {ofType.map((u) => (
                          <label
                            key={u.id}
                            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 px-3 hover:bg-stone-50 has-checked:border-blue-800 has-checked:bg-blue-50"
                          >
                            <input
                              type="radio"
                              name="unit"
                              className="size-4 accent-blue-800"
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
                className="size-5 accent-blue-800"
                checked={form.extraBed}
                onChange={(e) => change({ extraBed: e.target.checked })}
              />
              Extra bed, {money(extraBedPrice)} a night
            </label>
            <ErrorNote>{badDiscount}</ErrorNote>
          </Card>
        </div>

        <div className="min-w-0 space-y-4 lg:sticky lg:top-48 xl:top-38">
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
            {bill ? <Price bill={bill} /> : <p>Choose a unit to see the price.</p>}
            <div className="mt-4 space-y-2">
              <ErrorNote>{action.error}</ErrorNote>
              <Button type="submit" look="primary" className="w-full">
                Save booking
              </Button>
              {form.checkIn === today && (
                <Button className="w-full" onClick={() => submit('check-in')}>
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

function PastStays({ data, guest }: { data: Data; guest: Guest }) {
  const own = data.bookings
    .filter((b) => b.guestId === guest.id && b.status !== 'Cancelled')
    .toSorted((a, b) => b.checkIn.localeCompare(a.checkIn))
  return (
    <div className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-950">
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

function Price({ bill }: { bill: Bill }) {
  const lines: [ReactNode, number, boolean?][] = [
    [`Room, ${bill.nights} ${bill.nights === 1 ? 'night' : 'nights'}`, bill.room],
    ['Discount', -bill.discount],
    ['Extra bed', bill.extraBed],
    ...bill.extras.map((e): [ReactNode, number] => [e.description, e.amount]),
    ['CGST', bill.cgst],
    ['SGST', bill.sgst],
    ['Rounding', bill.rounding],
    ['Total', bill.total, true],
    ['Advance', -bill.received],
    ['Balance', bill.balance, true],
  ]
  return (
    <>
      <dl>
        {lines
          .filter(([, amount, always]) => amount !== 0 || always)
          .map(([label, amount, strong], i) => (
            <div key={i} className={`flex justify-between gap-4 py-1 ${strong ? 'font-semibold text-stone-900' : ''}`}>
              <dt>{label}</dt>
              <dd className="tabular-nums">{money(amount)}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-1 text-sm text-stone-600">Room GST is {bill.roomGstRate}% at this price per night.</p>
    </>
  )
}
