import { type ReactNode, type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Alert } from '../alerts.ts'
import { screenLogo } from '../logos.ts'
import { stateStyle } from '../roomLook.ts'
import type { Block, Data } from '../types.ts'
import type { Mode } from './clock.ts'
import { type Party, type RoomInfo, type Seen, seenNow, todayStatus } from './guests.ts'
import { type Badge, createWorld, type Hit, type Quality, type Tag, type Weather, type World } from './world.ts'

type Props = {
  ref: RefObject<World | null>
  data: Data
  layout: Block[]
  /** On the day that is shown, and today. */
  rooms: Map<string, RoomInfo>
  roomsToday: Map<string, RoomInfo>
  day: string
  alerts: Alert[]
  parties: Party[]
  shown: (room: string) => boolean
  mode: Mode
  weather: Weather
  quality: Quality
  steady: boolean
  waiting: ReactNode
  onHover: (hit: Hit, x: number, y: number, doing: string) => void
  onPick: (hit: Hit) => void
  onEnter: (room: string) => void
  onNews: (text: string) => void
  onSlow: (to: Quality) => void
  onFail: () => void
}

/** What was last on the screen in this tab, so a check-in made on another page is still seen here. */
const seenKey = 'sagar-resort-seen'
const lastSeen = (): Seen | undefined => {
  try {
    return JSON.parse(sessionStorage.getItem(seenKey) ?? '') as Seen
  } catch {
    return undefined
  }
}

export default function Stage({ ref, data, layout, rooms, roomsToday, day, alerts, parties, shown, mode, weather, quality, steady, waiting, ...on }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const hover = useEffectEvent((hit: Hit, x: number, y: number) => on.onHover(hit, x, y, hit.person ? (ref.current?.doing(hit.person) ?? '') : ''))
  const pick = useEffectEvent(on.onPick)
  const enter = useEffectEvent(on.onEnter)
  const news = useEffectEvent(on.onNews)
  const slow = useEffectEvent(on.onSlow)
  const fail = useEffectEvent(on.onFail)
  const start = useEffectEvent(() => ({ mode, weather, quality, steady }))

  useLayoutEffect(() => {
    // Shown first, because making the resort keeps the computer busy for a moment
    const timer = setTimeout(() => {
      try {
        ref.current = createWorld(host.current!, { onHover: hover, onPick: pick, onEnter: enter, onNews: news, onSlow: slow, onLost: fail }, start())
        // So the browser tests can ask who is drawn where
        if (import.meta.env.DEV) Object.assign(window, { resort: ref.current })
        setReady(true)
      } catch {
        fail()
      }
    }, 30)
    return () => {
      clearTimeout(timer)
      ref.current?.stop()
      ref.current = null
    }
  }, [ref])

  const shape = JSON.stringify(layout)
  useEffect(() => {
    if (ready) ref.current?.build(JSON.parse(shape))
  }, [ref, ready, shape])
  const { resort, resortName } = data.settings
  const logo = screenLogo(resort)
  useEffect(() => {
    if (ready) ref.current?.nameGate({ name: resortName, logo })
  }, [ref, ready, resortName, logo])
  useEffect(() => {
    if (!ready) return
    const { checkedIn, toCome, checkedOut, toLeave, guests, count } = todayStatus(data, roomsToday)
    ref.current?.tellToday([
      { text: 'Checked in', value: checkedIn, colour: '#4ade80' },
      { text: 'Still to come', value: toCome.length, colour: stateStyle['Check-in pending'].colour },
      { text: 'Checked out', value: checkedOut, colour: '#4ade80' },
      { text: 'Still to leave', value: toLeave.length, colour: stateStyle['Checkout due'].colour },
      { text: 'Available', value: count.Available, colour: stateStyle.Available.colour },
      { text: 'Occupied', value: count.Occupied + count['Checkout due'], colour: stateStyle.Occupied.colour },
      { text: 'Reserved', value: count.Reserved + count['Check-in pending'], colour: stateStyle.Reserved.colour },
      { text: 'Guests', value: guests, colour: '#ffffff' },
      { text: 'Cleaning', value: count.Housekeeping, colour: stateStyle.Housekeeping.colour },
      { text: 'Maintenance', value: count.Maintenance, colour: '#a8a29e' },
    ])
  }, [ref, ready, data, roomsToday])
  useEffect(() => {
    if (!ready) return
    // One sign for each place, with its most urgent matter
    const badges = new Map<string, Badge>()
    for (const { room, kind, urgent } of alerts) {
      const key = room ?? kind
      const known = badges.get(key)
      if (known) known.count++
      else badges.set(key, { ...(room ? { room } : { place: 'inventory' }), icon: kind, urgent, count: 1 })
    }
    ref.current?.setBadges(day === data.settings.demoDate ? [...badges.values()] : [])
  }, [ref, ready, alerts, day, data])
  useEffect(() => {
    if (!ready) return
    const tags = new Map([...rooms].map(([id, r]): [string, Tag] => [id, { colour: stateStyle[r.state].colour, ink: stateStyle[r.state].ink, people: r.people, state: r.state }]))
    const now = seenNow(data, parties, day)
    const isToday = day === data.settings.demoDate
    ref.current?.sync(rooms, tags, parties, now, isToday ? lastSeen() : undefined)
    if (!isToday) return
    const timer = setTimeout(() => sessionStorage.setItem(seenKey, JSON.stringify(now)))
    return () => clearTimeout(timer)
  }, [ref, ready, shape, data, rooms, parties, day])
  useEffect(() => ref.current?.show(shown), [ref, ready, shape, shown])
  useEffect(() => ref.current?.setMode(mode), [ref, ready, mode])
  useEffect(() => ref.current?.setWeather(weather), [ref, ready, weather])
  useEffect(() => {
    // Moving less means fewer pictures too
    ref.current?.setQuality(steady ? 'Low' : quality)
    ref.current?.setSteady(steady)
  }, [ref, ready, quality, steady])

  return (
    <>
      <div ref={host} role="img" aria-label="The resort in 3D. Room grid shows the same rooms as buttons." className="absolute inset-0 touch-none" />
      {!ready && waiting}
    </>
  )
}
