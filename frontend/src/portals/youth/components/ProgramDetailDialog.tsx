import { countOf } from '@/utils/plural'
import { VideoPlayer } from '@/components/ui/Video'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, CalendarDays, Mail, MapPin, Phone, UserRound, Users, X } from 'lucide-react'
import apiClient from '@/api/client'
import MapLink from '@/components/ui/MapLink'
import TopicCover from '@/components/ui/TopicCover'
import GalleryViewer from '@/components/ui/GalleryViewer'
import { Spinner } from '@/components/ui/Spinner'
import { cn, formatDate, getStatusColor } from '@/utils'

interface ProgramDetail {
  id: number
  title: string
  category: string
  category_display?: string
  categories?: { key: string; label: string }[]
  status: string
  status_display?: string
  submitter_type_display?: string
  organization_name?: string | null
  barangay?: string
  location?: string
  description?: string
  objectives?: string
  target_beneficiaries?: string
  total_participants?: number
  start_date?: string
  end_date?: string
  thumbnail_url?: string | null
  photos?: { id: number; url: string }[]
  video_url?: string | null
  contact_person?: string
  contact_email?: string
  contact_phone?: string
}

const words = (html?: string) => (html ?? '').replace(/<\/(p|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim()

function Section({ title, text }: { title: string; text?: string }) {
  const body = words(text)
  if (!body) return null
  return (
    <section className="mt-5">
      <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-primary-600">{title}</h3>
      <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink-700 [overflow-wrap:anywhere]">{body}</p>
    </section>
  )
}

/** Everything published about one program, opened by pressing its card. */
export default function ProgramDetailDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  const { data: p, isLoading, isError } = useQuery<ProgramDetail>({
    queryKey: ['program', id],
    queryFn: () => apiClient.get(`/programs/${id}/`).then(r => r.data),
  })

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.() }
  }, [])

  const dates = p?.start_date ? `${formatDate(p.start_date)}${p.end_date && p.end_date !== p.start_date ? ` – ${formatDate(p.end_date)}` : ''}` : ''
  const place = [p?.location, p?.barangay].filter(Boolean).join(', ')
  const hasContact = !!(p?.contact_person || p?.contact_email || p?.contact_phone)
  // the Primary Cover Photo first, then the Additional Photos in the order set by LYDO
  const gallery = p?.photos ?? []
  const everyPhoto = [...(p?.thumbnail_url ? [{ id: -1, url: p.thumbnail_url }] : []), ...gallery]

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-primary-950/70 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={p?.title ?? 'Program details'} onMouseDown={e => e.stopPropagation()}
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close"
          className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-ink-700 shadow-md hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
          <X size={18} />
        </button>
        {isLoading ? (
          <div className="flex h-56 items-center justify-center"><Spinner /></div>
        ) : isError || !p ? (
          <div className="px-6 py-16 text-center">
            <p className="font-semibold text-ink-900">This program is not available.</p>
            <p className="mt-1 text-sm text-ink-500">It may have been removed or unpublished.</p>
          </div>
        ) : (
          <div className="overflow-y-auto overscroll-contain">
            {p.video_url ? (
              <VideoPlayer src={p.video_url} poster={p.thumbnail_url} className="aspect-video max-h-[50vh]" />
            ) : (
              <div className="relative aspect-video w-full overflow-hidden bg-primary-900">
                <TopicCover image={p.thumbnail_url ?? undefined} title={p.title} category={p.category} alt={p.title} labelClass="left-3 bottom-3" />
                {p.thumbnail_url && everyPhoto.length > 1 && (
                  <button type="button" onClick={() => setViewing(0)} aria-label="View the photos larger" className="absolute inset-0 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white" />
                )}
              </div>
            )}
            <div className="px-5 py-5 sm:px-7 sm:py-6">
              <div className="flex flex-wrap gap-1.5">
                {p.categories?.length ? p.categories.map(c => <span key={c.key} className="badge-blue">{c.label}</span>) : <span className="badge-blue">{p.category_display ?? p.category}</span>}
                <span className={cn('badge', getStatusColor(p.status))}>{p.status_display ?? p.status}</span>
                {p.submitter_type_display && <span className="badge-gray">{p.submitter_type_display}</span>}
              </div>
              <h2 className="mt-3 font-display text-2xl font-extrabold leading-tight text-ink-900">{p.title}</h2>
              <ul className="mt-4 grid gap-2.5 rounded-2xl bg-paper-100 p-4 text-sm text-ink-700 sm:grid-cols-2 empty:hidden">
                {dates && <li className="flex items-start gap-2"><CalendarDays size={16} className="mt-0.5 shrink-0 text-primary-600" /> {dates}</li>}
                {place && <li className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 shrink-0 text-primary-600" /> <MapLink place={place} className="text-primary-700" /></li>}
                {p.organization_name && <li className="flex items-start gap-2"><Building2 size={16} className="mt-0.5 shrink-0 text-primary-600" /> {p.organization_name}</li>}
                {!!p.total_participants && <li className="flex items-start gap-2"><Users size={16} className="mt-0.5 shrink-0 text-primary-600" /> {countOf(p.total_participants, 'participant')}</li>}
              </ul>
              {gallery.length > 0 && (
                <section className="mt-5" aria-label="Photos">
                  <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-primary-600">Photos</h3>
                  <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {gallery.map((ph, n) => (
                      <li key={ph.id}>
                        <button type="button" onClick={() => setViewing((p.thumbnail_url ? 1 : 0) + n)} aria-label={`View photo ${n + 1} larger`}
                          className="block aspect-square w-full cursor-zoom-in overflow-hidden rounded-xl border border-ink-100 bg-ink-50">
                          <img src={ph.url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 hover:scale-105" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <Section title="About" text={p.description} />
              <Section title="Objectives" text={p.objectives} />
              <Section title="Who it is for" text={p.target_beneficiaries} />
              {!words(p.description) && !words(p.objectives) && <p className="mt-5 text-sm text-ink-500">No description has been added for this program yet.</p>}
              {hasContact && (
                <section className="mt-5 rounded-2xl border border-primary-100 bg-primary-50 p-4 text-sm text-ink-700">
                  <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Contact</h3>
                  {p.contact_person && <p className="mt-2 flex items-center gap-2"><UserRound size={15} /> {p.contact_person}</p>}
                  {p.contact_email && <a href={`mailto:${p.contact_email}`} className="mt-1.5 flex items-center gap-2 font-semibold text-primary-700 hover:underline"><Mail size={15} /> {p.contact_email}</a>}
                  {p.contact_phone && <a href={`tel:${p.contact_phone}`} className="mt-1.5 flex items-center gap-2 font-semibold text-primary-700 hover:underline"><Phone size={15} /> {p.contact_phone}</a>}
                </section>
              )}
            </div>
          </div>
        )}
      </div>
      {viewing !== null && everyPhoto.length > 0 && <GalleryViewer photos={everyPhoto} start={Math.min(viewing, everyPhoto.length - 1)} onClose={() => setViewing(null)} layer={90} />}
    </div>,
    document.body,
  )
}
