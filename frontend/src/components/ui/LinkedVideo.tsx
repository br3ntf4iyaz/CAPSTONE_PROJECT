import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Link2, Play } from 'lucide-react'
import type { VideoEmbed } from '@/api/community'
import { pauseFeedVideo } from '@/components/ui/Video'
import { hasPreferenceConsent } from '@/lib/consent'
import { cn } from '@/utils'

const youtubeIdIn = (text: string) => text.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1]
const looksRight = (text: string) => !!youtubeIdIn(text) || /(^|\/\/|\.)(facebook\.com|fb\.watch)\//i.test(text)
const cover = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

/** Paste the address of a YouTube or Facebook video. The server reads it again and has the last word. */
export function VideoLinkField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const text = value.trim()
  const id = youtubeIdIn(text)
  return (
    <div>
      <label className="flex items-center gap-1.5 text-sm text-ink-600">
        <Link2 size={16} className="shrink-0" />
        <span className="sr-only">YouTube or Facebook video link</span>
        <input type="url" inputMode="url" value={value} onChange={e => onChange(e.target.value)} maxLength={300}
          placeholder="Or paste a YouTube or Facebook video link" className="input w-full text-sm" />
      </label>
      {text && !looksRight(text) && <p className="mt-1 text-xs font-medium text-red-600">That does not look like a YouTube or Facebook video link.</p>}
      {text && looksRight(text) && <p className="mt-1 text-xs text-ink-500">The video stays on {id ? 'YouTube' : 'Facebook'}, so it takes no space here. It must be set to public.</p>}
      {id && <img src={cover(id)} alt="Picture of the linked video" className="mt-2 aspect-video w-48 rounded-lg bg-black object-cover" />}
    </div>
  )
}

function YouTubePlayer({ embed }: { embed: VideoEmbed }) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  // null: nothing is loaded from YouTube yet. 'auto': it started by itself (muted). 'pressed': the viewer asked for it.
  const [started, setStarted] = useState<null | 'auto' | 'pressed'>(null)
  const state = useRef(-1)          // 1 playing, 2 paused
  const pausedByScroll = useRef(false)

  const tell = useCallback((message: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(JSON.stringify(message), 'https://www.youtube-nocookie.com')
  }, [])

  useEffect(() => {
    const heard = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data !== 'string') return
      try {
        const next = JSON.parse(e.data)?.info?.playerState
        if (typeof next === 'number') {
          if (next === 1 && state.current !== 1) pauseFeedVideo()
          state.current = next
        }
      } catch { /* not for us */ }
    }
    window.addEventListener('message', heard)
    return () => window.removeEventListener('message', heard)
  }, [])

  useEffect(() => {
    if (!box.current) return
    const watcher = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= 0.6) {
        // it starts by itself only for somebody who accepted more than the essential cookies
        if (hasPreferenceConsent()) setStarted(s => s ?? 'auto')
        if (pausedByScroll.current) { pausedByScroll.current = false; tell({ event: 'command', func: 'playVideo', args: [] }) }
      } else if (state.current === 1 || state.current === 3) {   // playing, or about to
        pausedByScroll.current = true
        tell({ event: 'command', func: 'pauseVideo', args: [] })
      }
    }, { threshold: [0, 0.6] })
    watcher.observe(box.current)
    return () => watcher.disconnect()
  }, [tell])

  return (
    <div ref={box} className={cn('relative w-full overflow-hidden rounded-xl bg-black', embed.vertical ? 'mx-auto aspect-[9/16] max-w-[22rem]' : 'aspect-video')}>
      {started ? (
        <iframe ref={frame} title="YouTube video" className="absolute inset-0 h-full w-full border-0"
          src={`https://www.youtube-nocookie.com/embed/${embed.id}?enablejsapi=1&autoplay=1&mute=${started === 'auto' ? 1 : 0}&playsinline=1&rel=0&origin=${encodeURIComponent(window.location.origin)}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => tell({ event: 'listening' })} />
      ) : (
        <button type="button" onClick={() => setStarted('pressed')} aria-label="Play the YouTube video" className="absolute inset-0 flex items-center justify-center">
          <img src={cover(embed.id)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-black/65 text-white ring-2 ring-white/70"><Play size={24} fill="currentColor" className="ml-0.5" /></span>
        </button>
      )}
    </div>
  )
}

/** Facebook is loaded only when pressed: its player brings Facebook's own cookies. */
function FacebookPlayer({ embed }: { embed: VideoEmbed }) {
  const [pressed, setPressed] = useState(false)
  if (!embed.embeddable) {
    return (
      <a href={embed.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-primary-200 bg-primary-50 p-4 text-sm font-semibold text-primary-800 hover:bg-primary-100">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white"><Play size={18} fill="currentColor" /></span>
        Watch this video on Facebook <ExternalLink size={14} className="ml-auto shrink-0" />
      </a>
    )
  }
  return (
    <div className={cn('relative w-full overflow-hidden rounded-xl bg-black', embed.vertical ? 'mx-auto aspect-[9/16] max-w-[22rem]' : 'aspect-video')}>
      {pressed ? (
        <iframe title="Facebook video" className="absolute inset-0 h-full w-full border-0"
          src={`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(embed.url)}&show_text=false&autoplay=true`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      ) : (
        <button type="button" onClick={() => setPressed(true)} className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-primary-700 to-primary-900 text-white">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45 ring-2 ring-white/70"><Play size={24} fill="currentColor" className="ml-0.5" /></span>
          <span className="text-sm font-semibold">Play Facebook video</span>
        </button>
      )}
    </div>
  )
}

/** A post's video that stays on YouTube or Facebook. */
export default function LinkedVideo({ embed, className }: { embed: VideoEmbed; className?: string }) {
  return (
    <div className={className}>
      {embed.provider === 'youtube' ? <YouTubePlayer embed={embed} /> : <FacebookPlayer embed={embed} />}
      {(embed.provider === 'youtube' || embed.embeddable) && (
        <a href={embed.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-primary-700">
          Open on {embed.provider === 'youtube' ? 'YouTube' : 'Facebook'} <ExternalLink size={11} />
        </a>
      )}
    </div>
  )
}
