import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, LogOut } from 'lucide-react'
import { authApi } from '@/api/auth'
import { authStore } from '@/store/authStore'
import { LydoLogo } from '@/components/ui/LydoLogo'
import ChangePasswordForm from './ChangePasswordForm'

/** Shown in place of the whole app while the account still has the temporary password an administrator gave it. */
export default function ForcePasswordChange() {
  const qc = useQueryClient()

  const done = () => {
    const user = authStore.user
    if (!user) return
    const updated = { ...user, must_change_password: false }
    qc.clear()   // anything asked for while the password was temporary was refused
    qc.setQueryData(['me'], updated)
    authStore.setUser(updated)
  }

  const signOut = () => {
    if (authStore.refresh) authApi.logout(authStore.refresh).catch(() => {})
    authStore.logout()
    qc.clear()
    window.location.assign('/login')
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-50 px-4 py-10">
      <div className="card w-full max-w-md p-6 sm:p-8">
        <div className="mb-5 text-center">
          <div className="mb-4 flex justify-center"><LydoLogo size={56} className="rounded-2xl" /></div>
          <h1 className="flex items-center justify-center gap-2 font-display text-2xl font-extrabold text-ink-900"><KeyRound size={20} className="text-primary-700" /> Choose your own password</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">An administrator gave this account a temporary password. Replace it with one only you know to continue.</p>
        </div>
        <ChangePasswordForm temporary onDone={done} />
        <button type="button" onClick={signOut} className="mt-4 flex w-full items-center justify-center gap-1.5 text-sm font-semibold text-ink-500 hover:text-ink-800">
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </div>
  )
}
