import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Flag, X } from 'lucide-react'
import { cn } from '@/utils'

export const REPORT_REASONS: { value: string; label: string; hint: string }[] = [
  { value: 'privacy_minor', label: 'Shows a minor or a person without their permission', hint: 'A photo of a child or of someone who did not agree to be posted.' },
  { value: 'harassment', label: 'Bullying or harassment', hint: 'Insults, threats or shaming of a person.' },
  { value: 'inappropriate', label: 'Inappropriate or offensive', hint: 'Content that is not fit for a youth community.' },
  { value: 'spam', label: 'Spam or false information', hint: 'Ads, scams or things that are not true.' },
  { value: 'other', label: 'Something else', hint: 'Tell LYDO in your own words below.' },
]

/** Ask the reason, then send the report. The person who wrote it is never told who reported. */
export default function ReportDialog({ kind, onClose, onSend }: {
  kind: 'post' | 'comment'
  onClose: () => void
  onSend: (reason: string, details: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const send = async () => {
    if (!reason || busy) return
    setBusy(true)
    try { await onSend(reason, details.trim()) } finally { setBusy(false) }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-4 sm:items-center" onMouseDown={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="report-title" className="w-full max-w-md rounded-2xl bg-white shadow-2xl" onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-ink-100 p-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-600"><Flag size={18} /></span>
            <div>
              <h2 id="report-title" className="font-display text-lg font-bold text-ink-900">Report this {kind}</h2>
              <p className="text-xs text-ink-500">LYDO will look at it. The person is not told who reported.</p>
            </div>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="rounded-full p-1.5 text-ink-400 hover:bg-ink-100"><X size={16} /></button>
        </div>

        <div className="max-h-[60vh] space-y-2 overflow-y-auto p-5">
          <p className="text-sm font-semibold text-ink-800">What is wrong?</p>
          {REPORT_REASONS.map(r => (
            <label key={r.value} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors', reason === r.value ? 'border-primary-500 bg-primary-50' : 'border-ink-200 hover:border-primary-300')}>
              <input type="radio" name="report-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="mt-1 accent-primary-600" />
              <span>
                <span className="block text-sm font-semibold text-ink-900">{r.label}</span>
                <span className="block text-xs text-ink-500">{r.hint}</span>
              </span>
            </label>
          ))}
          <label className="block pt-1 text-xs font-semibold text-ink-700">More details (optional)
            <textarea value={details} onChange={e => setDetails(e.target.value.slice(0, 300))} rows={2} maxLength={300}
              className="mt-1 w-full resize-none rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
              placeholder="Tell LYDO what happened" />
            <span className="block text-right text-[11px] font-normal text-ink-400">{details.length} / 300</span>
          </label>
          <p className="text-xs text-ink-500">If someone is in danger, do not wait for a reply: call 911.</p>
        </div>

        <div className="flex justify-end gap-2 border-t border-ink-100 p-4">
          <button onClick={onClose} disabled={busy} className="btn-secondary btn-sm">Cancel</button>
          <button onClick={send} disabled={!reason || busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
            <Flag size={14} /> {busy ? 'Sending…' : 'Send report'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
