import { type FormEvent, useState } from 'react'
import { can, parseRupees, resortGstin, saveSettings } from '../rules.ts'
import type { Data, Paise } from '../types.ts'
import { isShared } from '../cloud.ts'
import { Button, Card, ErrorNote, Field, Input, MoneyInput, OwnerOnly, Page, Select } from '../ui.tsx'
import { paperLogo, screenLogo } from '../logos.ts'
import PeopleSettings from './PeopleSettings.tsx'
import RecordSettings from './RecordSettings.tsx'
import ReportSettings from './ReportSettings.tsx'
import RoomSettings from './RoomSettings.tsx'
import ScannerSettings from './ScannerSettings.tsx'
import { type ScreenProps, useAction } from './props.ts'

const tabs = ['Generate report', 'Room settings', 'Resort, prices and GST', 'ID scanning', 'Records and backup', 'People'] as const
type Tab = (typeof tabs)[number]

export default function Settings(props: ScreenProps) {
  const [tab, setTab] = useState<Tab>(props.params.tab === 'report' ? 'Generate report' : 'Room settings')
  const [saved, setSaved] = useState(false)
  if (!can(props.role, 'settings')) return <OwnerOnly title="Settings" />
  const { settings, roomTypes } = props.data
  // Start the form again when the saved values change, for example after Reset. The date, the scan switches, the layout
  // of the rooms and the invoice numbers are not on the form, so saving those must not throw away what is typed in it.
  const key = JSON.stringify([{ ...settings, demoDate: '', twoSidedIds: [], scannerOff: undefined, layout: undefined, invoicesUsed: undefined }, roomTypes])
  return (
    <Page title="Settings">
      <div role="group" aria-label="Settings to show" className="flex flex-wrap gap-2">
        {tabs.filter((name) => name !== 'People' || isShared).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
            className="min-h-11 rounded-lg border border-stone-300 bg-white px-4 font-medium hover:bg-stone-100 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      {/* Hidden, not removed, so prices being typed are still there on coming back */}
      <div hidden={tab !== 'Room settings'}>
        <RoomSettings {...props} />
      </div>
      <div hidden={tab !== 'Resort, prices and GST'}>
        <SettingsForm key={key} {...props} saved={saved} setSaved={setSaved} />
      </div>
      {tab === 'Generate report' && <ReportSettings {...props} />}
      {tab === 'ID scanning' && <ScannerSettings {...props} />}
      {tab === 'Records and backup' && <RecordSettings {...props} />}
      {tab === 'People' && <PeopleSettings />}
    </Page>
  )
}

const rupees = (p: Paise) => String(p / 100)
/** NaN is refused by the rules, so a blank box can never be saved as zero. */
const wholeNumber = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN)
const amount = (text: string) => parseRupees(text) ?? NaN

const toText = ({ settings: s, roomTypes }: Data) => ({
  resortName: s.resortName,
  resort: { ...s.resort, phone: s.resort.phones[0] ?? '', otherPhone: s.resort.phones.slice(1).join(', ') },
  checkInTime: s.checkInTime ?? '',
  checkOutTime: s.checkOutTime ?? '',
  website: s.website ?? '',
  gstin: resortGstin(s),
  roomGstLow: String(s.roomGstLow),
  roomGstHigh: String(s.roomGstHigh),
  roomGstLimit: rupees(s.roomGstLimit),
  discountLimit: String(s.discountLimit),
  extraBedPrice: rupees(s.extraBedPrice),
  extras: s.extras.map((e) => ({ name: e.name, price: rupees(e.price), gstRate: String(e.gstRate), food: !!e.food })),
  types: roomTypes.map((t) => ({
    id: t.id,
    name: t.name,
    beds: t.beds,
    roomOnly: rupees(t.roomOnlyPrice),
    breakfast: rupees(t.withBreakfastPrice),
    maxGuests: String(t.maxGuests),
  })),
})

const kinds = ['Food and drink', 'Other service']

/** Small enough for the browser's storage, with a see-through background kept. */
async function smallLogo(file: File): Promise<string> {
  const image = await createImageBitmap(file)
  const scale = Math.min(1, 500 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas.toDataURL('image/png')
}

type Form = ReturnType<typeof toText>
type FormProps = ScreenProps & { saved: boolean; setSaved: (saved: boolean) => void }

function SettingsForm({ data, role, save, saved, setSaved }: FormProps) {
  const action = useAction(save)
  const [form, setForm] = useState(() => toText(data))

  const change = (part: Partial<Form>) => {
    setForm({ ...form, ...part })
    setSaved(false)
  }
  const changeResort = (part: Partial<Form['resort']>) => change({ resort: { ...form.resort, ...part } })
  const pickLogo = async (which: 'logo' | 'paperLogo', file?: File) => {
    if (!file) return
    action.setError('')
    try {
      const picture = await smallLogo(file)
      // Something else may have been typed while the picture was opening
      setForm((now) => ({ ...now, resort: { ...now.resort, [which]: picture } }))
      setSaved(false)
    } catch {
      action.setError('This picture could not be opened. Choose a PNG or JPG')
    }
  }
  const roomsOf = (id: string) => data.units.filter((u) => u.roomTypeId === id).length
  const changeType = (i: number, part: Partial<Form['types'][number]>) =>
    change({ types: form.types.map((t, n) => (n === i ? { ...t, ...part } : t)) })
  const changeExtra = (i: number, part: Partial<Form['extras'][number]>) =>
    change({ extras: form.extras.map((x, n) => (n === i ? { ...x, ...part } : x)) })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { phone, otherPhone, ...resort } = form.resort
    const settings = {
      ...data.settings,
      resortName: form.resortName,
      resort: { ...resort, phones: [phone, otherPhone] },
      checkInTime: form.checkInTime || undefined,
      checkOutTime: form.checkOutTime || undefined,
      website: form.website,
      gstin: form.gstin,
      roomGstLow: wholeNumber(form.roomGstLow),
      roomGstHigh: wholeNumber(form.roomGstHigh),
      roomGstLimit: amount(form.roomGstLimit),
      discountLimit: wholeNumber(form.discountLimit),
      extraBedPrice: amount(form.extraBedPrice),
      extras: form.extras.map((x) => ({ name: x.name, price: amount(x.price), gstRate: wholeNumber(x.gstRate), ...(x.food ? { food: true as const } : {}) })),
    }
    const roomTypes = form.types.map((t) => ({
      id: t.id,
      name: t.name,
      beds: t.beds,
      roomOnlyPrice: amount(t.roomOnly),
      withBreakfastPrice: amount(t.breakfast),
      maxGuests: wholeNumber(t.maxGuests),
    }))
    setSaved(await action.run(saveSettings(data, settings, roomTypes, role)))
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card title="Resort">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Resort name">
            <Input value={form.resortName} onChange={(e) => change({ resortName: e.target.value })} />
          </Field>
          <Field label="Line under the logo, at the bottom of every screen">
            <Input value={form.resort.tagline} onChange={(e) => changeResort({ tagline: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address, as printed on invoices">
              <textarea
                rows={2}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900"
                value={form.resort.address}
                onChange={(e) => changeResort({ address: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Phone">
            <Input value={form.resort.phone} onChange={(e) => changeResort({ phone: e.target.value })} />
          </Field>
          <Field label="Other phone">
            <Input value={form.resort.otherPhone} onChange={(e) => changeResort({ otherPhone: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.resort.email} onChange={(e) => changeResort({ email: e.target.value })} />
          </Field>
          <Field label="Booking and invoice numbers start with">
            <Input autoCapitalize="characters" maxLength={4} value={form.resort.prefix} onChange={(e) => changeResort({ prefix: e.target.value })} />
          </Field>
          <LogoField label="Logo on screens" dark src={screenLogo(form.resort)} own={!!form.resort.logo} pick={(f) => pickLogo('logo', f)} remove={() => changeResort({ logo: undefined })} />
          <LogoField label="Logo on invoices" src={paperLogo(form.resort)} own={!!form.resort.paperLogo} pick={(f) => pickLogo('paperLogo', f)} remove={() => changeResort({ paperLogo: undefined })} />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Check-in after">
            <Input type="time" value={form.checkInTime} onChange={(e) => change({ checkInTime: e.target.value })} />
          </Field>
          <Field label="Check-out before">
            <Input type="time" value={form.checkOutTime} onChange={(e) => change({ checkOutTime: e.target.value })} />
          </Field>
          <Field label="Website">
            <Input value={form.website} onChange={(e) => change({ website: e.target.value })} />
          </Field>
          <Field label="Resort GST No.">
            <Input autoCapitalize="characters" value={form.gstin} onChange={(e) => change({ gstin: e.target.value })} />
          </Field>
        </div>
        <p className="mt-3 text-sm text-stone-600">A blank time, website or email is not printed.</p>
      </Card>

      <Card title="Room types and prices per night, before GST">
        <div className="space-y-4">
          {form.types.map((t, i) => (
            <fieldset key={t.id || `new-${i}`} className="border-b border-stone-200 pb-4">
              <legend className="sr-only">{t.name || 'New room type'}</legend>
              <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-6 sm:*:col-span-2">
                <Field label="Room type">
                  <Input value={t.name} onChange={(e) => changeType(i, { name: e.target.value })} />
                </Field>
                <Field label="Beds">
                  <Input value={t.beds} onChange={(e) => changeType(i, { beds: e.target.value })} />
                </Field>
                <div className="flex min-h-11 items-center text-sm text-stone-600 max-sm:col-span-2 sm:mt-6">
                  {t.id && roomsOf(t.id) ? (
                    `${roomsOf(t.id)} rooms`
                  ) : (
                    <Button look="danger" aria-label={`Remove ${t.name || 'this room type'}`} onClick={() => change({ types: form.types.filter((_, n) => n !== i) })}>
                      Remove
                    </Button>
                  )}
                </div>
                <Field label="Room only (₹)">
                  <MoneyInput value={t.roomOnly} onChange={(value) => changeType(i, { roomOnly: value })} />
                </Field>
                <Field label="With breakfast (₹)">
                  <MoneyInput value={t.breakfast} onChange={(value) => changeType(i, { breakfast: value })} />
                </Field>
                <Field label="Maximum guests">
                  <Input inputMode="numeric" value={t.maxGuests} onChange={(e) => changeType(i, { maxGuests: e.target.value })} />
                </Field>
              </div>
            </fieldset>
          ))}
          <Button onClick={() => change({ types: [...form.types, { id: '', name: '', beds: '', roomOnly: '', breakfast: '', maxGuests: '2' }] })}>
            Add a room type
          </Button>
          <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
            <Field label="Extra bed (₹)">
              <MoneyInput value={form.extraBedPrice} onChange={(value) => change({ extraBedPrice: value })} />
            </Field>
            <Field label="Discount limit (%)">
              <Input inputMode="numeric" value={form.discountLimit} onChange={(e) => change({ discountLimit: e.target.value })} />
            </Field>
          </div>
        </div>
      </Card>

      <Card title="Room GST">
        <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
          <Field label="Lower rate up to (₹ a night)">
            <MoneyInput value={form.roomGstLimit} onChange={(value) => change({ roomGstLimit: value })} />
          </Field>
          <Field label="Lower rate (%)">
            <Input inputMode="numeric" value={form.roomGstLow} onChange={(e) => change({ roomGstLow: e.target.value })} />
          </Field>
          <Field label="Higher rate (%)">
            <Input inputMode="numeric" value={form.roomGstHigh} onChange={(e) => change({ roomGstHigh: e.target.value })} />
          </Field>
        </div>
        <p className="mt-3 text-sm text-stone-600">
          A new room GST rate applies to bills that are still open. Finished stays keep the rate on their invoice. New prices
          apply only to new bookings.
        </p>
      </Card>

      <Card title="Additional services">
        <div className="space-y-4">
          {form.extras.map((x, i) => (
            <fieldset key={i}>
              <legend className="sr-only">{x.name || 'New service'}</legend>
              <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[2fr_1.5fr_1fr_1fr_auto]">
                <Field label="Service">
                  <Input value={x.name} onChange={(e) => changeExtra(i, { name: e.target.value })} />
                </Field>
                <Field label="Kind">
                  <Select
                    options={kinds}
                    value={x.food ? kinds[0] : kinds[1]}
                    onChange={(e) => changeExtra(i, { food: e.target.value === kinds[0] })}
                  />
                </Field>
                <Field label="Price (₹)">
                  <MoneyInput value={x.price} onChange={(value) => changeExtra(i, { price: value })} />
                </Field>
                <Field label="GST (%)">
                  <Input inputMode="numeric" value={x.gstRate} onChange={(e) => changeExtra(i, { gstRate: e.target.value })} />
                </Field>
                <Button
                  look="danger"
                  className="sm:mt-6"
                  aria-label={`Remove ${x.name || 'this service'}`}
                  onClick={() => change({ extras: form.extras.filter((_, n) => n !== i) })}
                >
                  Remove
                </Button>
              </div>
            </fieldset>
          ))}
          <Button onClick={() => change({ extras: [...form.extras, { name: '', price: '', gstRate: '18', food: false }] })}>
            Add a service
          </Button>
          <p className="text-sm text-stone-600">Bills that already have a service keep it, at the price charged then.</p>
        </div>
      </Card>

      <ErrorNote>{action.error}</ErrorNote>
      <div className="flex items-center gap-3">
        <Button look="primary" type="submit">
          Save settings
        </Button>
        <span role="status">{saved && 'Saved'}</span>
      </div>
    </form>
  )
}

type LogoFieldProps = { label: string; src: string; own: boolean; dark?: boolean; pick: (file?: File) => void; remove: () => void }

function LogoField({ label, src, own, dark, pick, remove }: LogoFieldProps) {
  return (
    <div className="flex items-center gap-3">
      <img src={src} alt="" className={`h-20 w-28 shrink-0 rounded-lg border border-stone-200 object-contain p-1 ${dark ? 'bg-primary-dark' : 'bg-white'}`} />
      <div className="min-w-0">
        <Field label={label}>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => pick(e.target.files?.[0])}
            className="w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:font-medium"
          />
        </Field>
        {own && (
          <button type="button" className="min-h-11 text-sm font-medium text-primary underline" onClick={remove}>
            Remove this logo
          </button>
        )}
      </div>
    </div>
  )
}
