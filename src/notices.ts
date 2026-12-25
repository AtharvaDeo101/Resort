import { can, guestName, money, roomState, todaySummary } from './rules.ts'
import type { Booking, Data, Role, ScreenName } from './types.ts'

export type Notice = {
  kind: 'arrivals' | 'rooms' | 'departures' | 'dues' | 'refunds' | 'corrections' | 'occupied' | 'money'
  title: string
  body: string
  time: string
  /** The page that deals with it. */
  to: ScreenName
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const list = (items: string[]) =>
  items.length > 3 ? `${items.slice(0, 3).join(', ')} and ${items.length - 3} more` : items.join(', ')

/** The Home screen in a few lines, most pressing first. Anything with nothing to report is left out. */
export function todayNotices(data: Data, role: Role): Notice[] {
  const s = todaySummary(data)
  const today = data.settings.demoDate
  const who = (b: Booking) => `${b.unitId} ${guestName(data, b.guestId)}`
  const late = (n: number) => (n ? `${n} late` : 'Today')
  const sum = (amounts: { amount: number }[]) => amounts.reduce((n, p) => n + p.amount, 0)

  const notices: Notice[] = []
  if (s.arrivals.length)
    notices.push({
      kind: 'arrivals',
      title: `${count(s.arrivals.length, 'guest')} to check in`,
      body: list(s.arrivals.map(who)),
      time: late(s.arrivals.filter((b) => b.checkIn < today).length),
      to: 'check-in',
    })
  const notReady = s.arrivals.filter((b) => roomState(data, b.unitId) !== 'Clean')
  if (notReady.length)
    notices.push({
      kind: 'rooms',
      title: `${count(notReady.length, 'room')} not ready for arrivals`,
      body: list(notReady.map((b) => `${b.unitId} is ${roomState(data, b.unitId) === 'Cleaning' ? 'being cleaned' : roomState(data, b.unitId).toLowerCase()}`)),
      time: 'Today',
      to: 'rooms',
    })
  if (s.departures.length)
    notices.push({
      kind: 'departures',
      title: `${count(s.departures.length, 'guest')} to check out`,
      body: list(s.departures.map(who)),
      time: late(s.departures.filter((b) => b.checkOut < today).length),
      to: 'check-out',
    })
  const [top] = s.dues.toSorted((a, b) => b.balance - a.balance)
  if (top)
    notices.push({
      kind: 'dues',
      title: `${money(s.dues.reduce((n, d) => n + d.balance, 0))} due`,
      body: `From ${count(s.dues.length, 'guest')} in the house. Most: ${who(top.booking)}, ${money(top.balance)}`,
      time: 'Now',
      to: 'check-out',
    })
  if (can(role, 'approve refunds') && s.refundsWaiting.length)
    notices.push({
      kind: 'refunds',
      title: `${count(s.refundsWaiting.length, 'refund')} waiting for you`,
      body: `${money(sum(s.refundsWaiting))} to approve or reject`,
      time: 'Now',
      to: 'home',
    })
  if (can(role, 'approve corrections') && s.correctionsWaiting.length)
    notices.push({
      kind: 'corrections',
      title: `${count(s.correctionsWaiting.length, 'correction')} waiting for you`,
      body: list(s.correctionsWaiting.map((c) => `${c.bookingId}: ${c.what}, ${money(c.amount)}`)),
      time: 'Now',
      to: 'home',
    })
  notices.push({
    kind: 'occupied',
    title: `${s.occupied} of ${s.units} rooms occupied`,
    body: s.outOfOrder ? `${count(s.outOfOrder, 'room')} out of order` : 'No rooms are out of order',
    time: 'Now',
    to: 'rooms',
  })
  if (s.received.length || s.refunded.length)
    notices.push({
      kind: 'money',
      title: `${money(sum(s.received) - sum(s.refunded))} recorded today`,
      body: `${money(sum(s.received))} received, ${money(sum(s.refunded))} returned`,
      time: 'Today',
      to: 'home',
    })
  return notices
}
