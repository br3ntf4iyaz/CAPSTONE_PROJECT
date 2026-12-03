import { plural } from '@/utils/plural'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpDown, ClipboardList, Download, Eye, Search } from 'lucide-react'
import { submissionsApi, type Submission } from '@/api/submissions'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { cn, formatDate } from '@/utils'
import { DeleteRecord, IMPLEMENTATION_STATUS, ImplementationBadge, PPA_CATEGORIES, PROPOSAL_STATUS, ProposalBadge, peso, schedule, submitterName } from '../../ppa/shared'

export type Stage = 'review' | 'implementation' | 'accomplishment'

export const useProposals = () => useQuery<Submission[]>({ queryKey: ['admin-ppas'], queryFn: () => submissionsApi.list({ kind: 'proposal' }), refetchInterval: 60_000 })

const AT_LYDO = ['completion_submitted', 'awaiting_verification']

export function inStage(s: Submission, stage: Stage) {
  if (stage === 'review') return true
  if (s.status !== 'approved') return false
  if (stage === 'implementation') return true
  return AT_LYDO.includes(s.implementation_status ?? '') || ['revision_requested', 'completed'].includes(s.implementation_status ?? '')
}

const FILTERS: Record<Stage, [string, string][]> = {
  review: ['pending', 'revision_requested', 'resubmitted', 'approved', 'rejected', 'cancelled'].map(k => [k, PROPOSAL_STATUS[k].label]),
  implementation: Object.entries(IMPLEMENTATION_STATUS).map(([k, v]) => [k, v.label]),
  accomplishment: ['completion_submitted', 'awaiting_verification', 'revision_requested', 'completed'].map(k => [k, IMPLEMENTATION_STATUS[k].label]),
}

type Sort = 'newest' | 'oldest' | 'title' | 'schedule' | 'budget'

export function download(name: string, rows: (string | number)[][]) {
  // a leading =, +, - or @ would be run as a formula by a spreadsheet
  const safe = (v: string | number) => { const t = String(v); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"` }
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(safe).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** One stage of the PPA workflow: search, filter, sort, export, and open any PPA. */
export default function PpaStage({ stage, onOpen }: { stage: Stage; onOpen: (id: number) => void }) {
  const { data = [], isLoading, isError, refetch } = useProposals()
  const qc = useQueryClient()
  const [status, setStatus] = useState('all')
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const stateOf = (s: Submission) => stage === 'review' ? s.status : s.implementation_status ?? ''
  const base = useMemo(() => data.filter(s => inStage(s, stage)), [data, stage])
  const rows = useMemo(() => {
    const q = text.trim().toLowerCase()
    const out = base.filter(s => (status === 'all' || stateOf(s) === status)
      && (!category || s.category === category) && (!kind || s.submitter_type === kind)
      && (!q || `${s.title} ${submitterName(s)} ${s.barangay} ${s.responsible ?? ''} ${s.submitted_by_name ?? ''}`.toLowerCase().includes(q)))
    const by: Record<Sort, (a: Submission, b: Submission) => number> = {
      newest: (a, b) => b.submitted_at.localeCompare(a.submitted_at),
      oldest: (a, b) => a.submitted_at.localeCompare(b.submitted_at),
      title: (a, b) => a.title.localeCompare(b.title),
      schedule: (a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'),
      budget: (a, b) => Number(b.estimated_budget ?? 0) - Number(a.estimated_budget ?? 0),
    }
    return [...out].sort(by[sort])
  }, [base, status, category, kind, text, sort, stage])

  if (isLoading) return <PageSpinner />
  if (isError) return <QueryError onRetry={() => refetch()} />

  const exportRows = () => download(`ppa-${stage}.csv`, [
    ['PPA Title', 'Submitting SK or Organization', 'Barangay', 'Category', 'Proposal Status', 'Implementation Status', 'Progress %', 'Schedule Start', 'Schedule End', 'Proposed Budget', 'Actual Expenditure', 'Expected Participants', 'Actual Participants', 'Responsible', 'Submitted', 'Approved', 'Completed'],
    ...rows.map(s => [s.title, submitterName(s), s.barangay ?? '', s.category_display ?? '', PROPOSAL_STATUS[s.status]?.label ?? s.status,
      IMPLEMENTATION_STATUS[s.implementation_status ?? '']?.label ?? '', s.progress_percent ?? 0, s.start_date ?? '', s.end_date ?? '', s.estimated_budget ?? '', s.actual_disbursement ?? '',
      s.expected_participants ?? '', s.actual_participants ?? '', s.responsible ?? '', s.submitted_at.slice(0, 10), s.approved_at?.slice(0, 10) ?? '', s.completed_at?.slice(0, 10) ?? '']),
  ])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {[['all', 'All'] as [string, string], ...FILTERS[stage]].map(([key, label]) => {
          const n = key === 'all' ? base.length : base.filter(s => stateOf(s) === key).length
          return (
            <button key={key} type="button" onClick={() => setStatus(key)} aria-pressed={status === key}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-medium', status === key ? 'bg-primary-600 text-white' : 'bg-paper-100 text-ink-600 hover:bg-paper-200')}>
              {label} <span className="opacity-70">({n})</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input aria-label="Search PPAs" className="input py-2 pl-8 text-sm" placeholder="Search title, barangay, organization…" value={text} onChange={e => setText(e.target.value)} />
        </div>
        <select aria-label="Category" className="input w-auto py-2 text-sm" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {PPA_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select aria-label="Submitter type" className="input w-auto py-2 text-sm" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">SK and organizations</option><option value="sk">SK</option><option value="youth_org">Youth Organization</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-ink-500"><ArrowUpDown size={13} />
          <select aria-label="Sort" className="input w-auto py-2 text-sm" value={sort} onChange={e => setSort(e.target.value as Sort)}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option><option value="schedule">Schedule</option><option value="budget">Largest budget</option>
          </select>
        </label>
        <button type="button" className="btn-secondary btn-sm" onClick={exportRows} disabled={!rows.length}><Download size={14} /> Export CSV</button>
      </div>

      <div className="table-wrap">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardList} className="py-12" title={base.length ? 'Nothing matches these filters' : 'Nothing here yet'}
            description={base.length ? 'Change the filters or the search.' : stage === 'review' ? 'Proposals from SK officials and youth organizations appear here.' : stage === 'implementation' ? 'Approved PPAs appear here.' : 'Accomplishment reports of approved PPAs appear here.'} />
        ) : (
          <table>
            <thead><tr><th>PPA Title</th><th>SK / Organization</th><th>Category</th><th>Schedule</th><th>Budget</th>{stage !== 'review' && <th>Responsible</th>}<th>Status</th><th>{stage === 'review' ? 'Submitted' : 'Approved'}</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(s => (
                <tr key={s.id}>
                  <td className="max-w-[220px] font-medium [overflow-wrap:anywhere]">{s.title}</td>
                  <td className="text-sm text-ink-600">{submitterName(s)}{s.organization_name && s.barangay ? <span className="block text-xs text-ink-400">{s.barangay}</span> : null}</td>
                  <td className="text-sm">{s.category_display || '—'}</td>
                  <td className="whitespace-nowrap text-sm text-ink-600">{schedule(s)}</td>
                  <td className="whitespace-nowrap text-sm">{peso(s.estimated_budget)}{stage === 'accomplishment' && <span className="block text-xs text-ink-500">spent {peso(s.actual_disbursement)}</span>}</td>
                  {stage !== 'review' && <td className="text-sm text-ink-600">{s.responsible || '—'}</td>}
                  <td>
                    {stage === 'review' ? <ProposalBadge status={s.status} /> : <ImplementationBadge status={s.implementation_status} />}
                    {stage === 'implementation' && <span className="mt-1 block text-xs text-ink-500">{s.progress_percent ?? 0}%</span>}
                  </td>
                  <td className="whitespace-nowrap text-sm text-ink-500">{formatDate(stage === 'review' ? s.submitted_at : s.approved_at ?? s.submitted_at)}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" onClick={() => onOpen(s.id)} className="btn-secondary btn-sm text-xs"><Eye size={12} /> Review</button>
                      <DeleteRecord sub={s} admin className="text-xs" onDone={() => { qc.invalidateQueries({ queryKey: ['admin-ppas'] }); qc.invalidateQueries({ queryKey: ['ppa-monitoring'] }) }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

interface Summary {
  cards: Record<string, number>
  years: number[]
  by_barangay: Row[]; by_organization: Row[]; by_category: Row[]; monthly: Row[]; yearly: Row[]
  accomplishment: { completed: number; expected_participants: number; actual_participants: number; proposed_budget: number; actual_spent: number; rows: { id: number; title: string; expected_participants: number; actual_participants: number; proposed_budget: number; actual_spent: number }[] }
}
interface Row { name: string; count: number }

const CARDS: [key: string, many: string, one?: string][] = [
  ['total_proposals', 'Total PPA proposals', 'Total PPA proposal'], ['pending_reviews', 'Pending proposal reviews', 'Pending proposal review'],
  ['approved', 'Approved PPAs', 'Approved PPA'], ['ongoing', 'Ongoing PPAs', 'Ongoing PPA'],
  ['pending_accomplishments', 'Pending accomplishment reviews', 'Pending accomplishment review'], ['completed', 'Completed and verified'],
  ['revision_requests', 'Revision requests', 'Revision request'], ['rejected', 'Rejected proposals', 'Rejected proposal'],
]

export const useMonitoring = (year = '') => useQuery<Summary>({ queryKey: ['ppa-monitoring', year], queryFn: () => submissionsApi.monitoring(year ? { year } : undefined) })

export function SummaryCards() {
  const { data, isLoading } = useMonitoring()
  return (
    <section aria-label="PPA summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {CARDS.map(([key, many, one]) => (
        <div key={key} className="card p-3.5">
          <p className="text-2xl font-extrabold text-ink-900">{isLoading ? '…' : data?.cards[key] ?? 0}</p>
          <p className="text-xs leading-snug text-ink-500">{plural(data?.cards[key], one ?? many, many)}</p>
        </div>
      ))}
    </section>
  )
}

function Bars({ title, rows }: { title: string; rows: Row[] }) {
  const max = Math.max(1, ...rows.map(r => r.count))
  return (
    <div className="card p-4">
      <h3 className="mb-3 text-sm font-bold text-ink-900">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-ink-500">No records yet.</p> : (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {rows.map(r => (
            <li key={r.name}>
              <div className="flex justify-between gap-2 text-xs"><span className="truncate text-ink-700">{r.name}</span><span className="font-bold text-ink-900">{r.count}</span></div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-primary-600" style={{ width: `${(r.count / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PpaStatistics({ onOpen }: { onOpen: (id: number) => void }) {
  const [year, setYear] = useState('')
  const { data, isLoading, isError, refetch } = useMonitoring(year)
  if (isLoading) return <PageSpinner />
  if (isError || !data) return <QueryError onRetry={() => refetch()} />
  const a = data.accomplishment
  const exportAll = () => download(`ppa-summary-${year || 'all'}.csv`, [
    ['Section', 'Name', 'Count'],
    ...CARDS.map(([k, label]) => ['Summary', label, data.cards[k]]),
    ...([['Barangay', data.by_barangay], ['Organization', data.by_organization], ['Category', data.by_category], ['Month', data.monthly], ['Year', data.yearly]] as [string, Row[]][]).flatMap(([section, list]) => list.map(r => [section, r.name, r.count])),
    ['Verified PPA', 'Title', 'Expected / actual participants; proposed / spent'],
    ...a.rows.map(r => ['Verified PPA', r.title, `${r.expected_participants} / ${r.actual_participants}; ${r.proposed_budget} / ${r.actual_spent}`]),
  ])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Year" className="input w-auto py-2 text-sm" value={year} onChange={e => setYear(e.target.value)}>
          <option value="">All years</option>
          {data.years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <button type="button" className="btn-secondary btn-sm" onClick={exportAll}><Download size={14} /> Export summary</button>
        <span className="text-xs text-ink-500">Counted from the records now. Drafts are not included. Activities without a proposal: {data.cards.unplanned_reports}. Policies are listed under Policy.</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Bars title="PPAs per barangay (SK)" rows={data.by_barangay} />
        <Bars title="PPAs per youth organization" rows={data.by_organization} />
        <Bars title="PPAs by category" rows={data.by_category} />
        <Bars title="Per month (scheduled)" rows={data.monthly} />
        <Bars title="Per year" rows={data.yearly} />
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-ink-900">Proposed against actual ({a.completed} verified)</h3>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-ink-500">Participants</dt><dd className="font-semibold text-ink-900">{a.actual_participants.toLocaleString()} actual of {a.expected_participants.toLocaleString()} expected</dd></div>
            <div><dt className="text-xs text-ink-500">Budget</dt><dd className="font-semibold text-ink-900">{peso(a.actual_spent)} spent of {peso(a.proposed_budget)} proposed</dd></div>
          </dl>
        </div>
      </div>
      {a.rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Verified PPA</th><th>Expected</th><th>Actual</th><th>Proposed budget</th><th>Spent</th><th /></tr></thead>
            <tbody>{a.rows.map(r => <tr key={r.id}><td className="font-medium">{r.title}</td><td>{r.expected_participants}</td><td>{r.actual_participants}</td><td>{peso(r.proposed_budget)}</td><td>{peso(r.actual_spent)}</td><td><button type="button" className="btn-secondary btn-sm text-xs" onClick={() => onOpen(r.id)}>Open</button></td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
