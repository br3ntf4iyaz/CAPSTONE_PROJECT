import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Flag, History, MessageSquare, Save, ShieldAlert, ShieldCheck, ShieldX, Trash2, UserCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { REPORT_COLORS, REPORT_STATUSES, STATUSES, feedbackApi, refusal, type AdminFeedbackDetail, type Report, type ReportStatus, type SanctionRecord } from '@/api/userFeedback'
import { Body, ReportDialog } from '@/components/feedback/Parts'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { useAuthStore } from '@/store/authStore'
import { cn, formatDateTime } from '@/utils'
import { countOf } from '@/utils/plural'
import ModerationDialog, { type ModerationAction } from './ModerationDialog'

export function Fields({ rows }: { rows: (readonly [string, React.ReactNode])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-ink-500">{k}</dt><dd className="break-words font-semibold text-ink-900">{v}</dd></div>)}
    </dl>
  )
}

const TONES = {
  blue: ['border-primary-200', 'border-primary-200 bg-primary-50 text-primary-800'],
  red: ['border-red-300', 'border-red-200 bg-red-100 text-red-800'],
  amber: ['border-amber-300', 'border-amber-200 bg-amber-100 text-amber-900'],
} as const

/** One part of the review: a white panel under its own coloured heading. */
function Section({ title, icon: Icon, children, tone = 'blue' }: { title: string; icon?: React.ElementType; children: React.ReactNode; tone?: keyof typeof TONES }) {
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-white', TONES[tone][0])}>
      <h4 className={cn('flex items-center gap-1.5 border-b px-3 py-2 text-xs font-bold uppercase tracking-wide sm:px-4', TONES[tone][1])}>{Icon && <Icon size={14} />}{title}</h4>
      <div className="space-y-2 p-3 sm:p-4">{children}</div>
    </section>
  )
}

/** One report: who reported, who was reported, why; and its way through review. */
export function ReportCard({ report, onOpen }: { report: Report; onOpen?: () => void }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState<ReportStatus>(report.status)
  const [note, setNote] = useState(report.admin_note)
  useEffect(() => { setStatus(report.status); setNote(report.admin_note) }, [report.status, report.admin_note])
  const save = useMutation({
    mutationFn: () => feedbackApi.updateReport(report.id, { status, admin_note: note.trim() }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['feedback'] }); qc.invalidateQueries({ queryKey: ['admin-todo'] }); toast.success('Report updated') },
    onError: e => toast.error(refusal(e, 'The report could not be updated.')),
  })
  const changed = status !== report.status || note.trim() !== report.admin_note
  return (
    <div className="space-y-2 rounded-xl border border-ink-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', REPORT_COLORS[report.status])}>{report.status_label}</span>
        <span className="text-sm font-bold text-ink-900">{report.reason_label}</span>
        <span className="ml-auto text-xs text-ink-400">Report #{report.id} · {formatDateTime(report.created_at)}</span>
      </div>
      <Fields rows={[
        ['Reported feedback', `#${report.feedback} ${report.feedback_subject}`],
        ['Reported user (sender)', `${report.reported_user_name}${report.reported_user_email ? ` · ${report.reported_user_email}` : ''}`],
        ['Reported by', `${report.reporter_name}${report.reporter_email ? ` · ${report.reporter_email}` : ''}`],
        ['Last handled by', report.handled_by_name ? `${report.handled_by_name} · ${formatDateTime(report.handled_at!)}` : ''],
      ]} />
      <p className="whitespace-pre-line break-words rounded-lg bg-paper-100 p-2.5 text-sm text-ink-800">{report.description}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select aria-label={`Status of report ${report.id}`} className="input text-sm sm:w-52" value={status} onChange={e => setStatus(e.target.value as ReportStatus)}>
          {REPORT_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input aria-label={`Note on report ${report.id}`} className="input flex-1 text-sm" maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Administrative note (what was checked or done)" />
        <button type="button" disabled={!changed || save.isPending} onClick={() => save.mutate()} className="btn-primary btn-sm justify-center"><Save size={13} /> Save</button>
      </div>
      {onOpen && <button type="button" onClick={onOpen} className="text-xs font-semibold text-primary-700 hover:underline">Open the feedback and the full context</button>}
    </div>
  )
}

export function SanctionLine({ s, onDelete }: { s: SanctionRecord; onDelete?: () => void }) {
  return (
    <li className="relative rounded-lg border border-ink-100 bg-white p-2.5 pr-10 text-sm">
      {onDelete && !s.in_force && (
        <button type="button" onClick={onDelete} aria-label="Delete this line of the history" title="Delete this line of the history"
          className="absolute right-2 top-2 rounded-md p-1.5 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
      )}
      <p className="font-semibold text-ink-900">{s.action_label}{s.in_force ? ' (in force)' : ''}{s.features.length ? `: ${s.features.join(', ').toLowerCase()}` : ''}</p>
      <p className="break-words text-ink-700">{s.reason}</p>
      <p className="text-xs text-ink-500">
        By {s.by || 'a former admin'} · {formatDateTime(s.created_at)} · {s.action === 'restore' ? 'restore' : s.duration_days ? `${s.duration_days} day(s)` : 'until restored'}
        {s.feedback_ref ? ` · feedback #${s.feedback_ref}` : ''}{s.lifted_by ? ` · lifted by ${s.lifted_by}` : ''}
      </p>
      <p className="text-xs text-ink-500">{s.previous_status} → {s.new_status}</p>
    </li>
  )
}

export default function FeedbackDetail({ id }: { id: number }) {
  const qc = useQueryClient()
  const auth = useAuthStore()
  const q = useQuery({ queryKey: ['feedback', 'detail', id], queryFn: () => feedbackApi.one<AdminFeedbackDetail>(id), refetchInterval: 20_000 })
  const [response, setResponse] = useState<string | null>(null)
  const [action, setAction] = useState<ModerationAction | null>(null)
  const [reporting, setReporting] = useState(false)

  const update = useMutation({
    mutationFn: (data: Parameters<typeof feedbackApi.update>[1]) => feedbackApi.update(id, data),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['feedback'] })
      qc.invalidateQueries({ queryKey: ['admin-todo'] })
      if (v.response !== undefined) { setResponse(null); toast.success('Response sent to the sender') } else toast.success('Status updated')
    },
    onError: e => toast.error(refusal(e, 'It could not be saved.')),
  })

  const [params, setParams] = useSearchParams()
  const erase = (subject: string, reports: number) => confirmDialog({
    title: 'Delete this feedback?',
    description: `Feedback #${id} “${subject}” will be deleted for good${reports ? `, with its ${countOf(reports, 'report')}` : ''}, and so will the lines of the sender’s account history that came from it (a restriction or suspension still in force stays). The sender and the recipient will no longer see it. This cannot be undone. The deletion is written in the audit log.`,
    confirmLabel: 'Delete Feedback', cancelLabel: 'Cancel', tone: 'danger', icon: 'trash', busyLabel: 'Deleting…',
    onConfirm: async () => {
      try { await feedbackApi.purge(id) } catch (e) { throw new Error(refusal(e, 'It could not be deleted.')) }
      if (params.get('feedback') === String(id)) { const next = new URLSearchParams(params); next.delete('feedback'); setParams(next, { replace: true }) }
      // everything but the deleted message itself, which no longer has anything to answer with
      await qc.invalidateQueries({ predicate: query => query.queryKey[0] === 'feedback' && !(['detail', 'linked'].includes(query.queryKey[1] as string) && query.queryKey[2] === id) })
      qc.invalidateQueries({ queryKey: ['admin-todo'] })
      toast.success('Feedback deleted')
    },
  })

  /** Lines of the account's history, deleted for good after a confirmation. Not the ones in force: restore the account first. */
  const eraseHistory = (accountId: number, who: string, lines?: SanctionRecord) => confirmDialog({
    title: lines ? 'Delete this line of the history?' : 'Delete the whole history?',
    description: lines
      ? `“${lines.action_label}” of ${who} will be deleted for good. This cannot be undone. The deletion is written in the audit log.`
      : `Every line of the moderation history of ${who} that is no longer in force will be deleted for good. This cannot be undone. The deletion is written in the audit log.`,
    confirmLabel: lines ? 'Delete Line' : 'Delete History', cancelLabel: 'Cancel', tone: 'danger', icon: 'trash', busyLabel: 'Deleting…',
    onConfirm: async () => {
      try { await apiClient.delete(`/auth/admin/moderation/${accountId}/`, { data: lines ? { ids: [lines.id] } : {} }) } catch (e) { throw new Error(refusal(e, 'It could not be deleted.')) }
      await qc.invalidateQueries({ queryKey: ['feedback'] })
      qc.invalidateQueries({ queryKey: ['moderation'] })
      toast.success('Deleted')
    },
  })

  if (q.isLoading) return <PageSpinner />
  if (q.isError || !q.data) return <QueryError onRetry={() => q.refetch()} />
  const fb = q.data
  const account = fb.sender_account
  const history = fb.sender_history
  const answer = response ?? fb.response
  const canModerate = !!account && account.id !== auth.user?.id && (account.role === 'youth' || auth.user?.role === 'super_admin')
  const position = fb.sender_position ? `${fb.sender_position}${fb.sender_position_source === 'profile' ? ' (written in the profile; not found in the official records)' : ''}`
    : fb.sender_type === 'sk' ? 'Not found in the SK Officials records' : ''
  const changed = account && (account.name !== fb.sender_name || account.email !== fb.sender_email || account.barangay !== fb.sender_barangay)

  return (
    <div className="space-y-3">
      <Section title="Verified sender, as recorded when it was sent" icon={UserCheck}>
        <Fields rows={[
          ['Complete name', fb.sender_name || 'Not recorded'], ['Registered email', fb.sender_email], ['Username', fb.sender_username],
          ['User ID', fb.sender_ref ? `#${fb.sender_ref}` : ''], ['Account type', fb.sender_type_display], ['Position', position],
          ['Barangay', fb.sender_barangay], ['Organization', fb.sender_organization], ['Organization registration no.', fb.sender_details.registration_number],
          ['Submitted', formatDateTime(fb.created_at)], ['Name hidden from the recipient', fb.is_anonymous ? 'Yes, at the sender’s request' : ''],
        ]} />
        {fb.sender_details.copied_later && <p className="text-xs text-amber-700">This feedback is older than the sender records: these details were copied from the account when the system was updated.</p>}
        {account ? (
          <p className="text-xs text-ink-600">Account today: <strong>{account.status}</strong> · identity verification {account.identity_verification}
            {changed ? ` · now ${account.name}, ${account.email}${account.barangay ? `, ${account.barangay}` : ''}` : ''}</p>
        ) : <p className="text-xs text-ink-600">The account no longer exists; the record of the sender is kept.</p>}
        {fb.deleted_by_sender_at && <p className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-900">The sender deleted this from their inbox on {formatDateTime(fb.deleted_by_sender_at)}. The record is kept for review.</p>}
      </Section>

      <Section title={`Feedback #${fb.id}`} icon={MessageSquare}>
        <Fields rows={[
          ['Recipient category', `Feedback for ${fb.recipient_display}`],
          ['About', fb.recipient === 'sk' ? [fb.target_official && `${fb.target_official} (${fb.target_official_position})`, fb.barangay_name && `SK ${fb.barangay_name}`].filter(Boolean).join(', ') : fb.organization_name],
          ['Type', fb.category_display], ['Rating', fb.rating ? `${fb.rating} / 5` : ''],
        ]} />
        <Body fb={{ ...fb, response: '' }} />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-ink-500">Status:</span>
          {STATUSES.map(([key, label]) => (
            <button key={key} type="button" disabled={fb.status === key || update.isPending} onClick={() => update.mutate({ status: key })}
              className={cn('rounded-lg border px-3 py-1.5 text-xs font-semibold', fb.status === key ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-400 disabled:opacity-50')}>{label}</button>
          ))}
          <button type="button" onClick={() => setReporting(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"><Flag size={13} /> Report</button>
        </div>
        <div>
          <label className="label" htmlFor={`response-${fb.id}`}>Response to the sender</label>
          <textarea id={`response-${fb.id}`} rows={3} maxLength={2000} className="input w-full resize-none text-sm" value={answer} onChange={e => setResponse(e.target.value)} placeholder="The sender reads this in their Feedback Inbox." />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-400">{fb.responded_at ? `Last response ${formatDateTime(fb.responded_at)}` : 'No response yet'}</p>
            <button type="button" disabled={response === null || response.trim() === fb.response || update.isPending} onClick={() => update.mutate({ response: answer.trim() })} className="btn-primary btn-sm text-xs">Send response</button>
          </div>
        </div>
      </Section>

      <Section title={`Reports on this feedback (${fb.reports.length})`} icon={Flag} tone={fb.reports.length ? 'red' : 'blue'}>
        {fb.reports.length ? fb.reports.map(r => <ReportCard key={r.id} report={r} />) : <p className="text-sm text-ink-500">Not reported.</p>}
      </Section>

      <Section title="History of the sender’s account" icon={History} tone="amber">
        {history ? (
          <>
            <p className="text-sm text-ink-700">{history.feedback_sent} feedback sent · {history.reports_total} report(s) on their feedback in all</p>
            {history.reports.length > 0 && (
              <ul className="space-y-1 text-sm text-ink-700">
                {history.reports.map(r => <li key={r.id}>• #{r.feedback} “{r.feedback_subject}”: {r.reason_label} ({r.status_label}), reported by {r.reporter_name}</li>)}
              </ul>
            )}
            {history.moderation.length ? <ul className="space-y-1.5">{history.moderation.map(s => <SanctionLine key={s.id} s={s} onDelete={canModerate ? () => eraseHistory(account!.id, account!.name, s) : undefined} />)}</ul> : <p className="text-sm text-ink-500">No restriction or suspension so far.</p>}
          </>
        ) : <p className="text-sm text-ink-500">Not available.</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          {canModerate && (<>
            <button type="button" onClick={() => setAction('restrict')} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"><ShieldAlert size={13} /> Restrict account</button>
            <button type="button" onClick={() => setAction('suspend')} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"><ShieldX size={13} /> Suspend account</button>
            {account!.sanctions_in_force.length > 0 && <button type="button" onClick={() => setAction('restore')} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"><ShieldCheck size={13} /> Restore account</button>}
          </>)}
          {canModerate && history && history.moderation.some(s => !s.in_force) && (
            <button type="button" onClick={() => eraseHistory(account!.id, account!.name)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"><History size={13} /> Delete history</button>
          )}
          <button type="button" onClick={() => erase(fb.subject, fb.reports.length)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-600 bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"><Trash2 size={13} /> Delete feedback</button>
        </div>
      </Section>

      {action && account && <ModerationDialog action={action} subject={{ account, position: fb.sender_position, organization: fb.sender_organization, feedback: fb.id }} onClose={() => setAction(null)} />}
      {reporting && <ReportDialog fb={fb} onClose={() => setReporting(false)} onSent={() => qc.invalidateQueries({ queryKey: ['feedback'] })} />}
    </div>
  )
}
