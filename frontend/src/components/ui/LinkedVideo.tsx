import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Link2, Play } from 'lucide-react'
import type { VideoEmbed } from '@/api/community'
import { canGoFull, goFull, pauseFeedVideo, useIsFull } from '@/components/ui/Video'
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
      {text && /facebook\.com\/share\/|fb\.watch\//i.test(text) && <p className="mt-1 text-xs text-ink-500">If only a link shows after posting, open the video and paste the address from your browser (facebook.com/reel/… or /videos/…).</p>}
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
  const full = useIsFull(box)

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
      if (document.fullscreenElement) return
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

  const openFull = () => {
    goFull(box.current)
    tell({ event: 'command', func: 'unMute', args: [] })
    tell({ event: 'command', func: 'playVideo', args: [] })
  }

  return (
    <div ref={box} className={cn('relative w-full overflow-hidden bg-black', !full && 'rounded-xl', !full && (embed.vertical ? 'mx-auto aspect-[9/16] max-w-[22rem]' : 'aspect-video'))}>
      {started ? (
        <iframe ref={frame} title="YouTube video" className="absolute inset-0 h-full w-full border-0"
          src={`https://www.youtube-nocookie.com/embed/${embed.id}?enablejsapi=1&autoplay=1&mute=${started === 'auto' ? 1 : 0}&playsinline=1&rel=0&origin=${encodeURIComponent(window.location.origin)}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => tell({ event: 'listening' })} />
      ) : (
        <button type="button" onClick={() => { setStarted('pressed'); goFull(box.current) }} aria-label="Play the YouTube video" className="absolute inset-0 flex items-center justify-center">
          <img src={cover(embed.id)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-black/65 text-white ring-2 ring-white/70"><Play size={24} fill="currentColor" className="ml-0.5" /></span>
        </button>
      )}
      {/* pressing the picture fills the screen; YouTube's own buttons at the top and bottom stay reachable */}
      {started && !full && canGoFull() && <button type="button" tabIndex={-1} onClick={openFull} aria-label="Watch the video full screen" className="absolute inset-x-0 bottom-24 top-14 cursor-pointer" />}
    </div>
  )
}

// ── Facebook's own player, driven through its SDK (the plain frame shows the video but does not start it) ──
let facebookSdk: Promise<any> | null = null
const waiting = new Map<string, (player: any) => void>()   // element id → who wants its player
let nextId = 0

function loadFacebook(): Promise<any> {
  if (!facebookSdk) {
    facebookSdk = new Promise((resolve, reject) => {
      const w = window as any
      w.fbAsyncInit = () => {
        w.FB.init({ xfbml: false, version: 'v21.0' })
        w.FB.Event.subscribe('xfbml.ready', (m: any) => { if (m.type === 'video') waiting.get(m.id)?.(m.instance) })
        resolve(w.FB)
      }
      const tag = document.createElement('script')
      tag.src = 'https://connect.facebook.net/en_US/sdk.js'
      tag.async = true
      tag.onerror = () => { facebookSdk = null; tag.remove(); reject(new Error('Facebook could not be loaded')) }
      document.head.appendChild(tag)
    })
  }
  return facebookSdk
}

function FacebookLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-primary-200 bg-primary-50 p-4 text-sm font-semibold text-primary-800 hover:bg-primary-100">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white"><Play size={18} fill="currentColor" /></span>
      Watch this video on Facebook <ExternalLink size={14} className="ml-auto shrink-0" />
    </a>
  )
}

/**
 * Shows the video and starts it muted while it is on screen, for somebody who accepted more than the essential
 * cookies (Facebook sets its own). Anybody else presses it first; until then nothing is loaded from Facebook.
 */
function FacebookPlayer({ embed }: { embed: VideoEmbed }) {
  const box = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<any>(null)
  const onScreen = useRef(false)
  const playing = useRef(false)
  const pausedByScroll = useRef(false)
  const [wanted, setWanted] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const full = useIsFull(box)
  const size = useRef({ width: 0, height: 0 })   // of Facebook's frame in the feed; full screen only enlarges it

  useEffect(() => {
    if (!box.current) return
    const watcher = new IntersectionObserver(([entry]) => {
      if (document.fullscreenElement) return
      onScreen.current = entry.intersectionRatio >= 0.6
      if (onScreen.current) {
        if (hasPreferenceConsent()) setWanted(true)
        if (pausedByScroll.current) { pausedByScroll.current = false; player.current?.play() }
      } else if (playing.current) {
        pausedByScroll.current = true
        player.current?.pause()
      }
    }, { threshold: [0, 0.6] })
    watcher.observe(box.current)
    return () => watcher.disconnect()
  }, [embed.embeddable])

  useEffect(() => {
    const target = host.current
    if (!wanted || !target) return
    let gone = false
    const id = `fb-video-${++nextId}`
    loadFacebook().then(FB => {
      if (gone) return
      const div = document.createElement('div')
      div.id = id
      div.className = 'fb-video'
      Object.assign(div.dataset, { href: embed.url, width: String(Math.min(target.clientWidth || 500, embed.vertical ? 352 : 750)), showText: 'false', allowfullscreen: 'true' })
      target.replaceChildren(div)
      waiting.set(id, instance => {
        player.current = instance
        setReady(true)
        instance.subscribe('startedPlaying', () => { playing.current = true; pauseFeedVideo() })
        instance.subscribe('paused', () => { playing.current = false })
        instance.subscribe('finishedPlaying', () => { playing.current = false })
        instance.mute()   // browsers only let a video start by itself without sound
        if (onScreen.current) instance.play()
      })
      FB.XFBML.parse(target)
    }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; waiting.delete(id); player.current = null; target.replaceChildren() }
  }, [wanted, embed.url, embed.vertical])

  const openFull = () => {
    if (host.current) size.current = { width: host.current.offsetWidth, height: host.current.offsetHeight }
    goFull(box.current)
    player.current?.unmute()
    player.current?.play()
  }
  const enlarged = full && size.current.height
    ? { width: size.current.width, transform: `scale(${Math.min(window.innerWidth / size.current.width, window.innerHeight / size.current.height)})` }
    : undefined

  if (!embed.embeddable || failed) return <FacebookLink url={embed.url} />
  return (
    <div ref={box} className={cn('relative w-full overflow-hidden bg-black', full ? 'flex items-center justify-center' : 'rounded-xl', !full && embed.vertical && 'mx-auto max-w-[22rem]', !ready && 'aspect-video')}>
      <div ref={host} style={enlarged} className={cn('flex justify-center [&_.fb-video]:max-w-full', full && 'shrink-0')} />
      {ready && !full && canGoFull() && <button type="button" tabIndex={-1} onClick={openFull} aria-label="Watch the video full screen" className="absolute inset-x-0 bottom-14 top-12 cursor-pointer" />}
      {!ready && (
        <button type="button" onClick={() => setWanted(true)} disabled={wanted} className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-primary-700 to-primary-900 text-white">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45 ring-2 ring-white/70"><Play size={24} fill="currentColor" className="ml-0.5" /></span>
          <span className="text-sm font-semibold">{wanted ? 'Loading from Facebook…' : 'Play Facebook video'}</span>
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
