import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

/** The photos of a listing, one at a time, larger: arrows or the keyboard to go to the next one. */
export default function GalleryViewer({ photos, start, onClose, layer = 70 }: { photos: { id: number; url: string }[]; start: number; onClose: () => void; layer?: number }) {
  const [i, setI] = useState(start)
  const go = (by: number) => setI(n => (n + by + photos.length) % photos.length)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (e.key === 'ArrowRight' && photos.length > 1) go(1)
      else if (e.key === 'ArrowLeft' && photos.length > 1) go(-1)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [photos.length, onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label="Photos" style={{ zIndex: layer }} className="fixed inset-0 flex items-center justify-center bg-black/90 p-3" onClick={e => { e.stopPropagation(); onClose() }}>
      <button type="button" onClick={e => { e.stopPropagation(); onClose() }} aria-label="Close" className="absolute right-3 top-3 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"><X size={18} /></button>
      {photos.length > 1 && <button type="button" onClick={e => { e.stopPropagation(); go(-1) }} aria-label="Previous photo" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"><ChevronLeft size={22} /></button>}
      <img src={photos[i].url} alt={`Photo ${i + 1} of ${photos.length}`} onClick={e => e.stopPropagation()} className="max-h-[88vh] max-w-full rounded-lg object-contain" />
      {photos.length > 1 && <button type="button" onClick={e => { e.stopPropagation(); go(1) }} aria-label="Next photo" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"><ChevronRight size={22} /></button>}
      <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-white">{i + 1} / {photos.length}</p>
    </div>
  )
}
