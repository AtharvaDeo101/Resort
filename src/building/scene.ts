// The 3D building. It knows nothing about bookings: it is told where the rooms are and what colour each one is.
// Nothing is drawn while nothing moves, so it costs an office computer almost nothing when it is only looked at.

import {
  AmbientLight,
  Box3,
  BoxGeometry,
  BufferGeometry,
  type CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Block as Building } from '../types.ts'
import { block, canvas, deep, facade, glowGeometry, roomGeometry, runnerGeometry, slab, storey, tall, wallTexture, wide, woodTexture } from './model.ts'

export type Badge = { colour: string; ink: string; word: string; icon: CanvasImageSource }
export type Aim = { block?: string; floor?: number; room?: string }

type Events = {
  /** The room under the pointer, and where the pointer is inside the view. */
  onHover: (room: string | undefined, x: number, y: number) => void
  onPick: (room: string) => void
  onFloor: (block: string, floor: number) => void
  /** The graphics card gave up. */
  onLost: () => void
}

type Spot = { id: string; block: string; floor: number; x: number; y: number }
type Plate = { block: string; floor: number; name: string; x: number; y: number; width: number }

const sky = '#eef1f5'
const accent = '#0f62fe'
const front = deep / 2
const font = '"Segoe UI", system-ui, sans-serif'
const badge = { width: 440, height: 156, across: 8 }
const badgeSize = { width: wide - 0.3, height: 1.45 }

const placedAt = (x: number, y: number, z = 0) => new Matrix4().makeTranslation(x, y, z)

/** Many flat pictures from one sheet, as a single mesh. */
function pictures(sheet: CanvasTexture, cells: { x: number; y: number; z: number; width: number; height: number; from: [number, number, number, number] }[]) {
  const [at, uv, index]: number[][] = [[], [], []]
  cells.forEach(({ x, y, z, width, height, from: [u0, v0, u1, v1] }, i) => {
    at.push(x - width / 2, y - height / 2, z, x + width / 2, y - height / 2, z, x + width / 2, y + height / 2, z, x - width / 2, y + height / 2, z)
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  const shape = new BufferGeometry()
  shape.setAttribute('position', new Float32BufferAttribute(at, 3))
  shape.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  shape.setIndex(index)
  return new Mesh(shape, new MeshBasicMaterial({ map: sheet, toneMapped: false, transparent: true }))
}

/** A cottage's pitched roof. */
function pitchedRoof() {
  const side = wide / 2 + 0.6
  const shape = new Shape().moveTo(-side, 0).lineTo(0, 1.5).lineTo(side, 0).lineTo(side, 0.18).lineTo(0, 1.72).lineTo(-side, 0.18)
  const gable = new Shape().moveTo(-wide / 2, 0).lineTo(wide / 2, 0).lineTo(0, 1.35)
  const solid = (s: Shape, depth: number, colour: string) => {
    const g = new ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, tall, -depth / 2)
    g.deleteAttribute('uv')
    const { r, g: green, b } = new Color(colour)
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [r, green, b]).flat(), 3))
    return g
  }
  return mergeGeometries([solid(shape, deep + 0.9, '#7a4a36'), solid(gable, deep - 0.3, '#e2d8ca')])
}

export function createScene(host: HTMLElement, events: Events) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = NeutralToneMapping
  renderer.shadowMap.enabled = true
  // Nothing that throws a shadow ever moves
  renderer.shadowMap.autoUpdate = false
  let sharpness = Math.min(devicePixelRatio, 2)
  renderer.setPixelRatio(sharpness)
  const view = renderer.domElement
  view.style.display = 'block'
  view.setAttribute('aria-hidden', 'true')
  host.append(view)

  const scene = new Scene()
  scene.background = new Color(sky)
  const light = new PMREMGenerator(renderer)
  const surroundings = new RoomEnvironment()
  scene.environment = light.fromScene(surroundings, 0.04).texture
  scene.environmentIntensity = 0.45
  surroundings.dispose()
  light.dispose()
  scene.add(new HemisphereLight('#ffffff', '#bfb4a6', 0.75), new AmbientLight('#ffe3bd', 0.35))
  const sun = new DirectionalLight('#fff2dd', 1.7)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.04
  scene.add(sun, sun.target)

  const camera = new PerspectiveCamera(20, 1, 1, 2000)
  const controls = new OrbitControls(camera, view)
  controls.enableDamping = true
  controls.dampingFactor = 0.09
  controls.zoomToCursor = true
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.minPolarAngle = Math.PI / 5
  // The back is a plain wall, so it cannot be turned right round
  controls.minAzimuthAngle = -0.65
  controls.maxAzimuthAngle = 0.65

  // Shared by every room
  const shapes = { room: roomGeometry(), glow: glowGeometry(), runner: runnerGeometry(), wall: new PlaneGeometry(wide, tall).translate(0, tall / 2, -front + 0.05), wood: new PlaneGeometry(wide, deep).rotateX(-Math.PI / 2), pick: new BoxGeometry(wide, storey, deep).translate(0, storey / 2 - slab, 0), veil: new PlaneGeometry(wide, storey).translate(0, storey / 2 - slab, front + 0.09), roof: pitchedRoof() }
  const textures = { wall: wallTexture(), wood: woodTexture() }
  const looks = {
    room: new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }),
    glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    runner: new MeshStandardMaterial({ roughness: 0.75 }),
    wall: new MeshStandardMaterial({ map: textures.wall, roughness: 0.95, emissive: '#ffffff', emissiveMap: textures.wall, emissiveIntensity: 0.28 }),
    wood: new MeshStandardMaterial({ map: textures.wood, roughness: 0.5, emissive: '#ffffff', emissiveMap: textures.wood, emissiveIntensity: 0.12 }),
    veil: new MeshBasicMaterial({ color: sky, transparent: true, opacity: 0.86, toneMapped: false }),
    ground: new MeshStandardMaterial({ color: '#e3e6ea', roughness: 1 }),
  }

  // The frame around the room under the pointer: a clear line with a soft glow outside it
  const halo = canvas(300, 280, (pen) => {
    pen.strokeStyle = accent
    pen.lineWidth = 4
    pen.shadowColor = accent
    for (const blur of [26, 10]) {
      pen.shadowBlur = blur
      pen.strokeRect(38, 38, 224, 204)
    }
  })
  const frame = new Mesh(
    new PlaneGeometry((wide * 300) / 224, (storey * 280) / 204).translate(0, storey / 2 - slab, front + 0.12),
    new MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, toneMapped: false }),
  )
  frame.visible = false
  frame.renderOrder = 5
  scene.add(frame)

  let spots: Spot[] = []
  let plates: Plate[] = []
  let whole = new Box3()
  let built = new Group()
  let picking: InstancedMesh | undefined
  let runners: InstancedMesh | undefined
  let veils: InstancedMesh | undefined
  let labels: Mesh<BufferGeometry, MeshBasicMaterial> | undefined
  let platePick: Object3D[] = []
  /** Faded rooms cannot be pointed at. */
  let visible: (room: string) => boolean = () => true

  // ---------- Drawing only when something changed ----------

  let raf = 0
  let last = 0
  let slow = 0
  let flight: { from: Vector3; to: Vector3; lookFrom: Vector3; lookTo: Vector3; start: number } | undefined
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  const draw = (now: number) => {
    raf = 0
    if (flight) {
      const t = calm ? 1 : Math.min(1, (now - flight.start) / 900)
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      camera.position.lerpVectors(flight.from, flight.to, eased)
      controls.target.lerpVectors(flight.lookFrom, flight.lookTo, eased)
      if (t === 1) flight = undefined
    }
    const moving = controls.update()
    renderer.render(scene, camera)
    // A slow computer gets a softer picture instead of a jerky one
    const took = now - last
    slow = last && took < 500 && took > 45 ? slow + 1 : Math.max(0, slow - 1)
    if (slow > 12 && sharpness > 0.75) {
      sharpness = Math.max(0.75, sharpness * 0.75)
      renderer.setPixelRatio(sharpness)
      slow = 0
    }
    if (flight || moving) {
      last = now
      ask()
    } else last = 0
  }
  function ask() {
    raf ||= requestAnimationFrame(draw)
  }
  controls.addEventListener('change', ask)
  controls.addEventListener('start', () => {
    flight = undefined
    moved = true
  })

  // ---------- Camera ----------

  let moved = false
  let aim: Aim = {}

  const boxOf = ({ block: blockId, floor, room }: Aim) => {
    if (!blockId && !room) return whole
    const box = new Box3()
    for (const s of spots) {
      if (room ? s.id !== room : s.block !== blockId || (floor !== undefined && s.floor !== floor)) continue
      box.expandByPoint(new Vector3(s.x - wide / 2, s.y - slab, -front)).expandByPoint(new Vector3(s.x + wide / 2, s.y + tall, front))
    }
    if (box.isEmpty()) return whole
    if (!room) box.expandByPoint(new Vector3(box.min.x - 3.2, box.min.y, 0)).expandByPoint(new Vector3(box.max.x, box.max.y + (floor === undefined ? 1.6 : 0), 0))
    return box
  }

  const focus = (next: Aim, at: 'fly' | 'jump' = 'fly') => {
    aim = next
    moved = false
    const box = boxOf(next)
    const size = box.getSize(new Vector3())
    const middle = box.getCenter(new Vector3())
    const half = Math.tan(((camera.fov / 2) * Math.PI) / 180)
    const away = Math.max(size.y / 2 / half, size.x / 2 / (half * camera.aspect)) * (next.room ? 1.5 : 1.06) + front
    if (box === whole) {
      // The ground fades into the sky behind the building, and nobody can get lost far away
      scene.fog = new Fog(sky, away * 1.12, away * 2)
      controls.maxDistance = away * 1.12
    }
    const to = middle.clone().add(new Vector3(0, 0.13, 1).normalize().multiplyScalar(away))
    if (at === 'jump') {
      camera.position.copy(to)
      controls.target.copy(middle)
      flight = undefined
      controls.update()
    } else flight = { from: camera.position.clone(), to, lookFrom: controls.target.clone(), lookTo: middle, start: performance.now() }
    ask()
  }

  const zoom = (by: number) => {
    const to = camera.position.clone().sub(controls.target).multiplyScalar(by).clampLength(controls.minDistance, controls.maxDistance).add(controls.target)
    flight = { from: camera.position.clone(), to, lookFrom: controls.target.clone(), lookTo: controls.target.clone(), start: performance.now() - 450 }
    moved = true
    ask()
  }

  const resized = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = host
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    // Until someone turns it by hand, it keeps fitting the view
    if (moved) ask()
    else focus(aim, 'jump')
  })

  // ---------- Building it ----------

  const clear = () => {
    built.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose()
      if (o instanceof Mesh && !Object.values(shapes).includes(o.geometry)) o.geometry.dispose()
    })
    if (labels) {
      labels.material.map?.dispose()
      labels.material.dispose()
      labels.geometry.dispose()
      labels = undefined
    }
    scene.remove(built)
    built = new Group()
    platePick = []
  }

  const copies = (shape: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial, at: Matrix4[], shadows = false) => {
    const mesh = new InstancedMesh(shape, material, at.length)
    at.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.castShadow = mesh.receiveShadow = shadows
    built.add(mesh)
    return mesh
  }

  const build = (buildings: Building[]) => {
    clear()
    spots = []
    plates = []
    const walls: BufferGeometry[] = []
    const roofs: Matrix4[] = []
    const signs: { name: string; x: number; y: number; width: number }[] = []
    let left = 0
    for (const b of buildings) {
      if (b.kind === 'Cottages') {
        b.floors.forEach((f, floor) => {
          const from = left
          for (const id of f.rooms) {
            const x = left + wide / 2 + 0.6
            left += id ? wide + 2.2 : wide / 2
            if (!id) continue
            spots.push({ id, block: b.id, floor, x, y: 0 })
            roofs.push(placedAt(x, 0))
            walls.push(block([wide + 0.8, 0.2, deep + 0.8], [x, -slab - 0.08, 0], '#b8b2aa'))
          }
          plates.push({ block: b.id, floor, name: b.floors.length > 1 ? `${b.name}, ${f.name}` : b.name, x: (from + left - 1) / 2, y: tall + 2.6, width: 8 })
          left += 1
        })
      } else {
        const across = Math.max(...b.floors.map((f) => f.rooms.length))
        const start = left + 3
        const row = (floor: number) => b.floors[floor]?.rooms.length ?? 0
        b.floors.forEach((f, floor) => {
          const y = floor * storey
          f.rooms.forEach((id, i) => {
            const x = start + wide * (i + 0.5)
            if (id) spots.push({ id, block: b.id, floor, x, y })
            // Stairs or a lift: a closed front with a tall window
            else
              walls.push(
                block([wide, storey, deep], [x, y + storey / 2 - slab, 0], '#c2b5a6'),
                block([1.1, storey - 0.9, 0.06], [x, y + storey / 2 - slab, front + 0.02], '#7f96a8'),
              )
          })
          const width = f.rooms.length * wide
          const middle = y + storey / 2 - slab
          for (const x of [start - 0.2, start + width + 0.2]) walls.push(block([0.4, storey, deep + 0.3], [x, middle, 0], facade))
          walls.push(block([width, tall, 0.1], [start + width / 2, y + tall / 2, -front - 0.05], facade))
          // A roof wherever there is no floor above
          const above = row(floor + 1)
          if (above < f.rooms.length) {
            const [from, to] = [start + above * wide - (above ? 0 : 0.4), start + width + 0.4]
            walls.push(block([to - from, 0.35, deep + 0.3], [(from + to) / 2, y + tall + 0.17, 0], facade), block([to - from, 0.5, 0.2], [(from + to) / 2, y + tall + 0.6, front + 0.05], '#d8cdbf'))
          }
          plates.push({ block: b.id, floor, name: f.name, x: start - 1.9, y: y - slab / 2 + 0.02, width: 2.9 })
        })
        const top = b.floors.length - 1
        const width = Math.min(row(top) * wide - 0.4, 14)
        const middle = start + (row(top) * wide) / 2
        walls.push(block([width, 1.5, 0.3], [middle, top * storey + tall + 1.5, front - 0.3], '#75695e'))
        signs.push({ name: b.name, x: middle, y: top * storey + tall + 1.5, width })
        walls.push(block([across * wide + 1.6, 0.25, deep + 1.4], [start + (across * wide) / 2, -slab - 0.1, 0], '#b8b2aa'))
        left = start + across * wide + 0.8
      }
      left += 2.6
    }

    const at = spots.map((s) => placedAt(s.x, s.y))
    copies(shapes.room, looks.room, at, true)
    copies(shapes.glow, looks.glow, at)
    copies(shapes.wall, looks.wall, at)
    copies(shapes.wood, looks.wood, at).receiveShadow = true
    runners = copies(shapes.runner, looks.runner, at)
    veils = copies(shapes.veil, looks.veil, at)
    veils.renderOrder = 3
    // Until the first colours arrive
    veils.visible = false
    // Its size is measured only once, when no room is faded, so it would count as out of sight
    veils.frustumCulled = false
    picking = copies(shapes.pick, looks.glow, at)
    // Only there to be pointed at
    picking.visible = false
    if (roofs.length) copies(shapes.roof, looks.room, roofs, true)
    const shell = new Mesh(mergeGeometries(walls), looks.room)
    shell.castShadow = shell.receiveShadow = true
    built.add(shell)

    // Building and floor names
    const lines = [...signs.map((s) => ({ ...s, height: 1.2, sign: true })), ...plates.map((p) => ({ ...p, height: 1.05, sign: false }))]
    const cell = { width: 720, height: 90 }
    const sheet = canvas(cell.width * 2, cell.height * Math.ceil(lines.length / 2), (pen) => {
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      lines.forEach((l, i) => {
        // As much of the cell as keeps the letters' shape
        const width = Math.min(cell.width, (l.width / l.height) * cell.height)
        const [x, y] = [(i % 2) * cell.width, Math.floor(i / 2) * cell.height]
        if (!l.sign) {
          pen.fillStyle = '#ffffff'
          pen.strokeStyle = '#a6c8ff'
          pen.lineWidth = 4
          pen.beginPath()
          pen.roundRect(x + 4, y + 6, width - 8, cell.height - 12, 18)
          pen.fill()
          pen.stroke()
        }
        pen.fillStyle = l.sign ? '#ffffff' : '#0043ce'
        pen.font = `600 ${l.sign ? 66 : 56}px ${font}`
        pen.fillText(l.name, x + width / 2, y + cell.height / 2 + 3, width - 24)
      })
    })
    const [sheetWide, sheetHigh] = [cell.width * 2, cell.height * Math.ceil(lines.length / 2)]
    const names = pictures(
      sheet,
      lines.map((l, i) => {
        const width = Math.min(cell.width, (l.width / l.height) * cell.height)
        const [x, y] = [(i % 2) * cell.width, Math.floor(i / 2) * cell.height]
        return { x: l.x, y: l.y, z: l.sign ? front - 0.1 : front, width: (width / cell.height) * l.height, height: l.height, from: [x / sheetWide, 1 - (y + cell.height) / sheetHigh, (x + width) / sheetWide, 1 - y / sheetHigh] }
      }),
    )
    built.add(names)
    platePick = plates.map((p, i) => {
      const mesh = new Mesh(new PlaneGeometry(p.width, 1.3), looks.glow)
      mesh.position.set(p.x, p.y, front + 0.01)
      mesh.updateMatrixWorld()
      mesh.visible = false
      mesh.userData.plate = i
      built.add(mesh)
      return mesh
    })

    whole = new Box3().setFromObject(shell)
    const size = whole.getSize(new Vector3())
    const middle = whole.getCenter(new Vector3())
    // Floor names stand to the left of the building
    whole.min.x -= 2
    const span = Math.max(size.x, size.y, 30)
    const ground = new Mesh(new PlaneGeometry(span * 30, span * 30).rotateX(-Math.PI / 2), looks.ground)
    ground.position.set(middle.x, -slab - 0.22, 0)
    built.add(ground)
    scene.add(built)

    sun.position.set(middle.x - span * 0.35, size.y + span * 0.55, span * 0.9)
    sun.target.position.copy(middle)
    const reach = Math.hypot(size.x, size.y) / 2 + 6
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: span * 4 })
    sun.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
    controls.minDistance = 7
    camera.far = span * 14
    focus(aim, 'jump')
  }

  // ---------- Colours and numbers ----------

  /** `of` gives each room's badge. Rooms that are not `shown` fade back. */
  const paint = (of: (room: string) => Badge, shown: (room: string) => boolean) => {
    visible = shown
    if (!runners || !veils) return
    const colour = new Color()
    const hidden = new Matrix4().makeScale(0, 0, 0)
    const across = Math.min(badge.across, Math.max(1, spots.length))
    const rows = Math.max(1, Math.ceil(spots.length / across))
    // The largest picture every graphics card takes
    const scale = Math.min(1, 4096 / (rows * badge.height))
    const [width, height] = [badge.width * scale, badge.height * scale]
    const sheet = canvas(Math.ceil(across * width), Math.ceil(rows * height), (pen) => {
      pen.scale(scale, scale)
      pen.textBaseline = 'middle'
      spots.forEach((s, i) => {
        const b = of(s.id)
        const [x, y] = [(i % across) * badge.width, Math.floor(i / across) * badge.height]
        pen.fillStyle = b.colour
        pen.beginPath()
        pen.roundRect(x + 2, y + 2, badge.width - 4, badge.height - 4, 14)
        pen.fill()
        pen.fillStyle = b.ink
        pen.textAlign = 'left'
        pen.font = `700 100px ${font}`
        pen.fillText(s.id, x + 16, y + 52, 320)
        pen.drawImage(b.icon, x + badge.width - 84, y + 14, 70, 70)
        pen.font = `600 56px ${font}`
        pen.fillText(b.word, x + 16, y + 121, badge.width - 32)
      })
    })
    spots.forEach((s, i) => {
      runners!.setColorAt(i, colour.set(of(s.id).colour))
      veils!.setMatrixAt(i, shown(s.id) ? hidden : placedAt(s.x, s.y))
    })
    if (runners.instanceColor) runners.instanceColor.needsUpdate = true
    veils.instanceMatrix.needsUpdate = true
    veils.visible = true
    if (labels) {
      labels.material.map?.dispose()
      labels.material.map = sheet
    } else {
      labels = pictures(
        sheet,
        spots.map((s, i) => {
          const [col, row] = [i % across, Math.floor(i / across)]
          return { x: s.x, y: s.y - slab / 2, z: front + 0.04, ...badgeSize, from: [col / across, 1 - (row + 1) / rows, (col + 1) / across, 1 - row / rows] }
        }),
      )
      built.add(labels)
    }
    ask()
  }

  // ---------- Pointing ----------

  const ray = new Raycaster()
  const spot = new Vector2()
  let over: string | undefined
  let down: { x: number; y: number } | undefined
  let lastPoint: { x: number; y: number } | undefined
  let pointing = 0

  const under = (e: { clientX: number; clientY: number }): { room?: string; plate?: Plate } => {
    const box = view.getBoundingClientRect()
    spot.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2)
    ray.setFromCamera(spot, camera)
    const [plate] = ray.intersectObjects(platePick, false)
    if (plate) return { plate: plates[plate.object.userData.plate] }
    const [hit] = picking ? ray.intersectObject(picking, false) : []
    const room = hit?.instanceId === undefined ? undefined : spots[hit.instanceId].id
    return { room: room && visible(room) ? room : undefined }
  }

  const highlight = (room: string | undefined) => {
    const s = spots.find((x) => x.id === room)
    frame.visible = !!s
    if (s) frame.position.set(s.x, s.y, 0)
    ask()
  }

  const point = () => {
    pointing = 0
    if (!lastPoint) return
    const { room, plate } = under({ clientX: lastPoint.x, clientY: lastPoint.y })
    view.style.cursor = room || plate ? 'pointer' : 'grab'
    if (room !== over) highlight(room)
    over = room
    const box = view.getBoundingClientRect()
    events.onHover(room, lastPoint.x - box.left, lastPoint.y - box.top)
  }
  const leave = () => {
    lastPoint = undefined
    over = undefined
    highlight(undefined)
    events.onHover(undefined, 0, 0)
  }
  const onMove = (e: PointerEvent) => {
    // Turning the building, or a finger, which has nothing to hover with
    if (e.buttons || e.pointerType === 'touch') {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) down = undefined
      if (over) leave()
      return
    }
    lastPoint = { x: e.clientX, y: e.clientY }
    pointing ||= requestAnimationFrame(point)
  }
  const onDown = (e: PointerEvent) => {
    down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined
  }
  const onUp = (e: PointerEvent) => {
    if (!down) return
    down = undefined
    const { room, plate } = under(e)
    if (plate) events.onFloor(plate.block, plate.floor)
    else if (room) events.onPick(room)
  }
  const onLost = (e: Event) => {
    e.preventDefault()
    events.onLost()
  }
  view.addEventListener('pointermove', onMove)
  view.addEventListener('pointerleave', leave)
  view.addEventListener('pointerdown', onDown)
  view.addEventListener('pointerup', onUp)
  view.addEventListener('webglcontextlost', onLost)
  resized.observe(host)

  return {
    build,
    paint,
    focus,
    zoom,
    highlight,
    /** Where a room is inside the view, in pixels. */
    whereIs: (room: string) => {
      const s = spots.find((x) => x.id === room)
      if (!s) return undefined
      camera.updateMatrixWorld()
      const p = new Vector3(s.x, s.y + 1, front).project(camera)
      return { x: ((p.x + 1) / 2) * view.clientWidth, y: ((1 - p.y) / 2) * view.clientHeight }
    },
    stop: () => {
      cancelAnimationFrame(raf)
      cancelAnimationFrame(pointing)
      resized.disconnect()
      view.removeEventListener('webglcontextlost', onLost)
      controls.dispose()
      clear()
      for (const s of Object.values(shapes)) s.dispose()
      for (const m of Object.values(looks)) m.dispose()
      for (const t of [textures.wall, textures.wood, halo]) t.dispose()
      frame.geometry.dispose()
      frame.material.dispose()
      scene.environment?.dispose()
      renderer.dispose()
      // Browsers keep only a few of these at once
      renderer.forceContextLoss()
      view.remove()
    },
  }
}

export type BuildingScene = ReturnType<typeof createScene>
