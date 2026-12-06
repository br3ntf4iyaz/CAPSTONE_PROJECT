import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Crop, GripVertical, ImagePlus, Info, RefreshCw, Star, Trash2, UploadCloud } from 'lucide-react'
import PhotoCropper, { MAX_UPLOAD_BYTES, type PhotoCrop } from '@/components/ui/PhotoCropper'
import { cn } from '@/utils'
import { MAX_ADDITIONAL, type DraftPhoto, type PhotoDraft } from './jobPhotos'

const ACCEPT = 'image/jpeg,image/png,image/webp'
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_CHOSEN_BYTES = 20 * 1024 * 1024   // a big original is fine to crop; what is saved must be 5 MB or less

type Job =
  | { kind: 'cover'; file: File }
  | { kind: 'extra'; file: File; rest: File[] }
  | { kind: 'replace'; file: File; key: string }

/** The words for a job listing; a program gives its own. */
const JOB_WORDS = {
  tip: 'Adding a cover photo or official job poster can make this opportunity more informative and engaging for youth applicants. Photos are optional: the listing can be saved and published without them.',
  coverHint: 'Shown first, in 16:9. Best: the official job poster or a workplace photo.',
  extraHint: 'Logos, posters, workplace or office photos. Drag to reorder.',
}

let counter = 0
const fresh = (blob: Blob, name: string, source: File, id?: number): DraftPhoto => ({ key: `n${++counter}`, id, url: URL.createObjectURL(blob), blob, name, source })

/**
 * The photos part of the Add and Edit forms (jobs, programs): one Primary Cover Photo (16:9) and Additional Photos.
 * Nothing is sent until the form is saved. The words that guide the person are given by the form.
 */
export default function PhotoManager({ draft, onChange, disabled, tip = JOB_WORDS.tip, coverHint = JOB_WORDS.coverHint, extraHint = JOB_WORDS.extraHint }: {
  draft: PhotoDraft; onChange: (d: PhotoDraft) => void; disabled?: boolean
  tip?: string; coverHint?: string; extraHint?: string
}) {
  const [job, setJob] = useState<Job | null>(null)
  const [over, setOver] = useState<'cover' | 'extra' | null>(null)
  const [problem, setProblem] = useState('')
  const [moving, setMoving] = useState<string | null>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const extraInput = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  const replacing = useRef<string | null>(null)
  const latest = useRef(draft)
  latest.current = draft
  const made = useRef<string[]>([])   // the preview addresses made here, let go of when the form closes

  useEffect(() => () => { made.current.forEach(u => URL.revokeObjectURL(u)) }, [])

  /** Only JPG, PNG and WebP that can really be opened as a picture. */
  const accept = (files: File[]): File[] => {
    const good: File[] = []
    const notes: string[] = []
    for (const f of files) {
      if (!TYPES.includes(f.type)) notes.push(`"${f.name}" is not a JPG, PNG or WebP picture.`)
      else if (f.size > MAX_CHOSEN_BYTES) notes.push(`"${f.name}" is over 20 MB. Choose a smaller picture.`)
      else good.push(f)
    }
    setProblem(notes.join(' '))
    return good
  }

  const track = (p: DraftPhoto) => { made.current.push(p.url); return p }
  const release = (p: DraftPhoto | null | undefined) => { if (p?.blob) URL.revokeObjectURL(p.url) }

  // ── choosing files ───────────────────────────────────────────────────────
  const chooseCover = (files: File[]) => {
    const [file] = accept(files.slice(0, 1))
    if (file) setJob({ kind: 'cover', file })
  }
  const chooseExtra = (files: File[]) => {
    const room = MAX_ADDITIONAL - latest.current.extra.length
    if (room <= 0) { setProblem(`A job can have up to ${MAX_ADDITIONAL} additional photos.`); return }
    const good = accept(files)
    const take = good.slice(0, room)
    if (good.length > take.length) setProblem(`Only ${room} more ${room === 1 ? 'photo fits' : 'photos fit'}: a job can have up to ${MAX_ADDITIONAL} additional photos.`)
    if (take.length) setJob({ kind: 'extra', file: take[0], rest: take.slice(1) })
  }
  const chooseReplacement = (files: File[]) => {
    const [file] = accept(files.slice(0, 1))
    if (file && replacing.current) setJob({ kind: 'replace', file, key: replacing.current })
  }

  const dropHandlers = (target: 'cover' | 'extra') => ({
    onDragOver: (e: React.DragEvent) => { if (disabled || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setOver(target) },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      if (disabled || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      setOver(null)
      const files = Array.from(e.dataTransfer.files)
      if (target === 'cover') chooseCover(files); else chooseExtra(files)
    },
  })

  // ── what the cropper gives back ──────────────────────────────────────────
  const finish = (result: PhotoCrop | null) => {
    const current = job
    if (!current) return
    const d = latest.current
    if (current.kind === 'cover') {
      const blob = result?.blob ?? current.file
      const photo = track(fresh(blob, result?.name ?? current.file.name, current.file, d.cover?.id))   // keeps the place of the saved cover: it is replaced, not added
      release(d.cover)
      onChange({ ...d, cover: photo })
      setJob(null)
    } else if (current.kind === 'replace') {
      const old = d.cover?.key === current.key ? d.cover : d.extra.find(p => p.key === current.key)
      if (old) {
        const photo = track(fresh(result?.blob ?? current.file, result?.name ?? current.file.name, current.file, old.id))
        release(old)
        onChange(d.cover?.key === current.key ? { ...d, cover: photo } : { ...d, extra: d.extra.map(p => (p.key === current.key ? photo : p)) })
      }
      setJob(null)
    } else {
      const photo = track(fresh(result?.blob ?? current.file, result?.name ?? current.file.name, current.file))
      onChange({ ...d, extra: [...d.extra, photo] })
      const [next, ...rest] = current.rest
      setJob(next ? { kind: 'extra', file: next, rest } : null)
    }
  }

  // ── changes to what is already there ────────────────────────────────────
  const removeCover = () => { release(draft.cover); onChange({ ...draft, cover: null }) }
  const removeExtra = (key: string) => { release(draft.extra.find(p => p.key === key)); onChange({ ...draft, extra: draft.extra.filter(p => p.key !== key) }) }
  const makeCover = (key: string) => {
    // chosen on purpose: the former cover takes its place among the additional photos, nothing is lost
    const i = draft.extra.findIndex(p => p.key === key)
    if (i < 0) return
    const extra = [...draft.extra]
    if (draft.cover) extra[i] = draft.cover; else extra.splice(i, 1)
    onChange({ cover: draft.extra[i], extra })
  }
  const shift = (key: string, by: number) => {
    const i = draft.extra.findIndex(p => p.key === key)
    const j = i + by
    if (i < 0 || j < 0 || j >= draft.extra.length) return
    const extra = [...draft.extra]
    ;[extra[i], extra[j]] = [extra[j], extra[i]]
    onChange({ ...draft, extra })
  }
  const dropOn = (targetKey: string) => {
    if (!moving || moving === targetKey) return
    const from = draft.extra.findIndex(p => p.key === moving)
    const to = draft.extra.findIndex(p => p.key === targetKey)
    if (from < 0 || to < 0) return
    const extra = [...draft.extra]
    const [taken] = extra.splice(from, 1)
    extra.splice(to, 0, taken)
    onChange({ ...draft, extra })
    setMoving(null)
  }
  const startReplace = (key: string) => { replacing.current = key; replaceInput.current?.click() }
  const cropAgain = (p: DraftPhoto, cover: boolean) => { if (p.source) setJob(cover ? { kind: 'cover', file: p.source } : { kind: 'replace', file: p.source, key: p.key }) }

  const btn = 'inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:border-primary-300 hover:text-primary-700 disabled:opacity-40'

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-lg bg-primary-50 px-3 py-2 text-xs leading-relaxed text-primary-900">
        <Info size={14} className="mt-0.5 shrink-0" />
        {tip}
      </p>

      {/* ── Primary Cover Photo ── */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold text-gray-800">Primary Cover Photo</h4>
          <span className="text-[11px] text-gray-500">{coverHint}</span>
        </div>
        {draft.cover ? (
          <div className="max-w-md overflow-hidden rounded-xl border border-gray-200">
            <div className="relative aspect-video bg-gray-100">
              <img src={draft.cover.url} alt="Primary cover photo" className="h-full w-full object-cover" />
              {draft.cover.blob && <span className="absolute left-2 top-2 rounded-full bg-primary-600 px-2 py-0.5 text-[10px] font-bold text-white">New · saved with the listing</span>}
            </div>
            <div className="flex flex-wrap gap-1.5 bg-gray-50 px-2.5 py-2">
              <button type="button" disabled={disabled} onClick={() => coverInput.current?.click()} className={btn}><RefreshCw size={11} /> Replace</button>
              {draft.cover.source && <button type="button" disabled={disabled} onClick={() => cropAgain(draft.cover!, true)} className={btn}><Crop size={11} /> Crop again</button>}
              <button type="button" disabled={disabled} onClick={removeCover} className={cn(btn, 'text-red-600 hover:border-red-300 hover:text-red-700')}><Trash2 size={11} /> Remove</button>
            </div>
          </div>
        ) : (
          <div
            {...dropHandlers('cover')}
            className={cn('flex aspect-[16/6] min-h-[110px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 text-center transition-colors',
              over === 'cover' ? 'border-primary-500 bg-primary-50' : 'border-gray-300 bg-gray-50')}
          >
            <UploadCloud size={22} className={over === 'cover' ? 'text-primary-600' : 'text-gray-400'} />
            <p className="text-xs text-gray-600">{over === 'cover' ? 'Drop the picture here' : 'Drag and drop a cover photo here'}</p>
            <button type="button" disabled={disabled} onClick={() => coverInput.current?.click()} className={btn}><ImagePlus size={12} /> Browse Files</button>
            <p className="text-[10px] text-gray-400">JPG, PNG or WebP · up to 5 MB after cropping</p>
          </div>
        )}
      </div>

      {/* ── Additional Photos ── */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold text-gray-800">Additional Photos <span className="font-normal text-gray-500">({draft.extra.length} of {MAX_ADDITIONAL})</span></h4>
          <span className="text-[11px] text-gray-500">{extraHint}</span>
        </div>
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {draft.extra.map((p, i) => (
            <li
              key={p.key}
              draggable={!disabled}
              onDragStart={e => { setMoving(p.key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.key) }}
              onDragEnd={() => setMoving(null)}
              onDragOver={e => { if (moving) e.preventDefault() }}
              onDrop={e => { if (moving) { e.preventDefault(); dropOn(p.key) } }}
              className={cn('overflow-hidden rounded-xl border bg-white', moving === p.key ? 'border-primary-400 opacity-50' : 'border-gray-200')}
            >
              <div className="relative aspect-[4/3] bg-gray-100">
                <img src={p.url} alt={`Additional photo ${i + 1}`} className="h-full w-full object-contain" draggable={false} />
                <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-gray-600"><GripVertical size={10} /> {i + 1}</span>
                {p.blob && <span className="absolute right-1.5 top-1.5 rounded-full bg-primary-600 px-1.5 py-0.5 text-[10px] font-bold text-white">New</span>}
              </div>
              <div className="flex flex-wrap gap-1 border-t border-gray-100 p-1.5">
                <button type="button" disabled={disabled || i === 0} onClick={() => shift(p.key, -1)} aria-label="Move earlier" title="Move earlier" className={btn}><ArrowLeft size={11} /></button>
                <button type="button" disabled={disabled || i === draft.extra.length - 1} onClick={() => shift(p.key, 1)} aria-label="Move later" title="Move later" className={btn}><ArrowRight size={11} /></button>
                <button type="button" disabled={disabled} onClick={() => startReplace(p.key)} title="Replace this photo" className={btn}><RefreshCw size={11} /></button>
                {p.source && <button type="button" disabled={disabled} onClick={() => cropAgain(p, false)} title="Crop again" className={btn}><Crop size={11} /></button>}
                <button type="button" disabled={disabled} onClick={() => makeCover(p.key)} title="Make this the Primary Cover Photo" className={btn}><Star size={11} /> Cover</button>
                <button type="button" disabled={disabled} onClick={() => removeExtra(p.key)} title="Remove" aria-label="Remove" className={cn(btn, 'text-red-600 hover:border-red-300 hover:text-red-700')}><Trash2 size={11} /></button>
              </div>
            </li>
          ))}
          {draft.extra.length < MAX_ADDITIONAL && (
            <li
              {...dropHandlers('extra')}
              className={cn('flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-2 text-center transition-colors',
                over === 'extra' ? 'border-primary-500 bg-primary-50' : 'border-gray-300 bg-gray-50')}
            >
              <UploadCloud size={18} className={over === 'extra' ? 'text-primary-600' : 'text-gray-400'} />
              <p className="text-[11px] text-gray-600">{over === 'extra' ? 'Drop here' : 'Drag and drop photos'}</p>
              <button type="button" disabled={disabled} onClick={() => extraInput.current?.click()} className={btn}><ImagePlus size={12} /> Browse Files</button>
            </li>
          )}
        </ul>
      </div>

      {problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{problem}</p>}

      <input ref={coverInput} type="file" accept={ACCEPT} hidden onChange={e => { chooseCover(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      <input ref={extraInput} type="file" accept={ACCEPT} multiple hidden onChange={e => { chooseExtra(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      <input ref={replaceInput} type="file" accept={ACCEPT} hidden onChange={e => { chooseReplacement(Array.from(e.target.files ?? [])); e.target.value = '' }} />

      {job && (
        <PhotoCropper
          key={`${job.kind}-${job.file.name}-${job.file.size}-${job.kind === 'extra' ? job.rest.length : ''}`}
          file={job.file}
          title={job.kind === 'cover' ? 'Crop the Primary Cover Photo (16:9)' : job.kind === 'replace' ? 'Crop the photo' : `Crop the photo${job.rest.length ? ` (${job.rest.length} more after this)` : ''}`}
          fixedRatio={job.kind === 'cover' || (job.kind === 'replace' && latest.current.cover?.key === job.key) ? 16 / 9 : undefined}
          onConfirm={finish}
          onCancel={() => setJob(null)}
          onUseOriginal={job.kind !== 'cover' && job.file.size <= MAX_UPLOAD_BYTES && !(job.kind === 'replace' && latest.current.cover?.key === job.key) ? () => finish(null) : undefined}
        />
      )}
    </div>
  )
}
