import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Inbox, RotateCcw, Trophy, X, XCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { Spinner } from '@/components/ui/Spinner'
import { cn, formatDateTime } from '@/utils'
import { Facts, Files, History, ImplementationBadge, ProposalBadge, peso, problem, schedule, submitterName } from '../../ppa/shared'

type Action = 'approve' | 'revise' | 'reject' | 'acknowledge' | 'reviseReport' | 'verify' | 'cancel'

const NEEDS_REASON: Action[] = ['revise', 'reject', 'reviseReport', 'cancel']
const ASK: Record<Action, string> = {
  approve: 'Approve this proposal? You can add conditions the SK must follow. It will be recorded in the Programs registry, not yet public.',
  revise: 'What has to be revised?', reject: 'Why is it rejected?', acknowledge: 'Acknowledge that the report was received?',
  reviseReport: 'What has to be corrected or added to the report?', verify: 'Verify the report and mark the PPA Completed? This cannot be undone.', cancel: 'Why is this PPA cancelled?',
}
const DONE: Record<Action, string> = {
  approve: 'Proposal approved.', revise: 'Sent back for revision.', reject: 'Proposal rejected.', acknowledge: 'Receipt acknowledged.',
  reviseReport: 'Report sent back for revision.', verify: 'Verified and marked Completed.', cancel: 'PPA cancelled.',
}

/** Everything LYDO needs to decide on one PPA, in one window. */
export default function PpaReviewDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<Action | null>(null)
  const [notes, setNotes] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const { data: s, isLoading, isError, refetch } = useQuery<Submission>({ queryKey: ['admin-ppa', id], queryFn: () => submissionsApi.get(id) })

  const refresh = () => { refetch(); qc.invalidateQueries({ queryKey: ['admin-ppas'] }); qc.invalidateQueries({ queryKey: ['ppa-monitoring'] }) }

  // opening a proposal that was just sent tells the submitter LYDO has it (the server notes it once)
  useEffect(() => {
    if (s && s.submission_type === 'proposal' && ['pending', 'resubmitted'].includes(s.status) && !s.received_at) submissionsApi.receive(s.id).then(refresh).catch(() => {})
  }, [s?.id, s?.status, s?.received_at])

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [])

  const run = useMutation({
    mutationFn: async (a: Action) => {
      if (a === 'approve') return submissionsApi.approve(id, notes)
      if (a === 'revise') return submissionsApi.requestRevision(id, notes)
      if (a === 'reject') return submissionsApi.reject(id, notes)
      if (a === 'acknowledge') return submissionsApi.acknowledge(id, notes)
      if (a === 'reviseReport') return submissionsApi.requestReportRevision(id, notes)
      if (a === 'verify') return submissionsApi.verify(id, notes)
      return submissionsApi.cancel(id, notes)
    },
    onSuccess: (_r, a) => { toast.success(DONE[a]); setAction(null); setNotes(''); refresh() },
    onError: err => toast.error(problem(err)),
  })

  const waiting = s && ['pending', 'resubmitted'].includes(s.status)
  const impl = s?.implementation_status ?? ''
  const reportIn = s?.status === 'approved' && ['completion_submitted', 'awaiting_verification'].includes(impl)

  const button = (a: Action, label: string, Icon: React.ElementType, cls: string) => (
    <button type="button" onClick={() => { setAction(a); setNotes('') }} className={cn('btn-sm inline-flex items-center gap-1.5', cls)}><Icon size={14} /> {label}</button>
  )

  const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="rounded-2xl border border-ink-100 p-4">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-primary-700">{title}</h3>
      {children}
    </section>
  )

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Review PPA" onMouseDown={e => e.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-ink-900 [overflow-wrap:anywhere]">{s?.title ?? 'PPA'}</h2>
            {s && <div className="mt-1.5 flex flex-wrap gap-1.5"><ProposalBadge status={s.status} />{s.status === 'approved' && <ImplementationBadge status={impl} />}<span className="badge badge-gray text-[10px]">{s.category_display || 'No category'}</span></div>}
          </div>
          <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-ink-500 hover:bg-ink-100"><X size={18} /></button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          {isLoading ? <div className="flex justify-center py-12"><Spinner /></div> : isError || !s ? <p className="py-12 text-center text-sm text-ink-500">This PPA could not be loaded.</p> : (
            <>
              <Block title="Submission">
                <Facts items={[
                  ['Submitter', s.submitted_by_name], ['Account type', s.submitter_type === 'sk' ? 'SK Official' : 'Youth Organization Leader'],
                  ['Barangay or organization', submitterName(s)], ['Email', s.submitted_by_email], ['Submitted', formatDateTime(s.submitted_at)],
                  ['Approved', s.approved_at ? formatDateTime(s.approved_at) : ''], ['Programs registry', s.registry_program ? (s.program_published ? 'Recorded and published' : 'Recorded, not published') : ''],
                  ['Progress', s.status === 'approved' ? `${s.progress_percent ?? 0}%${s.progress_notes ? ` · ${s.progress_notes}` : ''}` : ''],
                ]} />
              </Block>
              {s.completion_submitted_at && (
                <Block title="Accomplishment report (proposed against actual)">
                  <Facts items={[
                    ['Approved schedule', schedule(s)], ['Actual implementation', schedule({ start_date: s.actual_start_date, end_date: s.actual_end_date })],
                    ['Expected participants', s.expected_participants], ['Actual participants', `${s.actual_participants ?? 0} (M ${s.male_participants ?? 0}, F ${s.female_participants ?? 0}, LGBT+ ${s.lgbtq_participants ?? 0}, other ${s.prefer_not_say_participants ?? 0})`],
                    ['Proposed budget', peso(s.estimated_budget)], ['Actual expenditure', peso(s.actual_disbursement)],
                    ['Approved objectives', s.objectives], ['Actual activities conducted', s.actual_activities],
                    ['Actual beneficiaries', s.actual_beneficiaries], ['Actual outcomes and accomplishments', s.outcomes_narrative], ['Note with the report', s.report_note],
                  ]} />
                  <p className="label mt-3">Photographs, attendance sheets and documents</p>
                  <Files sub={s} kinds={['completion_photo', 'attendance', 'completion_document', 'progress_photo']} onChange={refresh} />
                </Block>
              )}
              <Block title="Proposal">
                <Facts items={[
                  ['Proposed schedule', schedule(s)], ['Location or venue', s.location], ['Proposed budget', peso(s.estimated_budget)], ['Expected participants', s.expected_participants],
                  ['Target beneficiaries', s.target_beneficiaries], ['Responsible', s.responsible], ['ABYIP reference', s.abyip_reference_code],
                  ['Description', s.description], ['Objectives', s.objectives], ['Expected outcomes', s.expected_result], ['Note to LYDO', s.submitter_note],
                ]} />
                <p className="label mt-3">Supporting documents</p>
                <Files sub={s} kinds={['main_proposal', 'supporting']} onChange={refresh} />
              </Block>
              {(s.revision_notes || s.admin_notes || s.approval_conditions || s.completion_notes) && (
                <Block title="Previous review comments">
                  <Facts items={[['Revision asked', s.revision_notes], ['Approved on these conditions', s.approval_conditions], ['On the proposal decision', s.admin_notes], ['On the accomplishment report', s.completion_notes]]} />
                </Block>
              )}
              <Block title="Revision and approval history"><History sub={s} /></Block>
            </>
          )}
        </div>

        {s && (waiting || reportIn || (s.status === 'approved' && impl !== 'completed')) && (
          <footer className="border-t border-ink-100 bg-paper-50 px-5 py-3">
            {action ? (
              <div className="space-y-2">
                <label htmlFor="ppa-notes" className="block text-sm font-semibold text-ink-800">{ASK[action]}</label>
                <textarea id="ppa-notes" autoFocus className="input min-h-[64px]" maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} placeholder={NEEDS_REASON.includes(action) ? 'Required' : action === 'approve' ? 'Conditions (optional), for example: keep to the approved budget' : 'Remarks (optional)'} />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setAction(null)}>Back</button>
                  <button type="button" className="btn-primary btn-sm" disabled={run.isPending || (NEEDS_REASON.includes(action) && !notes.trim())} onClick={() => run.mutate(action)}>{run.isPending ? 'Saving…' : 'Confirm'}</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap justify-end gap-2">
                {waiting && <>
                  {button('reject', 'Reject Proposal', XCircle, 'border border-red-200 bg-red-50 text-red-700')}
                  {button('revise', 'Request Revision', RotateCcw, 'border border-orange-200 bg-orange-50 text-orange-800')}
                  {button('approve', 'Approve Proposal', CheckCircle2, 'bg-primary-600 text-white')}
                </>}
                {reportIn && <>
                  {button('reviseReport', 'Request Revision', RotateCcw, 'border border-orange-200 bg-orange-50 text-orange-800')}
                  {impl === 'completion_submitted' && button('acknowledge', 'Acknowledge Receipt', Inbox, 'border border-primary-200 bg-white text-primary-700')}
                  {button('verify', 'Verify and Mark Completed', Trophy, 'bg-emerald-600 text-white')}
                </>}
                {s.status === 'approved' && !reportIn && impl !== 'completed' && button('cancel', 'Cancel PPA', XCircle, 'text-red-600 hover:bg-red-50')}
              </div>
            )}
          </footer>
        )}
      </div>
    </div>
  )
}
