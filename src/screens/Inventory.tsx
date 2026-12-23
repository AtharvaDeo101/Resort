import { type FormEvent, useState } from 'react'
import { can, recordStock, shortDate, stockLeft } from '../rules.ts'
import type { StockItem, StockMovement } from '../types.ts'
import { Button, ErrorNote, Field, Input, Label, Page, Popup, PopupButtons, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

type Reason = StockMovement['reason']

export default function Inventory(props: ScreenProps) {
  const { data } = props
  const [recording, setRecording] = useState<StockItem | null>(null)
  const items = data.stockItems
    .map((item) => ({ item, left: stockLeft(data, item.id) }))
    .map((x) => ({ ...x, low: x.left <= x.item.lowStockLevel }))
    .toSorted((a, b) => Number(b.low) - Number(a.low) || a.item.name.localeCompare(b.item.name))
  const low = items.filter((x) => x.low).length

  return (
    <Page title="Inventory" aside={<span>{low ? `${low} items are low` : 'No items are low'}</span>}>
      <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white px-4">
        {items.map(({ item, left, low }) => (
          <li key={item.id} className="py-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-medium text-stone-900">
                  {item.name} {low && <Label tone="amber">Low</Label>}
                </h2>
                <p className="text-sm text-stone-600">
                  <span className="text-base font-semibold tabular-nums text-stone-900">{left}</span> {item.unitOfMeasure}{' '}
                  left, low at {item.lowStockLevel}
                </p>
              </div>
              <Button onClick={() => setRecording(item)}>{can(props.role, 'manage stock') ? 'Record' : 'Record used'}</Button>
            </div>
            <History movements={data.stockMovements.filter((m) => m.itemId === item.id)} />
          </li>
        ))}
      </ul>
      {recording && <RecordPopup {...props} item={recording} onClose={() => setRecording(null)} />}
    </Page>
  )
}

function History({ movements }: { movements: StockMovement[] }) {
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-teal-800 underline">History</summary>
      <ul className="max-w-sm pb-2 text-sm">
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
    </details>
  )
}

function RecordPopup({ data, role, save, item, onClose }: ScreenProps & { item: StockItem; onClose: () => void }) {
  const action = useAction(save)
  const reasons: Reason[] = can(role, 'manage stock') ? ['Used', 'Stock in', 'Damaged'] : ['Used']
  const [reason, setReason] = useState<Reason>('Used')
  const [quantity, setQuantity] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (action.run(recordStock(data, item.id, Number(quantity), reason, role))) onClose()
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
