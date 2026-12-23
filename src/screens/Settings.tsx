import { type FormEvent, useState } from 'react'
import { addUnit, can, parseRupees, removeUnit, saveSettings } from '../rules.ts'
import type { Data, Paise } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, OwnerOnly, Page, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

export default function Settings(props: ScreenProps) {
  const [saved, setSaved] = useState(false)
  if (!can(props.role, 'settings')) return <OwnerOnly title="Settings" />
  const { settings, roomTypes } = props.data
  // Start the form again when the saved values change, for example after Reset. The date is not on the form.
  const key = JSON.stringify([{ ...settings, demoDate: '' }, roomTypes])
  return (
    <Page title="Settings">
      <SettingsForm key={key} {...props} saved={saved} setSaved={setSaved} />
      <Units {...props} />
    </Page>
  )
}

const rupees = (p: Paise) => String(p / 100)
/** NaN is refused by the rules, so a blank box can never be saved as zero. */
const wholeNumber = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN)
const amount = (text: string) => parseRupees(text) ?? NaN

const toText = ({ settings: s, roomTypes }: Data) => ({
  resortName: s.resortName,
  roomGstLow: String(s.roomGstLow),
  roomGstHigh: String(s.roomGstHigh),
  roomGstLimit: rupees(s.roomGstLimit),
  discountLimit: String(s.discountLimit),
  extraBedPrice: rupees(s.extraBedPrice),
  extras: s.extras.map((e) => ({ name: e.name, price: rupees(e.price), gstRate: String(e.gstRate) })),
  types: roomTypes.map((t) => ({
    id: t.id,
    name: t.name,
    roomOnly: rupees(t.roomOnlyPrice),
    breakfast: rupees(t.withBreakfastPrice),
    maxGuests: String(t.maxGuests),
  })),
})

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
      roomGstLow: wholeNumber(form.roomGstLow),
      roomGstHigh: wholeNumber(form.roomGstHigh),
      roomGstLimit: amount(form.roomGstLimit),
      discountLimit: wholeNumber(form.discountLimit),
      extraBedPrice: amount(form.extraBedPrice),
      extras: form.extras.map((x) => ({ name: x.name, price: amount(x.price), gstRate: wholeNumber(x.gstRate) })),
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

      <Card title="Extras">
        <div className="space-y-4">
          {form.extras.map((x, i) => (
            <fieldset key={x.name}>
              <legend className="mb-1 font-medium text-stone-900">{x.name}</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Price (₹)">
                  <Input inputMode="decimal" value={x.price} onChange={(e) => changeExtra(i, { price: e.target.value })} />
                </Field>
                <Field label="GST (%)">
                  <Input inputMode="numeric" value={x.gstRate} onChange={(e) => changeExtra(i, { gstRate: e.target.value })} />
                </Field>
              </div>
            </fieldset>
          ))}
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

function Units({ data, role, save }: ScreenProps) {
  const action = useAction(save)
  const [unitId, setUnitId] = useState('')
  const [typeName, setTypeName] = useState(data.roomTypes[0].name)
  const add = (e: FormEvent) => {
    e.preventDefault()
    const type = data.roomTypes.find((t) => t.name === typeName)
    if (action.run(addUnit(data, unitId, type?.id ?? '', role))) setUnitId('')
  }
  return (
    <Card title="Units" aside={data.units.length}>
      <div className="space-y-4">
        {data.roomTypes.map((type) => (
          <div key={type.id}>
            <h3 className="mb-1 font-medium text-stone-900">{type.name}</h3>
            <ul className="flex flex-wrap gap-2">
              {data.units
                .filter((u) => u.roomTypeId === type.id)
                .map((u) => (
                  <li key={u.id} className="flex items-center rounded-lg border border-stone-300 pl-3">
                    {u.id}
                    <button
                      type="button"
                      aria-label={`Remove ${u.id}`}
                      className="min-h-11 min-w-11 text-lg text-stone-600 hover:text-red-700"
                      onClick={() => action.run(removeUnit(data, u.id, role))}
                    >
                      ×
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        <ErrorNote>{action.error}</ErrorNote>
        <form onSubmit={add} className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
          <Field label="New unit number">
            <Input value={unitId} onChange={(e) => setUnitId(e.target.value)} />
          </Field>
          <Field label="Room type">
            <Select options={data.roomTypes.map((t) => t.name)} value={typeName} onChange={(e) => setTypeName(e.target.value)} />
          </Field>
          <Button type="submit">Add unit</Button>
        </form>
      </div>
    </Card>
  )
}
