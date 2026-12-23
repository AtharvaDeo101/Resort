import assert from 'node:assert/strict'
import test from 'node:test'
import { guestHistory, saveGuest } from './guests.ts'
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
  assert.deepEqual(h.past.map((b) => b.unitId), ['C1', '101'])
  assert.deepEqual(h.upcoming.map((b) => b.unitId), ['C2'])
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
