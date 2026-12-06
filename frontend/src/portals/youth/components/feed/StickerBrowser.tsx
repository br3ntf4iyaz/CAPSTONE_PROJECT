import { useState } from 'react'
import { ArrowLeft, Search, X } from 'lucide-react'
import { STICKER_CATEGORIES, searchStickers, stickerSrc } from '@/components/stickers'

/** The sticker window: a search box, the coloured sections, and the stickers of the section or of the search. */
export default function StickerBrowser({ onPick }: { onPick: (key: string) => void }) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const category = STICKER_CATEGORIES.find(c => c.name === open)
  const searching = !!typed.trim()
  const list = searching ? searchStickers(typed) : category?.stickers

  return (
    <div>
      <div className="sticky -top-2.5 z-10 -mx-2.5 -mt-2.5 bg-white px-2.5 pb-2 pt-2.5">
        <label className="flex items-center gap-2 rounded-full bg-[#f0f2f5] px-3 focus-within:ring-2 focus-within:ring-primary-300">
          <Search size={15} className="shrink-0 text-ink-500" aria-hidden />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Search stickers" aria-label="Search stickers" maxLength={40}
            className="w-full min-w-0 border-0 bg-transparent py-2 text-sm text-ink-900 shadow-none placeholder:text-ink-500 focus:outline-none focus:ring-0 focus-visible:outline-none" />
          {typed && <button type="button" onClick={() => setTyped('')} aria-label="Clear the search" className="rounded-full p-1 text-ink-500 hover:bg-black/10"><X size={13} /></button>}
        </label>
      </div>
      {!list ? (
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 px-1 py-1">
          {STICKER_CATEGORIES.map(c => (
            <button key={c.name} type="button" onClick={() => setOpen(c.name)} style={{ background: c.colour }}
              className="flex min-w-0 items-center justify-center gap-1 rounded-full px-1.5 py-1.5 text-[13px] font-bold text-ink-900 transition hover:scale-105 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
              <img src={stickerSrc(c.cover)} alt="" loading="lazy" className="h-7 w-7 shrink-0" />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div>
          {!searching && category && (
            <button type="button" onClick={() => setOpen(null)} className="mb-1.5 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-bold text-primary-700 hover:bg-primary-50">
              <ArrowLeft size={13} /> {category.name}
            </button>
          )}
          {list.length === 0 ? <p className="py-8 text-center text-xs text-ink-500">No stickers found. Try another word.</p> : (
            <div className="grid grid-cols-4 gap-1">
              {list.map(s => (
                <button key={s.key} type="button" onClick={() => onPick(s.key)} title={s.label} aria-label={`Choose ${s.label}`}
                  className="flex items-center justify-center rounded-xl p-1 transition hover:scale-110 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
                  <img src={stickerSrc(s.key)} alt="" loading="lazy" className="h-14 w-14" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="px-1 pt-2 text-[10px] text-ink-400">Animated emoji: Noto Emoji by Google, CC BY 4.0.</p>
    </div>
  )
}
