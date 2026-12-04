import { useEffect, useMemo } from 'react'
import { Film, Play, X } from 'lucide-react'
import toast from 'react-hot-toast'
import TopicCover from '@/components/ui/TopicCover'
import { cn } from '@/utils'

/** The same limit the server applies to one video (VIDEO_MAX_MB). */
export const VIDEO_MAX_MB = 20
export const VIDEO_ACCEPT = 'video/mp4,video/webm,.mp4,.webm'

/** Why this file cannot be uploaded, or null when it can. The server checks again, including what is inside the file. */
export function videoProblem(file: File): string | null {
  if (!/\.(mp4|webm)$/i.test(file.name)) return 'Only MP4 or WebM videos can be uploaded.'
  if (file.size > VIDEO_MAX_MB * 1024 * 1024) return `That video is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${VIDEO_MAX_MB} MB.`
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
            if (problem) toast.error(problem)
            else onFile(f)
          }} />
        </label>
        {shown && <button type="button" onClick={onRemove} className="text-xs font-semibold text-red-600 hover:underline">Remove video</button>}
        <span className="text-xs text-ink-400">MP4 or WebM, up to {VIDEO_MAX_MB} MB</span>
      </div>
    </div>
  )
}

/** For axios: report how much of an upload has gone, in percent. */
export const uploadPercent = (set: (n: number) => void) => (e: { loaded: number; total?: number }) => {
  if (e.total) set(Math.min(100, Math.round((e.loaded / e.total) * 100)))
}
