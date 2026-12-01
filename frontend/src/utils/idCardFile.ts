/**
 * The Digital ID as a file: a print-ready A4 page (front and back at the real size of an ID card, 85.6 x 54 mm)
 * as a PNG image or a PDF. It is drawn here in the browser from the same data the card on the screen uses,
 * so nothing is sent anywhere.
 */
import type { IdBackDetails } from '@/portals/youth/components/DigitalIdCard'

export interface IdFileInput {
  name: string
  accountType: string
  location?: string
  referenceNumber?: string
  verifiedAt?: string | null
  back: IdBackDetails
  qrImage: string            // data URL of the QR
  avatar: Blob | null        // the profile photo, if the person has one
}

// The colors of the brand (same values as the screen)
const C = { p500: '#2a5fb0', p700: '#002d87', p900: '#001140', p100: '#d6e1f4', p50: '#eef3fb', accent300: '#ffd840', accent400: '#fcd116' }

const DPI = 300
const mm = (v: number) => Math.round((v / 25.4) * DPI)
const PAGE_W = mm(210)
const PAGE_H = mm(297)
// The card is designed in the same units as the card on the screen (448 x 282.4) and scaled to 85.6 x 53.98 mm
const DESIGN_W = 448
const DESIGN_H = 448 / 1.586
const CARD_W = mm(85.6)
const SCALE = CARD_W / DESIGN_W

function families() {
  const read = (cls: string) => {
    const el = document.createElement('span')
    el.className = cls
    document.body.appendChild(el)
    const f = getComputedStyle(el).fontFamily
    el.remove()
    return f || 'sans-serif'
  }
  return { sans: read('font-sans'), display: read('font-display'), mono: read('font-mono') }
}

async function loadFonts(f: ReturnType<typeof families>) {
  const wanted = [`800 24px ${f.display}`, `700 14px ${f.display}`, `600 12px ${f.sans}`, `500 12px ${f.sans}`, `700 15px ${f.mono}`, `400 12px ${f.mono}`]
  await Promise.all(wanted.map(w => document.fonts.load(w).catch(() => null)))
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image'))
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Writes text that is cut with … if it is longer than maxW (design units). */
function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}

// The same icons as the screen (Lucide), drawn from their outlines so the file looks like the card
const ICON_MAP_PIN = ['M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z', 'M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z']
const ICON_SHIELD_CHECK = [
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  'm9 12 2 2 4-4',
]

/** A 24x24 outline icon, drawn at (x, y) with the given size. */
function icon(ctx: CanvasRenderingContext2D, paths: string[], x: number, y: number, size: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  paths.forEach(d => ctx.stroke(new Path2D(d)))
  ctx.restore()
}

function cardBackground(ctx: CanvasRenderingContext2D) {
  const g = ctx.createLinearGradient(0, 0, DESIGN_W, DESIGN_H)
  g.addColorStop(0, C.p500)
  g.addColorStop(0.5, C.p700)
  g.addColorStop(1, C.p900)
  roundRect(ctx, 0, 0, DESIGN_W, DESIGN_H, 24)
  ctx.fillStyle = g
  ctx.fill()
  ctx.save()
  roundRect(ctx, 0, 0, DESIGN_W, DESIGN_H, 24)
  ctx.clip()
  // the fine dots
  ctx.fillStyle = 'rgba(255,255,255,0.09)'
  for (let x = 9; x < DESIGN_W; x += 18) for (let y = 9; y < DESIGN_H; y += 18) { ctx.beginPath(); ctx.arc(x, y, 0.8, 0, Math.PI * 2); ctx.fill() }
  // the soft yellow glow in the corner
  const glow = ctx.createRadialGradient(DESIGN_W - 20, DESIGN_H + 20, 0, DESIGN_W - 20, DESIGN_H + 20, 170)
  glow.addColorStop(0, 'rgba(252,209,22,0.32)')
  glow.addColorStop(1, 'rgba(252,209,22,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H)
  ctx.restore()
  // the thin yellow ring
  roundRect(ctx, 0.5, 0.5, DESIGN_W - 1, DESIGN_H - 1, 24)
  ctx.strokeStyle = 'rgba(255,216,64,0.45)'
  ctx.lineWidth = 1.2
  ctx.stroke()
}

function drawFront(ctx: CanvasRenderingContext2D, f: ReturnType<typeof families>, d: IdFileInput, logo: HTMLImageElement | null, avatar: ImageBitmap | HTMLImageElement | null) {
  cardBackground(ctx)
  const PAD = 24
  ctx.textBaseline = 'alphabetic'

  // top row: logo, name of the system, Verified pill
  ctx.save()
  roundRect(ctx, PAD, PAD, 34, 34, 8)
  ctx.clip()
  if (logo) ctx.drawImage(logo, PAD, PAD, 34, 34)
  else { ctx.fillStyle = '#fff'; ctx.fillRect(PAD, PAD, 34, 34) }
  ctx.restore()
  roundRect(ctx, PAD, PAD, 34, 34, 8)
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = `800 14px ${f.display}`
  ctx.fillText('LYDOP', PAD + 44, PAD + 14)
  ctx.fillStyle = C.accent300
  ctx.font = `600 10px ${f.sans}`
  ctx.letterSpacing = '0.8px'
  ctx.fillText('OFFICIAL YOUTH ID', PAD + 44, PAD + 28)
  ctx.letterSpacing = '0px'

  const pillW = 78
  const px = DESIGN_W - PAD - pillW
  roundRect(ctx, px, PAD + 2, pillW, 24, 12)
  ctx.fillStyle = 'rgba(52,211,153,0.2)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(110,231,183,0.45)'
  ctx.stroke()
  ctx.strokeStyle = '#d1fae5'
  ctx.lineWidth = 1.6
  ctx.beginPath(); ctx.arc(px + 15, PAD + 14, 6, 0, Math.PI * 2); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(px + 12, PAD + 14); ctx.lineTo(px + 14.5, PAD + 16.5); ctx.lineTo(px + 18.5, PAD + 11.5); ctx.stroke()
  ctx.fillStyle = '#d1fae5'
  ctx.font = `700 11px ${f.sans}`
  ctx.fillText('Verified', px + 26, PAD + 18)

  // middle: the photo and who it is
  const ay = 95
  const as = 96
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = 10
  roundRect(ctx, PAD, ay, as, as, 16)
  ctx.fillStyle = 'rgba(255,255,255,0.12)'
  ctx.fill()
  ctx.restore()
  if (avatar) {
    ctx.save()
    roundRect(ctx, PAD, ay, as, as, 16)
    ctx.clip()
    const w = (avatar as any).width as number
    const h = (avatar as any).height as number
    const s = Math.max(as / w, as / h)   // like object-cover: fill the square, crop the rest
    ctx.drawImage(avatar as CanvasImageSource, PAD + (as - w * s) / 2, ay + (as - h * s) / 2, w * s, h * s)
    ctx.restore()
  } else {
    ctx.fillStyle = '#fff'
    ctx.font = `800 30px ${f.display}`
    ctx.textAlign = 'center'
    const initials = d.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'Y'
    ctx.fillText(initials, PAD + as / 2, ay + as / 2 + 10)
    ctx.textAlign = 'left'
  }
  roundRect(ctx, PAD, ay, as, as, 16)
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'
  ctx.lineWidth = 2
  ctx.stroke()

  const tx = PAD + as + 16
  const maxW = DESIGN_W - PAD - tx
  let size = 24
  ctx.font = `800 ${size}px ${f.display}`
  while (ctx.measureText(d.name).width > maxW && size > 14) { size -= 1; ctx.font = `800 ${size}px ${f.display}` }
  ctx.fillStyle = '#fff'
  ctx.fillText(fit(ctx, d.name, maxW), tx, ay + 36)
  ctx.fillStyle = C.accent300
  ctx.font = `600 14px ${f.sans}`
  ctx.fillText(fit(ctx, d.accountType, maxW), tx, ay + 57)
  if (d.location) {
    icon(ctx, ICON_MAP_PIN, tx, ay + 67, 12, C.accent300)   // the map pin, centred on the line of text
    ctx.fillStyle = C.p50
    ctx.font = `600 12px ${f.sans}`
    ctx.fillText(fit(ctx, d.location, maxW - 16), tx + 14, ay + 77)
  }

  // bottom row: when it was issued, and by whom
  const when = d.verifiedAt ? new Date(d.verifiedAt).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : ''
  ctx.fillStyle = C.p100
  ctx.font = `500 11px ${f.sans}`
  if (when) {
    const label = 'Issued on '
    ctx.fillText(label, PAD, DESIGN_H - PAD - 16)
    const w = ctx.measureText(label).width
    ctx.fillStyle = '#fff'
    ctx.font = `700 11px ${f.sans}`
    ctx.fillText(when, PAD + w, DESIGN_H - PAD - 16)
  }
  if (d.referenceNumber) {
    ctx.fillStyle = C.p100
    ctx.font = `400 11px ${f.mono}`
    ctx.fillText(d.referenceNumber, PAD, DESIGN_H - PAD - 1)
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = '#fff'
  ctx.font = `700 11px ${f.sans}`
  ctx.fillText('Verified by LYDO', DESIGN_W - PAD, DESIGN_H - PAD - 16)
  ctx.fillStyle = C.p100
  ctx.font = `500 11px ${f.sans}`
  ctx.fillText('City Government of Lucena', DESIGN_W - PAD, DESIGN_H - PAD - 1)
  const vw = (ctx.font = `700 11px ${f.sans}`, ctx.measureText('Verified by LYDO').width)
  ctx.textAlign = 'left'
  // the small shield with a check before "Verified by LYDO"
  icon(ctx, ICON_SHIELD_CHECK, DESIGN_W - PAD - vw - 19, DESIGN_H - PAD - 27, 14, C.accent300)
}

function drawBack(ctx: CanvasRenderingContext2D, f: ReturnType<typeof families>, d: IdFileInput, qr: HTMLImageElement) {
  cardBackground(ctx)
  const PAD = 24
  const qrArea = 176
  const left = PAD
  const maxW = DESIGN_W - PAD - qrArea - 16 - left
  const rows: [string, string][] = [
    ['Kasarian / Sex', d.back.sex],
    ['Uri ng dugo / Blood type', d.back.bloodType],
    ['Kalagayang Sibil / Marital Status', d.back.civilStatus],
    ['Lugar ng kapanganakan / Place of Birth', d.back.placeOfBirth],
    ['Petsa ng Kapanganakan / Date of Birth', d.back.birthDate],
  ]
  const inner = DESIGN_H - PAD * 2
  const rowH = 30
  const gap = (inner - rowH * rows.length) / (rows.length - 1)
  rows.forEach(([label, value], i) => {
    const y = PAD + i * (rowH + gap)
    ctx.fillStyle = C.p100
    ctx.font = `italic 500 10px ${f.sans}`
    ctx.fillText(fit(ctx, label, maxW), left, y + 10)
    ctx.fillStyle = '#fff'
    ctx.font = `700 15px ${f.mono}`
    ctx.letterSpacing = '0.4px'
    ctx.fillText(fit(ctx, value, maxW), left, y + 28)
    ctx.letterSpacing = '0px'
  })
  // the QR tile
  const tile = 172
  const tx = DESIGN_W - PAD - qrArea + (qrArea - tile) / 2
  const ty = (DESIGN_H - tile) / 2
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = 14
  roundRect(ctx, tx, ty, tile, tile, 12)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.restore()
  ctx.imageSmoothingEnabled = false   // sharp squares for a QR code
  ctx.drawImage(qr, tx + 6, ty + 6, tile - 12, tile - 12)
  ctx.imageSmoothingEnabled = true
}

/** Draws one side of the card onto the page at (x, y), at the real printed size. */
function placeCard(page: CanvasRenderingContext2D, side: (c: CanvasRenderingContext2D) => void, x: number, y: number) {
  page.save()
  page.translate(x, y)
  page.scale(SCALE, SCALE)
  side(page)
  page.restore()
}

function cutMarks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string, f: ReturnType<typeof families>) {
  const m = 22
  ctx.save()
  ctx.setLineDash([14, 10])
  ctx.strokeStyle = '#9aa3b2'
  ctx.lineWidth = 3
  roundRect(ctx, x - m, y - m, w + m * 2, h + m * 2, 40)
  ctx.stroke()
  ctx.restore()
  ctx.fillStyle = '#6b7280'
  ctx.font = `600 26px ${f.sans}`
  ctx.fillText(label, x - m, y - m - 18)
}

/** The whole printable page. */
export async function renderIdSheet(d: IdFileInput): Promise<HTMLCanvasElement> {
  const f = families()
  await loadFonts(f)
  const [qr, logo, avatar] = await Promise.all([
    loadImage(d.qrImage),
    loadImage('/images/sdcs.jpg').catch(() => null),
    d.avatar ? createImageBitmap(d.avatar).catch(() => null) : Promise.resolve(null),
  ])

  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  const cardW = CARD_W
  const cardH = Math.round(DESIGN_H * SCALE)
  const x = Math.round((PAGE_W - cardW) / 2)
  const frontY = mm(62)
  const backY = frontY + cardH + mm(26)

  ctx.fillStyle = C.p900
  ctx.font = `800 64px ${f.display}`
  ctx.fillText('My LYDOP Digital ID', mm(25), mm(24))
  ctx.fillStyle = '#4b5563'
  ctx.font = `500 30px ${f.sans}`
  ctx.fillText('Print this page at 100% (Actual size) on A4. Cut along the dashed lines.', mm(25), mm(24) + 70)

  cutMarks(ctx, x, frontY, cardW, cardH, 'FRONT', f)
  placeCard(ctx, c => drawFront(c, f, d, logo, avatar), x, frontY)
  cutMarks(ctx, x, backY, cardW, cardH, 'BACK', f)
  placeCard(ctx, c => drawBack(c, f, d, qr), x, backY)

  const noteY = backY + cardH + mm(30)
  ctx.fillStyle = '#374151'
  ctx.font = `600 30px ${f.sans}`
  ctx.fillText('About this ID', mm(25), noteY)
  ctx.fillStyle = '#4b5563'
  ctx.font = `500 28px ${f.sans}`
  const notes = [
    'This is a digital ID of the Local Youth Development Office Platform (LYDOP). It is not a government-issued ID.',
    'Anyone can check that it is real: scan the QR code on the back. The page that opens shows only your name, your account type and the date you were verified.',
    'Keep this file to yourself, like your ID. If someone else has a copy of the QR, make a new one in My Digital ID: the old one stops working.',
  ]
  let ny = noteY + 48
  for (const note of notes) {
    // simple word wrap
    const words = note.split(' ')
    let line = ''
    for (const w of words) {
      const test = line ? `${line} ${w}` : w
      if (ctx.measureText(test).width > PAGE_W - mm(50) && line) { ctx.fillText(line, mm(25), ny); ny += 40; line = w } else line = test
    }
    if (line) { ctx.fillText(line, mm(25), ny); ny += 40 }
    ny += 14
  }
  ctx.fillStyle = '#9ca3af'
  ctx.font = `500 24px ${f.sans}`
  ctx.fillText(`City Government of Lucena · Local Youth Development Office · made on ${new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}`, mm(25), PAGE_H - mm(14))
  return canvas
}

// ── Saving ─────────────────────────────────────────────────────────────────────
function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('blob'))), type, quality))

export async function downloadPng(canvas: HTMLCanvasElement, filename: string) {
  save(await toBlob(canvas, 'image/png'), filename)
}

/** A one-page A4 PDF that holds the picture of the sheet (written by hand: no library needed). */
export async function downloadPdf(canvas: HTMLCanvasElement, filename: string) {
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.95)).arrayBuffer())
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); size += u.length }
  const obj = (n: number, body: () => void) => { offsets[n] = size; push(`${n} 0 obj\n`); body(); push('endobj\n') }

  const W = 595.28
  const H = 841.89
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`
  push('%PDF-1.4\n')
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>\n'))
  obj(2, () => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\n'))
  obj(3, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\n`))
  obj(4, () => {
    push(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
    push(jpeg)
    push('\nendstream\n')
  })
  obj(5, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\n`))
  obj(6, () => push('<< /Title (My LYDOP Digital ID) /Producer (LYDOP) >>\n'))
  const xref = size
  push('xref\n0 7\n0000000000 65535 f \n')
  for (let n = 1; n <= 6; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  save(new Blob(chunks as BlobPart[], { type: 'application/pdf' }), filename)
}
