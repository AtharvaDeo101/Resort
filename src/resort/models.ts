// The shapes the resort is made of. Everything is made here, nothing is downloaded. Metres; a thing's own point is on the ground.

import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Matrix4, PlaneGeometry,
  RepeatWrapping, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { block, canvas, painted, rod, soft } from '../building/model.ts'
import { chance } from './clock.ts'
import { gallery, inside, pitch } from './site.ts'

export { block, canvas, painted, rod, soft }
export type Size = [number, number, number]
export const merge = (parts: BufferGeometry[]) => mergeGeometries(parts)!
export const ball = (r: Size, at: Size, colour: string, w = 10, h = 7) => painted(new SphereGeometry(1, w, h).scale(...r).translate(...at), colour)

const front = inside / 2
const back = -inside / 2
const half = pitch / 2
const high = 2.75

// ---------- A room ----------

/** Walls, floor edge and gallery. The roof is left open. */
export const shellGeometry = () => {
  const wall = '#efe9df'
  return merge([
    block([pitch, 0.3, inside + gallery], [0, -0.16, gallery / 2], '#cfc6b8'),
    // Back wall with an opening for the window
    block([pitch, 0.85, 0.16], [0, 0.42, back + 0.08], wall),
    block([pitch, 0.45, 0.16], [0, high - 0.22, back + 0.08], wall),
    block([2.75, 1.5, 0.16], [-half + 1.37, 1.6, back + 0.08], wall),
    block([0.45, 1.5, 0.16], [half - 0.22, 1.6, back + 0.08], wall),
    // Sides: warm panelling behind the bed, plaster elsewhere
    block([0.09, high, inside], [-half + 0.045, high / 2, 0], wall),
    block([0.09, high, inside], [half - 0.045, high / 2, 0], '#e9e2d6'),
    // The front stays low, so the room can be seen into
    block([3.1, 0.35, 0.1], [-half + 1.55, 0.17, front], '#d9d0c2'),
    block([0.1, 2.15, 0.12], [1.08, 1.07, front], '#6b4a33'),
    block([0.1, 2.15, 0.12], [2.03, 1.07, front], '#6b4a33'),
    block([1.05, 0.1, 0.12], [1.555, 2.15, front], '#6b4a33'),
    // Gallery rail
    block([pitch, 0.06, 0.08], [0, 1.02, front + gallery - 0.06], '#5b4636'),
    ...[-half + 0.03, -0.8, 0.8].map((x) => block([0.05, 1, 0.05], [x, 0.5, front + gallery - 0.06], '#5b4636')),
    // A planter by the door
    block([0.36, 0.38, 0.36], [0.72, 0.19, front + 0.32], '#7d8288'),
    ...Array.from({ length: 7 }, (_, i) => painted(new BoxGeometry(0.05, 0.5, 0.12).translate(0, 0.25, 0).rotateZ(0.45).rotateY(i * 0.9).translate(0.72, 0.36, front + 0.32), i % 2 ? '#3f7a3d' : '#5a9a4c')),
  ])
}

export const furnitureGeometry = () => {
  const oak = '#8a5f3d'
  const cloth = '#7b8794'
  return merge([
    // Bed: headboard, base, mattress, quilt, pillows
    soft([2.3, 1.15, 0.12], [-0.98, 0.72, back + 0.24], '#6f6259', 0.05),
    block([1.98, 0.3, 2.1], [-0.98, 0.2, back + 1.34], '#6b4c35'),
    soft([1.92, 0.24, 2.06], [-0.98, 0.45, back + 1.33], '#f7f4ee', 0.09),
    soft([1.98, 0.13, 1.42], [-0.98, 0.53, back + 1.68], '#fbf9f4', 0.06),
    soft([0.78, 0.17, 0.44], [-1.42, 0.63, back + 0.53], '#ffffff', 0.08, 0.35),
    soft([0.78, 0.17, 0.44], [-0.54, 0.63, back + 0.53], '#ffffff', 0.08, 0.35),
    // Bedside table and lamp foot
    block([0.42, 0.48, 0.38], [0.3, 0.24, back + 0.35], oak),
    rod(0.02, 0.07, 0.26, [0.3, 0.61, back + 0.35], '#b8934f'),
    // Desk and its chair
    block([1.35, 0.05, 0.58], [1.42, 0.74, back + 0.47], oak),
    block([0.05, 0.72, 0.52], [0.8, 0.36, back + 0.47], oak),
    block([0.4, 0.62, 0.5], [1.86, 0.42, back + 0.47], '#7a5335'),
    soft([0.48, 0.09, 0.46], [1.3, 0.45, back + 1.12], '#3e4650', 0.04),
    soft([0.46, 0.5, 0.07], [1.3, 0.78, back + 1.36], '#3e4650', 0.03),
    ...[-0.19, 0.19].flatMap((x) => [-0.18, 0.18].map((z) => block([0.035, 0.42, 0.035], [1.3 + x, 0.21, back + 1.12 + z], '#2f3338'))),
    // Sofa along the right wall
    soft([0.82, 0.3, 1.95], [1.82, 0.28, 0.42], cloth, 0.07),
    soft([0.24, 0.62, 1.95], [2.13, 0.55, 0.42], cloth, 0.08),
    soft([0.8, 0.5, 0.2], [1.82, 0.36, -0.52], cloth, 0.07),
    soft([0.8, 0.5, 0.2], [1.82, 0.36, 1.36], cloth, 0.07),
    soft([0.6, 0.13, 0.82], [1.72, 0.46, -0.01], '#8c98a5', 0.05),
    soft([0.6, 0.13, 0.82], [1.72, 0.46, 0.85], '#8c98a5', 0.05),
    soft([0.14, 0.34, 0.34], [1.93, 0.68, -0.26], '#d2a13a', 0.06),
    // Rug, low table
    soft([1.7, 0.025, 2.2], [0.75, 0.02, 0.45], '#c9bda9', 0.01),
    soft([0.55, 0.05, 0.95], [0.82, 0.4, 0.42], '#a9794e', 0.02),
    ...[-0.2, 0.2].flatMap((x) => [-0.38, 0.38].map((z) => block([0.04, 0.38, 0.04], [0.82 + x, 0.2, 0.42 + z], '#5d4028'))),
    // Television and its stand on the left wall
    block([0.4, 0.42, 1.5], [-2.05, 0.21, 0.75], oak),
    soft([0.05, 0.68, 1.16], [-2.1, 0.86, 0.75], '#15171a', 0.02),
    // Wardrobe
    block([0.55, 2.1, 1.0], [-1.98, 1.05, 2.08], '#94693f'),
    block([0.02, 1.95, 0.02], [-1.7, 1.05, 2.08], '#4d3420'),
    // Picture above the bed
    block([1.1, 0.6, 0.04], [-0.98, 1.85, back + 0.19], '#f3efe6'),
    block([0.96, 0.46, 0.045], [-0.98, 1.85, back + 0.195], '#7fa3a8'),
    block([0.96, 0.17, 0.05], [-0.98, 1.7, back + 0.197], '#c7a16b'),
    // Window frame
    block([1.46, 0.06, 0.1], [1.15, 1.6, back + 0.08], '#4a4038'),
    block([0.05, 1.5, 0.1], [1.15, 1.6, back + 0.08], '#4a4038'),
  ])
}

export const curtainGeometry = () =>
  merge([0.24, 0.37, 0.5, 1.83, 1.96, 2.09].map((x, i) => painted(new CylinderGeometry(0.075, 0.09, 1.9, 7).translate(x, 1.5, back + 0.24), i % 2 ? '#c8b79d' : '#d8c9b1')))
export const lampGeometry = () => painted(new CylinderGeometry(0.1, 0.17, 0.22, 12).translate(0.3, 0.84, back + 0.35), '#ffe0a3')
export const screenGeometry = () => new PlaneGeometry(1.08, 0.6).rotateY(Math.PI / 2).translate(-2.07, 0.86, 0.75)
export const glassGeometry = () => merge([new PlaneGeometry(1.44, 1.5).translate(1.15, 1.6, back + 0.08), new PlaneGeometry(pitch - 0.1, 0.8).translate(0, 0.55, front + gallery - 0.06)])
/** Turns on its hinge at x = 0. */
export const doorGeometry = () => merge([block([0.85, 2.08, 0.05], [0.425, 1.04, 0], '#8c5a37'), block([0.6, 0.7, 0.06], [0.425, 1.45, 0], '#9d6a43'), ball([0.035, 0.035, 0.07], [0.76, 1.0, 0], '#d8b45a', 6, 4)])
export const fanGeometry = () => merge([...[0, 1, 2].map((i) => painted(new BoxGeometry(0.62, 0.015, 0.13).translate(0.36, 0, 0).rotateY((i * Math.PI * 2) / 3), '#6b4a33')), rod(0.08, 0.08, 0.08, [0, 0.02, 0], '#d8d2c8')])
/** Over somebody asleep: from the chest to the feet. */
export const quiltGeometry = () => merge([soft([0.76, 0.22, 1.34], [0, 0.09, 0.3], '#ffffff', 0.09), soft([0.78, 0.24, 0.22], [0, 0.09, -0.3], '#f4efe6', 0.08)])
export const mattressGeometry = () => soft([0.7, 0.12, 1.92], [0, -0.07, -0.04], '#e4e8ec', 0.05)
/** A thin line along the tops of the walls and the front of the floor, in the colour of the room's status. */
export const edgeGeometry = () =>
  merge([
    block([pitch - 0.02, 0.09, 0.2], [0, high + 0.045, back + 0.08], '#ffffff'),
    block([0.11, 0.09, inside], [-half + 0.055, high + 0.045, 0], '#ffffff'),
    block([0.11, 0.09, inside], [half - 0.055, high + 0.045, 0], '#ffffff'),
    block([pitch - 0.02, 0.24, 0.05], [0, -0.13, front + gallery + 0.02], '#ffffff'),
  ])
export const roofHeight = high

// ---------- Plants ----------

/** Flat leaves standing in a ball, lit as if the ball were round, so a few of them look like a full crown. */
function crown(count: number, r: Size, at: Size, size: number, seed: number) {
  const [position, normal, uv, colour, index]: number[][] = [[], [], [], [], []]
  const m = new Matrix4()
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
  for (let i = 0; i < count; i++) {
    const [u, v, w] = [chance(seed, i, 1) * 2 - 1, chance(seed, i, 2) * Math.PI * 2, 0.62 + chance(seed, i, 3) * 0.38]
    const ring = Math.sqrt(1 - u * u)
    n.set(ring * Math.cos(v), u, ring * Math.sin(v))
    c.set(at[0] + n.x * r[0] * w, at[1] + n.y * r[1] * w, at[2] + n.z * r[2] * w)
    m.lookAt(new Vector3(chance(seed, i, 4) - 0.5, chance(seed, i, 5) * 0.8 + 0.1, chance(seed, i, 6) - 0.5), new Vector3(), new Vector3(0, 1, 0))
    a.setFromMatrixColumn(m, 0).multiplyScalar(size)
    b.setFromMatrixColumn(m, 1).multiplyScalar(size)
    // Darker inside and below
    const shade = 0.55 + 0.45 * ((n.y + 1) / 2) * w + chance(seed, i, 7) * 0.12
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      position.push(c.x + a.x * s + b.x * t, c.y + a.y * s + b.y * t, c.z + a.z * s + b.z * t)
      normal.push(n.x, n.y * 0.7 + 0.5, n.z)
      uv.push((s + 1) / 2, (t + 1) / 2)
      colour.push(shade, shade, shade * 0.92)
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new Float32BufferAttribute(colour, 3))
  g.setIndex(index)
  return g
}
export const treeLeaves = (seed: number) =>
  merge([crown(46, [1.9, 1.5, 1.9], [0, 4.4, 0], 0.72, seed), crown(22, [1.1, 0.9, 1.1], [1.1, 3.7, 0.4], 0.62, seed + 1), crown(22, [1.1, 0.95, 1.1], [-1, 3.9, -0.5], 0.62, seed + 2)])
export const treeTrunk = () =>
  merge([
    painted(new CylinderGeometry(0.13, 0.24, 3.4, 8).translate(0, 1.7, 0), '#6a4f3a'),
    painted(new CylinderGeometry(0.06, 0.1, 1.5, 6).rotateZ(-0.7).translate(0.5, 3.2, 0.15), '#6a4f3a'),
    painted(new CylinderGeometry(0.06, 0.1, 1.5, 6).rotateZ(0.7).translate(-0.48, 3.3, -0.2), '#6a4f3a'),
  ])
export const bushLeaves = () => crown(18, [0.62, 0.42, 0.62], [0, 0.42, 0], 0.36, 40)

/** Fronds bend down along their length. */
export function palmLeaves() {
  const fronds = Array.from({ length: 11 }, (_, i) => {
    const g = new PlaneGeometry(0.95, 3, 2, 6).rotateX(-Math.PI / 2).translate(0, 0, 1.5)
    const p = g.getAttribute('position')
    for (let k = 0; k < p.count; k++) {
      const z = p.getZ(k)
      p.setY(k, 0.42 * z - 0.26 * z * z - Math.abs(p.getX(k)) * 0.35)
    }
    g.rotateX(i % 2 ? -0.22 : 0.1).rotateY((i / 11) * Math.PI * 2 + (i % 2) * 0.2).translate(0.34, 5.35, 0)
    g.computeVertexNormals()
    const n = g.getAttribute('normal')
    for (let k = 0; k < n.count; k++) n.setXYZ(k, n.getX(k) * 0.4, 0.9, n.getZ(k) * 0.4)
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(p.count * 3).fill(i % 2 ? 0.95 : 0.78), 3))
    return g
  })
  return merge(fronds)
}
export const palmTrunk = () =>
  merge(Array.from({ length: 9 }, (_, i) => painted(new CylinderGeometry(0.115 + (8 - i) * 0.009, 0.15 + (8 - i) * 0.01, 0.62, 8).translate(0.34 * (i / 8) ** 2, 0.3 + i * 0.62, 0), i % 2 ? '#8b7156' : '#7d644b')))

const leafy = (width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void) => canvas(width, height, draw)
export const leafTexture = () =>
  leafy(128, 128, (pen) => {
    const greens = ['#3c6b2c', '#4a7d34', '#5a9040', '#33602a', '#6ba24b']
    for (let i = 0; i < 95; i++) {
      const [r, a] = [Math.sqrt(chance(i, 11)) * 52, chance(i, 12) * Math.PI * 2]
      pen.save()
      pen.translate(64 + Math.cos(a) * r, 64 + Math.sin(a) * r)
      pen.rotate(chance(i, 13) * Math.PI * 2)
      pen.fillStyle = greens[i % greens.length]
      pen.beginPath()
      pen.ellipse(0, 0, 10, 4.5, 0, 0, Math.PI * 2)
      pen.fill()
      pen.restore()
    }
  })
export const frondTexture = () =>
  leafy(64, 256, (pen) => {
    pen.lineWidth = 4
    for (let y = 4; y < 250; y += 6) {
      const reach = 30 * Math.sin(Math.PI * Math.min(1, 0.12 + (y / 256) * 0.86))
      pen.strokeStyle = y % 12 ? '#4c8437' : '#5f9a43'
      for (const side of [-1, 1]) {
        pen.beginPath()
        pen.moveTo(32, y + 8)
        pen.lineTo(32 + side * reach, y - 8)
        pen.stroke()
      }
    }
    pen.strokeStyle = '#8fa65a'
    pen.beginPath()
    pen.moveTo(32, 0)
    pen.lineTo(32, 256)
    pen.stroke()
  })
export const flowerTexture = () =>
  leafy(128, 128, (pen) => {
    for (let i = 0; i < 60; i++) {
      pen.strokeStyle = i % 2 ? '#4d8a3a' : '#3d7030'
      pen.lineWidth = 3
      pen.beginPath()
      const x = 12 + chance(i, 21) * 104
      pen.moveTo(64 + (x - 64) * 0.6, 128)
      pen.lineTo(x, 40 + chance(i, 22) * 60)
      pen.stroke()
    }
    // White, so each bed can have its own colour
    for (let i = 0; i < 26; i++) {
      const [x, y] = [12 + chance(i, 23) * 104, 12 + chance(i, 24) * 62]
      pen.fillStyle = '#ffffff'
      for (let p = 0; p < 5; p++) {
        pen.beginPath()
        pen.arc(x + Math.cos(p * 1.257) * 4.6, y + Math.sin(p * 1.257) * 4.6, 4, 0, 7)
        pen.fill()
      }
    }
  })
export const flowerGeometry = () => merge([0, 1, 2].map((i) => new PlaneGeometry(1, 0.7).translate(0, 0.33, 0).rotateY((i * Math.PI) / 3)))

const tiled = (size: number, draw: (pen: CanvasRenderingContext2D) => void) => {
  const t = canvas(size, size, draw)
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}
const speckle = (pen: CanvasRenderingContext2D, size: number, colours: string[], count: number, w: number, h: number) => {
  for (let i = 0; i < count; i++) {
    pen.fillStyle = colours[i % colours.length]
    pen.fillRect(chance(i, 31, count) * size, chance(i, 32, count) * size, w, h)
  }
}
export const grassTexture = () =>
  tiled(256, (pen) => {
    pen.fillStyle = '#6b8a55'
    pen.fillRect(0, 0, 256, 256)
    speckle(pen, 256, ['rgba(74,102,56,.5)', 'rgba(138,160,104,.4)', 'rgba(100,130,76,.5)', 'rgba(62,86,50,.35)'], 5200, 1.6, 5)
  })
export const pavingTexture = () =>
  tiled(256, (pen) => {
    pen.fillStyle = '#a99f90'
    pen.fillRect(0, 0, 256, 256)
    const tones = ['#d3c8b6', '#cabfac', '#dacfbe', '#c5b9a5']
    for (let y = 0; y < 8; y++)
      for (let x = -1; x < 4; x++) {
        pen.fillStyle = tones[Math.floor(chance(x, y, 5) * 4)]
        pen.fillRect(x * 64 + (y % 2) * 32 + 1.5, y * 32 + 1.5, 61, 29)
      }
    speckle(pen, 256, ['rgba(90,75,55,.12)', 'rgba(255,255,255,.14)'], 900, 2, 2)
  })
export const roadTexture = () =>
  tiled(256, (pen) => {
    pen.fillStyle = '#54585d'
    pen.fillRect(0, 0, 256, 256)
    speckle(pen, 256, ['rgba(255,255,255,.07)', 'rgba(0,0,0,.14)', 'rgba(150,150,150,.1)'], 5000, 2, 2)
  })
export const deckTexture = () =>
  tiled(256, (pen) => {
    const tones = ['#a9764b', '#b58255', '#9c6b42', '#b07d50']
    for (let i = 0; i < 8; i++) {
      pen.fillStyle = tones[i % 4]
      pen.fillRect(0, i * 32, 256, 30)
      pen.fillStyle = '#5d3f27'
      pen.fillRect(0, i * 32 + 30, 256, 2)
    }
    speckle(pen, 256, ['rgba(60,35,15,.16)', 'rgba(255,225,180,.1)'], 800, 18, 1)
  })

// ---------- Vehicles. They point along +z ----------

const side = (points: [number, number][]) => {
  const s = new Shape()
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)))
  return s
}
const extruded = (s: Shape, width: number, bevel: number, colour: string) =>
  painted(new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, -(width - bevel * 2) / 2).rotateY(-Math.PI / 2), colour)
const wheel = (x: number, z: number, r: number, width: number) => [
  painted(new CylinderGeometry(r, r, width, 14).rotateZ(Math.PI / 2).translate(x, r, z), '#1b1c1e'),
  painted(new CylinderGeometry(r * 0.6, r * 0.6, width + 0.02, 10).rotateZ(Math.PI / 2).translate(x, r, z), '#aeb4ba'),
]
/** White where the paint goes. */
export const carBody = () =>
  merge([
    extruded(side([[-2.02, 0.42], [-2.06, 0.82], [-1.9, 0.94], [-1.15, 0.98], [1.0, 0.94], [1.85, 0.8], [2.04, 0.6], [2.02, 0.36], [1.7, 0.3], [-1.75, 0.3]]), 1.74, 0.08, '#ffffff'),
    extruded(side([[-1.18, 1.42], [-0.75, 1.5], [0.05, 1.5], [0.28, 1.44], [0.2, 1.42], [-1.1, 1.38]]), 1.36, 0.04, '#ffffff'),
    // Pillars
    ...[-0.62, 0.62].flatMap((x) => [block([0.06, 0.52, 0.09], [x, 1.18, -0.42], '#ffffff')]),
  ])
export const carGlass = () => extruded(side([[-1.72, 0.94], [-1.12, 1.42], [0.22, 1.44], [0.98, 0.94]]), 1.42, 0.05, '#ffffff')
export const carTrim = () =>
  merge([
    ...[-0.8, 0.8].flatMap((x) => [...wheel(x, 1.28, 0.33, 0.2), ...wheel(x, -1.28, 0.33, 0.2)]),
    block([1.5, 0.12, 0.06], [0, 0.5, 2.09], '#24272b'),
    block([0.5, 0.12, 0.04], [0, 0.55, -2.13], '#f0f0ea'),
    ...[-0.92, 0.92].map((x) => soft([0.14, 0.12, 0.2], [x, 0.98, 0.72], '#2a2d31', 0.03)),
  ])
export const carLights = () => merge([...[-0.62, 0.62].map((x) => block([0.36, 0.13, 0.05], [x, 0.7, 2.07], '#fff6dc')), ...[-0.64, 0.64].map((x) => block([0.32, 0.13, 0.05], [x, 0.76, -2.12], '#e0201c'))])
export const bikeGeometry = () =>
  merge([
    ...wheel(0, 0.68, 0.32, 0.1), ...wheel(0, -0.62, 0.32, 0.12),
    soft([0.26, 0.24, 0.52], [0, 0.82, 0.18], '#b3232a', 0.09),
    soft([0.24, 0.1, 0.72], [0, 0.82, -0.36], '#1d1d1f', 0.04),
    soft([0.24, 0.32, 0.4], [0, 0.45, 0.06], '#5c6066', 0.05),
    painted(new CylinderGeometry(0.03, 0.03, 0.85, 6).rotateX(-0.42).translate(0, 0.68, 0.55), '#9aa0a6'),
    painted(new CylinderGeometry(0.02, 0.02, 0.66, 6).rotateZ(Math.PI / 2).translate(0, 1.08, 0.38), '#2a2c2f'),
    ball([0.09, 0.1, 0.08], [0, 0.93, 0.6], '#f7f1da', 8, 6),
    painted(new CylinderGeometry(0.045, 0.045, 0.7, 6).rotateX(Math.PI / 2).translate(0.16, 0.3, -0.42), '#c2c6ca'),
  ])

// ---------- Things people hold or stand beside ----------

export const props = {
  laptop: () => merge([block([0.36, 0.02, 0.25], [0, 0.01, 0], '#b9bec4'), painted(new BoxGeometry(0.36, 0.24, 0.015).translate(0, 0.12, 0).rotateX(-0.3).translate(0, 0.02, -0.12), '#8f959c')]),
  phone: () => block([0.075, 0.15, 0.012], [0, 0.04, 0.02], '#1c1e22'),
  paper: () => merge([painted(new BoxGeometry(0.3, 0.4, 0.008).rotateY(0.22).translate(-0.145, 0, 0), '#eceae2'), painted(new BoxGeometry(0.3, 0.4, 0.008).rotateY(-0.22).translate(0.145, 0, 0), '#e3e0d6'), block([0.44, 0.05, 0.03], [0, 0.13, 0.0], '#4a4a48')]),
  cup: () => merge([painted(new CylinderGeometry(0.04, 0.03, 0.08, 10).translate(0, 0.02, 0), '#ffffff'), painted(new CylinderGeometry(0.034, 0.034, 0.01, 10).translate(0, 0.055, 0), '#8a5a30')]),
  plate: () => merge([painted(new CylinderGeometry(0.15, 0.1, 0.02, 14), '#ffffff'), ball([0.07, 0.035, 0.06], [-0.03, 0.025, 0], '#d9a441', 7, 5), ball([0.045, 0.03, 0.05], [0.06, 0.02, 0.02], '#7da24d', 7, 5)]),
  bag: () => merge([soft([0.4, 0.56, 0.24], [0, 0.36, 0], '#ffffff', 0.05), block([0.03, 0.4, 0.02], [-0.1, 0.82, -0.08], '#555a60'), block([0.03, 0.4, 0.02], [0.1, 0.82, -0.08], '#555a60'), block([0.24, 0.03, 0.03], [0, 1.02, -0.08], '#33363a'), block([0.36, 0.06, 0.16], [0, 0.05, 0], '#222426')]),
  tray: () => merge([painted(new CylinderGeometry(0.24, 0.22, 0.02, 16), '#c7ccd1'), painted(new SphereGeometry(0.17, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.01, 0), '#dfe3e7'), ball([0.02, 0.02, 0.02], [0, 0.19, 0], '#9aa0a6', 6, 4)]),
  mop: () => merge([painted(new CylinderGeometry(0.014, 0.014, 1.35, 6).translate(0, 0.72, 0), '#c49a5a'), soft([0.34, 0.07, 0.15], [0, 0.04, 0], '#e9e6de', 0.03)]),
  can: () => merge([painted(new CylinderGeometry(0.1, 0.12, 0.24, 10), '#3f7d58'), painted(new CylinderGeometry(0.018, 0.022, 0.34, 6).rotateX(1.05).translate(0, 0.05, 0.24), '#3f7d58')]),
  toy: () => merge([ball([0.12, 0.12, 0.12], [0, 0.12, 0], '#e2574c', 10, 8), painted(new TorusGeometry(0.119, 0.012, 5, 14).translate(0, 0.12, 0), '#ffffff')]),
}
export type Prop = keyof typeof props
/** Beside the door of a room that is being cleaned. */
export const cartGeometry = () =>
  merge([block([0.5, 0.6, 0.85], [0, 0.55, 0], '#6d8fa8'), soft([0.44, 0.2, 0.36], [0, 0.95, -0.18], '#ffffff', 0.05), soft([0.42, 0.15, 0.32], [0, 0.93, 0.2], '#dbe9f2', 0.05), rod(0.1, 0.12, 0.3, [0, 0.38, 0.6], '#d8a33a'), ...[-0.2, 0.2].flatMap((x) => [-0.34, 0.34].map((z) => ball([0.06, 0.06, 0.06], [x, 0.06, z], '#26282b', 6, 4)))])

// ---------- Street furniture ----------

export const streetLamp = () => merge([rod(0.045, 0.075, 3.6, [0, 1.8, 0], '#33383e'), rod(0.14, 0.17, 0.2, [0, 0.1, 0], '#33383e'), block([0.7, 0.06, 0.06], [0.3, 3.55, 0], '#33383e')])
export const streetGlow = () => ball([0.2, 0.08, 0.13], [0.58, 3.48, 0], '#fff0c8', 8, 5)
export const gardenLamp = () => merge([rod(0.035, 0.045, 0.62, [0, 0.31, 0], '#3b4046'), rod(0.1, 0.1, 0.03, [0, 0.78, 0], '#3b4046')])
export const gardenGlow = () => painted(new CylinderGeometry(0.075, 0.075, 0.14, 8).translate(0, 0.69, 0), '#ffe2a0')
export const lounger = () =>
  merge([
    soft([0.68, 0.1, 1.25], [0, 0.34, 0.3], '#f6f3ec', 0.04),
    painted(new BoxGeometry(0.68, 0.1, 0.75).translate(0, 0, -0.37).rotateX(0.75).translate(0, 0.34, -0.3), '#f6f3ec'),
    ...[-0.28, 0.28].flatMap((x) => [-0.3, 0.82].map((z) => block([0.05, 0.3, 0.05], [x, 0.15, z], '#8b6544'))),
    soft([0.5, 0.1, 0.24], [0, 0.78, -0.72], '#3f8fa8', 0.04, 0.75),
  ])
export const umbrella = () => merge([rod(0.03, 0.03, 2.5, [0, 1.25, 0], '#8b6544'), painted(new CylinderGeometry(0.04, 1.5, 0.55, 8, 1, true).translate(0, 2.4, 0), '#f3ead9'), painted(new CylinderGeometry(0.03, 1.48, 0.53, 8, 1, true).scale(-1, 1, 1).translate(0, 2.39, 0), '#d9ccb4')])
export const chairGeometry = () => merge([soft([0.44, 0.06, 0.44], [0, 0.45, 0], '#5c7d86', 0.03), soft([0.44, 0.46, 0.05], [0, 0.74, -0.2], '#5c7d86', 0.025), ...[-0.18, 0.18].flatMap((x) => [-0.18, 0.18].map((z) => block([0.035, 0.43, 0.035], [x, 0.22, z], '#6b4a33')))])
export const tableGeometry = () => merge([painted(new CylinderGeometry(0.55, 0.55, 0.04, 20).translate(0, 0.74, 0), '#a9794e'), rod(0.04, 0.05, 0.72, [0, 0.36, 0], '#3a3f45'), rod(0.26, 0.3, 0.04, [0, 0.02, 0], '#3a3f45'), rod(0.035, 0.05, 0.12, [0, 0.82, 0], '#ffffff'), ball([0.07, 0.08, 0.07], [0, 0.94, 0], '#d8574e', 7, 5)])
export const waitingSofa = () => merge([soft([3.3, 0.32, 0.85], [0, 0.28, 0], '#35506b', 0.08), soft([3.3, 0.6, 0.22], [0, 0.58, -0.34], '#35506b', 0.08), ...[-1.62, 1.62].map((x) => soft([0.2, 0.52, 0.85], [x, 0.36, 0], '#2c4359', 0.07)), ...[-1, 0, 1].map((x) => soft([0.94, 0.12, 0.62], [x, 0.46, 0.05], '#42617f', 0.05))])
/** A step ladder, a toolbox and a warning cone, where a room is being repaired. */
export const repairGeometry = () =>
  merge([
    ...[-0.24, 0.24].flatMap((x) => [-1, 1].map((k) => rod(0.025, 0.025, 1.7, [0, 0, 0], '#e0a93a').rotateX(k * 0.2).translate(x, 0.83, k * 0.17))),
    ...[0.3, 0.65, 1, 1.35].map((y) => block([0.46, 0.04, 0.1], [0, y, 0.3 - y * 0.18], '#c98f2a')),
    block([0.52, 0.05, 0.22], [0, 1.68, 0], '#2f3338'),
    soft([0.5, 0.24, 0.26], [0.75, 0.13, 0.3], '#c23b2e', 0.03), block([0.3, 0.04, 0.04], [0.75, 0.3, 0.3], '#2f3338'),
    rod(0.02, 0.17, 0.5, [-0.75, 0.27, 0.6], '#e8662a'), rod(0.09, 0.12, 0.1, [-0.75, 0.3, 0.6], '#ffffff'), block([0.42, 0.03, 0.42], [-0.75, 0.02, 0.6], '#2f3338'),
  ])
/** Shelves of stock against a wall: linen, bottles and boxes. */
export const shelfGeometry = (wide: number, seed: number) => {
  const parts = [-wide / 2, wide / 2].map((x) => block([0.06, 2.1, 0.55], [x, 1.05, 0], '#6d7780'))
  const hues = ['#f3f0e8', '#8fb3cf', '#c99b63', '#e8d9b8', '#7fa58a', '#b98a5c']
  for (let level = 0; level < 4; level++) {
    const y = 0.14 + level * 0.52
    parts.push(block([wide, 0.05, 0.55], [0, y, 0], '#9aa4ac'))
    for (let x = -wide / 2 + 0.3, i = 0; x < wide / 2 - 0.2; x += 0.46, i++) {
      const hue = hues[(i * 5 + level * 3 + seed) % hues.length]
      if ((i + level + seed) % 4 === 0) for (const k of [-0.12, 0.02, 0.16]) parts.push(rod(0.05, 0.055, 0.26, [x + k, y + 0.16, 0.05], hue))
      else if ((i + level) % 3 === 0) for (const k of [0, 1, 2]) parts.push(soft([0.38, 0.09, 0.4], [x, y + 0.08 + k * 0.095, 0], hue, 0.03))
      else parts.push(block([0.38, 0.24 + ((i * 7 + level) % 3) * 0.05, 0.4], [x, y + 0.16, 0], hue))
    }
  }
  return merge(parts)
}
export const birdWing = () => new PlaneGeometry(0.75, 0.24).rotateX(-Math.PI / 2).translate(0.38, 0, 0)

/** Distant hills behind the trees. */
export const hillGeometry = (r: number, seed: number) => {
  const g = new IcosahedronGeometry(1, 3).scale(r, r * 0.26, r * 0.7)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (0.85 + 0.3 * Math.sin(p.getX(i) * 0.09 + seed) * Math.cos(p.getZ(i) * 0.12 + seed)))
  g.computeVertexNormals()
  return painted(g, seed % 2 ? '#6d8d62' : '#7b9a70')
}

/** A pool with rounded corners, `out` metres bigger all round. */
export function poolShape(wide: number, deep: number, out = 0): Shape {
  const [w, d, r] = [wide / 2 + out, deep / 2 + out, 2.6 + out]
  const s = new Shape()
  s.moveTo(-w + r, -d).lineTo(w - r, -d)
  s.quadraticCurveTo(w, -d, w, -d + r).lineTo(w, d - r)
  s.quadraticCurveTo(w, d, w - r, d).lineTo(-w + r, d)
  s.quadraticCurveTo(-w, d, -w, d - r).lineTo(-w, -d + r)
  s.quadraticCurveTo(-w, -d, -w + r, -d)
  return s
}

/** Round, smooth limbs: a profile turned on a lathe and pressed flat. */
export const turned = (profile: [r: number, y: number][], colour: string, flat = 1, segments = 9) =>
  painted(new LatheGeometry(profile.map(([r, y]) => new Vector2(Math.max(r, 0.0001), y)), segments).scale(1, 1, flat), colour)

export const bothSides = DoubleSide
export const tint = (hex: string) => new Color(hex)
