import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, Flag, MessageSquare, Search, ShieldCheck, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { CATEGORIES, RECIPIENTS, REPORT_COLORS, REPORT_STATUSES, SENDER_TYPES, STATUSES, refusal, type AccountCard, type AdminFeedback, type Report, type SanctionRecord } from '@/api/userFeedback'
import { Badges, aboutText } from '@/components/feedback/Parts'
import AdminHero from '@/components/ui/AdminHero'
import { EmptyState } from '@/components/ui/EmptyState'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDateTime } from '@/utils'
import { countOf } from '@/utils/plural'
import FeedbackDetail, { ReportCard, SanctionLine } from '../components/FeedbackDetail'
import ModerationDialog from '../components/ModerationDialog'

const FILTER_KEYS = ['recipient', 'sender_type', 'status', 'report', 'barangay', 'organization', 'category', 'date_from', 'date_to'] as const
type Filters = Record<(typeof FILTER_KEYS)[number], string>

function Item({ fb, open, onToggle, highlighted }: { fb: AdminFeedback; open: boolean; onToggle: () => void; highlighted?: boolean }) {
  const who = [fb.sender_type_display, fb.sender_position, fb.sender_barangay && `Brgy. ${fb.sender_barangay}`, fb.sender_organization].filter(Boolean).join(' · ')
  // one feedback is one coloured box: blue, or red while a report on it waits
  const waiting = fb.report_state === 'pending'
  return (
    <article aria-label={`Feedback #${fb.id}`} className={cn('overflow-hidden rounded-2xl bg-white',
      open ? cn('border-2 shadow-lg', waiting ? 'border-red-800' : 'border-primary-900')
        : cn('border border-l-[6px]', waiting ? 'border-red-200 border-l-red-600' : 'border-primary-200 border-l-primary-600'),
      highlighted && 'ring-2 ring-accent-400 ring-offset-2')}>
      {open && <div className="ph-stripe h-1 w-full" />}
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn('flex w-full items-start gap-3 p-4 text-left transition hover:brightness-110',
        open ? cn('bg-gradient-to-br', waiting ? 'from-red-800 to-red-950' : 'from-primary-700 to-primary-900') : waiting ? 'bg-red-50/60 hover:!brightness-100 hover:bg-red-50' : 'bg-primary-50/60 hover:!brightness-100 hover:bg-primary-100/70')}>
        <div className="min-w-0 flex-1 space-y-1">
          {open && <p className="text-[11px] font-extrabold uppercase tracking-wider text-accent-200">Reviewing feedback #{fb.id}</p>}
          <Badges fb={fb}>
            {fb.report_state && <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', REPORT_COLORS[fb.report_state])}><Flag size={11} /> {countOf(fb.report_count, 'report')}: {REPORT_STATUSES.find(([k]) => k === fb.report_state)?.[1]}</span>}
            {fb.deleted_by_sender_at && <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">Deleted by sender</span>}
          </Badges>
          <p className={cn('break-words text-sm font-bold', open ? 'text-white' : 'text-ink-900')}>{fb.subject}</p>
          {!open && <p className="line-clamp-1 break-words text-xs text-ink-600">{fb.message}</p>}
          <p className={cn('break-words text-xs', open ? 'text-white/85' : 'text-ink-600')}><span className={cn('font-bold', open ? 'text-white' : 'text-ink-900')}>{fb.submitter_name}</span>{who && ` · ${who}`}</p>
          <p className={cn('break-words text-xs', open ? 'text-white/70' : 'text-ink-500')}>About {aboutText(fb)} · {formatDateTime(fb.created_at)}</p>
        </div>
        <ChevronDown size={18} className={cn('mt-1 shrink-0 transition-transform', open ? 'rotate-180 text-white' : 'text-primary-600')} />
      </button>
      {open && (
        <>
          <div className={cn('p-3 sm:p-4', waiting ? 'bg-red-50' : 'bg-paper-100')}><FeedbackDetail id={fb.id} /></div>
          <button type="button" onClick={onToggle} className={cn('flex w-full flex-wrap items-center justify-center gap-x-2 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition hover:brightness-110', waiting ? 'bg-red-900' : 'bg-primary-900')}>
            <span>End of feedback #{fb.id}</span><span className="inline-flex items-center gap-1 text-accent-200">Close <ChevronDown size={13} className="rotate-180" /></span>
          </button>
        </>
      )}
    </article>
  )
}

/** Each number box has its own colour: [resting and hover, chosen, number]. */
const CARD_TONES = {
  all: ['border-primary-200 bg-primary-50 hover:border-primary-600 hover:bg-primary-100', 'border-primary-600 bg-primary-100 ring-2 ring-primary-300', 'text-primary-800'],
  received: ['border-sky-200 bg-sky-50 hover:border-sky-600 hover:bg-sky-100', 'border-sky-600 bg-sky-100 ring-2 ring-sky-300', 'text-sky-800'],
  acknowledged: ['border-amber-200 bg-amber-50 hover:border-amber-500 hover:bg-amber-100', 'border-amber-500 bg-amber-100 ring-2 ring-amber-300', 'text-amber-800'],
  resolved: ['border-emerald-200 bg-emerald-50 hover:border-emerald-600 hover:bg-emerald-100', 'border-emerald-600 bg-emerald-100 ring-2 ring-emerald-300', 'text-emerald-800'],
  reported: ['border-red-200 bg-red-50 hover:border-red-600 hover:bg-red-100', 'border-red-600 bg-red-100 ring-2 ring-red-300', 'text-red-700'],
  restricted: ['border-violet-200 bg-violet-50 hover:border-violet-600 hover:bg-violet-100', 'border-violet-600 bg-violet-100 ring-2 ring-violet-300', 'text-violet-800'],
  suspended: ['border-slate-300 bg-slate-100 hover:border-slate-700 hover:bg-slate-200', 'border-slate-700 bg-slate-200 ring-2 ring-slate-400', 'text-slate-800'],
} as const
const CARD = 'group flex min-w-0 cursor-pointer flex-col justify-between gap-0.5 rounded-xl border px-2.5 py-2 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600'

const useModeration = () => useQuery<{ in_force: InForce[] }>({ queryKey: ['moderation', 'overview'], queryFn: () => apiClient.get('/auth/admin/moderation/').then(r => r.data), refetchInterval: 20_000 })

/** How many accounts are restricted and how many suspended right now. An account that is both counts as suspended. */
function ModerationCards({ onOpen }: { onOpen: () => void }) {
  const q = useModeration()
  const ids = (action: string) => new Set((q.data?.in_force ?? []).filter(r => r.action === action).map(r => r.account.id))
  const suspended = ids('suspend')
  const restricted = [...ids('restrict')].filter(id => !suspended.has(id)).length
  return (
    <>
      {([['restricted', 'Restricted', restricted], ['suspended', 'Suspended', suspended.size]] as const).map(([tone, label, n]) => (
        <button key={tone} type="button" onClick={onOpen} title="Open the restricted accounts" className={cn(CARD, CARD_TONES[tone][0])}>
          <span className={cn('font-display text-xl font-extrabold', CARD_TONES[tone][2])}>{q.data ? n.toLocaleString() : '–'}</span>
          <span className="text-[11px] font-semibold text-ink-600">{label}</span>
        </button>
      ))}
    </>
  )
}

function FeedbackTab() {
  const [params, setParams] = useSearchParams()
  const linked = Number(params.get('feedback')) || null
  const [filters, setFilters] = useState<Filters>(() => Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) ?? ''])) as Filters)
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => { setSearch(typed.trim()); setPage(1) }, 350)
    return () => window.clearTimeout(t)
  }, [typed])
  useEffect(() => { if (linked) setOpen(linked) }, [linked])

  const set = (patch: Partial<Filters>) => { setFilters(f => ({ ...f, ...patch })); setPage(1) }
  const asked = Object.fromEntries(Object.entries({ ...filters, search }).filter(([, v]) => v)) as Record<string, string>
  const filtering = Object.keys(asked).length > 0

  // the cards count everything; a click on one narrows the list
  const summary = useQuery<{ total: number; by_status: Record<string, number>; reported: number; reports_waiting: number }>({
    queryKey: ['feedback', 'summary'], queryFn: () => apiClient.get('/sk-requirements/feedback/summary/').then(r => r.data), refetchInterval: 20_000,
  })
  const options = useQuery<{ barangays: string[]; organizations: string[] }>({ queryKey: ['feedback', 'filter-options'], queryFn: () => apiClient.get('/sk-requirements/feedback/filters/').then(r => r.data) })
  const list = useQuery({ queryKey: ['feedback', 'list', asked, page], queryFn: () => fetchPage<AdminFeedback>('/sk-requirements/feedback/', page, asked), placeholderData: keepPreviousData, refetchInterval: 20_000 })
  const one = useQuery<AdminFeedback>({ queryKey: ['feedback', 'linked', linked], enabled: !!linked, retry: false, queryFn: () => apiClient.get(`/sk-requirements/feedback/${linked}/`).then(r => r.data) })
  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])

  const rows = (list.data?.results ?? []).filter(f => f.id !== linked)
  const toggle = (id: number) => setOpen(v => (v === id ? null : id))
  const s = summary.data
  const cards = s ? [
    { tone: 'all' as const, label: 'All Feedback', n: s.total, on: !filters.status && !filters.report, go: () => set({ status: '', report: '' }) },
    ...STATUSES.map(([key, label]) => ({ tone: key as keyof typeof CARD_TONES, label: key === 'received' ? 'New / Received' : label, n: s.by_status[key] ?? 0, on: filters.status === key, go: () => set({ status: key, report: '' }) })),
    { tone: 'reported' as const, label: 'Reported', n: s.reported, on: filters.report === 'any', go: () => set({ report: 'any', status: '' }) },
  ] : []
  const select = (label: string, key: keyof Filters, all: string, choices: readonly (readonly [string, string])[]) => (
    <label className="block min-w-0">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-500">{label}</span>
      <select aria-label={label} value={filters[key]} onChange={e => set({ [key]: e.target.value } as Partial<Filters>)} className="input w-full text-sm">
        <option value="">{all}</option>
        {choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )

  return (
    <div className="space-y-4">
      {s && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {cards.map(c => (
            <button key={c.label} type="button" onClick={c.go} aria-pressed={c.on} className={cn(CARD, CARD_TONES[c.tone][c.on ? 1 : 0])}>
              <span className={cn('font-display text-xl font-extrabold', CARD_TONES[c.tone][2])}>{c.n.toLocaleString()}</span>
              <span className="text-[11px] font-semibold text-ink-600">{c.label}</span>
            </button>
          ))}
          <ModerationCards onOpen={() => setParams({ tab: 'accounts' })} />
        </div>
      )}

      <div className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Search name, email, subject, message, barangay, organization or position…" aria-label="Search feedback" className="input w-full pl-9 text-sm" />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {select('Feedback recipient', 'recipient', 'All recipients', RECIPIENTS.map(r => [r.key, `For ${r.label}`] as const))}
          {select('Sender account type', 'sender_type', 'All senders', SENDER_TYPES)}
          {select('Feedback status', 'status', 'All statuses', STATUSES)}
          {select('Report status', 'report', 'Reported or not', [['none', 'Not Reported'], ['any', 'Reported'], ...REPORT_STATUSES])}
          {select('Feedback type', 'category', 'All types', CATEGORIES)}
          {select('Barangay', 'barangay', 'All barangays', (options.data?.barangays ?? []).map(b => [b, b] as const))}
          {select('Organization', 'organization', 'All organizations', (options.data?.organizations ?? []).map(o => [o, o] as const))}
          {(['date_from', 'date_to'] as const).map(key => (
            <label key={key} className="block min-w-0">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-500">{key === 'date_from' ? 'Submitted from' : 'Submitted to'}</span>
              <input type="date" value={filters[key]} onChange={e => set({ [key]: e.target.value } as Partial<Filters>)} className="input w-full text-sm" />
            </label>
          ))}
        </div>
        {filtering && <button type="button" onClick={() => { setFilters(Object.fromEntries(FILTER_KEYS.map(k => [k, ''])) as Filters); setTyped(''); setSearch(''); setPage(1) }} className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"><X size={13} /> Clear filters</button>}
      </div>

      {linked && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-700">Opened from a notification or report</p>
            <button type="button" onClick={() => { const next = new URLSearchParams(params); next.delete('feedback'); setParams(next, { replace: true }) }} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500"><X size={13} /> Close</button>
          </div>
          {one.data && <Item fb={one.data} highlighted open={open === one.data.id} onToggle={() => toggle(one.data!.id)} />}
          {one.isError && <p className="text-sm text-ink-500">This feedback is no longer available.</p>}
        </section>
      )}

      {list.isLoading ? <PageSpinner />
        : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : !list.data?.count ? <EmptyState icon={MessageSquare} title={filtering ? 'No feedback matches these filters' : 'No feedback yet'} description={filtering ? 'Change or clear a filter.' : 'Feedback of verified members appears here.'} className="py-12" />
        : (
          <>
            <p className="text-sm text-ink-500">{countOf(list.data.count, 'feedback message')}</p>
            <div className="space-y-4">{rows.map(f => <Item key={f.id} fb={f} open={open === f.id} onToggle={() => toggle(f.id)} />)}</div>
          </>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}

function ReportsTab({ onOpen }: { onOpen: (feedback: number) => void }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const list = useQuery({ queryKey: ['feedback', 'reports', status, page], queryFn: () => fetchPage<Report>('/sk-requirements/feedback-reports/', page, status ? { status } : {}), placeholderData: keepPreviousData, refetchInterval: 20_000 })
  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[['', 'All reports'], ['open', 'Needs review'], ...REPORT_STATUSES].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={status === key} onClick={() => { setStatus(key); setPage(1) }} className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold', status === key ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>{label}</button>
        ))}
      </div>
      {list.isLoading ? <PageSpinner /> : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : !list.data?.results.length ? <EmptyState icon={Flag} title="No reports here" description="Reports on feedback appear here for review." className="py-12" />
        : list.data.results.map(r => <ReportCard key={r.id} report={r} onOpen={() => onOpen(r.feedback)} />)}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}

type InForce = SanctionRecord & { account: AccountCard }

function AccountRow({ row }: { row: InForce }) {
  const qc = useQueryClient()
  const [answer, setAnswer] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const history = useQuery<{ history: SanctionRecord[] }>({ queryKey: ['moderation', row.account.id], enabled: showHistory, queryFn: () => apiClient.get(`/auth/admin/moderation/${row.account.id}/`).then(r => r.data) })
  const reply = useMutation({
    mutationFn: () => apiClient.post(`/auth/admin/moderation/reviews/${row.id}/`, { answer: answer.trim() }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['moderation'] }); qc.invalidateQueries({ queryKey: ['admin-todo'] }); toast.success('Answer sent') },
    onError: e => toast.error(refusal(e, 'The answer could not be sent.')),
  })
  return (
    <article className="space-y-2 rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-bold text-ink-900">{row.account.name}</p>
          <p className="break-words text-xs text-ink-500">{[row.account.email, SENDER_TYPES.find(([k]) => k === row.account.account_type)?.[1] ?? row.account.account_type, row.account.barangay].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" onClick={() => setRestoring(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"><ShieldCheck size={13} /> Restore account</button>
      </div>
      <ul><SanctionLine s={row} /></ul>
      {row.review_requested_at && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-bold uppercase text-amber-800">Review requested · {formatDateTime(row.review_requested_at)}</p>
          <p className="whitespace-pre-line break-words text-sm text-ink-900">{row.review_message}</p>
          {row.review_answer ? <p className="mt-2 text-sm text-ink-700"><strong>Answer:</strong> {row.review_answer}</p> : (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input aria-label={`Answer to ${row.account.name}`} className="input flex-1 text-sm" maxLength={1000} value={answer} onChange={e => setAnswer(e.target.value)} placeholder="Your answer" />
              <button type="button" disabled={answer.trim().length < 5 || reply.isPending} onClick={() => reply.mutate()} className="btn-primary btn-sm justify-center">Send answer</button>
            </div>
          )}
        </div>
      )}
      <button type="button" onClick={() => setShowHistory(v => !v)} className="text-xs font-semibold text-primary-700 hover:underline">{showHistory ? 'Hide' : 'Show'} moderation history</button>
      {showHistory && <ul className="space-y-1.5">{history.data?.history.map(s => <SanctionLine key={s.id} s={s} />)}</ul>}
      {restoring && <ModerationDialog action="restore" subject={{ account: row.account }} onClose={() => setRestoring(false)} />}
    </article>
  )
}

function AccountsTab() {
  const q = useModeration()
  if (q.isLoading) return <PageSpinner />
  if (q.isError || !q.data) return <QueryError onRetry={() => q.refetch()} />
  if (!q.data.in_force.length) return <EmptyState icon={ShieldCheck} title="No restricted or suspended accounts" description="Restrictions and suspensions that are in force appear here. Take action from a feedback’s details." className="py-12" />
  const waiting = (r: InForce) => (r.review_requested_at && !r.review_answer ? 0 : 1)
  return <div className="space-y-3">{[...q.data.in_force].sort((a, b) => waiting(a) - waiting(b)).map(r => <AccountRow key={r.id} row={r} />)}</div>
}

/** Feedback of every verified member, the reports on it, and the accounts under restriction. */
export default function AdminUserFeedbackPage() {
  const [params, setParams] = useSearchParams()
  const tab = ['reports', 'accounts'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'feedback'
  return (
    <div className="space-y-5">
      <AdminHero eyebrow="To review" title="User Feedback Management" description="Feedback from SK officials, youth organization leaders and general youth, with the verified sender, reports and moderation." icon={MessageSquare} />
      <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-ink-200">
        {([['feedback', 'Feedback'], ['reports', 'Reports'], ['accounts', 'Restricted accounts']] as const).map(([key, label]) => (
          <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setParams(key === 'feedback' ? {} : { tab: key }, { replace: true })}
            className={cn('-mb-px shrink-0 whitespace-nowrap border-b-2 px-2.5 py-2.5 text-sm font-semibold sm:px-4', tab === key ? 'border-primary-600 text-primary-700' : 'border-transparent text-ink-500 hover:text-ink-800')}>{label}</button>
        ))}
      </div>
      {tab === 'feedback' && <FeedbackTab key={params.get('feedback') ?? 'all'} />}
      {tab === 'reports' && <ReportsTab onOpen={id => setParams({ feedback: String(id) })} />}
      {tab === 'accounts' && <AccountsTab />}
    </div>
  )
}
