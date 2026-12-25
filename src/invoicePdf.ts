// Turns the printed invoice into a PDF file. The page is laid out by the browser exactly as for printing, then every
// line of text, rule and picture is copied to the same place in the PDF. So there is one design, and real text.

import bold from '@expo-google-fonts/montserrat/700Bold/Montserrat_700Bold.ttf?url'
import medium from '@expo-google-fonts/montserrat/500Medium/Montserrat_500Medium.ttf?url'
import semibold from '@expo-google-fonts/montserrat/600SemiBold/Montserrat_600SemiBold.ttf?url'
import { loadInvoiceFont } from './invoiceFont.ts'

const MM = 25.4 / 96
const margin = 14
/** What fits between the margins of an A4 page, in CSS pixels. */
const pageHeight = (297 - 2 * margin) / MM
/** How far Montserrat's letters reach above the line, as a share of the font size. */
const ascent = 0.968
const grey: Colour = [107, 118, 114]

type Colour = [number, number, number]
type Box = { left: number; top: number; width: number; height: number }
type Item = Box &
  (
    | { kind: 'text'; text: string; size: number; weight: string; colour: Colour; right: boolean }
    | { kind: 'rule'; colour: Colour }
    | { kind: 'image'; image: HTMLImageElement }
  )
type Sheet = { start: number; end: number; head: Item[]; headHeight: number }

const colourOf = (css: string): Colour => {
  const [r, g, b] = css.match(/[\d.]+/g)!.map(Number)
  return [r, g, b]
}

/** The lines a piece of text was broken into, each with its place. */
function linesOf(node: Text): { text: string; box: DOMRect }[] {
  const range = document.createRange()
  const lines: { from: number; to: number; top: number }[] = []
  for (let i = 0; i < node.data.length; i++) {
    if (/\s/.test(node.data[i])) continue
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const { top } = range.getBoundingClientRect()
    const line = lines.at(-1)
    if (line && Math.abs(line.top - top) < 2) line.to = i + 1
    else lines.push({ from: i, to: i + 1, top })
  }
  return lines.map(({ from, to }) => {
    range.setStart(node, from)
    range.setEnd(node, to)
    return { text: node.data.slice(from, to).replace(/\s+/g, ' '), box: range.getBoundingClientRect() }
  })
}

function itemsIn(root: HTMLElement, origin: DOMRect): Item[] {
  const place = (r: DOMRect): Box => ({ left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height })
  const items: Item[] = []
  for (const element of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const style = getComputedStyle(element)
    const box = place(element.getBoundingClientRect())
    if (element instanceof HTMLImageElement) {
      items.push({ ...box, kind: 'image', image: element })
      continue
    }
    const topRule = parseFloat(style.borderTopWidth)
    const bottomRule = parseFloat(style.borderBottomWidth)
    if (topRule) items.push({ ...box, height: topRule, kind: 'rule', colour: colourOf(style.borderTopColor) })
    if (bottomRule)
      items.push({ ...box, top: box.top + box.height - bottomRule, height: bottomRule, kind: 'rule', colour: colourOf(style.borderBottomColor) })
    for (const node of element.childNodes)
      if (node instanceof Text)
        for (const { text, box: line } of linesOf(node))
          items.push({ ...place(line), kind: 'text', text, size: parseFloat(style.fontSize), weight: style.fontWeight, colour: colourOf(style.color), right: style.textAlign === 'right' || getComputedStyle(element.parentElement!).display === 'flex' })
  }
  return items
}

/** Where each page starts and ends. A row or block that must stay whole moves to the next page, with its heading. */
function sheetsOf(root: HTMLElement, origin: DOMRect, items: Item[]): Sheet[] {
  const all = [...root.querySelectorAll<HTMLElement>('*')].map((element) => {
    const { top, bottom } = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return { element, top: top - origin.top, bottom: bottom - origin.top, whole: style.breakInside === 'avoid', leads: style.breakAfter === 'avoid' }
  })
  const total = root.getBoundingClientRect().height
  const sheets: Sheet[] = []
  let start = 0
  let head: Item[] = []
  let headHeight = 0
  while (sheets.length < 50) {
    const room = pageHeight - headHeight
    if (total - start <= room + 1) {
      sheets.push({ start, end: total + 1, head, headHeight })
      break
    }
    const limit = start + room
    const crossing = [...all.filter((u) => u.whole), ...items.map((i) => ({ top: i.top, bottom: i.top + i.height }))].filter(
      (u) => u.top > start + 1 && u.top < limit && u.bottom > limit,
    )
    let end = Math.min(limit, ...crossing.map((u) => u.top))
    for (let lead; (lead = all.find((u) => u.leads && u.top > start + 1 && u.bottom <= end + 1 && u.bottom > end - 8)); ) end = lead.top
    sheets.push({ start, end, head, headHeight })
    // A table that carries on shows its headings again
    const table = all.find((u) => u.element.tagName === 'TABLE' && u.top < end - 1 && u.bottom > end + 1 && u.element.querySelector('thead'))
    const thead = table && all.find((u) => u.element === table.element.querySelector('thead'))
    head = thead ? items.filter((i) => i.top >= thead.top - 1 && i.top + i.height <= thead.bottom + 1).map((i) => ({ ...i, top: i.top - thead.top })) : []
    headHeight = thead ? thead.bottom - thead.top : 0
    start = end
  }
  return sheets
}

/** At three times the printed size: sharp on paper, without the full weight of the original file. */
function smaller({ image, width, height }: Box & { image: HTMLImageElement }): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * 3)
  canvas.height = Math.round(height * 3)
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

async function base64(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('The font could not be loaded')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768))
  return btoa(text)
}

/** `footer` goes at the bottom left of every page, as it does in print. */
export async function invoicePdf(article: HTMLElement, title: string, footer: string): Promise<Blob> {
  const [{ jsPDF }, ...fonts] = await Promise.all([import('jspdf'), base64(medium), base64(semibold), base64(bold), loadInvoiceFont()])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  pdf.setProperties({ title })
  for (const [i, weight] of ['500', '600', '700'].entries()) {
    pdf.addFileToVFS(`${weight}.ttf`, fonts[i] as string)
    pdf.addFont(`${weight}.ttf`, 'Montserrat', weight)
  }

  // A copy off the screen, because the one for printing is hidden and has no size
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;top:0;left:-9999px;width:210mm;background:#fff'
  const copy = article.cloneNode(true) as HTMLElement
  box.append(copy)
  document.body.append(box)
  let items: Item[]
  let sheets: Sheet[]
  const root = document.documentElement
  const size = root.style.fontSize
  try {
    await Promise.all([...copy.querySelectorAll('img')].map((image) => image.decode().catch(() => {})))
    // Print sizes, set and put back before the browser draws the screen again
    root.style.fontSize = '16px'
    const origin = copy.getBoundingClientRect()
    items = itemsIn(copy, origin)
    sheets = sheetsOf(copy, origin, items)
  } finally {
    root.style.fontSize = size
    box.remove()
  }

  const draw = (item: Item, top: number) => {
    const x = item.left * MM
    const y = margin + top * MM
    if (item.kind === 'rule') {
      pdf.setFillColor(...item.colour)
      pdf.rect(x, y, item.width * MM, item.height * MM, 'F')
    } else if (item.kind === 'image') {
      if (item.image.naturalWidth) pdf.addImage(smaller(item), 'PNG', x, y, item.width * MM, item.height * MM)
    } else {
      pdf.setFont('Montserrat', ['600', '700'].includes(item.weight) ? item.weight : '500')
      pdf.setFontSize(item.size * 0.75)
      pdf.setTextColor(...item.colour)
      // The tiny difference in letter spacing is shared out, so the line is exactly as wide as on the page
      const spare = item.width * MM - pdf.getTextWidth(item.text)
      // Numbers keep their own spacing, and line up on the right where the page does
      const number = /^[-₹\d.,%]+$/.test(item.text)
      const charSpace = number ? 0 : spare / Math.max(1, item.text.length)
      // The box is as tall as the font's own line, so its top is `ascent` above the letters' base
      pdf.text(item.text, number && item.right ? x + spare : x, y + item.size * ascent * MM, { charSpace })
    }
  }

  sheets.forEach((sheet, i) => {
    if (i) pdf.addPage()
    for (const item of sheet.head) draw(item, item.top)
    for (const item of items)
      if (item.top >= sheet.start - 0.5 && item.top < sheet.end - 0.5) draw(item, item.top - sheet.start + sheet.headHeight)
    pdf.setFont('Montserrat', '500')
    pdf.setFontSize(7)
    pdf.setTextColor(...grey)
    pdf.text(footer, 16, 297 - margin / 2 + 1)
    const page = `Page ${i + 1} of ${sheets.length}`
    pdf.text(page, 210 - 16 - pdf.getTextWidth(page), 297 - margin / 2 + 1)
  })
  return pdf.output('blob')
}
