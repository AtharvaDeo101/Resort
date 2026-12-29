// A plain sentence for everything that changed between two saves, so the owner can see what was done and when.

import { guestName, money, shortDate } from './rules.ts'
import type { Booking, Correction, Data, Job, LogEntry, Payment } from './types.ts'

/** Enough for many months, and small beside the records themselves. */
const most = 2000

type Row = { id: string }

function compare<T extends Row>(before: T[], after: T[]) {
  if (before === after) return { added: [], removed: [], changed: [] }
  const old = new Map(before.map((x) => [x.id, x]))
  const now = new Set(after.map((x) => x.id))
  return {
    added: after.filter((x) => !old.has(x.id)),
    removed: before.filter((x) => !now.has(x.id)),
    changed: after.flatMap((to) => {
      const from = old.get(to.id)
      return from && from !== to && JSON.stringify(from) !== JSON.stringify(to) ? [{ from, to }] : []
    }),
  }
}

function bookingChange(data: Data, from: Booking, to: Booking): string {
  const who = `${to.id}, ${guestName(data, to.guestId)}`
  if (from.status !== to.status) return `${who}: ${to.status.toLowerCase()}${to.closed?.invoiceNo ? `, invoice ${to.closed.invoiceNo}` : ''}`
  // Before the dates: letting nights off moves the check-out too, and the reason is what matters
  if (to.waived && from.waived?.until !== to.waived.until) return `${who}: extra nights to ${shortDate(to.waived.until)} not charged, ${to.waived.reason}`
  if (from.unitId !== to.unitId || from.checkIn !== to.checkIn || from.checkOut !== to.checkOut)
    return `${who}: now ${to.unitId}, ${shortDate(to.checkIn)} to ${shortDate(to.checkOut)}, was ${from.unitId}, ${shortDate(from.checkIn)} to ${shortDate(from.checkOut)}${to.pricePerNight !== from.pricePerNight ? `, price now ${money(to.pricePerNight)} a night` : ''}`
  return `${who}: booking details changed`
}

const paymentText = (p: Payment) =>
  p.kind === 'Received'
    ? `${p.bookingId}: ${money(p.amount)} received by ${p.mode}`
    : `${p.bookingId}: refund of ${money(p.amount)} ${p.approval.toLowerCase()}`

/** Written in supabase/setup.sql too, for the shared database. */
const correctionText = (what: string, { state, reason }: Correction) =>
  `${what} ${{ Requested: 'reported wrong', Approved: 'cancelled', Rejected: 'kept, correction rejected' }[state]}: ${reason}`
const corrected = (from: { correction?: Correction }, to: { correction?: Correction }) => to.correction && from.correction?.state !== to.correction.state

export function changes(before: Data, after: Data): string[] {
  const lines: string[] = []
  const bookings = compare(before.bookings, after.bookings)
  for (const b of bookings.added) lines.push(`${b.id}, ${guestName(after, b.guestId)}: booked ${b.unitId}, ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}`)
  for (const { from, to } of bookings.changed) lines.push(bookingChange(after, from, to))

  const payments = compare(before.payments, after.payments)
  for (const p of payments.added) lines.push(paymentText(p))
  for (const { from, to } of payments.changed) lines.push(corrected(from, to) ? correctionText(paymentText(to), to.correction!) : paymentText(to))
  const charges = compare(before.charges, after.charges)
  for (const { from, to } of charges.changed)
    if (corrected(from, to)) lines.push(correctionText(`${to.bookingId}: ${to.description}, ${money(to.amount)}`, to.correction!))
  for (const c of charges.added) lines.push(`${c.bookingId}: ${c.description}, ${money(c.amount)} added to the bill`)

  // Names only. The numbers on an ID never go in here.
  const scans = compare(before.idDocuments, after.idDocuments)
  for (const d of scans.added) lines.push(`${d.bookingId}: ${d.idType} of ${d.name} scanned`)
  for (const d of scans.removed) lines.push(`${d.bookingId}: scanned ${d.idType} of ${d.name} deleted`)

  const guests = compare(before.guests, after.guests)
  for (const { to } of guests.changed) lines.push(`Guest details of ${to.name} changed`)

  const units = compare(before.units, after.units)
  for (const u of units.added) lines.push(`Room ${u.id} added`)
  for (const u of units.removed) lines.push(`Room ${u.id} removed`)
  const cleaned = units.changed.filter(({ from, to }) => from.clean !== to.clean || from.cleaning !== to.cleaning)
  for (const { to } of cleaned) lines.push(`Room ${to.id} ${to.clean ? 'marked clean' : to.cleaning ? 'being cleaned' : 'marked dirty'}`)
  const others = units.changed.length - cleaned.length
  if (others) lines.push(`${others} ${others === 1 ? 'room' : 'rooms'} changed in Settings`)

  const repairs = compare(before.repairBlocks, after.repairBlocks)
  for (const r of repairs.added) lines.push(`${r.unitId} blocked for repair: ${r.reason}`)
  for (const r of repairs.removed) lines.push(`Repair of ${r.unitId} ended`)
  for (const { to } of repairs.changed) lines.push(to.done ? `Repair of ${to.unitId} ended` : `Repair of ${to.unitId} now ready on ${shortDate(to.to)}`)

  const jobs = compare(before.jobs, after.jobs)
  const jobText = (j: Job) => `${j.kind} of ${j.unitId} ${j.finished ? 'finished by' : j.started ? 'started by' : 'given to'} ${after.staff.find((s) => s.id === j.staffId)?.name ?? 'staff'}`
  for (const j of [...jobs.added, ...jobs.changed.map((c) => c.to)]) lines.push(jobText(j))
  for (const j of jobs.removed) lines.push(`${j.kind} of ${j.unitId} taken back`)

  const itemName = (id: string) => after.stockItems.find((s) => s.id === id)?.name ?? 'Stock'
  for (const m of compare(before.stockMovements, after.stockMovements).added) lines.push(`${itemName(m.itemId)}: ${m.reason.toLowerCase()}, ${Math.abs(m.quantity)}`)
  const staff = compare(before.staff, after.staff)
  for (const p of [...staff.added, ...staff.changed.map((c) => c.to)]) lines.push(`Staff record of ${p.name} saved`)
  if (before.attendance !== after.attendance) lines.push('Attendance marked')

  if (before.settings.scannerOff !== after.settings.scannerOff) lines.push(`ID scanning switched ${after.settings.scannerOff ? 'off' : 'on'}`)
  else if (JSON.stringify([before.settings, before.roomTypes]) !== JSON.stringify([after.settings, after.roomTypes])) lines.push('Prices, GST or resort settings changed')
  if (JSON.stringify(before.roomSpecs) !== JSON.stringify(after.roomSpecs)) lines.push('Room specifications changed')
  return lines
}

export const withLog = (data: Data, texts: string[], who: Omit<LogEntry, 'text'>): Data =>
  texts.length ? { ...data, log: [...data.log, ...texts.map((text) => ({ ...who, text }))].slice(-most) } : data
