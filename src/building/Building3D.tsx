import { Maximize, Minimize, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { looks, type Look, type RoomNow } from '../property.ts'
import { lookStyle } from '../roomLook.ts'
import type { Block } from '../types.ts'
import { type Aim, type BuildingScene, createScene } from './scene.ts'

type Props = {
  layout: Block[]
  rooms: Map<string, RoomNow>
  shown: (room: string) => boolean
  aim: Aim
  /** What the card beside the pointer says about a room. */
  card: (room: RoomNow) => ReactNode
  onPick: (room: string) => void
  onAim: (aim: Aim) => void
  onFail: () => void
  /** What fills the screen in full-screen mode. */
  full: RefObject<HTMLElement | null>
}

const tool = 'grid size-11 place-items-center rounded-lg border border-stone-200 bg-white text-stone-700 shadow-sm hover:bg-stone-100'

export default function Building3D({ layout, rooms, shown, aim, card, onPick, onAim, onFail, full }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const icons = useRef<HTMLDivElement>(null)
  const scene = useRef<BuildingScene>(null)
  const [pictures, setPictures] = useState<Record<Look, HTMLImageElement>>()
  const [over, setOver] = useState<{ room: string; beside: CSSProperties }>()
  const [isFull, setIsFull] = useState(false)

  // The status icons, as pictures the number plates can be painted with
  useEffect(() => {
    let gone = false
    const drawn = looks.map(async (look, i) => {
      const image = new Image()
      image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(icons.current!.children[i]))}`
      await image.decode()
      return [look, image] as const
    })
    void Promise.all(drawn).then((all) => !gone && setPictures(Object.fromEntries(all) as Record<Look, HTMLImageElement>))
    return () => {
      gone = true
    }
  }, [])

  const hover = useEffectEvent((room: string | undefined, x: number, y: number) => {
    const { clientWidth: width, clientHeight: height } = host.current!
    // On whichever side of the pointer has room for it
    const beside = {
      ...(x < width / 2 ? { left: x + 18 } : { right: width - x + 18 }),
      ...(y < height / 2 ? { top: Math.max(8, y - 30) } : { bottom: Math.max(8, height - y - 30) }),
    }
    setOver(room ? { room, beside } : undefined)
  })
  const pick = useEffectEvent(onPick)
  const floor = useEffectEvent((block: string, at: number) => onAim({ block, floor: at }))
  const fail = useEffectEvent(onFail)
  useLayoutEffect(() => {
    try {
      scene.current = createScene(host.current!, { onHover: hover, onPick: pick, onFloor: floor, onLost: fail })
    } catch {
      fail()
      return
    }
    return () => {
      scene.current?.stop()
      scene.current = null
    }
  }, [])

  // Built again only when rooms are added or moved, not every time a record is saved
  const shape = JSON.stringify(layout)
  useEffect(() => scene.current?.build(JSON.parse(shape)), [shape])
  useEffect(() => {
    if (!pictures) return
    scene.current?.paint((id) => {
      const look = rooms.get(id)!.look
      const { colour, ink } = lookStyle[look]
      return { colour, ink, word: look, icon: pictures[look] }
    }, shown)
  }, [pictures, rooms, shown, shape])
  // The card is about where the pointer was before the rooms changed
  const [last, setLast] = useState(() => shown)
  if (last !== shown) {
    setLast(() => shown)
    setOver(undefined)
  }
  const { block, floor: level, room } = aim
  useEffect(() => {
    scene.current?.focus({ block, floor: level, room })
    scene.current?.highlight(room)
  }, [block, level, room])

  useEffect(() => {
    const changed = () => setIsFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  const hovered = over && rooms.get(over.room)
  return (
    <div className="relative h-full overflow-hidden rounded-xl border border-stone-200 bg-[#eef1f5]">
      <div ref={host} role="img" aria-label="The rooms in 3D. The floor view and grid view show the same rooms as buttons." className="absolute inset-0 touch-none" />
      <div ref={icons} hidden>
        {looks.map((look) => {
          const { Icon, ink } = lookStyle[look]
          return <Icon key={look} color={ink} size={80} strokeWidth={2.4} />
        })}
      </div>
      {!pictures && <Loading />}
      <div className="absolute top-3 right-3 flex gap-2">
        <button type="button" className={tool} aria-label="Zoom in" title="Zoom in" onClick={() => scene.current?.zoom(0.7)}>
          <ZoomIn aria-hidden className="size-5" />
        </button>
        <button type="button" className={tool} aria-label="Zoom out" title="Zoom out" onClick={() => scene.current?.zoom(1.4)}>
          <ZoomOut aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label="Reset view"
          title="Reset view"
          onClick={() => {
            onAim({})
            scene.current?.focus({})
          }}
        >
          <RotateCcw aria-hidden className="size-5" />
        </button>
        {document.fullscreenEnabled && (
          <button
            type="button"
            className={tool}
            aria-label={isFull ? 'Leave full screen' : 'Full screen'}
            title={isFull ? 'Leave full screen' : 'Full screen'}
            onClick={() => void (isFull ? document.exitFullscreen() : full.current?.requestFullscreen())}
          >
            {isFull ? <Minimize aria-hidden className="size-5" /> : <Maximize aria-hidden className="size-5" />}
          </button>
        )}
      </div>
      {over && hovered && (
        <div
          className="pointer-events-none absolute z-10 w-72 rounded-xl border border-stone-200 bg-white p-4 shadow-xl"
          style={over.beside}
        >
          {card(hovered)}
        </div>
      )}
    </div>
  )
}

export function Loading() {
  return (
    <div role="status" className="absolute inset-0 grid place-items-center bg-[#eef1f5]">
      <p className="flex items-center gap-3 font-medium text-stone-700">
        <span aria-hidden className="size-6 animate-spin rounded-full border-3 border-stone-300 border-t-primary" />
        Getting the building ready…
      </p>
    </div>
  )
}
