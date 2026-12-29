import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Flag, Star, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { CATEGORY_COLORS, RECIPIENT_COLORS, REPORT_REASONS, STATUS_COLORS, feedbackApi, refusal, type Feedback } from '@/api/userFeedback'
import { cn, formatDateTime } from '@/utils'

export function Badges({ fb, children }: { fb: Feedback; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', RECIPIENT_COLORS[fb.recipient])}>For {fb.recipient_display}</span>
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', CATEGORY_COLORS[fb.category])}>{fb.category_display}</span>
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS_COLORS[fb.status])}>{fb.status_display}</span>
      {!!fb.rating && <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-600" aria-label={`${fb.rating} out of 5 stars`}>{fb.rating}/5 <Star size={11} className="fill-amber-400 text-amber-400" /></span>}
      {children}
    </div>
  )
}

/** What the feedback is about, when it names a council, an official or an organization. */
export function aboutText(fb: Feedback): string {
  if (fb.recipient === 'sk') {
    const council = fb.barangay_name ? `SK ${fb.barangay_name}` : 'SK Officials'
    return fb.target_official ? `${fb.target_official} (${fb.target_official_position}), ${council}` : council
  }
  return fb.organization_name || fb.recipient_display
}

export function Body({ fb }: { fb: Feedback }) {
  return (
    <>
      <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink-800">{fb.message}</p>
      {fb.image_url && (
        <a href={fb.image_url} target="_blank" rel="noopener noreferrer" className="block">
          <img src={fb.image_url} alt="Picture attached to the feedback" className="max-h-72 max-w-full rounded-xl border border-ink-200 object-contain" />
        </a>
      )}
      {fb.response && (
        <div className="rounded-xl border border-primary-200 bg-primary-50 p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-primary-700">Response of {fb.responder === 'SK' ? 'the SK' : 'LYDO'}{fb.responded_at ? ` · ${formatDateTime(fb.responded_at)}` : ''}</p>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-ink-900">{fb.response}</p>
        </div>
      )}
    </>
  )
}

export function Dialog({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[65] !mt-0 flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-ink-900">{title}</h2>
            {subtitle && <p className="break-words text-xs text-ink-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-ink-100"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ReportDialog({ fb, onClose, onSent }: { fb: Feedback; onClose: () => void; onSent: () => void }) {
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const send = useMutation({
    mutationFn: () => feedbackApi.report(fb.id, { reason, description: description.trim() }),
    onSuccess: r => { toast.success(r.detail); onSent(); onClose() },
    onError: e => toast.error(refusal(e, 'The report could not be sent.')),
  })
  const ready = !!reason && description.trim().length >= 10
  return (
    <Dialog title="Report this feedback" subtitle={`Feedback #${fb.id}: ${fb.subject}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (ready) send.mutate() }}>
        <div>
          <label className="label" htmlFor="report-reason">Report category</label>
          <select id="report-reason" className="input w-full" value={reason} onChange={e => setReason(e.target.value)}>
            <option value="">Choose a reason…</option>
            {REPORT_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="report-text">Explanation</label>
          <textarea id="report-text" rows={4} maxLength={1000} className="input w-full resize-none" value={description} onChange={e => setDescription(e.target.value)} placeholder="What is wrong with it? (at least a sentence)" />
        </div>
        <p className="text-xs text-ink-500">LYDO reviews every report. A report does not restrict anybody by itself, and the sender is not told who reported.</p>
        <div className="flex gap-2">
          <button type="submit" disabled={!ready || send.isPending} className="btn-primary flex-1 justify-center"><Flag size={14} /> {send.isPending ? 'Sending…' : 'Send report'}</button>
          <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
        </div>
      </form>
    </Dialog>
  )
}
