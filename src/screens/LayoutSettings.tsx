// Which rooms are in which building and on which floor, for the 3D and floor views of Rooms.

import { useState } from 'react'
import { propertyOf, readRooms, saveLayout, unplaced, writeRooms } from '../property.ts'
import type { Block } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input, Select } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

/** As typed. The rooms are read when it is saved. */
type Draft = Omit<Block, 'floors'> & { floors: { name: string; rooms: string }[] }

const draftOf = (layout: Block[]): Draft[] => layout.map((b) => ({ ...b, floors: b.floors.map((f) => ({ name: f.name, rooms: writeRooms(f.rooms) })) }))
const layoutOf = (draft: Draft[]): Block[] => draft.map((b) => ({ ...b, floors: b.floors.map((f) => ({ name: f.name, rooms: readRooms(f.rooms) })) }))
const kinds = { Building: 'Building with floors', Cottages: 'Separate cottages or villas' } as const

export default function LayoutSettings({ data, role, save, go }: Pick<ScreenProps, 'data' | 'role' | 'save' | 'go'>) {
  const action = useAction(save)
  const [draft, setDraft] = useState(() => draftOf(propertyOf(data)))
  const [saved, setSaved] = useState(false)
  const missing = unplaced(data, layoutOf(draft))
  const edit = (next: Draft[]) => {
    setSaved(false)
    setDraft(next)
  }
  const change = (at: number, part: Partial<Draft>) => edit(draft.map((b, i) => (i === at ? { ...b, ...part } : b)))

  return (
    <Card title="Building layout for the 3D view">
      <p className="mb-4 text-sm text-stone-600">
        {data.settings.layout ? 'This is how the rooms stand in the 3D view.' : 'This is only a guess. Change it to match the real property.'} Type the room numbers of each floor from left to right, as seen from the front, with commas between. A dash
        is a gap, such as the stairs or a lift.
      </p>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setSaved(await action.run(saveLayout(data, layoutOf(draft), role)))
        }}
      >
        {draft.map((b, at) => {
          const floor = b.kind === 'Building' ? 'floor' : 'row'
          const setFloor = (i: number, part: Partial<Draft['floors'][number]>) => change(at, { floors: b.floors.map((f, j) => (j === i ? { ...f, ...part } : f)) })
          return (
            <fieldset key={b.id} className="rounded-xl border border-stone-300 p-4">
              <legend className="px-1 font-medium text-stone-900">{b.name || 'New building'}</legend>
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Field label="Name">
                  <Input value={b.name} onChange={(e) => change(at, { name: e.target.value })} />
                </Field>
                <Field label="Kind">
                  <Select options={Object.values(kinds)} value={kinds[b.kind]} onChange={(e) => change(at, { kind: e.target.value === kinds.Building ? 'Building' : 'Cottages' })} />
                </Field>
                <Button look="danger" disabled={draft.length === 1} aria-label={`Remove ${b.name || 'this building'}`} onClick={() => edit(draft.filter((_, i) => i !== at))}>
                  Remove
                </Button>
              </div>
              <ol className="mt-3 space-y-3">
                {b.floors.map((f, i) => (
                  <li key={i} className="grid items-end gap-3 border-t border-stone-200 pt-3 sm:grid-cols-[9rem_1fr_auto]">
                    <Field label={i ? `Name of this ${floor}` : b.kind === 'Building' ? 'Lowest floor' : 'First row'}>
                      <Input value={f.name} onChange={(e) => setFloor(i, { name: e.target.value })} />
                    </Field>
                    <Field label="Rooms, left to right">
                      <Input autoComplete="off" placeholder="101, 102, -, 103" value={f.rooms} onChange={(e) => setFloor(i, { rooms: e.target.value })} />
                    </Field>
                    <Button disabled={b.floors.length === 1} aria-label={`Remove ${f.name || floor} of ${b.name}`} onClick={() => change(at, { floors: b.floors.filter((_, j) => j !== i) })}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ol>
              <Button className="mt-3" onClick={() => change(at, { floors: [...b.floors, { name: `${b.kind === 'Building' ? 'Floor' : 'Row'} ${b.floors.length + 1}`, rooms: '' }] })}>
                Add a {floor} {b.kind === 'Building' && 'on top'}
              </Button>
            </fieldset>
          )
        })}
        <Button onClick={() => edit([...draft, { id: `b${Math.max(0, ...draft.map((b) => Number(/^b(\d+)$/.exec(b.id)?.[1] ?? 0))) + 1}`, name: '', kind: 'Building', floors: [{ name: 'Floor 1', rooms: '' }] }])}>
          Add a building or cottages
        </Button>
        {missing.length > 0 && (
          <p role="status" className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950">
            Not placed yet: {missing.join(', ')}. They will stand beside other rooms of their type.
          </p>
        )}
        <ErrorNote>{action.error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-3">
          <Button look="primary" type="submit">
            Save layout
          </Button>
          <Button onClick={() => go('rooms')}>See the rooms</Button>
          {data.settings.layout && (
            <Button
              onClick={async () => {
                if (await action.run(saveLayout(data, undefined, role))) edit(draftOf(propertyOf({ ...data, settings: { ...data.settings, layout: undefined } })))
              }}
            >
              Go back to the guess
            </Button>
          )}
          {saved && (
            <span role="status" className="font-medium text-emerald-800">
              Saved
            </span>
          )}
        </div>
      </form>
    </Card>
  )
}
