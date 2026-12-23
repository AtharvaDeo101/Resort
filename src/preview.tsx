// Development only: runs Developer B's screens at /preview.html until App.tsx and data.ts can.
// Not part of the build and saves nothing. Delete this file and preview.html once the shell is ready.
/* oxlint-disable react/only-export-components */

import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { addDays, type Role } from './rules.ts'
import { sampleData } from './sample.ts'
import CheckOut from './screens/CheckOut.tsx'
import Inventory from './screens/Inventory.tsx'
import type { Screen, ScreenProps } from './screens/props.ts'
import Rooms from './screens/Rooms.tsx'
import Settings from './screens/Settings.tsx'
import Staff from './screens/Staff.tsx'
import Today from './screens/Today.tsx'

const start = () => sampleData(new Date().toLocaleDateString('en-CA'))
const menu: Screen[] = ['today', 'check-out', 'rooms', 'inventory', 'staff', 'settings']
const readHash = () => location.hash.slice(1).split('/') as [Screen, string?]

function Preview() {
  const [data, setData] = useState(start)
  const [role, setRole] = useState<Role>('Owner')
  const [[screen, bookingId], setPlace] = useState(readHash)
  useEffect(() => {
    const update = () => setPlace(readHash())
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])

  const props: ScreenProps = {
    data,
    role,
    save: setData,
    go: (next, id) => {
      location.hash = id ? `${next}/${id}` : next
    },
  }
  const nextDay = () =>
    setData({ ...data, settings: { ...data.settings, demoDate: addDays(data.settings.demoDate, 1) } })

  const link = 'min-h-11 px-2 underline'
  return (
    <div className="min-h-screen bg-stone-50">
      <nav className="flex flex-wrap items-center bg-stone-200 px-2 text-sm">
        {menu.map((s) => (
          <button key={s} type="button" className={link} onClick={() => props.go(s)}>
            {s}
          </button>
        ))}
        <button type="button" className={link} onClick={() => setRole(role === 'Owner' ? 'Receptionist' : 'Owner')}>
          View as: {role}
        </button>
        <button type="button" className={link} onClick={nextDay}>
          Next day ({data.settings.demoDate})
        </button>
        <button type="button" className={link} onClick={() => setData(start())}>
          Reset
        </button>
      </nav>
      {screen === 'check-out' ? (
        <CheckOut {...props} bookingId={bookingId} />
      ) : screen === 'rooms' ? (
        <Rooms {...props} />
      ) : screen === 'inventory' ? (
        <Inventory {...props} />
      ) : screen === 'staff' ? (
        <Staff {...props} />
      ) : screen === 'settings' ? (
        <Settings {...props} />
      ) : screen === 'check-in' ? (
        <p className="p-4">Check-in for {bookingId} is Developer A's screen.</p>
      ) : (
        <Today {...props} />
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
)
