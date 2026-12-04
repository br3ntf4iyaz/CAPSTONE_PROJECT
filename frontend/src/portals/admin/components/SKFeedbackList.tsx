import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, MessageSquare, Search, Star, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { skFeedbackApi, type SKFeedbackItem } from '@/api/skFeedback'
import { EmptyState } from '@/components/ui/EmptyState'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDateTime, toArray } from '@/utils'
import { countOf } from '@/utils/plural'

const STATUSES = [['received', 'Received'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved']] as const
const CATEGORIES = [['concern', 'Concern'], ['suggestion', 'Suggestion'], ['praise', 'Praise']] as const
const ACCOUNTS = [['general_youth', 'General youth'], ['sk', 'SK official'], ['youth_org_leader', 'Youth organization leader']] as const
const ACCOUNT_LABEL: Record<string, string> = { ...Object.fromEntries(ACCOUNTS), staff: 'LYDO staff' }
const CATEGORY_COLORS: Record<string, string> = { concern: 'bg-amber-100 text-amber-800', suggestion: 'bg-sky-100 text-sky-800', praise: 'bg-emerald-100 text-emerald-800' }
const STATUS_COLORS: Record<string, string> = { received: 'bg-ink-100 text-ink-700', acknowledged: 'bg-primary-100 text-primary-800', resolved: 'bg-emerald-100 text-emerald-800' }

function Item({ fb, open, onToggle, highlighted }: { fb: SKFeedbackItem; open: boolean; onToggle: () => void; highlighted?: boolean }) {
  const qc = useQueryClient()
  const update = useMutation({
    mutationFn: (status: SKFeedbackItem['status']) => skFeedbackApi.updateStatus(fb.id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sk-feedback'] })
      qc.invalidateQueries({ queryKey: ['admin-todo'] })
      toast.success('Status updated')
    },
    onError: () => toast.error('The status could not be updated.'),
  })

  return (
    <article className={cn('overflow-hidden rounded-xl border bg-white', highlighted ? 'border-primary-400 ring-2 ring-primary-200' : 'border-ink-200')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-primary-50/50">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', CATEGORY_COLORS[fb.category])}>{fb.category_display}</span>
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS_COLORS[fb.status])}>{fb.status_display}</span>
            {!!fb.rating && <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-600" aria-label={`${fb.rating} out of 5 stars`}>{fb.rating} <Star size={12} className="fill-amber-400 text-amber-400" /></span>}
          </div>
          <p className="break-words text-sm font-semibold text-ink-900">{fb.subject}</p>
          {!open && <p className="mt-0.5 line-clamp-1 break-words text-xs text-ink-600">{fb.message}</p>}
          <p className="mt-1 break-words text-xs text-ink-500">
            <span className="font-semibold text-ink-700">{fb.submitter_name}</span>
            {ACCOUNT_LABEL[fb.submitter_type] ? ` · ${ACCOUNT_LABEL[fb.submitter_type]}` : ''} · SK {fb.barangay_name} · {formatDateTime(fb.created_at)}
          </p>
        </div>
        <ChevronDown size={16} className={cn('mt-1 flex-shrink-0 text-ink-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-ink-100 px-4 pb-4 pt-3">
          <p className="whitespace-pre-line break-words text-sm text-ink-800">{fb.message}</p>
          {fb.image_url && (
            <a href={fb.image_url} target="_blank" rel="noopener noreferrer" className="block">
              <img src={fb.image_url} alt="Picture attached to the feedback" className="max-h-72 max-w-full rounded-xl border border-ink-200 object-contain" />
            </a>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink-500">Status:</span>
            {STATUSES.map(([key, label]) => (
              <button key={key} type="button" disabled={fb.status === key || update.isPending} onClick={() => update.mutate(key)}
                className={cn('rounded-lg border px-3 py-1 text-xs font-medium transition-colors', fb.status === key ? 'cursor-default border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-400 hover:text-primary-700 disabled:opacity-50')}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  )
}

/** What youth sent to their barangay SK, for LYDO: filters, search, pages, the full message and its status. */
export default function SKFeedbackList() {
  const [params, setParams] = useSearchParams()
  const linked = Number(params.get('feedback')) || null
  const [filters, setFilters] = useState({ barangay: '', category: '', status: '', account: '' })
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<number | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => { setSearch(typed.trim()); setPage(1) }, 350)
    return () => window.clearTimeout(t)
  }, [typed])

  const set = (key: keyof typeof filters, value: string) => { setFilters(f => ({ ...f, [key]: value })); setPage(1) }
  const asked = Object.fromEntries(Object.entries({ ...filters, search }).filter(([, v]) => v)) as Record<string, string>

  const barangays = useQuery({
    queryKey: ['sk-feedback-barangays'],
    queryFn: () => apiClient.get('/sk-requirements/barangays/', { params: { page_size: 100 } }).then(r => toArray<{ id: number; barangay_name: string }>(r.data)),
  })
  const summary = useQuery<{ total: number; by_status: Record<string, number> }>({
    queryKey: ['sk-feedback', 'summary', filters.barangay],
    queryFn: () => apiClient.get('/sk-requirements/feedback/summary/', { params: filters.barangay ? { barangay: filters.barangay } : {} }).then(r => r.data),
    refetchInterval: 20_000,
  })
  const list = useQuery({
    queryKey: ['sk-feedback', 'list', asked, page],
    queryFn: () => fetchPage<SKFeedbackItem>('/sk-requirements/feedback/', page, asked),
    placeholderData: keepPreviousData,
    refetchInterval: 20_000,
  })
  // the message a notification points to may be on another page, so it is asked for by itself
  const one = useQuery<SKFeedbackItem>({ queryKey: ['sk-feedback', 'one', linked], enabled: !!linked, retry: false, queryFn: () => apiClient.get(`/sk-requirements/feedback/${linked}/`).then(r => r.data) })

  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])
  useEffect(() => { if (linked) setOpenId(linked) }, [linked])

  const rows = (list.data?.results ?? []).filter(f => f.id !== linked)
  const filtering = Object.keys(asked).length > 0
  const toggle = (id: number) => setOpenId(v => (v === id ? null : id))
  const select = (label: string, key: keyof typeof filters, all: string, options: readonly (readonly [string, string])[]) => (
    <select aria-label={label} value={filters[key]} onChange={e => set(key, e.target.value)} className="input text-sm">
      <option value="">{all}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )

  return (
    <div className="space-y-4">
      {summary.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['', 'All messages', summary.data.total], ...STATUSES.map(([k, l]) => [k, l, summary.data!.by_status[k] ?? 0] as const)] as const).map(([key, label, n]) => (
            <button key={key} type="button" onClick={() => set('status', key)} aria-pressed={filters.status === key}
              className={cn('rounded-2xl border bg-white px-4 py-3 text-left transition-colors', filters.status === key ? 'border-primary-500 ring-2 ring-primary-100' : 'border-ink-100 hover:border-primary-300')}>
              <p className="font-display text-2xl font-extrabold text-ink-900">{n.toLocaleString()}</p>
              <p className="text-xs font-semibold text-ink-500">{label}</p>
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Search subject, message, name or barangay…" aria-label="Search SK feedback" className="input w-full pl-9 text-sm" />
        </label>
        {select('Barangay', 'barangay', 'All barangays', (barangays.data ?? []).map(b => [String(b.id), b.barangay_name] as const))}
        {select('Category', 'category', 'All categories', CATEGORIES)}
        {select('Account type', 'account', 'All account types', ACCOUNTS)}
      </div>
      {filters.account && <p className="text-xs text-ink-500">Anonymous messages are left out here: their writer’s account type is not disclosed.</p>}

      {linked && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-700">From your notification</p>
            <button type="button" onClick={() => { const next = new URLSearchParams(params); next.delete('feedback'); setParams(next, { replace: true }) }} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"><X size={13} /> Close</button>
          </div>
          {one.data && <Item fb={one.data} highlighted open={openId === one.data.id} onToggle={() => toggle(one.data!.id)} />}
          {one.isError && <p className="text-sm text-ink-500">This feedback is no longer available.</p>}
        </section>
      )}

      {list.isLoading ? <PageSpinner />
        : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : (list.data?.count ?? 0) === 0 ? (
          <EmptyState icon={MessageSquare} title={filtering ? 'No feedback matches these filters' : 'No SK feedback yet'}
            description={filtering ? 'Change or clear a filter.' : 'When a youth sends feedback to their SK, it shows up here and you get a notification.'} className="py-12" />
        ) : (
          <>
            <p className="text-sm text-ink-500">{countOf(list.data!.count, 'message')}</p>
            <div className="zebra-list space-y-2">
              {rows.map(f => <Item key={f.id} fb={f} open={openId === f.id} onToggle={() => toggle(f.id)} />)}
            </div>
          </>
        )}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}
