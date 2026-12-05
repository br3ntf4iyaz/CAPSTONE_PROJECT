import { countOf } from '@/utils/plural'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { MessageSquare, Star, Send, CheckCircle2, Clock, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface FeedbackEntry {
  id: number
  event: number | null
  rating: number
  comment: string
  submitted_at: string
}

interface Event {
  id: number
  title: string
}

function StarRating({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hovered, setHovered] = useState(0)
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          onMouseEnter={() => setHovered(n)}
          onMouseLeave={() => setHovered(0)}
          className="transition-transform hover:scale-110 focus:outline-none"
        >
          <Star
            size={28}
            className={cn(
              'transition-colors',
              (hovered || value) >= n ? 'fill-amber-400 text-amber-400' : 'text-ink-300'
            )}
          />
        </button>
      ))}
    </div>
  )
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
}

export default function FeedbackPage() {
  const qc = useQueryClient()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [eventId, setEventId] = useState<number | null>(null)
  const [submitted, setSubmitted] = useState(false)

  const { data: myFeedback = [], isLoading, isError, refetch } = useQuery<FeedbackEntry[]>({
    queryKey: ['my-feedback'],
    queryFn: () => apiClient.get('/events/feedback/').then(r => {
      const d = r.data
      return Array.isArray(d) ? d : (d.results ?? [])
    }),
  })

  const { data: events = [] } = useQuery<Event[]>({
    queryKey: ['youth-events-brief'],
    queryFn: () => apiClient.get('/events/', { params: { page_size: 200 } }).then(r => {
      const d = r.data
      return Array.isArray(d) ? d : (d.results ?? [])
    }).catch(() => []),
  })

  const submitMutation = useMutation({
    mutationFn: () => apiClient.post('/events/feedback/', {
      rating,
      comment: comment.trim(),
      ...(eventId ? { event: eventId } : {}),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-feedback'] })
      setRating(0)
      setComment('')
      setEventId(null)
      setSubmitted(true)
      setTimeout(() => setSubmitted(false), 4000)
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.comment?.[0]
        ?? err?.response?.data?.rating?.[0]
        ?? err?.response?.data?.detail
        ?? 'Could not submit feedback.'
      toast.error(msg)
    },
  })

  const remove = (id: number) => confirmDialog({
    title: 'Delete this feedback?',
    description: 'It will be deleted for good, from your submissions and from the LYDO’s records. This cannot be undone.',
    confirmLabel: 'Delete Feedback', cancelLabel: 'Cancel', tone: 'danger', icon: 'trash', busyLabel: 'Deleting…',
    onConfirm: async () => {
      try { await apiClient.delete(`/events/feedback/${id}/`) } catch { throw new Error('It could not be deleted. Please try again.') }
      await qc.invalidateQueries({ queryKey: ['my-feedback'] })
      toast.success('Feedback deleted')
    },
  })

  const canSubmit = rating > 0 && comment.trim().length >= 5

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Participate" title="Feedback" description="This feedback goes to the LYDO. Help the office improve its programs, events and services." icon={MessageSquare}>
        <HeroPill><Send size={15} className="text-accent-300" /> {myFeedback.length === 0 ? 'Be the first to share' : `${myFeedback.length} shared by you`}</HeroPill>
      </PageHero>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="space-y-6">
      {/* Submit form */}
      <div className="card p-6 space-y-5 border-t-4 border-t-amber-400">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100"><MessageSquare size={18} /></span>
          <h2 className="font-display font-bold text-ink-900 text-lg">Share your feedback with the LYDO</h2>
        </div>
        <p className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm text-primary-900">
          <strong>Your message is for the LYDO</strong> (Local Youth Development Office). To send feedback about SK officials or youth organizations, use the{' '}
          <Link to="/sk-feedback?tab=send" className="font-semibold underline">Feedback Inbox</Link>.
        </p>

        {/* Optional event selector */}
        {events.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-ink-700">
              Related event <span className="text-ink-400 font-normal">(optional)</span>
            </label>
            <select
              value={eventId ?? ''}
              onChange={e => setEventId(e.target.value ? Number(e.target.value) : null)}
              className="input"
            >
              <option value="">General feedback for the LYDO</option>
              {events.map(ev => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          </div>
        )}

        {/* Star rating */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-ink-700">Your rating</label>
          <div className="flex items-center gap-3">
            <StarRating value={rating} onChange={setRating} />
            {rating > 0 && (
              <span className="text-sm font-semibold text-amber-600">{RATING_LABELS[rating]}</span>
            )}
          </div>
        </div>

        {/* Comment */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-ink-700">Your message</label>
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value)}
            placeholder="Tell the LYDO what you think: what worked well, what could be improved…"
            rows={4}
            className="input resize-none"
          />
          <p className="text-xs text-ink-400 text-right">{countOf(comment.length, 'char')}</p>
        </div>

        {submitted ? (
          <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm font-semibold">
            <CheckCircle2 size={16} /> Thank you! Your feedback was submitted.
          </div>
        ) : (
          <button
            type="button"
            disabled={!canSubmit || submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
            className="btn-primary w-full sm:w-auto"
          >
            <Send size={15} />
            {submitMutation.isPending ? 'Submitting…' : 'Submit Feedback'}
          </button>
        )}
      </div>

      {/* Past submissions */}
      {myFeedback.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold text-ink-900">Your past submissions</h2>
          {myFeedback.map(fb => (
            <div key={fb.id} className="card p-4 space-y-2 border-l-4 border-l-amber-300">
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-0.5">
                  {[1,2,3,4,5].map(n => (
                    <Star
                      key={n}
                      size={14}
                      className={cn(
                        fb.rating >= n ? 'fill-amber-400 text-amber-400' : 'text-ink-200'
                      )}
                    />
                  ))}
                  <span className="ml-2 text-xs font-semibold text-ink-600">{RATING_LABELS[fb.rating]}</span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-ink-400">
                  <Clock size={11} />
                  {new Date(fb.submitted_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              </div>
              <p className="break-words text-sm text-ink-700 leading-relaxed">{fb.comment}</p>
              <div className="flex justify-end">
                <button type="button" onClick={() => remove(fb.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:border-red-400 hover:bg-red-50"><Trash2 size={13} /> Delete</button>
              </div>
            </div>
          ))}
        </section>
      )}
      </div>

      {/* A short guide, so the message is useful to the team that reads it */}
      <aside className="card space-y-3 border-t-4 border-t-primary-400 bg-primary-50/40 p-6">
        <h2 className="font-display text-base font-bold text-primary-900">A useful message</h2>
        <ul className="space-y-2.5 text-sm text-ink-700">
          {['Say which LYDO program, event or service it is about.', 'Tell us what worked well.', 'Tell us what could be better, and how.'].map(t => (
            <li key={t} className="flex items-start gap-2">
              <CheckCircle2 size={15} className="mt-0.5 flex-shrink-0 text-emerald-600" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-primary-100 pt-3 text-xs text-ink-500">Your feedback goes to the LYDO team. Please do not put passwords or private numbers in the message.</p>
      </aside>
      </div>
    </div>
  )
}
