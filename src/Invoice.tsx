// The printed invoice, or "Reservation confirmation" before the guest arrives. A4, one page for a normal stay.
// Only what the app has on record is shown: no payment times and no cancellation policy.

import '@fontsource-variable/montserrat/wght.css'
import { type ReactNode, useEffect } from 'react'
import { createPortal } from 'react-dom'
import magnumOpus from './assets/magnum-opus-logo.png'
import { formatDate } from './dates.ts'
import { loadInvoiceFont } from './invoiceFont.ts'
import { paperLogo } from './logos.ts'
import { fullMobile } from './newBooking.ts'
import {
  amountInWords,
  type Bill,
  billFor,
  clockTime,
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
  const invoiceNo = title === 'Tax invoice' ? b.closed?.invoiceNo : undefined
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
  const gst = gstByRate(bills)
  // One rate can be named beside CGST and SGST. With more, the GST table lists them.
  const half = gst.length === 1 ? ` at ${gst[0].rate / 2}%` : ''

  const payments = data.payments
    .filter((p) => bookings.some((x) => x.id === p.bookingId) && (p.kind === 'Received' || p.approval === 'Approved'))
    .toSorted((x, y) => x.date.localeCompare(y.date))

  return (
    // As tall as the printable page, so the closing lines sit at the bottom of it.
    <article className="flex min-h-[268mm] flex-col px-[16mm] font-[Montserrat_Variable,Montserrat,sans-serif] text-[10.5px] leading-[1.55] font-medium text-[#26302d] [print-color-adjust:exact]">
      <header className="flex items-start gap-7 border-b-2 border-primary-dark pb-5">
        {/* The same logo as on screen, in dark green for white paper */}
        <img src={paperLogo(resort)} alt="" className="h-31 w-auto max-w-[52mm] shrink-0 object-contain" />
        <div className="flex-1 pt-1">
          <p className="text-[19px] leading-none font-bold text-primary-dark">{resortName}</p>
          <address className="mt-2.5 text-[9.5px] leading-[1.65] not-italic">
            {resort.address.split('\n').map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p>{resort.phones.join(', ')}</p>
            <p>{[resort.email, website].filter(Boolean).join('  |  ')}</p>
            <p className="mt-1 font-semibold">GST No. {resortGstin(data.settings)}</p>
          </address>
        </div>
        <div className="shrink-0 pt-1 text-right">
          <h1 className="max-w-44 text-[19px] leading-none font-semibold text-primary-dark">{title}</h1>
          <dl className="mt-3 text-[10px]">
            {invoiceNo && (
              <>
                <dt className="text-[#6b7672]">Invoice no.</dt>
                <dd className="mb-1.5 font-semibold">{invoiceNo}</dd>
              </>
            )}
            <dt className="text-[#6b7672]">{confirmed ? 'Reservation' : 'Booking'} no.</dt>
            <dd className="font-semibold">{numbersOf(bookings)}</dd>
            <dt className="mt-1.5 text-[#6b7672]">Date</dt>
            <dd className="font-semibold">{formatDate((title !== 'Combined bill' && b.closed?.date) || data.settings.demoDate)}</dd>
          </dl>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-10 py-5">
        <section>
          <Heading>{confirmed ? 'Reserved for' : 'Billed to'}</Heading>
          <p className="text-[13px] font-semibold">{guest?.name}</p>
          {guest?.address && <p className="wrap-anywhere">{guest.address}</p>}
          <p>{guest && fullMobile(guest.mobile)}</p>
          {guest?.email && <p className="wrap-anywhere">{guest.email}</p>}
          {guest?.gstin && <p>GSTIN {guest.gstin}</p>}
        </section>
        <section>
          <Heading>Stay</Heading>
          <dl className="grid grid-cols-[22mm_1fr]">
            {[
              rooms.length === 1 ? ['Room', `${b.unitId}, ${roomTypeOf(data, b.unitId).name}`] : ['Rooms', bookings.map((x) => x.unitId).join(', ')],
              ['Check-in', `${formatDate(checkIn)}${checkInTime ? `, after ${clockTime(checkInTime)}` : ''}`],
              ['Check-out', `${formatDate(checkOut)}${checkOutTime ? `, before ${clockTime(checkOutTime)}` : ''}`],
              ['Duration', count(nightsBetween(checkIn, checkOut), 'night')],
              ['Guests', `${count(adults, 'adult')}${children ? `, ${count(children, 'child', 'children')}` : ''}`],
              ...(others.length ? [['Booked with', others.map((x) => `${x.unitId} (${x.id})`).join(', ')]] : []),
            ].map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-[#6b7672]">{name}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <table className="w-full tabular-nums">
        <thead>
          <tr className="border-y border-primary-dark text-[9.5px] text-primary-dark">
            <Th>Description</Th>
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

      <div className="mt-1 grid break-inside-avoid grid-cols-[1fr_76mm] gap-10 border-t border-primary-dark pt-4">
        <div className="space-y-4">
          <section>
            <Heading>Amount in words</Heading>
            <p>{amountInWords(total)}</p>
          </section>
          {gst.length > 0 && <GstTable rows={gst} />}
        </div>
        <dl>
          <Sum label="Subtotal" amount={subtotal} />
          {discount > 0 && <Sum label="Discount" amount={-discount} />}
          {discount > 0 && <Sum label="Taxable amount" amount={subtotal - discount} />}
          <Sum label={`CGST${half}`} amount={add((bill) => bill.cgst)} />
          <Sum label={`SGST${half}`} amount={add((bill) => bill.sgst)} />
          {rounding !== 0 && <Sum label="Rounding" amount={rounding} />}
          <div className="my-2 flex items-baseline justify-between gap-3 border-y-2 border-primary-dark py-2 text-primary-dark">
            <dt className="text-[12px] font-bold">Grand total</dt>
            <dd className="text-[16px] leading-none font-bold tabular-nums">{rupees(total)}</dd>
          </div>
          <Sum label="Received" amount={add((bill) => bill.received)} />
          {refunded > 0 && <Sum label="Returned to guest" amount={-refunded} />}
          <Sum label={balance < 0 ? 'To return to guest' : 'Balance due'} amount={Math.abs(balance)} strong />
        </dl>
      </div>

      <section className="mt-5 break-inside-avoid">
        <Heading>Payments</Heading>
        {payments.length === 0 ? (
          <p>No payment has been recorded yet.</p>
        ) : (
          <table className="w-full tabular-nums">
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="break-inside-avoid border-t border-[#d9dfdc]">
                  <td className="w-[26mm] py-1.5">{shortDate(p.date)}</td>
                  <td className="py-1.5">
                    {p.kind === 'Refunded' ? 'Refund to guest' : p.date < checkIn ? 'Advance' : 'Payment'} by {p.mode === 'Bank' ? 'bank transfer' : p.mode === 'UPI' ? 'UPI' : p.mode.toLowerCase()}
                  </td>
                  <td className="max-w-50 py-1.5 wrap-anywhere text-[#6b7672]">{p.reference && `Ref. ${p.reference}`}</td>
                  <td className="py-1.5 text-right font-semibold">{rupees(p.kind === 'Refunded' ? -p.amount : p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {confirmed && (
        <section className="mt-5 break-inside-avoid">
          <Heading>Before you arrive</Heading>
          <p>Please bring a photo ID for every adult. Any balance is paid at the front desk before check-out.</p>
        </section>
      )}

      <footer className="mt-auto break-inside-avoid pt-6">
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
      {bill.extras.length > 0 && !heading && <GroupRow>{stayed ? 'Additional services' : 'Charges'}</GroupRow>}
      {bill.extras.map((e) => (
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

const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-1.5 break-after-avoid text-[10.5px] font-bold text-primary-dark">{children}</h2>
)

const Th = ({ right, children }: { right?: boolean; children: ReactNode }) => (
  <th className={`py-2 pl-3 font-semibold whitespace-nowrap first:pl-0 ${right ? 'text-right' : 'text-left'}`}>{children}</th>
)

const GroupRow = ({ children }: { children: ReactNode }) => (
  <tr className="break-after-avoid">
    <td colSpan={6} className="pt-2.5 pb-0.5 font-bold text-primary-dark">
      {children}
    </td>
  </tr>
)

type ItemProps = { name: string; date: string; nights?: number; rate?: Paise; gst: Percent; amount: Paise }

function Item({ name, date, nights, rate, gst, amount }: ItemProps) {
  const cell = 'py-1.5 pl-3 text-right whitespace-nowrap'
  return (
    <tr className="break-inside-avoid border-b border-[#d9dfdc] last:border-b-0">
      <td className="py-1.5 wrap-anywhere">{name}</td>
      <td className="py-1.5 pl-3 whitespace-nowrap">{date}</td>
      <td className={cell}>{nights}</td>
      <td className={cell}>{rate !== undefined && plain(rate)}</td>
      <td className={cell}>{`${gst}%`}</td>
      <td className={`${cell} font-semibold`}>{plain(amount)}</td>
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
    <section>
      <Heading>GST summary (₹)</Heading>
      <table className="w-full text-[9.5px] tabular-nums">
        <thead>
          <tr className="text-[#6b7672]">
            {['Rate', 'Taxable', 'CGST', 'SGST'].map((head) => (
              <th key={head} className={`${cell} font-medium`}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rate} className="border-t border-[#d9dfdc]">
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
