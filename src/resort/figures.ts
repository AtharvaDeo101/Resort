// The people: how they are built, how they stand, sit, walk and sleep, and what they hold.
// Each body part is one shape shared by everybody, so a hundred people cost about as much to draw as one.

import { type BufferGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Quaternion, Vector3 } from 'three'
import type { Activity } from './clock.ts'
import { chance } from './clock.ts'
import { ball, merge, painted, type Prop, props, soft, turned } from './models.ts'

/** What a body can be doing: a guest's activity, or something only staff and scenery do. */
export type Doing = Activity | 'stand' | 'go' | 'wait' | 'type' | 'mop' | 'dust' | 'water' | 'serve' | 'pack' | 'lounge' | 'sit' | 'guard'
export type Hair = 'short' | 'long' | 'bun' | 'cap'
export type Look = { skin: string; hair: string; style: Hair; top: string; legs: string; shoes: string; height: number; long: boolean }

const skins = ['#8d5a3c', '#a56d49', '#b97f58', '#c99068', '#9a6442', '#d3a077']
const tops = ['#e8e4da', '#3f6b8c', '#a84a42', '#4c7a5d', '#c9a24a', '#6d5a86', '#2f3c50', '#d9836b', '#7fa3b5', '#f2f0ea', '#8b4a63', '#51606b']
const trousers = ['#2b3442', '#4a4f57', '#6d5f4d', '#20242b', '#3c4f6b', '#8b7d69']
/** Made up from the booking number. It says nothing about the real guest. */
export function lookFor(seed: number, child = false): Look {
  const r = (n: number) => chance(seed, n, 77)
  const style = (['short', 'short', 'long', 'bun'] as const)[Math.floor(r(1) * 4)]
  return {
    skin: skins[Math.floor(r(2) * skins.length)], hair: r(3) > 0.86 ? '#77706b' : r(3) > 0.5 ? '#17120f' : '#2a1c14', style,
    top: tops[Math.floor(r(4) * tops.length)], legs: trousers[Math.floor(r(5) * trousers.length)], shoes: r(6) > 0.5 ? '#2b221c' : '#d8d5ce',
    height: (child ? 0.6 + r(7) * 0.12 : 0.95 + r(7) * 0.1), long: style !== 'short' && r(8) > 0.45,
  }
}
export const uniform = (seed: number, top: string, legs = '#20242b', style?: Hair): Look => ({ ...lookFor(seed), top, legs, shoes: '#1c1c1e', long: false, height: 0.98 + chance(seed, 9) * 0.06, ...(style && { style, hair: style === 'cap' ? '#1c2a3f' : '#17120f' }) })

// ---------- Body parts. A joint is at 0; arms and legs hang down from it, the person faces +z ----------

const white = '#ffffff'
const parts = {
  hips: () => turned([[0, -0.1], [0.115, -0.08], [0.158, 0], [0.15, 0.08], [0.135, 0.14], [0, 0.16]], white, 0.7, 10),
  chest: () => turned([[0, 0], [0.13, 0.01], [0.14, 0.1], [0.165, 0.24], [0.185, 0.34], [0.18, 0.41], [0.12, 0.465], [0.062, 0.49], [0, 0.5]], white, 0.62, 12),
  // Down to the knee, for those who wear a long top
  skirt: () => turned([[0.142, 0.13], [0.17, 0], [0.19, -0.2], [0.215, -0.42], [0.2, -0.425]], white, 0.78, 12),
  head: () =>
    merge([
      turned([[0.054, -0.02], [0.05, 0.07]], '#f0f0f0', 1, 8),
      ball([0.082, 0.112, 0.098], [0, 0.175, 0.008], white, 12, 9),
      ball([0.062, 0.05, 0.062], [0, 0.105, 0.03], white, 9, 6),
      ball([0.013, 0.02, 0.02], [0, 0.165, 0.106], '#f2dcd0', 6, 4),
      ...[-0.032, 0.032].flatMap((x) => [ball([0.013, 0.009, 0.006], [x, 0.19, 0.097], '#f8f8f8', 6, 4), ball([0.007, 0.008, 0.005], [x, 0.19, 0.102], '#1a1210', 5, 4), ball([0.02, 0.004, 0.006], [x, 0.212, 0.096], '#352a24', 5, 3)]),
      ball([0.024, 0.007, 0.007], [0, 0.123, 0.09], '#b5605a', 6, 4),
      ...[-0.083, 0.083].map((x) => ball([0.012, 0.024, 0.016], [x, 0.17, 0], white, 5, 4)),
    ]),
  short: () => merge([ball([0.09, 0.105, 0.108], [0, 0.2, -0.013], white, 12, 8), ball([0.078, 0.035, 0.05], [0, 0.262, 0.045], white, 8, 5)]),
  long: () => merge([ball([0.092, 0.108, 0.108], [0, 0.198, -0.014], white, 12, 8), ball([0.09, 0.17, 0.05], [0, 0.07, -0.072], white, 9, 7), ball([0.075, 0.035, 0.05], [0, 0.262, 0.045], white, 8, 5)]),
  bun: () => merge([ball([0.09, 0.105, 0.105], [0, 0.198, -0.014], white, 12, 8), ball([0.045, 0.045, 0.045], [0, 0.2, -0.13], white, 8, 6), ball([0.075, 0.032, 0.05], [0, 0.262, 0.042], white, 8, 5)]),
  cap: () => merge([ball([0.097, 0.08, 0.112], [0, 0.235, 0], white, 12, 7), painted(soft([0.13, 0.014, 0.1], [0, 0.225, 0.13], white, 0.006), white)]),
  upper: () => turned([[0, 0.035], [0.044, 0.02], [0.05, -0.03], [0.042, -0.16], [0.037, -0.27], [0, -0.29]], white, 1, 8),
  fore: () => merge([turned([[0, 0.03], [0.034, 0.01], [0.035, -0.05], [0.024, -0.23], [0, -0.24]], white, 1, 8), ball([0.021, 0.045, 0.032], [0, -0.275, 0.004], white, 7, 5), ball([0.009, 0.026, 0.01], [0, -0.262, 0.036], white, 5, 4)]),
  thigh: () => turned([[0, 0.05], [0.07, 0.03], [0.08, -0.05], [0.066, -0.25], [0.052, -0.42], [0, -0.46]], white, 1, 9),
  shin: () => turned([[0, 0.05], [0.05, 0.02], [0.054, -0.08], [0.044, -0.24], [0.036, -0.39], [0, -0.4]], white, 1, 8),
  shoe: () => merge([soft([0.082, 0.07, 0.235], [0, -0.425, 0.05], white, 0.03), soft([0.06, 0.06, 0.07], [0, -0.39, 0], white, 0.02)]),
}
type Part = keyof typeof parts
const double: Part[] = ['upper', 'fore', 'thigh', 'shin', 'shoe']
const hairs: Hair[] = ['short', 'long', 'bun', 'cap']

export type Body = {
  look: Look
  at: Vector3
  turn: number
  doing: Doing
  /** Seconds, a little different for everyone, so nobody moves in step. */
  clock: number
  /** How far they have walked, which moves the legs. */
  walked: number
  lit: number
  hidden?: boolean
  /** A bag on wheels, or a tray. */
  carry?: Prop
  /** Height of what they sit or lie on, when it is not a chair. */
  seat?: number
}

type Pose = { hip: number; lean: number; twist: number; nod: number; look: number; lie: number; tilt: number; al: number[]; ar: number[]; ll: number[]; lr: number[]; prop?: Prop; hold?: 'right' | 'both' | 'lap' | 'side'; propTilt?: number }

const { sin, cos, max, min, PI } = Math
const breathe = (t: number) => sin(t * 1.5) * 0.012
/** Arms and legs: [forward, outward, bend]. */
function poseOf(b: Body): Pose {
  const t = b.clock
  const p: Pose = { hip: 0.9, lean: 0.02 + breathe(t), twist: 0, nod: 0, look: sin(t * 0.31) * 0.35, lie: 0, tilt: 0, al: [0.03, 0.09, 0.14], ar: [0.03, 0.09, 0.14], ll: [0, 0.03, 0], lr: [0, 0.03, 0] }
  const sit = (seat = b.seat ?? 0.5) => {
    p.hip = seat + 0.08
    p.lean = -0.06 + breathe(t)
    p.ll = [1.5, 0.07, 1.5 + sin(t * 0.4) * 0.04]
    p.lr = [1.46, 0.09, 1.42]
    p.al = [0.35, 0.12, 0.75]
    p.ar = [0.35, 0.12, 0.75]
  }
  const talk = () => {
    const said = max(0, sin(t * 0.5))
    p.ar = [0.5 + sin(t * 2.6) * 0.22 * said, 0.2, 1.15 + sin(t * 3.4) * 0.3 * said]
    p.nod = sin(t * 2.1) * 0.07
    p.look = 0.35 + sin(t * 0.4) * 0.15
  }
  switch (b.doing) {
    case 'go': {
      const s = (b.walked / b.look.height) * 4.3
      const step = sin(s)
      p.hip = 0.885 + Math.abs(cos(s)) * 0.022
      p.lean = 0.06
      p.twist = step * 0.08
      p.look = 0
      p.ll = [step * 0.52, 0.02, 0.12 + max(0, cos(s)) * 0.85]
      p.lr = [-step * 0.52, 0.02, 0.12 + max(0, -cos(s)) * 0.85]
      p.al = [-step * 0.42, 0.08, 0.3 + max(0, -step) * 0.25]
      p.ar = [step * 0.42, 0.08, 0.3 + max(0, step) * 0.25]
      if (b.carry === 'tray') {
        p.ar = [0.75, 0.1, 1.45]
        p.prop = 'tray'
        p.hold = 'right'
      } else if (b.carry) {
        p.ar = [-0.42, 0.1, 0.05]
        p.prop = b.carry
        p.hold = 'side'
      }
      break
    }
    case 'wait':
      p.look = sin(t * 0.45) * 0.6
      p.twist = sin(t * 0.22) * 0.1
      if (sin(t * 0.13) > 0.3) {
        p.ar = [0.5, 0.06, 1.7]
        p.nod = 0.35
        p.look = 0
        p.prop = 'phone'
        p.hold = 'right'
      }
      if (b.carry) {
        p.prop = b.carry
        p.hold = 'side'
      }
      break
    case 'guard':
      p.al = [-0.35, 0.16, 0.7]
      p.ar = [-0.35, 0.16, 0.7]
      p.look = sin(t * 0.35) * 0.9
      break
    case 'type':
      p.lean = 0.12
      p.nod = 0.22 + sin(t * 0.3) * 0.12
      p.al = [0.55, 0.05, 1.05 + sin(t * 9) * 0.03]
      p.ar = [0.55, 0.05, 1.05 + cos(t * 8) * 0.03]
      p.look = sin(t * 0.25) * 0.3
      break
    case 'laptop':
      sit()
      p.lean = 0.1
      p.nod = 0.28
      p.look = sin(t * 0.4) * 0.12
      p.al = [0.62, 0.02, 0.98 + sin(t * 8.5) * 0.035]
      p.ar = [0.62, 0.02, 0.98 + cos(t * 7.6) * 0.035]
      break
    case 'tv':
      sit()
      p.lean = -0.2
      p.look = sin(t * 0.17) * 0.12
      p.ll = [1.32, 0.06, 1.1]
      p.lr = [1.36, 0.05, 1.18]
      p.al = [0.25, 0.42, 0.55]
      break
    case 'paper':
      sit()
      p.nod = 0.25
      p.look = sin(t * 0.7) * 0.16
      p.al = [0.75, 0.02, 1.15]
      p.ar = [0.75, 0.02, 1.15]
      p.prop = 'paper'
      p.hold = 'both'
      p.propTilt = -0.5
      break
    case 'talk':
      sit()
      talk()
      break
    case 'sit':
      sit()
      p.look = sin(t * 0.4) * 0.5
      break
    case 'window':
      sit()
      p.look = 0.5 + sin(t * 0.2) * 0.4
      p.ar = [0.9, 0.12, 1.95]
      p.nod = -0.04
      break
    case 'phone':
      if (b.seat) sit()
      p.nod = 0.38
      p.look = 0
      p.ar = [0.62, 0.02, 1.6 + sin(t * 3) * 0.02]
      p.al = [0.5, 0.02, 1.45]
      p.prop = 'phone'
      p.hold = 'right'
      break
    case 'tea': {
      sit()
      const sip = max(0, sin(t * 0.55) - 0.55) / 0.45
      p.ar = [0.6 + sip * 0.65, 0.06, 1.35 + sip * 0.85]
      p.nod = -sip * 0.1
      p.prop = 'cup'
      p.hold = 'right'
      break
    }
    case 'eat': {
      sit()
      const bite = max(0, sin(t * 1.3))
      p.lean = 0.12
      p.nod = 0.2 - bite * 0.1
      p.ar = [0.65 + bite * 0.5, 0.04, 1.1 + bite * 1.05]
      p.al = [0.62, 0.06, 0.95]
      p.prop = 'plate'
      p.hold = 'lap'
      break
    }
    case 'rest':
      // Half lying against the headboard
      p.hip = 0.12
      p.tilt = -0.85
      p.ll = [0.72, 0.05, 0.06]
      p.lr = [0.88, 0.05, 0.42 + sin(t * 0.3) * 0.04]
      p.al = [0.35, 0.18, 1.1]
      p.ar = [0.35, 0.18, 1.1]
      p.nod = 0.3
      break
    case 'lounge':
      p.hip = 0.1
      p.tilt = -0.95
      p.ll = [0.62, 0.05, 0.04]
      p.lr = [0.8, 0.05, 0.5]
      p.al = [2.5, 0.35, 1.9]
      p.ar = [0.2, 0.2, 0.7]
      p.nod = 0.1
      break
    case 'sleep':
      p.hip = 0.1
      p.lie = 1
      p.lean = breathe(t * 0.6)
      p.look = b.look.height > 0.98 ? 0.5 : -0.4
      p.al = [-0.05, 0.05, 0.02]
      p.ar = [-0.05, 0.05, 0.02]
      p.ll = [0.05, 0.07, 0.1]
      p.lr = [0.12, 0.07, 0.24]
      break
    case 'stretch': {
      const up = 0.5 + 0.5 * sin(t * 0.7)
      p.al = [2.2 + up * 0.7, 0.3, 0.5 - up * 0.3]
      p.ar = [2.2 + up * 0.7, 0.3, 0.5 - up * 0.3]
      p.lean = -0.05 - up * 0.08
      p.nod = -0.15 * up
      break
    }
    case 'balcony':
      p.lean = 0.24
      p.nod = -0.1
      p.al = [0.85, 0.1, 0.5]
      p.ar = [0.85, 0.1, 0.5]
      p.look = sin(t * 0.25) * 0.7
      break
    case 'play':
      p.hip = 0.88 + Math.abs(sin(t * 4)) * 0.05
      p.al = [1.1 + sin(t * 4) * 0.7, 0.4, 0.5]
      p.ar = [1.1 - sin(t * 4) * 0.7, 0.4, 0.5]
      p.ll = [sin(t * 4) * 0.25, 0.05, 0.25]
      p.lr = [-sin(t * 4) * 0.25, 0.05, 0.25]
      p.prop = 'toy'
      p.hold = 'side'
      break
    case 'mop': {
      const push = sin(t * 2.2)
      p.lean = 0.28 + push * 0.06
      p.nod = 0.3
      p.look = 0
      p.al = [0.95 + push * 0.18, 0, 0.75]
      p.ar = [0.6 + push * 0.18, 0, 0.7]
      p.ll = [0.22, 0.06, 0.2]
      p.lr = [-0.2, 0.06, 0.12]
      p.prop = 'mop'
      p.hold = 'both'
      p.propTilt = push * 0.2
      break
    }
    case 'dust':
      p.lean = 0.42
      p.nod = 0.1
      p.al = [0.9, 0.1, 0.3]
      p.ar = [1.05 + sin(t * 5) * 0.12, 0.1 + cos(t * 5) * 0.28, 0.35]
      break
    case 'pack':
      p.lean = 0.5
      p.nod = 0.1
      p.al = [0.95 + sin(t * 2.4) * 0.2, 0.05, 0.4]
      p.ar = [0.95 - sin(t * 2.4) * 0.2, 0.05, 0.4]
      break
    case 'water':
      p.lean = 0.14
      p.nod = 0.3
      p.twist = sin(t * 0.8) * 0.3
      p.ar = [0.85, 0.05, 0.35]
      p.prop = 'can'
      p.hold = 'right'
      break
    case 'serve':
      p.ar = [0.8, 0.1, 1.4]
      p.lean = 0.1
      p.prop = 'tray'
      p.hold = 'right'
      break
    case 'walk':
    case 'stand':
      break
  }
  return p
}

/** Everyone, drawn together. `limit` is how many there can be at once. */
export function createCrowd(material: Material, limit: number) {
  const group = new Group()
  const lit = {} as Record<string, InstancedBufferAttribute>
  const make = (name: string, geometry: BufferGeometry, count: number) => {
    const mesh = new InstancedMesh(geometry, material, count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.count = 0
    geometry.setAttribute('lit', (lit[name] = new InstancedBufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute))
    for (let i = 0; i < count; i++) mesh.setColorAt(i, new Color(white))
    mesh.instanceColor!.setUsage(DynamicDrawUsage)
    group.add(mesh)
    return mesh
  }
  const meshes = Object.fromEntries((Object.keys(parts) as Part[]).map((k) => [k, make(k, parts[k](), double.includes(k) ? limit * 2 : limit)])) as Record<Part, InstancedMesh>
  const held = Object.fromEntries((Object.keys(props) as Prop[]).map((k) => [k, make(k, props[k](), limit)])) as Record<Prop, InstancedMesh>
  const all: [string, InstancedMesh][] = [...Object.entries(meshes), ...Object.entries(held)]

  const [root, hips, chest, neck, limb, lower, tool, m] = Array.from({ length: 8 }, () => new Matrix4())
  const [q, up, one] = [new Quaternion(), new Vector3(0, 1, 0), new Vector3()]
  const colours = new Map<string, Color>()
  const colour = (hex: string) => colours.get(hex) ?? colours.set(hex, new Color(hex)).get(hex)!
  const put = (name: string, mesh: InstancedMesh, at: Matrix4, hex: string, light: number) => {
    if (mesh.count >= mesh.instanceMatrix.count) return
    mesh.setMatrixAt(mesh.count, at)
    mesh.setColorAt(mesh.count, colour(hex))
    lit[name].setX(mesh.count++, light)
  }
  const joint = (out: Matrix4, from: Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    // Turned first about its own length, then out, then forward
    out.makeRotationX(rx)
    if (rz) out.multiply(m.makeRotationZ(rz))
    if (ry) out.multiply(m.makeRotationY(ry))
    out.setPosition(x, y, z)
    return out.premultiply(from)
  }

  const draw = (bodies: Iterable<Body>) => {
    for (const [, mesh] of all) mesh.count = 0
    for (const b of bodies) {
      if (b.hidden) continue
      const p = poseOf(b)
      const { look, lit: light } = b
      one.setScalar(look.height)
      root.compose(b.at, q.setFromAxisAngle(up, b.turn), one)
      if (p.lie) root.multiply(m.makeRotationX(-PI / 2)).multiply(m.makeTranslation(0, -0.86, 0.02))
      joint(hips, root, 0, p.lie ? 0.86 : p.hip, 0, p.tilt, p.twist * 0.4, 0)
      put('hips', meshes.hips, hips, look.long ? look.top : look.legs, light)
      const seated = p.ll[0] > 0.7
      if (look.long && !seated && !p.lie) put('skirt', meshes.skirt, hips, look.top, light)
      joint(chest, hips, 0, 0.1, 0, p.lean, p.twist, 0)
      put('chest', meshes.chest, chest, look.top, light)
      joint(neck, chest, 0, 0.48, 0, p.nod - p.lean * 0.5, p.look, 0)
      put('head', meshes.head, neck, look.skin, light)
      put(look.style, meshes[hairs.includes(look.style) ? look.style : 'short'], neck, look.hair, light)
      for (const [side, arm] of [[-1, p.al], [1, p.ar]] as const) {
        // Seen from behind them, +x is their left, so the right hand is on -x
        joint(limb, chest, side * -0.185, 0.395, 0, -arm[0], 0, side * -arm[1])
        put('upper', meshes.upper, limb, look.top, light)
        joint(lower, limb, 0, -0.27, 0, -arm[2], 0, 0)
        put('fore', meshes.fore, lower, look.skin, light)
        if (side === 1 && p.prop && p.hold === 'right') {
          // Level in the hand, whatever the arm does
          tool.copy(lower).multiply(m.makeTranslation(0, -0.29, 0.02))
          one.setFromMatrixPosition(tool)
          if (p.prop === 'phone') tool.multiply(m.makeRotationX(PI * 0.62))
          else tool.compose(one, q.setFromAxisAngle(up, b.turn), one.clone().setScalar(1))
          put(p.prop, held[p.prop], tool, white, light)
        }
      }
      for (const [side, leg] of [[-1, p.ll], [1, p.lr]] as const) {
        joint(limb, hips, side * -0.082, -0.02, 0, -leg[0], 0, side * -leg[1])
        put('thigh', meshes.thigh, limb, look.legs, light)
        joint(lower, limb, 0, -0.43, 0, leg[2], 0, 0)
        put('shin', meshes.shin, lower, look.legs, light)
        if (b.doing !== 'sleep') put('shoe', meshes.shoe, lower, look.shoes, light)
      }
      if (p.prop && p.hold !== 'right') {
        q.setFromAxisAngle(up, b.turn)
        root.compose(b.at, q, one.setScalar(1))
        const { height: h } = look
        if (p.hold === 'both') tool.makeTranslation(0, p.prop === 'mop' ? 0 : p.hip * h + 0.36, p.prop === 'mop' ? 0.5 : 0.42)
        else if (p.hold === 'lap') tool.makeTranslation(0, p.hip * h + 0.17, 0.42)
        else tool.makeTranslation(p.prop === 'toy' ? 0.05 : -0.34, 0, p.prop === 'toy' ? 0.55 : b.doing === 'go' ? -0.36 : 0)
        if (p.propTilt) tool.multiply(m.makeRotationX(p.propTilt))
        put(p.prop, held[p.prop], tool.premultiply(root), p.prop === 'bag' ? look.top : white, light)
      }
    }
    for (const [name, mesh] of all) {
      mesh.visible = mesh.count > 0
      if (!mesh.count) continue
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!, lit[name]]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, mesh.count * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
  }
  return {
    group,
    draw,
    shadows: (on: boolean) => all.forEach(([, mesh]) => (mesh.castShadow = on)),
    stop: () =>
      all.forEach(([, mesh]) => {
        mesh.geometry.dispose()
        mesh.dispose()
      }),
  }
}
export const seatedHeight = (b: Body) => min(1.75, b.doing === 'sleep' ? 0.4 : 1.7) * b.look.height
