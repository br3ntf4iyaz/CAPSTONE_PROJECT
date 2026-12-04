import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { passwordMeetsRules } from '@/components/ui/PasswordRules'
import PasswordRules from '@/components/ui/PasswordRules'
import { USERNAME_HINT } from '@/components/account/SignInSettings'
import { authStore } from '@/store/authStore'

export interface SignInTarget {
  id: number
  email: string
  username?: string | null
  full_name: string
  is_active: boolean
  is_email_verified?: boolean
}

function problem(e: any, fallback: string): string {
  const data = e?.response?.data
  if (!data || typeof data !== 'object') return fallback
  return Object.values(data).flat().filter(v => typeof v === 'string').join(' ') || fallback
}

function Dialog({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-800">{title}</h2>
            <p className="break-all text-xs text-gray-500">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-gray-100"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function EditSignInDialog({ user, onClose }: { user: SignInTarget; onClose: () => void }) {
  const qc = useQueryClient()
  const [email, setEmail] = useState(user.email)
  const [username, setUsername] = useState(user.username ?? '')

  const save = useMutation({
    mutationFn: () => apiClient.patch(`/auth/admin/users/${user.id}/`, { email: email.trim(), username: username.trim() }),
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      if (authStore.user?.id === user.id) {
        const { data } = await apiClient.get('/auth/me/')
        qc.setQueryData(['me'], data)
        authStore.setUser(data)
      }
      toast.success('Account updated')
      onClose()
    },
    onError: e => toast.error(problem(e, 'The account could not be updated.')),
  })

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const changed = email.trim().toLowerCase() !== user.email.toLowerCase() || username.trim().toLowerCase() !== (user.username ?? '')

  return (
    <Dialog title={`Sign-in details of ${user.full_name}`} subtitle={user.email} onClose={onClose}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (emailOk && changed) save.mutate() }}>
        <div>
          <label className="label" htmlFor="edit-email">Email address</label>
          <input id="edit-email" type="email" value={email} onChange={e => setEmail(e.target.value)} className="input w-full" />
          {!emailOk && <p className="error-msg">Enter a valid email address.</p>}
        </div>
        <div>
          <label className="label" htmlFor="edit-username">Username <span className="font-normal text-gray-400">(optional)</span></label>
          <input id="edit-username" value={username} onChange={e => setUsername(e.target.value)} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="input w-full" />
          <p className="mt-1 text-xs text-gray-500">{USERNAME_HINT}</p>
        </div>
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The person signs in with the new email or username from now on. Make sure the email address is theirs: password reset links go there. The change is written in the audit log.</p>
        <div className="flex gap-2">
          <button type="submit" disabled={!emailOk || !changed || save.isPending} className="btn-primary flex-1 justify-center">{save.isPending ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
        </div>
      </form>
    </Dialog>
  )
}

export function ResetPasswordDialog({ user, onClose }: { user: SignInTarget; onClose: () => void }) {
  const qc = useQueryClient()
  const [method, setMethod] = useState<'email_link' | 'temporary'>(user.is_active ? 'email_link' : 'temporary')
  const [own, setOwn] = useState(false)
  const [password, setPassword] = useState('')
  const [issued, setIssued] = useState<{ password: string; verified: boolean } | null>(null)

  const reset = useMutation({
    mutationFn: () => apiClient.post(`/auth/admin/users/${user.id}/reset-password/`, { method, ...(method === 'temporary' && own ? { password } : {}) }).then(r => r.data),
    onSuccess: data => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      if (data.temporary_password) setIssued({ password: data.temporary_password, verified: data.email_verified })
      else { toast.success(data.detail); onClose() }
    },
    onError: e => toast.error(problem(e, 'The password could not be reset.')),
  })

  if (issued) {
    return (
      <Dialog title="Temporary password set" subtitle={`${user.full_name} · ${user.email}`} onClose={onClose}>
        <p className="text-sm text-gray-600">Give this to the account owner privately. It is shown only now. They must choose their own password when they sign in.</p>
        <div className="flex items-center gap-2 rounded-xl border border-ink-200 bg-ink-50 p-3">
          <code className="min-w-0 flex-1 break-all text-base font-bold text-ink-900">{issued.password}</code>
          <button type="button" onClick={() => navigator.clipboard.writeText(issued.password).then(() => toast.success('Copied'), () => toast.error('Copy it by hand'))} className="btn-secondary btn-sm text-xs"><Copy size={12} /> Copy</button>
        </div>
        {!issued.verified && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">This account has not verified its email yet, so it cannot sign in until it does.</p>}
        <button type="button" onClick={onClose} className="btn-primary w-full justify-center">Done</button>
      </Dialog>
    )
  }

  const ready = method === 'email_link' || !own || passwordMeetsRules(password)

  return (
    <Dialog title={`Reset the password of ${user.full_name}`} subtitle={user.email} onClose={onClose}>
      <p className="text-xs text-gray-500">The current password cannot be viewed by anyone. Choose how to give this person a new one.</p>
      <div className="space-y-2">
        {([
          { key: 'email_link', title: 'Email a reset link', text: user.is_active ? 'They choose a new password themselves. The link lasts 1 hour. Their current password keeps working until they use it.' : 'Not available while the account is suspended.', off: !user.is_active },
          { key: 'temporary', title: 'Set a temporary password', text: 'The old password stops working at once and they are signed out. They must replace the temporary one at their next sign-in.', off: false },
        ] as const).map(o => (
          <label key={o.key} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${method === o.key ? 'border-primary-500 bg-primary-50/60' : 'border-ink-200'} ${o.off ? 'cursor-not-allowed opacity-50' : ''}`}>
            <input type="radio" name="reset-method" className="mt-1" checked={method === o.key} disabled={o.off} onChange={() => setMethod(o.key)} />
            <span><span className="block text-sm font-semibold text-gray-800">{o.title}</span><span className="block text-xs text-gray-500">{o.text}</span></span>
          </label>
        ))}
      </div>
      {method === 'temporary' && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={own} onChange={e => setOwn(e.target.checked)} /> Type the temporary password myself (otherwise one is generated)</label>
          {own && (
            <div>
              <input aria-label="Temporary password" type="text" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} maxLength={128} className="input w-full" />
              <PasswordRules value={password} />
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={!ready || reset.isPending} onClick={() => reset.mutate()} className="btn-primary flex-1 justify-center">{reset.isPending ? 'Working…' : method === 'email_link' ? 'Send link' : 'Reset password'}</button>
        <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
      </div>
    </Dialog>
  )
}
