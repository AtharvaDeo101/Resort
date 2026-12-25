import { type FormEvent, type ReactNode, useState } from 'react'
import { changePassword, signIn, signOut } from './cloud.ts'
import { startShared } from './data.ts'
import { screenLogo } from './logos.ts'
import type { Role, Settings } from './types.ts'
import { Button, ErrorNote, Field, Input, Popup } from './ui.tsx'

/** Shown instead of the app until someone with access is signed in. */
export default function Gate(props: {
  place: 'starting' | 'signed-out' | 'no-access' | 'empty'
  settings: Settings
  role?: Role
  error: string
  offline?: boolean
  saving?: boolean
}) {
  const { place, settings, role, error, offline, saving } = props
  return (
    <main className="grid min-h-dvh place-items-center bg-primary-dark p-4 text-stone-900">
      <div className="w-full max-w-sm">
        {/* The logo that comes with the app: the resort's own is among the records */}
        <img src={screenLogo(settings.resort)} alt={settings.resortName} className="mx-auto mb-6 h-28 w-auto object-contain" />
        <div className="space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
          {place === 'signed-out' && <SignIn />}
          {place === 'starting' && <p role="status">{offline ? 'No answer from the shared records. Check the internet. Trying again…' : 'Opening the records…'}</p>}
          {place === 'no-access' && (
            <Stop title="No access yet">You are signed in, but the owner has not given this login access to the records.</Stop>
          )}
          {place === 'empty' &&
            (role === 'Owner' ? (
              <>
                <h1 className="text-xl font-bold text-primary-dark">Set up the shared records</h1>
                <p>The database is empty. Both choices bring in the rooms and prices, which you can change in Settings.</p>
                <Button look="primary" className="w-full" disabled={saving} onClick={() => startShared(true)}>
                  Try it with made-up guests
                </Button>
                <Button className="w-full" disabled={saving} onClick={() => startShared(false)}>
                  Start with no guests
                </Button>
                <p className="text-sm text-stone-600">After trying it, Settings has “Start fresh”, which clears the made-up guests.</p>
              </>
            ) : (
              <Stop title="Not ready yet">The owner has to set up the records first.</Stop>
            ))}
          <ErrorNote>{error}</ErrorNote>
        </div>
      </div>
    </main>
  )
}

function Stop({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h1 className="text-xl font-bold text-primary-dark">{title}</h1>
      <p>{children}</p>
      <Button className="w-full" onClick={signOut}>
        Sign out
      </Button>
    </>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return setError('Enter your email and password')
    setError('')
    setBusy(true)
    try {
      await signIn(email, password)
    } catch (problem) {
      setError((problem as Error).message)
    }
    setBusy(false)
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <h1 className="text-xl font-bold text-primary-dark">Sign in</h1>
      <Field label="Email">
        <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password">
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" look="primary" className="w-full" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
      <p className="text-sm text-stone-600">Forgot it? Ask the owner for a new one.</p>
    </form>
  )
}

const shortest = 8

export function AccountPopup({ name, role, onClose }: { name: string; role: Role; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setNote('')
    if (password.length < shortest) return setError(`Use at least ${shortest} letters and numbers`)
    if (password !== again) return setError('The two passwords are different')
    setError('')
    setBusy(true)
    try {
      await changePassword(password)
      setPassword('')
      setAgain('')
      setNote('Your password is changed.')
    } catch (problem) {
      setError((problem as Error).message)
    }
    setBusy(false)
  }
  return (
    <Popup title={`${name}, ${role}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="New password">
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="The same password again">
          <Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <p role="status">{note}</p>
        <Button type="submit" className="w-full" disabled={busy || !password}>
          Change password
        </Button>
      </form>
      <div className="mt-5 grid grid-cols-2 gap-2 border-t border-stone-200 pt-4">
        <Button onClick={onClose}>Close</Button>
        <Button look="danger" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </Popup>
  )
}
