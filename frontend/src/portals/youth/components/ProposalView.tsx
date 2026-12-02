import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Edit3, Send, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { cn, formatDate, formatDateTime } from '@/utils'
import { Facts, Files, History, ImplementationBadge, ProposalBadge, peso, problem, schedule, submitterName } from '../../ppa/shared'

const STEPS = ['Proposal', 'LYDO review', 'Implementation', 'Accomplishment', 'Verified']

function stage(s: Submission) {
  if (s.implementation_status === 'completed') return 5
  if (['completion_submitted', 'awaiting_verification'].includes(s.implementation_status ?? '')) return 3
  if (s.status === 'approved') return 2
  return s.status === 'draft' || s.status === 'revision_requested' ? 0 : 1
}

function Progress({ sub, done }: { sub: Submission; done: () => void }) {
  const [percent, setPercent] = useState(sub.progress_percent ?? 0)
  const [notes, setNotes] = useState(sub.progress_notes ?? '')
  const [state, setState] = useState(sub.implementation_status === 'not_started' ? 'ongoing' : sub.implementation_status ?? 'ongoing')
  const save = useMutation({
    mutationFn: () => submissionsApi.progress(sub.id, { progress_percent: percent, progress_notes: notes, ...(['not_started', 'ongoing'].includes(state) ? { implementation_status: state } : {}) }),
    onSuccess: () => { toast.success('Progress updated. LYDO was told.'); done() },
    onError: err => toast.error(problem(err)),
  })
  return (
    <section className="card space-y-3 p-5">
      <h2 className="text-base font-bold text-ink-900">Update implementation progress</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-state">Status</label>
          <select id="p-state" className="input" value={state} onChange={e => setState(e.target.value)}>
            <option value="not_started">Not Started</option>
            <option value="ongoing">Ongoing</option>
            {state === 'revision_requested' && <option value="revision_requested">Revision Requested</option>}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="p-percent">Progress: {percent}%</label>
          <input id="p-percent" type="range" min={0} max={100} step={5} value={percent} onChange={e => setPercent(Number(e.target.value))} className="w-full accent-primary-600" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="p-notes">What has been done so far?</label>
        <textarea id="p-notes" className="input min-h-[72px]" value={notes} maxLength={2000} onChange={e => setNotes(e.target.value)} />
      </div>
      <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save progress'}</button>
    </section>
  )
}

const REPORT = {
  actual_start_date: '', actual_end_date: '', actual_activities: '', actual_beneficiaries: '', outcomes_narrative: '',
  male_participants: '', female_participants: '', lgbtq_participants: '', prefer_not_say_participants: '', actual_disbursement: '',
}

function Accomplishment({ sub, done }: { sub: Submission; done: () => void }) {
  const [f, setF] = useState(() => Object.fromEntries(Object.keys(REPORT).map(k => {
    const v = (sub as any)[k]
    return [k, v === null || v === undefined || (!sub.completion_submitted_at && k.endsWith('participants')) ? '' : String(v)]
  })) as typeof REPORT)
  const set = (k: keyof typeof REPORT) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  const total = ['male_participants', 'female_participants', 'lgbtq_participants', 'prefer_not_say_participants'].reduce((n, k) => n + (Number((f as any)[k]) || 0), 0)
  const send = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      Object.entries(f).forEach(([k, v]) => fd.append(k, v))
      return submissionsApi.submitCompletion(sub.id, fd)
    },
    onSuccess: () => { toast.success('Accomplishment report sent to LYDO.'); done() },
    onError: err => toast.error(problem(err)),
  })
  const num = (k: keyof typeof REPORT, label: string) => (
    <div><label className="label" htmlFor={`r-${k}`}>{label}</label><input id={`r-${k}`} type="number" min={0} inputMode="numeric" className="input" value={f[k]} onChange={set(k)} /></div>
  )
  const text = (k: keyof typeof REPORT, label: string, placeholder: string) => (
    <div><label className="label" htmlFor={`r-${k}`}>{label} <span className="text-red-600">*</span></label><textarea id={`r-${k}`} className="input min-h-[80px]" maxLength={5000} placeholder={placeholder} value={f[k]} onChange={set(k)} /></div>
  )
  return (
    <section id="accomplishment" className="card space-y-4 p-5">
      <div>
        <h2 className="text-base font-bold text-ink-900">Accomplishment report</h2>
        <p className="text-sm text-ink-600">Send this after the activity has been done. The title, category, objectives and beneficiaries come from your approved proposal.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="r-start">Actual implementation date <span className="text-red-600">*</span></label><input id="r-start" type="date" className="input" value={f.actual_start_date} onChange={set('actual_start_date')} /></div>
        <div><label className="label" htmlFor="r-end">Actual end date</label><input id="r-end" type="date" className="input" value={f.actual_end_date} min={f.actual_start_date || undefined} onChange={set('actual_end_date')} /></div>
      </div>
      {text('actual_activities', 'Actual activities conducted', 'What took place?')}
      {text('actual_beneficiaries', 'Actual beneficiaries', 'Who benefited?')}
      {text('outcomes_narrative', 'Actual outcomes and accomplishments', 'What was achieved, compared with what was expected?')}
      <fieldset>
        <legend className="label">Actual participants <span className="text-red-600">*</span> <span className="font-normal text-ink-500">(total {total})</span></legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {num('male_participants', 'Male')}{num('female_participants', 'Female')}{num('lgbtq_participants', 'LGBT+')}{num('prefer_not_say_participants', 'Prefer not to say')}
        </div>
      </fieldset>
      <div className="sm:max-w-xs">
        <label className="label" htmlFor="r-spent">Actual expenditure (₱) <span className="text-red-600">*</span></label>
        <input id="r-spent" type="number" min={0} step="0.01" inputMode="decimal" className="input" value={f.actual_disbursement} onChange={set('actual_disbursement')} />
        <p className="mt-1 text-xs text-ink-500">Proposed: {peso(sub.estimated_budget)}</p>
      </div>
      <div>
        <p className="label">Evidence <span className="text-red-600">*</span> <span className="font-normal text-ink-500">(at least one)</span></p>
        <Files sub={sub} kinds={['completion_photo', 'attendance', 'completion_document', 'progress_photo']} onChange={done} empty="No photographs or documents yet."
          upload={[
            { kind: 'completion_photo', label: 'Photographs', accept: '.jpg,.jpeg,.png,.webp' },
            { kind: 'attendance', label: 'Attendance sheet', accept: '.pdf,.doc,.docx,.jpg,.jpeg,.png' },
            { kind: 'completion_document', label: 'Other document', accept: '.pdf,.doc,.docx,.jpg,.jpeg,.png' },
          ]} />
      </div>
      <button type="button" className="btn-primary w-full justify-center sm:w-auto" disabled={send.isPending} onClick={() => send.mutate()}><Send size={15} /> {send.isPending ? 'Sending…' : 'Submit accomplishment report'}</button>
    </section>
  )
}

/** One PPA of an SK official or youth organization leader, from proposal to verified completion. */
export default function ProposalView({ sub, userId, refresh }: { sub: Submission; userId?: number; refresh: () => void }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const mine = sub.submitted_by === userId
  const impl = sub.implementation_status ?? ''
  const open = sub.status === 'approved' && ['not_started', 'ongoing', 'revision_requested'].includes(impl) && !!sub.can_work_on
  const at = stage(sub)
  const done = () => { refresh(); qc.invalidateQueries({ queryKey: ['my-submissions'] }) }

  const act = useMutation({
    mutationFn: (what: 'submit' | 'cancel' | 'delete') =>
      what === 'submit' ? submissionsApi.submitForReview(sub.id) : what === 'cancel' ? submissionsApi.cancel(sub.id, reason) : submissionsApi.remove(sub.id),
    onSuccess: (_r, what) => {
      toast.success(what === 'submit' ? 'Sent to LYDO.' : what === 'cancel' ? 'PPA cancelled.' : 'Draft deleted.')
      if (what === 'delete') { qc.invalidateQueries({ queryKey: ['my-submissions'] }); navigate('/submissions') } else { setCancelling(false); done() }
    },
    onError: err => toast.error(problem(err)),
  })

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to="/submissions" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={15} /> Back to my PPAs</Link>
      <header className="space-y-2">
        <div className="flex flex-wrap gap-2"><span className="badge-blue">PPA Proposal</span><ProposalBadge status={sub.status} /><ImplementationBadge status={sub.status === 'approved' ? impl : ''} /></div>
        <h1 className="page-title [overflow-wrap:anywhere]">{sub.title}</h1>
        <p className="page-subtitle">{submitterName(sub)} · {sub.category_display || 'No category yet'}</p>
      </header>

      {!['rejected', 'cancelled'].includes(sub.status) && (
        <ol className="card grid grid-cols-5 gap-1 p-3">
          {STEPS.map((label, i) => (
            <li key={label} className="text-center">
              <span className={cn('mx-auto block h-1.5 rounded-full', i < at ? 'bg-emerald-500' : i === at ? 'bg-primary-600' : 'bg-ink-200')} />
              <span className={cn('mt-1.5 block text-[10px] leading-tight sm:text-xs', i <= at ? 'font-bold text-ink-900' : 'text-ink-500')}>{label}</span>
            </li>
          ))}
        </ol>
      )}

      {sub.status === 'revision_requested' && <Note tone="orange" title="LYDO asked for a revision" text={sub.revision_notes} />}
      {sub.status === 'rejected' && <Note tone="red" title="Not approved" text={sub.admin_notes} />}
      {impl === 'revision_requested' && <Note tone="orange" title="LYDO asked you to correct the accomplishment report" text={sub.completion_notes} />}
      {['completion_submitted', 'awaiting_verification'].includes(impl) && <Note tone="blue" title={impl === 'awaiting_verification' ? 'LYDO received your report and is verifying it' : 'Your accomplishment report is with LYDO'} text="" />}
      {impl === 'completed' && <Note tone="green" title={`Verified and completed${sub.completed_at ? ` on ${formatDate(sub.completed_at)}` : ''}`} text={sub.completion_notes} />}
      {sub.status === 'approved' && sub.program_published === false && <p className="text-xs text-ink-500">This approved PPA is recorded in the Programs registry. LYDO decides when it is shown to the public.</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-5">
          {open && <Progress key={`${sub.progress_updated_at}-${impl}`} sub={sub} done={done} />}
          {open && <Accomplishment sub={sub} done={done} />}
          {sub.completion_submitted_at && !open && (
            <section className="card space-y-4 p-5">
              <h2 className="text-base font-bold text-ink-900">Accomplishment report</h2>
              <Facts items={[
                ['Actual implementation', schedule({ start_date: sub.actual_start_date, end_date: sub.actual_end_date })],
                ['Actual participants', `${sub.actual_participants ?? 0} (expected ${sub.expected_participants ?? '—'})`],
                ['Actual expenditure', `${peso(sub.actual_disbursement)} (proposed ${peso(sub.estimated_budget)})`],
                ['Sent', formatDateTime(sub.completion_submitted_at)],
                ['Activities conducted', sub.actual_activities], ['Beneficiaries', sub.actual_beneficiaries], ['Outcomes and accomplishments', sub.outcomes_narrative],
              ]} />
              <Files sub={sub} kinds={['completion_photo', 'attendance', 'completion_document', 'progress_photo']} onChange={done} />
            </section>
          )}
          <section className="card space-y-4 p-5">
            <h2 className="text-base font-bold text-ink-900">The proposal</h2>
            <Facts items={[
              ['Proposed schedule', schedule(sub)], ['Location or venue', sub.location], ['Proposed budget', peso(sub.estimated_budget)], ['Expected participants', sub.expected_participants],
              ['Target beneficiaries', sub.target_beneficiaries], ['Responsible', sub.responsible], ['ABYIP reference', sub.abyip_reference_code], ['Submitted by', sub.submitted_by_name],
              ['Description', sub.description], ['Objectives', sub.objectives], ['Expected outcomes', sub.expected_result],
            ]} />
            <div>
              <p className="label">Supporting documents</p>
              <Files sub={sub} kinds={['main_proposal', 'supporting']} onChange={done} />
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-2 p-4">
            {mine && ['draft', 'revision_requested'].includes(sub.status) && (
              <>
                <Link to={`/submissions/proposal/new?edit=${sub.id}`} className="btn-secondary w-full justify-center"><Edit3 size={15} /> Edit proposal</Link>
                <button type="button" className="btn-primary w-full justify-center" disabled={act.isPending} onClick={() => act.mutate('submit')}><Send size={15} /> {sub.status === 'draft' ? 'Submit for Review' : 'Resubmit for Review'}</button>
              </>
            )}
            {mine && sub.status === 'draft' && (
              <button type="button" className="btn-sm w-full justify-center text-red-600 hover:bg-red-50" onClick={async () => { if (await confirmDialog({ title: 'Delete this draft?', description: 'It has not been sent to LYDO.', confirmLabel: 'Delete', tone: 'danger' })) act.mutate('delete') }}><Trash2 size={14} /> Delete draft</button>
            )}
            {mine && ['pending', 'resubmitted', 'revision_requested', 'approved'].includes(sub.status) && impl !== 'completed' && (
              cancelling ? (
                <div className="space-y-2">
                  <textarea aria-label="Reason for cancelling" className="input min-h-[70px]" placeholder="Why is it cancelled?" value={reason} onChange={e => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="button" className="btn-secondary btn-sm flex-1 justify-center" onClick={() => setCancelling(false)}>Keep it</button>
                    <button type="button" className="btn-sm flex-1 justify-center bg-red-600 text-white" disabled={!reason.trim() || act.isPending} onClick={() => act.mutate('cancel')}>Cancel PPA</button>
                  </div>
                </div>
              ) : <button type="button" className="btn-sm w-full justify-center text-red-600 hover:bg-red-50" onClick={() => setCancelling(true)}>Cancel this PPA</button>
            )}
            <Facts items={[
              ['Submitted', sub.status === 'draft' ? 'Not yet' : formatDateTime(sub.submitted_at)],
              ['Received by LYDO', sub.received_at ? formatDateTime(sub.received_at) : ''],
              ['Approved', sub.approved_at ? formatDateTime(sub.approved_at) : ''],
              ['Progress', sub.status === 'approved' ? `${sub.progress_percent ?? 0}%` : ''],
            ]} />
          </div>
          <div className="card p-4">
            <h2 className="mb-3 text-sm font-bold text-ink-900">History</h2>
            <History sub={sub} />
          </div>
        </aside>
      </div>
    </div>
  )
}

function Note({ tone, title, text }: { tone: 'orange' | 'red' | 'blue' | 'green'; title: string; text?: string }) {
  const cls = { orange: 'border-orange-200 bg-orange-50 text-orange-900', red: 'border-red-200 bg-red-50 text-red-900', blue: 'border-sky-200 bg-sky-50 text-sky-900', green: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tone]
  return <div className={cn('rounded-2xl border p-4 text-sm', cls)}><p className="font-bold">{title}</p>{text && <p className="mt-1 whitespace-pre-line">{text}</p>}</div>
}
