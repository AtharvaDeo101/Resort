// What needs somebody's attention at the resort now, room by room. Worked out from the records, never saved.

import { billFor, clockTime, guestName, money, overdueRepairs, roomState, shortDate, stockLeft } from './rules.ts'
import type { Data } from './types.ts'

export type AlertKind = 'late' | 'repair' | 'missing' | 'dirty' | 'unpaid' | 'stock'
export type Alert = {
  id: string
  kind: AlertKind
  urgent: boolean
  title: string
  note: string
  /** Where it is: a room, or the inventory room. */
  room?: string
  bookingId?: string
}

/** From this hour a guest due today who has not come is worth a call. */
const eveningFrom = 18

/** `hour` is the time at the resort, 18.5 for half past six in the evening. Most urgent first. */
export function alertsOf(data: Data, hour: number): Alert[] {
  const today = data.settings.demoDate
  const { checkOutTime } = data.settings
  const outBy = checkOutTime ? Number(checkOutTime.slice(0, 2)) + Number(checkOutTime.slice(3)) / 60 : undefined
  const alerts: Alert[] = []
  for (const b of data.bookings) {
    const about = { room: b.unitId, bookingId: b.id }
    const name = guestName(data, b.guestId)
    if (b.status === 'Checked-in' && b.checkOut <= today) {
      const late = b.checkOut < today
      if (late || (outBy !== undefined && hour >= outBy))
        alerts.push({ ...about, id: `late ${b.id}`, kind: 'late', urgent: true, title: 'Late check-out', note: `${name} was due out ${late ? `on ${shortDate(b.checkOut)}` : `at ${clockTime(checkOutTime!)}`}` })
      const { balance } = billFor(data, b)
      if (balance > 0) alerts.push({ ...about, id: `unpaid ${b.id}`, kind: 'unpaid', urgent: late, title: 'Bill not paid', note: `${name} ${late ? 'should have left' : 'leaves today'}, ${money(balance)} to pay` })
    }
    if (b.status === 'Confirmed' && b.checkIn <= today) {
      const late = b.checkIn < today
      if (late || hour >= eveningFrom)
        alerts.push({ ...about, id: `missing ${b.id}`, kind: 'missing', urgent: late, title: 'Guest has not come', note: `${name} was due ${late ? `on ${shortDate(b.checkIn)}` : 'today'}` })
      const state = roomState(data, b.unitId)
      if (state === 'Dirty' || state === 'Cleaning')
        alerts.push({ ...about, bookingId: undefined, id: `dirty ${b.id}`, kind: 'dirty', urgent: false, title: 'Room not ready', note: `${name} comes today. ${state === 'Dirty' ? 'The room needs cleaning' : 'The room is being cleaned'}` })
    }
  }
  for (const r of overdueRepairs(data)) alerts.push({ id: `repair ${r.id}`, kind: 'repair', urgent: true, room: r.unitId, title: 'Repair past its ready date', note: `${r.reason}, was to be ready on ${shortDate(r.to)}` })
  for (const item of data.stockItems) {
    const left = stockLeft(data, item.id)
    if (left <= item.lowStockLevel) alerts.push({ id: `stock ${item.id}`, kind: 'stock', urgent: left <= 0, title: left <= 0 ? 'Out of stock' : 'Low stock', note: `${item.name}, ${left} ${item.unitOfMeasure} left` })
  }
  return alerts.toSorted((a, b) => Number(b.urgent) - Number(a.urgent))
}
