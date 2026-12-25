import assert from 'node:assert/strict'
import test from 'node:test'
import { changes, withLog } from './log.ts'
import { addPayment, cancelBooking, markRoom, removeIdDocument, type Result, saveIdDocument, saveSettings } from './rules.ts'
import { sampleData } from './sample.ts'

const data = sampleData('2026-12-23')
const after = (result: Result) => (result.ok ? result.data : assert.fail(result.reason))
const arrival = data.bookings.find((b) => b.unitId === '204' && b.status === 'Confirmed')!

test('each change is one plain line, and nothing changed means no line', () => {
  assert.deepEqual(changes(data, data), [])
  assert.deepEqual(changes(data, structuredClone(data)).filter((l) => l !== 'Attendance marked'), [])
  assert.deepEqual(changes(data, after(markRoom(data, '204', true))), ['Room 204 marked clean'])
  assert.deepEqual(changes(data, after(addPayment(data, arrival.id, { amount: 10000, mode: 'UPI', reference: '' }))), [`${arrival.id}: ₹100 received by UPI`])
  assert.deepEqual(changes(data, after(saveSettings(data, { ...data.settings, roomGstLow: 6 }, data.roomTypes, 'Owner'))), ['Prices, GST or resort settings changed'])
  const cancelled = changes(data, after(cancelBooking(data, arrival.id, 'Cancelled', { amount: 0, mode: 'Cash', reference: '' }, 'Owner')))
  assert.match(cancelled[0], /Neha Mishra: cancelled, invoice SR/)
})

test('a deleted scan stays on record, without the number on the ID', () => {
  const pages = (['front', 'back'] as const).map((side) => ({ side, imageKey: side }))
  const scanned = after(saveIdDocument(data, { bookingId: arrival.id, adult: 0, name: 'Neha Mishra', idType: 'Aadhaar', pages }))
  assert.deepEqual(changes(scanned, after(removeIdDocument(scanned, 'd1', 'Owner'))), [`${arrival.id}: scanned Aadhaar of Neha Mishra deleted`])
})

test('the log keeps the newest lines and never grows without end', () => {
  const full = withLog(data, Array.from({ length: 2100 }, (_, i) => `line ${i}`), { at: '2026-12-23T10:00:00Z', role: 'Owner' })
  assert.deepEqual([full.log.length, full.log.at(-1)!.text], [2000, 'line 2099'])
})
