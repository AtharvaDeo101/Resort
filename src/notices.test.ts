import assert from 'node:assert/strict'
import test from 'node:test'
import { todayNotices } from './notices.ts'
import { addDays, todaySummary } from './rules.ts'
import { sampleData } from './sample.ts'

const data = sampleData('2026-12-23')
const find = (kind: string, d = data, role: 'Owner' | 'Receptionist' = 'Owner') => todayNotices(d, role).find((n) => n.kind === kind)

test('the notices carry the same numbers as the Today screen', () => {
  const s = todaySummary(data)
  assert.equal(find('arrivals')?.title, `${s.arrivals.length} guests to check in`)
  assert.match(find('arrivals')!.body, /and 1 more$/)
  assert.equal(find('departures')?.title, `${s.departures.length} guests to check out`)
  assert.equal(find('occupied')?.title, `${s.occupied} of ${s.units} rooms occupied`)
  assert.equal(find('rooms')?.body, '204 is dirty, E5 is occupied')
})

test('only the owner is told about refunds, and an empty day leaves only the rooms', () => {
  assert.ok(find('refunds'))
  assert.equal(find('refunds', data, 'Receptionist'), undefined)
  assert.deepEqual(
    todayNotices({ ...data, bookings: [], payments: [] }, 'Owner').map((n) => n.kind),
    ['occupied'],
  )
})

test('guests who did not come yesterday are marked late', () => {
  const next = { ...data, settings: { ...data.settings, demoDate: addDays('2026-12-23', 1) } }
  assert.equal(find('arrivals')?.time, 'Today')
  assert.equal(find('arrivals', next)?.time, `${todaySummary(data).arrivals.length} late`)
})
