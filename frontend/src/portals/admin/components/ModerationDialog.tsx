import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { SENDER_TYPES, refusal, type AccountCard } from '@/api/userFeedback'
import { Dialog } from '@/components/feedback/Parts'
import { cn } from '@/utils'

export type ModerationAction = 'restrict' | 'suspend' | 'restore'
const FEATURES = [['feedback', 'Sending feedback'], ['post', 'Posting in the Community Feed'], ['comment', 'Commenting in the Community Feed']] as const
const TITLES: Record<ModerationAction, string> = { restrict: 'Restrict account', suspend: 'Suspend account', restore: 'Restore account' }
const DURATIONS = [['1', '1 day'], ['3', '3 days'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['90', '90 days'], ['', 'Until LYDO restores it']] as const
const TYPE_LABEL: Record<string, string> = { ...Object.fromEntries(SENDER_TYPES), staff: 'LYDO staff' }

export interface ModerationSubject { account: AccountCard; position?: string; organization?: string; feedback?: number }

/** The confirmation before any action on an account: who, what, why and for how long. */
export default function ModerationDialog({ subject, action, onClose }: { subject: ModerationSubject; action: ModerationAction; onClose: () => void }) {
  const qc = useQueryClient()
  const [features, setFeatures] = useState<string[]>([])
  const [duration, setDuration] = useState('7')
  const [reason, setReason] = useState('')
  const { account } = subject

  const apply = useMutation({
    mutationFn: () => apiClient.post(`/auth/admin/moderation/${account.id}/`, {
      action, reason: reason.trim(), feedback: subject.feedback,
      ...(action === 'restrict' ? { features } : {}),
      ...(action !== 'restore' ? { duration_days: duration } : {}),
    }),
    onSuccess: () => {
      for (const key of ['feedback', 'moderation', 'admin-users-full', 'admin-todo']) qc.invalidateQueries({ queryKey: [key] })
      toast.success(action === 'restore' ? 'Account restored' : action === 'suspend' ? 'Account suspended' : 'Account restricted')
      onClose()
    },
    onError: e => toast.error(refusal(e, 'The action could not be done.')),
  })

  const ready = reason.trim().length >= 5 && (action !== 'restrict' || features.length > 0)
  const position = subject.position || account.position
  const organization = subject.organization || account.organization

  return (
    <Dialog title={TITLES[action]} subtitle="Check the details before confirming. The person is told the action, the reason and the duration." onClose={onClose}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-paper-100 p-3 text-sm">
        {([['Name', account.name], ['Account type', TYPE_LABEL[account.account_type] ?? account.account_type], ['Position', position],
          ['Barangay', account.barangay], ['Organization', organization], ['Status now', account.status], ['Selected action', TITLES[action]],
          ['Feedback reference', subject.feedback ? `#${subject.feedback}` : '']] as const)
          .filter(([, v]) => v).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-ink-500">{k}</dt><dd className="break-words font-semibold text-ink-900">{v}</dd></div>)}
      </dl>
      {action === 'restrict' && (
        <fieldset className="space-y-1.5">
          <legend className="label">What to restrict (everything else keeps working)</legend>
          {FEATURES.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm text-ink-800">
              <input type="checkbox" className="h-4 w-4" checked={features.includes(key)} onChange={e => setFeatures(f => (e.target.checked ? [...f, key] : f.filter(x => x !== key)))} /> {label}
            </label>
          ))}
        </fieldset>
      )}
      {action !== 'restore' && (
        <div>
          <label className="label" htmlFor="mod-duration">Duration</label>
          <select id="mod-duration" className="input w-full" value={duration} onChange={e => setDuration(e.target.value)}>
            {DURATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className="label" htmlFor="mod-reason">Reason (required)</label>
        <textarea id="mod-reason" rows={3} maxLength={1000} className="input w-full resize-none" value={reason} onChange={e => setReason(e.target.value)} placeholder={action === 'restore' ? 'Why is it restored?' : 'What rule was broken, and how?'} />
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={!ready || apply.isPending} onClick={() => apply.mutate()} className={cn('flex-1 justify-center', action === 'suspend' ? 'btn-danger' : 'btn-primary')}>{apply.isPending ? 'Saving…' : `Confirm: ${TITLES[action].toLowerCase()}`}</button>
        <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
      </div>
    </Dialog>
  )
}
