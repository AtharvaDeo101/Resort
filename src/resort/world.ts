// Draws the resort and listens to the pointer. It is told what the records say and never changes them.

import {
  AdditiveBlending, BackSide, Box3, BoxGeometry, BufferGeometry, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Fog, Group, HemisphereLight, InstancedBufferAttribute, InstancedMesh,
  LineBasicMaterial, LineSegments, type Material, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Quaternion, Raycaster, RingGeometry, Scene, ShaderMaterial, ShapeGeometry, SphereGeometry, type Texture, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { AlertKind } from '../alerts.ts'
import type { Block } from '../types.ts'
import { createBlur } from './blur.ts'
import { chance, hourFor, hourNow, type Light, lightAt, mixLight, type Mode, sunFrom } from './clock.ts'
import { createCrowd } from './figures.ts'
import type { Party, RoomInfo, Seen, State } from './guests.ts'
import { createLand, type Materials } from './land.ts'
import { createLife, type Life, type Person } from './life.ts'
import {
  bikeGeometry, birdWing, canvas, carBody, carGlass, carLights, carTrim, cartGeometry, curtainGeometry, deckTexture, doorGeometry, edgeGeometry, fanGeometry, flowerTexture, frondTexture, furnitureGeometry,
  glassGeometry, grassTexture, lampGeometry, leafTexture, mattressGeometry, pavingTexture, poolShape, quiltGeometry, repairGeometry, roadTexture, screenGeometry, shellGeometry,
} from './models.ts'
import { type Area, areas, doorAt, gallery, gate, inside, office, pitch, type Point, pool, promenade, reception, restaurant, rise, setback, type Site, siteOf, store } from './site.ts'

export type Quality = 'Low' | 'Medium' | 'High'
export type Weather = 'Clear' | 'Rain' | 'Fog'
export type ViewName = 'iso' | 'bird' | 'front' | 'walk'
export type Target = { room?: string; inside?: boolean; block?: string; floor?: number; place?: Area }
export type Hit = { person?: Person; room?: string; place?: Area; list?: 'booked'; alert?: true; floor?: { block: string; floor: number } }
export type Brand = { name: string; logo: string }
/** `icon` is drawn on a small round sign beside the number of the room, or of a place. */
export type Badge = { room?: string; place?: Area; icon: AlertKind; urgent: boolean; count: number }
export type BoardRow = { text: string; value: number; colour: string }
export type Tag = { colour: string; ink: string; people: number; state: State }

type Events = {
  onHover: (hit: Hit, x: number, y: number) => void
  onPick: (hit: Hit) => void
  onEnter: (room: string) => void
  onNews: (text: string) => void
  /** The picture had to be made simpler to keep moving. */
  onSlow: (to: Quality) => void
  onLost: () => void
}

const font = '"Segoe UI", system-ui, sans-serif'
const settings = {
  Low: { sharp: 0.8, frames: 20, shadow: 1024, living: false },
  Medium: { sharp: 1, frames: 30, shadow: 2048, living: false },
  High: { sharp: 2, frames: 60, shadow: 4096, living: true },
}
const shift = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z)
// 24 by 24, drawn with lines
const badgeIcons: Record<AlertKind, string> = {
  late: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 6v6l4 2',
  repair: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z',
  missing: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M17 8l5 5M22 8l-5 5',
  dirty: 'm13 11 9-9M14.6 12.6c.8.8.9 2.1.2 3L10 22l-8-8 6.4-4.8c.9-.7 2.2-.6 3 .2zM6.8 10.4l6.8 6.8',
  unpaid: 'M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10',
  stock: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
}
const blankets = ['#8fa5ba', '#c4b08e', '#9fb39a', '#b995a0']
const none = new Matrix4().makeScale(0, 0, 0)

/** The lit look of a window at night, and leaves moving in the wind, added to an ordinary material. */
function patched<T extends Material>(material: T, shared: Record<string, { value: number }>, wind = 0, petals = false): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lit;\nvarying float vLit;\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvLit = lit;${
          wind
            ? `\n#ifdef USE_INSTANCING\nvec2 stands = instanceMatrix[3].xz;\n#else\nvec2 stands = vec2(0.);\n#endif\nfloat bend = max(0., position.y) * ${wind.toFixed(4)};\ntransformed.x += (sin(uTime * 1.3 + stands.x * .35 + position.z) + .5 * sin(uTime * 2.9 + position.y * 2. + stands.y)) * bend;\ntransformed.z += cos(uTime * 1.1 + stands.y * .3 + position.x) * bend * .7;`
            : ''
        }`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;\nuniform float uDark;')
      // The colour of a bed is for its petals, which are white in the picture, not for its leaves
      .replace('#include <color_fragment>', petals ? '#ifdef USE_COLOR\ndiffuseColor.rgb *= mix(vec3(1.), vColor.rgb, smoothstep(.5, .85, diffuseColor.b));\n#endif' : '#include <color_fragment>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, .78, .5) * vLit * uDark;')
  }
  material.customProgramCacheKey = () => `resort${wind}${petals}`
  return material
}

export function createWorld(host: HTMLElement, events: Events, start: { quality: Quality; mode: Mode; weather: Weather; steady: boolean }) {
  const renderer = new WebGLRenderer({ antialias: start.quality !== 'Low', powerPreference: 'high-performance' })
  renderer.toneMapping = NeutralToneMapping
  renderer.toneMappingExposure = 0.8
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const view = renderer.domElement
  view.style.display = 'block'
  view.setAttribute('aria-hidden', 'true')
  host.append(view)
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 1, 1, 900)
  const controls = new OrbitControls(camera, view)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.zoomToCursor = true
  controls.maxPolarAngle = Math.PI / 2 - 0.06
  controls.minDistance = 5

  // ---------- Light ----------
  const pmrem = new PMREMGenerator(renderer)
  const surroundings = new RoomEnvironment()
  scene.environment = pmrem.fromScene(surroundings, 0.04).texture
  surroundings.dispose()
  pmrem.dispose()
  const sky = new HemisphereLight('#ffffff', '#8f8a78', 1)
  const sun = new DirectionalLight('#ffffff', 2)
  sun.castShadow = true
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.12
  scene.add(sky, sun, sun.target)
  const fog = new Fog('#cfe4f5', 170, 480)
  scene.fog = fog

  const time = { value: 0 }
  const dark = { value: 0 }
  const shared = { uTime: time, uDark: dark }

  // ---------- Materials ----------
  const pictures = { leaf: leafTexture(), frond: frondTexture(), flower: flowerTexture(), grass: grassTexture(), paving: pavingTexture(), road: roadTexture(), deck: deckTexture() }
  for (const t of [pictures.grass, pictures.paving, pictures.road, pictures.deck]) t.anisotropy = 4
  const plain = (map?: Texture) => patched(new MeshLambertMaterial({ vertexColors: !map, ...(map && { map }) }), shared)
  const m: Materials = {
    matte: plain(),
    leaf: patched(new MeshLambertMaterial({ map: pictures.leaf, vertexColors: true, alphaTest: 0.4, side: DoubleSide }), shared, 0.013),
    frond: patched(new MeshLambertMaterial({ map: pictures.frond, vertexColors: true, alphaTest: 0.35, side: DoubleSide }), shared, 0.016),
    flower: patched(new MeshLambertMaterial({ map: pictures.flower, alphaTest: 0.4, side: DoubleSide }), shared, 0.03, true),
    grass: plain(pictures.grass),
    paving: plain(pictures.paving),
    asphalt: plain(pictures.road),
    deck: plain(pictures.deck),
    glow: new MeshBasicMaterial({ vertexColors: true }),
    glass: new MeshStandardMaterial({ color: '#9db8c6', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.34, side: DoubleSide, depthWrite: false }),
  }
  const curtain = patched(new MeshLambertMaterial({ vertexColors: true }), shared, 0.011)
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 })
  const carWindow = new MeshStandardMaterial({ color: '#1a2229', roughness: 0.08, metalness: 0.6 })
  const edge = new MeshBasicMaterial({ toneMapped: false, fog: false })
  const tv = new MeshBasicMaterial()

  // ---------- Sky: colour, clouds, stars, sun and moon ----------
  const heaven = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: time, uTop: { value: new Color() }, uLow: { value: new Color() }, uStars: { value: 0 }, uSun: { value: new Vector3(0, 1, 0) }, uSunColour: { value: new Color() }, uCloud: { value: 1 } },
    vertexShader: 'varying vec3 vWay; void main() { vWay = normalize(position); gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww; }',
    fragmentShader: `varying vec3 vWay; uniform float uTime, uStars, uCloud; uniform vec3 uTop, uLow, uSun, uSunColour;
      float r(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(r(i), r(i + vec2(1, 0)), f.x), mix(r(i + vec2(0, 1)), r(i + vec2(1, 1)), f.x), f.y); }
      void main() { vec3 w = normalize(vWay); float up = max(w.y, 0.); vec3 c = mix(uLow, uTop, pow(up, .55));
        float s = max(dot(w, normalize(uSun)), 0.); c += uSunColour * (pow(s, 900.) * 3. + pow(s, 18.) * .22) * (1. - uStars * .55);
        vec2 p = w.xz / (up + .16) * 1.6 + uTime * .006; float k = n(p) * .55 + n(p * 2.1) * .28 + n(p * 4.3) * .17; k = smoothstep(.5, .8, k) * smoothstep(0., .18, up) * uCloud;
        c = mix(c, mix(vec3(1.), uSunColour, .3) * (1. - uStars * .82), k * .8);
        vec2 q = floor(w.xz / (up + .3) * 190.); c += step(.9965, r(q)) * uStars * up * (1. - k) * (.6 + .4 * sin(uTime * 2. + r(q + 3.) * 40.)); gl_FragColor = vec4(c, 1.); #include <colorspace_fragment> \n}`.replace('#include', '\n#include'),
  })
  const dome = new Mesh(new SphereGeometry(500, 24, 14), heaven)
  dome.frustumCulled = false
  dome.renderOrder = -1
  scene.add(dome)

  const water = new ShaderMaterial({
    uniforms: { uTime: time, uTop: heaven.uniforms.uTop, uLow: heaven.uniforms.uLow, uSun: heaven.uniforms.uSun, uSunColour: heaven.uniforms.uSunColour, uDark: dark, uLight: { value: 1 } },
    vertexShader: 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vAt; uniform float uTime, uDark, uLight; uniform vec3 uTop, uLow, uSun, uSunColour;
      vec2 wave(vec2 p) { vec2 g = vec2(0.); float a = .5; for (int i = 0; i < 4; i++) { float k = float(i); vec2 d = vec2(cos(k * 2.1 + .4), sin(k * 2.1 + .4)); g += d * cos(dot(p, d) * (1.4 + k * 1.3) + uTime * (1.1 + k * .5)) * a; a *= .62; } return g; }
      float net(vec2 p) { float v = 0.; for (int i = 0; i < 3; i++) { float k = float(i); p += vec2(sin(p.y * 1.7 + uTime * .7 + k), cos(p.x * 1.5 - uTime * .6 + k * 2.)) * .45; v += abs(sin(p.x * 1.3) * cos(p.y * 1.3)); } return pow(1. - min(v / 2.1, 1.), 4.); }
      void main() { vec3 n = normalize(vec3(-wave(vAt.xz) * .09, 1.).xzy); vec3 e = normalize(cameraPosition - vAt); float f = .04 + .96 * pow(1. - max(dot(n, e), 0.), 4.);
        vec3 back = reflect(-e, n); vec3 seen = mix(uLow, uTop, pow(max(back.y, 0.), .5));
        vec3 deep = vec3(.02, .36, .47) + net(vAt.xz * 1.4) * vec3(.2, .34, .32); deep = deep * (.12 + uLight * .88) + vec3(.02, .3, .36) * uDark * (.65 + net(vAt.xz) * .5);
        vec3 c = mix(deep, seen, f) + uSunColour * pow(max(dot(back, normalize(uSun)), 0.), 160.) * 1.3; gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  })
  const pond = new Mesh(new ShapeGeometry(poolShape(pool.wide, pool.deep), 10).rotateX(-Math.PI / 2).translate(pool.x, 0.07, pool.z), water)
  scene.add(pond)

  // ---------- Soft round light and shade on the ground ----------
  const round = canvas(64, 64, (pen) => {
    const g = pen.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.4, 'rgba(255,255,255,.42)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    pen.fillStyle = g
    pen.fillRect(0, 0, 64, 64)
  })
  const disc = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const poolLight = new MeshBasicMaterial({ map: round, color: '#ffc46b', transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 })
  const shade = new MeshBasicMaterial({ map: round, color: '#000000', transparent: true, depthWrite: false, opacity: 0.42, polygonOffset: true, polygonOffsetFactor: -2 })
  const under = new InstancedMesh(disc, shade, 220)
  under.instanceMatrix.setUsage(DynamicDrawUsage)
  under.frustumCulled = false
  const beams = new InstancedMesh(disc, poolLight, 40)
  beams.instanceMatrix.setUsage(DynamicDrawUsage)
  beams.frustumCulled = false
  scene.add(under, beams)

  // ---------- People, vehicles, birds and rain ----------
  const crowd = createCrowd(m.matte, 260)
  scene.add(crowd.group)
  const fleet = (g: BufferGeometry, material: Material, count = 48) => {
    const mesh = new InstancedMesh(g, material, count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const covers = fleet(quiltGeometry(), m.matte, 260)
  const mattresses = fleet(mattressGeometry(), m.matte, 260)
  const lampMaterial = new MeshBasicMaterial({ vertexColors: true })
  const cars = [fleet(carBody(), paint), fleet(carGlass(), carWindow), fleet(carTrim(), m.matte), fleet(carLights(), lampMaterial)]
  const bikes = fleet(bikeGeometry(), m.matte)
  const wings = fleet(birdWing(), new MeshBasicMaterial({ color: '#3a4048', side: DoubleSide }), 28)
  const drops = new Float32Array(1400 * 6)
  for (let i = 0; i < 1400; i++) {
    const [x, y, z] = [chance(i, 61) * 160 - 80, chance(i, 62) * 60, chance(i, 63) * 130 - 65]
    drops.set([x, y, z, x + 0.1, y + 1.1, z], i * 6)
  }
  const rainShape = new BufferGeometry()
  rainShape.setAttribute('position', new Float32BufferAttribute(drops, 3))
  const rain = new LineSegments(rainShape, new LineBasicMaterial({ color: '#c6d6e6', transparent: true, opacity: 0.4 }))
  rain.frustumCulled = false
  rain.visible = false
  scene.add(rain)

  // ---------- The clock on the reception wall ----------
  let face: HTMLCanvasElement | undefined
  const dial = canvas(256, 80, (pen) => (face = pen.canvas))
  const wallClock = new Mesh(new PlaneGeometry(2.4, 0.75).translate(reception.x - 5, 2.45, reception.z - reception.deep / 2 + 0.29), new MeshBasicMaterial({ map: dial }))
  scene.add(wallClock)
  // Today's room status, on the wall of the owner's room
  let slate: HTMLCanvasElement | undefined
  const chalk = canvas(640, 384, (pen) => (slate = pen.canvas))
  scene.add(new Mesh(new PlaneGeometry(4.2, 2.52).translate(office.x, 1.72, office.z - office.deep / 2 + 0.13), new MeshBasicMaterial({ map: chalk })))
  function tellToday(rows: BoardRow[]) {
    const pen = slate?.getContext('2d')
    if (!pen) return
    pen.fillStyle = '#10213c'
    pen.fillRect(0, 0, 640, 384)
    pen.strokeStyle = '#d6ad4e'
    pen.lineWidth = 8
    pen.strokeRect(4, 4, 632, 376)
    pen.textBaseline = 'middle'
    pen.textAlign = 'center'
    pen.fillStyle = '#ffffff'
    pen.font = `700 40px ${font}`
    pen.fillText('Rooms today', 320, 42)
    rows.forEach(({ text, value, colour }, i) => {
      const [x, y] = [24 + (i % 2) * 302, 72 + Math.floor(i / 2) * 60]
      pen.fillStyle = colour
      pen.fillRect(x, y + 6, 12, 46)
      pen.fillStyle = '#ffffff'
      pen.textAlign = 'left'
      pen.font = `500 27px ${font}`
      pen.fillText(text, x + 24, y + 30, 190)
      pen.textAlign = 'right'
      pen.font = `700 40px ${font}`
      pen.fillText(String(value), x + 284, y + 30)
    })
    chalk.needsUpdate = true
  }
  let told = ''
  function tellTime() {
    const [h, m] = [Math.floor(hourNow()), Math.floor((hourNow() % 1) * 60)]
    const text = `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
    const pen = face?.getContext('2d')
    if (text === told || !pen) return
    told = text
    pen.fillStyle = '#10161f'
    pen.fillRect(0, 0, 256, 80)
    pen.fillStyle = '#ffd27a'
    pen.font = `600 50px ${font}`
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    pen.fillText(text, 128, 43)
    dial.needsUpdate = true
  }

  // ---------- What is pointed at or chosen ----------
  const frame = new Mesh(edgeGeometry(), new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }))
  frame.visible = false
  frame.scale.set(1.03, 1.02, 1.03)
  const haze = new Mesh(new BoxGeometry(pitch, 2.9, inside).translate(0, 1.4, 0), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false }))
  frame.add(haze)
  const ring = new Group()
  const ringPaint = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, side: DoubleSide, depthTest: false, toneMapped: false })
  const aura = new MeshBasicMaterial({ map: round, color: '#fff3c4', transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })
  const auraMesh = new Mesh(new PlaneGeometry(1.5, 2.6), aura)
  const circle = new Mesh(new RingGeometry(0.42, 0.52, 28).rotateX(-Math.PI / 2), ringPaint)
  ring.add(circle, auraMesh)
  ring.visible = false
  scene.add(frame, ring)

  // ---------- Signs that always face the viewer ----------
  const tagMaterial = () =>
    new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: null }, uPixel: { value: 1 }, uRange: { value: new Vector2(18, 52) }, uFade: { value: 1 } },
      vertexShader: `attribute vec2 corner; attribute float high; varying vec2 vUv; varying float vShow; attribute float show; uniform float uPixel; uniform vec2 uRange;
        void main() { vUv = uv; vShow = show; vec4 p = viewMatrix * vec4(position, 1.); float px = -p.z * uPixel; float h = clamp(high, uRange.x * px, uRange.y * px); p.xy += corner * h; p.z += 1.6; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vShow; void main() { vec4 c = texture2D(map, vUv); c.a *= vShow; if (c.a < .03) discard; gl_FragColor = c;
        #include <colorspace_fragment>
      }`,
    })
  type Card = { at: Point; high: number; wide: number; cell: [number, number, number, number]; /** Moved this many times its own height, and drawn at this size. */ by?: [number, number, number]; show?: number }
  const signs = (cards: Card[], sheet: Texture, range: [number, number]) => {
    const g = new BufferGeometry()
    const [p, uv, corner, high, show, index]: number[][] = [[], [], [], [], [], []]
    cards.forEach((c, i) => {
      const [u0, v0, u1, v1] = c.cell
      for (const [x, y, u, v] of [[-0.5, 0, u0, v0], [0.5, 0, u1, v0], [0.5, 1, u1, v1], [-0.5, 1, u0, v1]]) {
        p.push(...c.at)
        uv.push(u, v)
        const [dx, dy, size] = c.by ?? [0, 0, 1]
        corner.push(x * c.wide * size + dx, y * size + dy)
        high.push(c.high)
        show.push(c.show ?? 1)
      }
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    })
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    g.setAttribute('corner', new Float32BufferAttribute(corner, 2))
    g.setAttribute('high', new Float32BufferAttribute(high, 1))
    g.setAttribute('show', new Float32BufferAttribute(show, 1))
    g.setIndex(index)
    const material = tagMaterial()
    material.uniforms.map.value = sheet
    material.uniforms.uRange.value.set(...range)
    const mesh = new Mesh(g, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    return mesh
  }
  type SignMesh = ReturnType<typeof signs>
  const dropSign = (mesh?: SignMesh) => {
    if (!mesh) return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    ;(mesh.material.uniforms.map.value as Texture).dispose()
    mesh.material.dispose()
  }

  // ---------- The rooms and the land, built again only when the layout changes ----------
  let site: Site = siteOf([])
  let life: Life = createLife(site, events.onNews)
  let land: ReturnType<typeof createLand> | undefined
  let lots = new Group()
  type Copies = InstancedMesh<BufferGeometry, Material>
  let set: Record<'shell' | 'furniture' | 'floor' | 'curtain' | 'lamp' | 'screen' | 'door' | 'fan' | 'edge' | 'pick' | 'cart' | 'works', Copies> | undefined
  let lights: Mesh<BufferGeometry, Material> | undefined
  let roomLit = new InstancedBufferAttribute(new Float32Array(1), 1)
  let tags: SignMesh | undefined
  let names: SignMesh | undefined
  let nameCards: { hit: Hit; at: Vector3; high: number; wide: number }[] = []
  let rooms = new Map<string, RoomInfo>()
  let state = new Map<string, Tag>()
  let shown: (room: string) => boolean = () => true
  const doors = new Float32Array(400)
  let spin = 0
  let walks: { at: Box3; hit: { block: string; floor: number } }[] = []

  const places = (Object.keys(areas) as Area[]).map((name) => {
    const { x, z, wide, deep } = areas[name]
    const mesh = new Mesh(new BoxGeometry(wide, 3, deep))
    mesh.position.set(x, 1.5, z)
    mesh.updateMatrixWorld()
    return { name, mesh }
  })

  /** The name and logo of the resort, large, over the main gate. */
  let gateSign: SignMesh | undefined
  function nameGate(brand: Brand) {
    dropSign(gateSign)
    const [w, h] = [1024, 256]
    let pen: CanvasRenderingContext2D | undefined
    const draw = (logo?: HTMLImageElement) => {
      if (!pen) return
      pen.clearRect(0, 0, w, h)
      pen.fillStyle = '#142138'
      pen.beginPath()
      pen.roundRect(4, 4, w - 8, h - 8, 44)
      pen.fill()
      pen.strokeStyle = '#d6ad4e'
      pen.lineWidth = 8
      pen.stroke()
      let left = 48
      if (logo) {
        const size = Math.min((h - 56) / logo.naturalHeight, 300 / logo.naturalWidth)
        const [lw, lh] = [logo.naturalWidth * size, logo.naturalHeight * size]
        pen.drawImage(logo, left, (h - lh) / 2, lw, lh)
        left += lw + 40
      }
      pen.fillStyle = '#ffffff'
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      let size = 130
      do pen.font = `700 ${size}px ${font}`
      while (pen.measureText(brand.name).width > w - 48 - left && (size -= 4) > 40)
      pen.fillText(brand.name, (left + w - 48) / 2, h / 2 + 6, w - 48 - left)
    }
    const sheet = canvas(w, h, (p) => {
      pen = p
      draw()
    })
    const mine = signs([{ at: [gate.x, 3.8, gate.z], high: 3.1, wide: w / h, cell: [0, 0, 1, 1] }], sheet, [46, 150])
    gateSign = mine
    scene.add(mine)
    const logo = new Image()
    logo.crossOrigin = 'anonymous'
    logo.onload = () => {
      if (gateSign !== mine) return
      draw(logo)
      sheet.needsUpdate = true
    }
    logo.src = brand.logo
  }

  /** From this to this many pixels high: larger than the numbers, to be seen from far away. */
  const badgeRange: [number, number] = [25, 46]
  const badgeOnScreen = ({ at, by: [dx, dy, size] }: { at: Vector3; by: [number, number, number] }) => {
    const s = onScreen(at.x, at.y, at.z)
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, view.clientHeight)
    const high = Math.min(badgeRange[1], Math.max(badgeRange[0], 1.62 / (camera.position.distanceTo(at) * pixel)))
    return s && { x: s.x + dx * high, y: s.y - (dy + size / 2) * high, r: (size / 2) * high }
  }
  /** Small round signs where something needs attention. */
  let badges: Badge[] = []
  let badgeSigns: SignMesh | undefined
  let badgeCards: { badge: Badge; at: Vector3; by: [number, number, number] }[] = []
  function drawBadges() {
    dropSign(badgeSigns)
    badgeSigns = undefined
    badgeCards = badges.flatMap((badge) => {
      const s = site.spots.find((r) => r.id === badge.room)
      const p = badge.place && areas[badge.place]
      if (s) return [{ badge, at: new Vector3(s.x, s.y + 2.75, s.z - inside / 2), by: [0, 0.88, 0.95] as [number, number, number] }]
      return p ? [{ badge, at: new Vector3(p.x, 3.3, p.z), by: [0, 0.8, 0.95] as [number, number, number] }] : []
    })
    if (!badgeCards.length) return
    const [size, across] = [96, 8]
    const rows = Math.ceil(badgeCards.length / across)
    const sheet = canvas(size * across, size * rows, (pen) => {
      badgeCards.forEach(({ badge }, i) => {
        const [x, y] = [(i % across) * size, Math.floor(i / across) * size]
        pen.fillStyle = badge.urgent ? '#b91c1c' : '#fbbf24'
        pen.strokeStyle = '#ffffff'
        pen.lineWidth = 6
        pen.beginPath()
        pen.arc(x + 48, y + 48, 42, 0, 7)
        pen.fill()
        pen.stroke()
        pen.save()
        pen.translate(x + 23, y + 23)
        pen.scale(50 / 24, 50 / 24)
        pen.strokeStyle = badge.urgent ? '#ffffff' : '#33230a'
        pen.lineWidth = 2.5
        pen.lineCap = pen.lineJoin = 'round'
        pen.stroke(new Path2D(badgeIcons[badge.icon]))
        pen.restore()
        if (badge.count < 2) return
        pen.fillStyle = '#142138'
        pen.beginPath()
        pen.arc(x + 76, y + 20, 19, 0, 7)
        pen.fill()
        pen.fillStyle = '#ffffff'
        pen.font = `700 28px ${font}`
        pen.textAlign = 'center'
        pen.textBaseline = 'middle'
        pen.fillText(String(badge.count), x + 76, y + 22)
      })
    })
    badgeSigns = signs(
      badgeCards.map(({ at, by }, i): Card => {
        const [x, y] = [i % across, Math.floor(i / across)]
        return { at: [at.x, at.y, at.z], high: 1.62, wide: 1, by, cell: [x / across, 1 - (y + 1) / rows, (x + 1) / across, 1 - y / rows] }
      }),
      sheet,
      badgeRange,
    )
    badgeSigns.renderOrder = 7
    ;(clear ? front : scene).add(badgeSigns)
    showTags()
  }

  function build(layout: Block[]) {
    const dropped = lots
    dropped.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose()
      if (o instanceof Mesh) o.geometry.dispose()
    })
    scene.remove(dropped)
    land?.stop()
    if (land) scene.remove(land.group)
    dropSign(names)
    dropSign(tags)
    tags = undefined
    lots = new Group()
    site = siteOf(layout)
    life = createLife(site, events.onNews)
    land = createLand(site, m)
    const at = site.spots.map((s) => shift(s.x, s.y, s.z))
    const count = Math.max(1, at.length)
    roomLit = new InstancedBufferAttribute(new Float32Array(count), 1)
    const copies = (g: BufferGeometry, material: Material, cast = false): Copies => {
      const mesh = new InstancedMesh(g, material, count)
      at.forEach((p, i) => mesh.setMatrixAt(i, p))
      mesh.count = at.length
      if (material === m.matte || material === m.deck || material === curtain) g.setAttribute('lit', roomLit)
      mesh.castShadow = cast
      mesh.receiveShadow = material === m.matte || material === m.deck
      lots.add(mesh)
      return mesh
    }
    const floor = new PlaneGeometry(pitch - 0.1, inside).rotateX(-Math.PI / 2).translate(0, 0.006, 0)
    const uv = floor.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.9, uv.getY(i) * 2.2)
    set = {
      shell: copies(shellGeometry(), m.matte, true),
      furniture: copies(furnitureGeometry(), m.matte, true),
      floor: copies(floor, m.deck),
      curtain: copies(curtainGeometry(), curtain),
      lamp: copies(lampGeometry(), new MeshBasicMaterial({ vertexColors: true })),
      screen: copies(screenGeometry(), tv),
      door: copies(doorGeometry(), m.matte),
      fan: copies(fanGeometry(), m.matte),
      edge: copies(edgeGeometry(), edge),
      cart: copies(cartGeometry(), m.matte),
      works: copies(repairGeometry(), m.matte),
      pick: copies(new BoxGeometry(pitch, 3.1, inside + gallery).translate(0, 1.4, gallery / 2), edge),
    }
    set.pick.visible = false
    const glass = copies(glassGeometry(), m.glass)
    glass.renderOrder = 2
    const spots = land.pools
    const pools = new InstancedMesh(disc.clone(), poolLight, spots.length)
    spots.forEach(({ at: [x, y, z], size }, i) => pools.setMatrixAt(i, new Matrix4().makeScale(size, 1, size).setPosition(x, y + 0.03, z)))
    pools.renderOrder = 1
    lots.add(pools)
    lights = pools
    scene.add(lots, land.group)
    whole()
    nameSigns()
    drawBadges()
    walks = [...new Set(site.spots.map((s) => `${s.floor}/${s.block}`))].map((key) => {
      const hit = { floor: Number(key.slice(0, key.indexOf('/'))), block: key.slice(key.indexOf('/') + 1) }
      const at = floorBox(onFloor(hit), inside / 2)
      at.max.y = at.min.y + 1.4
      return { at, hit }
    })
    renderer.shadowMap.needsUpdate = true
  }

  /** The names of the places and of every floor. */
  function nameSigns() {
    const list: { text: string; at: Point; hit: Hit; big?: boolean }[] = [
      { text: 'Reception', at: [reception.x, 3.9, reception.z], hit: { place: 'reception' }, big: true },
      { text: 'Restaurant', at: [restaurant.x, 3.9, restaurant.z], hit: { place: 'restaurant' }, big: true },
      { text: 'Swimming pool', at: [pool.x, 2.9, pool.z - 5], hit: {}, big: true },
      { text: 'Inventory', at: [store.x, 3.3, store.z], hit: { place: 'inventory' }, big: true },
      { text: 'Owner room', at: [office.x, 2.5, office.z + office.deep / 2], hit: { place: 'owner' }, big: true },
      { text: 'Not checked in', at: [7.2, 2.1, 22.4], hit: { place: 'reception', list: 'booked' } },
      ...site.houses.flatMap((h) => [
        { text: h.name, at: [(h.x0 + h.x1) / 2, 1.4, promenade - 2.6] as Point, hit: { floor: { block: h.id, floor: -1 } }, big: true },
        ...h.floors.map((f, i) => ({ text: f.name, at: [h.x0 - 4.4, 0.3 + i * rise + 0.5, -i * setback + 3] as Point, hit: { floor: { block: h.id, floor: i } } })),
      ]),
      ...site.cottages.map((c) => ({ text: c.name, at: [c.x, 1.4, promenade - 2.6] as Point, hit: { floor: { block: c.id, floor: -1 } }, big: true })),
    ]
    const [w, h] = [512, 80]
    const sheet = canvas(w * 2, h * Math.ceil(list.length / 2), (pen) => {
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      list.forEach(({ text, big }, i) => {
        const [x, y] = [(i % 2) * w, Math.floor(i / 2) * h]
        pen.font = `600 46px ${font}`
        const wide = Math.min(w - 8, pen.measureText(text).width + 52)
        pen.fillStyle = big ? 'rgba(20,33,56,.9)' : 'rgba(255,255,255,.94)'
        pen.beginPath()
        pen.roundRect(x + (w - wide) / 2, y + 6, wide, h - 12, 20)
        pen.fill()
        pen.fillStyle = big ? '#ffffff' : '#142138'
        pen.fillText(text, x + w / 2, y + h / 2 + 3, wide - 30)
      })
    })
    const [W, H] = [w * 2, h * Math.ceil(list.length / 2)]
    names = signs(
      list.map((l, i): Card => {
        const [x, y] = [(i % 2) * w, Math.floor(i / 2) * h]
        return { at: l.at, high: l.big ? 1.7 : 1.25, wide: w / h, cell: [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H] }
      }),
      sheet,
      [15, 30],
    )
    nameCards = list.map((l) => ({ hit: l.hit, at: new Vector3(...l.at), high: l.big ? 1.7 : 1.25, wide: (l.text.length * 24 + 52) / h }))
    scene.add(names)
  }

  /** Room number, state and how many people, above every room. */
  function roomSigns() {
    dropSign(tags)
    const [w, h, across] = [300, 124, 8]
    const rows = Math.max(1, Math.ceil(site.spots.length / across))
    const scale = Math.min(1, 4096 / (rows * h))
    const sheet = canvas(Math.ceil(w * across * scale), Math.ceil(rows * h * scale), (pen) => {
      pen.scale(scale, scale)
      pen.textBaseline = 'middle'
      site.spots.forEach((s, i) => {
        const tag = state.get(s.id)
        if (!tag) return
        const [x, y] = [(i % across) * w, Math.floor(i / across) * h]
        pen.fillStyle = tag.colour
        pen.beginPath()
        pen.roundRect(x + 3, y + 3, w - 6, h - 6, 20)
        pen.fill()
        pen.strokeStyle = 'rgba(255,255,255,.9)'
        pen.lineWidth = 4
        pen.stroke()
        pen.fillStyle = tag.ink
        pen.font = `700 72px ${font}`
        pen.fillText(s.id, x + 18, y + 43, tag.people ? 172 : 262)
        if (tag.people) {
          const c = x + 214
          pen.beginPath()
          pen.arc(c, y + 29, 12, 0, 7)
          pen.fill()
          pen.beginPath()
          pen.roundRect(c - 19, y + 44, 38, 26, [18, 18, 4, 4])
          pen.fill()
          pen.font = `700 58px ${font}`
          pen.fillText(String(tag.people), x + 240, y + 45, 48)
        }
        pen.font = `600 38px ${font}`
        pen.fillText(tag.state, x + 18, y + 94, w - 36)
      })
    })
    const [W, H] = [w * across, rows * h]
    tags = signs(
      site.spots.map((s, i): Card => {
        const [x, y] = [(i % across) * w, Math.floor(i / across) * h]
        return { at: [s.x, s.y + 2.75, s.z - inside / 2], high: 1.62, wide: w / h, cell: [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H], show: shown(s.id) ? 1 : 0.16 }
      }),
      sheet,
      [15, 46],
    )
    ;(clear ? front : scene).add(tags)
    showTags()
  }

  // ---------- Time of day ----------
  let mode = start.mode
  let weather = start.weather
  let quality = start.quality
  /** Asked to move less, by the device or by the tick box. */
  let steady = start.steady
  /** Seconds the people and cars have stood still for it. */
  let held = 0
  let light: Light = lightAt(hourFor(mode))
  let blend: { from: Light; at: number; sunFrom: Vector3 } | undefined
  let hour = hourFor(mode)
  const sunAt = new Vector3(...sunFrom(hour))
  const drawnSun = new Vector3()
  function applyLight(l: Light) {
    const grey = weather === 'Clear' ? 1 : weather === 'Rain' ? 0.42 : 0.55
    sun.intensity = l.sun * grey
    sun.color.setRGB(...l.sunColour)
    sky.intensity = l.soft * (grey < 1 ? 0.92 : 1)
    sky.color.setRGB(...l.softColour)
    const { uTop, uLow, uStars, uSun, uSunColour, uCloud } = heaven.uniforms
    uTop.value.setRGB(...l.top)
    uLow.value.setRGB(...l.low)
    if (grey < 1) {
      const cloud = new Color('#8d98a5').multiplyScalar(0.18 + 0.72 * Math.min(1, l.soft))
      uTop.value.lerp(cloud, 0.8)
      uLow.value.lerp(cloud, 0.65)
    }
    uStars.value = l.stars * (grey < 1 ? 0 : 1)
    uCloud.value = grey < 1 ? 1.6 : 1
    uSun.value.copy(sunAt)
    uSunColour.value.setRGB(...l.sunColour).multiplyScalar(grey)
    fog.color.copy(uLow.value)
    fog.near = weather === 'Fog' ? 45 : 190
    fog.far = weather === 'Fog' ? 260 : 520
    scene.environmentIntensity = 0.12 + Math.min(1, l.sun / 2.9) * 0.6
    water.uniforms.uLight.value = Math.min(1, l.sun / 2.4 + 0.08)
    // The lamps are lit after dark, and in heavy rain
    dark.value = l.lamps * 0.95
    poolLight.opacity = l.lamps * 0.5
    ;(m.glow as MeshBasicMaterial).color.setScalar(0.5 + l.lamps * 0.75)
    lampMaterial.color.setScalar(0.65 + l.lamps * 0.6)
    aura.opacity = 0.5
    if (lights) lights.visible = l.lamps > 0.02
    rain.visible = weather === 'Rain'
    sun.position.copy(sunAt).normalize().multiplyScalar(150).add(sun.target.position)
    roomLights()
  }
  function roomLights() {
    if (!set) return
    site.spots.forEach((s, i) => {
      const info = rooms.get(s.id)
      const busy = !!info && (info.people > 0 || info.state === 'Housekeeping' || info.state === 'Maintenance')
      roomLit.setX(i, busy ? 0.1 + light.rooms * 0.95 : 0.1)
    })
    roomLit.needsUpdate = true
    ;(set.lamp.material as MeshBasicMaterial).color.setScalar(0.62 + light.lamps * 0.6)
  }
  /** Once a second is enough, except while it changes from day to night. */
  function sunMoves(now: number) {
    const target = hourFor(mode)
    const wanted = lightAt(target)
    if (blend) {
      const t = Math.min(1, (now - blend.at) / 2600)
      const eased = t * t * (3 - 2 * t)
      light = mixLight(blend.from, wanted, eased)
      sunAt.copy(blend.sunFrom).lerp(new Vector3(...sunFrom(target)), eased)
      if (t === 1) blend = undefined
    } else {
      light = wanted
      sunAt.set(...sunFrom(target))
    }
    if (Math.abs(target - hour) > 0.004) {
      hour = target
      life.setHour(hour, light.lamps)
    }
    applyLight(light)
    if (drawnSun.distanceTo(sunAt) > (blend ? 0.12 : 0.012)) {
      drawnSun.copy(sunAt)
      renderer.shadowMap.needsUpdate = true
    }
  }

  function setQuality(next: Quality) {
    quality = next
    const { sharp, shadow, living } = settings[next]
    renderer.setPixelRatio(Math.min(sharp, next === 'High' ? devicePixelRatio * 1.25 : sharp))
    if (sun.shadow.mapSize.x !== shadow) {
      sun.shadow.mapSize.set(shadow, shadow)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    }
    crowd.shadows(living)
    for (const c of [cars[0], cars[1], bikes]) c.castShadow = living
    if (host.clientWidth) renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.shadowMap.needsUpdate = true
  }

  // ---------- Camera ----------
  let flight: { from: Vector3; to: Vector3; lookFrom: Vector3; lookTo: Vector3; at: number; long: number } | undefined
  let viewName: ViewName = 'iso'
  let touring = false
  let touched = false
  const walk = { at: new Vector3(gate.x - 2, 1.68, 46), turn: Math.PI, nod: 0, keys: new Set<string>() }
  const fly = (to: Vector3, lookTo: Vector3, long = 1300) => {
    flight = { from: camera.position.clone(), to, lookFrom: controls.target.clone(), lookTo, at: performance.now(), long: steady ? 1 : long }
  }
  /** Where to stand and look so that all these points are in the picture, seen from this side. */
  function fit(points: Vector3[], way: Vector3, room = 1.04): [Vector3, Vector3] {
    const half = Math.tan((camera.fov * Math.PI) / 360)
    const back = way.normalize()
    const right = new Vector3(0, 1, 0).cross(back).normalize()
    const over = back.clone().cross(right)
    const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length)
    let away = 10
    for (let i = 0; i < 6; i++) {
      away = 5
      const [x, y] = [[Infinity, -Infinity], [Infinity, -Infinity]]
      const from = points.map((p) => p.clone().sub(middle))
      for (const p of from) away = Math.max(away, back.dot(p) + (Math.abs(right.dot(p)) * room) / (half * camera.aspect), back.dot(p) + (Math.abs(over.dot(p)) * room) / half)
      for (const p of from) {
        const deep = away - back.dot(p)
        for (const [ends, side] of [[x, right.dot(p) / deep], [y, over.dot(p) / deep]] as const) {
          ends[0] = Math.min(ends[0], side)
          ends[1] = Math.max(ends[1], side)
        }
      }
      middle.addScaledVector(right, ((x[0] + x[1]) / 2) * away).addScaledVector(over, ((y[0] + y[1]) / 2) * away)
    }
    return [back.multiplyScalar(away).add(middle), middle]
  }
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => new Vector3(x, y, z))))
  const roomBoxes = (own = site.spots) => own.flatMap((s) => box(s.x - 2.5, s.x + 2.5, s.y, s.y + 5.4, s.z - 2.8, s.z + 4.5))
  function viewFor(name: ViewName): [Vector3, Vector3] {
    const all = [...roomBoxes(), ...box(-36, pool.x + 11, 0, 1, 12, 34)]
    if (name === 'bird') return fit([...all, ...box(-38, pool.x + 12, 0, 1, 12, 46)], new Vector3(0, 1, 0.12))
    if (name === 'front') return fit(all, new Vector3(0, 0.3, 1))
    return fit(all, new Vector3(-0.24, 0.72, 1), 1.02)
  }
  function look(name: ViewName) {
    viewName = name
    touched = false
    controls.enabled = name !== 'walk'
    camera.fov = name === 'walk' ? 60 : 30
    camera.updateProjectionMatrix()
    if (name === 'walk') {
      flight = undefined
      touring = false
      controls.autoRotate = false
      walk.at.set(gate.x - 9, 1.68, 34)
      walk.turn = Math.PI
      walk.nod = 0
      return
    }
    fly(...viewFor(name))
  }
  function whole() {
    const width = site.x1 - site.x0
    const deep = 56 - site.back
    sun.target.position.set(0, 0, (54 + site.back) / 2)
    const reach = Math.hypot(width, deep) / 2 + 4
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 330 })
    sun.shadow.camera.updateProjectionMatrix()
    sun.target.updateMatrixWorld()
    controls.maxDistance = 330
    const [to, at] = viewFor('iso')
    camera.position.copy(to)
    controls.target.copy(at)
    controls.update()
  }
  function focus(t: Target) {
    if (viewName === 'walk') look('iso')
    const spot = t.room ? site.spots.find((s) => s.id === t.room) : undefined
    if (spot) {
      const { x, y, z } = spot
      fly(...(t.inside ? fit(box(x - 2.3, x + 2.3, y, y + 2, z - 2.7, z + 2.7), new Vector3(-0.1, 0.85, 1)) : fit(box(x - 7, x + 7, y, y + 3.6, z - 3, z + 5), new Vector3(-0.12, 0.75, 1))))
    } else if (t.place) {
      const p = areas[t.place]
      fly(...fit(box(p.x - p.wide / 2, p.x + p.wide / 2, 0, 3.4, p.z - p.deep / 2, p.z + p.deep / 2 + 4), new Vector3(-0.12, 0.8, 1)))
    } else if (t.block) {
      const own = site.spots.filter((s) => s.block === t.block && (t.floor === undefined || t.floor < 0 || s.floor === t.floor))
      if (!own.length) return
      fly(...fit(roomBoxes(own), new Vector3(0, 0.72, 1)))
    }
    touched = true
  }
  const zoom = (by: number) => {
    const to = camera.position.clone().sub(controls.target).multiplyScalar(by).clampLength(controls.minDistance, controls.maxDistance).add(controls.target)
    fly(to, controls.target.clone(), 350)
    touched = true
  }
  controls.addEventListener('start', () => {
    flight = undefined
    touched = true
  })
  const heading = new Vector3()
  function stroll(dt: number) {
    const k = walk.keys
    const [forward, turn] = [(k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0), (k.has('left') ? 1 : 0) - (k.has('right') ? 1 : 0)]
    walk.turn += turn * dt * 1.5
    if (forward) {
      const [x, z] = [walk.at.x + Math.sin(walk.turn) * forward * dt * 4.2, walk.at.z + Math.cos(walk.turn) * forward * dt * 4.2]
      const free = (a: number, b: number) => a > site.x0 - 8 && a < site.x1 + 8 && b < 66 && b > site.back - 12 && !land?.walls.some(([x0, x1, z0, z1]) => a > x0 - 0.35 && a < x1 + 0.35 && b > z0 - 0.35 && b < z1 + 0.35)
      // Along a wall rather than stuck on it
      if (free(x, walk.at.z)) walk.at.x = x
      if (free(walk.at.x, z)) walk.at.z = z
    }
    camera.position.copy(walk.at)
    heading.set(Math.sin(walk.turn) * Math.cos(walk.nod), Math.sin(walk.nod), Math.cos(walk.turn) * Math.cos(walk.nod)).add(walk.at)
    camera.lookAt(heading)
    controls.target.copy(heading)
  }

  // ---------- One picture ----------
  const [q, up, scale, place, mat, turned, tilt] = [new Quaternion(), new Vector3(0, 1, 0), new Vector3(1, 1, 1), new Vector3(), new Matrix4(), new Matrix4(), new Matrix4()]
  const colour = new Color()
  let hovered: Hit = {}
  let chosen: string | undefined
  let chosenRoom: string | undefined
  let flash = 0

  function drawMoving(dt: number) {
    const people = [...life.agents.values()]
    let n = 0
    const spotOf = (a: Person) => (a.room ? index.get(a.room) : undefined)
    for (const a of people) {
      const s = spotOf(a)
      // As bright as where they stand
      const inRoom = s !== undefined && Math.abs(a.at.x - site.spots[s].x) < 2.4 && a.at.y > site.spots[s].y - 0.1 && Math.abs(a.at.z - site.spots[s].z) < 4.4
      a.lit = inRoom ? roomLit.getX(s) : a.at.z > 14 && a.at.z < 26 && Math.abs(a.at.x) < 37 ? 0.6 : 0.3
      if (a.hidden || a.doing === 'sleep' || a.doing === 'rest' || a.doing === 'lounge' || n >= 180) continue
      const wide = a.look.height * 0.95
      under.setMatrixAt(n++, mat.makeScale(wide, 1, wide).setPosition(a.at.x, a.at.y + 0.045, a.at.z))
    }
    crowd.draw(people)
    let [c, b, l] = [0, 0, 0]
    let [asleep, onFloor] = [0, 0]
    for (const a of people) {
      if (a.hidden || a.doing !== 'sleep') continue
      mat.compose(a.at, q.setFromAxisAngle(up, a.turn), scale.setScalar(a.look.height))
      covers.setMatrixAt(asleep, mat)
      covers.setColorAt(asleep++, colour.set(blankets[(a.index ?? 0) % blankets.length]))
      if ((a.index ?? 0) > 2) mattresses.setMatrixAt(onFloor++, mat)
    }
    covers.count = asleep
    mattresses.count = onFloor
    if (covers.instanceColor) covers.instanceColor.needsUpdate = true
    for (const car of life.vehicles.values()) {
      mat.compose(place.copy(car.at), q.setFromAxisAngle(up, car.turn), scale.setScalar(1))
      if (car.bike) {
        bikes.setMatrixAt(b++, mat)
      } else {
        for (const part of cars) part.setMatrixAt(c, mat)
        cars[0].setColorAt(c++, colour.set(car.colour))
      }
      if (n < 220) under.setMatrixAt(n++, turned.makeScale(car.bike ? 1.2 : 2.9, 1, car.bike ? 2.6 : 5.6).premultiply(tilt.makeRotationY(car.turn)).setPosition(car.at.x, 0.05, car.at.z))
      if (car.lights && light.lamps > 0.15 && l < 40) beams.setMatrixAt(l++, turned.makeScale(4.4, 1, 11).premultiply(tilt.makeRotationY(car.turn)).setPosition(car.at.x + Math.sin(car.turn) * 6.6, 0.07, car.at.z + Math.cos(car.turn) * 6.6))
    }
    for (const part of cars) part.count = c
    bikes.count = b
    beams.count = l
    under.count = n
    for (const mesh of [...cars, bikes, beams, under, covers, mattresses]) mesh.instanceMatrix.needsUpdate = true
    if (cars[0].instanceColor) cars[0].instanceColor.needsUpdate = true

    // Birds go over now and then, by day
    const round_ = time.value % 46
    const flying = light.lamps < 0.4 && round_ < 24
    wings.visible = flying
    if (flying) {
      let w = 0
      for (let i = 0; i < 11; i++) {
        const [x, y, z] = [-110 + round_ * 9.5 - (i % 6) * 2.1 - Math.floor(i / 6) * 1.2, 25 + Math.sin(time.value * 0.5 + i) * 0.7 + (i % 3), -14 + (i % 6) * (i > 5 ? 1.9 : -1.9) + Math.sin(time.value * 0.21) * 8]
        const flap = Math.sin(time.value * 8 + i * 1.7) * 0.6
        for (const side of [0, Math.PI]) wings.setMatrixAt(w++, mat.makeRotationY(side + Math.PI / 2).multiply(turned.makeRotationZ(flap)).setPosition(x, y, z))
      }
      wings.count = w
      wings.instanceMatrix.needsUpdate = true
    }
    if (rain.visible) {
      const p = rainShape.getAttribute('position')
      const drop = dt * 34
      for (let i = 0; i < p.count; i += 2) {
        let y = p.getY(i) - drop
        if (y < 0) y += 60
        p.setY(i, y)
        p.setY(i + 1, y + 1.1)
      }
      p.needsUpdate = true
      rain.position.set(controls.target.x, 0, controls.target.z)
    }
    if (set) drawRooms(dt, people)
  }

  let index = new Map<string, number>()
  const near = new Set<number>()
  function drawRooms(dt: number, people: Person[]) {
    const s = set!
    near.clear()
    const doing = new Map<number, Set<string>>()
    for (const a of people) {
      if (a.hidden) continue
      if (a.doing === 'go' && a.at.z < 8) {
        // Doors open for whoever comes near
        for (let i = 0; i < site.spots.length; i++) {
          const r = site.spots[i]
          if (Math.abs(a.at.x - r.x - doorAt) < 1.1 && Math.abs(a.at.z - r.z - inside / 2) < 1.25 && Math.abs(a.at.y - r.y) < 0.6) near.add(i)
        }
      }
      const i = a.room === undefined ? undefined : index.get(a.room)
      if (i === undefined) continue
      ;(doing.get(i) ?? doing.set(i, new Set()).get(i)!).add(a.doing)
    }
    spin += dt * 5.5
    site.spots.forEach((r, i) => {
      doors[i] += ((near.has(i) ? 1.45 : 0) - doors[i]) * Math.min(1, dt * 5)
      s.door.setMatrixAt(i, mat.makeRotationY(-Math.PI + doors[i]).setPosition(r.x + 1.98, r.y, r.z + inside / 2))
      const info = rooms.get(r.id)
      const used = !!info?.people
      s.fan.setMatrixAt(i, used ? mat.makeRotationY(spin + i).setPosition(r.x + 0.2, r.y + 2.72, r.z + 0.9) : none)
      s.works.setMatrixAt(i, info?.state === 'Maintenance' ? mat.makeTranslation(r.x - 0.35, r.y, r.z + 1.35) : none)
      const watching = doing.get(i)?.has('tv')
      const flicker = 0.75 + 0.25 * Math.sin(time.value * 2.3 + i * 5) * Math.sin(time.value * 5.1 + i)
      s.screen.setColorAt(i, watching ? colour.setHSL(0.52 + 0.12 * Math.sin(Math.floor(time.value / 4) * 2.1 + i), 0.55, 0.42 * flicker + 0.15) : colour.set('#0d0f12'))
      s.cart.setMatrixAt(i, info?.state === 'Housekeeping' ? mat.makeTranslation(r.x - 0.55, r.y, r.z + inside / 2 + 0.75) : none)
    })
    for (const mesh of [s.door, s.fan, s.cart, s.works]) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.frustumCulled = false
    }
    s.screen.instanceColor!.needsUpdate = true
  }

  function drawMarks(now: number) {
    const room = hovered.room ?? chosenRoom
    const i = room === undefined ? undefined : index.get(room)
    frame.visible = i !== undefined && !hovered.person
    if (i !== undefined) {
      const r = site.spots[i]
      frame.position.set(r.x, r.y, r.z)
      haze.material.opacity = now < flash ? 0.1 + 0.25 * (0.5 + 0.5 * Math.sin(now / 130)) : 0.08
    }
    const a = life.agents.get(hovered.person?.id ?? chosen ?? '')
    ring.visible = !!a && !a.hidden
    if (a) {
      ring.position.set(a.at.x, a.at.y + 0.05, a.at.z)
      auraMesh.position.set(0, a.doing === 'sleep' ? 0.3 : 0.9 * a.look.height, 0)
      auraMesh.quaternion.copy(camera.quaternion)
    }
    frame.position.y += 0.001
  }

  // ---------- One floor in focus ----------
  const blur = createBlur(renderer)
  /** Room numbers of the chosen floor stay sharp, in front of the blur. */
  const front = new Scene()
  let clear: { block: string; floor: number } | undefined
  let clearBox: Box3 | undefined
  let clarity = 0
  const floorBox = (own: Site['spots'], from = -inside / 2 - 0.3) => {
    const b = new Box3()
    for (const s of own) b.expandByPoint(p3.set(s.x - pitch / 2, s.y - 0.12, s.z + from)).expandByPoint(p3.set(s.x + pitch / 2, s.y + rise - 0.3, s.z + inside / 2 + gallery + 0.05))
    return b
  }
  const onFloor = (f: { block: string; floor: number }) => site.spots.filter((s) => s.block === f.block && s.floor === f.floor)
  function focusFloor() {
    const own = clear && onFloor(clear)
    if (own?.length) clearBox = floorBox(own)
    else clear = undefined
    for (const t of [tags, badgeSigns]) if (t) (clear ? front : scene).add(t)
    showTags()
  }
  function showTags() {
    const own = badgeSigns?.geometry.getAttribute('show')
    if (own) {
      badgeCards.forEach(({ badge: { room } }, i) => [0, 1, 2, 3].forEach((k) => own.setX(i * 4 + k, room ? (shown(room) ? 1 : 0) : clear ? 0 : 1)))
      own.needsUpdate = true
    }
    const show = tags?.geometry.getAttribute('show')
    if (!show) return
    site.spots.forEach((s, i) => [0, 1, 2, 3].forEach((k) => show.setX(i * 4 + k, shown(s.id) ? 1 : clear ? 0 : 0.16)))
    show.needsUpdate = true
  }

  let raf = 0
  let last = performance.now()
  let slowFor = 0
  let lightAt_ = 0
  let shadowTick = 0
  function tick(now: number) {
    raf = requestAnimationFrame(tick)
    const gap = 1000 / settings[quality].frames
    const waited = now - last
    if (waited < gap - 4) return
    last = now - Math.min(gap / 2, Math.max(0, waited - gap))
    const dt = Math.min(0.1, waited / 1000)
    time.value += dt
    if (blend || now > lightAt_) {
      tellTime()
      sunMoves(now)
      lightAt_ = now + 1000
    }
    if (!steady) life.update(dt)
    else if ((held += dt) >= 15) {
      // Moving less: people and cars take their new places four times a minute, in one go, and are never seen on the way
      for (let left = held; left > 0; left -= 0.1) life.update(Math.min(0.1, left))
      held = 0
    }
    drawMoving(dt)
    if (viewName === 'walk') stroll(dt)
    else {
      if (flight) {
        const t = Math.min(1, (now - flight.at) / flight.long)
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
        camera.position.lerpVectors(flight.from, flight.to, eased)
        controls.target.lerpVectors(flight.lookFrom, flight.lookTo, eased)
        if (t === 1) flight = undefined
      }
      controls.autoRotate = touring && !flight
      controls.autoRotateSpeed = 0.9
      controls.update(dt)
      if (camera.position.y < 1.2) camera.position.y = 1.2
    }
    drawMarks(now)
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, host.clientHeight)
    for (const s of [tags, names, gateSign, badgeSigns]) if (s) s.material.uniforms.uPixel.value = pixel
    // People and cars throw a real shadow only where the computer can afford it
    if (settings[quality].living && ++shadowTick % 2 === 0) renderer.shadowMap.needsUpdate = true
    clarity = Math.max(0, Math.min(1, clarity + (clear ? dt : -dt) * 3))
    if (clarity && clearBox) blur.render(scene, front, camera, clearBox, clarity, quality !== 'Low')
    else {
      if (clearBox) blur.drop()
      clearBox = undefined
      renderer.render(scene, camera)
    }
    if (waited < 900) {
      slowFor = waited > 62 ? slowFor + waited : Math.max(0, slowFor - waited * 0.7)
      if (slowFor > 5000 && quality !== 'Low') {
        slowFor = 0
        setQuality(quality === 'High' ? 'Medium' : 'Low')
        events.onSlow(quality)
      }
    }
  }

  const resized = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (touched || viewName === 'walk') return
    const [to, at] = viewFor(viewName)
    flight = undefined
    camera.position.copy(to)
    controls.target.copy(at)
  })

  // ---------- Pointing ----------
  const ray = new Raycaster()
  const spot = new Vector2()
  const p3 = new Vector3()
  const onScreen = (x: number, y: number, z: number) => {
    p3.set(x, y, z).project(camera)
    return p3.z > 1 ? undefined : { x: ((p3.x + 1) / 2) * view.clientWidth, y: ((1 - p3.y) / 2) * view.clientHeight }
  }
  function under_(x: number, y: number): Hit {
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, view.clientHeight)
    for (const card of badgeCards) {
      const { room, place } = card.badge
      if (room ? !shown(room) : clear) continue
      const s = badgeOnScreen(card)
      if (s && Math.hypot(s.x - x, s.y - y) < s.r) return { room, place, alert: true }
    }
    // A person first: they are small, so being near is enough
    let best: { a: Person; far: number } | undefined
    for (const a of life.agents.values()) {
      if (a.hidden || (clear && !(a.room && shown(a.room)))) continue
      const s = onScreen(a.at.x, a.at.y + (a.doing === 'sleep' ? 0.2 : 0.85 * a.look.height), a.at.z)
      if (!s) continue
      const high = (0.9 * a.look.height) / (camera.position.distanceTo(a.at) * pixel)
      const reach = Math.max(8, high * 0.95)
      const far = Math.hypot((s.x - x) * 1.35, s.y - y)
      if (far < reach && (!best || far < best.far)) best = { a, far }
    }
    spot.set((x / view.clientWidth) * 2 - 1, 1 - (y / view.clientHeight) * 2)
    ray.setFromCamera(spot, camera)
    const [room] = set ? ray.intersectObject(set.pick, false) : []
    const id = room?.instanceId === undefined ? undefined : site.spots[room.instanceId].id
    if (best && (!id || best.a.room === id || !best.a.room || best.far < 8)) return { person: best.a, room: best.a.room }
    for (const n of nameCards) {
      const s = onScreen(n.at.x, n.at.y, n.at.z)
      if (!s || (!n.hit.place && !n.hit.floor)) continue
      const high = Math.min(30, Math.max(15, n.high / (camera.position.distanceTo(n.at) * pixel)))
      if (Math.abs(s.x - x) < (high * n.wide) / 2 && y < s.y && y > s.y - high) return n.hit
    }
    if (id) {
      if (shown(id)) return { room: id }
      const s = site.spots[room.instanceId!]
      // A blurred floor is chosen by clicking on it
      return clear && (s.block !== clear.block || s.floor !== clear.floor) ? { floor: { block: s.block, floor: s.floor } } : {}
    }
    for (const { name, mesh } of places) if (ray.intersectObject(mesh, false).length) return { place: name }
    // The walk in front of the rooms stands for the whole floor
    for (const { at, hit } of walks) if (ray.ray.intersectBox(at, p3)) return { floor: hit }
    return {}
  }
  let down: { x: number; y: number; id: number } | undefined
  let pointer: { x: number; y: number } | undefined
  let pointing = 0
  let lastTap: { room: string; at: number } | undefined
  let waiting: ReturnType<typeof setTimeout> | undefined
  const local = (e: MouseEvent) => {
    const box = view.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const showHover = () => {
    pointing = 0
    if (!pointer) return
    hovered = under_(pointer.x, pointer.y)
    view.style.cursor = hovered.person || hovered.room || hovered.place || hovered.floor ? 'pointer' : 'grab'
    events.onHover(hovered, pointer.x, pointer.y)
  }
  const leave = () => {
    pointer = undefined
    hovered = {}
    events.onHover({}, 0, 0)
  }
  const onMove = (e: PointerEvent) => {
    if (down && viewName === 'walk' && e.pointerId === down.id) {
      walk.turn -= e.movementX * 0.0045
      walk.nod = Math.max(-0.7, Math.min(0.6, walk.nod - e.movementY * 0.0035))
    }
    if (e.buttons || e.pointerType === 'touch') {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) down.id = viewName === 'walk' ? down.id : -1
      if (pointer) leave()
      return
    }
    pointer = local(e)
    pointing ||= requestAnimationFrame(showHover)
  }
  const onDown = (e: PointerEvent) => {
    down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : undefined
  }
  const onUp = (e: PointerEvent) => {
    const was = down
    down = undefined
    if (!was || was.id < 0 || Math.hypot(e.clientX - was.x, e.clientY - was.y) > 8) return
    const { x, y } = local(e)
    const hit = under_(x, y)
    clearTimeout(waiting)
    if (hit.room && !hit.person) {
      const now = performance.now()
      if (lastTap?.room === hit.room && now - lastTap.at < 420) {
        lastTap = undefined
        events.onEnter(hit.room)
        return
      }
      lastTap = { room: hit.room, at: now }
      // A second click soon after means going inside instead
      waiting = setTimeout(() => events.onPick(hit), 260)
    } else events.onPick(hit)
  }
  const onLost = (e: Event) => {
    e.preventDefault()
    events.onLost()
  }
  const keyOf: Record<string, string> = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' }
  const onKey = (e: KeyboardEvent) => {
    const key = keyOf[e.code]
    if (!key || viewName !== 'walk' || (e.target instanceof HTMLElement && e.target.closest('input, select, textarea, dialog'))) return
    e.preventDefault()
    if (e.type === 'keydown') walk.keys.add(key)
    else walk.keys.delete(key)
  }
  const still = () => walk.keys.clear()
  view.addEventListener('pointermove', onMove)
  view.addEventListener('pointerleave', leave)
  view.addEventListener('pointerdown', onDown)
  view.addEventListener('pointerup', onUp)
  view.addEventListener('webglcontextlost', onLost)
  addEventListener('keydown', onKey)
  addEventListener('keyup', onKey)
  addEventListener('blur', still)

  setQuality(quality)
  resized.observe(host)
  raf = requestAnimationFrame(tick)

  return {
    build(layout: Block[]) {
      build(layout)
      index = new Map(site.spots.map((s, i) => [s.id, i]))
      hour = hourFor(mode)
      life.setHour(hour, lightAt(hour).lamps)
      sunMoves(performance.now())
    },
    nameGate,
    setBadges(next: Badge[]) {
      if (JSON.stringify(next) === JSON.stringify(badges)) return
      badges = next
      drawBadges()
    },
    tellToday,
    sync(next: Map<string, RoomInfo>, tag: Map<string, Tag>, parties: Party[], seen: Seen, before: Seen | undefined) {
      rooms = next
      const changed = JSON.stringify([...tag]) !== JSON.stringify([...state])
      state = tag
      life.sync(next, parties, seen, before)
      roomLights()
      if (!changed && tags) return
      site.spots.forEach((s, i) => set?.edge.setColorAt(i, colour.set(tag.get(s.id)?.colour ?? '#888')))
      if (set?.edge.instanceColor) set.edge.instanceColor.needsUpdate = true
      roomSigns()
    },
    show(next: (room: string) => boolean) {
      shown = next
      showTags()
    },
    /** The other floors go out of focus. With none, everything is clear again. */
    only(floor: { block: string; floor: number } | undefined) {
      clear = floor
      focusFloor()
    },
    setMode(next: Mode) {
      if (next === mode) return
      blend = { from: light, at: performance.now(), sunFrom: sunAt.clone() }
      mode = next
    },
    setWeather(next: Weather) {
      weather = next
      applyLight(light)
    },
    setQuality,
    setSteady(next: boolean) {
      steady = next
    },
    look,
    focus,
    zoom,
    tour(on: boolean) {
      touring = on
      if (on && viewName === 'walk') look('iso')
    },
    press(key: 'up' | 'down' | 'left' | 'right', on: boolean) {
      if (on) walk.keys.add(key)
      else walk.keys.delete(key)
    },
    choose(person: string | undefined, room: string | undefined, blink = false) {
      chosen = person
      chosenRoom = room
      if (blink) flash = performance.now() + 4000
    },
    doing: (a: Person) => life.doingNow(a),
    /** For checking only: who is drawn, and where a room or a person is on the screen. */
    people: () => [...life.agents.values()].map((a) => ({ id: a.id, room: a.room, title: a.title, doing: life.doingNow(a), hidden: a.hidden, at: a.at.toArray() })),
    vehicles: () => life.vehicles.size,
    badges: () => badgeCards.map((card) => ({ ...card.badge, ...badgeOnScreen(card) })),
    whereIs(what: { room?: string; person?: string }) {
      const r = site.spots.find((s) => s.id === what.room)
      const a = life.agents.get(what.person ?? '')
      camera.updateMatrixWorld()
      return r ? onScreen(r.x, r.y + 0.4, r.z + 1.6) : a && !a.hidden ? onScreen(a.at.x, a.at.y + 0.85 * a.look.height, a.at.z) : undefined
    },
    stop() {
      cancelAnimationFrame(raf)
      cancelAnimationFrame(pointing)
      clearTimeout(waiting)
      resized.disconnect()
      controls.dispose()
      removeEventListener('keydown', onKey)
      removeEventListener('keyup', onKey)
      removeEventListener('blur', still)
      view.removeEventListener('webglcontextlost', onLost)
      crowd.stop()
      land?.stop()
      dropSign(tags)
      blur.stop()
      dropSign(names)
      dropSign(badgeSigns)
      badgeSigns = undefined
      dropSign(gateSign)
      gateSign = undefined
      scene.traverse((o) => {
        if (o instanceof InstancedMesh) o.dispose()
        if (o instanceof Mesh) {
          o.geometry.dispose()
          ;(o.material as Material).dispose()
        }
      })
      for (const t of [...Object.values(pictures), round, dial]) t.dispose()
      scene.environment?.dispose()
      sun.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      view.remove()
    },
  }
}
export type World = ReturnType<typeof createWorld>
