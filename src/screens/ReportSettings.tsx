import { FileDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Period, periods, type Range, rangeOf } from '../insights.ts'
import { reportDate, type ReportKind, reportKinds, buildReport } from '../reports.ts'
import ReportPaper from '../ReportPaper.tsx'
import { can } from '../rules.ts'
import { saveFile } from '../saveFile.ts'
import { Button, Card, ErrorNote, Field, Input, OwnerOnly, Select } from '../ui.tsx'
import type { ScreenProps } from './props.ts'

const chosen = 'Choose dates'
/** How many rows of each table are shown on the page. The PDF has them all. */
const previewRows = 40
const about: Record<ReportKind, string> = {
  'Complete report': 'All the other reports in one file, with an overview first.',
  Clients: 'Every client with contact details, bookings, nights, amount billed and balance.',
  Bookings: 'Every booking with its room, dates, status, bill and balance.',
  'Payments and sales': 'Every payment and refund, totals by cash, UPI, card and bank, and what was sold.',
  'GST invoices': 'Every invoice with taxable amount, CGST and SGST, and totals by GST rate.',
  Rooms: 'Nights used, occupancy and sales of every room and room type.',
  Staff: 'Everyone on the staff with role, shift, mobile and days present or absent.',
  Inventory: 'Every stock item with what was added, used and damaged, and what is left.',
}

export default function ReportSettings({ data, role }: Pick<ScreenProps, 'data' | 'role'>) {
  const [kind, setKind] = useState<ReportKind>('Complete report')
  const [period, setPeriod] = useState<Period | typeof chosen>('This month')
  const [dates, setDates] = useState<Range>(() => rangeOf(data, 'This month'))
  const [making, setMaking] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const paper = useRef<HTMLElement>(null)
  // The whole report is drawn only while its PDF is being made. On the page, long tables stop after a few rows:
  // drawing ten thousand rows there held the page still for many seconds.
  const [whole, setWhole] = useState(false)

  const range = useMemo(() => (period === chosen ? dates : rangeOf(data, period)), [data, period, dates])
  const wrong = !range.from || !range.to ? 'Choose both dates' : range.from > range.to ? 'The first date must be before the last' : ''
  const sections = useMemo(() => (wrong ? [] : buildReport(data, kind, range, period === 'All records')), [data, kind, range, period, wrong])
  if (!can(role, 'revenue')) return <OwnerOnly title="Generate report" />

  const title = kind === 'Complete report' ? kind : `${kind} report`
  const change = () => {
    setSaved('')
    setError('')
  }
  const generate = async () => {
    change()
    setMaking(true)
    // Lets the button show that it is working before the page is measured
    await new Promise((r) => setTimeout(r, 50))
    try {
      flushSync(() => setWhole(true))
      if (!paper.current) throw new Error('The report is not on the page')
      const { invoicePdf } = await import('../invoicePdf.ts')
      const name = `${title}, ${reportDate(range.from)} to ${reportDate(range.to)}`
      saveFile(await invoicePdf(paper.current, name, `${data.settings.resortName}, ${title.toLowerCase()}, ${reportDate(range.from)} to ${reportDate(range.to)}`), `${name}.pdf`)
      setSaved(`${name}.pdf is in your Downloads folder.`)
    } catch {
      setError('The PDF could not be made. Try again, or choose fewer days')
    }
    setWhole(false)
    setMaking(false)
  }

  return (
    <div className="space-y-4">
      <Card title="Generate report">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Report">
            <Select options={reportKinds} value={kind} onChange={(e) => (setKind(e.target.value as ReportKind), change())} />
          </Field>
          <Field label="Dates">
            <Select
              options={[...periods, chosen]}
              value={period}
              onChange={(e) => {
                // Starts from the dates that were showing
                if (e.target.value === chosen) setDates(range)
                setPeriod(e.target.value as Period | typeof chosen)
                change()
              }}
            />
          </Field>
          {period === chosen && (
            <>
              <Field label="From">
                <Input type="date" value={dates.from} onChange={(e) => (setDates({ ...dates, from: e.target.value }), change())} />
              </Field>
              <Field label="To">
                <Input type="date" value={dates.to} onChange={(e) => (setDates({ ...dates, to: e.target.value }), change())} />
              </Field>
            </>
          )}
        </div>
        <p className="mt-3">{about[kind]}</p>
        <p className="mt-1 text-sm text-stone-600">The file has guests’ names and phone numbers. Share it only with people who need it. ID numbers are never in it.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button look="primary" className="inline-flex items-center gap-2" disabled={making || !!wrong} onClick={generate}>
            <FileDown aria-hidden className="size-5" /> {making ? 'Making the PDF…' : 'Generate PDF'}
          </Button>
          <span role="status">{saved}</span>
        </div>
        <div className="mt-3">
          <ErrorNote>{error || wrong}</ErrorNote>
        </div>
      </Card>
      {!wrong && (
        <Card title="What will be in it">
          <div tabIndex={0} role="region" aria-label="The report" className="max-h-[70vh] overflow-auto rounded-lg border border-stone-300 bg-stone-200 p-3">
            <div className="mx-auto w-fit shadow-lg">
              <ReportPaper settings={data.settings} title={title} range={range} sections={sections} mostRows={previewRows} />
            </div>
          </div>
        </Card>
      )}
      {whole && (
        <div hidden>
          <ReportPaper ref={paper} settings={data.settings} title={title} range={range} sections={sections} />
        </div>
      )}
    </div>
  )
}
