import AdminHero from '@/components/ui/AdminHero'
import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LifeBuoy, Save, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { cn, formatDateTime } from '@/utils'

interface Ticket {
  id: number; name: string; email: string; subject: string; message: string
  status: string; status_display: string; priority: string; admin_response: string; created_at: string
}

const STATUSES = [
  { value: '', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
]

interface CardProps {
  t: Ticket
  selected: boolean
  onSelect: (on: boolean) => void
  onDelete: () => void
  deleting: boolean
}

function TicketCard({ t, selected, onSelect, onDelete, deleting }: CardProps) {
  const qc = useQueryClient()
  const [status, setStatus] = useState(t.status)
  const [reply, setReply] = useState(t.admin_response)
  const save = useMutation({
    mutationFn: () => apiClient.patch(`/support/tickets/${t.id}/`, { status, admin_response: reply }),
    onSuccess: () => { toast.success('Ticket updated'); qc.invalidateQueries({ queryKey: ['admin-tickets'] }) },
    onError: () => toast.error('Could not update the ticket'),
  })
  return (
    <div className={cn('rounded-2xl border bg-white p-4 space-y-3', selected ? 'border-primary-400 ring-2 ring-primary-100' : 'border-gray-100')}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={e => onSelect(e.target.checked)}
          aria-label={`Select ticket: ${t.subject}`}
          className="mt-1 h-4 w-4 flex-shrink-0 cursor-pointer"
        />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-gray-900 break-words">{t.subject}</p>
          <p className="text-xs text-gray-500 break-words">{t.name} · {t.email} · {formatDateTime(t.created_at)}</p>
        </div>
        <span className={cn('flex-shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full', t.status === 'open' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600')}>
          {t.status_display}
        </span>
        <button
          type="button"
          onClick={onDelete}
          disabled={deleting}
          aria-label={`Delete ticket: ${t.subject}`}
          title="Delete"
          className="-my-1.5 -mr-1.5 flex-shrink-0 rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-40"
        >
          <Trash2 size={16} />
        </button>
      </div>
      <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{t.message}</p>
      <textarea className="input resize-none" rows={3} placeholder="Reply to the user (they will see this)" value={reply} onChange={e => setReply(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={status} onChange={e => setStatus(e.target.value)}>
          {STATUSES.filter(s => s.value).map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
          <Save size={14} /> Save
        </button>
      </div>
    </div>
  )
}

export default function AdminSupportPage() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const asking = useRef(false)
  const [page, setPage] = useState(1)
  const list = useQuery({
    queryKey: ['admin-tickets', filter, page],
    queryFn: () => fetchPage<Ticket>('/support/tickets/', page, filter ? { status: filter } : {}),
    placeholderData: keepPreviousData,
  })
  const { isLoading, isPlaceholderData } = list
  const data = list.data?.results ?? []
  const total = list.data?.count ?? 0

  useEffect(() => {
    if (list.data?.gone) setPage(p => Math.max(1, p - 1))   // the last ticket of this page was removed
  }, [list.data])

  // Ticks never carry over to another page or filter: only what is on the screen can be selected.
  const show = (nextFilter: string, nextPage: number) => { setFilter(nextFilter); setPage(nextPage); setSelected(new Set()) }

  // Only what is on the screen can ever be deleted: a ticked ticket that is no longer shown does not count.
  const picked = data.filter(t => selected.has(t.id)).map(t => t.id)
  const allPicked = data.length > 0 && picked.length === data.length
  const select = (id: number, on: boolean) => setSelected(prev => {
    const next = new Set(prev)
    if (on) next.add(id); else next.delete(id)
    return next
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-tickets'] })
    qc.invalidateQueries({ queryKey: ['admin-nav-counts'] })
    qc.invalidateQueries({ queryKey: ['audit-logs'] })
  }
  const failed = (e: any) => {
    toast.error(e.response?.status === 404 ? 'Already removed. The list has been refreshed.' : 'Could not delete. Please try again.')
  }

  const removeOne = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/support/tickets/${id}/`),
    onSuccess: (_r, id) => { toast.success('Support ticket deleted.'); select(id, false) },
    onError: failed,
    onSettled: refresh,
  })
  const removeMany = useMutation({
    mutationFn: (ids: number[]) => apiClient.post('/support/tickets/bulk-delete/', { ids }),
    onSuccess: r => {
      const n = r.data.deleted
      toast.success(`${n} support ticket${n === 1 ? '' : 's'} deleted.`)
      setSelected(new Set())
    },
    onError: failed,
    onSettled: refresh,
  })
  const deleting = removeOne.isPending || removeMany.isPending || isPlaceholderData

  const ask = async (title: string, description: string, then: () => void) => {
    if (asking.current) return
    asking.current = true
    const ok = await confirmDialog({ title, description, confirmLabel: 'Yes, Delete', tone: 'danger', icon: 'trash' })
    asking.current = false
    if (ok) then()
  }
  const askDelete = (id: number) => ask(
    'Delete Support Ticket?',
    "Are you sure you want to delete this support ticket? It will also be removed from the corresponding user's My Concerns section.",
    () => removeOne.mutate(id),
  )
  const askDeleteSelected = () => {
    const ids = picked
    ask(
      'Delete Selected Concerns?',
      "Are you sure you want to delete the selected support tickets? The selected concerns will also be removed from their respective users' My Concerns sections.",
      () => removeMany.mutate(ids),
    )
  }
  return (
    <div className="space-y-5">
      <AdminHero eyebrow="To review" title="Support Inbox" description="Questions and problems sent by users. Open a ticket to read it and reply." icon={LifeBuoy} />
      <div className="flex flex-wrap gap-2">
        {STATUSES.map(s => (
          <button
            key={s.value}
            type="button"
            onClick={() => show(s.value, 1)}
            className={cn('px-3 py-1.5 rounded-lg text-sm font-semibold', filter === s.value ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
          >
            {s.label}
          </button>
        ))}
      </div>
      {isLoading && <p className="text-sm text-gray-500">Loading...</p>}
      {list.isError && <p className="text-sm text-red-600">Could not load the tickets. Please refresh the page.</p>}
      {list.data && !list.data.gone && total === 0 && <p className="text-sm text-gray-500">No tickets.</p>}
      {data.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white px-4 py-3">
          <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-gray-700">
            <input
              type="checkbox"
              checked={allPicked}
              ref={el => { if (el) el.indeterminate = picked.length > 0 && !allPicked }}
              onChange={e => setSelected(new Set(e.target.checked ? data.map(t => t.id) : []))}
              disabled={isPlaceholderData}
              className="h-4 w-4 cursor-pointer"
            />
            Select All <span className="font-normal text-gray-500">({data.length} shown)</span>
          </label>
          <button
            type="button"
            onClick={askDeleteSelected}
            disabled={picked.length === 0 || deleting}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
          >
            <Trash2 size={14} /> Delete Selected{picked.length > 0 && ` (${picked.length})`}
          </button>
        </div>
      )}
      <div className="zebra-list space-y-3">
        {data.map(t => (
          <TicketCard
            key={t.id + t.status + t.admin_response}
            t={t}
            selected={selected.has(t.id)}
            onSelect={on => select(t.id, on)}
            onDelete={() => askDelete(t.id)}
            deleting={deleting}
          />
        ))}
      </div>
      <Pager page={page} count={total} onChange={next => show(filter, next)} disabled={isPlaceholderData} />
    </div>
  )
}
