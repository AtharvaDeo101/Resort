import { type FormEvent, useState } from 'react'
import AnimatedList from '@/components/react-bits/animated-list.tsx'
import { lockBackup, openBackup } from '../backup.ts'
import { isShared } from '../cloud.ts'
import { forgetUnread, getState, hasOwnerPassword, isOwnerPassword, replaceAll, setOwnerPassword, unreadRecords } from '../data.ts'
import { deviceToday } from '../dates.ts'
import { allImages, imageKeys, removeImages, saveImages } from '../idImages.ts'
import { can, clearRecords, keepInvoiceNumbers } from '../rules.ts'
import { saveFile } from '../saveFile.ts'
import type { Data, ScreenProps } from '../types.ts'
import { Button, Card, ErrorNote, Field, Input } from '../ui.tsx'

type Props = Pick<ScreenProps, 'data' | 'role'>

const shortest = 8
const tooShort = `Use a password of at least ${shortest} letters and numbers`
const whyNot = () => getState().error || 'Not saved. Try again'

export default function RecordSettings(props: Props) {
  if (!can(props.role, 'settings')) return null
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SaveBackup />
        <RestoreBackup />
        {/* With a shared database everyone has their own sign-in instead */}
        {!isShared && <Password />}
        <StartFresh {...props} />
        {!isShared && <KeptAside />}
      </div>
      <Log data={props.data} />
    </div>
  )
}

/** Scanned pictures that no record needs any more. */
async function dropUnusedImages(data: Data) {
  const used = new Set(data.idDocuments.flatMap((d) => d.pages.map((p) => p.imageKey)))
  await removeImages((await imageKeys()).filter((key) => !used.has(key)))
}

function SaveBackup() {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setNote('')
    if (password.length < shortest) return setError(tooShort)
    if (password !== again) return setError('The two passwords are different')
    setError('')
    setBusy(true)
    try {
      const file = await lockBackup(getState().data, await allImages(), password)
      const name = `resort-backup-${deviceToday()}.json`
      saveFile(new Blob([file], { type: 'application/json' }), name)
      setNote(`${name} is in your Downloads folder. Copy it to another disk.`)
      setPassword('')
      setAgain('')
    } catch {
      setError('The backup could not be made')
    }
    setBusy(false)
  }
  return (
    <Card title="Save a backup">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-stone-600">
          All records and scanned IDs in one locked file. Without this password no one can open it, so keep the password safe.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Password for this file">
            <Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="The same password again">
            <Input type="password" autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} />
          </Field>
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" look="primary" disabled={busy}>
          {busy ? 'Making the file…' : 'Save backup file'}
        </Button>
        <p role="status">{note}</p>
      </form>
    </Card>
  )
}

/** Records that could not be read on an earlier day, which the app kept when the owner started again. */
function KeptAside() {
  const [text, setText] = useState(unreadRecords)
  const [asking, setAsking] = useState(false)
  if (text === null) return null
  return (
    <Card title="Records that could not be read">
      <div className="space-y-3">
        <p>
          On an earlier day the records saved in this browser could not be read, and the app started again. They are still kept aside here,
          {` ${Math.ceil(text.length / 1000).toLocaleString('en-IN')} thousand characters of them. `}
          Download them for whoever looks after the app. They take up space the records need, so delete them here once they are safe elsewhere.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => saveFile(new Blob([text], { type: 'application/json' }), `sagar-records-unread-${deviceToday()}.json`)}>Download them</Button>
          {asking ? (
            <>
              <Button
                look="danger"
                onClick={() => {
                  forgetUnread()
                  setText(null)
                }}
              >
                Yes, delete them
              </Button>
              <Button onClick={() => setAsking(false)}>Keep them</Button>
            </>
          ) : (
            <Button look="danger" onClick={() => setAsking(true)}>
              Delete them
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}

function RestoreBackup() {
  const [file, setFile] = useState<File>()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<Awaited<ReturnType<typeof openBackup>>>()

  const open = async (e: FormEvent) => {
    e.preventDefault()
    setNote('')
    setError('')
    if (!file) return setError('Choose the backup file')
    setBusy(true)
    let text: string | undefined
    try {
      text = await file.text()
    } catch {
      // The browser's own sentence about this is long and unclear
      setError('This file could not be read. It may have been changed or moved since it was chosen. Choose it again')
    }
    try {
      if (text !== undefined) setFound(await openBackup(text, password))
    } catch (problem) {
      setError((problem as Error).message)
    }
    setBusy(false)
  }
  const restore = async () => {
    if (!found) return
    const { settings } = found.data
    // Saved on an earlier day: open on today, as the app does with its own records
    const demoDate = settings.demoDate < deviceToday() ? deviceToday() : settings.demoDate
    try {
      await saveImages(found.images)
    } catch {
      return setError('Not restored. The scanned IDs could not be stored')
    }
    let done = false
    try {
      const restored = keepInvoiceNumbers({ ...found.data, settings: { ...settings, demoDate } }, getState().data)
      done = await replaceAll(restored, 'All records replaced from a backup')
    } catch {
      // Never silence: the owner is waiting to see whether the records were replaced
      return setError('Not restored. Something in this backup or in the present records could not be worked with, so nothing was changed')
    }
    if (!done) return setError(whyNot())
    await dropUnusedImages(getState().data).catch(() => {})
    setFound(undefined)
    setPassword('')
    setNote('The backup is restored.')
  }
  return (
    <Card title="Put a backup back">
      {found ? (
        <div className="space-y-3">
          <p>
            This file has {found.data.bookings.length} bookings, {found.data.guests.length} guests and {found.data.idDocuments.length} scanned
            IDs, last used on {found.data.settings.demoDate}. It replaces every record{isShared && ', for everyone'}, and that cannot be undone.
          </p>
          <ErrorNote>{error}</ErrorNote>
          <div className="flex gap-2">
            <Button onClick={() => setFound(undefined)}>Cancel</Button>
            <Button look="danger" onClick={restore}>
              Replace all records
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={open} className="space-y-3">
          <Field label="Backup file">
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => setFile(e.target.files?.[0])}
              className="w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:font-medium"
            />
          </Field>
          <Field label="Password of that file">
            <Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy}>
            {busy ? 'Opening…' : 'Open backup'}
          </Button>
          <p role="status">{note}</p>
        </form>
      )}
    </Card>
  )
}

function Password() {
  const [locked, setLocked] = useState(hasOwnerPassword)
  const [old, setOld] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const change = async (next: string) => {
    setNote('')
    if (next && next.length < shortest) return setError(tooShort)
    if (!(await isOwnerPassword(old))) return setError('The present password is wrong')
    try {
      await setOwnerPassword(next)
    } catch {
      return setError('Not saved. This browser refused to store it')
    }
    setError('')
    setOld('')
    setPassword('')
    setLocked(!!next)
    setNote(next ? 'Saved. Switch “View as” to Receptionist before staff use this computer.' : 'The password is removed.')
  }
  return (
    <Card title="Owner’s password" aside={locked ? 'On' : 'Off'}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          change(password)
        }}
        className="space-y-3"
      >
        <p className="text-sm text-stone-600">
          Asked when someone switches from Receptionist to Owner on this computer. It keeps staff out of the owner’s screens, but it is not
          a full login. If you forget it, it cannot be recovered.
        </p>
        {locked && (
          <Field label="Present password">
            <Input type="password" autoComplete="off" value={old} onChange={(e) => setOld(e.target.value)} />
          </Field>
        )}
        <Field label="New password">
          <Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!password}>
            Save password
          </Button>
          {locked && (
            <Button look="danger" onClick={() => change('')}>
              Remove password
            </Button>
          )}
        </div>
        <p role="status">{note}</p>
      </form>
    </Card>
  )
}

const word = 'CLEAR'

function StartFresh({ data, role }: Props) {
  const [typed, setTyped] = useState('')
  const [practice, setPractice] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const result = clearRecords(data, role, practice)
    if (!result.ok) return setError(result.reason)
    if (!(await replaceAll(result.data, 'All records cleared'))) return setError(whyNot())
    await dropUnusedImages(result.data).catch(() => {})
    setTyped('')
    setError('')
    setNote('The app is empty and ready for real records.')
  }
  return (
    <Card title="Start fresh">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-stone-600">
          Removes every guest, booking, bill, scanned ID, repair, stock item and staff record. Rooms, prices and resort details stay. It
          cannot be undone, so save a backup first.
        </p>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={practice} onChange={(e) => setPractice(e.target.checked)} />
          <span>
            All bills so far were only practice, so start invoice numbers at 0001.
            <span className="block text-sm text-stone-600">Leave this off if any guest was given an invoice. The numbers then go on from the last one.</span>
          </span>
        </label>
        <Field label={`Type ${word} to confirm`}>
          <Input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" look="danger" disabled={typed.trim().toUpperCase() !== word}>
          Clear all records
        </Button>
        <p role="status">{note}</p>
      </form>
    </Card>
  )
}

const step = 50

function Log({ data }: Pick<Props, 'data'>) {
  const [shown, setShown] = useState(step)
  const newest = data.log.toReversed()
  const when = (at: string) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <Card title="What was done" aside="Newest first">
      {newest.length === 0 && <p>Nothing yet. Every change from now on is listed here.</p>}
      <AnimatedList>
        {newest.slice(0, shown).map((entry, i) => (
          <li key={newest.length - i} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2">
            <span className="w-36 text-sm text-stone-600 tabular-nums">{when(entry.at)}</span>
            <span className="w-24 text-sm text-stone-600">{entry.name ?? entry.role}</span>
            <span className="min-w-0 flex-1 basis-60 wrap-anywhere">{entry.text}</span>
          </li>
        ))}
      </AnimatedList>
      {newest.length > shown && (
        <Button className="mt-3" onClick={() => setShown(shown + step)}>
          Show older
        </Button>
      )}
    </Card>
  )
}
