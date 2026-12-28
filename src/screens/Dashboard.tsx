import { ArrowDown, ArrowRight, ArrowUp, BedDouble, FileText, type LucideIcon, ReceiptIndianRupee, Users, Wallet } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import MagicBento from '@/components/react-bits/magic-bento.tsx'
import { Bars, Columns } from '../charts.tsx'
import { formatDate } from '../dates.ts'
import { changeOf, comingNights, figures, insights, owing, percent, type Period, periods, rangeBefore, rangeOf, trend } from '../insights.ts'
import { type Notice, todayNotices } from '../notices.ts'
import { reportDate } from '../reports.ts'
import { attendanceToday, can, guestName, money, overstay, shortDate, stockLeft, todaySummary } from '../rules.ts'
import type { Data, Paise, ScreenName } from '../types.ts'
import { Button, Field, OwnerOnly, Page, Select } from '../ui.tsx'
import type { ScreenProps } from './props.ts'

const nights = 14
const choices = periods.filter((p) => p !== 'Today' && p !== 'All records')
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** ₹1,20,000 as ₹1.2L, for beside a chart. */
const short = (amount: Paise) => {
  const rupees = Math.abs(amount) / 100
  const text = rupees >= 1e7 ? `${+(rupees / 1e7).toFixed(1)}Cr` : rupees >= 1e5 ? `${+(rupees / 1e5).toFixed(1)}L` : rupees >= 1000 ? `${+(rupees / 1000).toFixed(1)}K` : `${+rupees.toFixed(0)}`
  return `${amount < 0 ? '-' : ''}₹${text}`
}

/** For the owner only: how the resort is doing, and what needs a decision. Home is for running the day. */
export default function Dashboard(props: ScreenProps) {
  if (!can(props.role, 'revenue')) return <OwnerOnly title="Dashboard" />
  return <Overview {...props} />
}

function Overview({ data, role, go }: ScreenProps) {
  const [period, setPeriod] = useState<Period>('Last 30 days')
  const { now, past, points, says } = useMemo(() => {
    const now = figures(data, rangeOf(data, period))
    const past = figures(data, rangeBefore(data, period))
    return { now, past, points: trend(data, now.range), says: insights(data, now, past) }
  }, [data, period])
  const today = useMemo(() => todaySummary(data), [data])
  const debts = useMemo(() => owing(data), [data])
  const ahead = useMemo(() => comingNights(data, nights), [data])
  const rooms = data.units.length
  // The years only when they differ
  const day = past.range.from.slice(0, 4) === now.range.to.slice(0, 4) ? shortDate : reportDate

  return (
    <Page wide title="Dashboard" aside={<span className="text-stone-600">{formatDate(data.settings.demoDate)}</span>}>
      <Attention data={data} role={role} go={go} />

      <section aria-label="Right now">
        <MagicBento
          items={[
            { id: 'rooms', icon: BedDouble, label: 'Rooms occupied', value: `${today.occupied} of ${rooms}` },
            { id: 'guests', icon: Users, label: 'Guests in the house', value: today.guests },
            { id: 'today', icon: Wallet, label: 'Money recorded today', value: money(sum(today.received) - sum(today.refunded)) },
            { id: 'due', icon: ReceiptIndianRupee, label: 'Still to be paid by guests', value: money(debts.reduce((n, d) => n + d.balance, 0)) },
          ].map(({ id, ...now }) => ({ id, dark: true, content: <Now {...now} /> }))}
        />
      </section>

      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-52">
            <Field label="Show figures for">
              <Select options={choices} value={period} onChange={(e) => setPeriod(e.target.value as Period)} />
            </Field>
          </div>
          <p className="pb-2 text-sm text-stone-600">
            {day(now.range.from)} to {day(now.range.to)}, compared with {day(past.range.from)} to {day(past.range.to)}
          </p>
        </div>
        <Button className="inline-flex items-center gap-2" onClick={() => go('settings', { tab: 'report' })}>
          <FileText aria-hidden className="size-4" /> Generate report
        </Button>
      </div>

      <MagicBento
        items={[
          {
            id: 'money', span: 2, rows: 2,
            content: (
              <Part title="Money received" aside="less refunds">
                <Figure value={money(now.collected)} now={now.collected} past={past.collected} was={money(past.collected)} />
                <p className="mt-4 mb-6 text-sm text-stone-600">{each(points.length, now.days)}</p>
                <Columns title={`Money received, ${period.toLowerCase()}`} show={money} axis={short} columns={points.map((p) => ({ ...p, value: p.collected }))} />
              </Part>
            ),
          },
          { id: 'sales', content: <Part low title="Room sales" aside="before GST"><Figure value={money(now.roomSales)} now={now.roomSales} past={past.roomSales} was={money(past.roomSales)} /></Part> },
          { id: 'price', content: <Part low title="Average price" aside="a night, before GST"><Figure value={money(now.averagePrice)} now={now.averagePrice} past={past.averagePrice} was={money(past.averagePrice)} /></Part> },
          { id: 'occupancy', content: <Part low title="Occupancy" aside={count(now.used, 'room night')}><Figure value={percent(now.occupancy)} now={now.occupancy} past={past.occupancy} was={percent(past.occupancy)} /></Part> },
          { id: 'arrivals', content: <Part low title="Bookings arrived" aside={count(now.guests, 'guest')}><Figure value={String(now.arrivals)} now={now.arrivals} past={past.arrivals} was={String(past.arrivals)} /></Part> },
          {
            id: 'filled', span: 2,
            content: (
              <Part title="Rooms filled" aside={each(points.length, now.days)}>
                <Columns title={`Share of rooms filled, ${period.toLowerCase()}`} show={percent} least={0.1} columns={points.map((p) => ({ ...p, value: p.occupancy }))} />
              </Part>
            ),
          },
          {
            id: 'says', span: 2,
            content: (
              <Part title="What the numbers say">
                {says.length ? (
                  <ul className="grid gap-y-2">
                    {says.map((line) => (
                      <li key={line} className="flex gap-2">
                        <ArrowRight aria-hidden className="mt-1 size-4 shrink-0 text-secondary-dark" />
                        {line}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>There are too few bookings in this time to say anything useful. Try a longer time.</p>
                )}
              </Part>
            ),
          },
          {
            id: 'types', span: 2,
            content: (
              <Part title="Room types" aside="Sales before GST">
                <Bars
                  empty="No room sales in this time."
                  bars={now.byType.map((t) => ({ name: t.name, value: t.sales, text: money(t.sales), note: `${percent(t.occupancy)} filled, ${count(t.rooms, 'room')}` }))}
                />
              </Part>
            ),
          },
          {
            id: 'modes', narrow: 2,
            content: (
              <Part title="How guests paid" aside="Less refunds">
                <Bars empty="No money received in this time." bars={now.byMode.map((m) => ({ name: m.name, value: m.amount, text: money(m.amount) }))} />
              </Part>
            ),
          },
          {
            id: 'sources', narrow: 2,
            content: (
              <Part title="Where bookings came from">
                <Bars empty="No one arrived in this time." bars={now.bySource.map((s) => ({ name: s.name, value: s.bookings, text: String(s.bookings) }))} />
              </Part>
            ),
          },
          {
            id: 'ahead', span: 2,
            content: (
              <Part title={`Next ${nights} nights`} aside={`Rooms already booked, of ${rooms}`}>
                <Columns least={2} title={`Rooms booked for the next ${nights} nights`} show={(n) => count(n, 'room')} axis={String} columns={ahead.map((n) => ({ label: shortDate(n.date), full: formatDate(n.date), value: n.rooms }))} />
              </Part>
            ),
          },
          {
            id: 'owed', span: 2,
            content: (
              <Part title="Still to be paid" aside={count(debts.length, 'bill')}>
                {debts.length ? (
                  <>
                    <AnimatedList>
                      {debts.slice(0, 6).map(({ booking: b, balance }) => (
                        <li key={b.id}>
                          <button type="button" onClick={() => go('check-out', b.id)} className="flex min-h-11 w-full items-center gap-3 text-left hover:bg-stone-50">
                            <span className="w-10 font-semibold text-stone-900">{b.unitId}</span>
                            <span className="min-w-0 flex-1 truncate">{guestName(data, b.guestId)}</span>
                            <span className="text-sm text-stone-600">{b.status === 'Checked-in' ? `leaves ${shortDate(b.checkOut)}` : 'has left'}</span>
                            <span className="font-semibold text-stone-900 tabular-nums">{money(balance)}</span>
                          </button>
                        </li>
                      ))}
                    </AnimatedList>
                    {debts.length > 6 && <p className="mt-2 text-sm text-stone-600">And {debts.length - 6} more. The Bookings report lists every balance.</p>}
                  </>
                ) : (
                  <p>Every guest who is here or has left has paid.</p>
                )}
              </Part>
            ),
          },
          {
            id: 'services', span: 2,
            content: (
              <Part title="Services and other charges" aside={money(now.serviceSales)}>
                <Bars empty="Nothing was added to bills in this time." bars={now.services.slice(0, 6).map((s) => ({ name: s.name, value: s.amount, text: money(s.amount), note: `${s.quantity} added` }))} />
              </Part>
            ),
          },
          { id: 'stock', span: 2, content: <Stock data={data} go={go} /> },
        ]}
      />
    </Page>
  )
}

const sum = (list: { amount: number }[]) => list.reduce((n, p) => n + p.amount, 0)
const each = (columns: number, days: number) => (columns === days ? 'Each day' : days <= 120 ? 'Each week' : 'Each month')

/** Only what needs a decision or someone's time. */
function Attention({ data, role, go }: Pick<ScreenProps, 'data' | 'role' | 'go'>) {
  const wanted: Notice['kind'][] = ['refunds', 'corrections', 'rooms']
  const items: { text: string; note: string; to: ScreenName }[] = todayNotices(data, role)
    .filter((n) => wanted.includes(n.kind))
    .map((n) => ({ text: n.title, note: n.body, to: n.to }))
  const late = data.bookings.filter((b) => overstay(data, b) > 0)
  if (late.length) items.push({ text: `${count(late.length, 'guest')} stayed past check-out`, note: late.map((b) => `${b.unitId} ${guestName(data, b.guestId)}`).join(', '), to: 'check-out' })
  const missing = data.bookings.filter((b) => b.status === 'Confirmed' && b.checkIn < data.settings.demoDate)
  if (missing.length) items.push({ text: `${count(missing.length, 'guest')} did not arrive when booked`, note: missing.map((b) => `${b.unitId} ${guestName(data, b.guestId)}`).join(', '), to: 'check-in' })
  const low = lowStock(data)
  if (low.length) items.push({ text: `${count(low.length, 'stock item')} low`, note: low.map((s) => s.name).join(', '), to: 'inventory' })
  const absent = data.staff.filter((p) => p.active && attendanceToday(data, p.id)?.present === false)
  if (absent.length) items.push({ text: `${count(absent.length, 'person', 'people')} absent today`, note: absent.map((p) => `${p.name}, ${p.role}`).join('; '), to: 'staff' })

  if (!items.length) return <p className="rounded-xl border border-stone-200 bg-white p-4 shadow-box">Nothing needs your attention now.</p>
  return (
    <section aria-labelledby="attention" className="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-box">
      <h2 id="attention" className="mb-1 font-semibold text-primary-dark">
        Needs your attention
      </h2>
      <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <li key={i.text}>
            <button type="button" onClick={() => go(i.to)} className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left hover:underline">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-stone-900">{i.text}</span>
                <span className="block truncate text-sm text-stone-600">{i.note}</span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-stone-600" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const lowStock = (data: Data) =>
  data.stockItems.map((s) => ({ ...s, left: stockLeft(data, s.id) })).filter((s) => s.left <= s.lowStockLevel)

function Stock({ data, go }: Pick<ScreenProps, 'data' | 'go'>) {
  const low = lowStock(data)
  return (
    <Part title="Stock to buy" aside={count(low.length, 'item')}>
      {low.length ? (
        <AnimatedList>
          {low.map((s) => (
            <li key={s.id} className="flex min-h-11 items-center justify-between gap-3">
              <span className="min-w-0 truncate">{s.name}</span>
              <span className="text-stone-900 tabular-nums">
                {s.left} {s.unitOfMeasure} left, low at {s.lowStockLevel}
              </span>
            </li>
          ))}
        </AnimatedList>
      ) : (
        <p>Every item has enough stock.</p>
      )}
      <Button className="mt-3" onClick={() => go('inventory')}>
        Open inventory
      </Button>
    </Part>
  )
}

function Now({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: ReactNode }) {
  return (
    <div className="flex h-full flex-col gap-3">
      <span className="grid size-10 place-items-center rounded-xl bg-white/12 text-secondary">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="mt-auto">
        <span className="block text-2xl font-bold tabular-nums">{value}</span>
        <span className="block text-sm text-white/85">{label}</span>
      </p>
    </div>
  )
}

/** What is on one card. */
const Part = ({ title, aside, low, children }: { title: string; aside?: ReactNode; /** At the foot of the card. */ low?: boolean; children: ReactNode }) => (
  <section aria-label={title} className="flex h-full flex-col">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 className="font-semibold text-primary">{title}</h2>
      {aside && <span className="text-sm text-stone-600">{aside}</span>}
    </div>
    <div className={low ? 'mt-auto' : ''}>{children}</div>
  </section>
)

function Figure({ value, now, past, was }: { value: string; now: number; past: number; was: string }) {
  const change = changeOf(now, past)
  const Icon = (change ?? 0) < 0 ? ArrowDown : ArrowUp
  return (
    <>
      <p className="text-2xl font-bold text-stone-900">{value}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-sm">
        {change !== null && Math.abs(change) >= 0.005 && (
          <span className={`inline-flex items-center font-semibold ${change < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            <Icon aria-hidden className="size-4" />
            {percent(Math.abs(change))} {change < 0 ? 'less' : 'more'}
          </span>
        )}
        <span className="text-stone-600">was {was}</span>
      </p>
    </>
  )
}
