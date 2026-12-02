import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Edit3, Send } from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { cn } from '@/utils'
import ReportDetails, { ReportBadge, isPolicy } from '../../ppa/ReportDetails'
import { DeleteRecord, History, problem } from '../../ppa/shared'

/** One policy report, or report of an activity done without a proposal, as its sender follows it. */
export default function ReportView({ sub, refresh }: { sub: Submission; refresh: () => void }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const policy = isPolicy(sub)
  const steps = policy ? ['Submitted', 'Acknowledged'] : ['Submitted', 'Acknowledged', 'Verified']
  // how many steps are behind: a policy ends when LYDO acknowledges it
  const done = sub.status === 'completed' ? steps.length : sub.status === 'approved' ? 2 : sub.status === 'pending' ? 1 : 0
  const editable = sub.status === 'draft' || sub.status === 'revision_requested'
  const back = `/submissions?view=${policy ? 'policy' : 'other'}`

  const send = useMutation({
    mutationFn: () => submissionsApi.submitForReview(sub.id),
    onSuccess: () => { toast.success('Sent to LYDO.'); refresh(); qc.invalidateQueries({ queryKey: ['my-submissions'] }) },
    onError: err => toast.error(problem(err)),
  })

  const waiting: Record<string, string> = {
    pending: 'Waiting for LYDO to review it. You will be notified.',
    approved: policy ? 'LYDO acknowledged this policy. Nothing more is needed.' : 'LYDO received your report. It will be verified and marked completed.',
    completed: 'LYDO verified this report.',
    rejected: 'This report was not accepted.',
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to={back} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={15} /> Back to my {policy ? 'policy reports' : 'activity reports'}</Link>
      <header className="space-y-2">
        <div className="flex flex-wrap gap-2"><span className="badge-blue">{policy ? 'Policy' : 'Activity without proposal'}</span><ReportBadge sub={sub} /></div>
        <h1 className="page-title [overflow-wrap:anywhere]">{sub.title}</h1>
      </header>
      {sub.status !== 'rejected' && (
        <ol className="card grid gap-1 p-3" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((label, i) => (
            <li key={label} className="text-center">
              <span className={cn('mx-auto block h-1.5 rounded-full', i < done ? 'bg-emerald-500' : i === done ? 'bg-primary-600' : 'bg-ink-200')} />
              <span className={cn('mt-1.5 block text-xs', i <= done ? 'font-bold text-ink-900' : 'text-ink-500')}>{label}</span>
            </li>
          ))}
        </ol>
      )}
      {sub.status === 'revision_requested' && <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900"><p className="font-bold">LYDO asked for a revision</p><p className="mt-1 whitespace-pre-line">{sub.revision_notes}</p></div>}
      {sub.status === 'rejected' && sub.admin_notes && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p className="font-bold">Reason</p><p className="mt-1 whitespace-pre-line">{sub.admin_notes}</p></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0"><ReportDetails sub={sub} /></div>
        <aside className="space-y-4">
          <div className="card space-y-2 p-4">
            {waiting[sub.status] && <p className="text-sm text-ink-700">{waiting[sub.status]}</p>}
            {sub.admin_notes && sub.status !== 'rejected' && <p className="text-xs text-ink-600"><strong>LYDO:</strong> {sub.admin_notes}</p>}
            {editable && (
              <>
                <button type="button" className="btn-secondary w-full justify-center" onClick={() => navigate(`/submissions/new?edit=${sub.id}`)}><Edit3 size={15} /> Edit</button>
                <button type="button" className="btn-primary w-full justify-center" disabled={send.isPending} onClick={() => send.mutate()}><Send size={15} /> {sub.status === 'draft' ? 'Submit for Review' : 'Resubmit for Review'}</button>
              </>
            )}
            <DeleteRecord sub={sub} label="Delete this report" className="w-full justify-center" onDone={() => { qc.invalidateQueries({ queryKey: ['my-submissions'] }); navigate(back) }} />
          </div>
          <div className="card p-4"><h2 className="mb-3 text-sm font-bold text-ink-900">History</h2><History sub={sub} /></div>
        </aside>
      </div>
    </div>
  )
}
