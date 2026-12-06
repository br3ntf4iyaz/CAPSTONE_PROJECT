import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { cn } from '@/utils'

/** A picture cut to the shape wanted: what the frame shows is what is saved. */
export interface PhotoCrop { blob: Blob; name: string }

const SHAPES = [
  { key: 'original', label: 'Original shape', ratio: null as number | null },
  { key: '16:9', label: 'Wide 16:9', ratio: 16 / 9 },
  { key: '4:3', label: 'Standard 4:3', ratio: 4 / 3 },
  { key: '1:1', label: 'Square 1:1', ratio: 1 },
]
const MAX_WIDTH = 1600        // wider pictures are made smaller: a phone does not need more, and the file stays light
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

/**
 * Crop, move and zoom a picture. For the Primary Cover Photo the shape is fixed at 16:9; for other photos the person may keep
 * the picture's own shape or pick another one. Nothing leaves this window until "Use this picture" is pressed.
 */
export default function PhotoCropper({ file, title, fixedRatio, onConfirm, onCancel, onUseOriginal }: {
  file: File
  title: string
  /** a fixed shape (16 / 9 for the cover photo): then the shape cannot be changed */
  fixedRatio?: number
  onConfirm: (result: PhotoCrop) => void
  onCancel: () => void
  /** only for photos that do not need to be cut: keeps the file as it is */
  onUseOriginal?: () => void
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [shape, setShape] = useState('original')
  const [zoom, setZoom] = useState(1)
  const [off, setOff] = useState({ x: 0, y: 0 })
  const [room, setRoom] = useState({ w: 520, h: 420 })
  const holder = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  useEffect(() => {
    // a run that was cleaned up (React runs effects twice while developing) must not report on a picture it let go of
    let current = true
    const url = URL.createObjectURL(file)
    const el = new Image()
    el.onload = () => { if (current) setImg(el) }
    el.onerror = () => { if (current) setFailed(true) }
    el.src = url
    return () => { current = false; URL.revokeObjectURL(url) }
  }, [file])

  useEffect(() => {
    const measure = () => setRoom({ w: Math.max(240, Math.min(560, (holder.current?.clientWidth ?? 520))), h: Math.max(200, Math.round(window.innerHeight * 0.5)) })
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  const ratio = fixedRatio ?? SHAPES.find(s => s.key === shape)?.ratio ?? (img ? img.naturalWidth / img.naturalHeight : 16 / 9)
  // the frame: as wide as the window allows, never taller than the room
  const frame = useMemo(() => {
    let w = room.w
    let h = w / ratio
    if (h > room.h) { h = room.h; w = h * ratio }
    return { w: Math.round(w), h: Math.round(h) }
  }, [room, ratio])

  const geometry = useCallback((z: number) => {
    if (!img) return { s: 1, dw: 0, dh: 0 }
    const s = Math.max(frame.w / img.naturalWidth, frame.h / img.naturalHeight) * z   // at zoom 1 the picture just covers the frame
    return { s, dw: img.naturalWidth * s, dh: img.naturalHeight * s }
  }, [img, frame])

  const clamp = useCallback((o: { x: number; y: number }, z: number) => {
    const { dw, dh } = geometry(z)
    const mx = Math.max(0, (dw - frame.w) / 2)
    const my = Math.max(0, (dh - frame.h) / 2)
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) }
  }, [geometry, frame])

  const changeZoom = (z: number) => {
    const next = Math.min(4, Math.max(1, Math.round(z * 100) / 100))
    setZoom(next)
    setOff(o => clamp(o, next))
  }
  const reset = () => { setZoom(1); setOff({ x: 0, y: 0 }) }
  const pickShape = (key: string) => { setShape(key); reset() }
  useEffect(() => { setOff(o => clamp(o, zoom)) }, [frame, clamp, zoom])

  const { s, dw, dh } = geometry(zoom)
  const left = frame.w / 2 - dw / 2 + off.x
  const top = frame.h / 2 - dh / 2 + off.y

  const confirm = () => {
    if (!img) return
    const sx = -left / s, sy = -top / s, sw = frame.w / s, sh = frame.h / s
    const outW = Math.min(Math.round(sw), MAX_WIDTH)
    const outH = Math.max(1, Math.round(outW * frame.h / frame.w))
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const keepsAlpha = file.type === 'image/png' || file.type === 'image/webp'
    if (!keepsAlpha) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH) }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH)
    const type = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
    canvas.toBlob(blob => {
      if (!blob) { setFailed(true); return }
      const base = (file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo'
      onConfirm({ blob, name: `${base}.${ext}` })
    }, type, 0.9)
  }

  const nudge = (e: React.KeyboardEvent) => {
    const step = 12
    const map: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const d = map[e.key]
    if (d) { e.preventDefault(); setOff(o => clamp({ x: o.x + d[0], y: o.y + d[1] }, zoom)) }
    if (e.key === '+' || e.key === '=') changeZoom(zoom + 0.1)
    if (e.key === '-') changeZoom(zoom - 0.1)
  }

  const tooBig = file.size > MAX_UPLOAD_BYTES

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-3" onMouseDown={e => e.stopPropagation()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[96vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onCancel} aria-label="Cancel" className="rounded p-1 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div ref={holder} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {failed ? (
            <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">This file could not be opened as a picture. Choose a JPG, PNG or WebP file.</p>
          ) : !img ? (
            <p className="py-10 text-center text-sm text-gray-500">Opening the picture…</p>
          ) : (
            <div className="space-y-3">
              {!fixedRatio && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Shape of the picture">
                  {SHAPES.map(sh => (
                    <button key={sh.key} type="button" aria-pressed={shape === sh.key} onClick={() => pickShape(sh.key)}
                      className={cn('rounded-full border px-3 py-1 text-xs font-semibold', shape === sh.key ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-primary-300')}>
                      {sh.label}
                    </button>
                  ))}
                </div>
              )}

              {/* the frame is the final picture: drag to move it, use the slider or the mouse wheel to zoom */}
              <div className="flex justify-center">
                <div
                  tabIndex={0}
                  role="img"
                  aria-label="The picture inside its frame. Drag to move it. Arrow keys move it, plus and minus zoom."
                  onKeyDown={nudge}
                  onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y } }}
                  onPointerMove={e => { if (drag.current) setOff(clamp({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y }, zoom)) }}
                  onPointerUp={() => { drag.current = null }}
                  onPointerCancel={() => { drag.current = null }}
                  onWheel={e => changeZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1))}
                  style={{ width: frame.w, height: frame.h, touchAction: 'none' }}
                  className="relative cursor-grab select-none overflow-hidden rounded-lg bg-gray-900 outline-none ring-2 ring-primary-400 active:cursor-grabbing"
                >
                  <img src={img.src} alt="" draggable={false} style={{ position: 'absolute', left, top, width: dw, height: dh, maxWidth: 'none' }} />
                  <span aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
                    {Array.from({ length: 9 }).map((_, i) => <span key={i} className="border border-white/50" />)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button type="button" onClick={() => changeZoom(zoom - 0.2)} aria-label="Zoom out" className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"><Minus size={14} /></button>
                <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={e => changeZoom(Number(e.target.value))} aria-label="Zoom" className="h-2 flex-1 accent-primary-600" />
                <button type="button" onClick={() => changeZoom(zoom + 0.2)} aria-label="Zoom in" className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"><Plus size={14} /></button>
                <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"><RotateCcw size={12} /> Reset</button>
              </div>
              <p className="text-xs text-gray-500">What is inside the frame is the picture that will be saved. Drag it to move it; zoom to pick the part to keep.</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
          {onUseOriginal && !failed && (
            <button type="button" onClick={onUseOriginal} disabled={tooBig} title={tooBig ? 'This file is over 5 MB. Crop it to make it smaller.' : undefined}
              className="btn-secondary btn-sm mr-auto disabled:opacity-50">Use without cropping</button>
          )}
          <button type="button" onClick={onCancel} className="btn-secondary btn-sm">Cancel</button>
          <button type="button" onClick={confirm} disabled={!img || failed} className="btn-primary btn-sm inline-flex items-center gap-1.5"><Check size={14} /> Use this picture</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
