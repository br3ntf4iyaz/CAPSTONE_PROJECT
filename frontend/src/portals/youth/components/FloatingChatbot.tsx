import { useState, useRef, useEffect } from 'react'
import { X, Sparkles, ChevronDown, MessageCircle } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { chatbotApi } from '@/api'
import { cn } from '@/utils'
import { prefStorage } from '@/lib/consent'
import { useAuthStore } from '@/store/authStore'
import { ChatMarkdown } from './ChatMarkdown'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { SendIcon } from '@/components/stickers'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

const SUGGESTIONS = [
  'Sino ang SK Chairperson ng barangay namin?',
  'Anong mga scholarship ang bukas ngayon?',
  'Ano ang mga upcoming events?',
  'Paano mag-register ng youth organization (YORP)?',
]

const STORAGE_KEY = 'lydo_chatbot_v1'
const SEEN_KEY = 'lydo_chatbot_seen'   // the button draws attention only until it has been opened once
const GREETING: Message = {
  role: 'assistant',
  content: "Hi! I'm the LYDO AI assistant. Ask me anything about youth programs, SK, scholarships, and more.",
}

/** Restore the previous conversation (per browser) so a reload doesn't wipe it. */
function loadSaved(owner: number): { key: string; messages: Message[] } {
  try {
    const raw = prefStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      // a conversation is shown only to whoever had it: on a shared computer the next person starts a fresh one
      if (parsed?.key && (parsed.owner ?? 0) === owner && Array.isArray(parsed.messages) && parsed.messages.length > 0) {
        return { key: parsed.key, messages: parsed.messages.slice(-30) }
      }
    }
  } catch { /* storage unavailable or corrupt: start fresh */ }
  return { key: `chatbot_${Math.random().toString(36).slice(2)}`, messages: [GREETING] }
}

/**
 * Scrolling over the chat moves the conversation only. At its top or bottom (and over the head or the box where one types) the
 * movement stops there instead of carrying on to the page behind.
 */
function useScrollStaysInside(win: React.RefObject<HTMLDivElement | null>, list: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const box = win.current
    if (!box) return
    const listCanMove = (target: EventTarget | null, down: number) => {
      const el = list.current
      if (!el || !(target instanceof Node) || !el.contains(target)) return false
      return down < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1
    }
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return   // zooming, or moving sideways inside a wide line
      if (!listCanMove(e.target, e.deltaY)) e.preventDefault()
    }
    let lastY = 0
    let lastX = 0
    const start = (e: TouchEvent) => { lastY = e.touches[0].clientY; lastX = e.touches[0].clientX }
    const move = (e: TouchEvent) => {
      if (e.touches.length > 1) return
      const down = lastY - e.touches[0].clientY
      const across = lastX - e.touches[0].clientX
      lastY = e.touches[0].clientY
      lastX = e.touches[0].clientX
      if (Math.abs(across) > Math.abs(down)) return   // a sideways swipe through the sample questions
      if (down !== 0 && !listCanMove(e.target, down) && e.cancelable) e.preventDefault()
    }
    box.addEventListener('wheel', wheel, { passive: false })
    box.addEventListener('touchstart', start, { passive: true })
    box.addEventListener('touchmove', move, { passive: false })
    return () => { box.removeEventListener('wheel', wheel); box.removeEventListener('touchstart', start); box.removeEventListener('touchmove', move) }
  }, [win, list])
}

function FloatingChatbotInner({ owner }: { owner: number }) {
  const [open, setOpen] = useState(false)
  // on a lesson page the lesson has its own bar of buttons at the bottom of a phone, so the chat button sits above it
  const onLesson = useLocation().pathname.includes('/lesson/')
  const [saved] = useState(() => loadSaved(owner))
  const sessionKey = saved.key
  const [messages, setMessages] = useState<Message[]>(saved.messages)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  useScrollStaysInside(windowRef, listRef)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // only the list itself moves; scrollIntoView could drag the page with it
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, loading, open])

  useEffect(() => {
    try {
      prefStorage.setItem(STORAGE_KEY, JSON.stringify({ key: sessionKey, owner, messages: messages.slice(-30) }))
    } catch { /* ignore quota/private-mode errors */ }
  }, [messages, sessionKey, owner])

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150)
  }, [open])

  const [fresh, setFresh] = useState(() => { try { return !prefStorage.getItem(SEEN_KEY) } catch { return false } })
  useEffect(() => {
    if (!open || !fresh) return
    setFresh(false)
    try { prefStorage.setItem(SEEN_KEY, '1') } catch { /* ignore */ }
  }, [open, fresh])

  // a card on a page (Need Help?) opens this same assistant, so there is only one
  useEffect(() => {
    const openIt = () => setOpen(true)
    window.addEventListener('lydop:open-chatbot', openIt)
    return () => window.removeEventListener('lydop:open-chatbot', openIt)
  }, [])

  const handleSend = async (override?: string) => {
    const text = (override ?? input).trim()
    if (!text || loading) return
    if (override === undefined) setInput('')
    setMessages(prev => [...prev, { role: 'user', content: text }])
    setLoading(true)
    try {
      const res = await chatbotApi.send(text, sessionKey)
      const reply = (res.data as any).reply ?? "Sorry, I couldn't process that."
      setMessages(prev => [...prev, { role: 'assistant', content: reply }])
    } catch (err: any) {
      const tooMany = err?.response?.status === 429
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: tooMany
          ? "You're sending messages too quickly. Please wait a minute and try again."
          : "I'm having trouble connecting. Please try again.",
      }])
    } finally {
      setLoading(false)
    }
  }

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() }
  }

  return (
    <>
      {/* ── Chat Window ─────────────────────────────────────────────────── */}
      <div
        ref={windowRef}
        className={cn(
          onLesson ? 'bottom-[17.5rem]' : 'bottom-[8.75rem]',   // on a phone it ends above the button, so the send button is never covered
          'fixed right-4 md:bottom-24 md:right-6 z-50',
          'w-[340px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-13rem)] md:max-h-[calc(100dvh-8.5rem)] flex flex-col',   // never taller than the screen
          'rounded-2xl overflow-hidden',
          'transition-all duration-300 ease-out origin-bottom-right',
          open
            ? 'opacity-100 scale-100 pointer-events-auto shadow-2xl'
            : 'opacity-0 scale-90 pointer-events-none shadow-none',
        )}
        style={{ height: '480px' }}
      >
        {/* Header: the same navy as the site, the LYDO logo and the colours of the flag */}
        <div className="lyd-chat-head relative flex flex-shrink-0 items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <LydoLogo size={38} className="rounded-full ring-2 ring-white/90" />
            <div>
              <p className="font-display text-[15px] font-extrabold leading-none text-white">LYDO Assistant</p>
              <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-primary-100">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-300" />
                AI assistant
              </p>
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
            aria-label="Close"
          >
            <ChevronDown size={16} />
          </button>
        </div>

        {/* Messages */}
        <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain bg-paper-50 px-3 py-3 space-y-3">
          {messages.map((msg, i) => (
            <div key={i} className={cn('flex gap-2 items-end', msg.role === 'user' ? 'flex-row-reverse' : 'flex-row')}>
              {/* Assistant avatar */}
              {msg.role === 'assistant' && (
                <LydoLogo size={26} className="mb-0.5 flex-shrink-0 rounded-full ring-1 ring-ink-200" />
              )}
              <div
                className={cn(
                  'max-w-[78%] px-3 py-2 text-sm leading-relaxed',
                  msg.role === 'user'
                    ? 'rounded-2xl rounded-br-sm bg-gradient-to-br from-primary-600 to-primary-800 text-white shadow-sm'
                    : 'rounded-2xl rounded-bl-sm border border-ink-200 bg-white text-gray-800 shadow-sm',
                )}
              >
                {msg.role === 'assistant' ? <ChatMarkdown text={msg.content} /> : msg.content}
              </div>
            </div>
          ))}

          {/* Typing indicator */}
          {loading && (
            <div className="flex gap-2 items-end">
              <LydoLogo size={26} className="flex-shrink-0 rounded-full ring-1 ring-ink-200" />
              <div className="rounded-2xl rounded-bl-sm border border-ink-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-primary-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-primary-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sample questions: always here, before and after asking. One line that slides sideways, so the chat keeps its room. */}
        <div role="group" aria-label="Sample questions"
          onWheel={e => { e.currentTarget.scrollLeft += e.deltaY }}
          className="flex flex-shrink-0 gap-1.5 overflow-x-auto border-t border-gray-100 bg-white px-3 pt-2 pb-1 [scrollbar-width:thin]">
          {SUGGESTIONS.map(s => (
            <button
              key={s}
              type="button"
              onClick={() => handleSend(s)}
              disabled={loading}
              className="flex-shrink-0 whitespace-nowrap rounded-full border border-primary-200 bg-white px-3 py-1.5 text-xs font-semibold text-primary-700 transition-colors hover:border-accent-400 hover:bg-accent-50 disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>

        {/* Input */}
        <div className="bg-white px-3 py-2.5 flex items-center gap-2 flex-shrink-0">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Ask me anything…"
            className="flex-1 text-sm bg-gray-50 rounded-full px-4 py-2 outline-none text-gray-800 placeholder-gray-400 border border-gray-200 focus:border-primary-400 focus:ring-2 focus:ring-primary-100 transition-colors"
          />
          <button
            onClick={() => handleSend()}
            disabled={!input.trim() || loading}
            aria-label="Send"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-accent-300 to-accent-500 text-primary-900 shadow-sm transition-all hover:brightness-105 active:scale-95 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            <SendIcon size={18} />
          </button>
        </div>
      </div>

      {/* ── The floating button: navy with a gold ring, like the rest of LYDO ─────────────────────────────── */}
      <div className={cn('pointer-events-none fixed right-4 z-50 flex flex-row-reverse items-center gap-2 md:bottom-6 md:right-6', onLesson ? 'bottom-[13rem]' : 'bottom-[72px]')}>
        <button
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Close assistant' : 'Open AI assistant'}
          aria-expanded={open}
          className={cn('lyd-chat-btn pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full', fresh && !open && 'is-fresh')}
        >
          {open
            ? <X size={22} className="text-white" />
            : (
              <span aria-hidden className="relative inline-flex text-accent-400">
                <MessageCircle size={27} strokeWidth={2.1} className="-scale-x-100" />
                <Sparkles size={13} strokeWidth={2.4} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
              </span>
            )}
        </button>
        {!open && (
          <span aria-hidden className="lyd-chat-label hidden whitespace-nowrap rounded-full bg-primary-900 px-3.5 py-2 text-xs font-bold text-white shadow-lg md:block">
            Ask the LYDO Assistant
          </span>
        )}
      </div>
    </>
  )
}

// Wrapper: route check before any hooks &mdash; fixes "fewer hooks" error
export default function FloatingChatbot() {
  const location = useLocation()
  const { user, isAuthenticated } = useAuthStore()
  if (location.pathname === '/chatbot') return null
  if (isAuthenticated && !user) return null   // signed in but the account is not loaded yet: wait, so the right conversation opens
  const owner = isAuthenticated && user ? user.id : 0
  return <FloatingChatbotInner key={owner} owner={owner} />
}
