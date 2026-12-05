import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOut, RefreshCw, ShieldAlert, ShieldX } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { authApi } from '@/api/auth'
import { refusal, type Sanction } from '@/api/userFeedback'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { authStore, useAuthStore } from '@/store/authStore'
import { cn, formatDateTime } from '@/utils'

async function reload(qc: ReturnType<typeof useQueryClient>) {
  const { data } = await authApi.me()
  authStore.setUser(data)
  qc.setQueryData(['me'], data)
  return data
}

/** One decision as the person it concerns reads it, with the way to ask LYDO to look again. */
function Notice({ s }: { s: Sanction }) {
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')
  const send = useMutation({
    mutationFn: () => apiClient.post('/auth/me/account-status/', { sanction: s.id, message: message.trim() }),
    onSuccess: async () => { await reload(qc); setAsking(false); toast.success('Your request was sent to LYDO') },
    onError: e => toast.error(refusal(e, 'The request could not be sent.')),
  })
  const suspended = s.action === 'suspend'
  return (
    <div className={cn('rounded-2xl border p-4 text-left text-sm', suspended ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50')}>
      <p className="flex items-center gap-2 font-bold text-ink-900">{suspended ? <ShieldX size={16} className="text-red-600" /> : <ShieldAlert size={16} className="text-amber-600" />}
        {suspended ? 'Your account is suspended' : `Restricted: ${s.features.join(', ').toLowerCase()}`}</p>
      <p className="mt-1 text-ink-700">In force {s.until}. Decided {formatDateTime(s.created_at)}.</p>
      <p className="mt-1 break-words text-ink-800"><strong>Reason:</strong> {s.reason}</p>
      {s.review_answer ? <p className="mt-2 break-words text-ink-800"><strong>LYDO’s answer to your request:</strong> {s.review_answer}</p>
        : s.review_requested_at ? <p className="mt-2 text-ink-600">You asked for a review on {formatDateTime(s.review_requested_at)}. LYDO has not answered yet.</p>
        : asking ? (
          <div className="mt-2 space-y-2">
            <textarea aria-label="Why LYDO should look again" rows={3} maxLength={1000} className="input w-full resize-none text-sm" value={message} onChange={e => setMessage(e.target.value)} placeholder="Explain why LYDO should look at this again" />
            <div className="flex gap-2">
              <button type="button" disabled={message.trim().length < 10 || send.isPending} onClick={() => send.mutate()} className="btn-primary btn-sm">Send request</button>
              <button type="button" onClick={() => setAsking(false)} className="btn-secondary btn-sm">Cancel</button>
            </div>
          </div>
        ) : <button type="button" onClick={() => setAsking(true)} className="mt-2 text-sm font-semibold text-primary-700 underline">Ask LYDO to review this</button>}
    </div>
  )
}

/** The restrictions in force, for the top of the youth pages. Nothing when there are none. */
export default function AccountRestrictions() {
  const auth = useAuthStore()
  const active = auth.user?.account_notice?.active ?? []
  if (!active.length) return null
  return <div id="account-restrictions" className="mb-4 space-y-2">{active.map(s => <Notice key={s.id} s={s} />)}</div>
}

/** Shown in place of the whole app while the account is suspended. */
export function SuspendedScreen() {
  const auth = useAuthStore()
  const qc = useQueryClient()
  const active = auth.user?.account_notice?.active ?? []
  const signOut = () => {
    if (authStore.refresh) authApi.logout(authStore.refresh).catch(() => {})
    authStore.logout(); qc.clear(); window.location.assign('/login')
  }
  const check = async () => {
    try {
      const user = await reload(qc)
      if (!user.account_notice?.suspended) { qc.clear(); window.location.assign(user.role === 'youth' ? '/dashboard' : '/admin') }
      else toast('The suspension is still in force.')
    } catch { toast.error('Could not check right now.') }
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-50 px-4 py-10">
      <div className="card w-full max-w-lg space-y-4 p-6 sm:p-8">
        <div className="text-center">
          <div className="mb-3 flex justify-center"><LydoLogo size={56} className="rounded-2xl" /></div>
          <h1 className="font-display text-2xl font-extrabold text-ink-900">Account suspended</h1>
          <p className="mt-1 text-sm text-ink-600">LYDO suspended this account. You can read why below and ask for a review.</p>
        </div>
        {active.map(s => <Notice key={s.id} s={s} />)}
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={check} className="btn-secondary btn-sm"><RefreshCw size={13} /> Check again</button>
          <button type="button" onClick={signOut} className="btn-secondary btn-sm"><LogOut size={13} /> Sign out</button>
        </div>
      </div>
    </div>
  )
}
