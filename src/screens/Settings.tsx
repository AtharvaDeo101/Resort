import { type FormEvent, useState } from 'react'
import { can, parseRupees, resortGstin, saveSettings } from '../rules.ts'
import type { Data, Paise } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, OwnerOnly, Page, Select } from '../ui.tsx'
import RoomSettings from './RoomSettings.tsx'
import ScannerSettings from './ScannerSettings.tsx'
import { type ScreenProps, useAction } from './props.ts'

const tabs = ['Room settings', 'Resort, prices and GST', 'ID scanning'] as const

export default function Settings(props: ScreenProps) {
  const [tab, setTab] = useState<(typeof tabs)[number]>(tabs[0])
  const [saved, setSaved] = useState(false)
  if (!can(props.role, 'settings')) return <OwnerOnly title="Settings" />
  const { settings, roomTypes } = props.data
  // Start the form again when the saved values change, for example after Reset. The date and the scan switches are not on the form.
  const key = JSON.stringify([{ ...settings, demoDate: '', twoSidedIds: [] }, roomTypes])
  return (
    <Page title="Settings">
      <div role="group" aria-label="Settings to show" className="flex flex-wrap gap-2">
        {tabs.map((name) => (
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
      <div hidden={tab !== tabs[0]}>
        <RoomSettings {...props} />
      </div>
      <div hidden={tab !== tabs[1]}>
        <SettingsForm key={key} {...props} saved={saved} setSaved={setSaved} />
      </div>
      {tab === tabs[2] && <ScannerSettings {...props} />}
    </Page>
  )
}

const rupees = (p: Paise) => String(p / 100)
/** NaN is refused by the rules, so a blank box can never be saved as zero. */
const wholeNumber = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN)
const amount = (text: string) => parseRupees(text) ?? NaN

const toText = ({ settings: s, roomTypes }: Data) => ({
  resortName: s.resortName,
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
    roomOnly: rupees(t.roomOnlyPrice),
    breakfast: rupees(t.withBreakfastPrice),
    maxGuests: String(t.maxGuests),
  })),
})

const kinds = ['Food and drink', 'Other service']

type Form = ReturnType<typeof toText>
type FormProps = ScreenProps & { saved: boolean; setSaved: (saved: boolean) => void }

function SettingsForm({ data, role, save, saved, setSaved }: FormProps) {
  const action = useAction(save)
  const [form, setForm] = useState(() => toText(data))

  const change = (part: Partial<Form>) => {
    setForm({ ...form, ...part })
    setSaved(false)
  }
  const changeType = (i: number, part: Partial<Form['types'][number]>) =>
    change({ types: form.types.map((t, n) => (n === i ? { ...t, ...part } : t)) })
  const changeExtra = (i: number, part: Partial<Form['extras'][number]>) =>
    change({ extras: form.extras.map((x, n) => (n === i ? { ...x, ...part } : x)) })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const settings = {
      ...data.settings,
      resortName: form.resortName,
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
    const roomTypes = form.types.map((t, i) => ({
      ...data.roomTypes[i],
      id: t.id,
      name: t.name,
      roomOnlyPrice: amount(t.roomOnly),
      withBreakfastPrice: amount(t.breakfast),
      maxGuests: wholeNumber(t.maxGuests),
    }))
    setSaved(action.run(saveSettings(data, settings, roomTypes, role)))
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card title="Resort">
        <Field label="Resort name">
          <Input value={form.resortName} onChange={(e) => change({ resortName: e.target.value })} />
        </Field>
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
        <p className="mt-3 text-sm text-stone-600">These four are printed on invoices. A blank time or website is not printed.</p>
      </Card>

      <Card title="Prices per night, before GST">
        <div className="space-y-4">
          {form.types.map((t, i) => (
            <fieldset key={t.id}>
              <legend className="mb-1 font-medium text-stone-900">{t.name}</legend>
              <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
                <Field label="Room only (₹)">
                  <Input inputMode="decimal" value={t.roomOnly} onChange={(e) => changeType(i, { roomOnly: e.target.value })} />
                </Field>
                <Field label="With breakfast (₹)">
                  <Input inputMode="decimal" value={t.breakfast} onChange={(e) => changeType(i, { breakfast: e.target.value })} />
                </Field>
                <Field label="Maximum guests">
                  <Input inputMode="numeric" value={t.maxGuests} onChange={(e) => changeType(i, { maxGuests: e.target.value })} />
                </Field>
              </div>
            </fieldset>
          ))}
          <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
            <Field label="Extra bed (₹)">
              <Input inputMode="decimal" value={form.extraBedPrice} onChange={(e) => change({ extraBedPrice: e.target.value })} />
            </Field>
            <Field label="Discount limit (%)">
              <Input inputMode="numeric" value={form.discountLimit} onChange={(e) => change({ discountLimit: e.target.value })} />
            </Field>
          </div>
        </div>
      </Card>

      <Card title="Room GST">
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
          <Field label="Lower rate up to (₹ a night)">
            <Input inputMode="decimal" value={form.roomGstLimit} onChange={(e) => change({ roomGstLimit: e.target.value })} />
          </Field>
          <Field label="Lower rate (%)">
            <Input inputMode="numeric" value={form.roomGstLow} onChange={(e) => change({ roomGstLow: e.target.value })} />
          </Field>
          <Field label="Higher rate (%)">
            <Input inputMode="numeric" value={form.roomGstHigh} onChange={(e) => change({ roomGstHigh: e.target.value })} />
          </Field>
        </div>
        <p className="mt-3 text-sm text-stone-600">
          A new room GST rate changes every bill, including stays that are already settled. New prices apply only to new
          bookings.
        </p>
      </Card>

      <Card title="Additional services">
        <div className="space-y-4">
          {form.extras.map((x, i) => (
            <fieldset key={i}>
              <legend className="sr-only">{x.name || 'New service'}</legend>
              <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[2fr_1.5fr_1fr_1fr_auto]">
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
                  <Input inputMode="decimal" value={x.price} onChange={(e) => changeExtra(i, { price: e.target.value })} />
                </Field>
                <Field label="GST (%)">
                  <Input inputMode="numeric" value={x.gstRate} onChange={(e) => changeExtra(i, { gstRate: e.target.value })} />
                </Field>
                <Button
                  look="danger"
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
