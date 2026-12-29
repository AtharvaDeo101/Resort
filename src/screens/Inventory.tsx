import {
  Bath,
  Bed,
  BedDouble,
  Candy,
  Coffee,
  FlameKindling,
  GlassWater,
  Leaf,
  Lightbulb,
  type LucideIcon,
  Package,
  SoapDispenserDroplet,
  Toilet,
  WashingMachine,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { addStockItem, can, recordStock, shortDate, stockLeft } from '../rules.ts'
import { Ticks } from '../filters.tsx'
import { PAGE_SIZE, usePages } from '../pages.ts'
import type { StockItem, StockMovement } from '../types.ts'
import { Button, ErrorNote, Field, Input, Label, Page, PageButtons, Popup, PopupButtons, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

type Reason = StockMovement['reason']

// A starting item's photo is src/assets/stock/<its name>.jpg, such as "Bath towels.jpg" or bath-towels.jpg.
const photoKey = (name: string) => name.toLowerCase().replaceAll(' ', '-')
const photos: Record<string, string> = {}
for (const [path, url] of Object.entries(
  import.meta.glob<string>('../assets/stock/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' }),
))
  photos[photoKey(path.split('/').at(-1)!.split('.')[0])] = url
photos['bath-soap'] ??= photos.soap // the file is named soap.jpg

/** Shown until an item has a photo. */
const drawings: Record<string, LucideIcon> = {
  'Bath towels': Bath,
  'Bed sheets': BedDouble,
  'Pillow covers': Bed,
  'Shampoo sachets': SoapDispenserDroplet,
  'Toilet rolls': Toilet,
  'Drinking water': GlassWater,
  'Tea bags': Leaf,
  'Coffee sachets': Coffee,
  'Sugar sachets': Candy,
  'Laundry powder': WashingMachine,
  'Light bulbs': Lightbulb,
  Firewood: FlameKindling,
}

/** The name is right beside it, so screen readers skip the picture. */
function Picture({ item: { name, photo: added } }: { item: StockItem }) {
  const photo = added ?? photos[photoKey(name)]
  const Drawing = drawings[name] ?? Package
  const box = 'size-24 shrink-0 sm:size-28 rounded-lg border border-stone-200'
  return photo ? (
    <img src={photo} alt="" loading="lazy" className={`${box} bg-white object-cover`} />
  ) : (
    <span className={`${box} grid place-items-center bg-primary-50 text-primary`}>
      <Drawing aria-hidden className="size-12" strokeWidth={1.5} />
    </span>
  )
}

export default function Inventory(props: ScreenProps) {
  const { data } = props
  const [recording, setRecording] = useState<StockItem | null>(null)
  const [adding, setAdding] = useState(false)
  const [historyId, setHistoryId] = useState('')
  const items = data.stockItems
    .map((item) => ({ item, left: stockLeft(data, item.id) }))
    .map((x) => ({ ...x, low: x.left <= x.item.lowStockLevel }))
    .toSorted((a, b) => Number(b.low) - Number(a.low) || a.item.name.localeCompare(b.item.name))
  const low = items.filter((x) => x.low).length

  // Nothing ticked in a group means everything in it
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches)
  const [search, setSearch] = useState('')
  const [levels, setLevels] = useState<string[]>([])
  const [units, setUnits] = useState<string[]>([])
  const levelOf = (x: { low: boolean }) => (x.low ? 'Low' : 'Enough')
  const shown = items.filter(
    (x) =>
      x.item.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (!levels.length || levels.includes(levelOf(x))) &&
      (!units.length || units.includes(x.item.unitOfMeasure)),
  )
  // An item just added opens the page it is on, until something is filtered
  const [added, setAdded] = useState('')
  const filtered = search || levels.length || units.length
  const { onPage, top, showing, buttons } = usePages(
    shown,
    JSON.stringify([search, levels, units, added]),
    filtered ? 0 : Math.floor(shown.findIndex((x) => x.item.name === added) / PAGE_SIZE),
  )
  const clear = () => {
    setSearch('')
    setLevels([])
    setUnits([])
    setAdded('')
  }

  return (
    <Page
      wide
      title="Inventory"
      aside={
        <div className="flex items-center gap-3">
          <span>{low ? `${low} ${low === 1 ? 'item is' : 'items are'} low` : 'No items are low'}</span>
          {can(props.role, 'manage stock') && (
            <Button look="primary" onClick={() => setAdding(true)}>
              + Add item
            </Button>
          )}
        </div>
      }
    >
      <div className="grid items-start gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
        {/* Folded on a phone, where it sits above the list */}
        <details open={wide} className="rounded-xl border border-stone-200 bg-white shadow-box p-4 md:sticky md:top-48 xl:top-38">
          <summary className="cursor-pointer font-semibold text-primary">Filters</summary>
          <div className="mt-3 space-y-4">
            <Ticks title="Stock level" options={['Low', 'Enough']} all={items.map(levelOf)} ticked={levels} onChange={setLevels} />
            <Ticks
              title="Counted in"
              options={[...new Set(items.map((x) => x.item.unitOfMeasure))].toSorted()}
              all={items.map((x) => x.item.unitOfMeasure)}
              ticked={units}
              onChange={setUnits}
            />
            <Button className="w-full" onClick={clear}>
              Clear filters
            </Button>
          </div>
        </details>
        <div ref={top} className="min-w-0 scroll-mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="w-full sm:w-64">
              <Input
                type="search"
                aria-label="Search items"
                placeholder="Search items"
                autoComplete="off"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <p role="status" className="text-sm text-stone-600">
              Showing {showing(items.length)} items
            </p>
          </div>
          {shown.length ? (
            <AnimatedList>
              {onPage.map(({ item, left, low }) => (
                <li key={item.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4">
                    <Picture item={item} />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-medium text-stone-900">
                        {item.name} {low && <Label tone="amber">Low</Label>}
                      </h2>
                      <p className="text-sm text-stone-600">
                        <span className="text-base font-semibold tabular-nums text-stone-900">{left}</span> {item.unitOfMeasure}{' '}
                        left, low at {item.lowStockLevel}
                      </p>
                    </div>
                    <div className="flex w-full justify-end gap-2 sm:w-auto">
                      <Button
                        aria-expanded={historyId === item.id}
                        aria-label={`History of ${item.name}`}
                        onClick={() => setHistoryId(historyId === item.id ? '' : item.id)}
                      >
                        History
                      </Button>
                      <Button onClick={() => setRecording(item)}>{can(props.role, 'manage stock') ? 'Record' : 'Record used'}</Button>
                    </div>
                  </div>
                  {historyId === item.id && <History movements={data.stockMovements.filter((m) => m.itemId === item.id)} />}
                </li>
              ))}
            </AnimatedList>
          ) : (
            <p className="rounded-xl border border-stone-200 bg-white shadow-box p-4 text-stone-600">
              No items match. Change the search or clear the filters.
            </p>
          )}
          <PageButtons label="Inventory pages" {...buttons} />
        </div>
      </div>
      {adding && <AddPopup {...props} onAdded={(name) => (clear(), setAdded(name))} onClose={() => setAdding(false)} />}
      {recording && <RecordPopup {...props} item={recording} onClose={() => setRecording(null)} />}
    </Page>
  )
}

function History({ movements }: { movements: StockMovement[] }) {
  return (
    <ul className="mt-3 ml-auto max-w-sm rounded-lg bg-stone-50 px-3 py-2 text-sm">
      {movements.toReversed().map((m) => (
        <li key={m.id} className="flex justify-between gap-3 py-1">
          <span>
            {shortDate(m.date)}, {m.reason.toLowerCase()}
          </span>
          <span className="tabular-nums">
            {m.quantity > 0 && '+'}
            {m.quantity}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Cut to a 400px square, so a phone photo of several MB does not fill the browser's storage. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 400
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 400, 400)
  pen.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 400, 400)
  image.close()
  return canvas.toDataURL('image/jpeg', 0.8)
}

/** `onAdded` clears the filters and opens the new item's page, so it is never hidden. */
function AddPopup({ data, role, save, onAdded, onClose }: ScreenProps & { onAdded: (name: string) => void; onClose: () => void }) {
  const action = useAction(save)
  const [photo, setPhoto] = useState<string>()
  const [loading, setLoading] = useState(false)

  const pick = async (file?: File) => {
    setPhoto(undefined)
    action.setError('')
    if (!file) return
    setLoading(true)
    try {
      setPhoto(await shrink(file))
    } catch {
      action.setError('This photo could not be opened. Choose a JPG or PNG')
    }
    setLoading(false)
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (loading) return action.setError('The photo is still loading. Try again in a moment')
    const form = new FormData(e.currentTarget)
    const text = (name: string) => String(form.get(name)).trim()
    // Digits only: Number() would read '1e3' as 1000 and '0x10' as 16
    const whole = (name: string) => (/^\d{1,9}$/.test(text(name)) ? Number(text(name)) : NaN)
    const item = { name: text('name'), unitOfMeasure: text('unit'), lowStockLevel: whole('low'), photo }
    if (!(await action.run(addStockItem(data, item, whole('quantity'), role)))) return
    onAdded(item.name)
    onClose()
  }
  return (
    <Popup title="Add item" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Photo (optional)">
          <span className="flex items-center gap-3">
            {photo && <img src={photo} alt="Chosen photo" className="size-20 shrink-0 rounded-lg border border-stone-200" />}
            <input
              type="file"
              accept="image/*"
              disabled={loading}
              onChange={(e) => pick(e.target.files?.[0])}
              className="w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:font-medium"
            />
          </span>
        </Field>
        <Field label="Item name">
          <Input name="name" required maxLength={60} autoComplete="off" />
        </Field>
        <Field label="Counted in">
          <Input name="unit" required maxLength={20} list="stock-units" placeholder="pieces, kg, bottles" autoComplete="off" />
        </Field>
        <datalist id="stock-units">
          {[...new Set(data.stockItems.map((s) => s.unitOfMeasure))].map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
        <div className="grid grid-cols-2 gap-3">
          <Field label="In stock now">
            <Input name="quantity" required inputMode="numeric" autoComplete="off" />
          </Field>
          <Field label="Warn when down to">
            <Input name="low" required inputMode="numeric" autoComplete="off" />
          </Field>
        </div>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Add item</PopupButtons>
      </form>
    </Popup>
  )
}

function RecordPopup({ data, role, save, item, onClose }: ScreenProps & { item: StockItem; onClose: () => void }) {
  const action = useAction(save)
  const reasons: Reason[] = can(role, 'manage stock') ? ['Used', 'Stock in', 'Damaged'] : ['Used']
  const [reason, setReason] = useState<Reason>('Used')
  const [quantity, setQuantity] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(recordStock(data, item.id, /^\d{1,9}$/.test(quantity.trim()) ? Number(quantity) : NaN, reason, role))) onClose()
  }
  return (
    <Popup title={`${item.name}: ${stockLeft(data, item.id)} ${item.unitOfMeasure} left`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="What happened">
          <Select options={reasons} value={reason} onChange={(e) => setReason(e.target.value as Reason)} />
        </Field>
        <Field label={`Quantity (${item.unitOfMeasure})`}>
          <Input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Save</PopupButtons>
      </form>
    </Popup>
  )
}
