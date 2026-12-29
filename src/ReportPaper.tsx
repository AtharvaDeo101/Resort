import '@fontsource-variable/montserrat/wght.css'
import type { Ref } from 'react'
import { screenLogo } from './logos.ts'
import { reportDate, type Section } from './reports.ts'
import { resortGstin } from './rules.ts'
import type { Range } from './insights.ts'
import type { Settings } from './types.ts'

/** With `mostRows`, each table stops there and says how many more there are: for looking at, not for the PDF. */
type PaperProps = { settings: Settings; title: string; range: Range; sections: Section[]; mostRows?: number; ref?: Ref<HTMLElement> }

/** A word too long for its column, such as an email address. It may be broken anywhere, or it would push the table off the paper. */
const hasLongWord = (text: string) => text.split(/\s+/).some((word) => word.length > 28)

/** A report on A4, shown on screen and copied into the PDF by invoicePdf.ts. Solid colours only, for that reason. */
export default function ReportPaper({ settings, title, range, sections, mostRows, ref }: PaperProps) {
  const { resortName, resort } = settings
  const gstin = resortGstin(settings)
  return (
    <article ref={ref} className="w-[210mm] bg-white font-[Montserrat_Variable,Montserrat,sans-serif] text-[9px] leading-[1.5] font-medium text-[#26302d]">
      <header className="flex items-center gap-6 bg-primary-dark px-[12mm] py-[7mm] text-white">
        <img src={screenLogo(resort)} alt="" className="h-[20mm] w-[30mm] object-contain" />
        <div className="flex-1">
          <p className="text-[18px] leading-tight font-bold">{title}</p>
          <p className="mt-1 text-[11px]">{range.from === range.to ? reportDate(range.from) : `${reportDate(range.from)} to ${reportDate(range.to)}`}</p>
        </div>
        <div className="max-w-[70mm] text-right">
          <p className="text-[12px] font-bold wrap-anywhere">{resortName}</p>
          <p className="mt-0.5 text-[8.5px]">{resort.address.replaceAll('\n', ' ')}</p>
          {gstin && <p className="mt-0.5 text-[8.5px]">GST No. {gstin}</p>}
        </div>
      </header>
      <div className="px-[12mm] pt-[5mm] pb-[4mm]">
        <p>Made on {reportDate(settings.demoDate)}. For the owner only.</p>
        {sections.map((s) => (
          <PaperSection key={s.title} {...s} mostRows={mostRows} />
        ))}
      </div>
    </article>
  )
}

function PaperSection({ title, note, figures, columns = [], rows: all, total, empty, mostRows }: Section & { mostRows?: number }) {
  const rows = mostRows && all && all.length > mostRows ? all.slice(0, mostRows) : all
  const right = columns.map((c) => c.startsWith('#'))
  const cell = (i: number) => `px-1.5 py-1 align-top ${right[i] ? 'text-right whitespace-nowrap' : 'text-left'}`
  return (
    <section className="mt-[6mm]">
      <h3 className="break-after-avoid text-[13px] font-bold text-primary-dark">{title}</h3>
      {note && <p className="mt-0.5 break-after-avoid text-[#5b6662]">{note}</p>}
      {figures && (
        <dl className="mt-2 grid grid-cols-4 gap-1.5">
          {figures.map(([label, value]) => (
            <div key={label} className="break-inside-avoid rounded-md bg-primary-50 px-2.5 py-1.5">
              <dt className="text-[8.5px]">{label}</dt>
              <dd className="mt-0.5 text-[13px] font-bold text-primary-dark">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {rows &&
        (rows.length ? (
          <table className="mt-2 w-full border-collapse">
            <thead className="break-after-avoid">
              <tr>
                {columns.map((c, i) => (
                  <th key={c} scope="col" className={`bg-primary-100 font-bold text-primary-dark ${cell(i)}`}>
                    {c.replace('#', '')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, n) => (
                <tr key={n} className="break-inside-avoid border-b border-[#dfe5e3]">
                  {row.map((text, i) => (
                    <td key={i} className={`${/^\d{1,2} \w+ \d{4}$/.test(text) ? 'whitespace-nowrap' : hasLongWord(text) ? 'wrap-anywhere' : 'wrap-break-word'} ${cell(i)}`}>
                      {text}
                    </td>
                  ))}
                </tr>
              ))}
              {all && rows && all.length > rows.length && (
                <tr>
                  <td colSpan={columns.length} className="px-1.5 py-1.5 text-[#5b6662]">
                    And {(all.length - rows.length).toLocaleString('en-IN')} more rows, which are all in the PDF.
                  </td>
                </tr>
              )}
              {total && (
                <tr className="break-inside-avoid">
                  {total.map((text, i) => (
                    <td key={i} className={`bg-primary-50 font-bold text-primary-dark ${i ? '' : 'whitespace-nowrap'} ${cell(i)}`}>
                      {text}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="mt-2">{empty}</p>
        ))}
    </section>
  )
}
