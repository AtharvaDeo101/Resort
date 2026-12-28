// One furnished room, after the resort's own photos. Every room on the property is drawn from this one model.
// Sizes are in metres. A room's own point is the middle of its floor, and its open front faces +z.

import { BoxGeometry, type BufferGeometry, CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute, SRGBColorSpace } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const wide = 4.4
export const tall = 3
export const deep = 5
/** The floor under a room, with the number on its front. */
export const slab = 1.6
export const storey = tall + slab

export const facade = '#cdc1b3'

export function painted(geometry: BufferGeometry, colour: string): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  flat.deleteAttribute('uv')
  const { r, g, b } = new Color(colour)
  const count = flat.getAttribute('position').count
  flat.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3))
  return flat
}

type Size = [number, number, number]
export const block = (size: Size, at: Size, colour: string) => painted(new BoxGeometry(...size).translate(...at), colour)
export const soft = (size: Size, at: Size, colour: string, radius = 0.06, tilt = 0) =>
  painted(new RoundedBoxGeometry(...size, 1, radius).rotateX(tilt).translate(...at), colour)
export const rod = (top: number, bottom: number, height: number, at: Size, colour: string) =>
  painted(new CylinderGeometry(top, bottom, height, 10).translate(...at), colour)

const grey = '#6d6b6c'
const sofa = '#8b8480'
const linen = '#f8f6f2'
const back = -deep / 2

const curtain = (from: number, folds: number) =>
  Array.from({ length: folds }, (_, i) => rod(0.075, 0.085, 2.6, [from + i * 0.12, 1.35, back + 0.24], i % 2 ? '#7a7475' : '#878182'))

/** Everything that takes the light. */
export const roomGeometry = () =>
  mergeGeometries([
    block([wide, slab, deep], [0, -slab / 2 - 0.01, 0], facade),
    block([0.1, tall, deep], [-wide / 2 + 0.05, tall / 2, 0], '#ece4d9'),
    block([0.1, tall, deep], [wide / 2 - 0.05, tall / 2, 0], '#ece4d9'),
    // Bed: base, mattress, quilt, pillows
    block([2.4, 1.15, 0.08], [0.9, 0.75, back + 0.12], grey),
    block([2.04, 0.34, 2.5], [0.95, 0.2, back + 1.45], grey),
    soft([1.98, 0.28, 2.44], [0.95, 0.48, back + 1.42], linen, 0.1),
    soft([2.08, 0.2, 1.75], [0.95, 0.56, back + 1.8], '#fdfcfa', 0.09),
    soft([0.82, 0.2, 0.5], [0.5, 0.78, back + 0.5], linen, 0.09, 0.6),
    soft([0.82, 0.2, 0.5], [1.4, 0.78, back + 0.5], linen, 0.09, 0.6),
    // Bedside table and lamp
    block([0.46, 0.5, 0.42], [-0.42, 0.26, back + 0.32], '#7b5b40'),
    rod(0.03, 0.07, 0.3, [-0.42, 0.66, back + 0.32], '#4a4543'),
    // Window frame and its long curtains
    block([1.34, 0.07, 0.08], [-1.33, 2.5, back + 0.1], '#3a3838'),
    block([1.34, 0.07, 0.08], [-1.33, 0.55, back + 0.1], '#3a3838'),
    block([0.05, 1.95, 0.08], [-1.33, 1.52, back + 0.1], '#3a3838'),
    block([1.55, 0.09, 0.2], [-1.36, 2.7, back + 0.2], '#d9cfc2'),
    ...curtain(-2.03, 4),
    ...curtain(-0.99, 3),
    // Sofa chair with its yellow cushion
    soft([1.05, 0.36, 0.8], [-1.42, 0.3, -0.75], sofa),
    soft([1.05, 0.62, 0.22], [-1.42, 0.62, -1.08], sofa),
    soft([0.2, 0.56, 0.82], [-1.9, 0.38, -0.75], sofa),
    soft([0.2, 0.56, 0.82], [-0.94, 0.38, -0.75], sofa),
    soft([0.66, 0.38, 0.16], [-1.42, 0.68, -0.9], '#d9ae2c', 0.07, -0.2),
    // Rug and coffee table
    soft([1.7, 0.03, 1.5], [-1.2, 0.02, 0.85], '#b7a893', 0.012),
    soft([0.95, 0.07, 0.6], [-1.2, 0.46, 0.85], '#9a9694', 0.03),
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => block([0.07, 0.43, 0.07], [-1.2 + x * 0.36, 0.22, 0.85 + z * 0.2], '#7d7977'))),
    // Picture over the bed
    block([1.2, 0.62, 0.05], [0.95, 2.05, back + 0.08], '#4f4238'),
    block([1.08, 0.5, 0.05], [0.95, 2.05, back + 0.095], '#c9b08a'),
    block([1.08, 0.17, 0.05], [0.95, 1.885, back + 0.1], '#7f8f7c'),
  ])

/** Lamps, and daylight in the window. These glow whatever the light is. */
export const glowGeometry = () =>
  mergeGeometries([
    rod(0.13, 0.2, 0.26, [-0.42, 0.93, back + 0.32], '#ffdc9a'),
    block([1.26, 1.9, 0.03], [-1.33, 1.52, back + 0.08], '#cfe2f1'),
    block([wide - 0.4, 0.03, 0.05], [0, tall - 0.04, back + 0.35], '#ffe6b8'),
    ...[-1.3, 0, 1.3].map((x) => rod(0.08, 0.08, 0.02, [x, tall - 0.02, 0.9], '#fff3d6')),
  ])

/** The runner across the foot of the bed, in the colour of the room's status. */
export const runnerGeometry = () => new RoundedBoxGeometry(2.14, 0.42, 0.72, 1, 0.07).translate(0.95, 0.49, back + 2.36)

export function canvas(width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void): CanvasTexture {
  const sheet = document.createElement('canvas')
  sheet.width = width
  sheet.height = height
  draw(sheet.getContext('2d')!)
  const texture = new CanvasTexture(sheet)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

const glow = (pen: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string) => {
  const shade = pen.createRadialGradient(x, y, 0, x, y, r)
  shade.addColorStop(0, colour)
  shade.addColorStop(1, colour.replace(/[\d.]+\)$/, '0)'))
  pen.fillStyle = shade
  pen.fillRect(0, 0, pen.canvas.width, pen.canvas.height)
}

/** Lamp light on the back wall, painted once instead of being worked out for every room. */
export const wallTexture = () =>
  canvas(440, 300, (pen) => {
    pen.fillStyle = '#ddcfbb'
    pen.fillRect(0, 0, 440, 300)
    glow(pen, 178, 200, 130, 'rgba(255, 214, 140, 0.95)')
    for (const x of [90, 220, 350]) glow(pen, x, 0, 150, 'rgba(255, 226, 170, 0.75)')
    glow(pen, 220, 330, 120, 'rgba(120, 90, 60, 0.35)')
  })

/** Wooden boards, darker under the furniture. */
export const woodTexture = () =>
  canvas(528, 600, (pen) => {
    const tones = ['#a9713f', '#b57c48', '#9c6536', '#bd8650', '#a56c3a']
    for (let row = 0; row < 12; row++)
      for (let i = -1; i < 4; i++) {
        const x = i * 176 + (row % 3) * 58
        pen.fillStyle = tones[(row * 7 + i * 3 + 7) % tones.length]
        pen.fillRect(x, row * 50, 175, 49)
        pen.strokeStyle = 'rgba(80, 45, 20, 0.18)'
        for (let g = 0; g < 4; g++) {
          pen.beginPath()
          pen.moveTo(x, row * 50 + 8 + g * 11)
          pen.bezierCurveTo(x + 50, row * 50 + 4 + g * 12, x + 110, row * 50 + 14 + g * 10, x + 175, row * 50 + 8 + g * 11)
          pen.stroke()
        }
      }
    pen.filter = 'blur(14px)'
    pen.fillStyle = 'rgba(40, 22, 10, 0.6)'
    pen.fillRect(248, 0, 264, 318)
    pen.fillRect(28, 130, 130, 110)
    pen.fillRect(0, 0, 528, 26)
    pen.filter = 'none'
    glow(pen, 264, 420, 260, 'rgba(255, 220, 160, 0.28)')
  })
