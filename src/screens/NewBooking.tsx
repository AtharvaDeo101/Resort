import { Check } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import AICheckout from '@/components/kokonutui/ai-checkout.tsx'
import scene from '../assets/resort.jpg'
import RoomRings from '../RoomRings.tsx'
import { loadDraft, saveDraft } from '../data.ts'
import {
  badMobile,
  bedsFor,
  cleanMobile,
  createStay,
  datesRefusal,
  guestsByMobile,
  isGuestMobile,
  nextBookingId,
  previewBill,
  roomsRefusal,
  splitStay,
  type Stay,
} from '../newBooking.ts'
import { noFilters, photoOf } from '../roomLook.ts'
import {
  addDays,
  isDate,
  MAX_AHEAD,
  type Bill,
  checkGuestDetails,
  type DiscountKind,
  discountRefusal,
  findClash,
  money,
  occupant,
  parsePercent,
  parseRupees,
  roomHolds,
  roomRefusal,
  roomTypeOf,
  shortDate,
  takesExtraBed,
} from '../rules.ts'
import type { BookingSource, MealPlan, PaymentMode, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote } from '../ui.tsx'
import { DetailsStep, GuestStep, RoomStep, ServicesStep, SummaryStep } from './BookingSteps.tsx'
import { useAction } from './props.ts'

const steps = ['Guest', 'Booking details', 'Rooms', 'Services', 'Summary']
const last = steps.length - 1

const startForm = ({ data, params }: Pick<ScreenProps, 'data' | 'params'>) => {
  const today = data.settings.demoDate
  // The date comes from the address, where anything can be typed: only a real day from today on is used
  const asked = params.date ?? ''
  const checkIn = isDate(asked) && asked >= today && asked <= addDays(today, MAX_AHEAD) ? asked : today
  const guest = data.guests.find((g) => g.id === params.guest)
  return {
    mobile: guest?.mobile ?? '',
    /** The saved guest that was picked. One match is picked by itself. */
    guestId: guest?.id,
    /** Someone new on a number that is already saved. */
    isNew: false,
    name: '',
    email: '',
    address: '',
    gstin: '',
    notes: '',
    adults: 1,
    children: 0,
    checkIn,
    checkOut: addDays(checkIn, 1),
    rooms: 1,
    source: 'Phone' as BookingSource,
    mealPlan: 'Room only' as MealPlan,
    unitIds: data.units.some((u) => u.id === params.unit) ? [params.unit] : ([] as string[]),
    quantities: {} as Record<string, number>,
    extraBeds: [] as string[],
    discountIn: 'Amount' as DiscountKind,
    discount: '',
    requests: '',
    advance: '',
    mode: 'UPI' as PaymentMode,
    reference: '',
  }
}
export type BookingForm = ReturnType<typeof startForm>

type Draft = { form: BookingForm; step: number; filters: typeof noFilters }

/** What was typed before leaving this screen, unless a guest, room or date was just picked for a new one. */
function openDraft({ data, params }: Pick<ScreenProps, 'data' | 'params'>): (Draft & { moved?: true }) | null {
  const draft = Object.keys(params).length ? null : loadDraft<Draft>()
  if (!draft || typeof draft.form !== 'object' || draft.form === null) return null
  const fresh = startForm({ data, params })
  const form = { ...fresh, ...draft.form }
  // Rooms and services may have been removed in Settings since it was typed
  const isRoom = (id: string) => data.units.some((u) => u.id === id)
  if (!Array.isArray(form.unitIds) || !Array.isArray(form.extraBeds) || typeof form.quantities !== 'object' || !isDate(form.checkIn) || !isDate(form.checkOut)) return null
  form.unitIds = form.unitIds.filter(isRoom)
  form.extraBeds = form.extraBeds.filter(isRoom)
  form.quantities = Object.fromEntries(Object.entries(form.quantities ?? {}).filter(([name]) => data.settings.extras.some((e) => e.name === name)))
  // Left since an earlier day: the stay starts today, and still ends when it was going to if that is later
  if (form.checkIn >= fresh.checkIn) return { ...draft, form }
  Object.assign(form, { checkIn: fresh.checkIn, checkOut: form.checkOut > fresh.checkIn ? form.checkOut : fresh.checkOut })
  return { ...draft, form, moved: true }
}

export default function NewBooking({ data, params, go, save }: ScreenProps) {
  const today = data.settings.demoDate
  const { extras, discountLimit } = data.settings
  const action = useAction(save)
  const [draft] = useState(() => openDraft({ data, params }))
  const [form, setForm] = useState(() => draft?.form ?? startForm({ data, params }))
  // Kept here, so they are still set on coming back to the rooms
  const [filters, setFilters] = useState(draft?.filters ?? noFilters)
  const [step, setStep] = useState(draft?.step ?? 0)
  const [resumed, setResumed] = useState(draft !== null)
  const untouched = useRef(JSON.stringify(startForm({ data, params })))
  useEffect(() => {
    if (JSON.stringify(form) !== untouched.current) saveDraft({ form, step, filters })
  }, [form, step, filters])
  const startAgain = () => {
    const fresh = startForm({ data, params })
    untouched.current = JSON.stringify(fresh)
    setForm(fresh)
    setFilters(noFilters)
    setStep(0)
    setResumed(false)
    action.setError('')
  }
  const heading = useRef<HTMLHeadingElement>(null)
  const top = useRef<HTMLDivElement>(null)

  const change = (next: Partial<BookingForm>) => {
    action.setError('')
    setForm((now) => ({ ...now, ...next }))
  }

  const mobile = cleanMobile(form.mobile)
  const matches = isGuestMobile(mobile) ? guestsByMobile(data, mobile) : []
  const guest = form.isNew ? undefined : (matches.find((g) => g.id === form.guestId) ?? (matches.length === 1 ? matches[0] : undefined))

  const byPercent = form.discountIn === 'Percentage'
  const discount = form.discount.trim() === '' ? 0 : byPercent ? parsePercent(form.discount) : parseRupees(form.discount)
  const advance = form.advance.trim() === '' ? 0 : parseRupees(form.advance)
  const { email, address, gstin, notes } = form
  const typed: Stay = {
    ...form,
    guestId: guest?.id,
    name: guest ? '' : form.name,
    details: { email, address, gstin, notes },
    discountPerNight: 0,
    ...(byPercent ? { discountPercent: discount ?? 0 } : { discountInAll: discount ?? 0 }),
    // No food: a booking started before it was taken off this page may still hold some
    extras: extras.filter((e) => !e.food).map((extra) => ({ extra, quantity: form.quantities[extra.name] ?? 0 })),
    advance: advance ? { amount: advance, mode: form.mode, reference: form.mode === 'Cash' ? '' : form.reference } : null,
  }

  // A room can take one guest more than it holds, on an extra bed. That bed is added by itself.
  const known = form.unitIds.every((id) => data.units.some((u) => u.id === id))
  const stay: Stay = { ...typed, extraBeds: known ? bedsFor(data, typed) : [] }

  const largest = Math.max(1, ...data.units.map((u) => roomHolds(data, u.id, takesExtraBed(data, u.id))))
  const people = form.adults + form.children
  const badDates = datesRefusal(data, form.checkIn, form.checkOut)
  const freeUntil = (checkOut: string) =>
    form.unitIds.every((id) => data.units.some((u) => u.id === id) && !findClash(data, id, form.checkIn, checkOut))
  const priced = !badDates && form.unitIds.length > 0 && freeUntil(form.checkOut)
  const bills = priced ? splitStay(data, stay).map((room) => previewBill(data, room)) : []
  const roomPrice = bills.reduce((n, b) => n + b.room, 0)

  /** Why this step is not finished, or null when it is. */
  const problem = (index: number): string | null => {
    if (index === 0) {
      if (!isGuestMobile(mobile)) return badMobile
      if (guest) return null
      if (matches.length && !form.isNew) return 'Choose which guest this is'
      if (!form.name.trim()) return 'Enter the guest’s name'
      const same = matches.find((g) => g.name.toLowerCase() === form.name.trim().toLowerCase())
      if (same) return `${same.name} is already saved with this number. Choose the saved guest`
      const checked = checkGuestDetails({ email, address, gstin })
      return checked.ok ? null : checked.reason
    }
    if (index === 1) {
      if (badDates) return badDates
      if (form.adults < form.rooms) return 'Each room needs at least one adult'
      const needed = Math.ceil(people / largest)
      return form.rooms < needed ? `${people} guests need at least ${needed} rooms` : null
    }
    if (index === 2) return roomsRefusal(data, stay)
    if (index === 3) {
      if (discount === null) return byPercent ? 'Enter the discount as a number from 0 to 100' : 'Enter the discount in rupees'
      // The rooms share an amount fairly, so together they are within the limit when each one is
      return discountRefusal(roomPrice, bills.reduce((n, b) => n + b.discount, 0), discountLimit)
    }
    return advance === null ? 'Enter the advance in rupees' : null
  }
  /** The first step before this one that still needs something. */
  const stuckBefore = (index: number) => steps.findIndex((_, i) => i < index && problem(i) !== null)

  const show = (index: number) => {
    setStep(index)
    action.setError('')
  }
  /** Back is always allowed. Forward stops at the first step that needs something, and says what. */
  const open = (index: number) => {
    const stuck = index > step ? stuckBefore(index) : -1
    if (stuck === -1) return show(index)
    setStep(stuck)
    action.setError(problem(stuck)!)
  }

  const shownBefore = useRef(step)
  useEffect(() => {
    if (shownBefore.current === step) return
    shownBefore.current = step
    top.current?.scrollIntoView()
    heading.current?.focus({ preventScroll: true })
  }, [step])

  const finish = async (then: 'calendar' | 'check-in') => {
    const stuck = steps.findIndex((_, i) => problem(i) !== null)
    if (stuck !== -1) {
      setStep(stuck)
      return action.setError(problem(stuck)!)
    }
    // Stop before saving: the guest in the room has to leave first. A dirty room can be cleaned at check-in.
    const taken = then === 'check-in' && form.unitIds.find((id) => occupant(data, id))
    if (taken) return action.setError(roomRefusal(data, taken)!)
    const id = nextBookingId(data)
    if (!(await action.run(createStay(data, stay)))) return
    saveDraft(null)
    go(then, id)
  }

  const shared = { data, form, change, beds: stay.extraBeds }
  const price = bills.length > 0 && (
    <Price
      bills={bills}
      stay={stay}
      title={bills.length === 1 ? `${roomTypeOf(data, form.unitIds[0]).name} ${form.unitIds[0]}` : `${bills.length} rooms: ${form.unitIds.join(', ')}`}
      photo={photoOf(roomTypeOf(data, form.unitIds[0]).id)}
      canAdd={freeUntil(addDays(form.checkOut, 1))}
      onNights={(nights) => change({ checkOut: addDays(form.checkIn, nights) })}
    />
  )

  return (
    <>
      {/* Everything is placed from the bottom of the pinned bar, however tall that is. --under is just inside its lower edge */}
      <div className="relative h-[calc(var(--bar)+4.75rem)] [--under:calc(var(--bar)-0.25rem)] md:h-[calc(var(--bar)+5.75rem)] md:[--under:calc(var(--bar)-1.2rem)]">
        {/* Taller than its title: it goes on behind the steps, down to the middle of the first box of the Guest step.
            That box sits lower than on the other steps, to show more of the photo, so the photo is as much taller there. */}
        <div
          className={`absolute inset-x-0 top-0 overflow-hidden bg-primary-dark ${
            step === 0
              ? '-bottom-[19.25rem] sm:-bottom-[16.25rem] md:-bottom-[18.25rem] lg:-bottom-[15.75rem]'
              : '-bottom-[16.25rem] sm:-bottom-[13.25rem] md:-bottom-[12.25rem] lg:-bottom-[9.75rem]'
          }`}
        >
          {/* Starts just under the pinned bar, so the sign shows. A mirrored copy fills the strip behind the bar. */}
          <div className="absolute inset-x-0 top-(--under) bottom-0">
            <img src={scene} alt="" className="absolute size-full -translate-y-full -scale-y-100 object-cover object-[35%_18%]" />
            <img src={scene} alt="" className="absolute size-full object-cover object-[35%_18%]" />
          </div>
          <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/45 to-black/10" />
        </div>
        <div className="relative mx-auto flex h-full max-w-7xl items-center px-4 pt-(--under) pb-6 text-white">
          <h1 className="text-2xl font-bold md:text-4xl">New booking</h1>
          <RoomRings data={data} byTitle />
        </div>
      </div>

      <div ref={top} className="relative mx-auto -mt-5 max-w-7xl scroll-mt-2 space-y-4 px-4 pb-4 text-stone-800">
        <Steps step={step} reached={(i) => i <= step || stuckBefore(i) === -1} open={open} />

        {resumed && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary-100 bg-primary-50 px-4 py-2 text-primary-dark">
            <span>This is the booking you had started.{draft?.moved && ' Its check-in day has passed, so it now starts today. Check the dates.'}</span>
            <Button
              onClick={() => {
                saveDraft(null)
                startAgain()
              }}
            >
              Start again
            </Button>
          </div>
        )}
        <form
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (step === last) finish('calendar')
            else open(step + 1)
          }}
          className={`grid items-start gap-4 ${step === 0 ? 'pt-18 md:pt-30' : 'pt-6 lg:grid-cols-[minmax(0,1fr)_19rem]'}`}
        >
          <div className="min-w-0 space-y-4">
            <h2 ref={heading} tabIndex={-1} className="sr-only">
              {steps[step]}
            </h2>
            {step === 0 && <GuestStep {...shared} save={save} guest={guest} matches={matches} largest={largest} />}
            {step === 1 && <DetailsStep {...shared} badDates={form.checkOut ? badDates : null} />}
            {step === 2 && <RoomStep {...shared} filters={filters} setFilters={setFilters} />}
            {step === 3 && <ServicesStep {...shared} price={bills.length ? roomPrice : undefined} />}
            {step === last && <SummaryStep {...shared} guest={guest} stay={stay} bills={bills} edit={show} />}
            {/* Stays in view beside a long list of rooms, above the menu on a phone */}
            <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-10 space-y-2 rounded-xl border border-stone-200 bg-white p-3 shadow-box md:bottom-3">
              <ErrorNote>{action.error}</ErrorNote>
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={step === 0} onClick={() => open(step - 1)}>
                  Previous
                </Button>
                <span className="mr-auto hidden px-2 text-sm text-stone-600 sm:block">
                  {step === 2 && `${form.unitIds.length} of ${form.rooms} chosen${form.unitIds.length ? `: ${form.unitIds.join(', ')}` : ''}`}
                </span>
                {step === last && form.checkIn === today && <Button onClick={() => finish('check-in')}>Save and check in</Button>}
                <Button type="submit" look="primary" className="ml-auto min-w-28 sm:ml-0">
                  {step === last ? 'Save booking' : 'Next'}
                </Button>
              </div>
            </div>
          </div>
          {step > 0 && (
            <aside aria-label="Price" className={`min-w-0 lg:sticky lg:top-(--bar) ${step === last ? '' : 'hidden lg:block'}`}>
              <Card title={step === last ? 'Price' : 'Price so far'}>{price || <p>Choose a room to see the price.</p>}</Card>
            </aside>
          )}
        </form>
      </div>
    </>
  )
}

function Steps({ step, reached, open }: { step: number; reached: (i: number) => boolean; open: (i: number) => void }) {
  return (
    <nav aria-label="Booking steps" className="rounded-xl border border-stone-200 bg-white p-2 shadow-box">
      <ol className="grid grid-cols-5 gap-1">
        {steps.map((name, i) => (
          <li key={name}>
            <button
              type="button"
              aria-current={i === step ? 'step' : undefined}
              disabled={!reached(i)}
              onClick={() => open(i)}
              className="group flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center enabled:hover:bg-stone-100 disabled:cursor-not-allowed aria-[current=step]:bg-primary-50 md:flex-row md:gap-2"
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                  i === step ? 'bg-primary text-white' : i < step ? 'bg-primary-100 text-primary-dark' : 'bg-stone-200 text-stone-700'
                }`}
              >
                {i < step ? <Check aria-hidden className="size-4" /> : i + 1}
              </span>
              <span className="text-xs leading-tight group-aria-[current=step]:font-semibold group-aria-[current=step]:text-primary-dark max-sm:sr-only md:text-sm">
                {name}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="px-1 pt-1 text-center text-sm text-stone-600 sm:hidden">
        Step {step + 1} of {steps.length}: {steps[step]}
      </p>
    </nav>
  )
}

type PriceProps = {
  bills: Bill[]
  stay: Stay
  title: string
  photo?: string
  canAdd: boolean
  onNights: (nights: number) => void
}

/** Every room's bill added up, so the total is exactly what the saved bills come to. */
function Price({ bills, stay, title, photo, canAdd, onNights }: PriceProps) {
  const add = (pick: (b: Bill) => number) => bills.reduce((n, b) => n + pick(b), 0)
  const line = (label: string, amount: number) => ({ label, value: money(amount), amount })
  const used = (lines: ReturnType<typeof line>[]) => lines.filter((l) => l.amount !== 0)
  const received = add((b) => b.received)
  const rates = [...new Set(bills.map((b) => b.roomGstRate))].toSorted((a, b) => a - b)
  return (
    <AICheckout
      title={title}
      subtitle={`${shortDate(stay.checkIn)} to ${shortDate(stay.checkOut)}, ${stay.mealPlan.toLowerCase()}`}
      photo={photo}
      nights={bills[0].nights}
      canAdd={canAdd}
      onNights={onNights}
      lines={used([
        line(bills.length === 1 ? 'Room' : 'Rooms', add((b) => b.room)),
        line('Discount', -add((b) => b.discount)),
        line('Extra bed', add((b) => b.extraBed)),
        ...bills.flatMap((b) => b.extras.map((e) => line(e.description, e.amount))),
        line('CGST', add((b) => b.cgst)),
        line('SGST', add((b) => b.sgst)),
        line('Rounding', add((b) => b.rounding)),
      ])}
      total={money(add((b) => b.total))}
      after={received ? [line(`${stay.advance!.mode} advance`, -received), line('Balance', add((b) => b.balance))] : []}
      note={`Room GST is ${rates.join('% and ')}% at ${bills.length === 1 ? 'this price' : 'these prices'} per night.`}
    />
  )
}
