// The resort grounds: buildings' outsides, reception, restaurant, pool, roads, gardens and lamps. None of it moves.

import { type BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, type Material, Matrix4, Mesh, PlaneGeometry, Quaternion, ShapeGeometry, Vector3 } from 'three'
import { chance } from './clock.ts'
import {
  ball, block, bushLeaves, chairGeometry, flowerGeometry, gardenGlow, gardenLamp, hillGeometry, lounger, merge, palmLeaves, palmTrunk, poolShape, rod, shelfGeometry, soft, streetGlow, streetLamp,
  tableGeometry, treeLeaves, treeTrunk, umbrella, waitingSofa,
} from './models.ts'
import { bays, base, gallery, gate, inside, office, type Point, pool, promenade, reception, restaurant, rise, road, setback, type Site, sofas, store } from './site.ts'

export type Materials = Record<'matte' | 'leaf' | 'frond' | 'flower' | 'grass' | 'paving' | 'asphalt' | 'deck' | 'glow' | 'glass', Material>
export type Rect = [x0: number, x1: number, z0: number, z1: number]

const at = (x: number, y: number, z: number, turn = 0, size = 1) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(size, size, size))

/** Flat ground with its picture laid evenly, however large it is. */
function flat(rects: Rect[], y: number, tile: number) {
  return merge(
    rects.map(([x0, x1, z0, z1]) => {
      const g = new PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2)
      return laid(g, tile)
    }),
  )
}
function laid(g: BufferGeometry, tile: number) {
  const p = g.getAttribute('position')
  g.setAttribute('uv', new Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) / tile, p.getZ(i) / tile]).flat(), 2))
  return g
}
/** Light that is always on after dark, for things that do not belong to a room. */
const lit = (g: BufferGeometry, amount: number) => {
  g.setAttribute('lit', new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(amount), 1))
  return g
}

export function createLand(site: Site, m: Materials) {
  const group = new Group()
  const add = (g: BufferGeometry, material: Material, cast = false, receive = true) => {
    const mesh = new Mesh(g, material)
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    group.add(mesh)
    return mesh
  }
  const many = (g: BufferGeometry, material: Material, places: Matrix4[], cast = true) => {
    const mesh = new InstancedMesh(g, material, places.length)
    places.forEach((p, i) => mesh.setMatrixAt(i, p))
    mesh.castShadow = cast
    mesh.receiveShadow = false
    group.add(mesh)
    return mesh
  }
  const { x0, x1, back } = site
  const solid: BufferGeometry[] = []
  const bright: BufferGeometry[] = []
  const glows: BufferGeometry[] = []
  const glass: BufferGeometry[] = []
  /** Pools of lamplight on the ground: where, and how wide. */
  const pools: { at: Point; size: number }[] = []

  // ---------- Ground ----------
  add(laid(new PlaneGeometry(620, 460).rotateX(-Math.PI / 2).translate(0, -0.04, -20), 7), m.grass)
  add(
    flat(
      [
        [-300, 300, road - 4.2, road + 4.2], [gate.x - 4, gate.x + 4, 34, road - 4], [-14, gate.x + 4, 28.8, 33], [-14, -8.5, 28.8, 39], [-38, 40, 34.8, 39.2], [-37.5, -11.8, 39, 46], [13.2, 39.5, 39, 46],
      ],
      0.02, 6,
    ),
    m.asphalt,
  )
  add(
    flat(
      [
        [x0 + 6, x1 - 6, promenade - 1.7, promenade + 1.7], [2.2, 5.8, promenade, reception.z - 4], [restaurant.x + 3.6, restaurant.x + 6.4, promenade, restaurant.z - 4], [pool.x - 13, pool.x + 13, pool.z - 8.2, pool.z + 8.2],
        [office.x - 1.2, office.x + 1.2, office.z + office.deep / 2, 26.8], [store.x - 1.2, store.x + 1.2, store.z + store.deep / 2, 26.8], [-4.5, 4.5, 24, 28.8], [-38, 40, 26.6, 28.8], [-300, 300, road - 6.2, road - 4.2],
        ...site.houses.map((h): Rect => [h.x0 - 2.8, h.x1 + 0.6, inside / 2 + gallery, promenade]),
        ...site.spots.filter((s) => s.cottage).map((s): Rect => [s.x + 0.8, s.x + 2.3, s.z + inside / 2 + gallery, s.floor ? s.z + inside / 2 + 2.8 : promenade]),
        ...site.spots.filter((s) => s.cottage && s.floor).flatMap((s): Rect[] => [[s.x - 5.5, s.x + 2.3, s.z + inside / 2 + 1.2, s.z + inside / 2 + 2.8], [s.x - 5.5, s.x - 4, s.z + inside / 2 + 1.2, promenade]]),
      ],
      0.035, 3.2,
    ),
    m.paving,
  )
  // White lines
  const lines: Rect[] = []
  for (let x = -150; x < 150; x += 7) lines.push([x, x + 3, road - 0.08, road + 0.08])
  for (const [i, [x]] of bays.entries()) {
    lines.push([x - 1.55, x - 1.45, 40.4, 45.6])
    if (i === 7 || i === 8) lines.push([x + 1.45, x + 1.55, 40.4, 45.6])
  }
  solid.push(...lines.map(([a, b, c, d]) => block([b - a, 0.01, d - c], [(a + b) / 2, 0.035, (c + d) / 2], '#eceae4')))

  // ---------- The outside of the buildings ----------
  const stone = '#ddd3c4'
  for (const h of site.houses) {
    h.floors.forEach((f, floor) => {
      const y = base + floor * rise
      const z = -floor * setback
      const wide = f.to - f.from
      // What the floor stands on
      if (floor) solid.push(block([wide, y - 0.3, setback], [(f.from + f.to) / 2, (y - 0.3) / 2, z + gallery / 2], stone))
      for (const x of [f.from, f.to]) solid.push(block([0.22, rise - 0.4, inside], [x, y + (rise - 0.5) / 2 - 0.1, z], '#f4efe6'), block([0.24, 0.5, inside + gallery], [x, y - 0.2, z + gallery / 2], '#9b7a59'))
      for (const x of f.gaps) solid.push(block([4.6, rise - 0.4, inside], [x, y + (rise - 0.5) / 2, z], '#c9bba6'), block([1.4, 2, 0.05], [x, y + 1.2, z + inside / 2 + 0.02], '#5e7687'))
      // The back, with its windows
      solid.push(block([wide, y + 2.75, 0.2], [(f.from + f.to) / 2, (y + 2.75) / 2, z - inside / 2 - 0.1], '#e6ddcf'))
      for (let level = 0; level <= floor; level++)
        for (let x = f.from + 2.4; x < f.to; x += 4.7) glass.push(new PlaneGeometry(1.5, 1.5).rotateY(Math.PI).translate(x, base + level * rise + 1.6, z - inside / 2 - 0.22))
    })
    // Stairs up the side, with a landing at every floor
    const x = h.x0 - 1.6
    const tone = '#cfc4b2'
    for (let floor = 0; floor < h.floors.length; floor++) {
      const [y, z] = [base + floor * rise, -floor * setback + inside / 2 + 0.75]
      solid.push(block([2.2, y + 0.02, 1.9], [x, y / 2, z], tone), block([1.7, 0.3, 1.5], [x + 1.4, y - 0.14, z], tone))
      if (floor === h.floors.length - 1) continue
      for (let i = 0; i < 14; i++) {
        const top = y + ((i + 1) / 15) * rise
        const at_ = z - 0.95 - ((i + 0.5) / 14) * (setback - 1.9)
        solid.push(block([2, top, (setback - 1.9) / 14 + 0.01], [x, top / 2, at_], i % 2 ? '#d6ccbb' : '#c7bca9'))
      }
      const rail = Math.hypot(rise, setback - 1.9)
      const slope = Math.atan2(rise, setback - 1.9)
      const bar = block([0.07, 0.07, rail], [0, 0, 0], '#5b4636').rotateX(slope).translate(x - 1, y + rise / 2 + 1, z - setback / 2)
      solid.push(bar)
    }
    pools.push({ at: [x, 0, promenade - 2], size: 6 })
    // Name of the building, on a low wall in front
    solid.push(soft([9, 1.15, 0.3], [(h.x0 + h.x1) / 2, 0.6, promenade - 2.7], '#4b3a2d', 0.05))
  }
  for (const s of site.spots.filter((c) => c.cottage)) {
    solid.push(block([5.5, 0.16, inside + gallery + 0.8], [s.x, 0.02, s.z + gallery / 2], '#b8ab98'))
    for (const side of [-1, 1]) {
      solid.push(block([0.2, 2.75, inside], [s.x + side * 2.4, s.y + 1.37, s.z], '#f1ebe0'))
      // Half a roof, so the room can still be seen
      solid.push(block([1.25, 0.12, inside + 0.7], [0, 0, 0], '#8a4f38').rotateZ(side * 0.5).translate(s.x + side * 2.85, s.y + 2.7, s.z))
    }
    solid.push(block([4.9, 2.75, 0.16], [s.x, s.y + 1.37, s.z - inside / 2 - 0.08], '#e8dfd1'), block([5.9, 0.12, 1.1], [0, 0, 0], '#8a4f38').rotateX(-0.42).translate(s.x, s.y + 2.86, s.z - inside / 2 - 0.35))
    pools.push({ at: [s.x + 1.5, 0, s.z + inside / 2 + 2.6], size: 4.5 })
  }

  // ---------- Reception ----------
  {
    const { x, z, wide, deep } = reception
    const [w, d] = [wide / 2, deep / 2]
    solid.push(block([wide + 0.8, 0.12, deep + 0.8], [x, 0.03, z], '#b3a795'))
    const inner = [
      block([wide - 0.2, 0.02, deep - 0.2], [x, 0.1, z], '#d9cfc0'),
      ...Array.from({ length: 9 }, (_, i) => block([0.03, 0.022, deep - 0.2], [x - 8 + i * 2, 0.101, z], '#c3b7a5')),
      // Back wall with the door to the rooms
      block([w + 2.9, 3.1, 0.22], [x - (w - 2.9) / 2, 1.6, z - d], '#f1ebe0'), block([w - 5.1, 3.1, 0.22], [x + (w + 5.1) / 2, 1.6, z - d], '#f1ebe0'), block([2.2, 0.7, 0.22], [x + 4, 2.8, z - d], '#f1ebe0'),
      block([8.4, 2.6, 0.08], [x - 5, 1.6, z - d + 0.16], '#8b6242'),
      ...Array.from({ length: 13 }, (_, i) => block([0.09, 2.6, 0.05], [x - 9 + i * 0.67, 1.6, z - d + 0.22], '#74502f')),
      block([0.22, 3.1, deep], [x - w, 1.6, z], '#ece5d9'), block([0.22, 1.1, deep], [x + w, 0.6, z], '#ece5d9'),
      block([w - 2.2, 0.55, 0.2], [x - w / 2 - 1.1, 0.33, z + d], '#d9cfc0'), block([w - 2.2, 0.55, 0.2], [x + w / 2 + 1.1, 0.33, z + d], '#d9cfc0'),
      ...[-2.3, 2.3].map((k) => block([0.34, 3.2, 0.34], [x + k, 1.65, z + d], '#74502f')),
      // Desk
      soft([7.2, 1.02, 0.7], [x - 5, 0.62, z - 2.05], '#5b4030', 0.05), soft([7.5, 0.07, 0.95], [x - 5, 1.16, z - 2], '#efe9de', 0.02), block([7, 0.1, 0.03], [x - 5, 0.5, z - 1.68], '#c9a25a'),
      ...[-1.6, 1.7].flatMap((k) => [soft([0.56, 0.36, 0.04], [x - 5 + k, 1.45, z - 2.12], '#1d2024', 0.015), block([0.05, 0.12, 0.05], [x - 5 + k, 1.24, z - 2.12], '#2c3035')]),
      ball([0.09, 0.06, 0.09], [x - 3, 1.24, z - 1.85], '#d6ad4e', 10, 6),
      // Waiting corner
      ...sofas.map((s) => waitingSofa().rotateY(s.turn).translate(s.x, 0.1, s.z)), soft([1.5, 0.08, 0.7], [x + 7.2, 0.45, z + 2.45], '#a9794e', 0.03), block([1.1, 0.36, 0.4], [x + 7.2, 0.25, z + 2.45], '#6b4a33'), soft([4.4, 0.02, 3.6], [x + 7.2, 0.115, z + 2.45], '#8fa1b0', 0.008),
      ...[[-9.1, 4.2], [9.2, -3.9], [2.2, -4.1], [-0.4, -4.1]].map(([k, j]) => rod(0.26, 0.2, 0.5, [x + k, 0.36, z + j], '#f3efe7')),
      // Canopy over the car stop
    ]
    bright.push(lit(merge(inner), 0.75))
    solid.push(...[-3.4, 3.4].map((k) => rod(0.13, 0.13, 3.2, [x + k, 1.6, z + d + 3.4], '#74502f')), block([7.6, 0.18, 0.3], [x, 3.25, z + d + 3.4], '#74502f'), ...[-3.4, 3.4].map((k) => block([0.2, 0.18, 3.6], [x + k, 3.25, z + d + 1.7], '#74502f')), ...Array.from({ length: 8 }, (_, i) => block([7.4, 0.06, 0.12], [x, 3.38, z + d + 0.3 + i * 0.42], '#8b6242')))
    for (const k of [-8, -5, -2, 5, 8]) pools.push({ at: [x + k, 0.1, z - 1], size: 5 })
    pools.push({ at: [x, 0, z + d + 2.5], size: 7 })
  }

  // ---------- Inventory room, between the reception and the restaurant ----------
  {
    const { x, z, wide, deep } = store
    const [w, d] = [wide / 2, deep / 2]
    solid.push(block([wide + 0.5, 0.12, deep + 0.5], [x, 0.03, z], '#b3a795'))
    bright.push(
      lit(
        merge([
          block([wide - 0.2, 0.02, deep - 0.2], [x, 0.1, z], '#cfd3d4'),
          block([wide, 2.7, 0.2], [x, 1.4, z - d], '#f1ebe0'), block([0.2, 2.7, deep], [x - w, 1.4, z], '#ece5d9'), block([0.2, 2.7, deep], [x + w, 1.4, z], '#ece5d9'),
          block([w - 0.9, 0.7, 0.2], [x - w / 2 - 0.45, 0.4, z + d], '#d9cfc0'), block([w - 0.9, 0.7, 0.2], [x + w / 2 + 0.45, 0.4, z + d], '#d9cfc0'),
          ...[-0.95, 0.95].map((k) => block([0.12, 2.3, 0.22], [x + k, 1.2, z + d], '#74502f')), block([2.02, 0.14, 0.22], [x, 2.36, z + d], '#74502f'),
          shelfGeometry(5.6, 1).translate(x, 0.1, z - d + 0.45), shelfGeometry(4.6, 2).rotateY(Math.PI / 2).translate(x - w + 0.45, 0.1, z + 0.1), shelfGeometry(4.6, 4).rotateY(-Math.PI / 2).translate(x + w - 0.45, 0.1, z + 0.1),
          // A counter with the stock book, and boxes just come in
          soft([1.7, 0.85, 0.6], [x + 0.6, 0.53, z + 0.2], '#8a5f3d', 0.03), soft([1.8, 0.05, 0.7], [x + 0.6, 0.98, z + 0.2], '#efe9de', 0.02), soft([0.34, 0.03, 0.26], [x + 0.4, 1.02, z + 0.2], '#2f5d8c', 0.01),
          block([0.6, 0.45, 0.5], [x - 1.7, 0.33, z + 3], '#c99b63'), block([0.5, 0.4, 0.45], [x - 1.1, 0.31, z + 3.2], '#b98a5c'), block([0.45, 0.35, 0.4], [x - 1.65, 0.73, z + 3], '#d8b27c'),
        ]),
        0.7,
      ),
    )
    pools.push({ at: [x, 0.12, z + 1.6], size: 5 })
  }

  // ---------- The owner's room, on the other side of the reception ----------
  {
    const { x, z, wide, deep } = office
    const [w, d] = [wide / 2, deep / 2]
    solid.push(block([wide + 0.5, 0.12, deep + 0.5], [x, 0.03, z], '#b3a795'))
    bright.push(
      lit(
        merge([
          block([wide - 0.2, 0.02, deep - 0.2], [x, 0.1, z], '#a9794e'), soft([4.4, 0.02, 4.6], [x, 0.115, z - 0.4], '#8a2f3b', 0.008), soft([4, 0.022, 4.2], [x, 0.117, z - 0.4], '#a8505a', 0.008),
          block([wide, 3.1, 0.2], [x, 1.6, z - d], '#6b4a33'), block([0.2, 2.7, deep], [x - w, 1.4, z], '#ece5d9'), block([0.2, 1.1, deep], [x + w, 0.6, z], '#ece5d9'),
          block([w - 0.9, 0.7, 0.2], [x - w / 2 - 0.45, 0.4, z + d], '#d9cfc0'), block([w - 0.9, 0.7, 0.2], [x + w / 2 + 0.45, 0.4, z + d], '#d9cfc0'),
          ...[-0.95, 0.95].map((k) => block([0.12, 2.3, 0.22], [x + k, 1.2, z + d], '#74502f')), block([2.02, 0.14, 0.22], [x, 2.36, z + d], '#74502f'),
          // Desk with a computer, the owner's chair, and two for visitors
          soft([2.6, 0.78, 0.9], [x, 0.49, z - 0.7], '#4b3223', 0.04), soft([2.8, 0.06, 1.1], [x, 0.91, z - 0.7], '#6b4a33', 0.02), soft([0.6, 0.38, 0.04], [x + 0.75, 1.2, z - 0.6], '#1d2024', 0.015), block([0.06, 0.12, 0.06], [x + 0.75, 0.98, z - 0.6], '#2c3035'), soft([0.4, 0.02, 0.3], [x - 0.5, 0.95, z - 0.65], '#ffffff', 0.008),
          soft([0.75, 0.14, 0.7], [x, 0.5, z - 1.9], '#22262c', 0.05), soft([0.75, 0.9, 0.14], [x, 0.98, z - 2.25], '#22262c', 0.06), rod(0.05, 0.05, 0.36, [x, 0.28, z - 1.9], '#6d7780'), rod(0.3, 0.32, 0.05, [x, 0.13, z - 1.9], '#6d7780'),
          ...[-0.75, 0.75].flatMap((k) => [soft([0.62, 0.12, 0.6], [x + k, 0.5, z + 0.95], '#35506b', 0.04), soft([0.62, 0.6, 0.1], [x + k, 0.85, z + 1.22], '#35506b', 0.04), ...[-0.24, 0.24].flatMap((a) => [-0.22, 0.22].map((b) => block([0.05, 0.36, 0.05], [x + k + a, 0.28, z + 0.95 + b], '#3a2c22')))]),
          rod(0.24, 0.19, 0.46, [x - w + 0.55, 0.34, z + d - 0.6], '#f3efe7'),
        ]),
        0.7,
      ),
    )
    pools.push({ at: [x, 0.12, z], size: 5 })
  }

  // ---------- Restaurant ----------
  {
    const { x, z, wide, deep } = restaurant
    const [w, d] = [wide / 2, deep / 2]
    solid.push(block([wide + 0.6, 0.12, deep + 0.6], [x, 0.03, z], '#9d8a72'))
    const deck = add(flat([[x - w, x + w, z - d, z + d]], 0.105, 2.4), m.deck)
    lit(deck.geometry, 0.55)
    const places: Matrix4[] = []
    const seats: Matrix4[] = []
    for (const [k, j] of [[-4.6, -1.6], [-1.2, -1.6], [2.2, -1.6], [-4.6, 2.6], [-1.2, 2.6], [2.2, 2.6]]) {
      places.push(at(x + k, 0.1, z + j))
      seats.push(at(x + k - 0.85, 0.1, z + j, Math.PI / 2), at(x + k + 0.85, 0.1, z + j, -Math.PI / 2))
    }
    bright.push(lit(merge([...places.map((p) => tableGeometry().applyMatrix4(p)), ...seats.map((p) => chairGeometry().applyMatrix4(p))]), 0.7))
    bright.push(
      lit(
        merge([
          block([wide, 2.9, 0.2], [x, 1.5, z - d], '#ede5d8'), block([0.2, 2.9, 5], [x + w, 1.5, z - 3], '#ede5d8'), block([5.6, 1.6, 0.06], [x - 3.6, 1.8, z - d + 0.14], '#3d5a52'),
          soft([4, 1.05, 0.7], [x + 5.9, 0.62, z - 2.6], '#74502f', 0.04), soft([4.2, 0.07, 0.9], [x + 5.9, 1.17, z - 2.6], '#ebe5da', 0.02), block([3.6, 0.95, 0.65], [x + 6, 0.55, z - 4.9], '#aeb5bb'), block([3.4, 0.7, 0.35], [x + 6, 2.2, z - 5.1], '#8b6242'),
          ...[0, 1, 2, 3].map((i) => rod(0.13, 0.13, 0.16, [x + 4.9 + i * 0.7, 1.12, z - 4.9], i % 2 ? '#c9562f' : '#3f4449')),
        ]),
        0.65,
      ),
    )
    // Pergola: posts and beams only, so the tables can be seen
    for (const k of [-w, -w / 3, w / 3, w]) solid.push(rod(0.09, 0.09, 3, [x + k, 1.6, z + d], '#74502f'), rod(0.09, 0.09, 3, [x + k, 1.6, z - d + 0.3], '#74502f'), block([0.12, 0.16, deep], [x + k, 3.12, z], '#74502f'))
    solid.push(block([wide, 0.16, 0.12], [x, 3.12, z + d], '#74502f'))
    for (let i = 0; i < 22; i++) for (const k of [-w, w / 3]) glows.push(ball([0.05, 0.05, 0.05], [x + k + i * ((2 * wide) / 3 / 22), 2.98 - Math.sin((i / 22) * Math.PI * 3) ** 2 * 0.25, z + d], '#ffdf9a', 5, 4))
    for (const k of [-4.6, -1.2, 2.2, 6]) pools.push({ at: [x + k, 0.12, z + 0.4], size: 6 })
  }

  // ---------- Pool ----------
  {
    const { x, z, wide, deep } = pool
    const hole = poolShape(wide, deep, 0.7)
    hole.holes.push(poolShape(wide, deep))
    add(laid(new ShapeGeometry(hole, 10).rotateX(-Math.PI / 2).translate(x, 0.12, z), 2.6), m.deck)
    const beds = Array.from({ length: 5 }, (_, i) => at(x - 7 + i * 3.5, 0.03, z - deep / 2 - 2))
    many(lounger(), m.matte, [...beds, ...Array.from({ length: 4 }, (_, i) => at(x - 5.5 + i * 3.6, 0.03, z + deep / 2 + 2, Math.PI))])
    many(umbrella(), m.matte, [-5.2, 1.8, 7].map((k) => at(x + k, 0.03, z - deep / 2 - 2.2)))
    for (const k of [-wide / 2 + 1, 0, wide / 2 - 1]) pools.push({ at: [x + k, 0.1, z - deep / 2 - 1.4], size: 5 }, { at: [x + k, 0.1, z + deep / 2 + 1.4], size: 5 })
  }

  // ---------- Gate and boundary ----------
  for (const k of [-5, 5]) solid.push(soft([1.1, 3.2, 1.1], [gate.x + k, 1.6, gate.z], '#d6c9b6', 0.05), soft([1.35, 0.2, 1.35], [gate.x + k, 3.3, gate.z], '#74502f', 0.03))
  solid.push(soft([11.4, 0.4, 0.4], [gate.x, 3.6, gate.z], '#4b3a2d', 0.05), soft([1.9, 2.3, 1.7], [gate.x + 7.2, 1.15, gate.z - 1], '#efe8dc', 0.05), soft([2.4, 0.16, 2.2], [gate.x + 7.2, 2.4, gate.z - 1], '#8a4f38', 0.04))
  glass.push(new PlaneGeometry(1.2, 0.9).translate(gate.x + 7.2, 1.5, gate.z - 0.12))
  for (const [a, b] of [[x0, gate.x - 5.5], [gate.x + 5.5, x1]]) solid.push(block([b - a, 0.95, 0.24], [(a + b) / 2, 0.45, gate.z], '#e4dacb'), block([b - a, 0.08, 0.36], [(a + b) / 2, 0.96, gate.z], '#a98f73'))
  pools.push({ at: [gate.x, 0, gate.z + 1], size: 9 })

  // ---------- Trees, hedges and flowers ----------
  const keep: Rect[] = [
    [-300, 300, road - 7.5, road + 6.5], [gate.x - 6.5, gate.x + 10, 33, road], [-40, 42, 25.8, 47.5], [reception.x - 12, reception.x + 12, 12.5, 28], [restaurant.x - 10.5, restaurant.x + 10.5, 12.5, 28], [store.x - 4, store.x + 4, 12.5, 28], [office.x - 4, office.x + 4, 12.5, 28], [pool.x - 14, pool.x + 14, 11, 29.5], [x0, x1, promenade - 2.6, promenade + 2.6],
    ...site.houses.map((h): Rect => [h.x0 - 4.5, h.x1 + 2, -h.floors.length * setback - 1, promenade]),
    ...site.spots.filter((s) => s.cottage).map((s): Rect => [s.x - 6, s.x + 3.8, s.z - 4.5, s.z + 6.4]),
    ...site.spots.filter((s) => s.cottage && !s.floor).map((s): Rect => [s.x - 6, s.x + 3.8, s.z, promenade]),
  ]
  const free = (x: number, z: number, r: number) => keep.every(([a, b, c, d]) => x < a - r || x > b + r || z < c - r || z > d + r)
  const trees: Matrix4[][] = [[], []]
  const palms: Matrix4[] = []
  const taken: [number, number][] = []
  const spaced = (x: number, z: number, r: number) => taken.every(([a, b]) => Math.hypot(a - x, b - z) > r) && taken.push([x, z])
  for (let i = 0; i < 900 && trees[0].length + trees[1].length < 130; i++) {
    const [x, z] = [x0 - 26 + chance(i, 41) * (x1 - x0 + 52), back - 30 + chance(i, 42) * (road + 38 - back)]
    // Low in front, so nothing hides the rooms
    if (free(x, z, 1.4) && spaced(x, z, 4.6)) trees[i % 2].push(at(x, 0, z, chance(i, 43) * 6.3, (z > road ? 0.7 : z > 10 ? 0.8 : 1.05) + chance(i, 44) * 0.35))
  }
  for (const [x, z] of [[pool.x - 12, 13], [pool.x + 12, 13], [pool.x + 12, 27.5], [pool.x - 12, 27.5], [gate.x - 6.4, 49.6], [gate.x + 11, 49.6], [restaurant.x - 9.6, 27], [-3.4, 34], [-6, 34.2]])
    palms.push(at(x, 0, z, chance(Math.round(x * 7), 45) * 6.3, 0.82 + chance(Math.round(x * 3), 46) * 0.3))
  many(treeTrunk(), m.matte, [...trees[0], ...trees[1]])
  many(treeLeaves(3), m.leaf, trees[0])
  many(treeLeaves(9), m.leaf, trees[1])
  many(palmTrunk(), m.matte, palms)
  many(palmLeaves(), m.frond, palms)

  const bushes: Matrix4[] = []
  const flowers: Matrix4[] = []
  const row = (from: number, to: number, z: number, step: number, list: Matrix4[], size = 1) => {
    for (let x = from; x <= to; x += step) list.push(at(x, 0, z + (chance(Math.round(x * 10), Math.round(z), 47) - 0.5) * 0.3, x, size * (0.85 + chance(Math.round(x * 9), 48) * 0.35)))
  }
  row(x0 + 1, gate.x - 7, gate.z - 1.2, 1.05, bushes, 1.1)
  row(gate.x + 10, x1 - 1, gate.z - 1.2, 1.05, bushes, 1.1)
  row(-38, -12, 47.2, 1.1, bushes)
  row(14, 40, 47.2, 1.1, bushes)
  for (const h of site.houses) {
    row(h.x0 + 1, h.x1 - 1, inside / 2 + gallery + 0.75, 0.85, flowers, 0.8)
    row((h.x0 + h.x1) / 2 - 4.6, (h.x0 + h.x1) / 2 + 4.6, promenade - 2.3, 0.7, flowers, 0.7)
  }
  row(-11, 1.4, 13.4, 0.8, flowers)
  row(6.6, 11.4, 13.4, 0.8, flowers)
  row(-11.4, -5.2, 26.1, 0.8, flowers)
  row(5.2, 11.4, 26.1, 0.8, flowers)
  row(restaurant.x - 8, restaurant.x + 8, 26.2, 0.8, flowers)
  for (let k = 0; k < 4; k++) row(-7.4 + k * 0.4, 2.4 - k * 0.4, 33.55 + k * 0.38, 0.75, flowers, 0.9)
  row(-11, 11, 12.3, 1, bushes, 0.8)
  for (const s of site.spots.filter((c) => c.cottage)) {
    row(s.x - 2.2, s.x + 0.4, s.z + inside / 2 + gallery + 0.6, 0.75, flowers, 0.8)
    row(s.x - 2.4, s.x + 2.4, s.z - inside / 2 - 1.2, 1, bushes)
  }
  for (const [k, j] of [[-9.1, 4.2], [9.2, -3.9], [2.2, -4.1], [-0.4, -4.1]]) bushes.push(at(reception.x + k, 0.55, reception.z + j, 0, 0.8))
  many(bushLeaves(), m.leaf, bushes)
  const beds = many(flowerGeometry(), m.flower, flowers, false)
  const hues = ['#ff5d6c', '#ffb02e', '#ffffff', '#d86ad0', '#ff8a4c']
  flowers.forEach((_, i) => beds.setColorAt(i, colourOf(hues[Math.floor(i / 7) % hues.length])))

  // ---------- Lamps ----------
  const street: Matrix4[] = []
  for (let x = x0 + 8; x < x1; x += 15) {
    street.push(at(x, 0, promenade + 2.2, Math.PI / 2))
    pools.push({ at: [x, 0.04, promenade + 1.2], size: 8 })
  }
  for (const [x, z, t] of [[-39, 40, 0], [-25, 47.6, Math.PI / 2], [27, 47.6, Math.PI / 2], [-14.6, 30, 0], [gate.x + 4.8, 40, Math.PI], [gate.x - 4.8, 46, 0], [41, 40, Math.PI], [-42, 24, 0], [43, 24, Math.PI]]) {
    street.push(at(x, 0, z, t))
    pools.push({ at: [x + Math.cos(t) * 0.8, 0.04, z - Math.sin(t) * 0.8], size: 9 })
  }
  for (let x = -140; x < 150; x += 24) {
    street.push(at(x, 0, road + 5, Math.PI / 2, 1.3))
    pools.push({ at: [x, 0.04, road + 3], size: 12 })
  }
  many(streetLamp(), m.matte, street)
  many(streetGlow(), m.glow, street, false)
  const small: Matrix4[] = []
  for (let x = x0 + 4; x < x1; x += 5) small.push(at(x, 0, promenade - 2.1))
  for (let x = -36; x < 40; x += 6) if (Math.abs(x) > 5) small.push(at(x, 0, 26.2))
  for (const k of [-8, -4, 0, 4, 8]) small.push(at(pool.x + k, 0, pool.z + 7.6), at(pool.x + k, 0, pool.z - 7.7))
  many(gardenLamp(), m.matte, small, false)
  many(gardenGlow(), m.glow, small, false)
  for (const g of small) pools.push({ at: [g.elements[12], 0.045, g.elements[14]], size: 2.6 })

  // Hills all round, far off
  add(merge(Array.from({ length: 15 }, (_, i) => hillGeometry(60 + chance(i, 51) * 40, i).translate(Math.cos((i / 15) * 6.283) * 285, -3, Math.sin((i / 15) * 6.283) * 225 - 20))), m.matte, false, false)
  add(merge(solid), m.matte, true)
  add(merge(bright), m.matte, true)
  add(merge(glows), m.glow, false, false)
  if (glass.length) add(merge(glass), m.glass, false, false)

  return {
    group,
    pools,
    /** What someone walking about cannot go through. */
    walls: [
      ...site.houses.map((h): Rect => [h.x0 - 3, h.x1 + 0.4, -h.floors.length * setback, inside / 2 + gallery]),
      ...site.spots.filter((s) => s.cottage).map((s): Rect => [s.x - 2.7, s.x + 2.7, s.z - 3, s.z + 4.4]),
      [reception.x - 10.3, reception.x + 2.8, 14.7, 15.3], [reception.x - 10.3, reception.x - 9.7, 15, 25], [reception.x + 9.7, reception.x + 10.3, 15, 25], [-8.8, -1.2, 17.4, 18.5],
      [pool.x - 10.5, pool.x + 10.5, pool.z - 5.5, pool.z + 5.5], [restaurant.x - 8.5, restaurant.x + 8.5, 14.2, 14.8],
      ...[store.x, office.x].map((x): Rect => [x - 3.3, x + 3.3, 15.2, 15.7]), [office.x - 3.3, office.x - 3, 15.2, 23.8], [office.x + 3, office.x + 3.3, 15.2, 23.8], [office.x - 1.4, office.x + 1.4, 18.3, 19.5],
      [store.x - 3.3, store.x + 3.3, 15.2, 15.9], [store.x - 3.3, store.x - 2.4, 15.2, 23.8], [store.x + 2.4, store.x + 3.3, 15.2, 23.8],
    ] as Rect[],
    stop: () =>
      group.traverse((o) => {
        if (o instanceof InstancedMesh) o.dispose()
        if (o instanceof Mesh) o.geometry.dispose()
      }),
  }
}
const colourOf = (hex: string) => new Color(hex)
