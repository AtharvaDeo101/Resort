import { idTypes, setScanner, setTwoSided } from '../rules.ts'
import { useScanners } from '../scanner.ts'
import { Button, Card, ErrorNote } from '../ui.tsx'
import { type ScreenProps, useAction } from './props.ts'

/** Which IDs need both sides scanned, and whether the scanner can be reached. */
export default function ScannerSettings({ data, role, save }: Pick<ScreenProps, 'data' | 'role' | 'save'>) {
  const action = useAction(save)
  const scanner = useAction(save)
  const using = !data.settings.scannerOff
  return (
    <div className="space-y-4">
      <Card title="Use the ID scanner">
        <div className="flex items-center justify-between gap-3">
          <p>
            {using
              ? 'ON: check-in shows “Scan ID”. Switch it off while the scanner is not connected or has a problem.'
              : 'OFF: scanning is skipped. At check-in, staff only type the name, ID type and last 4 digits.'}
          </p>
          <Switch on={using} label="Use the ID scanner" onSwitch={() => scanner.run(setScanner(data, !using, role))} />
        </div>
        <p className="mt-2 text-sm text-stone-600">IDs already scanned stay saved, whichever you choose.</p>
        <ErrorNote>{scanner.error}</ErrorNote>
      </Card>
      {using && (
        <>
          <Card title="Two-Side Scan">
            <p className="mb-3 text-sm text-stone-600">
              ON: staff must scan the front and the back. OFF: the front only. Scans already saved do not change.
            </p>
            <ul className="divide-y divide-stone-200 border-y border-stone-200">
              {idTypes.map((type) => {
                const on = data.settings.twoSidedIds.includes(type)
                return (
                  <li key={type} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-medium text-stone-900">{type}</span>
                    <Switch on={on} label={`Two-Side Scan for ${type}`} onSwitch={() => action.run(setTwoSided(data, type, !on, role))} />
                  </li>
                )
              })}
            </ul>
            <div className="mt-3">
              <ErrorNote>{action.error}</ErrorNote>
            </div>
          </Card>
          <Connection />
        </>
      )}
    </div>
  )
}

function Switch({ on, label, onSwitch }: { on: boolean; label: string; onSwitch: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onSwitch}
      className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2 font-medium focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span className="w-8 text-right">{on ? 'ON' : 'OFF'}</span>
      <span className={`flex h-6 w-11 items-center rounded-full p-0.5 ${on ? 'justify-end bg-primary' : 'bg-stone-400'}`}>
        <span className="size-5 rounded-full bg-white" />
      </span>
    </button>
  )
}

function Connection() {
  const { scanners, problem, looking, look } = useScanners()
  return (
    <Card title="Scanner">
      <div className="space-y-3">
        {looking && <p role="status">Looking for the scanner…</p>}
        {scanners.length > 0 && <p>Connected: {scanners.map((s) => s.name).join(', ')}</p>}
        <ErrorNote>{problem && `${problem}.`}</ErrorNote>
        <Button disabled={looking} onClick={look}>
          Check again
        </Button>
      </div>
    </Card>
  )
}
