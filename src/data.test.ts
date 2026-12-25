import assert from 'node:assert/strict'
import test from 'node:test'
import { deviceToday } from './dates.ts'
import { addDays } from './rules.ts'

const store = new Map<string, string>()
let full = false
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError')
      store.set(k, v)
    },
  },
})

// A fresh import stands in for a page refresh.
let visit = 0
const open = (): Promise<typeof import('./data.ts')> => import(`./data.ts?visit=${++visit}`)

test('a change survives a refresh and Reset restores the starting data', async () => {
  const first = await open()
  const start = structuredClone(first.getState().data)
  let told = 0
  first.subscribe(() => told++)
  assert.ok(await first.save({ ...start, settings: { ...start.settings, demoDate: addDays(start.settings.demoDate, 1) } }))
  assert.equal(told, 1)

  const second = await open()
  assert.equal(second.getState().data.settings.demoDate, addDays(deviceToday(), 1))
  assert.ok(second.reset())
  assert.deepEqual(second.getState().data, start)
  assert.deepEqual((await open()).getState().data, start)
})

test('data saved on an earlier day opens on today, with its records kept', async () => {
  const app = await open()
  const start = structuredClone(app.getState().data)
  await app.save({ ...start, guests: start.guests.slice(1), settings: { ...start.settings, demoDate: addDays(deviceToday(), -2) } })
  const { data } = (await open()).getState()
  assert.equal(data.settings.demoDate, deviceToday())
  assert.equal(data.guests.length, start.guests.length - 1)
  app.reset()
})

test('a failed save changes nothing and says so', async () => {
  const app = await open()
  const before = app.getState().data
  full = true
  assert.equal(await app.save({ ...before, guests: [] }), false)
  full = false
  assert.equal(app.getState().data, before)
  assert.match(app.getState().error, /Not saved/)
  assert.ok(await app.save(before))
  assert.equal(app.getState().error, '')
})

test('unreadable saved data falls back to the starting data', async () => {
  store.set('sagar-demo-v2', '{broken')
  const app = await open()
  assert.equal(app.getState().data.units.length, 95)
  assert.match(app.getState().error, /could not be read/)
  store.clear()
})

test('search finds guests by name or mobile, and bookings by number', async () => {
  const { getState, search } = await open()
  const { data } = getState()
  assert.deepEqual(search(data, ' KULKARNI ').guests.map((g) => g.id), ['g1'])
  assert.deepEqual(search(data, '55500 00102').guests.map((g) => g.id), ['g2'])
  assert.deepEqual(search(data, 'sr-1001').bookings.map((b) => b.id), ['SR-1001'])
  assert.deepEqual(search(data, '1001').bookings.map((b) => b.id), ['SR-1001'])
  assert.deepEqual(search(data, 'a'), { guests: [], bookings: [] })
})

test('floor cleaner and room freshener leave saved data, but not one added by hand', async () => {
  const { withoutRemovedStock, getState } = await open()
  const data = getState().data
  const item = (id: string, name: string) => ({ id, name, unitOfMeasure: 'cans', lowStockLevel: 1 })
  const move = (id: string, itemId: string) => ({ id, itemId, date: '2026-12-23', quantity: 5, reason: 'Stock in' as const })
  const old = {
    ...data,
    stockItems: [...data.stockItems, item('x1', 'Floor cleaner'), item('x2', 'Room freshener'), item('x3', 'Room freshener')],
    stockMovements: [...data.stockMovements, move('x1-1', 'x1'), move('x2-1', 'x2'), move('m9', 'x3')],
  }
  const next = withoutRemovedStock(old)
  assert.equal(next.stockItems.length, data.stockItems.length + 1)
  assert.equal(next.stockItems.at(-1)!.id, 'x3')
  assert.equal(next.stockMovements.length, data.stockMovements.length + 1)
  assert.equal(next.bookings, data.bookings)
})

test('data saved before rooms had specifications opens with every record kept', async () => {
  const { withNewFields, getState } = await open()
  const { data } = getState()
  const old = JSON.parse(JSON.stringify(data, (key, value) => (['roomSpecs', 'specIds', 'food', 'idDocuments', 'twoSidedIds', 'resort', 'log', 'closed'].includes(key) ? undefined : value)))
  const next = withNewFields(old)
  assert.deepEqual(next, data)
  assert.equal(withNewFields(next), next)
})
