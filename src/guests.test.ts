import assert from 'node:assert/strict'
import test from 'node:test'
import { guestHistory, pastIds, saveGuest } from './guests.ts'
import { sampleData } from './sample.ts'

const data = sampleData('2026-12-23')

test('every booking appears under its guest exactly once', () => {
  const shown = data.guests.flatMap((g) => {
    const h = guestHistory(data, g.id)
    return [...h.staying, ...h.upcoming, ...h.past, ...h.notStayed].map((b) => b.id)
  })
  assert.deepEqual(shown.toSorted(), data.bookings.map((b) => b.id).toSorted())
})

test('a returning guest: past stays newest first, advances not counted as spent', () => {
  const h = guestHistory(data, 'g1')
  assert.deepEqual(h.past.map((b) => b.unitId), ['E1', '101'])
  assert.deepEqual(h.upcoming.map((b) => b.unitId), ['E2'])
  // 2 nights × ₹4,500 + 5%, and 2 nights × ₹9,200 + 18%
  assert.equal(h.spent, 945000 + 2171200)
  // One night's stay of ₹4,725 and a ₹2,000 cancellation charge
  assert.equal(guestHistory(data, 'g6').spent, 472500 + 200000)
})

test('name and notes are saved, and a blank name is refused', () => {
  const r = saveGuest(data, 'g2', { name: ' Meera J ', notes: ' Late arrival ' })
  assert.ok(r.ok)
  assert.deepEqual(r.data.guests[1], { ...data.guests[1], name: 'Meera J', notes: 'Late arrival' })
  assert.equal(data.guests[1].name, 'Meera Joshi')
  assert.equal(saveGuest(data, 'g2', { name: ' ', notes: '' }).ok, false)
})

test('mobile, address and email can be corrected, but not into someone already saved', () => {
  const r = saveGuest(data, 'g2', { name: 'Meera Joshi', notes: '', mobile: '+91 55500 09999', address: ' 1 Test  Road ', email: 'm@example.com' })
  assert.ok(r.ok)
  const g = r.data.guests[1]
  assert.deepEqual([g.mobile, g.address, g.email, g.gstin], ['5550009999', '1 Test Road', 'm@example.com', undefined])
  const same = saveGuest(data, 'g2', { name: 'aarav kulkarni', notes: '', mobile: '5550000101' })
  assert.match(same.ok ? '' : same.reason, /already saved/)
  assert.equal(saveGuest(data, 'g2', { name: 'Meera', notes: '', mobile: '123' }).ok, false)
  assert.equal(saveGuest(data, 'g2', { name: 'Meera', notes: '', email: 'x' }).ok, false)
})

test('a returning guest’s IDs come from the latest stay, once each, with the scan', () => {
  const next = data.bookings.find((b) => b.guestId === 'g1' && b.status === 'Confirmed')!
  const latest = data.bookings.find((b) => b.guestId === 'g1' && b.unitId === 'E1')!
  const own = data.guestIds.find((g) => g.bookingId === latest.id && g.name === 'Aarav Kulkarni')!
  const scan = { id: 'd1', bookingId: latest.id, guestId: 'g1', adult: 0, name: 'aarav kulkarni', idType: own.idType, date: latest.checkIn, pages: [] }
  const found = pastIds({ ...data, idDocuments: [scan] }, next)
  assert.equal(new Set(found.map((f) => f.name)).size, found.length)
  const me = found.find((f) => f.name === 'Aarav Kulkarni')!
  assert.deepEqual([me.last4, me.idType, me.stay.id, me.scan?.id], [own.last4, own.idType, latest.id, 'd1'])
  assert.deepEqual(pastIds(data, data.bookings.find((b) => b.guestId === 'g24')!), [])
})
