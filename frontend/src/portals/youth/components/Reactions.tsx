import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ThumbsUp } from 'lucide-react'
import { cn } from '@/utils'

/**
 * Facebook-style reactions for the Community Feed.
 *
 *  - Desktop (mouse): hovering the Like button opens the picker; move onto an emoji and click it.
 *  - Phones and tablets (touch/pen): press and hold the Like button, slide a finger over the emojis,
 *    release on one to choose it; releasing anywhere else cancels.
 *  - A plain click or tap on Like toggles a "like" (or removes the reaction you already have).
 */

export type ReactionKey = 'like' | 'love' | 'care' | 'haha' | 'wow' | 'sad' | 'angry'

export const REACTIONS: { key: ReactionKey; emoji: string; label: string; text: string }[] = [
  { key: 'like',  emoji: '👍', label: 'Like',  text: 'text-primary-600' },
  { key: 'love',  emoji: '❤️', label: 'Love',  text: 'text-red-500' },
  { key: 'care',  emoji: '🥰', label: 'Care',  text: 'text-amber-600' },
  { key: 'haha',  emoji: '😆', label: 'Haha',  text: 'text-amber-600' },
  { key: 'wow',   emoji: '😮', label: 'Wow',   text: 'text-amber-600' },
  { key: 'sad',   emoji: '😢', label: 'Sad',   text: 'text-amber-600' },
  { key: 'angry', emoji: '😡', label: 'Angry', text: 'text-orange-600' },
]

export const REACTION_BY_KEY = Object.fromEntries(REACTIONS.map(r => [r.key, r])) as Record<string, (typeof REACTIONS)[number]>

const OPEN_DELAY = 350   // mouse: hover time before the picker opens
const CLOSE_DELAY = 300  // mouse: grace time to move from the button into the picker
const LONG_PRESS = 400   // touch: press time before the picker opens

/** 950 stays 950, 8800 reads 8.8K. */
export const shortCount = (n: number) => (n < 1000 ? String(n) : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n))

/** The shape of the three buttons under a post: a soft pill with an icon and how many. */
export const ACTION_PILL = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#f2f4f7] px-3 text-[17px] font-medium transition-colors hover:bg-[#e6e9ee] active:scale-[0.98]'
/** The icons of the three pills: the same size and line weight. */
export const ACTION_ICON = { size: 25, strokeWidth: 1.7 } as const

/** The share arrow: an outlined arrow bending to the right. */
export function ShareArrow({ size = 25, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" aria-hidden className="shrink-0">
      <path d="M13.5 4.2 21.5 11.4 13.5 18.6v-4.3C8.2 14.2 4.8 15.8 2.5 19.8c.3-6.2 4.2-10.7 11-11.2V4.2Z" />
    </svg>
  )
}

/** The blue round "like" badge of the summary line. */
function LikeBadge() {
  return (
    <span aria-hidden className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-gradient-to-b from-[#18a9ff] to-[#0866ff] text-white ring-2 ring-white">
      <ThumbsUp size={12} fill="currentColor" strokeWidth={1.5} />
    </span>
  )
}

/** The slim buttons of the row under a post (like, comment, share): an icon and how many, no pill. */
export const ACTION_PLAIN = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-2.5 text-[15px] font-semibold transition-colors hover:bg-ink-100 active:scale-[0.97]'
export const ACTION_PLAIN_ICON = { size: 22, strokeWidth: 1.8 } as const

export function LikeButton({ value, onPick, disabled, count = 0, plain = false }: {
  count?: number
  /** the slim look of the row under a post, instead of the wide pill */
  plain?: boolean
  value: string | null | undefined
  onPick: (r: ReactionKey) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<ReactionKey | null>(null) // emoji under the pointer / finger
  const [shift, setShift] = useState(0)                           // keeps the picker inside the screen
  const wrapRef = useRef<HTMLDivElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const touching = useRef(false)
  const longPressed = useRef(false)

  const clear = () => { window.clearTimeout(timer.current); timer.current = undefined }
  const close = useCallback(() => { clear(); setOpen(false); setActive(null); setShift(0) }, [])
  useEffect(() => clear, [])

  // Never let the picker run off the left or right edge of the screen. This is worked out ONCE when it opens,
  // from the button's position and the picker's layout width, so it can never feed back into itself
  // (measuring the animated picker and re-measuring after each shift made an endless loop on narrow phones).
  useLayoutEffect(() => {
    if (!open || !pickerRef.current || !wrapRef.current) return
    const margin = 8
    const wrapLeft = wrapRef.current.getBoundingClientRect().left
    const width = pickerRef.current.offsetWidth
    const maxLeft = Math.max(margin, window.innerWidth - margin - width)
    const left = Math.min(Math.max(wrapLeft, margin), maxLeft)
    setShift(Math.round(left - wrapLeft))
  }, [open])

  // tapping somewhere else closes it
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) close() }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open, close])

  const choose = (r: ReactionKey) => { close(); onPick(r) }

  const reactionAt = (x: number, y: number): ReactionKey | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null
    return (el?.closest('[data-reaction]') as HTMLElement | null)?.dataset.reaction as ReactionKey | null ?? null
  }

  const current = value ? REACTION_BY_KEY[value] : null

  return (
    <div
      ref={wrapRef}
      className={cn('relative', plain ? 'shrink-0' : 'min-w-0 flex-1')}
      onPointerLeave={e => { if (e.pointerType === 'mouse' && open) { clear(); timer.current = window.setTimeout(close, CLOSE_DELAY) } }}
      onPointerEnter={e => { if (e.pointerType === 'mouse') clear() }}
      onKeyDown={e => {
        if (e.key === 'Escape') { close(); wrapRef.current?.querySelector<HTMLElement>('[data-like]')?.focus() }
        if (!open) return
        const items = Array.from(wrapRef.current?.querySelectorAll<HTMLElement>('[data-reaction]') ?? [])
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'ArrowRight') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
        if (e.key === 'ArrowLeft') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
      }}
    >
      {open && (
        <div
          ref={pickerRef}
          role="menu"
          aria-label="Choose a reaction"
          style={{ left: shift }}
          className="absolute bottom-full mb-2 z-40 flex items-end gap-0.5 rounded-full bg-white border border-ink-100 shadow-xl px-2 py-1.5 animate-reaction-pop select-none"
        >
          {REACTIONS.map((r, i) => {
            const isActive = active === r.key
            return (
              <button
                key={r.key}
                type="button"
                role="menuitem"
                data-reaction={r.key}
                aria-label={r.label}
                onPointerEnter={e => { if (e.pointerType === 'mouse') setActive(r.key) }}
                onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(a => (a === r.key ? null : a)) }}
                onFocus={() => setActive(r.key)}
                onBlur={() => setActive(a => (a === r.key ? null : a))}
                onClick={() => choose(r.key)}
                style={{ animationDelay: `${i * 30}ms` }}
                className={cn(
                  'relative w-10 h-10 rounded-full flex items-center justify-center text-[26px] leading-none transition-transform duration-150 origin-bottom animate-reaction-in focus-visible:outline-none',
                  isActive ? '-translate-y-2 scale-[1.45]' : 'hover:scale-110',
                  value === r.key && !isActive && 'bg-primary-50 ring-1 ring-primary-200',
                )}
              >
                {isActive && (
                  <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 scale-[0.69] whitespace-nowrap rounded-full bg-ink-900/90 px-2 py-0.5 text-xs font-semibold text-white">
                    {r.label}
                  </span>
                )}
                <span className={cn('inline-block', isActive && `reaction-anim-${r.key}`)}>{r.emoji}</span>
              </button>
            )
          })}
        </div>
      )}

      <button
        type="button"
        data-like
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => { if (e.key === 'ArrowUp' || (e.key === 'ArrowRight' && !open)) { e.preventDefault(); setOpen(true); window.setTimeout(() => wrapRef.current?.querySelector<HTMLElement>('[data-reaction]')?.focus(), 30) } }}
        onPointerEnter={e => {
          if (e.pointerType !== 'mouse' || disabled) return
          clear(); timer.current = window.setTimeout(() => setOpen(true), OPEN_DELAY)
        }}
        onPointerLeave={e => { if (e.pointerType === 'mouse' && !open) clear() }}
        onPointerDown={e => {
          if (e.pointerType === 'mouse' || disabled) return
          touching.current = true
          longPressed.current = false
          clear()
          timer.current = window.setTimeout(() => { longPressed.current = true; setOpen(true) }, LONG_PRESS)
        }}
        onPointerMove={e => {
          if (!touching.current || !longPressed.current) return
          setActive(reactionAt(e.clientX, e.clientY))
        }}
        onPointerUp={e => {
          if (!touching.current) return
          touching.current = false
          clear()
          if (!longPressed.current) return // a normal tap: the click handler does the like
          const picked = reactionAt(e.clientX, e.clientY)
          if (picked) { choose(picked); return }
          // released on the Like button or the picker background keeps it open; anywhere else cancels
          const el = document.elementFromPoint(e.clientX, e.clientY)
          if (!el || !wrapRef.current?.contains(el)) close(); else setActive(null)
        }}
        onPointerCancel={() => { touching.current = false; close() }}
        onClick={() => {
          if (longPressed.current) { longPressed.current = false; return }
          close()
          onPick((current?.key ?? 'like') as ReactionKey) // clicking your own reaction again removes it
        }}
        aria-label={`${current ? current.label : 'Like'}${count > 0 ? `, ${count} reaction${count === 1 ? '' : 's'}` : ''}`}
        className={cn(
          plain ? ACTION_PLAIN : ACTION_PILL,
          'select-none [touch-action:none] [-webkit-touch-callout:none]',
          current ? (current.key === 'like' ? 'text-[#0866ff]' : current.text) : 'text-[#1c1e21]',
          disabled ? 'cursor-default' : 'cursor-pointer',
        )}
      >
        {current && current.key !== 'like'
          ? <span className="text-[22px] leading-none">{current.emoji}</span>
          : <ThumbsUp {...(plain ? ACTION_PLAIN_ICON : ACTION_ICON)} fill={current ? 'currentColor' : 'none'} className="shrink-0" />}
        {count > 0 && <span className="truncate">{shortCount(count)}</span>}
      </button>
    </div>
  )
}

/** The little row of the emojis actually used, with the total (the total opens the list of people). */
export function ReactionSummary({ summary, total, onOpen, bare = false }: {
  summary: { type: string; count: number }[]
  total: number
  onOpen: () => void
  /** only the emojis of the three most used reactions (no total): they open the list of people */
  bare?: boolean
}) {
  if (total <= 0) return null
  const top = [...summary].filter(s => s.count > 0).sort((a, b) => b.count - a.count)
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`See who reacted (${total})`}
      title="See who reacted"
      className="flex items-center gap-1.5 rounded-full px-1 py-1 text-[15px] text-[#4b4f56] hover:text-primary-700 hover:underline transition-colors"
    >
      <span className="flex -space-x-1">
        {top.slice(0, 3).map(s => (s.type === 'like'
          ? <LikeBadge key={s.type} />
          : (
            <span key={s.type} className="w-[22px] h-[22px] rounded-full bg-white ring-2 ring-white flex items-center justify-center text-[15px] leading-none">
              {REACTION_BY_KEY[s.type]?.emoji}
            </span>
          )))}
      </span>
      {!bare && <span>{shortCount(total)}</span>}
    </button>
  )
}
