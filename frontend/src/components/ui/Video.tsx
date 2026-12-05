import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Film, Play, VolumeX, X } from 'lucide-react'
import toast from 'react-hot-toast'
import TopicCover from '@/components/ui/TopicCover'
import { cn } from '@/utils'

/** The same limit the server applies to one video (VIDEO_MAX_MB). */
export const VIDEO_MAX_MB = 30
export const VIDEO_ACCEPT = 'video/mp4,video/webm,.mp4,.webm'

/** Why this file cannot be uploaded, or null when it can. The server checks again, including what is inside the file. */
export function videoProblem(file: File): string | null {
  if (!/\.(mp4|webm)$/i.test(file.name)) return 'This video can’t be uploaded: only MP4 or WebM videos are accepted.'
  if (file.size > VIDEO_MAX_MB * 1024 * 1024) {
    const size = (Math.ceil(file.size / 1024 / 102.4) / 10).toFixed(1)   // rounded up, so 30.01 MB never reads "30.0"
    return `This video can’t be uploaded: it is ${size} MB and the limit is ${VIDEO_MAX_MB} MB. Trim it or save it at a lower quality, then choose it again.`
  }
  return null
}

/** Shows the first frame instead of an empty black box (phones do not draw one by themselves). */
const withFrame = (src: string) => (src.startsWith('blob:') || src.includes('#') ? src : `${src}#t=0.1`)

export function VideoPlayer({ src, poster, className, autoPlay }: { src: string; poster?: string | null; className?: string; autoPlay?: boolean }) {
  return (
    <video src={poster ? src : withFrame(src)} poster={poster ?? undefined} controls playsInline autoPlay={autoPlay} preload="metadata"
      className={cn('block w-full bg-black object-contain', className)}>
      Your browser cannot play this video. <a href={src}>Download it</a>.
    </video>
  )
}

// across the feed: only one video plays at a time, and once somebody turns the sound on the next ones keep it
let playingNow: HTMLVideoElement | null = null
let wantsSound = false

/** Another player (a linked video) started: the uploaded one that is playing makes room. */
export function pauseFeedVideo() {
  if (playingNow) pauseQuietly(playingNow)
}

/** Whether this browser can show any part of a page full screen (an iPhone can only do it with its own video tag). */
export const canGoFull = () => !!document.fullscreenEnabled

export function goFull(element: HTMLElement | null) {
  element?.requestFullscreen?.().catch(() => { /* refused: it simply stays in the feed */ })
}

/** True while exactly this element fills the screen. */
export function useIsFull(ref: React.RefObject<HTMLElement>) {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const changed = () => setFull(!!ref.current && document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [ref])
  return full
}

/** Pause without it counting as the viewer's own choice, so the video may start again by itself. */
function pauseQuietly(video: HTMLVideoElement) {
  if (video.paused) return
  video.dataset.quiet = '1'
  video.pause()
}

function startQuietly(video: HTMLVideoElement) {
  video.muted = !wantsSound
  // browsers only let a video start by itself without sound
  video.play().catch((error: DOMException) => {
    // only "not allowed with sound" is tried again; a play that was interrupted by a pause must stay paused
    if (error.name !== 'NotAllowedError' || video.muted) return
    video.muted = true
    video.play().catch(() => {})
  })
}

/**
 * A video in the Community Feed: it plays by itself while it is on screen and opens full screen, with sound, when
 * pressed (there a press pauses it, as the browser's own player does).
 * A video the viewer paused stays paused, even after scrolling away and back.
 */
export function FeedVideo({ src, className }: { src: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const stopped = useRef(false)
  const [paused, setPaused] = useState(true)
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    let onScreen = false
    const resume = () => { if (onScreen && !stopped.current && video.paused && !document.hidden) startQuietly(video) }
    const watcher = new IntersectionObserver(([entry]) => {
      // while something fills the screen the page behind it moves about: nothing starts or stops because of that
      if (document.fullscreenElement || (video as any).webkitDisplayingFullscreen) return
      onScreen = entry.intersectionRatio >= 0.6
      if (onScreen) resume()
      else pauseQuietly(video)
    }, { threshold: [0, 0.6] })
    watcher.observe(video)
    document.addEventListener('visibilitychange', resume)   // back from another tab or app
    return () => { watcher.disconnect(); document.removeEventListener('visibilitychange', resume); if (playingNow === video) playingNow = null }
  }, [src])

  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // the video left its place to fill the screen; give the place back its own size afterwards
    const changed = () => { if (!document.fullscreenElement && box.current) box.current.style.height = '' }
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  const openFull = () => {
    const video = ref.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    if (!video) return
    wantsSound = true
    video.muted = false
    if (video.paused) video.play().catch(() => { video.muted = true; video.play().catch(() => {}) })
    if (box.current) box.current.style.height = `${box.current.offsetHeight}px`
    if (document.fullscreenEnabled) video.requestFullscreen().catch(() => { if (box.current) box.current.style.height = '' })
    else video.webkitEnterFullscreen?.()   // iPhone
  }

  return (
    <div ref={box} className={cn('relative overflow-hidden bg-black', className)}>
      <video ref={ref} src={withFrame(src)} controls playsInline preload="metadata" className="block max-h-[70vh] w-full bg-black object-contain"
        onPlay={e => {
          if (playingNow && playingNow !== e.currentTarget) pauseQuietly(playingNow)
          playingNow = e.currentTarget
          stopped.current = false
          setPaused(false)
        }}
        onPause={e => {
          const quiet = e.currentTarget.dataset.quiet === '1' || document.hidden
          delete e.currentTarget.dataset.quiet
          if (!quiet) stopped.current = true
          setPaused(true)
        }}
        onVolumeChange={e => { setMuted(e.currentTarget.muted); if (!e.currentTarget.paused) wantsSound = !e.currentTarget.muted }}>
        Your browser cannot play this video. <a href={src}>Download it</a>.
      </video>
      {/* pressing the picture fills the screen; the strip at the bottom is left to the player's own controls */}
      <button type="button" tabIndex={-1} onClick={openFull} aria-label="Watch the video full screen" className="absolute inset-x-0 bottom-16 top-0 flex cursor-pointer items-center justify-center">
        {paused && <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white ring-2 ring-white/70"><Play size={24} fill="currentColor" className="ml-0.5" /></span>}
      </button>
      {!paused && muted && (
        <button type="button" onClick={() => { if (ref.current) { wantsSound = true; ref.current.muted = false } }}
          className="absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/80">
          <VolumeX size={14} /> Tap for sound
        </button>
      )}
    </div>
  )
}

/** The cover of a card that has a video: the chosen picture (or the first frame) with a play mark. Fills a `relative` parent. */
export function MediaCover({ image, video, title, category, labelClass }: { image?: string | null; video?: string | null; title: string; category?: string; labelClass?: string }) {
  if (!video) return <TopicCover image={image ?? undefined} title={title} category={category} alt={title} labelClass={labelClass} />
  return (
    <>
      {image
        ? <TopicCover image={image} title={title} category={category} alt={title} labelClass={labelClass} />
        : <video src={withFrame(video)} muted playsInline preload="metadata" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full bg-black object-cover" />}
      <span aria-label="Has a video" className="pointer-events-none absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white ring-2 ring-white/70">
        <Play size={20} fill="currentColor" className="ml-0.5" />
      </span>
    </>
  )
}

export function VideoDialog({ src, poster, title, onClose }: { src: string; poster?: string | null; title: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[70] !mt-0 flex items-center justify-center bg-black/85 p-3" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="w-full max-w-4xl" onClick={e => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between gap-3 text-white">
          <p className="truncate text-sm font-semibold">{title}</p>
          <button type="button" onClick={onClose} aria-label="Close the video" className="rounded-full bg-white/15 p-2 hover:bg-white/30"><X size={16} /></button>
        </div>
        <VideoPlayer src={src} poster={poster} autoPlay className="max-h-[80vh] rounded-xl" />
      </div>
    </div>
  )
}

export function UploadProgress({ percent }: { percent: number | null }) {
  if (percent === null) return null
  return (
    <div className="mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Upload progress">
      <div className="h-2 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${percent}%` }} /></div>
      <p className="mt-1 text-xs text-ink-500">{percent < 100 ? `Uploading… ${percent}%` : 'Uploaded. Saving…'}</p>
    </div>
  )
}

/**
 * Choose, preview, replace or take off one video.
 * `existing` is the saved one; `file` a newly chosen one; `removed` says the saved one is to be taken off.
 */
export function VideoPicker({ existing, file, removed, onFile, onRemove, label = 'Add video' }: {
  existing?: string | null; file: File | null; removed?: boolean; onFile: (f: File) => void; onRemove: () => void; label?: string
}) {
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const shown = preview ?? (removed ? null : existing ?? null)
  // why the last chosen file was refused; it stays on screen until another file is accepted
  const [refused, setRefused] = useState<string | null>(null)

  return (
    <div className="space-y-2">
      {shown && <VideoPlayer src={shown} className="max-h-60 rounded-lg" />}
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-ink-600 hover:text-primary-700">
          <Film size={16} /> {shown ? 'Replace video' : label}
          <input type="file" accept={VIDEO_ACCEPT} className="sr-only" onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const problem = videoProblem(f)
            setRefused(problem)
            if (problem) toast.error(problem, { duration: 7000 })
            else onFile(f)
          }} />
        </label>
        {shown && <button type="button" onClick={onRemove} className="text-xs font-semibold text-red-600 hover:underline">Remove video</button>}
        <span className="text-xs text-ink-400">MP4 or WebM, up to {VIDEO_MAX_MB} MB</span>
      </div>
      {refused && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
          <AlertTriangle size={15} className="mt-px shrink-0" /> {refused}
        </p>
      )}
    </div>
  )
}

/** For axios: report how much of an upload has gone, in percent. */
export const uploadPercent = (set: (n: number) => void) => (e: { loaded: number; total?: number }) => {
  if (e.total) set(Math.min(100, Math.round((e.loaded / e.total) * 100)))
}
