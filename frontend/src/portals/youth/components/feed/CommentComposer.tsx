import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Smile, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { AVATAR_STICKERS, GIFS, MOVING_STICKERS, STICKERS, SendIcon, StickerImage, stickerSrc } from '@/components/stickers'
import { VIDEO_ACCEPT, videoProblem } from '@/components/ui/Video'
import { cn } from '@/utils'

export interface CommentDraft { content: string; sticker: string | null; file: File | null }

type Panel = 'avatar' | 'emoji' | 'gif' | 'sticker'

const EMOJIS: [title: string, list: string][] = [
  ['Smileys', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤭 🤫 🤔 😐 😏 🙄 😬 😌 😔 😴 🤒 🤕 🥵 🥶 🤯 🤠 🥳 😎 🤓 😕 😟 🙁 😮 😲 😳 🥺 😢 😭 😱 😤 😡'],
  ['Hands and people', '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ✋ 👋 👏 🙌 🤝 🙏 ✍️ 💪 🫶 👀 🧠 🧑‍🎓 🧑‍🏫 🧑‍💻 👨‍👩‍👧‍👦 🏃 💃 🕺'],
  ['Hearts', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 ✨ 🌟'],
  ['Activities and things', '🎉 🎊 🎈 🎁 🏆 🥇 🏀 🏐 ⚽ 🎸 🎤 🎧 🎨 📚 ✏️ 💡 📌 📣 📅 💼 🎓 🚀 🔥 ✅ ❌ ❓ ❗'],
  ['Food, nature and places', '🍚 🍗 🍜 🍕 🍔 🍟 🍰 🍦 ☕ 🧋 🥥 🥭 🍌 🌸 🌻 🌴 🌈 ☀️ 🌧️ ⛈️ 🌙 🐶 🐱 🦋 🏠 🏫 🇵🇭'],
]

function FaceIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="10" /><rect x="5" y="9" width="5.6" height="3.8" rx="1.7" /><rect x="13.4" y="9" width="5.6" height="3.8" rx="1.7" /><path d="M10.6 10.4h2.8M9 16.4c1.8 1.4 4.2 1.4 6 0" />
    </svg>
  )
}
function GifIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="4" width="20" height="16" rx="4" /><path d="M9.2 9.6a2.6 2.6 0 1 0 .3 4.3v-1.7H8.2M12.4 9.5v5M15.4 14.5v-5h3M15.4 12h2.4" />
    </svg>
  )
}
function PeelIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15.5 3H8a5 5 0 0 0-5 5v8a5 5 0 0 0 5 5h8a5 5 0 0 0 5-5V8.5z" /><path d="M15.5 3v2.5a3 3 0 0 0 3 3H21M8.5 10h.01M14 10.5h.01M8.5 14.5c2 1.8 5 1.8 7 0" />
    </svg>
  )
}

/** The box where a comment or reply is written: one line at rest, and it opens up (words on top, tools below) once somebody starts. */
export default function CommentComposer({ placeholder, me, pending, focusKey, onSend }: {
  placeholder: string
  me: { first_name?: string; avatar_url?: string | null }
  pending: boolean
  /** changes when "Reply" is pressed, so the cursor goes to the box */
  focusKey: number | null
  onSend: (draft: CommentDraft, stickerSent: () => void) => Promise<unknown>
}) {
  const [text, setText] = useState('')
  const [sticker, setSticker] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [active, setActive] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const closePanel = useCallback(() => setPanel(null), [])

  const open = active || !!panel || !!text || !!sticker || !!file
  const canSend = (!!text.trim() || !!sticker || !!file) && !pending

  useEffect(() => { if (focusKey !== null) area.current?.focus() }, [focusKey])
  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  // the box grows with the words, up to a few lines
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = ''
    if (text) el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [text, open])

  const send = async () => {
    if (!canSend) return
    setPanel(null)
    try {
      await onSend({ content: text.trim(), sticker, file }, () => setSticker(null))
      setText(''); setSticker(null); setFile(null); setActive(false); area.current?.blur()
    } catch { /* the sender shows the message; what was written stays */ }
  }

  const chooseFile = (chosen: File) => {
    if (chosen.type.startsWith('video/') || /\.(mp4|webm)$/i.test(chosen.name)) {
      const problem = videoProblem(chosen)
      if (problem) return void toast.error(problem)
    } else if (!/^image\/(jpeg|png|webp|gif)$/.test(chosen.type)) {
      return void toast.error('Choose a JPG, PNG, WEBP or GIF photo, or an MP4 or WebM video.')
    } else if (chosen.size > 5 * 1024 * 1024) {
      return void toast.error('The photo must be 5 MB or smaller.')
    }
    setSticker(null); setFile(chosen); setActive(true); area.current?.focus()
  }

  const insert = (emoji: string) => {
    const el = area.current
    const at = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? at
    setText((text.slice(0, at) + emoji + text.slice(end)).slice(0, 1000))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + emoji.length, at + emoji.length) })
  }

  const pick = (key: string) => { setFile(null); setSticker(key); setPanel(null); area.current?.focus() }

  const tools: { id: Panel | 'media'; tip: string; icon: React.ReactNode }[] = [
    { id: 'avatar', tip: 'Comment with an avatar sticker', icon: <FaceIcon /> },
    { id: 'emoji', tip: 'Insert an emoji', icon: <Smile size={19} strokeWidth={1.8} /> },
    { id: 'media', tip: 'Attach a photo or video', icon: <Camera size={19} strokeWidth={1.8} /> },
    { id: 'gif', tip: 'Comment with a GIF', icon: <GifIcon /> },
    { id: 'sticker', tip: 'Comment with a sticker', icon: <PeelIcon /> },
  ]

  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-xs font-semibold text-primary-700">
        {me.avatar_url ? <img src={me.avatar_url} alt="" className="h-full w-full object-cover" /> : (me.first_name?.[0] ?? '?')}
      </span>
      <div
        ref={box}
        data-comment-box
        onFocus={() => setActive(true)}
        onBlur={e => { const to = e.relatedTarget as Node | null; if (!box.current?.contains(to) && !sheet.current?.contains(to)) setActive(false) }}
        onClick={e => { if (e.target === box.current) area.current?.focus() }}
        className={cn('min-w-0 flex-1 cursor-text bg-[#f0f2f5] transition-[border-radius,box-shadow]', open ? 'rounded-2xl pb-1.5 ring-1 ring-primary-100' : 'rounded-[1.35rem]')}
      >
        {/* the same elements in both shapes, so the cursor stays where it is while the box opens */}
        <div className="flex flex-wrap items-center">
          <textarea
            ref={area}
            rows={1}
            value={text}
            maxLength={1000}
            aria-label={placeholder}
            placeholder={placeholder}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
            className={cn('block resize-none border-0 bg-transparent px-3.5 text-sm leading-5 text-ink-900 shadow-none placeholder:text-ink-500 focus:outline-none focus:ring-0 focus-visible:outline-none', open ? 'w-full basis-full overflow-y-auto pb-1 pt-2.5' : 'h-10 w-0 flex-1 overflow-hidden whitespace-nowrap py-2.5')}
          />
          {(sticker || file) && (
            <div className="w-full px-3 pb-1 pt-1">
              <span className="relative inline-block">
                {sticker ? <StickerImage stickerKey={sticker} avatar={me.avatar_url} name={me.first_name} className={sticker.startsWith('gif_') ? 'w-40' : 'h-20 w-20'} />
                  : file!.type.startsWith('image/') ? <img src={preview || undefined} alt="Attached photo" className="max-h-32 max-w-[14rem] rounded-xl object-cover" />
                    : <video src={preview || undefined} muted playsInline preload="metadata" className="max-h-32 max-w-[14rem] rounded-xl bg-black" />}
                <button type="button" onClick={() => { setSticker(null); setFile(null) }} aria-label="Remove the attachment" title="Remove"
                  className="absolute -right-2 -top-2 rounded-full bg-white p-1 text-ink-600 shadow-md ring-1 ring-ink-100 hover:text-red-600"><X size={12} /></button>
              </span>
            </div>
          )}
          <div className={cn('flex items-center', open ? 'ml-1.5 flex-1' : 'mr-1.5')}>
            {tools.map((t, i) => (
              <span key={t.id} className={cn('group/tip relative', !open && i < 2 && 'max-sm:hidden')}>
                <button
                  type="button"
                  aria-label={t.tip}
                  aria-expanded={t.id === 'media' ? undefined : panel === t.id}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => { if (t.id === 'media') { setPanel(null); picker.current?.click() } else setPanel(p => (p === t.id ? null : t.id as Panel)) }}
                  className={cn('inline-flex h-8 w-8 items-center justify-center rounded-full text-[#65676b] transition hover:bg-black/[0.07] hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 max-sm:w-7', panel === t.id && 'bg-primary-100 text-primary-700')}
                >
                  {t.icon}
                </button>
                {!panel && (
                  <span role="tooltip" className={cn('pointer-events-none absolute bottom-full z-30 mb-2 whitespace-nowrap rounded-xl bg-[#303031] px-3 py-1.5 text-[13px] font-medium text-white opacity-0 shadow-lg transition-opacity delay-100 group-hover/tip:opacity-100 [@media(hover:none)]:hidden',
                    open ? (i < 3 ? 'left-0' : 'left-1/2 -translate-x-1/2') : (i > 1 ? 'right-0' : 'left-1/2 -translate-x-1/2'))}>{t.tip}</span>
                )}
              </span>
            ))}
          </div>
          {open && (
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => void send()} disabled={!canSend} aria-label="Send" title="Send"
              className="mr-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#0866ff] transition hover:bg-primary-50 active:scale-95 disabled:text-[#bcc0c4] disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
              <SendIcon size={20} />
            </button>
          )}
        </div>
        <input ref={picker} type="file" hidden accept={`image/jpeg,image/png,image/webp,image/gif,${VIDEO_ACCEPT}`}
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) chooseFile(f) }} />
      </div>
      {panel && (
        <PickerSheet anchor={box} sheetRef={sheet} title={tools.find(t => t.id === panel)!.tip} onClose={closePanel}>
          {panel === 'emoji' && EMOJIS.map(([title, list]) => (
            <Section key={title} title={title} cols="grid-cols-8">
              {list.split(' ').map(e => <button key={e} type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => insert(e)} aria-label={`Insert ${e}`} className="rounded-lg py-1 text-2xl leading-none transition hover:scale-125 hover:bg-primary-50">{e}</button>)}
            </Section>
          ))}
          {panel === 'gif' && (
            <Section title="GIFs" cols="grid-cols-2">
              {GIFS.map(g => <Choice key={g.key} label={g.label} onPick={() => pick(g.key)}><img src={stickerSrc(g.key)} alt="" loading="lazy" className="aspect-[14/9] w-full rounded-lg object-cover" /></Choice>)}
            </Section>
          )}
          {panel === 'avatar' && (
            <>
              {!me.avatar_url && <p className="px-1 pb-2 text-xs text-ink-500">Add a profile picture in My Space and these stickers will carry your face.</p>}
              <Section title="Your avatar stickers" cols="grid-cols-3">
                {AVATAR_STICKERS.map(s => <Choice key={s.key} label={s.label} onPick={() => pick(s.key)}><StickerImage stickerKey={s.key} avatar={me.avatar_url} name={me.first_name} className="h-20 w-20" /></Choice>)}
              </Section>
            </>
          )}
          {panel === 'sticker' && (
            <>
              <Section title="Moving stickers" cols="grid-cols-4">
                {MOVING_STICKERS.map(s => <Choice key={s.key} label={s.label} onPick={() => pick(s.key)}><img src={stickerSrc(s.key)} alt="" loading="lazy" className="h-14 w-14" /></Choice>)}
              </Section>
              {[...new Set(STICKERS.map(s => s.group))].map(group => (
                <Section key={group} title={group} cols="grid-cols-4">
                  {STICKERS.filter(s => s.group === group).map(s => <Choice key={s.key} label={s.label} onPick={() => pick(s.key)}><img src={stickerSrc(s.key)} alt="" loading="lazy" className="h-14 w-14" /></Choice>)}
                </Section>
              ))}
            </>
          )}
          {panel !== 'emoji' && <p className="px-1 pt-2 text-[10px] text-ink-400">Animated emoji: Noto Emoji by Google, CC BY 4.0.</p>}
        </PickerSheet>
      )}
    </div>
  )
}

function Section({ title, cols, children }: { title: string; cols: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="sticky -top-2.5 z-10 bg-white/95 px-1 py-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-500 backdrop-blur">{title}</p>
      <div className={cn('grid gap-1', cols)}>{children}</div>
    </div>
  )
}

function Choice({ label, onPick, children }: { label: string; onPick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onPick} title={label} aria-label={`Choose ${label}`}
      className="flex items-center justify-center rounded-xl p-1 transition hover:scale-105 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
      {children}
    </button>
  )
}

/** The window of choices. It sits on the page body (nothing can cut it off): beside the comment box, or at the bottom of a phone screen. */
function PickerSheet({ anchor, sheetRef, title, onClose, children }: {
  anchor: React.RefObject<HTMLDivElement>; sheetRef: React.RefObject<HTMLDivElement>; title: string; onClose: () => void; children: React.ReactNode
}) {
  const [place, setPlace] = useState<React.CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const move = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      if (window.innerWidth < 640) return setPlace({ left: 8, right: 8, bottom: 8, height: '55vh' })
      const width = 336
      const above = r.top - 80, below = window.innerHeight - r.bottom - 16
      const up = above >= Math.min(360, below)
      setPlace({
        width, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)), height: Math.max(220, Math.min(380, up ? above : below)),
        ...(up ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
      })
    }
    move()
    window.addEventListener('resize', move)
    window.addEventListener('scroll', move, true)
    return () => { window.removeEventListener('resize', move); window.removeEventListener('scroll', move, true) }
  }, [anchor])
  useEffect(() => {
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!sheetRef.current?.contains(t) && !anchor.current?.contains(t)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); anchor.current?.querySelector('textarea')?.focus() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [anchor, sheetRef, onClose])
  return createPortal(
    <div ref={sheetRef} role="dialog" aria-label={title} style={place} className="fixed z-[65] flex flex-col rounded-2xl border border-ink-100 bg-white shadow-2xl">
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 py-1.5 pl-3 pr-1.5">
        <p className="text-xs font-bold text-ink-800">{title}</p>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-ink-500 hover:bg-ink-100"><X size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">{children}</div>
    </div>,
    document.body,
  )
}
