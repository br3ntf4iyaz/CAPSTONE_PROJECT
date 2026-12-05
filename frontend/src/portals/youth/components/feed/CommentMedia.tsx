import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { VideoPlayer } from '@/components/ui/Video'

/** The photo or video attached to a comment. A photo opens larger when pressed. */
export default function CommentMedia({ image, video, author }: { image?: string | null; video?: string | null; author: string }) {
  const [large, setLarge] = useState(false)
  useEffect(() => {
    if (!large) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setLarge(false) }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [large])
  if (video) return <VideoPlayer src={video} className="mt-1 max-h-72 w-full max-w-xs rounded-2xl" />
  if (!image) return null
  return (
    <>
      <button type="button" onClick={() => setLarge(true)} aria-label={`Open the photo from ${author}`} className="mt-1 block overflow-hidden rounded-2xl border border-ink-100">
        <img src={image} alt={`Photo from ${author}`} loading="lazy" className="max-h-60 max-w-[16rem] object-cover transition-transform duration-300 hover:scale-[1.03]" />
      </button>
      {large && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setLarge(false)} className="fixed inset-0 z-[66] flex items-center justify-center bg-black/90">
          <img src={image} alt="" onClick={e => e.stopPropagation()} className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain" />
          <button type="button" autoFocus onClick={() => setLarge(false)} aria-label="Close" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/30"><X size={18} /></button>
        </div>, document.body)}
    </>
  )
}
