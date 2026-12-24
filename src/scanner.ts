import { useEffect, useState } from 'react'

// A web page cannot use a scanner by itself. It asks scanner/scan-helper.ps1, which runs on the front desk computer.
const HELPER = 'http://localhost:47815'

export type Scanner = { id: string; name: string }
/** A card lies in the corner of the glass. A page is A4, such as an Aadhaar letter. */
export type ScanArea = 'card' | 'page'

async function ask(path: string, seconds: number, init: RequestInit = {}): Promise<Response> {
  const limit = AbortSignal.timeout(seconds * 1000)
  let reply: Response
  try {
    reply = await fetch(HELPER + path, { ...init, signal: init.signal ? AbortSignal.any([init.signal, limit]) : limit })
  } catch {
    throw new Error(
      limit.aborted
        ? 'The scanner did not answer. Check that it is on, then try again'
        : 'The scanner helper is not running. On the front desk computer, open “Start scanner” in the scanner folder, then try again',
    )
  }
  if (reply.ok) return reply
  const { error } = await reply.json().catch(() => ({}))
  throw new Error(error ?? 'The scan did not finish. Try again')
}

export async function scanPage(scanner: string, area: ScanArea, signal: AbortSignal): Promise<Blob> {
  const reply = await ask('/scan', 120, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scanner, area }),
    signal,
  })
  const image = await reply.blob()
  if (!image.size || !image.type.startsWith('image/')) throw new Error('The scanner sent an empty page. Try again')
  return image
}

/** The scanners connected now. `look` asks again. */
export function useScanners() {
  const [state, setState] = useState<{ scanners: Scanner[]; problem: string; looking: boolean }>({ scanners: [], problem: '', looking: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let left = false
    ask('/scanners', 20)
      .then((reply) => reply.json())
      .then(
        ({ scanners }: { scanners: Scanner[] }) => ({
          scanners,
          problem: scanners.length ? '' : 'No scanner is connected. Check that it is on and connected to this computer',
        }),
        (e: Error) => ({ scanners: [], problem: e.message }),
      )
      .then((found) => left || setState({ ...found, looking: false }))
    return () => {
      left = true
    }
  }, [turn])
  const look = () => {
    setState({ scanners: [], problem: '', looking: true })
    setTurn(turn + 1)
  }
  return { ...state, look }
}
