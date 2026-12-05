import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AtSign, KeyRound } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { authStore } from '@/store/authStore'
import ChangePasswordForm from './ChangePasswordForm'

export const USERNAME_HINT = 'Use 4 to 8 letters, then one or more special characters (like _ or @), then numbers. Example: juannn@4.'

/** Inside the "Account Details" card of My Space: the optional username, and changing one's own password. */
export default function SignInSettings({ username }: { username?: string | null }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [changing, setChanging] = useState(false)

  const save = useMutation({
    mutationFn: () => apiClient.patch('/auth/me/', { username: value.trim() }).then(r => r.data),
    onSuccess: data => {
      qc.setQueryData(['me'], data)
      qc.invalidateQueries({ queryKey: ['me'] })
      authStore.setUser(data)
      setEditing(false)
      toast.success(data.username ? 'Username saved' : 'Username removed')
    },
    onError: (e: any) => toast.error(Object.values(e?.response?.data ?? {}).flat().join(' ') || 'The username could not be saved.'),
  })

  return (
    <div className="mt-4 space-y-3 border-t border-ink-100 pt-4 text-sm">
      <div>
        <span className="block text-xs text-gray-400">Username</span>
        {editing ? (
          <form className="mt-1 space-y-2" onSubmit={e => { e.preventDefault(); save.mutate() }}>
            <input aria-label="Username" value={value} onChange={e => setValue(e.target.value)} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="juannn@4" className="input w-full text-sm" />
            <p className="text-xs text-ink-500">{USERNAME_HINT} Leave it empty to remove it.</p>
            <div className="flex gap-2">
              <button type="submit" disabled={save.isPending} className="btn-primary btn-sm text-xs">{save.isPending ? 'Saving…' : 'Save'}</button>
              <button type="button" onClick={() => setEditing(false)} className="btn-secondary btn-sm text-xs">Cancel</button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all text-gray-700">{username || <em className="text-gray-400">Not set — you sign in with your email</em>}</span>
            <button type="button" onClick={() => { setValue(username ?? ''); setEditing(true) }} className="btn-secondary btn-sm text-xs">
              <AtSign size={12} /> {username ? 'Change' : 'Add username'}
            </button>
          </div>
        )}
      </div>

      {changing ? (
        <div className="rounded-xl border border-ink-100 bg-ink-50/50 p-3">
          <ChangePasswordForm onDone={() => setChanging(false)} />
          <button type="button" onClick={() => setChanging(false)} className="mt-2 w-full text-xs font-semibold text-ink-500 hover:text-ink-800">Cancel</button>
        </div>
      ) : (
        <button type="button" onClick={() => setChanging(true)} className="btn-secondary btn-sm text-xs"><KeyRound size={12} /> Change password</button>
      )}
    </div>
  )
}
