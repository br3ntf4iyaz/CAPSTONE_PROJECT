import { useState } from 'react'
import { plural } from '@/utils/plural'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FileText,
  Plus,
  ChevronRight,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Trophy,
  Edit3,
  Search,
} from 'lucide-react'
import { submissionsApi, type Submission, type SubmissionStatus } from '@/api/submissions'
import PersonalCalendarWidget from '@/components/ui/PersonalCalendarWidget'
import { DeleteRecord, ImplementationBadge, PROPOSAL_STATUS, ProposalBadge, peso, schedule, submitterName } from '../../ppa/shared'
import { formatDate, cn } from '@/utils'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'

const STATUS_COLORS: Record<string, string> = {
  draft: 'badge-gray',
  pending: 'badge-yellow',
  revision_requested: 'bg-orange-100 text-orange-700',
  in_progress: 'badge-blue',
  completion_submitted: 'bg-purple-100 text-purple-700',
  approved: 'badge-green',
  completed: 'bg-emerald-100 text-emerald-700',
  rejected: 'badge-red',
}

const STATUS_ICON: Record<string, React.ReactNode> = {
  draft: <Edit3 size={14} className="text-gray-400" />,
  pending: <Clock size={14} className="text-yellow-500" />,
  revision_requested: <AlertCircle size={14} className="text-orange-500" />,
  approved: <CheckCircle2 size={14} className="text-green-500" />,
  completed: <Trophy size={14} className="text-emerald-500" />,
  rejected: <XCircle size={14} className="text-red-500" />,
}

// Simplified status flow for accomplishment reports (work is already done before submitting)
const REVIEW_STEPS = ['Submitted', 'Under Review', 'Acknowledged']

type TabFilter = 'all' | SubmissionStatus

const TABS: { key: TabFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending Review' },
  { key: 'revision_requested', label: 'Revision Needed' },
  { key: 'approved', label: 'Acknowledged' },
  { key: 'rejected', label: 'Rejected' },
]

function ReviewStatusBar({ status }: { status: string }) {
  const stepIdx =
    status === 'draft'
      ? -1
      : status === 'pending' || status === 'revision_requested'
      ? 0
      : status === 'approved' || status === 'completed'
      ? 2
      : status === 'rejected'
      ? 0
      : 0

  const isRejected = status === 'rejected'
  const isDraft = status === 'draft'

  if (isDraft) return null

  return (
    <div className="mt-3">
      <div className="flex items-center gap-0">
        {REVIEW_STEPS.map((label, idx) => {
          const isCompleted = idx < stepIdx
          const isCurrent = idx === stepIdx
          return (
            <div key={label} className="flex items-center flex-1 last:flex-none">
              <div
                className={cn(
                  'w-3 h-3 rounded-full flex-shrink-0 border-2 transition-all',
                  isRejected && isCurrent
                    ? 'border-red-500 bg-red-500'
                    : isCompleted
                    ? 'border-primary-600 bg-primary-600'
                    : isCurrent
                    ? 'border-primary-600 bg-white'
                    : 'border-gray-200 bg-gray-200',
                )}
              />
              {idx < REVIEW_STEPS.length - 1 && (
                <div
                  className={cn(
                    'h-0.5 flex-1 transition-all',
                    isCompleted ? 'bg-primary-600' : 'bg-gray-200',
                  )}
                />
              )}
            </div>
          )
        })}
      </div>
      <div className="flex justify-between mt-1">
        {REVIEW_STEPS.map(label => (
          <span key={label} className="text-[9px] text-ink-400 leading-none">
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A PPA proposal in the list: where its review stands, and once approved, how it is going. */
function ProposalCard({ s }: { s: Submission }) {
  const navigate = useNavigate()
  const note = s.status === 'revision_requested' ? 'Revision requested: open it to see what LYDO asked.'
    : s.implementation_status === 'revision_requested' ? 'The accomplishment report needs a correction.'
    : s.status === 'approved' && ['not_started', 'ongoing'].includes(s.implementation_status ?? '') ? 'Approved. Update progress and send the accomplishment report after the activity.' : ''
  return (
    <button type="button" onClick={() => navigate(`/submissions/${s.id}`)} className="card block w-full border border-transparent p-5 text-left transition-shadow hover:border-primary-100 hover:shadow-md">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-semibold text-ink-900 [overflow-wrap:anywhere]">{s.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <ProposalBadge status={s.status} />
            {s.status === 'approved' && <ImplementationBadge status={s.implementation_status} />}
            {s.category_display && <span className="badge badge-gray text-[10px]">{s.category_display}</span>}
          </span>
          <span className="mt-2 block text-xs text-ink-500">{submitterName(s)} · {schedule(s)} · Budget {peso(s.estimated_budget)}</span>
          {s.status === 'approved' && s.implementation_status !== 'completed' && (
            <span className="mt-2 flex items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100"><span className="block h-full bg-primary-600" style={{ width: `${s.progress_percent ?? 0}%` }} /></span>
              <span className="text-[11px] text-ink-500">{s.progress_percent ?? 0}%</span>
            </span>
          )}
          {note && <span className="mt-2 block text-xs font-semibold text-primary-700">{note}</span>}
        </span>
        <ChevronRight size={16} className="mt-1 shrink-0 text-ink-400" />
      </span>
    </button>
  )
}

type View = 'proposals' | 'other' | 'policy'

const VIEWS: Record<View, { label: string; one: string; hint: string; none: string; empty: string }> = {
  proposals: { label: 'My PPAs', one: 'My PPA', hint: 'Proposed activities, from review to accomplishment report.', none: 'No PPAs yet', empty: 'Press "New PPA Proposal" to plan your first activity.' },
  other: { label: 'Accomplishment Reports (No Proposal)', one: 'Accomplishment Report (No Proposal)', hint: 'Accomplishment reports of activities done without an approved proposal.', none: 'No activity reports yet', empty: 'Press "New Accomplishment Report" for an activity you did without a proposal.' },
  policy: { label: 'Policy Reports', one: 'Policy Report', hint: 'Policies passed by your SK or organization.', none: 'No policy reports yet', empty: 'Press "New Policy Report" to send a policy.' },
}

function SubmissionCard({ submission }: { submission: Submission }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const iconNode = STATUS_ICON[submission.status] ?? <FileText size={14} className="text-gray-400" />
  const colorClass = STATUS_COLORS[submission.status] ?? 'badge-gray'
  const hasRevisionNotes = submission.status === 'revision_requested' && submission.revision_notes

  return (
    <div
      className={cn(
        'card p-5 hover:shadow-md transition-shadow border hover:border-primary-100',
        hasRevisionNotes ? 'border-orange-200 bg-orange-50/30' : 'border-transparent',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="mt-0.5 flex-shrink-0 w-8 h-8 rounded-lg bg-primary-50 flex items-center justify-center">
            {iconNode}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm text-ink-900 truncate">{submission.title}</p>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <span className={cn('badge text-[10px]', colorClass)}>
                {submission.status_display}
              </span>
              {submission.category_display && (
                <span className="badge badge-gray text-[10px]">{submission.category_display}</span>
              )}
              <span className="badge badge-gray text-[10px]">
                {submission.submitter_type === 'sk' ? 'SK' : 'Youth Org'}
              </span>
              <span className="text-[10px] text-ink-400">Submitted {formatDate(submission.submitted_at)}</span>
              {submission.updated_at !== submission.submitted_at && (
                <span className="text-[10px] text-ink-400">· Updated {formatDate(submission.updated_at)}</span>
              )}
            </div>
            {hasRevisionNotes && (
              <p className="mt-2 text-xs text-orange-700 line-clamp-2 leading-snug">
                <span className="font-semibold">Revision needed:</span> {submission.revision_notes}
              </p>
            )}
            {submission.submission_type === 'policy'
              ? <p className="mt-2 text-xs text-ink-500">{submission.policy_type}</p>
              : <ReviewStatusBar status={submission.status} />}
          </div>
        </div>
        <div className="flex flex-shrink-0 flex-col items-end gap-1.5">
          <button
            onClick={() => navigate(`/submissions/${submission.id}`)}
            className="btn-secondary btn-sm text-xs flex items-center gap-1"
          >
            View <ChevronRight size={12} />
          </button>
          <DeleteRecord sub={submission} className="text-xs" onDone={() => qc.invalidateQueries({ queryKey: ['my-submissions'] })} />
        </div>
      </div>
    </div>
  )
}

const CATEGORY_OPTS = [
  { value: '', label: 'All Categories' },
  { value: 'social_inclusion', label: 'Social Inclusion' },
  { value: 'health', label: 'Health' },
  { value: 'active_citizenship', label: 'Active Citizenship' },
  { value: 'peace_building', label: 'Peace Building' },
  { value: 'education', label: 'Education' },
  { value: 'environment', label: 'Environment' },
  { value: 'governance', label: 'Governance' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'global_mobility', label: 'Global Mobility' },
  { value: 'economic', label: 'Economic' },
]

export default function SubmissionsPage() {
  const navigate = useNavigate()
  const [query, setQuery] = useSearchParams()
  const asked = query.get('view')
  const view: View = asked === 'policy' ? 'policy' : asked === 'other' || asked === 'reports' ? 'other' : 'proposals'
  const [activeTab, setActiveTab] = useState<TabFilter>('all')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')

  const { data: submissions = [], isLoading, isError, refetch } = useQuery<Submission[]>({
    queryKey: ['my-submissions'],
    queryFn: () => submissionsApi.list(),
  })

  const proposals = submissions.filter(s => s.submission_type === 'proposal')
  const lists: Record<View, Submission[]> = {
    proposals,
    other: submissions.filter(s => s.submission_type === 'ppa'),
    policy: submissions.filter(s => s.submission_type === 'policy'),
  }
  const inView = lists[view]
  const tabs: { key: TabFilter; label: string }[] = view === 'proposals'
    ? [{ key: 'all', label: 'All' }, ...Object.entries(PROPOSAL_STATUS).map(([key, v]) => ({ key: key as TabFilter, label: v.label }))]
    : TABS.filter(t => view !== 'policy' || t.key !== 'completed')
  const filtered = inView
    .filter(s => activeTab === 'all' || s.status === activeTab)
    .filter(s => !search || s.title.toLowerCase().includes(search.toLowerCase()))
    .filter(s => view === 'policy' || !categoryFilter || (s as any).category === categoryFilter)

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">PPAs and Reports</h1>
          <p className="page-subtitle">Propose activities, follow them after approval, and report what was done</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => navigate('/submissions/new?type=policy')} className="btn-secondary btn-sm flex items-center gap-1.5">
            <Plus size={15} /> New Policy Report
          </button>
          <button onClick={() => navigate('/submissions/new?type=ppa')} className="btn-secondary btn-sm flex items-center gap-1.5">
            <Plus size={15} /> New Accomplishment Report
          </button>
          <button onClick={() => navigate('/submissions/proposal/new')} className="btn-primary btn-sm flex items-center gap-1.5">
            <Plus size={15} /> New PPA Proposal
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div role="tablist" aria-label="What to show" className="flex flex-wrap gap-1 rounded-xl bg-paper-100 p-1 sm:inline-flex">
          {(Object.keys(VIEWS) as View[]).map(key => (
            <button key={key} role="tab" aria-selected={view === key} onClick={() => { setActiveTab('all'); setQuery(key === 'proposals' ? {} : { view: key }, { replace: true }) }}
              className={cn('rounded-lg px-3 py-2 text-xs font-bold sm:text-sm', view === key ? 'bg-white text-primary-700 shadow-sm' : 'text-ink-600')}>{plural(lists[key].length, VIEWS[key].one, VIEWS[key].label)} ({lists[key].length})</button>
          ))}
        </div>
        <p className="text-sm text-ink-500">{VIEWS[view].hint}</p>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* ── Left: Submissions ─────────────────────────────────────── */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* Search + category filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                placeholder="Search by title…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="input pl-8 py-2 text-sm"
              />
            </div>
            {view !== 'policy' && <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="input py-2 text-sm sm:w-48"
            >
              {CATEGORY_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>}
          </div>

          {/* Status filter tabs */}
          <div className="flex gap-1 flex-wrap">
            {tabs.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                  activeTab === tab.key
                    ? 'bg-primary-600 text-white'
                    : 'bg-paper-100 text-ink-600 hover:bg-paper-200',
                )}
              >
                {tab.label}
                {tab.key !== 'all' && (
                  <span className="ml-1 opacity-70">
                    ({inView.filter(s => s.status === tab.key).length})
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Submissions list */}
          <div className="space-y-3">
            {filtered.length === 0 ? (
              <div className="card p-12 text-center text-ink-400">
                <FileText size={36} className="mx-auto mb-3 opacity-30" />
                <p className="font-medium text-ink-600">{inView.length ? 'Nothing matches this filter' : VIEWS[view].none}</p>
                <p className="text-sm mt-1">
                  {inView.length ? 'Try another filter.' : VIEWS[view].empty}
                </p>
              </div>
            ) : (
              filtered.map(s => view === 'proposals' ? <ProposalCard key={s.id} s={s} /> : <SubmissionCard key={s.id} submission={s} />)
            )}
          </div>
        </div>

        {/* ── Right: Calendar widget ───────────────────────────────── */}
        <div className="w-full lg:w-72 flex-shrink-0">
          <PersonalCalendarWidget />
        </div>
      </div>
    </div>
  )
}
