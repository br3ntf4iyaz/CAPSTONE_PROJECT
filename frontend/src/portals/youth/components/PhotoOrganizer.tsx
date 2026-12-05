import { useRef, useState } from 'react'
import { plural } from '@/utils/plural'
import { ChevronLeft, ChevronRight, GripVertical, ImagePlus, X } from 'lucide-react'
import { cn } from '@/utils'

export interface PhotoItem {
  key: string          // stable key of the tile
  url: string          // what to show
  id?: number          // a photo that is already saved in the post
  file?: File          // a photo that was just added
}

/**
 * The photos of a post while it is edited: remove one, add more, and change the order.
 * The order can be changed by dragging a photo onto another one (mouse), or with the small arrows on each photo (phone, keyboard).
 */
export default function PhotoOrganizer({ items, max, onChange, onAdd }: {
  items: PhotoItem[]
  max: number
  onChange: (next: PhotoItem[]) => void
  onAdd: (files: File[]) => void
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const from = useRef<number | null>(null)   // the photo being dragged (a ref, so a quick drop never reads an old value)

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return
    const next = items.slice()
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    onChange(next)
  }

  return (
    <div className="mt-3">
      <p className="mb-1.5 text-xs font-semibold text-ink-600">
        {plural(items.length, 'Photo')} ({items.length}) <span className="font-normal text-ink-400">· drag a photo to move it, or use the arrows. The first photo is shown first.</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {items.map((it, i) => (
          <div
            key={it.key}
            draggable
            onDragStart={e => { from.current = i; setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
            onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== i) setOver(i) }}
            onDragLeave={() => setOver(o => (o === i ? null : o))}
            onDrop={e => { e.preventDefault(); if (from.current !== null) move(from.current, i); from.current = null; setDragFrom(null); setOver(null) }}
            onDragEnd={() => { from.current = null; setDragFrom(null); setOver(null) }}
            className={cn(
              'group relative h-24 w-24 cursor-grab overflow-hidden rounded-lg bg-ink-100 ring-1 ring-ink-200 transition-all active:cursor-grabbing',
              dragFrom === i && 'opacity-40',
              over === i && dragFrom !== null && dragFrom !== i && 'ring-2 ring-primary-500 scale-105',
            )}
          >
            <img src={it.url} alt={`Photo ${i + 1}`} draggable={false} className="h-full w-full object-cover" />
            <span className="absolute left-1 top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-black/60 px-1 text-[10px] font-bold text-white">{i + 1}</span>
            <GripVertical size={14} className="absolute right-1 top-1 hidden text-white drop-shadow sm:group-hover:block" aria-hidden />
            <button type="button" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`Remove photo ${i + 1}`}
              className="absolute -right-0.5 -top-0.5 hidden h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white shadow group-hover:flex max-sm:flex">
              <X size={11} />
            </button>
            <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/70 to-transparent px-1 pb-1 pt-4 text-white">
              <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move photo ${i + 1} earlier`} className="rounded-full bg-white/20 p-0.5 hover:bg-white/40 disabled:opacity-30"><ChevronLeft size={14} /></button>
              <button type="button" onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move photo ${i + 1} later`} className="rounded-full bg-white/20 p-0.5 hover:bg-white/40 disabled:opacity-30"><ChevronRight size={14} /></button>
            </div>
          </div>
        ))}
        {items.length < max && (
          <button type="button" onClick={() => input.current?.click()}
            className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-ink-300 text-xs font-semibold text-ink-500 transition-colors hover:border-primary-400 hover:text-primary-600">
            <ImagePlus size={20} /> Add photos
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple className="hidden"
        onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) onAdd(f) }} />
    </div>
  )
}
