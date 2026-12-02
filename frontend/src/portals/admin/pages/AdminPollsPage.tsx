import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Lock, LockOpen, Plus, Vote, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDate } from '@/utils'

interface Poll {
  id: number
  question: string
  is_active: boolean
  created_at: string
  ends_at: string | null
  total_votes: number
  options: { id: number; text: string; vote_count: number }[]
}

/** The first readable message of a refused request. */
function reason(e: any, fallback: string) {
  const d = e?.response?.data
  if (!d || typeof d === 'string') return fallback
  const first = Object.values(d).flat(2)[0]
  return typeof first === 'string' ? first : fallback
}

function useRefreshPolls() {
  const qc = useQueryClient()
  return () => ['admin-polls', 'admin-poll', 'polls'].forEach(key => qc.invalidateQueries({ queryKey: [key] }))
}

function CreatePollDialog({ onClose, onMade }: { onClose: () => void; onMade: () => void }) {
  const [question, setQuestion] = useState('')
  const [choices, setChoices] = useState(['', ''])
  const [lastDay, setLastDay] = useState('')
  const refresh = useRefreshPolls()
  const filled = choices.map(c => c.trim()).filter(Boolean)
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  const make = useMutation({
    mutationFn: () => apiClient.post('/events/polls/', {
      question: question.trim(),
      choices: filled,
      ...(lastDay && { ends_at: new Date(`${lastDay}T23:59:59`).toISOString() }),   // open until the end of that day
    }),
    onSuccess: () => { refresh(); toast.success('Poll posted. Youth can vote on it now.'); onMade() },
    onError: e => toast.error(reason(e, 'Could not post the poll.')),
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-black/50 px-4 py-6">
      <form role="dialog" aria-modal="true" aria-labelledby="new-poll-title" className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
        onSubmit={e => { e.preventDefault(); if (!make.isPending) make.mutate() }}>
        <div className="flex items-center justify-between">
          <h2 id="new-poll-title" className="font-display text-lg font-bold text-ink-900">Create Poll</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><X size={18} /></button>
        </div>
        <div>
          <label className="label" htmlFor="poll-question">Question *</label>
          <textarea id="poll-question" autoFocus maxLength={500} className="input min-h-[72px] resize-none" value={question} onChange={e => setQuestion(e.target.value)} placeholder="e.g., Which day is best for the youth assembly?" />
        </div>
        <fieldset className="space-y-2">
          <legend className="label">Choices * (2 to 10)</legend>
          {choices.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input aria-label={`Choice ${i + 1}`} maxLength={200} className="input flex-1" value={c} placeholder={`Choice ${i + 1}`}
                onChange={e => setChoices(list => list.map((x, j) => (j === i ? e.target.value : x)))} />
              {choices.length > 2 && (
                <button type="button" aria-label={`Remove choice ${i + 1}`} onClick={() => setChoices(list => list.filter((_, j) => j !== i))} className="rounded-full p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600"><X size={15} /></button>
              )}
            </div>
          ))}
          {choices.length < 10 && (
            <button type="button" onClick={() => setChoices(list => [...list, ''])} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"><Plus size={13} /> Add choice</button>
          )}
        </fieldset>
        <div>
          <label className="label" htmlFor="poll-ends">Last day of voting (optional)</label>
          <input id="poll-ends" type="date" min={today} className="input" value={lastDay} onChange={e => setLastDay(e.target.value)} />
          <p className="mt-1 text-xs text-ink-500">Leave it empty to keep the poll open until you close it.</p>
        </div>
        <p className="text-xs text-ink-500">Check the wording. The choices cannot be changed after posting.</p>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={!question.trim() || filled.length < 2 || make.isPending} className="btn-primary btn-sm disabled:opacity-50">{make.isPending ? 'Posting…' : 'Post Poll'}</button>
        </div>
      </form>
    </div>
  )
}

function PollCard({ poll, highlighted }: { poll: Poll; highlighted?: boolean }) {
  const refresh = useRefreshPolls()
  const setActive = useMutation({
    mutationFn: (is_active: boolean) => apiClient.patch(`/events/polls/${poll.id}/`, { is_active }),
    onSuccess: (_r, is_active) => { refresh(); toast.success(is_active ? 'Poll reopened.' : 'Poll closed.') },
    onError: e => toast.error(reason(e, 'Could not change the poll.')),
  })
  const close = async () => {
    if (await confirmDialog({ title: 'Close this poll?', description: 'Youth will no longer see it or vote on it. The results stay here, and you can reopen it.', confirmLabel: 'Close poll', tone: 'primary' })) setActive.mutate(false)
  }
  const ended = !!poll.ends_at && new Date(poll.ends_at).getTime() <= Date.now()
  const open = poll.is_active && !ended
  const most = Math.max(...poll.options.map(o => o.vote_count), 0)
  return (
    <article className={cn('rounded-2xl border bg-white p-5 shadow-sm', highlighted ? 'border-primary-400 ring-2 ring-primary-200' : 'border-ink-100')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', open ? 'bg-emerald-100 text-emerald-700' : 'bg-ink-100 text-ink-600')}>
          {open ? 'Open' : ended ? 'Ended' : 'Closed'}
        </span>
        <span className="text-xs text-ink-500">{poll.total_votes.toLocaleString()} vote{poll.total_votes === 1 ? '' : 's'}</span>
        <span className="ml-auto text-xs text-ink-400">
          Posted {formatDate(poll.created_at)}{poll.ends_at && ` · ${ended ? 'ended' : 'ends'} ${formatDate(poll.ends_at)}`}
        </span>
      </div>
      <h3 className="mt-2 break-words font-display text-base font-bold text-ink-900">{poll.question}</h3>
      <ul className="mt-3 space-y-3">
        {poll.options.map(o => {
          const pct = poll.total_votes ? Math.round((o.vote_count / poll.total_votes) * 100) : 0
          const leading = most > 0 && o.vote_count === most
          return (
            <li key={o.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={cn('min-w-0 break-words', leading ? 'font-bold text-ink-900' : 'text-ink-700')}>{o.text}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink-500">{o.vote_count} · {pct}%</span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-ink-100">
                <div className={cn('h-full rounded-full transition-all duration-500', leading ? 'bg-primary-600' : 'bg-primary-300')} style={{ width: `${pct}%` }} />
              </div>
            </li>
          )
        })}
        {poll.options.length === 0 && <li className="text-sm italic text-ink-400">This poll has no choices.</li>}
      </ul>
      {!ended && (
        <div className="mt-4 flex justify-end border-t border-ink-100 pt-3">
          <button type="button" onClick={() => (poll.is_active ? close() : setActive.mutate(true))} disabled={setActive.isPending} className="btn-secondary btn-sm inline-flex items-center gap-1.5 disabled:opacity-50">
            {poll.is_active ? <><Lock size={13} /> Close poll</> : <><LockOpen size={13} /> Reopen</>}
          </button>
        </div>
      )}
    </article>
  )
}

/** The results of Participate > Polls. A new vote also arrives as a notification that opens its poll here. */
export default function AdminPollsPage() {
  const [params, setParams] = useSearchParams()
  const linked = Number(params.get('poll')) || null
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: ['admin-polls', page],
    queryFn: () => fetchPage<Poll>('/events/polls/', page),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })
  // the poll a notification points to may be on another page, so it is asked for by itself
  const one = useQuery<Poll>({ queryKey: ['admin-poll', linked], enabled: !!linked, retry: false, refetchInterval: 15_000, queryFn: () => apiClient.get(`/events/polls/${linked}/`).then(r => r.data) })

  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])
  useEffect(() => { if (linked) top.current?.scrollIntoView({ block: 'nearest' }) }, [linked, one.data?.id])

  const rows = (list.data?.results ?? []).filter(p => p.id !== linked)

  return (
    <div className="space-y-5" ref={top}>
      <AdminHero eyebrow="Programs and content" title="Polls" description="Post polls for Participate > Polls and see how youth voted. Results are totals only." icon={Vote}
        actions={<button type="button" onClick={() => setCreating(true)} className="btn-accent btn-sm"><Plus size={15} /> Create Poll</button>} />

      {linked && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-700">From your notification</p>
            <button type="button" onClick={() => setParams({}, { replace: true })} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"><X size={13} /> Close</button>
          </div>
          {one.data && <PollCard poll={one.data} highlighted />}
          {one.isError && <p className="text-sm text-ink-500">This poll is no longer available.</p>}
        </section>
      )}

      {list.isLoading ? <PageSpinner />
        : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : (list.data?.count ?? 0) === 0 ? <EmptyState icon={Vote} title="No polls yet" description="Use Create Poll to ask youth a question." className="py-12" />
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map(p => <PollCard key={p.id} poll={p} />)}
          </div>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
      {creating && <CreatePollDialog onClose={() => setCreating(false)} onMade={() => { setCreating(false); setPage(1) }} />}
    </div>
  )
}
