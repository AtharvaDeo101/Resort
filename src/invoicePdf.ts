// Turns the printed invoice into a PDF file. The page is laid out by the browser exactly as for printing, then every
// line of text, panel, rule and picture is copied to the same place in the PDF. So there is one design, and real text.

import bold from '@expo-google-fonts/montserrat/700Bold/Montserrat_700Bold.ttf?url'
import medium from '@expo-google-fonts/montserrat/500Medium/Montserrat_500Medium.ttf?url'
import semibold from '@expo-google-fonts/montserrat/600SemiBold/Montserrat_600SemiBold.ttf?url'
import { loadInvoiceFont } from './invoiceFont.ts'

const MM = 25.4 / 96
const margin = 14
/** What fits on an A4 page, in CSS pixels. The first page has no margin at the top, so the header reaches the edge. */
const pageHeight = (first: boolean) => (297 - (first ? 1 : 2) * margin) / MM
/** How far Montserrat's letters reach above the line, as a share of the font size. */
const ascent = 0.968
const grey: Colour = [107, 118, 114]

type Colour = [number, number, number]
type Box = { left: number; top: number; width: number; height: number }
type Item = Box &
  (
    | { kind: 'text'; text: string; size: number; weight: string; colour: Colour; right: boolean; family: string }
    | { kind: 'rule'; colour: Colour }
    /** Corners from the top left, clockwise. */
    | { kind: 'panel'; fill?: Colour; line?: Colour; thick: number; corners: number[] }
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
  const first = node.data.search(/\S/)
  if (first < 0) return []
  const end = node.data.trimEnd().length
  range.setStart(node, first)
  range.setEnd(node, end)
  // One box is one line, which nearly all text is. Only text on several lines is gone through letter by letter:
  // a long report has a hundred thousand pieces of text
  const boxes = range.getClientRects()
  if (boxes.length === 1) return [{ text: node.data.slice(first, end).replace(/\s+/g, ' '), box: boxes[0] }]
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

/** An icon as a picture that can be drawn like any other. */
function iconImage(icon: SVGSVGElement, { width, height }: DOMRect): HTMLImageElement {
  const copy = icon.cloneNode(true) as SVGSVGElement
  copy.setAttribute('width', String(width * 8))
  copy.setAttribute('height', String(height * 8))
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy).replaceAll('currentColor', getComputedStyle(icon).color))}`
  return image
}

const seeThrough = 'rgba(0, 0, 0, 0)'

function itemsIn(root: HTMLElement, origin: DOMRect): Item[] {
  const place = (r: DOMRect): Box => ({ left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height })
  const items: Item[] = []
  for (const element of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const style = getComputedStyle(element)
    const box = place(element.getBoundingClientRect())
    if (element instanceof SVGElement) {
      if (element instanceof SVGSVGElement) items.push({ ...box, kind: 'image', image: iconImage(element, element.getBoundingClientRect()) })
      continue
    }
    if (element instanceof HTMLImageElement) {
      // As large as fits its place, in its own shape
      const scale = Math.min(box.width / element.naturalWidth, box.height / element.naturalHeight) || 0
      const [width, height] = [element.naturalWidth * scale, element.naturalHeight * scale]
      items.push({ left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height, kind: 'image', image: element })
      continue
    }
    const topRule = parseFloat(style.borderTopWidth)
    const bottomRule = parseFloat(style.borderBottomWidth)
    const framed = topRule > 0 && parseFloat(style.borderLeftWidth) > 0
    if (framed || style.backgroundColor !== seeThrough) {
      const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius]
      const most = Math.min(box.width, box.height) / 2
      items.push({
        ...box,
        kind: 'panel',
        fill: style.backgroundColor === seeThrough ? undefined : colourOf(style.backgroundColor),
        line: framed ? colourOf(style.borderTopColor) : undefined,
        thick: topRule,
        corners: corners.map((c) => Math.min(parseFloat(c) || 0, most)),
      })
    }
    if (topRule && !framed) items.push({ ...box, height: topRule, kind: 'rule', colour: colourOf(style.borderTopColor) })
    if (bottomRule && !framed)
      items.push({ ...box, top: box.top + box.height - bottomRule, height: bottomRule, kind: 'rule', colour: colourOf(style.borderBottomColor) })
    for (const node of element.childNodes)
      if (node instanceof Text)
        for (const { text, box: line } of linesOf(node))
          items.push({ ...place(line), kind: 'text', text, size: parseFloat(style.fontSize), weight: style.fontWeight, colour: colourOf(style.color), right: style.textAlign === 'right' || getComputedStyle(element.parentElement!).display === 'flex', family: style.fontFamily })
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
  while (sheets.length < 2000) {
    const room = pageHeight(!sheets.length) - headHeight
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
  const times = width < 24 ? 8 : 3 // An icon is tiny, so it can be sharper
  canvas.width = Math.round(width * times)
  canvas.height = Math.round(height * times)
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** How many times the printed size a line of text is drawn at, when it has to go in as a picture. */
const sharp = 4

/**
 * A line of text as a picture, drawn by the browser. For names in Devanagari, Arabic and other scripts, and for emoji:
 * Montserrat has none of their letters, and the PDF writer cannot join such letters the way those scripts need.
 * `above` is the space kept over and under the line, in CSS pixels, for marks that reach past it.
 */
function textPicture(item: Item & { kind: 'text' }): { url: string; width: number; height: number; above: number } | null {
  const above = item.size * 0.35
  const canvas = document.createElement('canvas')
  const pen = canvas.getContext('2d')
  if (!pen) return null
  const font = `${item.weight} ${item.size * sharp}px ${item.family || 'sans-serif'}`
  pen.font = font
  const width = Math.max(item.width, pen.measureText(item.text).width / sharp) + 2
  const height = item.height + above * 2
  canvas.width = Math.ceil(width * sharp)
  canvas.height = Math.ceil(height * sharp)
  // Setting the size clears the pen
  pen.font = font
  pen.fillStyle = `rgb(${item.colour.join(',')})`
  pen.textBaseline = 'alphabetic'
  pen.fillText(item.text, 0, (above + item.size * ascent) * sharp)
  return { url: canvas.toDataURL('image/png'), width, height, above }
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

  /** Whether Montserrat has every letter of this text. Asked once for each letter, however often it comes. */
  const known = new Map<number, boolean>()
  pdf.setFont('Montserrat', '500')
  const letters = (pdf.getFont() as unknown as { metadata?: { cmap?: { unicode?: { codeMap?: Record<number, number> } } } }).metadata?.cmap?.unicode?.codeMap
  const writable = (text: string): boolean => {
    if (!letters) return true
    for (const letter of text) {
      const code = letter.codePointAt(0)!
      if (!known.has(code)) known.set(code, code <= 32 || !!letters[code])
      if (!known.get(code)) return false
    }
    return true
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
    // Panels and rules first, so nothing written on one is ever covered by it
    const onTop = (item: Item) => Number(item.kind === 'text' || item.kind === 'image')
    items = itemsIn(copy, origin).toSorted((a, b) => onTop(a) - onTop(b))
    sheets = sheetsOf(copy, origin, items)
  } finally {
    root.style.fontSize = size
    box.remove()
  }

  await Promise.all(items.map((item) => item.kind === 'image' && item.image.decode().catch(() => {})))

  const panel = (x: number, y: number, { width, height, corners, fill, line, thick }: Item & { kind: 'panel' }) => {
    // The line runs inside the edge, as in a browser
    const inset = line ? (thick * MM) / 2 : 0
    const [left, top] = [x + inset, y + inset]
    // Panels that touch, such as table headings, overlap a hair so no gap shows between them
    const right = x + width * MM - inset + (!line && !corners[1] && !corners[2] ? 0.1 : 0)
    const bottom = y + height * MM - inset
    const [a, b, c, d] = corners.map((r) => Math.max(0, r * MM - inset))
    const k = 0.4477 // How far a curve's handles stay from the corner to make a quarter circle
    pdf.moveTo(left + a, top)
    pdf.lineTo(right - b, top)
    if (b) pdf.curveTo(right - b * k, top, right, top + b * k, right, top + b)
    pdf.lineTo(right, bottom - c)
    if (c) pdf.curveTo(right, bottom - c * k, right - c * k, bottom, right - c, bottom)
    pdf.lineTo(left + d, bottom)
    if (d) pdf.curveTo(left + d * k, bottom, left, bottom - d * k, left, bottom - d)
    pdf.lineTo(left, top + a)
    if (a) pdf.curveTo(left, top + a * k, left + a * k, top, left + a, top)
    pdf.close()
    if (fill) pdf.setFillColor(...fill)
    if (line) {
      pdf.setDrawColor(...line)
      pdf.setLineWidth(thick * MM)
    }
    if (fill && line) pdf.fillStroke()
    else if (fill) pdf.fill()
    else pdf.stroke()
  }

  const draw = (item: Item, top: number, margin: number) => {
    const x = item.left * MM
    const y = margin + top * MM
    if (item.kind === 'panel') panel(x, y, item)
    else if (item.kind === 'rule') {
      pdf.setFillColor(...item.colour)
      pdf.rect(x, y, item.width * MM, item.height * MM, 'F')
    } else if (item.kind === 'image') {
      if (item.image.naturalWidth) pdf.addImage(smaller(item), 'PNG', x, y, item.width * MM, item.height * MM)
    } else if (!writable(item.text)) {
      const picture = textPicture(item)
      if (picture) pdf.addImage(picture.url, 'PNG', x, y - picture.above * MM, picture.width * MM, picture.height * MM)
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
    const above = i ? margin : 0
    for (const item of sheet.head) draw(item, item.top, above)
    for (const item of items)
      if (item.top >= sheet.start - 0.5 && item.top < sheet.end - 0.5) draw(item, item.top - sheet.start + sheet.headHeight, above)
    pdf.setFont('Montserrat', '500')
    pdf.setFontSize(7)
    pdf.setTextColor(...grey)
    const page = `Page ${i + 1} of ${sheets.length}`
    pdf.text(page, 210 - 16 - pdf.getTextWidth(page), 297 - margin / 2 + 1)
    // The footer stops short of the page number, however long the resort's name is
    const room = 210 - 32 - pdf.getTextWidth(page) - 6
    const base = 297 - margin / 2 + 1
    if (!writable(footer)) {
      const size = 7 / 0.75
      const picture = textPicture({ kind: 'text', text: footer, size, weight: '500', colour: grey, right: false, family: 'Montserrat, sans-serif', left: 0, top: 0, width: 0, height: size * 1.3 })
      if (picture) pdf.addImage(picture.url, 'PNG', 16, base - (picture.above + size * ascent) * MM, Math.min(picture.width * MM, room), picture.height * MM * Math.min(1, room / (picture.width * MM)))
    } else {
      let line = footer
      const dots = writable('…') ? '…' : '...'
      for (let kept = footer.length - 1; kept > 8 && pdf.getTextWidth(line) > room; kept--) line = footer.slice(0, kept).trimEnd() + dots
      pdf.text(line, 16, base)
    }
  })
  return pdf.output('blob')
}
