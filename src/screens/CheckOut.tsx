import { type FormEvent, useState } from 'react'
import { flushSync } from 'react-dom'
import SlideToConfirm from '@/components/kokonutui/slide-to-confirm.tsx'
import { GuestListPage } from '../filters.tsx'
import PrintedInvoice from '../Invoice.tsx'
import { loadInvoiceFont } from '../invoiceFont.ts'
import {
  addCharge,
  addDays,
  addPayment,
  type Bill,
  billFor,
  can,
  changeStay,
  chargedNights,
  chargeOverstay,
  checkOut,
  checkOutRefusal,
  checkOutRooms,
  correctEntry,
  counts,
  earlyCheckOut,
  type Entry,
  extraLines,
  freeUnits,
  groupOf,
  guestName,
  invoiceRooms,
  leaveEarly,
  listedService,
  money,
  numbersOf,
  overstay,
  pageFooter,
  parseRupees,
  payRooms,
  priceAfterMove,
  printTitle,
  refundDue,
  requestRefund,
  roomState,
  roomTypeOf,
  saveInvoiceDetails,
  shortDate,
  specsOf,
  waiveOverstay,
} from '../rules.ts'
import type { Booking, Correction, Data, Guest, Paise, PaymentMode, Role } from '../types.ts'
import { saveFile } from '../saveFile.ts'
import { Button, Card, ErrorNote, Field, Input, Label, MoneyInput, Page, Popup, PopupButtons, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']

export default function CheckOut({ bookingId, ...props }: ScreenProps & { bookingId?: string }) {
  const booking = props.data.bookings.find((b) => b.id === bookingId)
  return booking ? <BillPage key={booking.id} {...props} booking={booking} /> : <InHouse {...props} />
}

function InHouse({ data, go }: ScreenProps) {
  const today = data.settings.demoDate
  return (
    <GuestListPage
      data={data}
      title="Check-out"
      list={data.bookings.filter((b) => b.status === 'Checked-in')}
      end="checkOut"
      count={(n) => `${n} to check out`}
      none="No one is left to check out on this day."
      row={(b) => (
        <button
          type="button"
          onClick={() => go('check-out', b.id)}
          className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:bg-stone-50"
        >
          <span className="w-10 font-semibold">{b.unitId}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-stone-900">{guestName(data, b.guestId)}</span>
            <span className="text-sm text-stone-600">
              {roomTypeOf(data, b.unitId).name}, since {shortDate(b.checkIn)}
            </span>
          </span>
          {b.checkOut < today && <Label tone="amber">Due {shortDate(b.checkOut)}</Label>}
          <Balance amount={billFor(data, b).balance} />
        </button>
      )}
    />
  )
}

function Balance({ amount }: { amount: Paise }) {
  if (amount === 0) return <span className="text-emerald-800">Paid</span>
  return (
    <span className={`font-semibold tabular-nums ${amount > 0 ? 'text-red-800' : 'text-amber-800'}`}>
      {amount > 0 ? `${money(amount)} due` : `${money(-amount)} to return`}
    </span>
  )
}

function BillPage({ data, role, save, go, booking }: ScreenProps & { booking: Booking }) {
  const out = useAction(save)
  const bill = billFor(data, booking)
  const refusal = checkOutRefusal(data, booking.id)
  const staying = booking.status === 'Checked-in'
  const open = staying || booking.status === 'Confirmed'
  const guest = data.guests.find((g) => g.id === booking.guestId)!
  // Rooms that left together share one invoice, so any of them prints all of it
  const own = invoiceRooms(data, booking)
  const [printing, setPrinting] = useState<Booking[]>()
  const [making, setMaking] = useState(false)
  const [printError, setPrintError] = useState('')
  const [wrong, setWrong] = useState<Wrong>()
  const extraNights = overstay(data, booking)

  /** The paper has to hold the right rooms before it is printed or copied. */
  const print = async (rooms: Booking[]) => {
    flushSync(() => setPrinting(rooms))
    addEventListener('afterprint', () => setPrinting(undefined), { once: true })
    await printInvoice(rooms)
  }
  const download = async (rooms: Booking[]) => {
    flushSync(() => (setPrinting(rooms), setMaking(true), setPrintError('')))
    try {
      const { invoicePdf } = await import('../invoicePdf.ts')
      const name = fileName(rooms)
      saveFile(await invoicePdf(document.querySelector<HTMLElement>('#printed-invoice article')!, name, pageFooter(data, rooms)), `${name}.pdf`)
    } catch {
      setPrintError('The PDF could not be made. Print instead, and choose “Save as PDF” as the printer.')
    }
    setMaking(false)
    setPrinting(undefined)
  }

  return (
    <Page
      title={`${booking.unitId}, ${guestName(data, booking.guestId)}`}
      aside={<Button onClick={() => go('check-out')}>All guests</Button>}
    >
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Card title={`Bill for ${booking.id}`} aside={booking.status}>
          {booking.requests && (
            <p className="mb-3">
              <span className="font-semibold">Requests:</span> {booking.requests}
            </p>
          )}
          {booking.groupId && <GroupBills {...{ data, save, booking, go, making }} print={print} download={download} />}
          <BillLines data={data} booking={booking} bill={bill} onWrong={open ? setWrong : undefined} />
          {booking.closed?.invoiceNo && (
            <p className="mt-3 text-sm text-stone-600">
              Invoice {booking.closed.invoiceNo}, {shortDate(booking.closed.date)}
              {own.length > 1 && `, for rooms ${own.map((b) => b.unitId).join(', ')} together`}
            </p>
          )}
          <div className="mx-auto mt-4 max-w-72 space-y-2">
            <SlideToConfirm
              label={booking.status === 'Confirmed' ? 'Slide to print confirmation' : 'Slide to print bill'}
              confirmingLabel="Opening print"
              doneLabel="Done"
              onConfirm={() => print(own)}
            />
            <Button className="w-full" disabled={making} onClick={() => download(own)}>
              {making ? 'Making the PDF…' : 'Download PDF'}
            </Button>
          </div>
          <div className="mt-2">
            <ErrorNote>{printError}</ErrorNote>
          </div>
        </Card>

        <div className="space-y-4">
          {extraNights > 0 && <OverstayForm key={extraNights} data={data} booking={booking} nights={extraNights} save={save} />}
          {staying && (
            <Card>
              <Button
                look="primary"
                className="w-full"
                disabled={refusal !== null}
                onClick={() => out.run(checkOut(data, booking.id))}
              >
                {bill.balance > 0 ? `Check out: ${money(bill.balance)} due` : 'Check out'}
              </Button>
              {refusal && <p className="mt-2 text-sm text-stone-700">{refusal}</p>}
              <ErrorNote>{out.error}</ErrorNote>
            </Card>
          )}
          {booking.status === 'Checked-out' && (
            <Card>
              Checked out. {booking.unitId} is {roomState(data, booking.unitId).toLowerCase()} now.
            </Card>
          )}
          {refundDue(bill) > 0 && (
            <MoneyForm
              key={`refund-${bill.balance}`}
              title={role === 'Owner' ? 'Return money' : 'Request a refund'}
              button={role === 'Owner' ? 'Record refund' : 'Send to owner'}
              start={refundDue(bill)}
              onSave={(p) => requestRefund(data, booking.id, p, role)}
              save={save}
            />
          )}
          {open && bill.balance > 0 && (
            <MoneyForm
              key={`payment-${data.payments.length}-${bill.balance}`}
              title="Record a payment"
              button="Add payment"
              start={Math.max(0, bill.balance)}
              onSave={(p) => addPayment(data, booking.id, p)}
              save={save}
            />
          )}
          {open && <ChargeForm key={`charge-${data.charges.length}`} data={data} booking={booking} save={save} />}
          {staying && <StayForm key={`${booking.unitId}-${booking.checkOut}`} data={data} role={role} booking={booking} save={save} />}
          <InvoiceForm key={JSON.stringify([guest.address, guest.email, guest.gstin])} data={data} guest={guest} save={save} />
        </div>
      </div>
      {wrong && <WrongPopup {...{ data, role, save, wrong }} onClose={() => setWrong(undefined)} />}
      <PrintedInvoice data={data} bookings={printing ?? own} />
    </Page>
  )
}

/** Shown before check-out when the guest stayed longer than booked, so no night is forgotten. */
function OverstayForm({ data, booking, nights, save }: { data: Data; booking: Booking; nights: number; save: (next: Data) => Promise<boolean> }) {
  const action = useAction(save)
  const [waiving, setWaiving] = useState(false)
  const [reason, setReason] = useState('')
  const count = `${nights} extra ${nights === 1 ? 'night' : 'nights'}`
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.run(waiveOverstay(data, booking.id, reason))
  }
  return (
    <Card title={`Stayed ${count}`}>
      <div className="space-y-3">
        <p>
          This guest was due out on {shortDate(booking.checkOut)} and is still here. {nights === 1 ? 'That night is' : 'Those nights are'} not on the
          bill yet.
        </p>
        <Button look="primary" className="w-full" onClick={() => action.run(chargeOverstay(data, [booking.id]))}>
          Charge {count}
        </Button>
        {!waiving ? (
          <Button className="w-full" onClick={() => setWaiving(true)}>
            Do not charge
          </Button>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-3 border-t border-stone-200 pt-3">
            <Field label={`Why ${nights === 1 ? 'is it' : 'are they'} free?`}>
              <Input autoFocus autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">
              Leave {count} off the bill
            </Button>
          </form>
        )}
        <ErrorNote>{action.error}</ErrorNote>
      </div>
    </Card>
  )
}

type Wrong = Entry & { text: string }

/** Nothing is deleted: the line stays under the bill as cancelled, with the reason. */
function WrongPopup({ data, role, save, wrong, onClose }: Pick<ScreenProps, 'data' | 'role' | 'save'> & { wrong: Wrong; onClose: () => void }) {
  const action = useAction(save)
  const [reason, setReason] = useState('')
  const own = can(role, 'approve corrections')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(correctEntry(data, wrong, reason, role))) onClose()
  }
  return (
    <Popup title="Cancel a wrong entry" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-3">
        <p className="font-medium text-stone-900">{wrong.text}</p>
        <p>
          {own ? 'It will no longer count on this bill.' : 'It counts until the owner approves this.'} Then add the right one. If money really has to go
          back to the guest, record a refund instead.
        </p>
        <Field label="What was wrong?">
          <Input autoFocus autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>{own ? 'Cancel this entry' : 'Send to owner'}</PopupButtons>
      </form>
    </Popup>
  )
}

type GroupProps = Pick<ScreenProps, 'data' | 'save' | 'go'> & {
  booking: Booking
  making: boolean
  print: (rooms: Booking[]) => void
  download: (rooms: Booking[]) => void
}

/** Each room of a group has its own bill. These open the others, or deal with all of them at once. */
function GroupBills({ data, save, booking, go, making, print, download }: GroupProps) {
  const action = useAction(save)
  const [paying, setPaying] = useState(false)
  const rooms = groupOf(data, booking)
  const due = rooms.reduce((n, b) => n + billFor(data, b).balance, 0)
  // Rooms already closed or cancelled take no more payments
  const open = rooms.filter((b) => b.status === 'Checked-in' || b.status === 'Confirmed')
  const openDue = open.reduce((n, b) => n + Math.max(0, billFor(data, b).balance), 0)
  const staying = rooms.filter((b) => b.status === 'Checked-in')
  const early = staying.filter((b) => b.checkOut > earlyCheckOut(data, b))
  const late = staying.filter((b) => overstay(data, b) > 0)
  const printable = rooms.filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')

  const allLeaving = () => {
    let next = data
    for (const b of early) {
      const result = leaveEarly(next, b.id)
      if (!result.ok) return action.setError(result.reason)
      next = result.data
    }
    action.run({ ok: true, data: next })
  }
  return (
    <div className="mb-3 rounded-lg bg-primary-50 p-3 text-sm text-primary-dark">
      <p className="mb-2">
        {rooms.length} rooms booked together, {due > 0 ? `${money(due)} due in all` : due < 0 ? `${money(-due)} to return in all` : 'all paid'}.
        Each room has its own bill.
      </p>
      <div className="flex flex-wrap gap-2">
        {rooms.map((b) => (
          <Button key={b.id} disabled={b.id === booking.id} onClick={() => go('check-out', b.id)}>
            {b.unitId}
          </Button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-primary-100 pt-3">
        {openDue > 0 && open.length > 1 && (
          <Button look="primary" aria-expanded={paying} onClick={() => setPaying(!paying)}>
            Pay for all rooms
          </Button>
        )}
        {early.length > 1 && <Button onClick={allLeaving}>All leaving today</Button>}
        {late.length > 1 && (
          <Button onClick={() => action.run(chargeOverstay(data, late.map((b) => b.id)))}>Charge extra nights for {late.length} rooms</Button>
        )}
        {staying.length > 1 && (
          <Button onClick={() => action.run(checkOutRooms(data, staying.map((b) => b.id)))}>Check out all {staying.length} rooms</Button>
        )}
        {printable.length > 1 && (
          <>
            <Button disabled={making} onClick={() => download(printable)}>
              Download combined PDF
            </Button>
            <Button onClick={() => print(printable)}>Print combined</Button>
          </>
        )}
      </div>
      {action.error && (
        <div className="mt-3">
          <ErrorNote>{action.error}</ErrorNote>
        </div>
      )}
      {paying && openDue > 0 && (
        <div className="mt-3 text-base">
          <MoneyForm
            key={openDue}
            title="One payment for all rooms"
            button="Add payment"
            start={openDue}
            onSave={(p) => payRooms(data, open.map((b) => b.id), p)}
            save={save}
          />
        </div>
      )}
    </div>
  )
}

type LineProps = { label: string; amount: Paise; strong?: boolean; correction?: Correction; onWrong?: () => void }

function Line({ label, amount, strong, correction, onWrong }: LineProps) {
  return (
    <div className={`flex justify-between gap-4 py-1.5 ${strong ? 'font-semibold text-stone-900' : ''}`}>
      <dt className="min-w-0 wrap-anywhere">
        {label}
        {correction?.state === 'Requested' && <span className="block text-sm text-amber-800">Reported wrong, waiting for the owner: {correction.reason}</span>}
        {onWrong && correction?.state !== 'Requested' && (
          <button
            type="button"
            aria-label={`Wrong entry: ${label}`}
            className="ml-2 inline-flex min-h-8 cursor-pointer items-center text-sm text-primary underline hover:text-primary-dark"
            onClick={onWrong}
          >
            Wrong?
          </button>
        )}
      </dt>
      <dd className="shrink-0 tabular-nums">{money(amount)}</dd>
    </div>
  )
}

function BillLines({ data, booking, bill, onWrong }: { data: Data; booking: Booking; bill: Bill; onWrong?: (wrong: Wrong) => void }) {
  const mine = data.payments.filter((p) => p.bookingId === booking.id)
  const payments = mine.filter(counts)
  const charges = data.charges.filter((c) => c.bookingId === booking.id)
  const how = (p: (typeof mine)[number]) =>
    `${p.kind === 'Received' ? 'Paid' : 'Returned'}: ${[p.mode, p.reference, shortDate(p.date)].filter(Boolean).join(', ')}`
  const cancelled = [
    ...charges.filter((c) => !counts(c)).map((c) => ({ ...c, text: `${c.description}, ${shortDate(c.date)}` })),
    ...mine.filter((p) => !counts(p)).map((p) => ({ ...p, text: how(p) })),
  ]
  const report = (kind: Entry['kind'], id: string, text: string, amount: Paise) =>
    onWrong && (() => onWrong({ kind, id, text: `${text}, ${money(amount)}` }))
  const correctionOf = (id: string) => charges.find((c) => c.id === id)?.correction
  // One that was reported as wrong keeps its own line, so its label is not lost in a group
  const extras = [...extraLines(bill.extras.filter((e) => !correctionOf(e.id))), ...bill.extras.filter((e) => correctionOf(e.id))]
  const nights = `${bill.nights} ${bill.nights === 1 ? 'night' : 'nights'}`
  return (
    <dl className="divide-y divide-stone-200">
      {bill.nights > 0 && (
        <div className="pb-1">
          <Line
            label={`${roomTypeOf(data, booking.unitId).name}, ${booking.mealPlan.toLowerCase()}, ${nights} at ${money(booking.pricePerNight)}`}
            amount={bill.room}
          />
          {bill.discount > 0 && <Line label="Discount" amount={-bill.discount} />}
          {bill.extraBed > 0 && <Line label="Extra bed" amount={bill.extraBed} />}
          <Line label={`GST on room (${bill.roomGstRate}%)`} amount={bill.roomGst} />
        </div>
      )}
      {bill.extras.length > 0 && (
        <div className="py-1">
          {extras.map((e) => {
            // From "Bonfire × 3" one is cancelled at a time
            const one = bill.extras.find((x) => x.id === e.id)!
            return (
              <div key={e.id}>
                <Line
                  label={`${e.description}, ${shortDate(e.date)}`}
                  amount={e.amount}
                  correction={correctionOf(e.id)}
                  onWrong={report('charges', e.id, `${one.description}, ${shortDate(e.date)}`, one.amount)}
                />
                {e.gst > 0 && <Line label={`GST on ${e.description.toLowerCase()} (${e.gstRate}%)`} amount={e.gst} />}
              </div>
            )
          })}
        </div>
      )}
      <div className="py-1">
        {bill.rounding !== 0 && <Line label="Rounding" amount={bill.rounding} />}
        <Line label="Total" amount={bill.total} strong />
        <p className="pb-1.5 text-sm text-stone-600">
          Includes CGST {money(bill.cgst)} and SGST {money(bill.sgst)}
        </p>
      </div>
      <div className="pt-1">
        {payments.map((p) => {
          if (p.kind === 'Received' || p.approval === 'Approved')
            return (
              <Line
                key={p.id}
                label={how(p)}
                amount={p.kind === 'Received' ? -p.amount : p.amount}
                correction={p.correction}
                onWrong={report('payments', p.id, how(p), p.amount)}
              />
            )
          return (
            <p key={p.id} className="py-1.5 text-stone-600">
              Refund of {money(p.amount)} {p.approval === 'Requested' ? 'is waiting for the owner' : 'was rejected'}
            </p>
          )
        })}
        <Line label={bill.balance < 0 ? 'To return to guest' : 'Balance due'} amount={Math.abs(bill.balance)} strong />
      </div>
      {booking.waived && (
        <p className="py-2 text-sm text-stone-600">
          {bill.freeNights > 0 ? `${bill.freeNights} extra ${bill.freeNights === 1 ? 'night' : 'nights'}` : 'Extra nights'} to {shortDate(booking.waived.until)} not charged:{' '}
          {booking.waived.reason}
        </p>
      )}
      {cancelled.length > 0 && (
        <div className="py-2 text-sm text-stone-600">
          <p className="font-medium">Cancelled entries, not on the bill</p>
          <ul>
            {cancelled.map((c) => (
              <li key={c.id} className="wrap-anywhere">
                <s>
                  {c.text}, {money(c.amount)}
                </s>{' '}
                {c.correction!.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </dl>
  )
}

/** "Save as PDF" suggests the page title as the file name, so name the invoice while printing. */
async function printInvoice(rooms: Booking[]) {
  await loadInvoiceFont()
  const title = document.title
  document.title = fileName(rooms)
  addEventListener('afterprint', () => (document.title = title), { once: true })
  window.print()
}

/** An invoice number has slashes, which a file name cannot. */
function fileName(rooms: Booking[]): string {
  const title = printTitle(rooms)
  return `${title} ${(title === 'Tax Invoice' && rooms[0].closed?.invoiceNo?.replaceAll('/', '-')) || numbersOf(rooms)}`
}

function InvoiceForm({ data, guest, save }: { data: Data; guest: Guest; save: (next: Data) => Promise<boolean> }) {
  const action = useAction(save)
  const [address, setAddress] = useState(guest.address ?? '')
  const [email, setEmail] = useState(guest.email ?? '')
  const [gstin, setGstin] = useState(guest.gstin ?? '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.run(saveInvoiceDetails(data, guest.id, { address, email, gstin }))
  }
  return (
    <Card title="Invoice details" aside="Optional">
      <form onSubmit={submit} noValidate className="space-y-3">
        <Field label="Guest address">
          <Input autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Guest email">
          <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Guest GSTIN">
          <Input autoComplete="off" autoCapitalize="characters" value={gstin} onChange={(e) => setGstin(e.target.value)} />
        </Field>
        <p className="text-sm text-stone-600">Printed on all of this guest’s invoices.</p>
        <ErrorNote>{action.error}</ErrorNote>
        <Button
          type="submit"
          className="w-full"
          disabled={address === (guest.address ?? '') && email === (guest.email ?? '') && gstin === (guest.gstin ?? '')}
        >
          Save invoice details
        </Button>
      </form>
    </Card>
  )
}

type MoneyFormProps = {
  title: string
  button: string
  start: Paise
  onSave: (p: { amount: Paise; mode: PaymentMode; reference: string }) => ReturnType<typeof addPayment>
  save: (next: Data) => Promise<boolean>
}

function MoneyForm({ title, button, start, onSave, save }: MoneyFormProps) {
  const action = useAction(save)
  const [amount, setAmount] = useState(start ? String(start / 100) : '')
  const [mode, setMode] = useState<PaymentMode>('Cash')
  const [reference, setReference] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const paise = parseRupees(amount)
    if (paise === null) return action.setError('Enter the amount in rupees')
    action.run(onSave({ amount: paise, mode, reference }))
  }
  return (
    <Card title={title}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)">
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
          <Field label="Mode">
            <Select options={modes} value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)} />
          </Field>
        </div>
        {mode !== 'Cash' && (
          <Field label="Reference (optional)">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        )}
        <ErrorNote>{action.error}</ErrorNote>
        <Button type="submit" className="w-full">
          {button}
        </Button>
      </form>
    </Card>
  )
}

const other = 'Other'

function ChargeForm({ data, booking, save }: { data: Data; booking: Booking; save: (next: Data) => Promise<boolean> }) {
  const { extras } = data.settings
  const action = useAction(save)
  const [picked, setPicked] = useState(extras[0]?.name ?? other)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState(extras[0] ? String(extras[0].price / 100) : '')
  const extra = extras.find((e) => e.name === picked)

  const pick = (next: string) => {
    setPicked(next)
    const found = extras.find((e) => e.name === next)
    setAmount(found ? String(found.price / 100) : '')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const paise = parseRupees(amount)
    if (paise === null) return action.setError('Enter the amount in rupees')
    // The plan assumes 18% for extras that are not on the list.
    action.run(addCharge(data, booking.id, { description: extra?.name ?? name, amount: paise, gstRate: extra?.gstRate ?? 18 }))
  }
  // A listed service typed by hand, such as 'Dinner × 3', keeps the rate on the list
  const rate = (extra ?? listedService(data.settings, name.replace(/\s+/g, ' ').trim()))?.gstRate ?? 18
  return (
    <Card title="Add a charge">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Charge">
            <Select options={[...extras.map((e) => e.name), other]} value={picked} onChange={(e) => pick(e.target.value)} />
          </Field>
          <Field label="Amount before GST (₹)">
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
        </div>
        {!extra && (
          <Field label="What is it for?">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <p className="text-sm text-stone-600">{rate}% GST is added.</p>
        <ErrorNote>{action.error}</ErrorNote>
        {/* The second click of a double-click must not charge the guest twice */}
        <Button type="submit" className="w-full" onClick={(e) => e.detail > 1 && e.preventDefault()}>
          Add charge
        </Button>
      </form>
    </Card>
  )
}

function StayForm({ data, role, booking, save }: { data: Data; role: Role; booking: Booking; save: (next: Data) => Promise<boolean> }) {
  const action = useAction(save)
  const today = data.settings.demoDate
  const [until, setUntil] = useState(addDays(booking.checkOut > today ? booking.checkOut : today, 1))
  // Set only after the guest's own unit was refused for the longer stay.
  const [offered, setOffered] = useState<string[]>([])

  const early = earlyCheckOut(data, booking)
  const earlyNights = chargedNights({ ...booking, checkOut: early })
  const dearer = offered.some((unitId) => priceAfterMove(data, booking, unitId, role) !== booking.pricePerNight)

  const extend = async () => {
    if (until <= booking.checkOut) return action.setError(`Choose a date after ${shortDate(booking.checkOut)}`)
    if (await action.run(changeStay(data, booking.id, { checkOut: until }, role))) return
    const units = freeUnits(data, today, until, booking.adults + booking.children, booking.id, booking.extraBedPerNight > 0)
    setOffered(units.filter((u) => u.id !== booking.unitId && roomState(data, u.id) === 'Clean').map((u) => u.id))
  }

  return (
    <Card title="Change the stay" aside={`Until ${shortDate(booking.checkOut)}`}>
      <div className="space-y-3">
        {booking.checkOut > early && (
          <Button className="w-full" onClick={() => action.run(leaveEarly(data, booking.id))}>
            Leaving today: charge {earlyNights} {earlyNights === 1 ? 'night' : 'nights'}
          </Button>
        )}
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <Field label="Staying until">
              <Input
                type="date"
                min={addDays(booking.checkOut, 1)}
                value={until}
                onChange={(e) => {
                  setUntil(e.target.value)
                  setOffered([])
                  action.setError('')
                }}
              />
            </Field>
          </div>
          <Button onClick={extend}>Extend</Button>
        </div>
        <ErrorNote>{action.error}</ErrorNote>
        {offered.length > 0 && (
          <div>
            <p className="mb-2">
              Move to a free unit until {shortDate(until)}, at the same price per night{dearer && ', except where a dearer room shows its own price'}:
            </p>
            <div className="flex flex-wrap gap-2">
              {offered.map((unitId) => {
                const price = priceAfterMove(data, booking, unitId, role)
                return (
                  <Button key={unitId} onClick={() => action.run(changeStay(data, booking.id, { unitId, checkOut: until }, role))}>
                    {[unitId, ...specsOf(data, unitId)].join(', ')}
                    {price !== booking.pricePerNight && ` · ${money(price)} a night`}
                  </Button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}
