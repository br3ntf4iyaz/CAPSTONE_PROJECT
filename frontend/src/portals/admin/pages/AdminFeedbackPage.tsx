import { plural } from '@/utils/plural'
import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, MessageSquare, Star, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDateTime } from '@/utils'

interface Feedback {
  id: number
  event: number | null
  event_title: string
  sender_name: string
  sender_type: string
  sender_barangay: string
  rating: number
  comment: string
  submitted_at: string
}

interface Summary {
  total: number
  average: number | null
  by_rating: Record<string, number>
  events: { id: number; title: string; count: number }[]
  general: number
}

const SENDER_TYPES: Record<string, string> = { sk: 'SK official', youth_org_leader: 'Youth organization leader', general_youth: 'General youth' }
const RATING_LABELS: Record<number, string> = { 1: 'Poor', 2: 'Fair', 3: 'Good', 4: 'Very Good', 5: 'Excellent' }

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(n => <Star key={n} size={15} aria-hidden className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-ink-200'} />)}
    </span>
  )
}

function FeedbackCard({ f, highlighted, onDelete }: { f: Feedback; highlighted?: boolean; onDelete: (f: Feedback) => void }) {
  return (
    <article className={cn('rounded-2xl border bg-white p-5 shadow-sm', highlighted ? 'border-primary-400 ring-2 ring-primary-200' : 'border-ink-100')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={f.rating} />
        <span className="text-xs font-bold text-ink-600">{RATING_LABELS[f.rating]}</span>
        <span className="ml-auto text-xs text-ink-400">{formatDateTime(f.submitted_at)}</span>
      </div>
      <p className={cn('mt-3 whitespace-pre-wrap break-words text-sm', f.comment ? 'text-ink-800' : 'italic text-ink-400')}>{f.comment || 'No written message.'}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-500">
        <span className="font-semibold text-ink-700">{f.sender_name || 'A member'}</span>
        {SENDER_TYPES[f.sender_type] && <span>· {SENDER_TYPES[f.sender_type]}</span>}
        {f.sender_barangay && <span>· {f.sender_barangay}</span>}
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-primary-50 px-2.5 py-0.5 font-semibold text-primary-700">
          <CalendarDays size={12} /> {f.event_title || 'General (for LYDO)'}
        </span>
      </div>
      <div className="mt-3 flex justify-end border-t border-ink-100 pt-3">
        <button type="button" onClick={() => onDelete(f)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:border-red-400 hover:bg-red-50"><Trash2 size={13} /> Delete</button>
      </div>
    </article>
  )
}

/** What youth sent from Participate > Feedback. LYDO reads it here; each new one also arrives as a notification. */
export default function AdminFeedbackPage() {
  const [params, setParams] = useSearchParams()
  const linked = Number(params.get('feedback')) || null
  const [rating, setRating] = useState('')
  const [event, setEvent] = useState('')
  const [page, setPage] = useState(1)
  const top = useRef<HTMLDivElement>(null)

  const summary = useQuery<Summary>({ queryKey: ['admin-feedback-summary'], queryFn: () => apiClient.get('/events/feedback/summary/').then(r => r.data), refetchInterval: 15_000 })
  const list = useQuery({
    queryKey: ['admin-feedback', rating, event, page],
    queryFn: () => fetchPage<Feedback>('/events/feedback/', page, { ...(rating && { rating }), ...(event && { event }) }),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })
  // the message a notification points to may be on another page, so it is asked for by itself
  const one = useQuery<Feedback>({ queryKey: ['admin-feedback-one', linked], enabled: !!linked, retry: false, queryFn: () => apiClient.get(`/events/feedback/${linked}/`).then(r => r.data) })

  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])
  useEffect(() => { if (linked) top.current?.scrollIntoView({ block: 'nearest' }) }, [linked, one.data])

  const qc = useQueryClient()
  const remove = (f: Feedback) => confirmDialog({
    title: 'Delete this feedback?',
    description: `The ${f.rating}-star feedback of ${f.sender_name || 'this member'} will be deleted for good, also from their own submissions. This cannot be undone. The deletion is written in the audit log.`,
    confirmLabel: 'Delete Feedback', cancelLabel: 'Cancel', tone: 'danger', icon: 'trash', busyLabel: 'Deleting…',
    onConfirm: async () => {
      try { await apiClient.delete(`/events/feedback/${f.id}/`) } catch { throw new Error('It could not be deleted. Please try again.') }
      if (f.id === linked) setParams({}, { replace: true })
      await Promise.all(['admin-feedback', 'admin-feedback-summary'].map(key => qc.invalidateQueries({ queryKey: [key] })))
      toast.success('Feedback deleted')
    },
  })

  const s = summary.data
  const rows = (list.data?.results ?? []).filter(f => f.id !== linked)
  const filtering = !!(rating || event)
  const pick = (r: string) => { setRating(r); setPage(1) }

  return (
    <div className="space-y-5" ref={top}>
      <AdminHero eyebrow="To review" title="Youth Feedback" description="Ratings and messages that youth sent to the LYDO from Participate > Feedback." icon={MessageSquare} />

      {s && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
            <p className="font-display text-2xl font-extrabold text-ink-900">{s.total.toLocaleString()}</p>
            <p className="text-xs font-semibold text-ink-500">{plural(s.total, 'Message received', 'Messages received')}</p>
          </div>
          <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
            <p className="flex items-center gap-1.5 font-display text-2xl font-extrabold text-ink-900">{s.average ?? '—'} <Star size={18} aria-hidden className="fill-amber-400 text-amber-400" /></p>
            <p className="text-xs font-semibold text-ink-500">Average rating</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {['', '5', '4', '3', '2', '1'].map(r => (
          <button key={r} type="button" onClick={() => pick(r)} aria-pressed={rating === r}
            className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors', rating === r ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}>
            {r ? `${r} ★` : 'All'}{s && ` (${r ? s.by_rating[r] : s.total})`}
          </button>
        ))}
        <select aria-label="About" className="input w-full sm:ml-auto sm:w-72" value={event} onChange={e => { setEvent(e.target.value); setPage(1) }}>
          <option value="">About: everything</option>
          <option value="general">General (for LYDO){s ? ` (${s.general})` : ''}</option>
          {s?.events.map(e => <option key={e.id} value={e.id}>{e.title} ({e.count})</option>)}
        </select>
      </div>

      {linked && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-700">From your notification</p>
            <button type="button" onClick={() => setParams({}, { replace: true })} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"><X size={13} /> Close</button>
          </div>
          {one.data && <FeedbackCard f={one.data} highlighted onDelete={remove} />}
          {one.isError && <p className="text-sm text-ink-500">This feedback is no longer available.</p>}
        </section>
      )}

      {list.isLoading ? <PageSpinner />
        : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : (list.data?.count ?? 0) === 0 ? (
          <EmptyState icon={MessageSquare} title={filtering ? 'No feedback matches this filter' : 'No feedback yet'}
            description={filtering ? 'Choose another rating or topic.' : 'When a youth sends feedback, it shows up here and you get a notification.'} className="py-12" />
        ) : (
          <div className="zebra-list space-y-3">
            {rows.map(f => <FeedbackCard key={f.id} f={f} onDelete={remove} />)}
          </div>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}
