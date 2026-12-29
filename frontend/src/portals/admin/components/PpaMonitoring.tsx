import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpDown, ClipboardList, Download, Eye, Search } from 'lucide-react'
import { submissionsApi, type Submission } from '@/api/submissions'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { cn, formatDate } from '@/utils'
import { DeleteRecord, IMPLEMENTATION_STATUS, ImplementationBadge, PPA_CATEGORIES, PROPOSAL_STATUS, ProposalBadge, peso, schedule, submitterName } from '../../ppa/shared'

export type Stage = 'proposal' | 'report'

export const useProposals = () => useQuery<Submission[]>({ queryKey: ['admin-ppas'], queryFn: () => submissionsApi.list({ kind: 'proposal' }), refetchInterval: 60_000 })

const AT_LYDO = ['completion_submitted', 'awaiting_verification']

/** A PPA is in one list only: it is a proposal until its accomplishment report is sent, then it is a report. */
export function stageOf(s: Submission): Stage {
  const impl = s.implementation_status ?? ''
  const reported = AT_LYDO.includes(impl) || impl === 'completed' || (impl === 'revision_requested' && !!s.completion_submitted_at)
  return s.status === 'approved' && reported ? 'report' : 'proposal'
}

export const inStage = (s: Submission, stage: Stage) => stageOf(s) === stage

const FILTERS: Record<Stage, [string, string][]> = {
  proposal: ['pending', 'resubmitted', 'revision_requested', 'approved', 'rejected', 'cancelled'].map(k => [k, PROPOSAL_STATUS[k].label]),
  report: [...AT_LYDO, 'revision_requested', 'completed'].map(k => [k, IMPLEMENTATION_STATUS[k].label]),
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

/** The proposals, or the reports: search, filter, sort, export, and open any PPA. */
export default function PpaStage({ stage, onOpen, extra }: { stage: Stage; onOpen: (id: number) => void; extra?: React.ReactNode }) {
  const { data = [], isLoading, isError, refetch } = useProposals()
  const qc = useQueryClient()
  const [status, setStatus] = useState('all')
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const stateOf = (s: Submission) => stage === 'proposal' ? s.status : s.implementation_status ?? ''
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
      <div className="flex flex-wrap gap-2">
        {extra}
        <select aria-label="Status" className="input w-auto py-2 text-sm" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">All statuses ({base.length})</option>
          {FILTERS[stage].map(([key, label]) => <option key={key} value={key}>{label} ({base.filter(x => stateOf(x) === key).length})</option>)}
        </select>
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

      <div className="table-wrap fit-table">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardList} className="py-12" title={base.length ? 'Nothing matches these filters' : 'Nothing here yet'}
            description={base.length ? 'Change the filters or the search.' : stage === 'proposal' ? 'Proposals from SK officials and youth organizations appear here.' : 'Accomplishment reports of approved proposals appear here.'} />
        ) : (
          <table>
            <thead><tr><th>PPA</th><th>Schedule</th><th>Budget</th><th>Status</th><th>Submitted</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(s => (
                <tr key={s.id}>
                  <td className="[overflow-wrap:anywhere]">
                    <span className="font-medium">{s.title}</span>
                    <span className="block text-xs text-ink-500">{submitterName(s)}{s.organization_name && s.barangay ? ` · ${s.barangay}` : ''} · {s.category_display || 'No category'}</span>
                  </td>
                  <td className="text-sm text-ink-600">{schedule(s)}</td>
                  <td className="whitespace-nowrap text-sm">{peso(s.estimated_budget)}{stage === 'report' && <span className="block text-xs text-ink-500">spent {peso(s.actual_disbursement)}</span>}</td>
                  <td>
                    {stage === 'proposal' ? <ProposalBadge status={s.status} /> : <ImplementationBadge status={s.implementation_status} />}
                    {stage === 'proposal' && s.status === 'approved' && <span className="mt-1 block text-xs text-ink-500">{IMPLEMENTATION_STATUS[s.implementation_status ?? '']?.label}{s.progress_percent ? ` · ${s.progress_percent}%` : ''}</span>}
                  </td>
                  <td className="whitespace-nowrap text-sm text-ink-500">{formatDate(stage === 'proposal' ? s.submitted_at : s.completion_submitted_at ?? s.submitted_at)}</td>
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

export const useMonitoring = (year = '') => useQuery<Summary>({ queryKey: ['ppa-monitoring', year], queryFn: () => submissionsApi.monitoring(year ? { year } : undefined) })
