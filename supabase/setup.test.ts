import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { allRecords, type Change, changedRecords, type Loaded, toData, withChanges } from '../src/records.ts'
import {
  addCharge, addDays, addPayment, billFor, blockForRepair, cancelBooking, changeStay, chargeOverstay, checkIn, checkOut, checkOutRooms, clearRecords, correctEntry,
  decideCorrection, decideRefund, dropJob, editBooking, endRepair, giveJob, leaveEarly, markRoom, moveRepair, payRooms, recordStock, removeUnit, requestRefund, type Result, saveSettings, startCleaning, startJob,
  setScanner, waiveOverstay,
} from '../src/rules.ts'
import { createStay } from '../src/newBooking.ts'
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
  await save(desk, one, must(createStay(one, stay('107'))))
  // The same booking number, the usual case
  await assert.rejects(save(owner, two, must(createStay(two, stay('107', 'Other Guest')))), /Someone else changed this/)
  // Even with other numbers, the room rule holds
  const other = must(createStay(two, stay('107', 'Other Guest', 41)))
  const renamed = changedRecords(two, other).map(([k, id, r]): Change => [k, `${id}9`, { ...r, id: `${id}9`, ...(k === 'bookings' ? { guestId: 'g1' } : {}) }])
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
  await assert.rejects(save(owner, d, copied), /Someone else/)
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
  await assert.rejects(send(owner, now.revision!, [['guests', 'g900', { id: 'g900', name: 'Half', mobile: '5550009000' }], ['payments', now.payments[0].id, null]]), /cannot be deleted/)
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
  const free = { ...next, id: 'SR-9000', unitId: 'E9', checkIn: addDays(today, 60), checkOut: addDays(today, 61), groupId: undefined, discountPerNight: 0, extraBedPerNight: 0, mealPlan: 'Room only' as const, pricePerNight: d.roomTypes.find((t) => t.id === 'executive')!.roomOnlyPrice }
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
    [[booking(here, { status: 'Checked-out', pricePerNight: 0, closed: { date: today, gst } })], /while it is being closed/],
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
