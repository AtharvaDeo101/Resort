import { type FormEvent, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import LayoutSettings from './LayoutSettings.tsx'
import { addUnit, removeSpec, removeUnit, saveSpec, saveUnit, setSpecRooms, specsOf } from '../rules.ts'
import type { RoomSpec, Unit } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Popup, PopupButtons, Select, Specs } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

type Props = Pick<ScreenProps, 'data' | 'role' | 'save'>
type WithGo = Props & Pick<ScreenProps, 'go'>

const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])
const roomCount = (n: number) => `${n} ${n === 1 ? 'room' : 'rooms'}`

export default function RoomSettings({ go, ...props }: WithGo) {
  return (
    <div className="space-y-4">
      <SpecList {...props} />
      <RoomList {...props} />
      {/* Starts afresh when a room is added or removed, so it can be placed */}
      <LayoutSettings key={props.data.units.length} {...props} go={go} />
    </div>
  )
}

// ---------- Specifications ----------

type SpecPopup = { kind: 'rename' | 'rooms' | 'delete'; spec: RoomSpec }

function SpecList(props: Props) {
  const { data, role, save } = props
  const action = useAction(save)
  const [name, setName] = useState('')
  const [open, setOpen] = useState<SpecPopup>()
  const close = () => setOpen(undefined)
  const having = (spec: RoomSpec) => data.units.filter((u) => u.specIds.includes(spec.id)).length

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (await action.run(saveSpec(data, { id: '', name }, role))) setName('')
  }
  return (
    <Card title="Room specifications" aside={data.roomSpecs.length}>
      <p className="mb-3 text-sm text-stone-600">Staff see these beside the room number when they choose a room for a guest.</p>
      <AnimatedList>
        {data.roomSpecs.map((spec) => (
          <li key={spec.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <span className="min-w-40 flex-1">
              <span className="font-medium text-stone-900">{spec.name}</span>{' '}
              <span className="text-sm text-stone-600">{having(spec) ? roomCount(having(spec)) : 'no rooms yet'}</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button aria-label={`Choose rooms for ${spec.name}`} onClick={() => setOpen({ kind: 'rooms', spec })}>
                Choose rooms
              </Button>
              <Button aria-label={`Rename ${spec.name}`} onClick={() => setOpen({ kind: 'rename', spec })}>
                Rename
              </Button>
              <Button look="danger" aria-label={`Delete ${spec.name}`} onClick={() => setOpen({ kind: 'delete', spec })}>
                Delete
              </Button>
            </span>
          </li>
        ))}
        {data.roomSpecs.length === 0 && <li className="py-3">No specifications yet. Add the first one below.</li>}
      </AnimatedList>
      <form onSubmit={add} className="mt-4 flex items-end gap-3">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <Field label="New specification">
            <Input value={name} placeholder="Such as Bathtub" onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Button type="submit">Add</Button>
      </form>
      <div className="mt-3">
        <ErrorNote>{action.error}</ErrorNote>
      </div>

      {open?.kind === 'rename' && <RenamePopup {...props} spec={open.spec} onClose={close} />}
      {open?.kind === 'rooms' && <SpecRoomsPopup {...props} spec={open.spec} onClose={close} />}
      {open?.kind === 'delete' && (
        <Popup title={`Delete ${open.spec.name}?`} onClose={close}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (await action.run(removeSpec(data, open.spec.id, role))) close()
            }}
            className="space-y-3"
          >
            <p>{having(open.spec) ? `It is also taken off ${roomCount(having(open.spec))}.` : 'No room has it.'}</p>
            <PopupButtons onClose={close}>Delete</PopupButtons>
          </form>
        </Popup>
      )}
    </Card>
  )
}

function RenamePopup({ data, role, save, spec, onClose }: Props & { spec: RoomSpec; onClose: () => void }) {
  const action = useAction(save)
  const [name, setName] = useState(spec.name)
  return (
    <Popup title={`Rename ${spec.name}`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await action.run(saveSpec(data, { id: spec.id, name }, role))) onClose()
        }}
        className="space-y-3"
      >
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Save</PopupButtons>
      </form>
    </Popup>
  )
}

const tickBox =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-300 px-2 has-checked:border-primary has-checked:bg-primary-50'

/** One specification, many rooms at once. */
function SpecRoomsPopup({ data, role, save, spec, onClose }: Props & { spec: RoomSpec; onClose: () => void }) {
  const action = useAction(save)
  const [ticked, setTicked] = useState(() => data.units.filter((u) => u.specIds.includes(spec.id)).map((u) => u.id))
  return (
    <Popup title={`Rooms with ${spec.name}`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await action.run(setSpecRooms(data, spec.id, ticked, role))) onClose()
        }}
        className="space-y-3"
      >
        <div className="max-h-[55dvh] space-y-4 overflow-y-auto pr-1">
          {data.roomTypes.map((type) => {
            const ids = data.units.filter((u) => u.roomTypeId === type.id).map((u) => u.id)
            const all = ids.every((id) => ticked.includes(id))
            if (!ids.length) return null
            return (
              <fieldset key={type.id}>
                <legend className="flex w-full items-center justify-between">
                  <span className="font-medium text-stone-900">{type.name}</span>
                  <button
                    type="button"
                    className="min-h-11 px-2 text-sm font-medium text-primary underline"
                    onClick={() => setTicked([...ticked.filter((id) => !ids.includes(id)), ...(all ? [] : ids)])}
                  >
                    {all ? 'Clear all' : 'Tick all'}
                  </button>
                </legend>
                <div className="grid grid-cols-4 gap-2">
                  {ids.map((id) => (
                    <label key={id} className={tickBox}>
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={ticked.includes(id)}
                        onChange={() => setTicked(toggle(ticked, id))}
                      />
                      {id}
                    </label>
                  ))}
                </div>
              </fieldset>
            )
          })}
        </div>
        <p role="status" className="text-sm text-stone-600">
          {roomCount(ticked.length)} ticked
        </p>
        <ErrorNote>{action.error}</ErrorNote>
        <PopupButtons onClose={onClose}>Save</PopupButtons>
      </form>
    </Popup>
  )
}

// ---------- Rooms ----------

function RoomList(props: Props) {
  const { data } = props
  const [number, setNumber] = useState('')
  const [open, setOpen] = useState<Unit | 'new'>()
  const shown = data.units.filter((u) => u.id.includes(number.trim().toUpperCase()))
  return (
    <Card title="Rooms" aside={data.units.length}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="w-48">
          <Field label="Find a room number">
            <Input type="search" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
        </div>
        <Button look="primary" onClick={() => setOpen('new')}>
          Add a room
        </Button>
      </div>
      <div className="space-y-4">
        {shown.length === 0 && <p>No room has this number.</p>}
        {data.roomTypes.map((type) => {
          const units = shown.filter((u) => u.roomTypeId === type.id)
          if (!units.length) return null
          return (
            <div key={type.id}>
              <h3 className="mb-1 font-medium text-stone-900">{type.name}</h3>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {units.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      aria-label={`Edit ${u.id}`}
                      onClick={() => setOpen(u)}
                      className="flex h-full min-h-11 w-full flex-col justify-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-left hover:border-primary hover:bg-primary-50"
                    >
                      <span className="font-semibold text-stone-900">{u.id}</span>
                      <Specs names={specsOf(data, u.id)} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      {open && <RoomPopup {...props} unit={open === 'new' ? undefined : open} onClose={() => setOpen(undefined)} />}
    </Card>
  )
}

function RoomPopup({ data, role, save, unit, onClose }: Props & { unit?: Unit; onClose: () => void }) {
  const action = useAction(save)
  const [id, setId] = useState('')
  const [typeId, setTypeId] = useState(unit?.roomTypeId ?? data.roomTypes[0].id)
  const [specIds, setSpecIds] = useState(unit?.specIds ?? [])
  const [removing, setRemoving] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const result = unit
      ? saveUnit(data, unit.id, { roomTypeId: typeId, specIds }, role)
      : addUnit(data, id, typeId, role, specIds)
    if (await action.run(result)) onClose()
  }
  return (
    <Popup title={unit ? `Room ${unit.id}` : 'Add a room'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!unit && (
          <Field label="Room number">
            <Input autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} />
          </Field>
        )}
        <Field label="Room type">
          <Select
            options={data.roomTypes.map((t) => t.name)}
            value={data.roomTypes.find((t) => t.id === typeId)!.name}
            onChange={(e) => setTypeId(data.roomTypes.find((t) => t.name === e.target.value)!.id)}
          />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm text-stone-600">Specifications</legend>
          <div className="grid max-h-[40dvh] grid-cols-1 gap-2 overflow-y-auto min-[24rem]:grid-cols-2">
            {data.roomSpecs.map((s) => (
              <label key={s.id} className={tickBox}>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={specIds.includes(s.id)}
                  onChange={() => setSpecIds(toggle(specIds, s.id))}
                />
                <span className="min-w-0 text-sm wrap-anywhere">{s.name}</span>
              </label>
            ))}
          </div>
          {data.roomSpecs.length === 0 && <p>Add specifications to the list first.</p>}
        </fieldset>
        <ErrorNote>{action.error}</ErrorNote>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {unit && removing ? (
            // Asked first, like deleting a specification or a scan: it cannot be undone from here
            <div role="alert" className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-red-50 p-2">
              <span className="mr-auto">Remove room {unit.id} for good?</span>
              <Button look="danger" onClick={async () => (await action.run(removeUnit(data, unit.id, role))) ? onClose() : setRemoving(false)}>
                Yes, remove it
              </Button>
              <Button onClick={() => setRemoving(false)}>Keep it</Button>
            </div>
          ) : unit ? (
            <Button look="danger" onClick={() => setRemoving(true)}>
              Remove room
            </Button>
          ) : (
            <span />
          )}
          {!removing && <PopupButtons onClose={onClose}>{unit ? 'Save' : 'Add room'}</PopupButtons>}
        </div>
      </form>
    </Popup>
  )
}
