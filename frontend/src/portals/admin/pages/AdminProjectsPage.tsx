import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ClipboardCheck as HeroIcon, ClipboardList, FileText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { submissionsApi, type Submission } from '@/api/submissions'
import AdminHero from '@/components/ui/AdminHero'
import { cn } from '@/utils'
import PpaReviewDialog from '../components/PpaReviewDialog'
import PpaStage, { SummaryCards, inStage, useProposals } from '../components/PpaMonitoring'
import ReportReviewDialog from '../components/ReportReviewDialog'
import ReportsList, { useReports } from '../components/ReportsList'

type Section = 'review' | 'implementation' | 'accomplishment' | 'other' | 'policy'
type Area = 'ppa' | 'policy'

const PPA_SECTIONS: { key: Section; label: string }[] = [
  { key: 'review', label: '1. Proposal Review' },
  { key: 'implementation', label: '2. Implementation' },
  { key: 'accomplishment', label: '3. Accomplishment Review (Approved PPAs)' },
  { key: 'other', label: 'Activities Without Proposal' },
]
const ALL: Section[] = [...PPA_SECTIONS.map(s => s.key), 'policy']

// the list a record is waiting in; a proposal moves along the three PPA stages
function sectionOf(s: Submission): Section {
  if (s.submission_type === 'policy') return 'policy'
  if (s.submission_type === 'ppa') return 'other'
  if (!inStage(s, 'implementation')) return 'review'
  return inStage(s, 'accomplishment') ? 'accomplishment' : 'implementation'
}

const count = (n?: number) => !!n && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{n}</span>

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
  const section: Section = ALL.find(s => s === asked) ?? fromLink ?? 'review'
  const area: Area = section === 'policy' ? 'policy' : 'ppa'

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
    accomplishment: proposals.filter(s => s.implementation_status === 'completion_submitted' || s.implementation_status === 'awaiting_verification').length,
    other: pending(activities),
    policy: pending(policies),
  }
  const ppaWaiting = (waiting.review ?? 0) + (waiting.accomplishment ?? 0) + (waiting.other ?? 0)

  const AREAS: { key: Area; label: string; hint: string; icon: React.ElementType; go: Section; n?: number }[] = [
    { key: 'ppa', label: 'PPA', hint: 'Programs, projects and activities', icon: ClipboardList, go: 'review', n: ppaWaiting },
    { key: 'policy', label: 'Policy', hint: 'Policies sent by SK and organizations, for review', icon: FileText, go: 'policy', n: waiting.policy },
  ]

  return (
    <div className="space-y-5">
      <AdminHero eyebrow="Programs and content" title="Project Monitoring" description="Review and follow PPAs and policies from SK officials and youth organizations, each in its own place." icon={HeroIcon} />
      <p className="-mt-2 text-xs text-ink-500">Figures, charts and exports of what was reported are in <Link to="/admin/reports" className="font-semibold text-primary-700 underline">Reports</Link> and <Link to="/admin/analytics" className="font-semibold text-primary-700 underline">Analytics</Link>.</p>

      <div role="tablist" aria-label="What to monitor" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {AREAS.map(a => (
          <button key={a.key} role="tab" aria-selected={area === a.key} onClick={() => change({ section: a.go, review: null })}
            className={cn('flex items-center gap-3 rounded-2xl border-2 bg-white p-4 text-left transition-colors', area === a.key ? 'border-primary-600 shadow-sm' : 'border-transparent hover:border-primary-200')}>
            <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', area === a.key ? 'bg-primary-600 text-white' : 'bg-primary-50 text-primary-700')}><a.icon size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-extrabold text-ink-900">{a.label}</span>
              <span className="block text-xs text-ink-500">{a.hint}</span>
            </span>
            {count(a.n)}
          </button>
        ))}
      </div>

      {area === 'ppa' && (
        <>
          <SummaryCards />
          <div role="tablist" aria-label="PPA stage" className="flex gap-1 overflow-x-auto border-b border-ink-200">
            {PPA_SECTIONS.map(x => (
              <button key={x.key} role="tab" aria-selected={section === x.key} onClick={() => change({ section: x.key, review: null })}
                className={cn('flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold', section === x.key ? 'border-primary-600 text-primary-700' : 'border-transparent text-ink-500 hover:text-ink-800')}>
                {x.label} {count(waiting[x.key])}
              </button>
            ))}
          </div>
        </>
      )}

      {section === 'policy' ? <ReportsList key="policy" kind="policy" onOpen={open} />
        : section === 'other' ? <ReportsList key="ppa" kind="ppa" onOpen={open} />
        : <PpaStage key={section} stage={section} onOpen={open} />}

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
