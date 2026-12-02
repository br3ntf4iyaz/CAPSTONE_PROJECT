import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Vote, X } from 'lucide-react'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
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

function PollCard({ poll, highlighted }: { poll: Poll; highlighted?: boolean }) {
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
    </article>
  )
}

/** The results of Participate > Polls. A new vote also arrives as a notification that opens its poll here. */
export default function AdminPollsPage() {
  const [params, setParams] = useSearchParams()
  const linked = Number(params.get('poll')) || null
  const [page, setPage] = useState(1)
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
      <AdminHero eyebrow="Programs and content" title="Polls" description="How youth voted in Participate > Polls. Results are totals only." icon={Vote} />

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
        : (list.data?.count ?? 0) === 0 ? <EmptyState icon={Vote} title="No polls yet" description="Polls and their votes show up here." className="py-12" />
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map(p => <PollCard key={p.id} poll={p} />)}
          </div>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}
