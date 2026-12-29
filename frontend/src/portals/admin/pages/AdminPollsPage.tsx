import AudiencePicker, { EVERYONE, type AudienceValue } from '../components/AudiencePicker'
import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Lock, LockOpen, Pencil, Plus, Trash2, Vote, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { confirmDeletion, confirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDate } from '@/utils'

export interface Poll {
  id: number
  question: string
  is_active: boolean
  created_at: string
  ends_at: string | null
  total_votes: number
  audience?: 'all' | 'barangay' | 'sk'
  audience_barangay?: string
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

/** The date of a moment on this computer, as a date input wants it. */
function dayOf(when: Date) {
  return `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`
}

interface Choice { id?: number; text: string; votes: number }
const blank = (): Choice => ({ text: '', votes: 0 })

/** The form for a new poll, or for changing a closed one when `poll` is given. */
export function PollDialog({ poll, onClose, onSaved, lockedBarangay }: { poll?: Poll; onClose: () => void; onSaved: () => void; lockedBarangay?: string }) {
  const [who, setWho] = useState<AudienceValue>(EVERYONE)
  const firstDay = poll?.ends_at ? dayOf(new Date(poll.ends_at)) : ''
  const [question, setQuestion] = useState(poll?.question ?? '')
  const [choices, setChoices] = useState<Choice[]>(() => poll ? poll.options.map(o => ({ id: o.id, text: o.text, votes: o.vote_count })) : [blank(), blank()])
  const [lastDay, setLastDay] = useState(firstDay)
  const refresh = useRefreshPolls()
  const filled = choices.filter(c => c.text.trim())
  const today = dayOf(new Date())
  // a choice that people voted for must keep a text; an empty one without votes is simply left out
  const emptied = choices.some(c => c.votes > 0 && !c.text.trim())
  const ends = lastDay ? new Date(`${lastDay}T23:59:59`).toISOString() : null   // open until the end of that day

  const save = useMutation({
    mutationFn: () => poll
      ? apiClient.patch(`/events/polls/${poll.id}/`, {
        question: question.trim(),
        edited_options: filled.map(c => ({ ...(c.id && { id: c.id }), text: c.text.trim() })),
        ...(lastDay !== firstDay && { ends_at: ends }),   // an unchanged date is left alone, even a past one
      })
      : apiClient.post('/events/polls/', { question: question.trim(), choices: filled.map(c => c.text.trim()), ...(ends && { ends_at: ends }), ...who }),
    onSuccess: () => { refresh(); toast.success(poll ? 'Changes saved. The poll is still closed.' : 'Poll posted. Youth can vote on it now.'); onSaved() },
    onError: e => toast.error(reason(e, poll ? 'Could not save the changes.' : 'Could not post the poll.')),
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-black/50 px-4 py-6">
      <form role="dialog" aria-modal="true" aria-labelledby="new-poll-title" className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
        onSubmit={e => { e.preventDefault(); if (!save.isPending) save.mutate() }}>
        <div className="flex items-center justify-between">
          <h2 id="new-poll-title" className="font-display text-lg font-bold text-ink-900">{poll ? 'Edit Poll' : 'Create Poll'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><X size={18} /></button>
        </div>
        <div>
          <label className="label" htmlFor="poll-question">Question *</label>
          <textarea id="poll-question" autoFocus maxLength={500} className="input min-h-[72px] resize-none" value={question} onChange={e => setQuestion(e.target.value)} placeholder="e.g., Which day is best for the youth assembly?" />
        </div>
        <fieldset className="space-y-2">
          <legend className="label">Choices * (2 to 10)</legend>
          {choices.map((c, i) => (
            <div key={c.id ?? `new-${i}`} className="flex items-center gap-2">
              <input aria-label={`Choice ${i + 1}`} maxLength={200} className="input min-w-0 flex-1" value={c.text} placeholder={`Choice ${i + 1}`}
                onChange={e => setChoices(list => list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              {c.votes > 0 ? (
                <span title="People voted for this choice, so it cannot be removed" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink-100 px-2 py-1 text-[11px] font-semibold text-ink-600"><Lock size={11} /> {c.votes} vote{c.votes === 1 ? '' : 's'}</span>
              ) : choices.length > 2 && (
                <button type="button" aria-label={`Remove choice ${i + 1}`} onClick={() => setChoices(list => list.filter((_, j) => j !== i))} className="rounded-full p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600"><X size={15} /></button>
              )}
            </div>
          ))}
          {choices.length < 10 && (
            <button type="button" onClick={() => setChoices(list => [...list, blank()])} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"><Plus size={13} /> Add choice</button>
          )}
        </fieldset>
        <div>
          <label className="label" htmlFor="poll-ends">Last day of voting (optional)</label>
          <input id="poll-ends" type="date" min={poll && lastDay === firstDay ? undefined : today} className="input" value={lastDay} onChange={e => setLastDay(e.target.value)} />
          <p className="mt-1 text-xs text-ink-500">Leave it empty to keep the poll open until you close it.</p>
        </div>
        {!poll && <AudiencePicker value={who} onChange={setWho} locked={lockedBarangay} />}
        {!poll ? null : poll.total_votes > 0 ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">People already voted. Fix wording or add choices, but do not change what a choice means. A choice with votes cannot be removed, and those who voted cannot vote again.</p>
        ) : (
          <p className="text-xs text-ink-500">After saving, press Reopen to show the poll to youth again.</p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={!question.trim() || filled.length < 2 || emptied || save.isPending} className="btn-primary btn-sm disabled:opacity-50">
            {save.isPending ? 'Saving…' : poll ? 'Save changes' : 'Post Poll'}
          </button>
        </div>
      </form>
    </div>
  )
}

export function PollCard({ poll, highlighted }: { poll: Poll; highlighted?: boolean }) {
  const refresh = useRefreshPolls()
  const [editing, setEditing] = useState(false)
  const setActive = useMutation({
    mutationFn: (is_active: boolean) => apiClient.patch(`/events/polls/${poll.id}/`, { is_active }),
    onSuccess: (_r, is_active) => { refresh(); toast.success(is_active ? 'Poll reopened.' : 'Poll closed.') },
    onError: e => toast.error(reason(e, 'Could not change the poll.')),
  })
  const close = async () => {
    if (await confirmDialog({ title: 'Close this poll?', description: 'Youth will no longer see it or vote on it. The results stay here. While it is closed you can edit it, then reopen it.', confirmLabel: 'Close poll', tone: 'primary' })) setActive.mutate(false)
  }
  const remove = useMutation({
    mutationFn: () => apiClient.delete(`/events/polls/${poll.id}/`),
    onSuccess: () => toast.success('Poll deleted.'),
    onError: (e: any) => toast.error(e?.response?.status === 404 ? 'Already deleted. The list has been refreshed.' : reason(e, 'Could not delete the poll. Please try again.')),
    onSettled: refresh,
  })
  const askDelete = async () => {
    const n = poll.total_votes
    const ok = await confirmDeletion({
      what: 'poll', name: poll.question,
      note: n > 0 ? `Its ${n} vote${n === 1 ? '' : 's'} and results will be removed too.` : 'Youth will no longer see it.',
    })
    if (ok) remove.mutate()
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
        {poll.audience && poll.audience !== 'all' && <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-semibold text-primary-700">{poll.audience === 'sk' ? 'SK officials only' : `Youth of ${poll.audience_barangay}`}</span>}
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
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 pt-3">
        <button type="button" onClick={askDelete} disabled={remove.isPending} aria-label={`Delete poll ${poll.question}`}
          className="btn-sm mr-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50">
          <Trash2 size={13} /> Delete
        </button>
        {poll.is_active ? (
          <button type="button" onClick={close} disabled={setActive.isPending} className="btn-secondary btn-sm inline-flex items-center gap-1.5 disabled:opacity-50">
            <Lock size={13} /> {ended ? 'Close to edit' : 'Close poll'}
          </button>
        ) : (
          <>
            {ended && <p className="order-first w-full text-xs text-ink-500">To reopen, edit the last day first.</p>}
            <button type="button" onClick={() => setEditing(true)} className="btn-secondary btn-sm inline-flex items-center gap-1.5"><Pencil size={13} /> Edit</button>
            {!ended && (
              <button type="button" onClick={() => setActive.mutate(true)} disabled={setActive.isPending} className="btn-primary btn-sm inline-flex items-center gap-1.5 disabled:opacity-50"><LockOpen size={13} /> Reopen</button>
            )}
          </>
        )}
      </div>
      {editing && <PollDialog poll={poll} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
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
          {one.data && !one.isError && <PollCard poll={one.data} highlighted />}
          {one.isError && <p className="text-sm text-ink-500">This poll is no longer available.</p>}
        </section>
      )}

      {list.isLoading ? <PageSpinner />
        : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : (list.data?.count ?? 0) === 0 ? <EmptyState icon={Vote} title="No polls yet" description="Use Create Poll to ask youth a question" className="py-12" />
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map(p => <PollCard key={p.id} poll={p} />)}
          </div>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
      {creating && <PollDialog onClose={() => setCreating(false)} onSaved={() => { setCreating(false); setPage(1) }} />}
    </div>
  )
}
