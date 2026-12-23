import assert from 'node:assert/strict'
import test from 'node:test'
import { addDays } from './rules.ts'
import { sampleData } from './sample.ts'

// Month end, year end and a leap day, so relative dates are exercised.
for (const today of ['2026-12-23', '2026-12-31', '2028-02-28']) {
  const d = sampleData(today)
  const active = d.bookings.filter((b) => b.status === 'Confirmed' || b.status === 'Checked-in')
  const paid = (id: string) =>
    d.payments.filter((p) => p.bookingId === id && p.kind === 'Received').reduce((n, p) => n + p.amount, 0)
  const left = (itemId: string) =>
    d.stockMovements.filter((m) => m.itemId === itemId).reduce((n, m) => n + m.quantity, 0)

  test(`${today}: sizes and links`, () => {
    assert.deepEqual(
      [d.units, d.guests, d.bookings, d.stockItems, d.staff].map((x) => x.length),
      [95, 30, 40, 13, 10],
    )
    // The owner's counts; the 4 Family rooms are a placeholder
    assert.deepEqual(d.roomTypes.map((t) => [t.name, d.units.filter((u) => u.roomTypeId === t.id).length]), [
      ['Deluxe Room', 14],
      ['Executive Room', 56],
      ['Suite Room', 21],
      ['Family Room', 4],
    ])
    for (const list of [d.units, d.guests, d.bookings, d.guestIds, d.charges, d.payments, d.stockMovements])
      assert.equal(new Set(list.map((x) => x.id)).size, list.length)
    assert.equal(new Set(d.guests.map((g) => g.mobile)).size, 30)
    for (const g of d.guests) assert.ok(d.bookings.some((b) => b.guestId === g.id), `${g.name} has no booking`)
    for (const b of d.bookings) {
      const unit = d.units.find((u) => u.id === b.unitId)
      const type = d.roomTypes.find((t) => t.id === unit?.roomTypeId)
      assert.ok(type && d.guests.some((g) => g.id === b.guestId), b.id)
      assert.ok(b.adults + b.children <= type.maxGuests, `${b.id} is over capacity`)
      assert.ok(b.discountPerNight * 100 <= b.pricePerNight * d.settings.discountLimit, b.id)
    }
    for (const p of [...d.payments, ...d.charges]) {
      assert.ok(Number.isInteger(p.amount) && p.amount > 0, p.id)
      assert.ok(p.date <= today, `${p.id} is in the future`)
    }
  })

  test(`${today}: statuses fit the dates and no unit is double-booked`, () => {
    for (const b of d.bookings) {
      assert.ok(b.checkIn < b.checkOut, b.id)
      if (b.status === 'Confirmed') assert.ok(b.checkIn >= today, b.id)
      if (b.status === 'Checked-in') assert.ok(b.checkIn <= today && b.checkOut >= today, b.id)
      if (b.status === 'Checked-out') assert.ok(b.checkOut <= today, b.id)
      const ids = d.guestIds.filter((g) => g.bookingId === b.id)
      const arrived = b.status === 'Checked-in' || b.status === 'Checked-out'
      assert.equal(ids.length, arrived ? b.adults : 0, b.id)
      assert.ok(ids.every((g) => /^\d{4}$/.test(g.last4)), b.id)
    }
    const stays = [
      ...d.bookings
        .filter((b) => b.status !== 'Cancelled' && b.status !== 'No-show')
        .map((b) => ({ id: b.id, unitId: b.unitId, from: b.checkIn, to: b.checkOut })),
      ...d.repairBlocks,
    ]
    for (const a of stays)
      for (const b of stays)
        if (a !== b && a.unitId === b.unitId) assert.ok(a.from >= b.to || a.to <= b.from, `${a.id} clashes with ${b.id}`)
  })

  test(`${today}: the plan's six special cases and both test bills`, () => {
    const dirty = d.units.filter((u) => !u.clean).map((u) => u.id)
    assert.ok(active.some((b) => b.status === 'Confirmed' && b.checkIn === today && dirty.includes(b.unitId)))
    assert.ok(d.repairBlocks.some((r) => r.from <= today && r.to > today))
    assert.ok(d.bookings.filter((b) => b.guestId === 'g1').length >= 3)
    assert.ok(active.some((a) => a.checkOut === today && active.some((b) => b.unitId === a.unitId && b.checkIn === today)))
    assert.ok(d.stockItems.some((s) => left(s.id) <= s.lowStockLevel))
    assert.ok(d.stockItems.every((s) => left(s.id) >= 0))

    // Unpaid departure: the ₹20,768 Executive bill with ₹5,000 paid
    const due = active.find((b) => b.unitId === 'E5' && b.checkOut === today)!
    assert.equal(due.pricePerNight, 840000)
    assert.equal(due.checkIn, addDays(today, -2))
    assert.equal(paid(due.id), 500000)
    // Settled deluxe bill: ₹5,144
    assert.equal(paid(d.bookings.find((b) => b.guestId === 'g7')!.id), 514400)
    for (const b of d.bookings) if (b.status === 'Checked-out') assert.ok(paid(b.id) > 0, b.id)
  })
}

test('each call returns separate data, so Reset cannot be polluted by edits', () => {
  const a = sampleData('2026-12-23')
  a.roomTypes[0].roomOnlyPrice = 1
  a.settings.extras[0].price = 1
  assert.equal(sampleData('2026-12-23').roomTypes[0].roomOnlyPrice, 450000)
  assert.equal(sampleData('2026-12-23').settings.extras[0].price, 80000)
})
