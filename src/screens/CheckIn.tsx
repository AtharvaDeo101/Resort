import { type FormEvent, useState } from 'react'
import { GuestListPage } from '../filters.tsx'
import { IdDocuments, ScanPopup } from '../IdScan.tsx'
import {
  addPayment,
  billFor,
  changeStay,
  checkIn,
  checkInRefusal,
  freeUnits,
  groupOf,
  guestName,
  idTypes,
  markRoom,
  money,
  occupant,
  parseRupees,
  roomState,
  roomTypeOf,
  shortDate,
  specsOf,
} from '../rules.ts'
import type { Booking, IdType, PaymentMode, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Label, Page, RoomLabel, Select, Specs } from '../ui.tsx'
import { useAction } from './props.ts'

const modes: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank']

export default function CheckIn(props: ScreenProps) {
  const booking = props.data.bookings.find((b) => b.id === props.bookingId)
  return booking ? <Arrival {...props} booking={booking} /> : <Arrivals {...props} />
}

const balanceText = (balance: number) =>
  balance > 0 ? `${money(balance)} due` : balance < 0 ? `${money(-balance)} to return` : 'Paid'

function Arrivals({ data, go }: ScreenProps) {
  const today = data.settings.demoDate
  return (
    <GuestListPage
      data={data}
      title="Check-in"
      list={data.bookings.filter((b) => b.status === 'Confirmed')}
      end="checkIn"
      count={(n) => `${n} to check in`}
      none="No one is left to check in on this day."
      extra={[
        {
          title: 'Room state today',
          options: ['Clean', 'Dirty', 'Cleaning', 'Occupied', 'Out of order'],
          // It says nothing about a later arrival
          of: (b) => (b.checkIn <= today ? roomState(data, b.unitId) : ''),
        },
      ]}
      row={(b) => (
        <button
          type="button"
          onClick={() => go('check-in', b.id)}
          className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:bg-stone-50"
        >
          <span className="w-10 font-semibold">{b.unitId}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-stone-900">{guestName(data, b.guestId)}</span>
            <span className="text-sm text-stone-600">{balanceText(billFor(data, b).balance)}</span>
          </span>
          <span className="flex flex-wrap justify-end gap-1">
            {b.checkIn < today && <Label tone="amber">Due {shortDate(b.checkIn)}</Label>}
            {b.checkIn <= today && <RoomLabel state={roomState(data, b.unitId)} />}
          </span>
        </button>
      )}
    />
  )
}

function Arrival(props: ScreenProps & { booking: Booking }) {
  const { data, go, booking: b } = props
  const refusal = checkInRefusal(data, b.id)
  const state = roomState(data, b.unitId)
  // Only these two are about the room. Wrong dates or status cannot be fixed by cleaning or swapping.
  const due = b.status === 'Confirmed' && b.checkIn <= data.settings.demoDate && b.checkOut > data.settings.demoDate
  const { balance } = billFor(data, b)

  return (
    <Page
      title={`${b.unitId}, ${guestName(data, b.guestId)}`}
      aside={<Button onClick={() => go('check-in')}>All arrivals</Button>}
    >
      <Card title={b.id} aside={b.status}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {roomTypeOf(data, b.unitId).name}, {shortDate(b.checkIn)} to {shortDate(b.checkOut)}
          </span>
          <span>
            {b.adults} {b.adults === 1 ? 'adult' : 'adults'}
            {b.children > 0 && `, ${b.children} ${b.children === 1 ? 'child' : 'children'}`}
          </span>
          <span className="font-semibold">{balanceText(balance)}</span>
          <RoomLabel state={state} />
          <Specs names={specsOf(data, b.unitId)} />
        </div>
        {b.requests && (
          <p className="mt-2">
            <span className="font-semibold">Requests:</span> {b.requests}
          </p>
        )}
        {b.groupId && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-stone-600">Booked together:</span>
            {groupOf(data, b)
              .filter((x) => x.id !== b.id)
              .map((x) => (
                <Button key={x.id} onClick={() => go('check-in', x.id)}>
                  {x.unitId}, {x.status.toLowerCase()}
                </Button>
              ))}
          </div>
        )}
      </Card>

      {b.status === 'Checked-in' ? (
        <>
          <Card title="Checked in">
            <p className="mb-3">
              {b.unitId} is {state.toLowerCase()} now.
            </p>
            <Button look="primary" onClick={() => go('check-out', b.id)}>
              Open bill
            </Button>
          </Card>
          <ScannedIds {...props} />
        </>
      ) : due ? (
        <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
          <div className="min-w-0 space-y-4">
            {refusal && <RoomProblem {...props} refusal={refusal} />}
            <IdForm {...props} blocked={refusal !== null} />
          </div>
          {balance > 0 && <PaymentForm key={balance} {...props} balance={balance} />}
        </div>
      ) : (
        <Card>
          <p className="mb-3">{refusal}.</p>
          <Button onClick={() => go('calendar', b.id)}>Open booking</Button>
        </Card>
      )}
    </Page>
  )
}

function RoomProblem({ data, save, go, booking: b, refusal }: ScreenProps & { booking: Booking; refusal: string }) {
  const action = useAction(save)
  const inRoom = occupant(data, b.unitId)
  const swaps = freeUnits(data, b.checkIn, b.checkOut, b.adults + b.children, b.id).filter(
    (u) => u.id !== b.unitId && roomState(data, u.id) === 'Clean',
  )
  return (
    <Card title="The room is not ready">
      <div className="space-y-4">
        <ErrorNote>{refusal}</ErrorNote>
        {['Dirty', 'Cleaning'].includes(roomState(data, b.unitId)) && (
          <Button look="primary" onClick={() => action.run(markRoom(data, b.unitId, true))}>
            Mark clean
          </Button>
        )}
        {inRoom && <Button onClick={() => go('check-out', inRoom.id)}>Check out {guestName(data, inRoom.guestId)}</Button>}
        <div>
          <p className="mb-2 text-sm text-stone-600">
            {swaps.length > 0
              ? `Swap unit. The price stays ${money(b.pricePerNight)} a night.`
              : 'No clean unit is free for this whole stay.'}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {swaps.map((u) => (
              <Button key={u.id} onClick={() => action.run(changeStay(data, b.id, { unitId: u.id }))}>
                {[u.id, roomTypeOf(data, u.id).name, ...specsOf(data, u.id)].join(', ')}
              </Button>
            ))}
          </div>
        </div>
        <ErrorNote>{action.error}</ErrorNote>
      </div>
    </Card>
  )
}

const scansOf = ({ data, booking: b }: Pick<ScreenProps, 'data'> & { booking: Booking }, adult: number) =>
  data.idDocuments.filter((d) => d.bookingId === b.id && d.adult === adult)

/** After check-in, for an ID that was not scanned then. */
function ScannedIds(props: ScreenProps & { booking: Booking }) {
  const { data, save, booking: b } = props
  const [scanning, setScanning] = useState<number>()
  const given = data.guestIds.filter((g) => g.bookingId === b.id)
  const nameOf = (adult: number) => given[adult]?.name ?? (adult === 0 ? guestName(data, b.guestId) : '')
  return (
    <Card title="Scanned IDs">
      <ul className="divide-y divide-stone-200">
        {Array.from({ length: b.adults }, (_, i) => (
          <li key={i} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-stone-900">
                Adult {i + 1}
                {nameOf(i) && `, ${nameOf(i)}`}
              </span>
              <Button aria-label={`Scan ID of adult ${i + 1}`} onClick={() => setScanning(i)}>
                Scan ID
              </Button>
            </div>
            <IdDocuments data={data} save={save} documents={scansOf(props, i)} />
          </li>
        ))}
      </ul>
      {scanning !== undefined && (
        <ScanPopup
          data={data}
          save={save}
          booking={b}
          adult={scanning}
          name={nameOf(scanning)}
          idType={given[scanning]?.idType ?? 'Aadhaar'}
          onSaved={() => {}}
          onClose={() => setScanning(undefined)}
        />
      )}
    </Card>
  )
}

function IdForm({ data, save, booking: b, blocked }: ScreenProps & { booking: Booking; blocked: boolean }) {
  const action = useAction(save)
  const [ids, setIds] = useState(() =>
    Array.from({ length: b.adults }, (_, i) => ({
      name: i === 0 ? guestName(data, b.guestId) : '',
      idType: 'Aadhaar' as IdType,
      last4: '',
    })),
  )
  const [scanning, setScanning] = useState<number>()
  const change = (index: number, next: Partial<(typeof ids)[number]>) => {
    action.setError('')
    setIds(ids.map((id, i) => (i === index ? { ...id, ...next } : id)))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.run(checkIn(data, b.id, ids))
  }
  return (
    <Card title="ID for each adult">
      <form onSubmit={submit} className="space-y-4">
        {ids.map((id, i) => (
          <fieldset key={i}>
            <legend className="mb-1 font-medium text-stone-900">Adult {i + 1}</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
              <div className="col-span-2 sm:col-span-1">
                <Field label="Name on ID">
                  <Input autoComplete="off" value={id.name} onChange={(e) => change(i, { name: e.target.value })} />
                </Field>
              </div>
              <Field label="ID type">
                <Select options={idTypes} value={id.idType} onChange={(e) => change(i, { idType: e.target.value as IdType })} />
              </Field>
              <Field label={id.idType === 'PAN card' ? 'Last 4 of PAN' : id.idType === 'Other ID' ? 'Last 4 of ID' : 'Last 4 digits'}>
                <Input
                  inputMode={['PAN card', 'Other ID'].includes(id.idType) ? 'text' : 'numeric'}
                  autoComplete="off"
                  maxLength={4}
                  value={id.last4}
                  onChange={(e) => change(i, { last4: e.target.value })}
                />
              </Field>
            </div>
            <IdDocuments data={data} save={save} documents={scansOf({ data, booking: b }, i)} />
            <Button className="mt-2" aria-label={`Scan ID of adult ${i + 1}`} onClick={() => setScanning(i)}>
              Scan ID
            </Button>
          </fieldset>
        ))}
        <ErrorNote>{action.error}</ErrorNote>
        <Button type="submit" look="primary" className="w-full" disabled={blocked}>
          {blocked ? 'Room not ready' : 'Complete check-in'}
        </Button>
      </form>
      {/* Outside the form, so Enter in the pop-up cannot complete the check-in */}
      {scanning !== undefined && (
        <ScanPopup
          data={data}
          save={save}
          booking={b}
          adult={scanning}
          name={ids[scanning].name}
          idType={ids[scanning].idType}
          onSaved={(id) => change(scanning, id)}
          onClose={() => setScanning(undefined)}
        />
      )}
    </Card>
  )
}

function PaymentForm({ data, save, booking: b, balance }: ScreenProps & { booking: Booking; balance: number }) {
  const action = useAction(save)
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<PaymentMode>('Cash')
  const [reference, setReference] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const paise = parseRupees(amount)
    if (paise === null) return action.setError('Enter the amount in rupees')
    if (paise > balance) return action.setError(`Only ${money(balance)} is due`)
    action.run(addPayment(data, b.id, { amount: paise, mode, reference: mode === 'Cash' ? '' : reference }))
  }
  return (
    <Card title="Take a payment" aside={`Optional, ${money(balance)} due`}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)">
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Mode">
            <Select options={modes} value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)} />
          </Field>
        </div>
        {mode !== 'Cash' && (
          <Field label="Reference (optional)">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        )}
        <ErrorNote>{action.error}</ErrorNote>
        <Button type="submit" className="w-full">
          Add payment
        </Button>
      </form>
    </Card>
  )
}
