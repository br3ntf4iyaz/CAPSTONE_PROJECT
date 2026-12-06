import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { communityApi } from '@/api/community'
import { useAuthStore } from '@/store/authStore'

/** A small button above the feed, only for somebody who blocked someone: it opens their list, where a person can be unblocked. */
export default function BlockedAccounts() {
  const user = useAuthStore().user as any
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const { data: people = [] } = useQuery({ queryKey: ['blocks', user?.id], queryFn: communityApi.listBlocked, enabled: !!user && user.role === 'youth' })
  const unblock = useMutation({
    mutationFn: (person: { id: number; name: string }) => communityApi.unblock(person.id),
    onSuccess: (_, person) => {
      toast.success(`${person.name} is unblocked.`)
      for (const key of ['blocks', 'comments', 'community-posts', 'community-post']) client.invalidateQueries({ queryKey: [key] })
    },
    onError: () => toast.error('Could not unblock. Please try again.'),
  })
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open])
  useEffect(() => { if (!people.length) setOpen(false) }, [people.length])
  if (!user || !people.length) return null
  return (
    <div className="mb-3 flex justify-end">
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-bold text-ink-700 shadow-sm hover:border-primary-300 hover:text-primary-700">
        <Ban size={13} /> Blocked accounts ({people.length})
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="blocked-title" onClick={e => e.stopPropagation()} className="flex max-h-[80vh] w-full max-w-sm flex-col rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 py-3 pl-4 pr-2">
              <h2 id="blocked-title" className="text-sm font-bold text-ink-900">Blocked accounts</h2>
              <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close" className="rounded-full p-1.5 text-ink-500 hover:bg-ink-100"><X size={16} /></button>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-ink-100 overflow-y-auto px-4">
              {people.map(p => (
                <li key={p.id} className="flex items-center gap-3 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-xs font-bold text-primary-700">
                    {p.avatar ? <img src={p.avatar} alt="" className="h-full w-full object-cover" /> : p.name.charAt(0)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink-900">{p.name}</span>
                    <span className="block text-[11px] text-ink-500">{p.account_type}</span>
                  </span>
                  <button type="button" onClick={() => unblock.mutate(p)} disabled={unblock.isPending} className="btn-secondary btn-sm shrink-0">Unblock</button>
                </li>
              ))}
            </ul>
            <p className="border-t border-ink-100 px-4 py-3 text-[11px] text-ink-500">While somebody is blocked, you do not see each other's posts and comments in the Community Feed.</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
