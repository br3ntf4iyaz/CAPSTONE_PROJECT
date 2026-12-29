import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { submissionsApi, type Submission } from '@/api/submissions'
import { cn } from '@/utils'
import PpaReviewDialog from '../components/PpaReviewDialog'
import PpaStage, { inStage, stageOf, useProposals } from '../components/PpaMonitoring'
import ReportReviewDialog from '../components/ReportReviewDialog'
import ReportsList, { useReports } from '../components/ReportsList'

type Section = 'review' | 'accomplishment' | 'other' | 'policy'

// review = proposals; accomplishment and other = reports (with and without a proposal). The names are used in links.
const ALL: Section[] = ['review', 'accomplishment', 'other', 'policy']
const OLD_NAMES: Record<string, Section> = { implementation: 'review', completed: 'accomplishment' }

function sectionOf(s: Submission): Section {
  if (s.submission_type === 'policy') return 'policy'
  if (s.submission_type === 'ppa') return 'other'
  return stageOf(s) === 'report' ? 'accomplishment' : 'review'
}

// how many wait for LYDO: a plain number, red only because it waits
const count = (n?: number) => !!n && <span className="text-sm font-semibold tabular-nums text-red-600">{n}</span>

export default function AdminProjectsPage() {
  const [query, setQuery] = useSearchParams()
  const asked = query.get('section')
  const reviewId = Number(query.get('review')) || null
  const { data: proposals = [] } = useProposals()
  const { data: policies = [] } = useReports('policy')
  const { data: activities = [] } = useReports('ppa')
  // a notification links here with ?review=<id>: the record says which window and which list it belongs to
  const { data: linked, isError: linkedGone } = useQuery<Submission>({ queryKey: ['admin-linked', reviewId], queryFn: () => submissionsApi.get(reviewId!), enabled: !!reviewId, retry: false })
  const fromLink: Section | null = !asked && linked ? sectionOf(linked) : null
  const section: Section = ALL.find(s => s === asked) ?? OLD_NAMES[asked ?? ''] ?? fromLink ?? 'review'

  const change = (patch: Record<string, string | null>) => setQuery(prev => {
    const next = new URLSearchParams(prev)
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v) }
    return next
  }, { replace: true })
  const open = (id: number) => change({ section, review: String(id) })
  const close = () => change({ section, review: null })

  const pending = (list: Submission[]) => list.filter(s => ['pending', 'resubmitted', 'completion_submitted'].includes(s.status)).length
  const waiting: Partial<Record<Section, number>> = {
    review: pending(proposals),
    accomplishment: proposals.filter(s => inStage(s, 'report') && ['completion_submitted', 'awaiting_verification'].includes(s.implementation_status ?? '')).length,
    other: pending(activities),
    policy: pending(policies),
  }
  const reportsWaiting = (waiting.accomplishment ?? 0) + (waiting.other ?? 0)
  const tab = section === 'review' ? 'review' : section === 'policy' ? 'policy' : 'accomplishment'
  const TABS: [Section, string, number | undefined][] = [['review', 'Proposals', waiting.review], ['accomplishment', 'Reports', reportsWaiting], ['policy', 'Policies', waiting.policy]]
  // under Reports: which of the two kinds of report. It sits with the other filters.
  const which = tab === 'accomplishment' ? (
    <select aria-label="Kind of report" className="input w-auto py-2 text-sm" value={section} onChange={e => change({ section: e.target.value, review: null })}>
      <option value="accomplishment">With a proposal{waiting.accomplishment ? ` (${waiting.accomplishment} waiting)` : ''}</option>
      <option value="other">Accomplishment reports, no proposal{waiting.other ? ` (${waiting.other} waiting)` : ''}</option>
    </select>
  ) : null

  return (
    <div className="space-y-4">
      <header>
        <h1 className="sr-only">Project Monitoring</h1>
      </header>

      <div role="tablist" aria-label="What to check" className="flex gap-1 overflow-x-auto border-b border-ink-200">
        {TABS.map(([key, label, n]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => change({ section: key, review: null })}
            className={cn('flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold', tab === key ? 'border-primary-600 text-primary-700' : 'border-transparent text-ink-500 hover:text-ink-800')}>
            {label} {count(n)}
          </button>
        ))}
      </div>

      {section === 'policy' ? <ReportsList key="policy" kind="policy" onOpen={open} />
        : section === 'other' ? <ReportsList key="ppa" kind="ppa" onOpen={open} extra={which} />
        : <PpaStage key={section} stage={section === 'review' ? 'proposal' : 'report'} onOpen={open} extra={which} />}

      {reviewId && linked?.submission_type === 'proposal' && <PpaReviewDialog id={reviewId} onClose={close} />}
      {reviewId && linked && linked.submission_type !== 'proposal' && <ReportReviewDialog id={reviewId} onClose={close} />}
      {reviewId && linkedGone && (
        <div role="status" className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-ink-700">
          That record is no longer available. <button type="button" className="btn-secondary btn-sm" onClick={close}>Close</button>
        </div>
      )}
    </div>
  )
}
