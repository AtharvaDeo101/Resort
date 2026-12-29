// The printed invoice, or "Reservation confirmation" before the guest arrives. A4, one page for a normal stay.
// Only what the app has on record is shown: no payment times and no cancellation policy.

import '@fontsource-variable/montserrat/wght.css'
import { BedDouble, Check, LogIn, LogOut, type LucideIcon, Mail, MapPin, Phone, ReceiptText } from 'lucide-react'
import { type ReactNode, useEffect } from 'react'
import { createPortal } from 'react-dom'
import magnumOpus from './assets/magnum-opus-logo.png'
import { formatDate } from './dates.ts'
import { loadInvoiceFont } from './invoiceFont.ts'
import { screenLogo } from './logos.ts'
import { fullMobile } from './newBooking.ts'
import {
  amountInWords,
  type Bill,
  billFor,
  clockTime,
  counts,
  extraLines,
  groupOf,
  nightsBetween,
  numbersOf,
  pageFooter,
  printTitle,
  resortGstin,
  roomTypeOf,
  shortDate,
} from './rules.ts'
import type { Booking, Data, Paise, Percent } from './types.ts'

const plain = (amount: Paise) =>
  (amount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rupees = (amount: Paise) => `${amount < 0 ? '-' : ''}₹${plain(Math.abs(amount))}`
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** More than one booking when rooms booked together are printed on one paper. */
type InvoiceProps = { data: Data; bookings: Booking[] }

/** Sits outside the app, so printing shows only the invoice whatever screen is around it. */
export default function PrintedInvoice(props: InvoiceProps) {
  const { data, bookings } = props
  // Nothing on screen uses the font, so without this the first print could fall back to another one.
  useEffect(() => void loadInvoiceFont(), [])
  // The browser draws the footer in the page margin, so it is on every page of a long invoice.
  const footer = JSON.stringify(pageFooter(data, bookings))
  const small = "font: 500 7pt 'Montserrat Variable', Montserrat, sans-serif; color: #6b7672"
  return createPortal(
    <div id="printed-invoice" className="hidden print:block">
      <style>{`
        @page {
          size: A4;
          margin: 14mm 0 14mm;
          @bottom-left { content: ${footer}; margin-left: 16mm; white-space: nowrap; ${small} }
          @bottom-right { content: "Page " counter(page) " of " counter(pages); margin-right: 16mm; ${small} }
        }
        /* The header runs to the top edge of the paper. invoicePdf.ts does the same. */
        @page :first { margin-top: 0 }
        @media print { html { font-size: 16px } #root { display: none } }
      `}</style>
      <Invoice {...props} />
    </div>,
    document.body,
  )
}

function Invoice({ data, bookings }: InvoiceProps) {
  const [b] = bookings
  const rooms = bookings.map((booking) => ({ booking, bill: billFor(data, booking) }))
  const bills = rooms.map((r) => r.bill)
  const add = (pick: (bill: Bill) => Paise) => bills.reduce((n, bill) => n + pick(bill), 0)
  const guest = data.guests.find((g) => g.id === b.guestId)
  const { resortName, resort, website, checkInTime, checkOutTime } = data.settings
  const title = printTitle(bookings)
  const invoiceNo = title === 'Tax Invoice' ? b.closed?.invoiceNo : undefined
  const confirmed = bookings.every((x) => x.status === 'Confirmed')
  const others = groupOf(data, b).filter((x) => !bookings.includes(x))
  const checkIn = bookings.reduce((first, x) => (x.checkIn < first ? x.checkIn : first), b.checkIn)
  const checkOut = bookings.reduce((last, x) => (x.checkOut > last ? x.checkOut : last), b.checkOut)
  const adults = bookings.reduce((n, x) => n + x.adults, 0)
  const children = bookings.reduce((n, x) => n + x.children, 0)

  const services = add((bill) => bill.extras.reduce((n, e) => n + e.amount, 0))
  const discount = add((bill) => bill.discount)
  const subtotal = add((bill) => bill.room + bill.extraBed) + services
  const rounding = add((bill) => bill.rounding)
  const balance = add((bill) => bill.balance)
  const total = add((bill) => bill.total)
  const refunded = add((bill) => bill.refunded)
  const received = add((bill) => bill.received)
  const nights = nightsBetween(checkIn, checkOut)
  const gst = gstByRate(bills)
  // One rate can be named beside CGST and SGST. With more, the GST table lists them.
  const half = gst.length === 1 ? ` at ${gst[0].rate / 2}%` : ''

  const payments = data.payments
    .filter((p) => counts(p) && bookings.some((x) => x.id === p.bookingId) && (p.kind === 'Received' || p.approval === 'Approved'))
    .toSorted((x, y) => x.date.localeCompare(y.date))

  return (
    // As tall as the first page, so the closing lines sit at the bottom of it.
    // Solid colours only: invoicePdf.ts copies them as they are, without see-through ones.
    <article className="flex min-h-[282mm] flex-col font-[Montserrat_Variable,Montserrat,sans-serif] text-[10.5px] leading-[1.55] font-medium text-[#26302d] [print-color-adjust:exact]">
      <header className="flex min-h-[43mm] items-start gap-7 border-b-[3px] border-secondary bg-primary-50 px-[16mm]">
        {/* A ribbon from the top edge, hanging a little below the header */}
        <div className="relative -mb-[5mm] flex w-[46mm] shrink-0 items-center justify-center self-stretch rounded-b-2xl bg-primary-dark px-4 pt-[4mm]">
          <img src={screenLogo(resort)} alt="" className="h-auto max-h-[36mm] w-full object-contain" />
        </div>
        <div className="min-w-0 flex-1 pt-[10mm] pb-3 wrap-anywhere">
          <p className="text-[20px] leading-tight font-bold text-primary-dark">{resortName}</p>
          <address className="mt-2.5 text-[9.5px] leading-[1.65] not-italic">
            {resort.address.split('\n').map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p>{resort.phones.join(', ')}</p>
            {resort.email && <p>{resort.email}</p>}
            {website && <p>{website}</p>}
            <p className="mt-1 font-bold text-primary-dark">GST No. {resortGstin(data.settings)}</p>
          </address>
        </div>
        <div className="shrink-0 pt-[10mm] pb-3 text-right">
          <h1 className="max-w-44 text-[20px] leading-none font-bold text-[#96560f]">{title}</h1>
          <dl className="mt-3 text-[10px]">
            {invoiceNo && (
              <>
                <dt className={muted}>Invoice no.</dt>
                <dd className="mb-1 text-[11px] font-bold text-primary-dark">{invoiceNo}</dd>
              </>
            )}
            <dt className={muted}>{confirmed ? 'Reservation' : 'Booking'} no.</dt>
            <dd className="font-semibold">{numbersOf(bookings)}</dd>
            <dt className={`mt-1 ${muted}`}>Date</dt>
            <dd className="font-semibold">{formatDate((title !== 'Combined bill' && b.closed?.date) || data.settings.demoDate)}</dd>
          </dl>
        </div>
      </header>

      <div className="flex flex-1 flex-col px-[16mm] pt-[9mm]">
        {/* The stay as a journey, from arrival to departure */}
        <section className="rounded-xl border border-[#cfdedb] px-4 pt-3 pb-2.5">
          <div className="flex items-center gap-4">
            <End icon={LogIn} name="Check-in" date={formatDate(checkIn)} time={checkInTime && `After ${clockTime(checkInTime)}`} />
            <div className="h-px flex-1 bg-[#9fbdb9]" />
            <p className="rounded-full bg-secondary px-3 py-1 font-bold whitespace-nowrap text-primary-dark">{count(nights, 'night')}</p>
            <div className="h-px flex-1 bg-[#9fbdb9]" />
            <End icon={LogOut} name="Check-out" date={formatDate(checkOut)} time={checkOutTime && `Before ${clockTime(checkOutTime)}`} />
          </div>
          <div className="mt-2.5 flex items-start justify-between gap-6 border-t border-[#dfe7e5] pt-2">
            <p className="flex items-start gap-2">
              <BedDouble className="mt-px size-3.5 shrink-0 text-primary" />
              <span className="font-semibold">
                {rooms.length === 1 ? `Room ${b.unitId}, ${roomTypeOf(data, b.unitId).name}` : `Rooms ${bookings.map((x) => x.unitId).join(', ')}`}
              </span>
            </p>
            <p className="shrink-0">{`${count(adults, 'adult')}${children ? `, ${count(children, 'child', 'children')}` : ''}`}</p>
          </div>
          {others.length > 0 && <p className={muted}>{`Booked with ${others.map((x) => `${x.unitId} (${x.id})`).join(', ')}`}</p>}
        </section>

        <div className="mt-3 grid grid-cols-[1fr_84mm] gap-3">
          <section className="rounded-xl border border-[#cfdedb] px-4 py-3">
            <h2 className="font-semibold text-primary">{confirmed ? 'Reserved for' : 'Billed to'}</h2>
            <p className="mt-0.5 mb-2 text-[15px] leading-tight font-bold wrap-anywhere text-primary-dark">{guest?.name}</p>
            <div className="space-y-1">
              {guest && <Detail icon={Phone}>{fullMobile(guest.mobile)}</Detail>}
              {guest?.email && <Detail icon={Mail}>{guest.email}</Detail>}
              {guest?.address && <Detail icon={MapPin}>{guest.address}</Detail>}
              {guest?.gstin && <Detail icon={ReceiptText}>{`GSTIN ${guest.gstin}`}</Detail>}
            </div>
          </section>
          <section className="rounded-xl bg-primary-dark px-4 py-3 text-[#ffffff]">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold text-[#cfe3e1]">Grand total</h2>
              <p className="flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-[9.5px] font-bold text-primary-dark">
                {balance === 0 && <Check className="size-3" strokeWidth={3} />}
                <span>{balance === 0 ? 'Paid in full' : balance > 0 ? 'Payment due' : 'Refund due'}</span>
              </p>
            </div>
            <p className="mt-1 text-[25px] leading-tight font-bold tabular-nums">{rupees(total)}</p>
            <p className="text-[9.5px] text-[#cfe3e1]">{amountInWords(total)}</p>
            <dl className="mt-2 border-t border-[#3d6d69] pt-1.5">
              <Sum label="Received" amount={received} />
              {refunded > 0 && <Sum label="Returned to guest" amount={-refunded} />}
              <Sum label={balance < 0 ? 'To return to guest' : 'Balance due'} amount={Math.abs(balance)} strong />
            </dl>
          </section>
        </div>

        <section className="mt-4">
          <Heading>Rooms and services</Heading>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="relative isolate">
                <Th first>Description</Th>
                <Th>Date</Th>
                <Th right>Nights</Th>
                <Th right>Rate (₹)</Th>
                <Th right>GST</Th>
                <Th right>Amount (₹)</Th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <RoomLines
                  key={r.booking.id}
                  data={data}
                  {...r}
                  heading={
                    rooms.length === 1
                      ? undefined
                      : [`Room ${r.booking.unitId}`, r.booking.id, title === 'Combined bill' && r.booking.closed?.invoiceNo && `invoice ${r.booking.closed.invoiceNo}`]
                          .filter(Boolean)
                          .join(', ')
                  }
                />
              ))}
            </tbody>
          </table>
        </section>

        <div className="mt-3 grid break-inside-avoid grid-cols-[1fr_84mm] items-start gap-3">
          <div>{gst.length > 0 && <GstTable rows={gst} />}</div>
          <dl className="rounded-xl border border-[#cfdedb] px-4 pt-2.5 pb-3">
            <Sum label="Subtotal" amount={subtotal} />
            {discount > 0 && <Sum label="Discount" amount={-discount} />}
            {discount > 0 && <Sum label="Taxable amount" amount={subtotal - discount} />}
            <Sum label={`CGST${half}`} amount={add((bill) => bill.cgst)} />
            <Sum label={`SGST${half}`} amount={add((bill) => bill.sgst)} />
            {rounding !== 0 && <Sum label="Rounding" amount={rounding} />}
            <div className="mt-1.5 border-t-2 border-primary-dark pt-1.5 text-[12px] text-primary-dark">
              <Sum label="Grand total" amount={total} strong />
            </div>
          </dl>
        </div>

        <section className="mt-4">
          <Heading>Payments</Heading>
          {payments.length === 0 ? (
            <p>No payment has been recorded yet.</p>
          ) : (
            <table className="w-full tabular-nums">
              <thead>
                <tr className="relative isolate">
                  <Th first>Date</Th>
                  <Th>Payment</Th>
                  <Th>Reference</Th>
                  <Th right>Amount (₹)</Th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="break-inside-avoid border-b border-[#dfe7e5]">
                    <td className="w-[26mm] py-1.5 pl-3 normal-nums">{shortDate(p.date)}</td>
                    <td className="py-1.5 pl-3">
                      {`${p.kind === 'Refunded' ? 'Refund to guest' : p.date < checkIn ? 'Advance' : 'Payment'} by ${p.mode === 'Bank' ? 'bank transfer' : p.mode === 'UPI' ? 'UPI' : p.mode.toLowerCase()}`}
                    </td>
                    <td className={`max-w-50 py-1.5 pl-3 normal-nums wrap-anywhere ${muted}`}>{p.reference}</td>
                    <td className="py-1.5 pr-3 pl-3 text-right font-semibold">{plain(p.kind === 'Refunded' ? -p.amount : p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

      {confirmed && (
        <section className="mt-4 break-inside-avoid rounded-xl bg-[#fdf3df] px-4 py-3">
          <Heading>Before you arrive</Heading>
          <p>Please bring a photo ID for every adult. Any balance is paid at the front desk before check-out.</p>
        </section>
      )}

      {/* Never alone on a last page: what stands above it comes along */}
      <footer className="mt-auto break-inside-avoid break-before-avoid pt-4">
        <p className="text-[12px] font-semibold text-primary-dark">
          {confirmed ? `We look forward to welcoming you to ${resortName}.` : `Thank you for choosing ${resortName}.`}
        </p>
        <div className="mt-2 flex items-center justify-between gap-4 border-t border-[#d9dfdc] pt-2 text-[8.5px] text-[#6b7672]">
          <p>This is a computer-generated document. No signature is required.</p>
          <p className="flex items-center gap-2">
            Powered by Magnum Opus Business Solutions
            <img src={magnumOpus} alt="" className="h-6 w-auto" />
          </p>
        </div>
      </footer>
      </div>
    </article>
  )
}

/** One room's part of the table. Its number is shown only when there is more than one. */
function RoomLines({ data, booking: b, bill, heading }: { data: Data; booking: Booking; bill: Bill; heading?: string }) {
  const stayed = bill.nights > 0
  return (
    <>
      {(stayed || heading) && <GroupRow>{heading ?? 'Room charges'}</GroupRow>}
      {stayed && (
        <Item
          name={`${roomTypeOf(data, b.unitId).name}, ${b.mealPlan.toLowerCase()}`}
          date={`${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}`}
          nights={bill.nights}
          rate={b.pricePerNight}
          gst={bill.roomGstRate}
          amount={bill.room}
        />
      )}
      {bill.extraBed > 0 && (
        <Item name="Extra bed" date="" nights={bill.nights} rate={b.extraBedPerNight} gst={bill.roomGstRate} amount={bill.extraBed} />
      )}
      {bill.freeNights > 0 && b.waived && (
        <Item name="Extra nights, not charged" date={`to ${shortDate(b.waived.until)}`} nights={bill.freeNights} rate={0} gst={bill.roomGstRate} amount={0} />
      )}
      {bill.extras.length > 0 && !heading && <GroupRow>{stayed ? 'Additional services' : 'Charges'}</GroupRow>}
      {extraLines(bill.extras).map((e) => (
        <Item key={e.id} name={e.description} date={shortDate(e.date)} gst={e.gstRate} amount={e.amount} />
      ))}
      {!stayed && bill.extras.length === 0 && <GroupRow>No charges</GroupRow>}
    </>
  )
}

/** Taxable amount and GST for each rate on the bills, lowest rate first. */
function gstByRate(bills: Bill[]) {
  const lines: { rate: Percent; taxable: Paise; gst: Paise }[] = bills.flatMap((bill) => [
    ...bill.extras.map((e) => ({ rate: e.gstRate, taxable: e.amount, gst: e.gst })),
    ...(bill.nights > 0 ? [{ rate: bill.roomGstRate, taxable: bill.room - bill.discount + bill.extraBed, gst: bill.roomGst }] : []),
  ])
  return [...new Set(lines.map((l) => l.rate))]
    .toSorted((a, b) => a - b)
    .map((rate) => {
      const same = lines.filter((l) => l.rate === rate)
      return {
        rate,
        taxable: same.reduce((n, l) => n + l.taxable, 0),
        gst: same.reduce((n, l) => n + l.gst, 0),
      }
    })
}

const muted = 'text-[#6b7672]'

/** One end of the stay. */
function End({ icon: Icon, name, date, time }: { icon: LucideIcon; name: string; date: string; time?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-100 text-primary-dark">
        <Icon className="size-4" />
      </div>
      <div>
        <p className={`text-[9.5px] ${muted}`}>{name}</p>
        <p className="text-[12px] leading-tight font-bold whitespace-nowrap text-primary-dark">{date}</p>
        {time && <p className={`text-[9.5px] ${muted}`}>{time}</p>}
      </div>
    </div>
  )
}

const Detail = ({ icon: Icon, children }: { icon: LucideIcon; children: string }) => (
  <p className="flex items-start gap-2">
    <Icon className="mt-0.5 size-3 shrink-0 text-primary" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </p>
)

const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-1.5 flex break-after-avoid items-center gap-2 text-[11.5px] font-bold text-primary-dark">
    <span className="h-3 w-1 rounded-full bg-secondary" />
    <span>{children}</span>
  </h2>
)

/** The first one also draws the coloured bar behind the whole row, so no joins show between the headings. */
const Th = ({ first, right, children }: { first?: boolean; right?: boolean; children: ReactNode }) => (
  <th
    className={`py-1.5 pl-3 text-[9.5px] font-semibold whitespace-nowrap text-primary-dark last:pr-3 ${right ? 'text-right' : 'text-left'}`}
  >
    {first && <span className="absolute inset-0 -z-10 rounded-lg bg-primary-100" />}
    {children}
  </th>
)

const GroupRow = ({ children }: { children: ReactNode }) => (
  <tr className="break-after-avoid">
    <td colSpan={6} className="pt-2 pb-0.5 pl-3 font-bold normal-nums text-primary">
      {children}
    </td>
  </tr>
)

type ItemProps = { name: string; date: string; nights?: number; rate?: Paise; gst: Percent; amount: Paise }

function Item({ name, date, nights, rate, gst, amount }: ItemProps) {
  const cell = 'py-1.5 pl-3 text-right whitespace-nowrap'
  return (
    <tr className="break-inside-avoid border-b border-[#dfe7e5]">
      <td className="py-1.5 pl-3 normal-nums wrap-anywhere">{name}</td>
      <td className="py-1.5 pl-3 normal-nums whitespace-nowrap">{date}</td>
      <td className={cell}>{nights}</td>
      <td className={cell}>{rate !== undefined && plain(rate)}</td>
      <td className={cell}>{`${gst}%`}</td>
      <td className={`${cell} pr-3 font-semibold`}>{plain(amount)}</td>
    </tr>
  )
}

function Sum({ label, amount, strong }: { label: string; amount: Paise; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-0.5 ${strong ? 'font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="whitespace-nowrap tabular-nums">{rupees(amount)}</dd>
    </div>
  )
}

function GstTable({ rows }: { rows: ReturnType<typeof gstByRate> }) {
  const cell = 'py-1 text-right first:text-left'
  return (
    <section className="rounded-xl bg-primary-50 px-4 pt-3 pb-2">
      <h2 className="mb-1 font-bold text-primary-dark">GST summary (₹)</h2>
      <table className="w-full text-[9.5px] tabular-nums">
        <thead>
          <tr className={muted}>
            {['Rate', 'Taxable', 'CGST', 'SGST'].map((head) => (
              <th key={head} className={`${cell} font-medium`}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rate} className="border-t border-[#cfdedb]">
              <td className={cell}>{`${r.rate}%`}</td>
              {[r.taxable, r.gst / 2, r.gst / 2].map((amount, i) => (
                <td key={i} className={cell}>
                  {plain(amount)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
