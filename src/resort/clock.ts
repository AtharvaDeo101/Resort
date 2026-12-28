// The resort's own time of day, and what it does to the light and to what guests are drawn doing.

export type Mode = 'Auto' | 'Day' | 'Night'

const zone = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** The clock at the resort, wherever this computer's own clock is set. 18.5 is half past six in the evening. */
export function hourNow(at = Date.now()): number {
  const [h, m] = zone.format(at).split(':').map(Number)
  return h + m / 60
}
export const hourFor = (mode: Mode, at?: number) => (mode === 'Day' ? 12.5 : mode === 'Night' ? 23 : hourNow(at))

export type Phase = 'morning' | 'day' | 'evening' | 'night' | 'late'
export const phaseOf = (hour: number): Phase => (hour < 6 || hour >= 22 ? 'late' : hour < 9 ? 'morning' : hour < 17 ? 'day' : hour < 19 ? 'evening' : 'night')
export const phaseName: Record<Phase, string> = { morning: 'Morning', day: 'Daytime', evening: 'Evening', night: 'Night', late: 'Late night' }

type Rgb = [number, number, number]
export type Light = { sun: number; sunColour: Rgb; soft: number; softColour: Rgb; top: Rgb; low: Rgb; lamps: number; rooms: number; stars: number }

const rgb = (hex: number): Rgb => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
const look = (sun: number, sunColour: number, soft: number, softColour: number, top: number, low: number, lamps: number, rooms: number, stars: number): Light => ({
  sun, sunColour: rgb(sunColour), soft, softColour: rgb(softColour), top: rgb(top), low: rgb(low), lamps, rooms, stars,
})
const late = look(0.55, 0x9db8ff, 0.62, 0x7f97d8, 0x0a1230, 0x1c2a52, 1, 0.12, 1)
const night = look(0.5, 0x9db8ff, 0.72, 0x8499d6, 0x0c1638, 0x27366a, 1, 1, 1)
const noon = look(2.9, 0xfff4e2, 1.55, 0xe6efff, 0x4f93d8, 0xcfe4f5, 0, 0, 0)
/** What the light is like at some hours. Between two of them it changes evenly. */
const hours: [number, Light][] = [
  [0, late],
  [5.2, late],
  [6.2, look(1.5, 0xffb46e, 0.95, 0xd9c4d8, 0x5d7fb8, 0xffc890, 0.35, 0.35, 0.15)],
  [7.5, look(2.5, 0xffdcab, 1.25, 0xe8e6f0, 0x5b9bdb, 0xf5dfc4, 0, 0, 0)],
  [9.5, noon],
  [16, noon],
  [17.6, look(2.2, 0xffbd74, 1.1, 0xf0d6c4, 0x6a86bd, 0xffc07a, 0.2, 0.35, 0)],
  [18.6, look(1.15, 0xff8a4c, 0.85, 0xc9a6bd, 0x38467f, 0xf08a5a, 0.85, 0.9, 0.2)],
  [19.4, night],
  [21.7, night],
  [22.4, late],
  [24, late],
]

const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function mixLight(a: Light, b: Light, t: number): Light {
  const colour = (x: Rgb, y: Rgb): Rgb => [mix(x[0], y[0], t), mix(x[1], y[1], t), mix(x[2], y[2], t)]
  return {
    sun: mix(a.sun, b.sun, t), sunColour: colour(a.sunColour, b.sunColour), soft: mix(a.soft, b.soft, t), softColour: colour(a.softColour, b.softColour),
    top: colour(a.top, b.top), low: colour(a.low, b.low), lamps: mix(a.lamps, b.lamps, t), rooms: mix(a.rooms, b.rooms, t), stars: mix(a.stars, b.stars, t),
  }
}
export function lightAt(hour: number): Light {
  const i = Math.max(1, hours.findIndex(([h]) => h >= hour))
  const [[h0, a], [h1, b]] = [hours[i - 1], hours[i]]
  return mixLight(a, b, (hour - h0) / (h1 - h0))
}

/** Which way the sunlight comes from. After dark it is the moon. The sun stays on the open side of the rooms. */
export function sunFrom(hour: number): [number, number, number] {
  const up = hour >= 5.8 && hour <= 18.9
  const part = up ? (hour - 5.8) / 13.1 : 0.32
  const angle = Math.PI * (0.08 + part * 0.84)
  return [Math.cos(angle) * 0.95, Math.sin(angle) * 0.95 + 0.22, 0.55]
}

// ---------- What guests are drawn doing ----------

/** Only a picture of an ordinary day. Nobody is watched: it is worked out from the hour and the number of guests. */
export type Activity =
  | 'laptop' | 'tv' | 'paper' | 'talk' | 'phone' | 'tea' | 'walk' | 'window' | 'rest' | 'eat' | 'balcony' | 'sleep' | 'stretch' | 'play'

export const activityName: Record<Activity, string> = {
  laptop: 'Working on a laptop', tv: 'Watching television', paper: 'Reading a newspaper', talk: 'Talking', phone: 'Using a phone', tea: 'Drinking tea',
  walk: 'Walking about', window: 'Sitting near the window', rest: 'Resting on the bed', eat: 'Eating', balcony: 'Standing outside the room', sleep: 'Sleeping',
  stretch: 'Waking up', play: 'Playing',
}

const plans: Record<Exclude<Phase, 'late'>, Activity[]> = {
  morning: ['stretch', 'eat', 'tea', 'paper', 'balcony', 'phone', 'rest', 'walk'],
  day: ['laptop', 'tv', 'paper', 'phone', 'tea', 'window', 'rest', 'walk', 'balcony', 'talk'],
  evening: ['tea', 'balcony', 'tv', 'talk', 'phone', 'walk', 'window'],
  night: ['tv', 'eat', 'phone', 'rest', 'talk', 'paper', 'laptop'],
}
const childish: Activity[] = ['play', 'tv', 'play', 'walk', 'rest', 'eat', 'window']

/** The same numbers always give the same choice, so everyone changes now and then but nobody flickers. */
export function chance(...seeds: number[]): number {
  let n = 2166136261
  for (const s of seeds) n = Math.imul(n ^ (s | 0), 16777619) ^ (n >>> 13)
  n = Math.imul(n ^ (n >>> 15), 2246822507)
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296
}

/** How long one activity lasts, in seconds. */
export const spell = 75

/** One activity for each person in a room, all different while there are enough to go round. `turn` moves on with time. */
export function activitiesFor(room: number, children: boolean[], hour: number, turn: number): Activity[] {
  const phase = phaseOf(hour)
  if (phase === 'late') return children.map(() => 'sleep')
  const taken = new Set<Activity>()
  return children.map((child, i) => {
    const list = child ? childish : plans[phase]
    const from = Math.floor(chance(room, turn, i) * list.length)
    // Nobody talks alone
    const fits = (a: Activity) => !taken.has(a) && (a !== 'talk' || children.length > 1)
    const pick = list.map((_, n) => list[(from + n) % list.length]).find(fits) ?? 'walk'
    taken.add(pick)
    return pick
  })
}
