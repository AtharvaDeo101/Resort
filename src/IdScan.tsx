import { type ReactNode, useEffect, useRef, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { getState } from './data.ts'
import { loadImage, removeImages, saveImages } from './idImages.ts'
import { can, idTypes, missingSide, removeIdDocument, requiredSides, saveIdDocument, shortDate, sideName } from './rules.ts'
import { type ScanArea, scanPage, useScanners } from './scanner.ts'
import { useAction } from './screens/props.ts'
import type { Booking, IdDocument, IdSide, IdType, ScreenProps } from './types.ts'
import { Button, ErrorNote, Field, Input, Label, Popup, Select } from './ui.tsx'

type Props = Pick<ScreenProps, 'data' | 'role' | 'save'>

const steps = ['Collect', 'Scan', 'Submit']
const areas: Record<string, ScanArea> = { 'Card or passport': 'card', 'Full page (A4)': 'page' }

/** Collect, scan and submit one adult's ID. Which sides are asked for comes from Settings. */
export function ScanPopup(
  props: Omit<Props, 'role'> & {
    booking: Booking
    adult: number
    name: string
    idType: IdType
    onClose: () => void
    onSaved: (id: { name: string; idType: IdType }) => void
  },
) {
  const { data, save, booking: b, adult, onClose, onSaved } = props
  const action = useAction(save)
  const [step, setStep] = useState(0)
  const [name, setName] = useState(props.name)
  const [idType, setIdType] = useState(props.idType)
  const [area, setArea] = useState(Object.keys(areas)[0])
  const [scanned, setScanned] = useState<Partial<Record<IdSide, Blob>>>({})
  const [scanning, setScanning] = useState<IdSide>()
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const found = useScanners()
  const [chosen, setChosen] = useState('')
  const scanner = found.scanners.find((s) => s.id === chosen) ?? found.scanners[0]

  // Closing the pop-up stops waiting for the scanner
  const closed = useRef<AbortSignal>(undefined)
  useEffect(() => {
    const closing = new AbortController()
    closed.current = closing.signal
    return () => closing.abort()
  }, [])

  const sides = requiredSides(data.settings, idType)
  const pages = sides.flatMap((side) => (scanned[side] ? [{ side, image: scanned[side] }] : []))
  const next = missingSide(data.settings, idType, pages.map((p) => p.side))
  const busy = scanning !== undefined || saving

  const scan = async (side: IdSide) => {
    const signal = closed.current
    if (!scanner || !signal) return
    action.setError('')
    setScanning(side)
    try {
      const image = await scanPage(scanner.id, areas[area], signal)
      setScanned((before) => ({ ...before, [side]: image }))
    } catch (e) {
      action.setError((e as Error).message)
    }
    setScanning(undefined)
  }

  const submit = async () => {
    const images = pages.map(({ side, image }) => ({ side, image, key: `${b.id}-${adult + 1}-${side}-${Date.now()}` }))
    const doc = { bookingId: b.id, adult, name, idType, pages: images.map(({ side, key }) => ({ side, imageKey: key })) }
    const check = saveIdDocument(data, doc)
    if (!check.ok) return action.setError(check.reason)
    const keys = images.map((i) => i.key)
    setSaving(true)
    try {
      await saveImages(images)
    } catch {
      setSaving(false)
      return action.setError('Not saved. The scanned pages could not be stored')
    }
    // Pictures first, then the record. The records may have changed meanwhile, so the newest are used.
    if (await action.run(saveIdDocument(getState().data, doc))) {
      onSaved({ name: name.trim(), idType })
      return onClose()
    }
    setSaving(false)
    await removeImages(keys).catch(() => {})
  }

  const forward = () => {
    if (step === 0 && !name.trim()) return action.setError('Enter the name on the ID')
    if (step === 1 && next) return action.setError(`Scan the ${sideName[next]} first`)
    action.setError('')
    setStep(step + 1)
  }
  const back = () => {
    action.setError('')
    setStep(step - 1)
  }
  const close = () => {
    if (saving) return
    if (pages.length || scanning) setLeaving(true)
    else onClose()
  }

  return (
    <Popup wide title={`Scan ID, adult ${adult + 1}`} onClose={close}>
      <ol className="mb-4 grid grid-cols-3 gap-2 text-sm">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? 'step' : undefined}
            className={`border-t-4 pt-1 ${i <= step ? 'border-primary font-medium text-primary' : 'border-stone-200 text-stone-600'}`}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      <div className="space-y-4">
        {step === 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name on ID">
                <Input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="ID type">
                <Select options={idTypes} value={idType} onChange={(e) => setIdType(e.target.value as IdType)} />
              </Field>
              <Field label="Size">
                <Select options={Object.keys(areas)} value={area} onChange={(e) => setArea(e.target.value)} />
              </Field>
            </div>
            <p>{sides.length > 1 ? 'Front Side and Back Side will be scanned.' : 'Only the Front Side will be scanned.'}</p>
          </>
        )}

        {step === 1 && (
          <>
            {found.looking && <p role="status">Looking for the scanner…</p>}
            {found.problem && (
              <div className="space-y-2">
                <ErrorNote>{found.problem}.</ErrorNote>
                <Button onClick={found.look}>Look again</Button>
              </div>
            )}
            {found.scanners.length > 1 && (
              <Field label="Scanner">
                <select
                  className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3"
                  disabled={busy}
                  value={scanner?.id}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  {found.scanners.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {scanner && !scanning && (
              <p>
                {next
                  ? `Place the ${sideName[next]} face down in the corner of the glass, then press Scan.`
                  : 'Everything is scanned. Check that it can be read, then press Next.'}
              </p>
            )}
          </>
        )}

        {step === 2 && (
          <p>
            <span className="font-semibold text-stone-900">
              {name.trim()}, {idType}
            </span>
            <br />
            This will be saved under {b.id}, adult {adult + 1}.
          </p>
        )}

        {step > 0 && (
          <div className={`grid gap-3 ${sides.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {sides.map((side) => {
              const image = scanned[side]
              return (
                <Side key={side} side={side}>
                  {scanning === side ? (
                    <Empty>
                      <span role="status" className="flex items-center gap-2 font-medium text-primary">
                        <span className="size-5 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin" />
                        Scanning {sideName[side]}…
                      </span>
                    </Empty>
                  ) : image ? (
                    <Picture image={image} alt={`${sideName[side]} of ${idType}`} />
                  ) : (
                    <Empty>Not scanned yet</Empty>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {image ? (
                      <>
                        <Button aria-label={`Rescan ${sideName[side]}`} disabled={busy || !scanner} onClick={() => scan(side)}>
                          Rescan
                        </Button>
                        <Button
                          look="danger"
                          aria-label={`Remove ${sideName[side]}`}
                          disabled={busy}
                          onClick={() => setScanned({ ...scanned, [side]: undefined })}
                        >
                          Remove
                        </Button>
                      </>
                    ) : (
                      <Button look="primary" disabled={busy || !scanner || side !== next} onClick={() => scan(side)}>
                        Scan {sideName[side]}
                      </Button>
                    )}
                  </div>
                </Side>
              )
            })}
          </div>
        )}

        <ErrorNote>{action.error}</ErrorNote>

        {leaving ? (
          <div role="alert" className="flex flex-wrap items-center justify-end gap-2 rounded-lg bg-amber-50 p-3">
            <span className="mr-auto">Close without saving the scan?</span>
            <Button onClick={() => setLeaving(false)}>Keep scanning</Button>
            <Button look="danger" onClick={onClose}>
              Discard
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 border-t border-stone-200 pt-4">
            <Button className="mr-auto" disabled={saving} onClick={close}>
              Cancel
            </Button>
            {step > 0 && (
              <Button disabled={busy} onClick={back}>
                Previous
              </Button>
            )}
            {step < 2 ? (
              <Button look="primary" disabled={busy} onClick={forward}>
                Next
              </Button>
            ) : (
              <Button look="primary" disabled={busy} onClick={submit}>
                {saving ? 'Saving…' : 'Submit'}
              </Button>
            )}
          </div>
        )}
      </div>
    </Popup>
  )
}

/** Saved scans, each opening its pages. Nothing when there are none. */
export function IdDocuments({ data, role, save, documents, withBooking }: Props & { documents: IdDocument[]; withBooking?: boolean }) {
  const [open, setOpen] = useState<IdDocument>()
  if (!documents.length) return null
  return (
    <>
      <AnimatedList>
        {documents.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-medium text-stone-900">{d.idType}</span>, {d.name}
              <span className="block text-sm text-stone-600">
                {withBooking && `${d.bookingId}, `}
                {d.pages.map((p) => sideName[p.side]).join(' and ')}, {shortDate(d.date)}
              </span>
            </span>
            <Label tone="green">Scanned</Label>
            <Button aria-label={`View ${d.idType} of ${d.name}`} onClick={() => setOpen(d)}>
              View
            </Button>
          </li>
        ))}
      </AnimatedList>
      {open && <DocumentPopup data={data} role={role} save={save} doc={open} onClose={() => setOpen(undefined)} />}
    </>
  )
}

function DocumentPopup({ data, role, save, doc, onClose }: Props & { doc: IdDocument; onClose: () => void }) {
  const action = useAction(save)
  const [removing, setRemoving] = useState(false)
  const remove = async () => {
    if (!(await action.run(removeIdDocument(data, doc.id, role)))) return
    // A returning guest's scan can be used for a later stay too, so a picture goes only with its last record.
    const used = getState().data.idDocuments.flatMap((d) => d.pages.map((p) => p.imageKey))
    // The record is gone either way, so a picture that will not go is not worth stopping for
    removeImages(doc.pages.map((p) => p.imageKey).filter((key) => !used.includes(key))).catch(() => {})
    onClose()
  }
  return (
    <Popup wide title={`${doc.idType}, ${doc.name}`} onClose={onClose}>
      <div className="space-y-4">
        <p>
          {doc.bookingId}, adult {doc.adult + 1}, scanned {shortDate(doc.date)}
        </p>
        <div className={`grid gap-3 ${doc.pages.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {doc.pages.map((p) => (
            <Side key={p.side} side={p.side}>
              <SavedPicture imageKey={p.imageKey} alt={`${sideName[p.side]} of ${doc.idType}`} />
            </Side>
          ))}
        </div>
        <ErrorNote>{action.error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-4">
          {removing ? (
            <>
              <span className="mr-auto">Delete this scan? It cannot be brought back.</span>
              <Button onClick={() => setRemoving(false)}>Keep</Button>
              <Button look="danger" onClick={remove}>
                Delete
              </Button>
            </>
          ) : (
            <>
              {can(role, 'settings') ? (
                <Button look="danger" className="mr-auto" onClick={() => setRemoving(true)}>
                  Delete scan
                </Button>
              ) : (
                <span className="mr-auto text-sm text-stone-600">Only the owner can delete a scan.</span>
              )}
              <Button onClick={onClose}>Close</Button>
            </>
          )}
        </div>
      </div>
    </Popup>
  )
}

const Side = ({ side, children }: { side: IdSide; children: ReactNode }) => (
  <section aria-label={sideName[side]} className="rounded-lg border border-stone-200 p-3">
    <h3 className="mb-2 font-medium text-stone-900">{sideName[side]}</h3>
    {children}
  </section>
)

const Empty = ({ children }: { children: ReactNode }) => (
  <div className="grid h-52 place-items-center rounded border border-dashed border-stone-300 bg-stone-50 text-stone-600">{children}</div>
)

function Picture({ image, alt }: { image: Blob; alt: string }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(image)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [image])
  return <img ref={ref} alt={alt} className="h-52 w-full rounded bg-stone-100 object-contain" />
}

function SavedPicture({ imageKey, alt }: { imageKey: string; alt: string }) {
  const [image, setImage] = useState<Blob | null>()
  useEffect(() => {
    let left = false
    loadImage(imageKey).then(
      (found) => left || setImage(found ?? null),
      () => left || setImage(null),
    )
    return () => {
      left = true
    }
  }, [imageKey])
  if (image) return <Picture image={image} alt={alt} />
  return <Empty>{image === null ? 'This picture is not in this browser' : 'Opening…'}</Empty>
}
