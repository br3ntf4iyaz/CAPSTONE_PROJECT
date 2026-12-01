import { useEffect, useRef, useState } from 'react'
import { Smile } from 'lucide-react'
import { cn } from '@/utils'

/**
 * The LYDO sticker pack, in the sections shown in the picker. The keys are the same as in the server
 * (backend/apps/community/stickers.py); the pictures are in public/stickers/<key>.svg.
 */
const SECTIONS: { title: string; items: [key: string, label: string][] }[] = [
  { title: 'Pagbati at pasasalamat', items: [['mabuhay', 'Mabuhay!'], ['galing', 'Ang galing!'], ['salamat', 'Salamat!'], ['congrats', 'Congrats!'], ['proud', 'Proud!'], ['saludo', 'Saludo!'], ['kumusta', 'Kumusta!'], ['ingat', 'Ingat!']] },
  { title: 'Pamumuno', items: [['lider', 'Lider ka!'], ['plano', 'May plano!'], ['pagkakaisa', 'Pagkakaisa!'], ['inspirasyon', 'Inspirasyon!'], ['tanglaw', 'Tanglaw!']] },
  { title: 'Mga opisyal ng SK', items: [['go_sk', 'Go SK!'], ['opisyal', 'Opisyal!'], ['pulong', 'Pulong na!'], ['resolusyon', 'Resolusyon!'], ['pondo', 'Pondo!'], ['iskedyul', 'Iskedyul!'], ['ulat', 'Ulat!'], ['balita', 'Balita!'], ['bumoto', 'Bumoto!']] },
  { title: 'Mga lider ng organisasyon', items: [['samahan', 'Samahan!'], ['miyembro', 'Miyembro!'], ['proyekto', 'Proyekto!'], ['tulong', 'Tulong!'], ['bayanihan', 'Bayanihan!'], ['sertipiko', 'Sertipiko!']] },
  { title: 'Kabataan', items: [['kabataan', 'Kabataan!'], ['laban', 'Laban!'], ['padayon', 'Padayon!'], ['tara', 'Tara na!'], ['game', 'Game na!'], ['idea', 'Idea!'], ['aral', 'Aral muna!'], ['pasayahan', 'Pasayahan!'], ['chami', 'Chami na!']] },
  { title: 'Buhay-kabataan', items: [['goodluck', 'Good luck!'], ['iskolar', 'Iskolar!'], ['trabaho', 'Trabaho!'], ['kape', 'Kape muna!'], ['tugtog', 'Tugtog!'], ['laro', 'Laro tayo!'], ['pagasa', 'Pag-asa!'], ['pagod', 'Pagod na!']] },
  { title: 'Reaksyon', items: [['puso', 'Puso!'], ['haha', 'Haha!'], ['wow', 'Wow!'], ['okay', 'Okay!'], ['ayos', 'Ayos!'], ['kilig', 'Kilig!'], ['hala', 'Hala!'], ['sayang', 'Sayang!'], ['antok', 'Antok na!'], ['init', 'Ang init!'], ['ulan', 'Umuulan!']] },
]

export const STICKERS: { key: string; label: string; group: string }[] = SECTIONS.flatMap(sec => sec.items.map(([key, label]) => ({ key, label, group: sec.title })))
const GROUPS = SECTIONS.map(sec => sec.title)

export const stickerSrc = (key: string) => `/stickers/${key}.svg`

/** A sticker as it shows inside a comment. */
export function StickerImage({ stickerKey, label, className }: { stickerKey: string; label?: string; className?: string }) {
  const alt = label || STICKERS.find(s => s.key === stickerKey)?.label || 'Sticker'
  return <img src={stickerSrc(stickerKey)} alt={alt} title={alt} loading="lazy" draggable={false} className={cn('h-24 w-24 select-none', className)} />
}

/** A button that opens the pack; choosing a sticker sends it at once. */
export function StickerPicker({ onPick, disabled }: { onPick: (key: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [below, setBelow] = useState(false)   // opens downwards when there is no room above the button
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={e => { setBelow(e.currentTarget.getBoundingClientRect().top < 360); setOpen(v => !v) }}
        disabled={disabled}
        aria-label="Send a sticker"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Stickers"
        className={cn('inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-500 transition hover:bg-primary-50 hover:text-primary-700 disabled:opacity-40', open && 'bg-primary-50 text-primary-700')}
      >
        <Smile size={18} />
      </button>
      {open && (
        <div role="dialog" aria-label="Stickers" className={cn('absolute left-0 z-30 w-[18.5rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-ink-100 bg-white p-2.5 shadow-2xl', below ? 'top-full mt-2' : 'bottom-full mb-2')}>
          <div className="max-h-72 overflow-y-auto pr-0.5">
            {GROUPS.map(g => (
              <div key={g}>
                <p className="sticky top-0 z-10 bg-white/95 px-1 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-500 backdrop-blur">{g}</p>
                <div className="grid grid-cols-4 gap-1">
                  {STICKERS.filter(s => s.group === g).map(s => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => { setOpen(false); onPick(s.key) }}
                      title={s.label}
                      aria-label={`Send the sticker ${s.label}`}
                      className="rounded-xl p-0.5 transition hover:scale-105 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                    >
                      <img src={stickerSrc(s.key)} alt="" loading="lazy" draggable={false} className="h-14 w-14" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
