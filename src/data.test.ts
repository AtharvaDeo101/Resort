import assert from 'node:assert/strict'
import test from 'node:test'
import { deviceToday } from './dates.ts'
import { addDays } from './rules.ts'

const store = new Map<string, string>()
let full = false
/** The most characters the store takes in all, as when a browser's space runs out. */
let room = Infinity
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const others = [...store].filter(([key]) => key !== k).reduce((n, [key, value]) => n + key.length + value.length, 0)
      if (full || others + k.length + v.length > room) throw new Error('QuotaExceededError')
      store.set(k, v)
    },
    removeItem: (k: string) => void store.delete(k),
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
  const extra = { id: 'g999', name: 'Kept Guest', mobile: '5550009999', notes: '' }
  await app.save({ ...start, guests: [...start.guests, extra], settings: { ...start.settings, demoDate: addDays(deviceToday(), -2) } })
  const { data } = (await open()).getState()
  assert.equal(data.settings.demoDate, deviceToday())
  assert.equal(data.guests.length, start.guests.length + 1)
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

test('the reason of a failed save goes when another page opens, and the records stay as they are', async () => {
  const app = await open()
  const before = app.getState().data
  full = true
  await app.save({ ...before, guests: [] })
  full = false
  app.clearError()
  assert.equal(app.getState().error, '')
  assert.equal(app.getState().data, before)
})

test('saved data that cannot be read is never saved over, and is kept aside when the owner starts again', async () => {
  const good = (await open()).getState().data
  // Cut off, complete but without its settings, and with a booking in a room that is gone
  const damaged = [
    '{broken',
    JSON.stringify({ ...good, settings: undefined }),
    JSON.stringify({ ...good, bookings: good.bookings.map((b, i) => (i ? b : { ...b, unitId: 'ZZZ' })) }),
  ]
  for (const text of damaged) {
    store.clear()
    store.set('sagar-demo-v2', text)
    const app = await open()
    assert.equal(app.getState().place, 'unread')
    // Opening a page never takes the reason off this screen
    app.clearError()
    assert.match(app.getState().error, /could not be read/)
    assert.equal(app.unreadRecords(), text)
    // Nothing a screen does can save over them
    assert.equal(await app.save(app.getState().data), false)
    assert.equal(app.reset(), false)
    assert.equal(store.get('sagar-demo-v2'), text)

    assert.equal(app.startAgain(), true)
    assert.equal(app.getState().place, 'open')
    assert.equal(app.getState().data.units.length, 95)
    assert.equal(store.get('sagar-demo-unread'), text)
    assert.equal(app.unreadRecords(), text)
    assert.ok(await app.save(app.getState().data))
    app.forgetUnread()
    assert.equal(app.unreadRecords(), null)
  }
  store.clear()
})

test('with no room to keep the unread records aside, starting again changes nothing', async () => {
  store.set('sagar-demo-v2', '{broken')
  const app = await open()
  // Room for the unread records once, but not twice, and not for the starting data beside them
  room = 100
  assert.equal(app.startAgain(), false)
  room = Infinity
  assert.equal(app.getState().place, 'unread')
  assert.match(app.getState().error, /no room/)
  assert.equal(store.get('sagar-demo-v2'), '{broken')
  assert.equal(store.has('sagar-demo-unread'), false)
  // Let go of them, as after downloading them
  assert.equal(app.startAgain(false), true)
  assert.equal(app.getState().place, 'open')
  store.clear()
})

test('the app says how full the browser’s space for records is', async () => {
  const app = await open()
  assert.ok(await app.save(app.getState().data))
  const { space } = app.getState()
  assert.ok(space! > 0.005 && space! < 0.02, String(space))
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
