import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { allRecords, type Change, changedRecords, type Loaded, toData, withChanges } from '../src/records.ts'
import {
  addAdult, addStockItem, addUnit, freeUnits, markAttendance, removeSpec, roomState, roomTypeOf, saveIdDocument, saveInvoiceDetails, saveSpec, saveStaff, saveUnit, setSpecRooms, setTwoSided,
  addCharge, addDays, addPayment, billFor, blockForRepair, cancelBooking, cancelRooms, changeStay, chargeOverstay, checkIn, checkOut, checkOutRooms, clearRecords, correctEntry,
  decideCorrection, decideRefund, dropJob, editBooking, endRepair, giveJob, leaveEarly, markRoom, moveRepair, payRooms, recordStock, removeUnit, requestRefund, type Result, saveSettings, startCleaning, startJob,
  setScanner, waiveOverstay,
} from '../src/rules.ts'
import { createStay, nextBookingId } from '../src/newBooking.ts'
import { saveGuest } from '../src/guests.ts'
import { deviceToday } from '../src/dates.ts'
import { propertyOf, saveLayout } from '../src/property.ts'
import { sampleData } from '../src/sample.ts'
import type { Booking, Charge, Data, Payment, Role } from '../src/types.ts'
import { localDatabase } from './local.ts'

const today = '2026-12-25'
const fixToday = `create or replace function private.today() returns date language sql stable as $$ select date '${today}' $$`
let base: Awaited<ReturnType<typeof localDatabase>>
let owner = ''
let desk = ''
let stranger = ''

before(async () => {
  base = await localDatabase()
  await base.db.exec(fixToday)
  owner = await base.addLogin('owner@example.com')
  desk = await base.addLogin('desk@example.com')
  stranger = await base.addLogin('new@example.com')
  await base.db.query(`select private.make_owner('Owner@Example.com', 'Test Owner')`)
  await base.call(owner, 'save_person', { p_id: desk, p_name: 'Test Desk', p_role: 'Receptionist', p_active: true })
})

const load = async (user: string, since = 0) => base.call<Loaded>(user, 'load_changes', { p_since: since })
const open = async (user: string): Promise<Data> => {
  const loaded = await load(user)
  return toData(withChanges(new Map(), loaded), loaded.log, today, loaded.revision)!
}
const send = (user: string, seen: number, changes: Change[], replace = false, note = '') =>
  base.call<Loaded>(user, 'save_changes', { p_seen: seen, p_changes: changes, p_replace: replace, p_note: note })
const fresh = async () => {
  await send(owner, 0, allRecords(sampleData(today)), true, 'Sample')
}
const must = (result: Result): Data => {
  assert.ok(result.ok, result.ok ? '' : result.reason)
  return result.data
}
const save = (user: string, from: Data, next: Data) => send(user, from.revision!, changedRecords(from, next))
const stay = (unitId: string, name = 'New Guest', from = 40) => ({
  mobile: '5550007777', name, source: 'Phone' as const, checkIn: addDays(today, from), checkOut: addDays(today, from + 2), adults: 1, children: 0,
  mealPlan: 'Room only' as const, rooms: 1, unitIds: [unitId], discountPerNight: 0, extraBeds: [], extras: [], advance: null,
})
const housed = (d: Data) => d.bookings.find((b) => b.status === 'Checked-in' && b.unitId === 'E5')!

test('everything comes back exactly as it went in, in the same order', async () => {
  await fresh()
  const { log, revision, ...got } = await open(owner)
  const { log: _, ...sent } = sampleData(today)
  assert.deepEqual(got, JSON.parse(JSON.stringify(sent)))
  assert.ok(revision! > 0)
  assert.equal(log.at(-1)?.name, 'Test Owner')
})

test('nobody without a place on the list can read or save anything', async () => {
  await assert.rejects(load(stranger), /no access/)
  await assert.rejects(send(stranger, 0, []), /no access/)
  await assert.rejects(base.call(stranger, 'list_people'), /no access/)
  for (const f of ['load_changes(0)', "save_changes(0, '[]')", 'list_people()', "can_delete_scan('a', 'b')"])
    await assert.rejects(base.as(null, `select public.${f}`), /permission denied/)
  for (const user of [stranger, desk, owner]) {
    for (const table of ['records', 'people', 'activity']) await assert.rejects(base.as(user, `select * from private.${table}`), /permission denied/)
    await assert.rejects(base.as(user, `select private.make_owner('new@example.com', 'Me')`), /permission denied/)
  }
})

test('a receptionist does the daily work, and only what changed is sent on', async () => {
  await fresh()
  const start = await open(desk)
  const booked = must(createStay(start, stay('107')))
  const answer = await save(desk, start, booked)
  assert.deepEqual(answer.records.map(([kind]) => kind).toSorted(), ['bookings', 'guests'])
  let d = await open(desk)
  assert.equal(d.bookings.at(-1)?.unitId, '107')
  for (const step of [
    (x: Data) => addCharge(x, housed(x).id, { description: 'Bonfire', amount: 80000, gstRate: 18 }),
    (x: Data) => addPayment(x, housed(x).id, { amount: 1000, mode: 'Cash', reference: '' }),
    (x: Data) => requestRefund(x, x.bookings.find((b) => b.status === 'Checked-in' && b.unitId === '101')!.id, { amount: 1, mode: 'Cash', reference: '' }, 'Receptionist'),
    (x: Data) => startCleaning(x, '204'),
    (x: Data) => markRoom(x, '204', true),
    (x: Data) => blockForRepair(x, 'E9', today, addDays(today, 1), 'Tap'),
    (x: Data) => endRepair(x, x.repairBlocks.at(-1)!.id),
    (x: Data) => recordStock(x, x.stockItems[0].id, 1, 'Used', 'Receptionist'),
  ]) {
    const result = step(d)
    if (!result.ok) {
      assert.match(result.reason, /refund|paid|return/i) // Only the refund step may have nothing to give back
      continue
    }
    await save(desk, d, result.data)
    d = await open(desk)
  }
})

test('the server itself keeps a receptionist out of the owner’s work', async () => {
  await fresh()
  const d = await open(desk)
  assert.deepEqual([d.attendance, d.log], [[], []])
  // Who works here is needed to give out cleaning, but not their numbers
  assert.ok(d.staff.length && d.staff.every((s) => s.name && s.mobile === ''))
  assert.ok((await open(owner)).staff.every((s) => s.mobile))
  const asOwner: Role = 'Owner'
  const tries: [Data | Result, RegExp][] = [
    [saveSettings(d, { ...d.settings, discountLimit: 90 }, d.roomTypes, asOwner), /Only the owner/],
    [{ ...d, units: d.units.map((u) => (u.id === '101' ? { ...u, roomTypeId: 't3' } : u)) }, /Only the owner/],
    [removeUnit(d, 'E40', asOwner), /Only the owner/],
    [decideRefund(d, d.payments.find((p) => p.kind === 'Refunded' && p.approval === 'Requested')!.id, true, asOwner), /Only the owner/],
    [recordStock(d, d.stockItems[0].id, 5, 'Stock in', asOwner), /Only the owner/],
    [{ ...d, payments: d.payments.map((p, i) => (i ? p : { ...p, amount: 1 })) }, /cannot be changed/],
    [{ ...d, payments: d.payments.slice(1) }, /Only the owner/],
    [{ ...d, charges: d.charges.slice(1) }, /cannot be taken off/],
    [{ ...d, payments: [...d.payments, { id: 'p999', bookingId: housed(d).id, date: today, amount: 100, mode: 'Cash', reference: '', kind: 'Refunded', approval: 'Approved' }] }, /Only the owner/],
  ]
  for (const [next, reason] of tries) await assert.rejects(save(desk, d, 'ok' in next ? must(next) : next), reason)
  await assert.rejects(send(desk, d.revision!, allRecords(d), true), /Only the owner/)
  await assert.rejects(base.call(desk, 'list_people'), /Only the owner/)
  await assert.rejects(base.call(desk, 'save_person', { p_id: desk, p_name: 'Me', p_role: 'Owner', p_active: true }), /Only the owner/)
  assert.deepEqual((await open(desk)).payments, d.payments)
})

test('two computers cannot book the same room, take the same payment or change the same booking', async () => {
  await fresh()
  const one = await open(desk)
  const two = await open(owner)
  const booked = must(createStay(one, stay('107')))
  await save(desk, one, booked)
  // The same booking number, the usual case
  await assert.rejects(save(owner, two, must(createStay(two, stay('107', 'Other Guest')))), /Someone else changed this/)
  // Even with the number after that one, the room rule holds
  const other = must(createStay(two, stay('107', 'Other Guest', 41)))
  const number = nextBookingId(booked)
  const renamed = changedRecords(two, other).map(([k, id, r]): Change => (k === 'bookings' ? [k, number, { ...r, id: number, guestId: 'g1' }] : [k, `${id}9`, { ...r, id: `${id}9` }]))
  await assert.rejects(send(owner, two.revision!, renamed), /That room was booked/)

  const a = await open(desk)
  const b = await open(owner)
  const pay = (x: Data) => must(addPayment(x, housed(x).id, { amount: 100, mode: 'Cash', reference: '' }))
  await save(desk, a, pay(a))
  await assert.rejects(save(owner, b, pay(b)), /Someone else changed this/)
  await assert.rejects(save(owner, b, must(checkOutPaid(b))), /Someone else changed this/)
  // Different things at the same time are fine
  await save(owner, b, must(startCleaning(b, '204')))
  const c = await open(owner)
  assert.equal(c.units.find((u) => u.id === '204')?.cleaning, true)
  assert.equal(c.payments.length, a.payments.length + 1)
})
const checkOutPaid = (d: Data) => editBooking(d, housed(d).id, { ...housed(d), extraBed: false, requests: 'Late' })

test('a repair and a booking cannot take the same night', async () => {
  await fresh()
  const one = await open(desk)
  const two = await open(owner)
  await save(desk, one, must(createStay(one, stay('E9'))))
  await assert.rejects(save(owner, two, must(blockForRepair(two, 'E9', addDays(today, 41), addDays(today, 43), 'Tap'))), /repair and a booking/)
  await assert.rejects(save(owner, two, must(removeUnit(two, 'E9', 'Owner'))), /removed or booked/)
})

test('finished stays stay as they are, and invoice numbers never repeat', async () => {
  await fresh()
  const d = await open(owner)
  const old = d.bookings.find((b) => b.closed?.invoiceNo)!
  await assert.rejects(save(owner, d, { ...d, bookings: d.bookings.map((b) => (b === old ? { ...b, adults: 9 } : b)) }), /finished/)
  const paid = d.bookings.find((b) => b.status === 'Checked-in' && checkOut(d, b.id).ok)!
  const left = must(checkOut(d, paid.id))
  const copied = { ...left, bookings: left.bookings.map((b) => (b.id === paid.id ? { ...b, closed: { ...b.closed!, invoiceNo: old.closed!.invoiceNo } } : b)) }
  await assert.rejects(save(owner, d, copied), /Invoice number SR\/26-27\/0001 is not the next one/)
  await save(owner, d, left)
})

test('cancelling takes the unused extras off and keeps the charge', async () => {
  await fresh()
  let d = await open(desk)
  const b = d.bookings.find((x) => x.status === 'Confirmed')!
  await save(desk, d, must(addCharge(d, b.id, { description: 'Lunch', amount: 50000, gstRate: 18 })))
  d = await open(desk)
  await save(desk, d, must(cancelBooking(d, b.id, 'Cancelled', { amount: 0, mode: 'Cash', reference: '' }, 'Receptionist')))
  d = await open(desk)
  assert.equal(d.bookings.find((x) => x.id === b.id)?.status, 'Cancelled')
  assert.ok(!d.charges.some((c) => c.bookingId === b.id && c.description === 'Lunch'))
})

test('another computer hears of deletions, and a failed save leaves nothing behind', async () => {
  await fresh()
  const d = await open(owner)
  const without = must(removeUnit(d, 'E40', 'Owner'))
  const { records } = await save(owner, d, without)
  assert.deepEqual(records, [['units', 'E40', null]])
  const now = await open(owner)
  await assert.rejects(send(owner, now.revision!, [['guests', 'g900', { id: 'g900', name: 'Half', mobile: '5550009000', notes: '' }], ['payments', now.payments[0].id, null]]), /cannot be deleted/)
  assert.ok(!(await open(owner)).guests.some((g) => g.id === 'g900'))
})

test('start fresh empties the records and keeps the rooms', async () => {
  await fresh()
  const d = await open(owner)
  await send(owner, d.revision!, allRecords(must(clearRecords(d, 'Owner'))), true, 'All records cleared')
  const after = await open(owner)
  assert.deepEqual([after.bookings.length, after.guests.length, after.units.length], [0, 0, d.units.length])
  // The activity list cannot be cleared, so it is still known who did it
  assert.ok(after.log.length >= d.log.length)
})

test('people: access can be stopped at once, and one owner always remains', async () => {
  const set = (role: string, active: boolean, id = desk) => base.call(owner, 'save_person', { p_id: id, p_name: 'Someone', p_role: role, p_active: active })
  await set('Receptionist', false)
  await assert.rejects(load(desk), /no access/)
  await set('Receptionist', true)
  await assert.rejects(set('Receptionist', true, owner), /one owner/)
  await assert.rejects(set('Owner', false, owner), /one owner/)
  const list = await base.call<{ email: string; role: string | null }[]>(owner, 'list_people')
  assert.deepEqual(list.map((p) => p.role), ['Owner', 'Receptionist', null])
})

test('scanned IDs: staff see and add them, only the owner deletes one in use', async () => {
  await fresh()
  const add = (user: string | null, name: string) =>
    base.as(user, `insert into storage.objects (bucket_id, name, owner_id) values ('id-scans', $1, $2)`, [name, user])
  const see = (user: string | null) => base.as<{ name: string }>(user, 'select name from storage.objects')
  const remove = (user: string, name: string) => base.as(user, 'delete from storage.objects where name = $1 returning name', [name])
  await add(desk, 'used')
  await add(desk, 'spare')
  await assert.rejects(add(stranger, 'x'), /row-level security/)
  await assert.rejects(add(null, 'x'), /row-level security/)
  assert.deepEqual([(await see(stranger)).length, (await see(null)).length, (await see(desk)).length], [0, 0, 2])
  const d = await open(desk)
  const doc = { id: 'd1', bookingId: housed(d).id, guestId: housed(d).guestId, adult: 0, name: 'A', idType: 'Passport' as const, date: today, pages: [{ side: 'front' as const, imageKey: 'used' }] }
  await save(desk, d, { ...d, idDocuments: [doc] })
  assert.equal((await remove(desk, 'used')).length, 0)
  assert.equal((await remove(desk, 'spare')).length, 1)
  const now = await open(desk)
  await assert.rejects(save(desk, now, { ...now, idDocuments: [] }), /Only the owner/)
  const mine = await open(owner)
  await save(owner, mine, { ...mine, idDocuments: [] })
  assert.equal((await remove(owner, 'used')).length, 1)
})

test('running the setup again keeps every record', async () => {
  await fresh()
  const d = await open(owner)
  await base.db.exec(base.setup)
  await base.db.exec(fixToday)
  assert.equal((await open(owner)).bookings.length, d.bookings.length)
})

const last = <T>(list: T[]): T => list.at(-1)!
const setToday = (date: string) => base.db.exec(fixToday.replace(today, date))
const on = (d: Data, date: string): Data => ({ ...d, settings: { ...d.settings, demoDate: date } })
const cash = (amount: number) => ({ amount, mode: 'Cash' as const, reference: '' })
const pay = (d: Data, id: string) => must(addPayment(d, id, cash(billFor(d, d.bookings.find((b) => b.id === id)!).balance)))
/** Saves one step after another, each from what the database has by then. */
async function steps(user: string, date: string, ...all: ((d: Data) => Result)[]) {
  for (const step of all) {
    const d = on(await open(user), date)
    await save(user, d, must(step(d)))
  }
  return on(await open(user), date)
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Adult ${i}`, idType: 'Passport' as const, last4: '1234' }))

test('the server works out every bill exactly as the app does', async () => {
  await fresh()
  const d = await open(owner)
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let i = 0; i < 150; i++) {
    const b: Booking = {
      ...d.bookings[0], id: `T${i}`, status: (['Checked-in', 'Checked-out', 'Cancelled'] as const)[random(3)], checkOut: addDays(d.bookings[0].checkIn, 1 + random(9)),
      pricePerNight: 100000 + random(1500000), discountPerNight: random(90000), ...(random(2) ? { discountInAll: 1 + random(9000) } : {}), extraBedPerNight: random(2) * 123456,
      closed: random(2) ? { date: today, gst: { roomGstLow: random(13), roomGstHigh: random(29), roomGstLimit: 600000 } } : undefined,
      // Extra nights that were let off, sometimes more than the stay has
      waived: random(3) ? undefined : { until: today, reason: 'x', nights: 1 + random(12) },
    }
    const correction = () => (random(4) ? {} : { correction: { state: random(2) ? ('Approved' as const) : ('Requested' as const), reason: 'x' } })
    const charges = Array.from({ length: random(4) }, (_, n): Charge => ({ id: `T${i}-${n}`, bookingId: b.id, date: today, description: 'x', amount: 1 + random(99999), gstRate: random(29), ...correction() }))
    const payments = Array.from({ length: random(4) }, (_, n): Payment => ({
      id: `T${i}-${n}`, bookingId: b.id, date: today, amount: 1 + random(999999), mode: 'Cash', reference: '', ...correction(),
      ...(random(2) ? { kind: 'Received' } : { kind: 'Refunded', approval: (['Requested', 'Approved', 'Rejected'] as const)[random(3)] }),
    }))
    for (const [kind, list] of [['charges', charges], ['payments', payments]] as const)
      for (const row of list) await base.db.query('insert into private.records (kind, id, body, revision) values ($1, $2, $3, 1)', [kind, row.id, JSON.stringify(row)])
    const mine = billFor({ ...d, charges, payments }, b)
    const theirs = (await base.db.query<Record<string, string>>('select * from private.bill($1::jsonb)', [JSON.stringify(b)])).rows[0]
    assert.deepEqual([Number(theirs.total), Number(theirs.balance), Number(theirs.waiting)], [mine.total, mine.balance, mine.refundsWaiting], JSON.stringify([b, charges, payments]))
  }
})

test('a computer that sends its own prices, bills or numbers is refused, whoever is signed in', async () => {
  await fresh()
  const d = await open(desk)
  const here = housed(d)
  const next = d.bookings.find((b) => b.status === 'Confirmed')!
  const booking = (b: Booking, change: object) => ['bookings', b.id, { ...b, ...change }] as Change
  const gst = { roomGstLow: d.settings.roomGstLow, roomGstHigh: d.settings.roomGstHigh, roomGstLimit: d.settings.roomGstLimit }
  const payment = (change: object) => ['payments', 'p900', { id: 'p900', bookingId: here.id, date: today, amount: 100, mode: 'Cash', reference: '', kind: 'Received', ...change }] as Change
  const charge = (change: object) => ['charges', 'c900', { id: 'c900', bookingId: here.id, date: today, description: 'Bonfire', amount: 100, gstRate: 18, ...change }] as Change
  const free = { ...next, id: nextBookingId(d), unitId: 'E9', checkIn: addDays(today, 60), checkOut: addDays(today, 61), groupId: undefined, discountPerNight: 0, extraBedPerNight: 0, mealPlan: 'Room only' as const, pricePerNight: d.roomTypes.find((t) => t.id === 'executive')!.roomOnlyPrice }
  const tries: [Change[], RegExp][] = [
    [[booking(here, { pricePerNight: 100 })], /agreed price/],
    [[booking(next, { discountPerNight: next.pricePerNight - 100 })], /discount is above/],
    [[booking(next, { discountPerNight: -100 })], /discount/],
    [[booking(next, { discountInAll: next.pricePerNight * 40 })], /discount is above/],
    [[booking(next, { discountInAll: -100 })], /discount/],
    [[booking(next, { discountInAll: 0.5 })], /discount/],
    [[booking(here, { extraBedPerNight: 100 })], /extra bed/],
    [[booking(next, { guestId: 'g1x' })], /not complete/],
    [[booking(here, { status: 'Checked-out', closed: { date: today, gst, invoiceNo: 'SR/26-27/9999' } })], /settled/],
    [[booking(here, { status: 'Checked-out', pricePerNight: here.pricePerNight - 100, closed: { date: today, gst } })], /while it is being closed/],
    [[booking(here, { status: 'Checked-out', pricePerNight: 0, closed: { date: today, gst } })], /not complete/],
    [[booking(here, { status: 'Checked-out' })], /not complete/],
    [[booking(here, { status: 'Confirmed' })], /cannot become/],
    [[booking(next, { status: 'Checked-in' })], /ID for each adult|not started/],
    [[booking(free, { pricePerNight: 100 })], /price of this room/],
    [[booking(free, { status: 'Checked-in' })], /starts as Confirmed/],
    [[booking(free, { checkIn: '2026-01-01', checkOut: '2026-01-02' })], /past/],
    [[payment({ bookingId: 'NONE' })], /no longer there/],
    [[payment({ date: '2025-01-01' })], /date on this computer/],
    [[payment({ amount: 99999900 })], /more than what is due/],
    [[payment({ amount: 0.5 })], /not complete/],
    [[payment({ kind: 'Refunded', approval: 'Requested' })], /not owed/],
    [[charge({ gstRate: 0 })], /GST rate/],
    [[charge({ amount: -100 })], /not complete/],
    [[charge({ bookingId: d.bookings.find((b) => b.status === 'Checked-out')!.id })], /finished/],
    [[['guests', 'g900', { id: 'g900' }]], /name and a mobile/],
    [[['guestIds', 'i900', { id: 'i900', bookingId: here.id, name: 'A', idType: 'Aadhaar', last4: '123456789012' }]], /last 4/],
  ]
  for (const user of [desk, owner])
    for (const [changes, reason] of tries) await assert.rejects(send(user, d.revision!, changes), reason, JSON.stringify(changes))
  await send(desk, d.revision!, [booking(free, {})])
})

test('the server writes what was done, so nothing goes unrecorded', async () => {
  await fresh()
  const id = housed(await open(desk)).id
  const before = (await open(owner)).log.length
  await steps(desk, today, (d) => addPayment(d, id, cash(123457)), (d) => addCharge(d, id, { description: 'Lunch', amount: 45000, gstRate: 18 }), (d) =>
    editBooking(d, id, { ...housed(d), discountPerNight: 10000, extraBed: false, requests: '' }))
  const lines = (await open(owner)).log.slice(before)
  assert.deepEqual(lines.map((l) => l.text), [
    `${id}: ₹1,234.57 received by Cash`,
    `${id}: Lunch, ₹450 added to the bill`,
    lines[2].text,
  ])
  assert.match(lines[2].text, /discount ₹100, was ₹0/)
  assert.ok(lines.every((l) => l.role === 'Receptionist'))
})

test('extra nights are charged or waived before check-out, and nothing else gets past the server', async () => {
  await fresh()
  const id = housed(await open(desk)).id
  const late = addDays(today, 2)
  await setToday(late)
  try {
    let d = await steps(desk, late, (x) => addPayment(x, id, cash(billFor(x, housed(x)).balance)))
    const b = housed(d)
    const { roomGstLow, roomGstHigh, roomGstLimit } = d.settings
    const forced: Change = ['bookings', id, { ...b, status: 'Checked-out', closed: { date: late, gst: { roomGstLow, roomGstHigh, roomGstLimit }, invoiceNo: 'SR/26-27/0001' } }]
    await assert.rejects(send(desk, d.revision!, [forced]), /longer than booked/)
    // Someone else is due in this room, so that booking has to move first
    const waiting = d.bookings.filter((x) => x.unitId === 'E5' && x.status === 'Confirmed')
    for (const w of waiting) d = await steps(desk, late, (x) => changeStay(x, w.id, { unitId: 'E9' }))
    d = await steps(desk, late, (x) => chargeOverstay(x, [id]), (x) => ({ ok: true, data: pay(x, id) }), (x) => checkOut(x, id))
    assert.equal(d.bookings.find((x) => x.id === id)!.checkOut, late)

    const other = d.bookings.find((x) => x.status === 'Checked-in' && x.checkOut < late)!
    d = await steps(desk, late, (x) => waiveOverstay(x, other.id, 'Flight cancelled'))
    if (billFor(d, other).balance > 0) await steps(desk, late, (x) => ({ ok: true, data: pay(x, other.id) }))
    await steps(desk, late, (x) => checkOut(x, other.id))
    assert.ok((await open(owner)).log.some((l) => /extra nights to 27 Dec not charged, Flight cancelled/.test(l.text)))
  } finally {
    await setToday(today)
  }
})

test('a wrong payment or charge comes off only with the owner’s approval, and stays on record', async () => {
  await fresh()
  const id = housed(await open(desk)).id
  let d = await steps(desk, today, (x) => addPayment(x, id, cash(500000)), (x) => addCharge(x, id, { description: 'Dinner', amount: 60000, gstRate: 18 }))
  const wrong = [{ kind: 'payments', id: last(d.payments).id }, { kind: 'charges', id: last(d.charges).id }] as const
  for (const w of wrong) {
    // The receptionist's own screen asks. Sending it as already approved is refused.
    await assert.rejects(save(desk, d, must(correctEntry(d, w, 'Wrong room', 'Owner'))), /Only the owner/)
    d = await steps(desk, today, (x) => correctEntry(x, w, 'Wrong room', 'Receptionist'))
    await assert.rejects(save(desk, d, must(decideCorrection(d, w, true, 'Owner'))), /Only the owner/)
  }
  const before = billFor(d, housed(d)).balance
  d = await steps(owner, today, (x) => decideCorrection(x, wrong[0], true, 'Owner'), (x) => decideCorrection(x, wrong[1], false, 'Owner'))
  assert.equal(billFor(d, housed(d)).balance, before + 500000)
  // Once approved it cannot be put back, and a rejected one can be asked again
  const back = { ...last(d.payments), correction: undefined }
  await assert.rejects(send(owner, d.revision!, [['payments', back.id, back]]), /not complete/)
  d = await steps(owner, today, (x) => correctEntry(x, wrong[1], 'Wrong guest', 'Owner'))
  assert.ok(d.payments.length && d.charges.some((c) => c.correction?.state === 'Approved'))
  assert.ok(d.log.some((l) => l.text.endsWith('Dinner, ₹600 cancelled: Wrong guest')))
})

test('the rest of a real day goes through: groups, refunds on a later day, cancelling and leaving early', async () => {
  await fresh()
  const group = { ...stay('E20', 'Group Guest', 0), adults: 3, rooms: 3, unitIds: ['E20', 'E21', 'E22'], extras: [{ extra: (await open(desk)).settings.extras[0], quantity: 2 }], advance: { amount: 100050, mode: 'UPI' as const, reference: '' } }
  let d = await steps(desk, today, (x) => createStay(x, group))
  const rooms = d.bookings.slice(-3).map((b) => b.id)
  d = await steps(
    desk, today,
    (x) => cancelBooking(x, rooms[2], 'Cancelled', cash(0), 'Receptionist'),
    (x) => checkIn(x, rooms[0], ids(1)), (x) => checkIn(x, rooms[1], ids(1)),
    (x) => editBooking(x, rooms[1], { ...x.bookings.find((b) => b.id === rooms[1])!, mealPlan: 'With breakfast', extraBed: true, requests: 'Quiet' }),
    (x) => leaveEarly(x, rooms[0]), (x) => leaveEarly(x, rooms[1]),
    (x) => payRooms(x, rooms.slice(0, 2), cash(rooms.slice(0, 2).reduce((n, id) => n + billFor(x, x.bookings.find((b) => b.id === id)!).balance, 0))),
    (x) => checkOutRooms(x, rooms.slice(0, 2)),
  )
  assert.equal(new Set(d.bookings.slice(-3, -1).map((b) => b.closed?.invoiceNo)).size, 1)

  // Half an advance kept, in odd paise, and the refund decided the next day
  d = await steps(desk, today, (x) => createStay(x, { ...stay('E30', 'Odd Guest'), advance: cash(100075) }))
  const odd = last(d.bookings).id
  await steps(desk, today, (x) => cancelBooking(x, odd, 'Cancelled', cash(33333), 'Receptionist'))
  const tomorrow = addDays(today, 1)
  await setToday(tomorrow)
  try {
    d = await steps(owner, tomorrow, (x) => decideRefund(x, last(x.payments).id, true, 'Owner'))
    assert.equal(last(d.payments).date, tomorrow)
  } finally {
    await setToday(today)
  }
})

test('invoice numbers go on after a fresh start', async () => {
  await fresh()
  const d = await open(owner)
  await send(owner, d.revision!, allRecords(must(clearRecords(d, 'Owner'))), true, 'All records cleared')
  const used = d.bookings.filter((b) => b.closed?.invoiceNo).length
  let now = await steps(desk, today, (x) => createStay(x, stay('E9', 'First Guest', 0)))
  const id = last(now.bookings).id
  now = await steps(desk, today, (x) => checkIn(x, id, ids(1)), (x) => leaveEarly(x, id), (x) => ({ ok: true, data: pay(x, id) }), (x) => checkOut(x, id))
  assert.equal(last(now.bookings).closed!.invoiceNo, `SR/26-27/${String(used + 1).padStart(4, '0')}`)
})

test('only the owner can switch the ID scanner off, both computers follow, and the log says so', async () => {
  await fresh()
  const d = await open(desk)
  await assert.rejects(save(desk, d, must(setScanner(d, false, 'Owner'))), /Only the owner/)
  await save(owner, d, must(setScanner(d, false, 'Owner')))
  const off = await open(desk)
  assert.equal(off.settings.scannerOff, true)
  assert.equal((await open(owner)).log.at(-1)?.text, 'ID scanning switched off')
  await save(owner, off, must(setScanner(off, true, 'Owner')))
  const on = await open(desk)
  assert.equal(on.settings.scannerOff, undefined)
  assert.equal((await open(owner)).log.at(-1)?.text, 'ID scanning switched on')
})

test('only the owner can lay out the building, and a food order from two dishes goes through together', async () => {
  await fresh()
  const d = await open(desk)
  const next = must(saveLayout(d, propertyOf(d), 'Owner'))
  await assert.rejects(save(desk, d, next), /Only the owner/)
  await save(owner, d, next)
  const seen = await open(desk)
  assert.deepEqual(seen.settings.layout, next.settings.layout)
  const { id } = housed(seen)
  const lunch = must(addCharge(seen, id, { description: 'Lunch × 2', amount: 100000, gstRate: 18 }))
  await save(desk, seen, must(addCharge(lunch, id, { description: 'Dinner', amount: 60000, gstRate: 18 })))
  assert.equal((await open(owner)).charges.length, seen.charges.length + 2)
})

test('cleaning and repairs: a receptionist gives them out, and finished work stays as it was', async () => {
  await fresh()
  // The server has its own day here
  const at = `${today}T05:00:00.000Z`
  let d = await open(desk)
  const step = async (next: Result) => {
    await save(desk, d, must(next))
    d = await open(desk)
  }
  await step(giveJob(d, '204', 'e4', at))
  await step(startCleaning(d, '204', at))
  await step(markRoom(d, '204', true, at))
  assert.ok(d.jobs[0].started && d.jobs[0].finished)
  await step(giveJob(d, '206', 'e8', at))
  await step(startJob(d, '206', at))
  await step(moveRepair(d, 'r1', addDays(today, 5)))
  await step(dropJob(d, '206'))
  assert.equal(d.jobs.length, 1)
  await step(giveJob(d, '206', 'e8', at))
  await step(endRepair(d, 'r1', at))
  assert.ok(d.repairBlocks[0].done && d.jobs.every((j) => j.finished))
  const log = (await open(owner)).log.map((l) => l.text)
  for (const line of ['Cleaning of 204 given to Mangal Shinde', 'Cleaning of 204 started by Mangal Shinde', 'Cleaning of 204 finished by Mangal Shinde', 'Repair of 206 taken back', 'Repair of 206 ended']) assert.ok(log.includes(line), line)
  await assert.rejects(save(desk, d, { ...d, jobs: d.jobs.map((j) => ({ ...j, staffId: 'e5' })) }), /finished/)
  await assert.rejects(save(desk, d, { ...d, jobs: [] }), /finished/)
  await assert.rejects(save(desk, d, { ...d, jobs: [...d.jobs, { id: 'x', kind: 'Cleaning', unitId: '106', staffId: 'nobody', given: at }] }), /staff list/)
})

test('two computers cannot give out the same work', async () => {
  await fresh()
  const [one, two] = [await open(desk), await open(owner)]
  await save(desk, one, must(giveJob(one, '204', 'e4', `${today}T05:00:00.000Z`)))
  await assert.rejects(save(owner, two, must(giveJob(two, '204', 'e5', `${today}T05:01:00.000Z`))), /moment ago|changed/)
})

test('an amount off the whole stay is saved, shared, capped and logged', async () => {
  await fresh()
  let d = await open(desk)
  const step = async (next: Result) => {
    await save(desk, d, must(next))
    d = await open(desk)
  }
  await step(createStay(d, { ...stay('E9'), rooms: 2, unitIds: ['E9', 'E10'], adults: 2, discountInAll: 100001 }))
  const [one, two] = d.bookings.slice(-2)
  assert.equal(one.discountInAll! + two.discountInAll!, 100001)
  await step(createStay(d, { ...stay('E11', 'Other Guest'), mobile: '5550007778', discountPercent: 15 }))
  await step(createStay(d, { ...stay('E12', 'Third Guest'), mobile: '5550007779', discountInAll: 60000 }))
  const { id, checkIn } = d.bookings.at(-1)!
  await assert.rejects(save(desk, d, { ...d, bookings: d.bookings.map((b) => (b.id === id ? { ...b, checkOut: addDays(checkIn, 1), discountInAll: b.pricePerNight } : b)) }), /discount is above/)
  await step(changeStay(d, id, { checkOut: addDays(checkIn, 1) }))
  const log = (await open(owner)).log.map((l) => l.text)
  assert.ok(log.some((l) => /Third Guest: booked .*discount ₹600 in all/.test(l)), log.slice(-4).join(' | '))
})

// ---------- What a computer that does not follow the app's rules is told ----------

/** A new booking as the app would send it, for an existing guest, with some part changed. */
const newBooking = (d: Data, change: object = {}, unitId = 'E9'): Change => {
  const b = last(must(createStay(d, stay(unitId))).bookings)
  return ['bookings', b.id, { ...b, guestId: d.guests[0].id, ...change }]
}
/** Every try is refused for its own reason, whoever is signed in. */
async function refusedAll(d: Data, tries: [Change[], RegExp][], users = [desk, owner]) {
  for (const user of users)
    for (const [changes, reason] of tries) await assert.rejects(send(user, d.revision!, changes), reason, JSON.stringify(changes).slice(0, 300))
}

test('numbers must be numbers, whole and not too big, and dates must be days of the calendar', async () => {
  await fresh()
  const d = await open(desk)
  const here = housed(d)
  const price = d.roomTypes.find((t) => t.id === 'executive')!.roomOnlyPrice
  const charge = (change: object): Change[] => [['charges', 'c900', { id: 'c900', bookingId: here.id, date: today, description: 'Laundry', amount: 100, gstRate: 18, ...change }]]
  const payment = (change: object): Change[] => [['payments', 'p900', { id: 'p900', bookingId: here.id, date: today, amount: 100, mode: 'Cash', reference: '', kind: 'Received', ...change }]]
  const room = d.units.find((u) => u.id === '204')!
  await refusedAll(d, [
    [[newBooking(d, { pricePerNight: String(price) })], /booking is not complete/],
    [[newBooking(d, { discountPerNight: '0' })], /booking is not complete/],
    [[newBooking(d, { extraBedPerNight: '0' })], /booking is not complete/],
    [[newBooking(d, { discountInAll: '5000' })], /booking is not complete/],
    [[newBooking(d, { children: '0' })], /booking is not complete/],
    [[newBooking(d, { children: 1.5 })], /booking is not complete/],
    [[newBooking(d, { adults: '1' })], /booking is not complete/],
    [[newBooking(d, { adults: 0 })], /booking is not complete/],
    [[newBooking(d, { checkIn: '2027-2-3', checkOut: '2027-2-5' })], /booking is not complete/],
    [[newBooking(d, { checkIn: ' 2027-02-03', checkOut: ' 2027-02-05' })], /booking is not complete/],
    [[newBooking(d, { checkIn: '2027-02-30', checkOut: '2027-03-02' })], /booking is not complete/],
    [[newBooking(d, { checkIn: '2027-02-28', checkOut: '2027-02-29' })], /booking is not complete/],
    [charge({ amount: 1e30 }), /charge is not complete/],
    [charge({ amount: 100_000_000_000 }), /charge is not complete/],
    [charge({ amount: '100' }), /charge is not complete/],
    [charge({ gstRate: '18' }), /charge is not complete/],
    [charge({ gstRate: 18.5 }), /charge is not complete/],
    [charge({ date: '2026-12-5' }), /date on this computer/],
    [charge({ date: '2026-02-30' }), /date on this computer/],
    [payment({ amount: 100_000_000_000 }), /payment is not complete/],
    [payment({ amount: '100' }), /payment is not complete/],
    [[['units', room.id, { ...room, clean: 'yes' }]], /room is not complete/],
    [[['units', room.id, { ...room, clean: true, cleaning: true }]], /room is not complete/],
  ])
  // A number written past what a computer can count exactly is still a number here, and too big
  const exact = `[["charges","c900",{"id":"c900","bookingId":"${here.id}","date":"${today}","description":"Laundry","amount":9007199254740993,"gstRate":18}]]`
  await assert.rejects(base.as(desk, 'select public.save_changes($1, $2::jsonb)', [d.revision, exact]), /charge is not complete/)
  // The largest amount the app can read, and 29 February of a leap year, go through
  await send(desk, d.revision!, charge({ amount: 99_999_999_999 }))
  await send(desk, d.revision!, [newBooking(d, { checkIn: '2028-02-28', checkOut: '2028-02-29' })])
})

test('repairs follow the app’s rules, and a finished repair stays as it is', async () => {
  await fresh()
  let d = await open(desk)
  const repair = (change: object = {}): Change[] => [['repairBlocks', 'r900', { id: 'r900', unitId: 'E9', from: today, to: addDays(today, 2), reason: 'Tap', ...change }]]
  await refusedAll(d, [
    [repair({ from: addDays(today, -30) }), /cannot start in the past/],
    [repair({ from: addDays(today, 5), to: addDays(today, 5) }), /after the start date/],
    [repair({ from: addDays(today, 5), to: addDays(today, 2) }), /after the start date/],
    [repair({ reason: ' ' }), /Enter the reason/],
    [repair({ reason: undefined }), /repair is not complete/],
    [repair({ unitId: 'NOPE' }), /There is no room NOPE/],
    [repair({ unitId: undefined }), /repair is not complete/],
    [repair({ from: addDays(today, 800), to: addDays(today, 801) }), /two years from today/],
    [repair({ to: addDays(today, 367) }), /365 days at most/],
    [repair({ to: '2027-1-5' }), /repair is not complete/],
    [repair({ done: true }), /repair is not complete/],
  ])
  // The app's own way: blocked, moved, finished
  d = await steps(desk, today, (x) => blockForRepair(x, 'E9', today, addDays(today, 2), 'Tap'))
  const r = last(d.repairBlocks)
  const changed = (change: object): Change[] => [['repairBlocks', r.id, { ...r, ...change }]]
  await refusedAll(d, [
    [changed({ unitId: 'E10' }), /Only the day a repair is ready/],
    [changed({ from: addDays(today, 1) }), /Only the day a repair is ready/],
    [changed({ reason: 'Other' }), /Only the day a repair is ready/],
    [changed({ to: addDays(today, -1) }), /after today/],
    [changed({ to: addDays(today, 500) }), /365 days at most/],
    [changed({ done: true, to: addDays(today, 5) }), /marked finished/],
    [changed({ done: true, unitId: 'E10' }), /marked finished/],
    [changed({ done: 'yes' }), /repair is not complete/],
  ])
  d = await steps(desk, today, (x) => moveRepair(x, r.id, addDays(today, 4)))
  assert.equal(last(d.repairBlocks).to, addDays(today, 4))

  // Two days on, both repairs have started: they cannot be taken away, only finished
  const later = addDays(today, 2)
  await setToday(later)
  try {
    d = on(await open(desk), later)
    for (const block of d.repairBlocks) await assert.rejects(send(desk, d.revision!, [['repairBlocks', block.id, null]]), /has started, so it stays on record/)
    // The guest in E5 was due out two days ago and is still there: no repair can start in that room today
    await assert.rejects(send(desk, d.revision!, repair({ unitId: 'E5', from: later, to: addDays(later, 2) })), /E5 is still occupied, so a repair cannot start there today/)
    d = await steps(desk, later, (x) => endRepair(x, r.id))
    const ended = d.repairBlocks.find((x) => x.id === r.id)!
    assert.deepEqual([ended.done, ended.to], [true, later])
    for (const user of [desk, owner]) {
      await assert.rejects(send(user, d.revision!, [['repairBlocks', r.id, null]]), /repair is finished/)
      await assert.rejects(send(user, d.revision!, [['repairBlocks', r.id, { id: r.id, unitId: 'E10', from: later, to: addDays(later, 200), reason: 'Mine' }]]), /repair is finished/)
      await assert.rejects(send(user, d.revision!, [['repairBlocks', r.id, { ...ended, to: addDays(later, 9) }]]), /repair is finished/)
    }
    // One that has not started yet is simply taken away again
    d = await steps(desk, later, (x) => blockForRepair(x, 'E10', addDays(later, 3), addDays(later, 5), 'Paint'), (x) => endRepair(x, last(x.repairBlocks).id))
    assert.ok(!d.repairBlocks.some((x) => x.unitId === 'E10'))
  } finally {
    await setToday(today)
  }
})

test('a booking fits its room and its dates, and a guest goes into a clean room that nobody is in', async () => {
  await fresh()
  let d = await open(desk)
  const bed = d.settings.extraBedPrice
  const ids = (b: Booking): Change[] => Array.from({ length: b.adults }, (_, i): Change => ['guestIds', `id90${i}`, { id: `id90${i}`, bookingId: b.id, name: 'A Guest', idType: 'Passport', last4: '1234' }])
  const dirty = d.bookings.find((b) => b.status === 'Confirmed' && b.unitId === '204')!
  const taken = d.bookings.find((b) => b.status === 'Confirmed' && b.unitId === 'E5' && b.checkIn === today)!
  const stayIn = housed(d)
  await refusedAll(d, [
    [[newBooking(d, { adults: 40 })], /E9 holds 4 guests at most/],
    [[newBooking(d, { adults: 3, children: 900 })], /E9 holds 4 guests at most/],
    [[newBooking(d, { adults: 3, children: 3, extraBedPerNight: bed })], /E9 holds 5 guests at most/],
    [[newBooking(d, { checkOut: addDays(today, 40 + 366) })], /365 nights at most/],
    [[newBooking(d, { checkIn: addDays(today, 800), checkOut: addDays(today, 801) })], /two years from today/],
    [[newBooking(d, { checkOut: '2191-09-10' })], /365 nights at most/],
    [[['bookings', stayIn.id, { ...stayIn, children: 7 }]], /E5 holds 4 guests at most/],
    [[['bookings', stayIn.id, { ...stayIn, checkOut: '9999-12-31' }]], /365 nights at most/],
    [[['bookings', dirty.id, { ...dirty, status: 'Checked-in' }], ...ids(dirty)], /204 is not clean yet/],
    [[['bookings', taken.id, { ...taken, status: 'Checked-in' }], ...ids(taken)], /E5 is still occupied by another guest/],
    // A guest in the house cannot be moved into a room that is taken or dirty either
    [[['bookings', stayIn.id, { ...stayIn, unitId: '204' }]], /204 is not clean yet/],
  ])
  // Five fit with an extra bed, and the app's own check-in of a clean, free room goes through
  await send(desk, d.revision!, [newBooking(d, { adults: 3, children: 2, extraBedPerNight: bed })])
  const ready = d.bookings.find((b) => b.status === 'Confirmed' && b.unitId === '104')!
  d = await steps(desk, today, (x) => checkIn(x, ready.id, Array.from({ length: ready.adults }, () => ({ name: 'A Guest', idType: 'Passport' as const, last4: '1234' }))))
  assert.equal(d.bookings.find((b) => b.id === ready.id)!.status, 'Checked-in')

  // Once the owner has marked which rooms take an extra bed, the others do not
  d = await open(owner)
  await save(owner, d, { ...d, units: d.units.map((u) => (u.id === 'E10' ? { ...u, specIds: ['x6'] } : u)) })
  d = await open(desk)
  await assert.rejects(send(desk, d.revision!, [newBooking(d, { extraBedPerNight: bed }, 'E11')]), /extra bed does not fit in E11/)
  await send(desk, d.revision!, [newBooking(d, { extraBedPerNight: bed }, 'E10')])
})

test('IDs, stock, work, rooms and guests are checked as the app checks them', async () => {
  await fresh()
  const d = await open(desk)
  const here = housed(d)
  const gone = d.bookings.find((b) => b.status === 'Checked-out')!
  const id = (bookingId: string, change: object = {}): Change[] => [['guestIds', 'id900', { id: 'id900', bookingId, name: 'Forged Person', idType: 'Aadhaar', last4: '1234', ...change }]]
  const scan = (b: Booking, change: object = {}): Change[] => [
    ['idDocuments', 'd900', { id: 'd900', bookingId: b.id, guestId: b.guestId, adult: 0, name: 'A Guest', idType: 'Passport', date: today, pages: [{ side: 'front', imageKey: 'x' }], ...change }],
  ]
  const item = d.stockItems[0]
  const stock = (change: object): Change[] => [['stockMovements', 'm900', { id: 'm900', itemId: item.id, date: today, quantity: -1, reason: 'Used', ...change }]]
  const at = `${today}T05:00:00.000Z`
  const job = (change: object): Change[] => [['jobs', 'j900', { id: 'j900', kind: 'Cleaning', unitId: '204', staffId: 'e4', given: at, ...change }]]
  const unit = (unitId: string, change: object): Change[] => [['units', unitId, { ...d.units.find((u) => u.id === unitId)!, ...change }]]
  const guest = (change: object): Change[] => [['guests', 'g900', { id: 'g900', name: 'New Person', mobile: '5550009000', notes: '', ...change }]]
  await refusedAll(d, [
    [id(gone.id), /only when the guest checks in/],
    [id(here.id), /only when the guest checks in/],
    [id(here.id, { idType: 'PAN card' }), /last 4 of the PAN/],
    [id(here.id, { last4: '12a4' }), /last 4 digits/],
    [id(here.id, { idType: 'Other ID', last4: 'ab12' }), /last 4 letters or digits/],
    [id(here.id, { idType: 'Library card' }), /kind of ID/],
    [id(here.id, { name: ' ' }), /name on each ID/],
    [scan(gone), /stay is finished, so a scanned ID cannot be added/],
    [scan(here, { adult: here.adults }), /which adult/],
    [scan(here, { adult: 0.5 }), /which adult/],
    [scan(here, { guestId: 'g1x' }), /scanned ID is not complete/],
    [scan(here, { date: '2025-12-25' }), /date on this computer/],
    [scan(here, { idType: 'Aadhaar' }), /sides that are asked for/],
    [scan(here, { pages: [{ side: 'front', imageKey: 'x' }, { side: 'back', imageKey: 'y' }] }), /sides that are asked for/],
    [scan(here, { pages: [{ side: 'front' }] }), /sides that are asked for/],
    [stock({ quantity: -1_000_000 }), /Only 65 pieces of Bath towels left/],
    [stock({ quantity: -0.5 }), /whole number above zero/],
    [stock({ quantity: 0 }), /whole number above zero/],
    [stock({ quantity: 5 }), /whole number above zero/],
    [stock({ quantity: '-1' }), /whole number above zero/],
    [stock({ date: '2024-01-01' }), /date on this computer/],
    [stock({ itemId: 'nope' }), /stock item is not in the list/],
    [stock({ reason: undefined }), /Choose why the stock changed/],
    [stock({ reason: 'Lost' }), /Choose why the stock changed/],
    [job({ unitId: '107' }), /107 does not need cleaning or repair/],
    [job({ unitId: 'E5' }), /E5 does not need cleaning or repair/],
    [job({ kind: 'Repair' }), /204 does not need cleaning or repair/],
    [job({ staffId: 'e10' }), /person is not active/],
    [job({ given: `${today}T09:00:00.000Z`, started: `${today}T03:00:00.000Z`, finished: `${today}T01:00:00.000Z` }), /finished before it was given out/],
    [job({ given: `${today} 05:00` }), /work is not complete/],
    [job({ given: '2025-01-01T05:00:00.000Z' }), /work is not complete/],
    [unit(here.unitId, { clean: false }), /E5 is occupied, so it cannot be marked clean or dirty/],
    [guest({ mobile: 'call me maybe' }), /10-digit mobile number/],
    [guest({ mobile: '0123456789' }), /10-digit mobile number/],
    [guest({ gstin: 'FAKE' }), /GSTIN has 15 letters and numbers/],
    [guest({ email: 'nobody' }), /full email address/],
    [guest({ notes: undefined }), /guest is not complete/],
    [guest({ name: 'aarav kulkarni ', mobile: d.guests[0].mobile }), /is already saved with this mobile number/],
    [[['guests', d.guests[1].id, { ...d.guests[1], name: d.guests[0].name, mobile: d.guests[0].mobile }]], /is already saved with this mobile number/],
  ])
  // The same things done properly are saved
  await send(desk, d.revision!, [...guest({ mobile: '+447700900123', email: 'new.person@example.com', gstin: '27ABCDE1234F1Z5' }), ...stock({ quantity: -65 }), ...job({}), ...scan(here)])
})

test('one save and one record can only be so big', async () => {
  await fresh()
  const d = await open(desk)
  const guest = (n: number, notes = ''): Change => ['guests', `q${n}`, { id: `q${n}`, name: `Flood ${n}`, mobile: '5550001234', notes }]
  await assert.rejects(send(desk, d.revision!, Array.from({ length: 2001 }, (_, n) => guest(n))), /too much to save in one go/)
  await assert.rejects(send(owner, d.revision!, Array.from({ length: 2001 }, (_, n) => guest(n))), /too much to save in one go/)
  await assert.rejects(send(desk, d.revision!, Array.from({ length: 60 }, (_, n) => guest(n, 'word '.repeat(2000)))), /too much to save in one go/)
  await assert.rejects(send(desk, d.revision!, [guest(1, 'x'.repeat(5_000_000))]), /too much to save in one go/)
  await assert.rejects(send(desk, d.revision!, [guest(1, 'word '.repeat(5000))]), /One record is too big/)
  await assert.rejects(send(desk, d.revision!, [guest(1, 'x'.repeat(1001))]), /longer than 1,000 letters/)
  await assert.rejects(send(desk, d.revision!, [['guests', d.guests[0].id, { ...d.guests[0], address: 'x'.repeat(1500) }]]), /longer than 1,000 letters/)
  // 1,000 letters fit, and so do as many changes as a specification for every room makes
  await send(desk, d.revision!, [guest(1, 'x'.repeat(1000))])
  const all = await open(owner)
  await save(owner, all, { ...all, units: all.units.map((u) => ({ ...u, specIds: ['x1'] })) })

  // Pictures are text too. A photo and the logos are as long as pictures are, but not longer
  const now = await open(owner)
  const item = (photo: string): Change[] => [['stockItems', 's900', { id: 's900', name: 'Hand wash', unitOfMeasure: 'bottles', lowStockLevel: 5, photo }]]
  const settings = (logo: string): Change[] => [['settings', 'resort', { ...now.settings, demoDate: undefined, resort: { ...now.settings.resort, logo } }]]
  const picture = (letters: number) => `data:image/jpeg;base64,${'A'.repeat(letters)}`
  await assert.rejects(send(owner, now.revision!, item(picture(1_100_000))), /photo is too big/)
  await assert.rejects(send(owner, now.revision!, settings(picture(4_100_000))), /settings are too big/)
  await send(owner, now.revision!, [...item(picture(150_000)), ...settings(picture(1_400_000))])
  // Text that was already in a record does not stop it being changed. A new long text does
  const old = await open(owner)
  const long = { ...old.guests[0], notes: 'y'.repeat(3000) }
  await base.db.query(`update private.records set body = $1 where kind = 'guests' and id = $2`, [JSON.stringify(long), long.id])
  await send(desk, old.revision!, [['guests', long.id, { ...long, address: 'By the lake' }]])
  await assert.rejects(send(desk, (await open(desk)).revision!, [['guests', long.id, { ...long, notes: 'z'.repeat(3000) }]]), /longer than 1,000 letters/)
  // Everything at once, as when a backup is put back, is still the owner's to send
  await fresh()
})

test('booking numbers go up one at a time, and only rooms booked together share a group', async () => {
  await fresh()
  const d = await open(desk)
  const number = nextBookingId(d)
  const second = `SR-${Number(number.slice(3)) + 1}`
  const numbered = (id: string, change: object = {}): Change => ['bookings', id, { ...(newBooking(d)[2] as Booking), id, ...change }]
  await refusedAll(d, [
    [[numbered('SR-999999999')], /booking number is not the next one/],
    [[numbered(`${number} `)], /booking number is not the next one/],
    [[numbered(second)], /booking number is not the next one/],
    [[numbered(number.replace('SR', 'XX'))], /booking number is not the next one/],
    [[numbered(number.toLowerCase())], /booking number is not the next one/],
    [[numbered(number.replace('-', '-0'))], /booking number is not the next one/],
    [[numbered(number), numbered('SR-2000', { unitId: 'E10' })], /booking number is not the next one/],
    [[numbered(number, { groupId: 'SR-1001' })], /grouped with rooms booked together/],
    [[numbered(number, { groupId: second })], /grouped with rooms booked together/],
    [[numbered(number, { groupId: 7 })], /booking is not complete/],
    [[numbered(number, { source: 'Friend of mine' })], /how the booking came/],
    [[numbered(number, { source: undefined })], /how the booking came/],
  ])
  // Two rooms booked together, as createStay sends them
  await send(desk, d.revision!, [numbered(number, { groupId: number }), numbered(second, { unitId: 'E10', groupId: number })])
  const after = await open(desk)
  assert.deepEqual(after.bookings.slice(-2).map((b) => [b.id, b.groupId]), [[number, number], [second, number]])
  // The source of a saved booking can only become another of the app's own
  await assert.rejects(send(desk, after.revision!, [['bookings', number, { ...last(after.bookings.slice(0, -1)), source: 'Website' }]]), /how the booking came/)
})

test('a payment carries its reference, a kept advance carries no GST, and what a computer claims to have seen is not taken on trust', async () => {
  await fresh()
  let d = await open(desk)
  const here = housed(d)
  const payment = (change: object): Change[] => [['payments', 'p900', { id: 'p900', bookingId: here.id, date: today, amount: 100, mode: 'Cash', reference: '', kind: 'Received', ...change }]]
  await refusedAll(d, [
    [payment({ reference: undefined }), /payment is not complete/],
    [payment({ reference: 5 }), /payment is not complete/],
  ])
  await send(desk, d.revision!, payment({ reference: 'UPI 1234' }))

  // The app keeps an advance as a cancellation charge with no GST. Any other rate is refused
  d = await open(desk)
  const paid = d.bookings.find((b) => b.status === 'Confirmed' && billFor(d, b).received > 0 && b.checkIn > today)!
  const kept = changedRecords(d, must(cancelBooking(d, paid.id, 'Cancelled', cash(0), 'Receptionist')))
  const taxed = kept.map(([k, id, r]): Change => (k === 'charges' && r ? [k, id, { ...r, gstRate: 18 }] : [k, id, r]))
  assert.ok(kept.some(([k]) => k === 'charges'))
  for (const user of [desk, owner]) await assert.rejects(send(user, d.revision!, taxed), /cancellation charge has no GST/)
  await send(desk, d.revision!, kept)

  // Someone else changed a booking since this computer looked. Saying it saw a later save, or saying nothing, does not help
  const before = await open(desk)
  const waiting = before.bookings.find((b) => b.status === 'Confirmed' && b.checkIn > today)!
  await steps(owner, today, (x) => changeStay(x, waiting.id, { checkOut: addDays(waiting.checkOut, 1) }))
  const stale: Change[] = [['bookings', waiting.id, { ...waiting, requests: 'Mine wins' }]]
  await assert.rejects(send(desk, before.revision!, stale), /Someone else changed this/)
  await assert.rejects(send(desk, 999_999_999, stale), /Someone else changed this/)
  await assert.rejects(base.call(desk, 'save_changes', { p_seen: null, p_changes: stale }), /Someone else changed this/)
  await assert.rejects(send(desk, -5, stale), /Someone else changed this/)
  // A computer that asks with a number that makes no sense is given everything
  for (const since of [null, -1, 999_999_999]) assert.equal((await base.call<Loaded>(desk, 'load_changes', { p_since: since })).all, true)
})

test('the checks cannot be switched off by leaving out whether the records are being replaced', async () => {
  await fresh()
  const d = await open(desk)
  const p = d.payments[0]
  const unsure = (user: string, changes: Change[]) => base.call(user, 'save_changes', { p_seen: d.revision, p_changes: changes, p_replace: null, p_note: '' })
  await assert.rejects(unsure(desk, [['payments', p.id, { ...p, amount: 1 }]]), /saved payment cannot be changed/)
  await assert.rejects(unsure(desk, [['settings', 'resort', { ...d.settings, demoDate: undefined, discountLimit: 100 }]]), /Only the owner/)
  await assert.rejects(unsure(owner, [['payments', p.id, { ...p, amount: 1 }]]), /saved payment cannot be changed/)
  assert.deepEqual([(await open(owner)).payments[0].amount, (await open(owner)).settings.discountLimit], [p.amount, d.settings.discountLimit])
  // And nothing is thrown away either
  await unsure(owner, [['guests', 'g900', { id: 'g900', name: 'Kept Guest', mobile: '5550009000', notes: '' }]])
  assert.equal((await open(owner)).bookings.length, d.bookings.length)
})

test('settings, room types, staff and attendance are held to the app’s own rules', async () => {
  await fresh()
  const d = await open(owner)
  const settings = (change: object): Change[] => [['settings', 'resort', { ...d.settings, demoDate: undefined, ...change }]]
  const type = (change: object): Change[] => [['roomTypes', 'deluxe', { ...d.roomTypes.find((t) => t.id === 'deluxe')!, ...change }]]
  const person = (change: object): Change[] => [['staff', 'e1', { ...d.staff[0], ...change }]]
  const tries: [Change[], RegExp][] = [
    [settings({ discountLimit: 5000 }), /whole numbers from 0 to 100/],
    [settings({ roomGstLow: -50 }), /whole numbers from 0 to 100/],
    [settings({ roomGstHigh: '18' }), /whole numbers from 0 to 100/],
    [settings({ roomGstLimit: 0 }), /price must be above zero/],
    [settings({ extraBedPrice: '100000' }), /price must be above zero/],
    [settings({ extras: [{ name: 'Bonfire', price: 80000, gstRate: 180 }] }), /whole numbers from 0 to 100/],
    [settings({ extras: [{ name: ' ', price: 80000, gstRate: 18 }] }), /name for every service/],
    [settings({ extras: 'none' }), /settings are not complete/],
    [settings({ resort: { ...d.settings.resort, prefix: 'sr-' } }), /1 to 4 letters/],
    [settings({ scannerOff: 'yes' }), /settings are not complete/],
    [settings({ twoSidedIds: ['Library card'] }), /settings are not complete/],
    [[['settings', 'other', { ...d.settings, demoDate: undefined }]], /not complete/],
    [type({ roomOnlyPrice: '450000' }), /price must be above zero/],
    [type({ maxGuests: 0 }), /whole number from 1 to 50/],
    [type({ maxGuests: 2.5 }), /whole number from 1 to 50/],
    [type({ maxGuests: 51 }), /whole number from 1 to 50/],
    [type({ name: ' ' }), /name for every room type/],
    [type({ withBreakfastPrice: 400000 }), /with breakfast cannot be below the room-only price/],
    // Six guests are booked into a Family Room
    [[['roomTypes', 'family', { ...d.roomTypes.find((t) => t.id === 'family')!, maxGuests: 4 }]], /SR-10\d\d has 6 guests in F\d\. Change that booking first/],
    [settings({ roomGstLow: 18, roomGstHigh: 5 }), /lower GST rate for rooms cannot be above/],
    [settings({ extras: [...d.settings.extras, { name: 'Cancellation charge', price: 10000, gstRate: 18 }] }), /cannot be a service name/],
    [settings({ extras: [...d.settings.extras, { name: 'Dinner × 2', price: 10000, gstRate: 18 }] }), /cannot be a service name/],
    [settings({ extras: [...d.settings.extras, { name: 'bonfire', price: 10000, gstRate: 18 }] }), /is in the services twice/],
    [[['units', 'A 1', { id: 'A 1', roomTypeId: 'deluxe', clean: true, specIds: [] }]], /unit number is up to 8 letters and digits/],
    [[['units', 'x1', { id: 'x1', roomTypeId: 'deluxe', clean: true, specIds: [] }]], /unit number is up to 8 letters and digits/],
    [[['units', '1,2', { id: '1,2', roomTypeId: 'deluxe', clean: true, specIds: [] }]], /unit number is up to 8 letters and digits/],
    [[['units', 'ABCDEFGHI', { id: 'ABCDEFGHI', roomTypeId: 'deluxe', clean: true, specIds: [] }]], /unit number is up to 8 letters and digits/],
    [[['roomTypes', 'deluxe', null]], /still has rooms/],
    [[['units', '101', { ...d.units.find((u) => u.id === '101')!, roomTypeId: 'palace' }]], /Choose a room type/],
    [person({ mobile: '12345' }), /10-digit mobile number/],
    [person({ active: 'yes' }), /staff record is not complete/],
    [person({ shift: 'Afternoon' }), /staff record is not complete/],
    [[['attendance', 'e1 2026-12-01', { staffId: 'e1', date: '2026-12-01', present: true }]], /date on this computer/],
    [[['attendance', `e1 ${today}`, { staffId: 'e1', date: today, present: 'yes' }]], /not complete/],
    [[['attendance', `e10 ${today}`, { staffId: 'e10', date: today, present: true }]], /person is not active/],
    [[['attendance', 'wrong', { staffId: 'e1', date: today, present: true }]], /not complete/],
  ]
  for (const [changes, reason] of tries) await assert.rejects(send(owner, d.revision!, changes), reason, JSON.stringify(changes).slice(0, 200))
  // What the owner's own screens save goes through
  await send(owner, d.revision!, [...settings({ discountLimit: 20, scannerOff: true }), ...type({ maxGuests: 5 }), ...person({ mobile: '5550001111', shift: 'Night' }), ['attendance', `e1 ${today}`, { staffId: 'e1', date: today, present: true }], ['units', 'C-12', { id: 'C-12', roomTypeId: 'deluxe', clean: true, specIds: [] }]])
})

test('what the owner’s screens and the desk’s other screens save is accepted', async () => {
  await fresh()
  let d = await steps(
    owner, today,
    (x) => saveSettings(x, { ...x.settings, discountLimit: 20, checkInTime: '13:00', checkOutTime: '11:00' },
      [...x.roomTypes.map((t) => (t.id === 'deluxe' ? { ...t, maxGuests: 5 } : t)), { id: '', name: 'Tent', beds: 'Two cots', roomOnlyPrice: 200000, withBreakfastPrice: 250000, maxGuests: 2 }], 'Owner'),
    (x) => addUnit(x, 'T1', last(x.roomTypes).id, 'Owner', ['x6']),
    (x) => saveUnit(x, 'T1', { roomTypeId: last(x.roomTypes).id, specIds: ['x1', 'x6'] }, 'Owner'),
    (x) => saveSpec(x, { id: '', name: 'Lake view' }, 'Owner'),
    (x) => setSpecRooms(x, last(x.roomSpecs).id, ['T1', 'E9', 'E10'], 'Owner'),
    (x) => removeSpec(x, last(x.roomSpecs).id, 'Owner'),
    (x) => setTwoSided(x, 'Driving licence', true, 'Owner'),
    (x) => saveStaff(x, { id: '', name: 'New Person', role: 'Housekeeping', mobile: '5550001111', shift: 'Evening', active: true }, 'Owner'),
    (x) => saveStaff(x, { ...x.staff[0], active: false }, 'Owner'),
    (x) => markAttendance(x, 'e2', true, 'Owner'),
    (x) => markAttendance(x, 'e2', false, 'Owner'),
    (x) => addStockItem(x, { name: 'Hand wash', unitOfMeasure: 'bottles', lowStockLevel: 5 }, 12, 'Owner'),
    (x) => recordStock(x, last(x.stockItems).id, 2, 'Damaged', 'Owner'),
    (x) => removeUnit(x, 'T1', 'Owner'),
    (x) => saveSettings(x, x.settings, x.roomTypes.filter((t) => t.name !== 'Tent'), 'Owner'),
  )
  assert.deepEqual([d.settings.discountLimit, d.roomTypes.length, d.staff.length, last(d.stockMovements).quantity], [20, 4, 11, -2])

  // The desk: guest details, an ID with two sides, one more adult, a guest moved to another room of the same kind
  const inHouse = d.bookings.find((b) => b.status === 'Checked-in' && b.unitId === '102')!
  const coming = d.bookings.find((b) => b.status === 'Confirmed' && b.unitId === '104')!
  const other = (x: Data) => freeUnits(x, today, inHouse.checkOut, inHouse.adults + inHouse.children).find((u) => roomState(x, u.id) === 'Clean' && roomTypeOf(x, u.id).id === roomTypeOf(x, '102').id)!.id
  d = await steps(
    desk, today,
    (x) => saveGuest(x, x.guests[0].id, { name: x.guests[0].name, notes: 'Likes tea', mobile: '+91 55500 00101', address: '12 Lake Road', email: 'aarav@example.com', gstin: '' }),
    (x) => saveInvoiceDetails(x, x.guests[1].id, { address: 'Pune', email: '', gstin: '27ABCDE1234F1Z5' }),
    (x) => saveIdDocument(x, { bookingId: housed(x).id, adult: 1, name: 'Second Adult', idType: 'Aadhaar', pages: [{ side: 'front', imageKey: 'a' }, { side: 'back', imageKey: 'b' }] }),
    (x) => addAdult(x, coming.id),
    (x) => changeStay(x, inHouse.id, { unitId: other(x) }),
  )
  assert.equal(d.units.find((u) => u.id === '102')!.clean, false)
  assert.equal(d.bookings.find((b) => b.id === coming.id)!.adults, coming.adults + 1)

  // A repair past its date that nobody marked finished: the room is used again, and the guest checks in
  d = await steps(desk, today, (x) => blockForRepair(x, 'E12', today, addDays(today, 1), 'Paint'))
  const later = addDays(today, 2)
  await setToday(later)
  try {
    d = await steps(desk, later, (x) => createStay(x, { ...stay('E12', 'Late Guest', 2), mobile: '5550007780' }), (x) => checkIn(x, last(x.bookings).id, ids(1)))
    assert.equal(last(d.bookings).status, 'Checked-in')
  } finally {
    await setToday(today)
  }
})

// ---------- Let-off nights, moves to a dearer room, what is kept of an advance ----------

/** The bill as the server works it out, beside the app's. */
async function bothBills(d: Data, id: string) {
  const mine = billFor(d, d.bookings.find((b) => b.id === id)!)
  const row = (await base.db.query<Record<string, string>>(`select (private.bill(body)).* from private.records where kind = 'bookings' and id = $1`, [id])).rows[0]
  assert.deepEqual([Number(row.total), Number(row.balance), Number(row.waiting)], [mine.total, mine.balance, mine.refundsWaiting], id)
  return mine
}

test('extra nights that are let off stay off the bill, and are let off only the way the app does it', async () => {
  await fresh()
  const id = housed(await open(desk)).id
  const late = addDays(today, 2)
  await setToday(late)
  try {
    // Someone else was due in the room on those nights, so that booking moves first
    let d = on(await open(desk), late)
    for (const w of d.bookings.filter((x) => x.unitId === 'E5' && x.status === 'Confirmed')) d = await steps(desk, late, (x) => changeStay(x, w.id, { unitId: 'E9' }, 'Receptionist'))
    const b = housed(d)
    const before = await bothBills(d, id)
    const off = (waived: object = {}, more: object = {}): Change[] => [['bookings', id, { ...b, checkOut: late, waived: { until: late, reason: 'Flight cancelled', nights: 2, ...waived }, ...more }]]
    const onTime = d.bookings.find((x) => x.status === 'Checked-in' && x.checkOut === late)!
    await refusedAll(d, [
      [off({ nights: 1 }), /left off only for a guest who has stayed on/],
      [off({ nights: 3 }), /left off only for a guest who has stayed on/],
      [off({ nights: undefined }), /left off only for a guest who has stayed on/],
      [off({ nights: 2.5 }), /booking is not complete/],
      [off({ reason: ' ' }), /left off only for a guest who has stayed on/],
      [off({ until: addDays(late, -1) }), /left off only for a guest who has stayed on/],
      // The old way: the check-out left where it was
      [off({}, { checkOut: b.checkOut }), /left off only for a guest who has stayed on/],
      [off({}, { children: b.children + 1 }), /left off only for a guest who has stayed on/],
      [off({}, { discountPerNight: 100 }), /left off only for a guest who has stayed on/],
      // A guest who has not stayed on
      [[['bookings', onTime.id, { ...onTime, waived: { until: late, reason: 'Friend', nights: 1 } }]], /left off only for a guest who has stayed on/],
      [[['bookings', onTime.id, { ...onTime, checkOut: addDays(late, 1), waived: { until: addDays(late, 1), reason: 'Friend', nights: 1 } }]], /left off only for a guest who has stayed on/],
    ])
    d = await steps(desk, late, (x) => waiveOverstay(x, id, 'Flight cancelled'))
    assert.deepEqual([housed(d).checkOut, housed(d).waived], [late, { until: late, reason: 'Flight cancelled', nights: 2 }])
    const after = await bothBills(d, id)
    assert.deepEqual([after.nights, after.freeNights, after.total], [before.nights, 2, before.total])
    assert.ok((await open(owner)).log.some((l) => l.text.endsWith(`extra nights to ${late.slice(8)} Dec not charged, Flight cancelled`)))

    // What was let off cannot be taken back, rewritten or cut out of the stay
    const now = housed(d)
    await refusedAll(d, [
      [[['bookings', id, { ...now, waived: undefined }]], /left off only for a guest who has stayed on/],
      [[['bookings', id, { ...now, waived: { ...now.waived, nights: 5 } }]], /left off only for a guest who has stayed on/],
      [[['bookings', id, { ...now, waived: { ...now.waived, reason: 'Other' } }]], /left off only for a guest who has stayed on/],
      [[['bookings', id, { ...now, checkOut: addDays(late, -1) }]], /were left off this bill, so check-out cannot be before then/],
    ])
    // The stay goes on for one more night: that night is charged, the two let off are not
    d = await steps(desk, late, (x) => changeStay(x, id, { checkOut: addDays(late, 1) }, 'Receptionist'))
    const longer = await bothBills(d, id)
    assert.deepEqual([longer.nights, longer.freeNights], [before.nights + 1, 2])

    // Two days later the guest is still here: one more night is let off, and then the guest pays and leaves
    const later = addDays(late, 2)
    await setToday(later)
    d = await steps(desk, later, (x) => waiveOverstay(x, id, 'Storm'))
    assert.deepEqual(housed(d).waived, { until: later, reason: 'Flight cancelled; Storm', nights: 3 })
    assert.equal((await bothBills(d, id)).nights, before.nights + 1)
    d = await steps(desk, later, (x) => ({ ok: true, data: pay(x, id) }), (x) => checkOut(x, id))
    assert.equal(d.bookings.find((x) => x.id === id)!.status, 'Checked-out')
    await bothBills(d, id)

    // Nights let off before they were counted on the booking: the check-out stayed where it was
    const old = d.bookings.find((x) => x.status === 'Checked-in' && x.checkOut < later && !x.waived)!
    const oldWay = { ...old, waived: { until: later, reason: 'Old way' } }
    await base.db.query(`update private.records set body = $1 where kind = 'bookings' and id = $2`, [JSON.stringify(oldWay), old.id])
    d = on(await open(desk), later)
    // Longer by a night: the nights let off are counted now, so they stay off the bill
    const more = must(changeStay(d, old.id, { checkOut: addDays(later, 1) }, 'Receptionist'))
    assert.equal(more.bookings.find((x) => x.id === old.id)!.waived!.nights, (Date.parse(later) - Date.parse(old.checkOut)) / 86_400_000)
    await assert.rejects(send(desk, d.revision!, [['bookings', old.id, { ...oldWay, checkOut: addDays(later, 1), waived: { ...oldWay.waived, nights: 1 } }]]), /left off only for a guest who has stayed on/)
    await save(desk, d, more)
    d = on(await open(desk), later)
    assert.equal((await bothBills(d, old.id)).freeNights, more.bookings.find((x) => x.id === old.id)!.waived!.nights)
  } finally {
    await setToday(today)
  }
})

test('a move to a dearer room raises the price for the desk, and only the owner can keep the old one', async () => {
  await fresh()
  let d = await open(desk)
  const price = (unitId: string, b: Booking) => (b.mealPlan === 'With breakfast' ? roomTypeOf(d, unitId).withBreakfastPrice : roomTypeOf(d, unitId).roomOnlyPrice)
  const b = d.bookings.find((x) => x.status === 'Confirmed' && x.checkIn > today && roomTypeOf(d, x.unitId).id === 'deluxe' && x.pricePerNight === price(x.unitId, x))!
  const free = freeUnits(d, b.checkIn, b.checkOut, b.adults + b.children).filter((u) => u.id !== b.unitId)
  const dear = free.find((u) => roomTypeOf(d, u.id).id === 'family')!.id
  const same = free.find((u) => roomTypeOf(d, u.id).id === 'deluxe')!.id
  const more = price(dear, b) - price(b.unitId, b)
  const moved = (unitId: string, pricePerNight = b.pricePerNight): Change[] => [['bookings', b.id, { ...b, unitId, pricePerNight }]]
  const family = d.bookings.find((x) => x.status === 'Confirmed' && x.checkIn > today && roomTypeOf(d, x.unitId).id === 'family')!
  const cheap = freeUnits(d, family.checkIn, family.checkOut, 1).find((u) => roomTypeOf(d, u.id).id === 'deluxe')!.id
  for (const [changes, reason] of [
    [moved(dear), /costs more, so the price becomes ₹12,000 a night. Only the owner can keep the old price/],
    [moved(dear, b.pricePerNight + more - 100), /costs more, so the price becomes/],
    [moved(dear, b.pricePerNight + more + 100), /costs more, so the price becomes/],
    [moved(same, b.pricePerNight + 100), /agreed price of a booking cannot be changed/],
    [moved(same, b.pricePerNight - 100), /agreed price of a booking cannot be changed/],
    // To a cheaper kind of room the price stays as agreed
    [[['bookings', family.id, { ...family, unitId: cheap, adults: 1, children: 0, pricePerNight: price(cheap, family) }]], /agreed price of a booking cannot be changed/],
  ] as [Change[], RegExp][])
    await assert.rejects(send(desk, d.revision!, changes), reason, JSON.stringify(changes))
  // The owner cannot make up a price either, but can keep the agreed one
  await assert.rejects(send(owner, d.revision!, moved(dear, b.pricePerNight - 100)), /costs more, so the price becomes/)
  d = await steps(owner, today, (x) => changeStay(x, b.id, { unitId: dear }, 'Owner'))
  assert.deepEqual([d.bookings.find((x) => x.id === b.id)!.unitId, d.bookings.find((x) => x.id === b.id)!.pricePerNight], [dear, b.pricePerNight])
  // Back to a room of the first kind, and then the desk makes the same move: the price goes up by the difference
  d = await steps(desk, today, (x) => changeStay(x, b.id, { unitId: same }, 'Receptionist'), (x) => changeStay(x, b.id, { unitId: dear }, 'Receptionist'))
  assert.deepEqual([d.bookings.find((x) => x.id === b.id)!.unitId, d.bookings.find((x) => x.id === b.id)!.pricePerNight], [dear, b.pricePerNight + more])
  assert.match((await open(owner)).log.at(-1)!.text, new RegExp(`room ${dear}, was ${same}, price ₹12,000, was ₹4,500`))
  await bothBills(d, b.id)
})

test('a cancelled booking keeps exactly what was kept, to the paisa, and a refund that is refused is kept too', async () => {
  await fresh()
  // An advance with paise, part of it asked back when the booking is cancelled
  let d = await steps(desk, today, (x) => createStay(x, { ...stay('E30', 'Odd Guest'), advance: cash(100075) }))
  const odd = last(d.bookings).id
  d = await steps(desk, today, (x) => cancelBooking(x, odd, 'Cancelled', cash(33333), 'Receptionist'))
  const kept = await bothBills(d, odd)
  assert.deepEqual([kept.total, kept.balance, kept.refundsWaiting], [66742, -33333, 33333])
  const invoice = last(d.bookings).closed!.invoiceNo
  assert.ok(invoice)
  const asked = last(d.payments)
  const refuse = (more: Change[] = []): Change[] => [['payments', asked.id, { ...asked, approval: 'Rejected' }], ...more]
  const charge = (change: object = {}, id = 'c900'): Change => ['charges', id, { id, bookingId: odd, date: today, description: 'Cancellation charge', amount: 33333, gstRate: 0, ...change }]
  const closedBooking = last(d.bookings)
  const tries: [Change[], RegExp][] = [
    [refuse(), /refused on a cancelled booking is kept as a cancellation charge of the same amount/],
    [refuse([charge({ amount: 33332 })]), /kept as a cancellation charge of the same amount/],
    [refuse([charge(), charge({}, 'c901')]), /kept as a cancellation charge of the same amount/],
    [refuse([charge({ gstRate: 18 })]), /cancellation charge has no GST/],
    [refuse([charge({ description: 'Late fee' })]), /stay is finished, so charges cannot be added/],
    [refuse([charge({ date: '2026-01-01' })]), /date on this computer/],
    // No refund is refused, so nothing more is kept and nothing about the booking changes
    [[charge()], /stay is finished, so charges cannot be added/],
    [[['bookings', odd, { ...closedBooking, closed: { ...closedBooking.closed, invoiceNo: 'SR/26-27/9999' } }]], /stay is finished, so it cannot be changed/],
    [refuse([charge(), ['bookings', odd, { ...closedBooking, adults: 2 }]]), /stay is finished, so it cannot be changed/],
  ]
  for (const [changes, reason] of tries) await assert.rejects(send(owner, d.revision!, changes), reason, JSON.stringify(changes).slice(0, 200))
  await assert.rejects(send(desk, d.revision!, refuse([charge()])), /Only the owner can decide a refund/)
  d = await steps(owner, today, (x) => decideRefund(x, asked.id, false, 'Owner'))
  const all = await bothBills(d, odd)
  assert.deepEqual([all.total, all.balance, all.refundsWaiting, d.bookings.find((x) => x.id === odd)!.closed!.invoiceNo], [100075, 0, 0, invoice])
  assert.ok(d.log.some((l) => l.text === `${odd}: Cancellation charge, ₹333.33 added to the bill`))

  // Everything was to go back, so there was no invoice. When the refund is refused there is one: the next of the year
  d = await steps(desk, today, (x) => createStay(x, { ...stay('E31', 'Second Guest'), mobile: '5550007781', advance: cash(200000) }))
  const second = last(d.bookings).id
  d = await steps(desk, today, (x) => cancelBooking(x, second, 'Cancelled', cash(200000), 'Receptionist'))
  assert.equal(last(d.bookings).closed!.invoiceNo, undefined)
  const whole = must(decideRefund(d, last(d.payments).id, false, 'Owner'))
  const sent = changedRecords(d, whole)
  assert.deepEqual(sent.map(([k]) => k).toSorted(), ['bookings', 'charges', 'payments'])
  const numbered = (invoiceNo: string | undefined): Change[] => sent.map(([k, i, r]): Change => (k === 'bookings' ? [k, i, { ...r, closed: { ...(r as Booking).closed, invoiceNo } }] : [k, i, r]))
  await assert.rejects(send(owner, d.revision!, numbered('SR/26-27/9999')), /Invoice number SR\/26-27\/9999 is not the next one/)
  await assert.rejects(send(owner, d.revision!, numbered(invoice)), /is not the next one/)
  await assert.rejects(send(owner, d.revision!, sent.filter(([k]) => k !== 'bookings')), /invoice is not complete/)
  await save(owner, d, whole)
  d = await open(owner)
  assert.match(last(d.bookings).closed!.invoiceNo!, /^SR\/26-27\/\d{4}$/)
  assert.notEqual(last(d.bookings).closed!.invoiceNo, invoice)
  assert.equal((await bothBills(d, second)).balance, 0)

  // On a later day the new invoice is dated the day its number is given, so the numbers stay in the order of their dates
  d = await steps(desk, today, (x) => createStay(x, { ...stay('E35', 'Third Guest'), mobile: '5550007785', advance: cash(150000) }))
  const third = last(d.bookings).id
  d = await steps(desk, today, (x) => cancelBooking(x, third, 'Cancelled', cash(150000), 'Receptionist'))
  const later = addDays(today, 3)
  await setToday(later)
  try {
    d = on(await open(owner), later)
    const dated = must(decideRefund(d, last(d.payments).id, false, 'Owner'))
    assert.equal(last(dated.bookings).closed!.date, later)
    const oldDate = changedRecords(d, dated).map(([k, i, r]): Change => (k === 'bookings' ? [k, i, { ...r, closed: { ...(r as Booking).closed, date: today } }] : [k, i, r]))
    await assert.rejects(send(owner, d.revision!, oldDate), /date on this computer is wrong/)
    await save(owner, d, dated)
    d = on(await open(owner), later)
    assert.deepEqual([last(d.bookings).closed!.date, (await bothBills(d, third)).balance], [later, 0])
  } finally {
    await setToday(today)
  }
  d = await open(owner)

  // Two rooms cancelled together. The first gets all its money back and so has no invoice; the second keeps some and has one.
  // When the first room's refund is refused, it goes on the invoice the rooms share.
  d = await steps(desk, today, (x) => createStay(x, { ...stay('E32', 'Group Guest'), mobile: '5550007782', adults: 2, rooms: 2, unitIds: ['E32', 'E33'], advance: cash(2500000) }))
  const rooms = d.bookings.slice(-2)
  const paid = rooms.map((r) => billFor(d, r).received)
  assert.ok(paid[0] > 0 && paid[1] > 100000, String(paid))
  d = await steps(desk, today, (x) => cancelRooms(x, rooms.map((r) => r.id), 'Cancelled', cash(paid[0] + 100000), 'Receptionist'))
  const [one, two] = d.bookings.slice(-2)
  assert.deepEqual([one.closed!.invoiceNo, typeof two.closed!.invoiceNo], [undefined, 'string'])
  const first = d.payments.find((p) => p.bookingId === one.id && p.kind === 'Refunded')!
  const shared = must(decideRefund(d, first.id, false, 'Owner'))
  const next = changedRecords(d, shared).map(([k, i, r]): Change => (k === 'bookings' ? [k, i, { ...r, closed: { ...(r as Booking).closed, invoiceNo: 'SR/26-27/0099' } }] : [k, i, r]))
  await assert.rejects(send(owner, d.revision!, next), /is not the next one/)
  await save(owner, d, shared)
  d = await open(owner)
  assert.equal(d.bookings.find((x) => x.id === one.id)!.closed!.invoiceNo, two.closed!.invoiceNo)
  for (const r of rooms) await bothBills(d, r.id)

  // On an open bill nobody is owed 50 paise that were not paid, and a refund that is refused there adds nothing
  const here = d.bookings.find((x) => x.status === 'Checked-in')!
  const due = billFor(d, here).balance
  await assert.rejects(send(desk, d.revision!, [['payments', 'p900', { id: 'p900', bookingId: here.id, date: today, amount: due >= 0 ? 50 : -due + 50, mode: 'Cash', reference: '', kind: 'Refunded', approval: 'Requested' }]]), /not owed this much/)
  // A stay made shorter after it was paid for: the desk asks to return the difference, the owner refuses, and nothing is added
  d = await steps(
    desk, today,
    (x) => createStay(x, { ...stay('E34', 'Short Guest'), mobile: '5550007784', checkOut: addDays(today, 44), advance: cash(1000000) }),
    (x) => changeStay(x, last(x.bookings).id, { checkOut: addDays(today, 41) }, 'Receptionist'),
    (x) => requestRefund(x, last(x.bookings).id, cash(-billFor(x, last(x.bookings)).balance), 'Receptionist'),
  )
  const waiting = last(d.payments)
  assert.deepEqual([waiting.kind, waiting.kind === 'Refunded' && waiting.approval], ['Refunded', 'Requested'])
  const charges = d.charges.length
  d = await steps(owner, today, (x) => decideRefund(x, waiting.id, false, 'Owner'))
  assert.equal(d.charges.length, charges)
})

test('a repair from today stops the cleaning, a guest moving in ends a repair past its date, and charges keep their names and rates', async () => {
  await fresh()
  const at = `${today}T05:00:00.000Z`
  let d = await steps(desk, today, (x) => giveJob(x, '106', 'e4', at), (x) => startCleaning(x, '106', at), (x) => blockForRepair(x, '106', today, addDays(today, 2), 'Leak'))
  assert.deepEqual([d.jobs.filter((j) => j.unitId === '106').length, d.units.find((u) => u.id === '106')!.cleaning, last(d.repairBlocks).unitId], [0, undefined, '106'])

  // 206 is under repair with somebody working on it. Days after its ready date a guest checks in: the repair and the work are over
  d = await steps(desk, today, (x) => giveJob(x, '206', 'e8', at))
  const repair = d.repairBlocks.find((r) => r.unitId === '206')!
  const later = addDays(today, 5)
  await setToday(later)
  try {
    d = await steps(desk, later, (x) => createStay(x, { ...stay('206', 'Late Guest', 5), mobile: '5550007783' }), (x) => checkIn(x, last(x.bookings).id, ids(1), `${later}T06:00:00.000Z`))
    assert.deepEqual(d.repairBlocks.find((r) => r.id === repair.id), { ...repair, done: true })
    assert.ok(d.jobs.find((j) => j.unitId === '206')!.finished)
  } finally {
    await setToday(today)
  }

  // Dinner is given 5% GST. Typed by hand it is still Dinner, with or without a number after it
  d = await steps(owner, today, (x) => saveSettings(x, { ...x.settings, extras: x.settings.extras.map((e) => (e.name === 'Dinner' ? { ...e, gstRate: 5 } : e)) }, x.roomTypes, 'Owner'))
  const id = housed(d).id
  const charge = (description: string, gstRate: number): Change[] => [['charges', 'c900', { id: 'c900', bookingId: id, date: today, description, amount: 180000, gstRate }]]
  await refusedAll(d, [
    [charge('Dinner × 3', 18), /GST rate of this service has changed/],
    [charge('Dinner×3', 18), /GST rate of this service has changed/],
    [charge('Dinner', 18), /GST rate of this service has changed/],
    [charge('Dinner for 3', 5), /GST rate of this service has changed/],
    [charge('Cancellation charge', 18), /name is kept for cancelled bookings/],
    [charge('cancellation  CHARGE', 18), /name is kept for cancelled bookings/],
  ])
  d = await steps(desk, today, (x) => addCharge(x, id, { description: 'Dinner × 3', amount: 180000, gstRate: 18 }), (x) => addCharge(x, id, { description: 'Dinner for 3', amount: 180000, gstRate: 18 }))
  assert.deepEqual(d.charges.slice(-2).map((c) => c.gstRate), [5, 18])
})

test('today is the day in India, as it is in the app', async () => {
  const plain = await localDatabase()
  const { day } = (await plain.db.query<{ day: string }>(`select private.today()::text as day, private.iso(private.today()) as iso`)).rows[0]
  const india = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  // Asked twice in case midnight in India falls between the two
  assert.ok([india(), deviceToday()].includes(day), `${day} against ${india()}`)
  await plain.db.close()
})

test('a payment that money was returned out of stays on the bill', async () => {
  await fresh()
  // A stay paid in advance and then made shorter, so the guest is owed the difference
  let d = await steps(
    desk, today,
    (x) => createStay(x, { ...stay('E34', 'Short Guest'), mobile: '5550007784', checkOut: addDays(today, 44), advance: cash(1000000) }),
    (x) => changeStay(x, last(x.bookings).id, { checkOut: addDays(today, 41) }, 'Receptionist'),
  )
  const id = last(d.bookings).id
  const advance = d.payments.find((p) => p.bookingId === id && p.kind === 'Received')!
  const entry = { kind: 'payments' as const, id: advance.id }
  const wrong = (state: string): Change[] => [['payments', advance.id, { ...advance, correction: { state, reason: 'Wrong room' } }]]
  // Reported wrong while nothing has been returned: fine. Then a refund is asked for, and the correction can no longer be approved
  d = await steps(desk, today, (x) => correctEntry(x, entry, 'Wrong room', 'Receptionist'), (x) => requestRefund(x, id, cash(5000), 'Receptionist'))
  const refund = last(d.payments)
  await assert.rejects(send(owner, d.revision!, wrong('Approved')), /refund out of this money is waiting for the owner/)
  assert.equal(decideCorrection(d, entry, true, 'Owner').ok, false)
  d = await steps(owner, today, (x) => decideCorrection(x, entry, false, 'Owner'))
  const kept = d.payments.find((p) => p.id === advance.id)!
  const again = (state: string): Change[] => [['payments', kept.id, { ...kept, correction: { state, reason: 'Wrong room' } }]]
  await assert.rejects(send(desk, d.revision!, again('Requested')), /refund out of this money is waiting for the owner/)
  await assert.rejects(send(owner, d.revision!, again('Approved')), /refund out of this money is waiting for the owner/)
  // Paid out: the same, in other words
  d = await steps(owner, today, (x) => decideRefund(x, refund.id, true, 'Owner'))
  await assert.rejects(send(desk, d.revision!, again('Requested')), /Money was returned to the guest out of this payment/)
  await assert.rejects(send(owner, d.revision!, again('Approved')), /Money was returned to the guest out of this payment/)
  assert.equal(correctEntry(d, entry, 'Wrong room', 'Owner').ok, false)
  // With the refund itself taken off the bill, the payment can go too
  d = await steps(owner, today, (x) => correctEntry(x, { kind: 'payments', id: refund.id }, 'Never paid out', 'Owner'), (x) => correctEntry(x, entry, 'Wrong room', 'Owner'))
  assert.ok(d.payments.filter((p) => p.bookingId === id).every((p) => p.correction?.state === 'Approved'))
})

test('a guest in the house can move into a room whose repair is over, but not into one still under repair', async () => {
  await fresh()
  let d = await open(desk)
  const guest = d.bookings.find((b) => b.status === 'Checked-in' && b.unitId === '102')!
  const kind = roomTypeOf(d, '102').id
  const [ready, closed] = freeUnits(d, today, addDays(today, 6), guest.adults + guest.children).filter((u) => u.id !== '102' && roomTypeOf(d, u.id).id === kind && roomState(d, u.id) === 'Clean').map((u) => u.id)
  d = await steps(
    desk, today,
    (x) => changeStay(x, guest.id, { checkOut: addDays(today, 5) }, 'Receptionist'),
    (x) => blockForRepair(x, ready, today, addDays(today, 2), 'Paint'),
    (x) => blockForRepair(x, closed, today, addDays(today, 5), 'Roof'),
  )
  const later = addDays(today, 2)
  await setToday(later)
  try {
    d = on(await open(desk), later)
    const here = d.bookings.find((b) => b.id === guest.id)!
    await assert.rejects(send(desk, d.revision!, [['bookings', here.id, { ...here, unitId: closed }]]), /repair and a booking on the same night/)
    // The nights already spent lie in the days the other room was being painted. That does not matter: the paint is dry
    d = await steps(desk, later, (x) => changeStay(x, guest.id, { unitId: ready }, 'Receptionist', `${later}T06:00:00.000Z`))
    assert.deepEqual([d.bookings.find((b) => b.id === guest.id)!.unitId, d.repairBlocks.find((r) => r.unitId === ready)!.done, d.units.find((u) => u.id === '102')!.clean], [ready, true, false])
  } finally {
    await setToday(today)
  }
})
