import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardList, Download, Eye, Search } from 'lucide-react'
import { submissionsApi, type Submission } from '@/api/submissions'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDate } from '@/utils'
import { ReportBadge } from '../../ppa/ReportDetails'
import { DeleteRecord, submitterName } from '../../ppa/shared'
import { download } from './PpaMonitoring'

export type ReportKind = 'policy' | 'ppa'

export const useReports = (kind: ReportKind) => useQuery<Submission[]>({ queryKey: ['admin-reports', kind], queryFn: () => submissionsApi.list({ kind }), refetchInterval: 60_000 })

const FILTERS: Record<ReportKind, [string, string][]> = {
  policy: [['pending', 'Pending Review'], ['revision_requested', 'Revision Requested'], ['approved', 'Acknowledged'], ['rejected', 'Rejected']],
  ppa: [['pending', 'Pending Review'], ['revision_requested', 'Revision Requested'], ['approved', 'Acknowledged'], ['completed', 'Completed'], ['rejected', 'Rejected']],
}

/** Policy reports and activity reports are kept apart: each list has its own columns, filters and export. */
export default function ReportsList({ kind, onOpen }: { kind: ReportKind; onOpen: (id: number) => void }) {
  const qc = useQueryClient()
  const { data = [], isLoading, isError, refetch } = useReports(kind)
  const [status, setStatus] = useState('all')
  const [text, setText] = useState('')
  const policy = kind === 'policy'
  // statuses of older records (in progress, completion submitted) are offered only when some record has them
  const filters = [...FILTERS[kind], ...([['in_progress', 'In Progress'], ['completion_submitted', 'Completion Submitted']] as [string, string][]).filter(([k]) => data.some(s => s.status === k))]
  const q = text.trim().toLowerCase()
  const rows = data.filter(s => (status === 'all' || s.status === status) && (!q || `${s.title} ${submitterName(s)} ${s.submitted_by_name ?? ''}`.toLowerCase().includes(q)))

  if (isLoading) return <PageSpinner />
  if (isError) return <QueryError onRetry={() => refetch()} />

  const exportRows = () => download(policy ? 'policy-reports.csv' : 'activity-reports.csv', [
    ['Title', 'Submitted By', 'SK or Organization', policy ? 'Type of Policy' : 'Category', policy ? 'Date Passed' : 'Date Conducted', 'Status', 'Submitted'],
    ...rows.map(s => [s.title, s.submitted_by_name ?? '', submitterName(s), (policy ? s.policy_type : s.category_display) ?? '', (policy ? s.policy_date_passed : s.start_date) ?? '', s.status_display, s.submitted_at.slice(0, 10)]),
  ])

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-500">{policy ? 'Policies passed by SK councils and youth organizations (resolutions, ordinances and the like).' : 'Activities done without an approved proposal. They are not counted as approved PPAs. Reports of approved PPAs are under 3. Accomplishment Review.'}</p>
      <div className="flex flex-wrap gap-1.5">
        {[['all', 'All'] as [string, string], ...filters].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}
            className={cn('rounded-lg px-3 py-1.5 text-xs font-medium', status === key ? 'bg-primary-600 text-white' : 'bg-paper-100 text-ink-600 hover:bg-paper-200')}>
            {label} <span className="opacity-70">({key === 'all' ? data.length : data.filter(s => s.status === key).length})</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input aria-label="Search reports" className="input py-2 pl-8 text-sm" placeholder="Search title or submitter…" value={text} onChange={e => setText(e.target.value)} />
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={exportRows} disabled={!rows.length}><Download size={14} /> Export CSV</button>
      </div>
      <div className="table-wrap">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardList} className="py-12" title={data.length ? 'Nothing matches these filters' : policy ? 'No policy reports yet' : 'No activity reports yet'}
            description={data.length ? 'Change the filter or the search.' : 'They appear here when SK officials and youth organizations send them.'} />
        ) : (
          <table>
            <thead><tr><th>{policy ? 'Policy' : 'Activity'}</th><th>Submitted By</th><th>{policy ? 'Type of Policy' : 'Category'}</th><th>{policy ? 'Date Passed' : 'Date Conducted'}</th><th>Status</th><th>Submitted</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(s => {
                const when = policy ? s.policy_date_passed : s.start_date
                return (
                  <tr key={s.id}>
                    <td className="max-w-[220px] font-medium [overflow-wrap:anywhere]">{s.title}</td>
                    <td className="text-sm text-ink-600">{s.submitted_by_name || '—'}<span className="block text-xs text-ink-400">{submitterName(s)}</span></td>
                    <td className="text-sm">{(policy ? s.policy_type : s.category_display) || '—'}</td>
                    <td className="whitespace-nowrap text-sm text-ink-600">{when ? formatDate(when) : '—'}</td>
                    <td><ReportBadge sub={s} /></td>
                    <td className="whitespace-nowrap text-sm text-ink-500">{formatDate(s.submitted_at)}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" onClick={() => onOpen(s.id)} className="btn-secondary btn-sm text-xs"><Eye size={12} /> Review</button>
                        <DeleteRecord sub={s} admin className="text-xs" onDone={() => qc.invalidateQueries({ queryKey: ['admin-reports'] })} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
