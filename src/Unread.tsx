import { useState } from 'react'
import { startAgain, unreadRecords } from './data.ts'
import { deviceToday } from './dates.ts'
import { saveFile } from './saveFile.ts'
import { Button, ErrorNote } from './ui.tsx'

/**
 * Shown instead of the app when the records saved in this browser cannot be read. Nothing can be saved while it shows,
 * so the unread records, which may be the only copy, stay exactly as they are until the owner has chosen.
 */
export default function Unread({ note }: { note: string }) {
  const [downloaded, setDownloaded] = useState(false)
  const [asking, setAsking] = useState(false)
  const [noRoom, setNoRoom] = useState(false)

  const download = () => {
    const text = unreadRecords()
    if (text === null) return
    saveFile(new Blob([text], { type: 'application/json' }), `sagar-records-unread-${deviceToday()}.json`)
    setDownloaded(true)
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-primary-dark p-4 text-stone-900">
      <div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
        <h1 className="text-xl font-bold text-primary-dark">The saved records could not be read</h1>
        <p>
          The records kept in this browser are damaged, or come from another version of the app. Nothing has been changed or
          deleted, and nothing will be until you choose.
        </p>
        <Button look="primary" className="w-full" onClick={download}>
          Download the unread records
        </Button>
        <p className="text-sm text-stone-600">
          Keep that file safe: whoever looks after this app can get the bookings and payments out of it. To go back to a backup,
          start again below and then use Settings, Records and backup.
        </p>
        {asking ? (
          <div className="space-y-3 rounded-xl border border-stone-300 p-3">
            <p>
              The app will open with its starting data: the rooms and made-up guests. The unread records are kept aside in this
              browser, and Settings can still download them.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button look="danger" onClick={() => setNoRoom(!startAgain())}>
                Yes, start again
              </Button>
              <Button onClick={() => setAsking(false)}>Not now</Button>
            </div>
            {noRoom && downloaded && (
              <Button className="w-full" onClick={() => startAgain(false)}>
                Start again without keeping them in this browser
              </Button>
            )}
          </div>
        ) : (
          <Button className="w-full" onClick={() => setAsking(true)}>
            Start again with the starting data
          </Button>
        )}
        <ErrorNote>{note}</ErrorNote>
      </div>
    </main>
  )
}
