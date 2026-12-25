import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { allRecords, type Change, changedRecords, type Loaded, toData, withChanges } from '../src/records.ts'
import {
  addCharge, addDays, addPayment, blockForRepair, cancelBooking, checkOut, clearRecords, decideRefund, editBooking, endRepair, markRoom, recordStock, removeUnit,
  requestRefund, type Result, saveSettings, startCleaning,
} from '../src/rules.ts'
import { createStay } from '../src/newBooking.ts'
import { sampleData } from '../src/sample.ts'
import type { Data, Role } from '../src/types.ts'
import { localDatabase } from './local.ts'

const today = '2026-12-25'
let base: Awaited<ReturnType<typeof localDatabase>>
let owner = ''
let desk = ''
let stranger = ''

before(async () => {
  base = await localDatabase()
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
const send = (user: string, seen: number, changes: Change[], replace = false, log = ['Something']) =>
  base.call<Loaded>(user, 'save_changes', { p_seen: seen, p_changes: changes, p_log: log, p_replace: replace })
const fresh = async () => {
  await send(owner, 0, allRecords(sampleData(today)), true, ['Sample'])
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
  for (const f of ['load_changes(0)', "save_changes(0, '[]', '{}', false)", 'list_people()', "can_delete_scan('a', 'b')"])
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
  assert.deepEqual([d.staff, d.attendance, d.log], [[], [], []])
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
  await assert.rejects(send(owner, now.revision!, [['guests', 'g900', { id: 'g900', name: 'Half' }], ['payments', now.payments[0].id, null]]), /cannot be deleted/)
  assert.ok(!(await open(owner)).guests.some((g) => g.id === 'g900'))
})

test('start fresh empties the records and keeps the rooms', async () => {
  await fresh()
  const d = await open(owner)
  await send(owner, d.revision!, allRecords(must(clearRecords(d, 'Owner'))), true, ['All records cleared'])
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
  assert.equal((await open(owner)).bookings.length, d.bookings.length)
})
