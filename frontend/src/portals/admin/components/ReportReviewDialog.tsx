import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, RotateCcw, Trophy, X, XCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { Spinner } from '@/components/ui/Spinner'
import { cn, formatDateTime } from '@/utils'
import ReportDetails, { ReportBadge, isPolicy } from '../../ppa/ReportDetails'
import { DeleteRecord, Facts, History, problem, submitterName } from '../../ppa/shared'

type Action = 'acknowledge' | 'revise' | 'reject' | 'verify'

/** LYDO's window for a policy report or a report of an activity without a proposal. */
export default function ReportReviewDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<Action | null>(null)
  const [notes, setNotes] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const { data: s, isLoading, isError, refetch } = useQuery<Submission>({ queryKey: ['admin-report', id], queryFn: () => submissionsApi.get(id) })
  const refresh = () => { refetch(); qc.invalidateQueries({ queryKey: ['admin-reports'] }) }

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [])

  const run = useMutation({
    mutationFn: async (a: Action) => a === 'acknowledge' ? submissionsApi.approve(id, notes)
      : a === 'revise' ? submissionsApi.requestRevision(id, notes)
      : a === 'reject' ? submissionsApi.reject(id, notes)
      : submissionsApi.complete(id, notes),
    onSuccess: (_r, a) => {
      toast.success({ acknowledge: 'Acknowledged.', revise: 'Sent back for revision.', reject: 'Rejected.', verify: 'Verified and marked Completed.' }[a])
      setAction(null); setNotes(''); refresh()
    },
    onError: err => toast.error(problem(err)),
  })

  const policy = !!s && isPolicy(s)
  const waiting = s?.status === 'pending'
  // an activity can be verified once checked; a policy is finished when it is acknowledged
  const verifiable = !!s && (s.status === 'completion_submitted' || (!policy && (s.status === 'pending' || s.status === 'approved')))
  const needsReason = action === 'revise' || action === 'reject'
  const ask: Record<Action, string> = {
    acknowledge: `Acknowledge this ${policy ? 'policy' : 'report'}?`, revise: 'What has to be revised?', reject: 'Why is it rejected?',
    verify: 'Verify this report and mark it Completed?',
  }
  const button = (a: Action, label: string, Icon: React.ElementType, cls: string) => (
    <button type="button" onClick={() => { setAction(a); setNotes('') }} className={cn('btn-sm inline-flex items-center gap-1.5', cls)}><Icon size={14} /> {label}</button>
  )

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Review report" onMouseDown={e => e.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-paper-50 shadow-2xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-ink-100 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-ink-900 [overflow-wrap:anywhere]">{s?.title ?? 'Report'}</h2>
            {s && <div className="mt-1.5 flex flex-wrap gap-1.5"><span className="badge-blue text-[10px]">{policy ? 'Policy' : 'Accomplishment report (no proposal)'}</span><ReportBadge sub={s} /></div>}
          </div>
          <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-ink-500 hover:bg-ink-100"><X size={18} /></button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {isLoading ? <div className="flex justify-center py-12"><Spinner /></div> : isError || !s ? <p className="py-12 text-center text-sm text-ink-500">This report could not be loaded. It may have been deleted.</p> : (
            <>
              <div className="card p-5">
                <Facts items={[
                  ['Submitter', s.submitted_by_name], ['Account type', s.submitter_type === 'sk' ? 'SK Official' : 'Youth Organization Leader'],
                  ['Barangay or organization', submitterName(s)], ['Email', s.submitted_by_email], ['Submitted', formatDateTime(s.submitted_at)],
                  ['Revision asked', s.revision_notes], ['LYDO remarks', s.admin_notes],
                ]} />
              </div>
              <ReportDetails sub={s} />
              <div className="card p-5"><h3 className="mb-3 text-sm font-semibold text-ink-700">Review history</h3><History sub={s} /></div>
            </>
          )}
        </div>
        {s && (
          <footer className="border-t border-ink-100 bg-white px-5 py-3">
            {action ? (
              <div className="space-y-2">
                <label htmlFor="report-notes" className="block text-sm font-semibold text-ink-800">{ask[action]}</label>
                <textarea id="report-notes" autoFocus className="input min-h-[64px]" maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} placeholder={needsReason ? 'Required' : 'Remarks (optional)'} />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setAction(null)}>Back</button>
                  <button type="button" className="btn-primary btn-sm" disabled={run.isPending || (needsReason && !notes.trim())} onClick={() => run.mutate(action)}>{run.isPending ? 'Saving…' : 'Confirm'}</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <DeleteRecord sub={s} admin className="mr-auto" onDone={() => { qc.invalidateQueries({ queryKey: ['admin-reports'] }); onClose() }} />
                {waiting && <>
                  {button('reject', 'Reject', XCircle, 'border border-red-200 bg-red-50 text-red-700')}
                  {button('revise', 'Request Revision', RotateCcw, 'border border-orange-200 bg-orange-50 text-orange-800')}
                  {button('acknowledge', 'Acknowledge', CheckCircle2, 'bg-primary-600 text-white')}
                </>}
                {verifiable && button('verify', 'Verify and Mark Completed', Trophy, 'bg-emerald-600 text-white')}
              </div>
            )}
          </footer>
        )}
      </div>
    </div>
  )
}
