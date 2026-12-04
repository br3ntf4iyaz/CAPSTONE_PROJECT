import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { authApi } from '@/api/auth'
import PasswordRules, { passwordMeetsRules } from '@/components/ui/PasswordRules'

function problem(err: any): string {
  const data = err?.response?.data
  if (!data || typeof data !== 'object') return 'The password could not be changed. Please try again.'
  return Object.values(data).flat().join(' ')
}

/** A person changes their own password. `temporary` words it for somebody who was given a temporary one. */
export default function ChangePasswordForm({ temporary = false, onDone }: { temporary?: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)

  const change = useMutation({
    mutationFn: () => authApi.changePassword({ old_password: current, new_password: next, new_password2: again }),
    onSuccess: () => { toast.success('Password changed'); setCurrent(''); setNext(''); setAgain(''); onDone() },
    onError: err => toast.error(problem(err)),
  })

  const mismatch = !!again && next !== again
  const ready = !!current && passwordMeetsRules(next) && next === again && next !== current
  const type = show ? 'text' : 'password'

  return (
    <form className="space-y-3 text-left" onSubmit={e => { e.preventDefault(); if (ready) change.mutate() }}>
      <div>
        <label className="label" htmlFor="pw-current">{temporary ? 'Temporary password' : 'Current password'}</label>
        <input id="pw-current" type={type} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className="input w-full" maxLength={128} />
      </div>
      <div>
        <label className="label" htmlFor="pw-new">New password</label>
        <input id="pw-new" type={type} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className="input w-full" maxLength={128} />
        <PasswordRules value={next} />
        {!!next && next === current && <p className="error-msg">Choose a password different from the current one.</p>}
      </div>
      <div>
        <label className="label" htmlFor="pw-again">Confirm new password</label>
        <input id="pw-again" type={type} autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} className="input w-full" maxLength={128} />
        {mismatch && <p className="error-msg">Passwords do not match.</p>}
      </div>
      <label className="flex items-center gap-2 text-xs text-ink-600">
        <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show passwords
      </label>
      <button type="submit" disabled={!ready || change.isPending} className="btn-primary w-full justify-center">
        {change.isPending ? 'Saving…' : temporary ? 'Set my password' : 'Change password'}
      </button>
    </form>
  )
}
