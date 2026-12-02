import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LifeBuoy, Send, CheckCircle2, Clock, Search, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { useAuthStore } from '@/store/authStore'
import { cn } from '@/utils'

interface FAQ { id: number; question: string; answer: string; category: string }
interface Ticket {
  id: number; subject: string; message: string; status: string; status_display: string
  admin_response: string; created_at: string
}

const list = <T,>(d: any): T[] => (Array.isArray(d) ? d : d?.results ?? [])

const STATUS_STYLE: Record<string, string> = {
  open: 'bg-amber-100 text-amber-700',
  in_progress: 'bg-blue-100 text-blue-700',
  resolved: 'bg-emerald-100 text-emerald-700',
  closed: 'bg-gray-100 text-gray-600',
}

export default function HelpCenterPage() {
  const { user } = useAuthStore()
  const qc = useQueryClient()
  const [params] = useSearchParams()
  const { hash } = useLocation()
  const [search, setSearch] = useState(params.get('q') ?? '')   // opened from the search box of Need Help
  const [open, setOpen] = useState<number | null>(null)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')

  const faqs = useQuery({ queryKey: ['faqs'], queryFn: () => apiClient.get('/support/faqs/').then(r => list<FAQ>(r.data)) })
  const shownFaqs = useMemo(() => {
    const term = search.trim().toLowerCase()
    const all = faqs.data ?? []
    return term ? all.filter(f => `${f.question} ${f.answer}`.toLowerCase().includes(term)) : all
  }, [faqs.data, search])
  const [page, setPage] = useState(1)
  const tickets = useQuery({
    queryKey: ['my-tickets', 'page', page],
    queryFn: () => fetchPage<Ticket>('/support/tickets/', page),
    placeholderData: keepPreviousData,
  })
  const mine = tickets.data?.results ?? []
  const total = tickets.data?.count ?? 0

  useEffect(() => {
    if (tickets.data?.gone) setPage(p => Math.max(1, p - 1))   // the last concern of this page was deleted
  }, [tickets.data])

  const goTo = (next: number) => {
    setPage(next)
    document.getElementById('my-concerns')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Opened from "My support tickets" of Need Help: go straight to the person's own concerns
  useEffect(() => {
    if (hash === '#my-concerns' && tickets.isSuccess) document.getElementById('my-concerns')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [hash, tickets.isSuccess])

  const asking = useRef(false)   // a confirmation is on screen: further clicks and Enter presses are ignored

  const send = useMutation({
    mutationFn: (concern: { subject: string; message: string }) =>
      apiClient.post('/support/tickets/', {
        name: user?.full_name ?? 'Youth user',
        email: user?.email ?? '',
        ...concern,
      }),
    onSuccess: () => {
      toast.success('Your concern was sent to LYDO.')
      setSubject(''); setMessage(''); setPage(1)   // the newest concern is on the first page
      qc.invalidateQueries({ queryKey: ['my-tickets'] })
    },
    onError: () => toast.error('Could not send your concern. Please try again.'),
  })

  const removeOne = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/support/tickets/${id}/`),
    onSuccess: () => { toast.success('Concern deleted.') },
    onError: (e: any) => {
      toast.error(e.response?.status === 404 ? 'That concern was already removed.' : 'Could not delete the concern. Please try again.')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['my-tickets'] }),
  })

  const removeAll = useMutation({
    mutationFn: () => apiClient.post('/support/tickets/delete-mine/'),
    onSuccess: () => { toast.success('All your concerns were deleted.'); setPage(1) },
    onError: () => { toast.error('Could not delete your concerns. Please try again.') },
    onSettled: () => qc.invalidateQueries({ queryKey: ['my-tickets'] }),
  })
  const deleting = removeOne.isPending || removeAll.isPending || tickets.isPlaceholderData

  const ask = async (opts: Parameters<typeof confirmDialog>[0], then: () => void) => {
    if (asking.current) return
    asking.current = true
    const ok = await confirmDialog(opts)
    asking.current = false
    if (ok) then()
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (send.isPending || !subject.trim() || !message.trim()) return
    const concern = { subject, message }
    ask(
      { title: 'Send Concern to LYDO?', description: 'Are you sure you want to send this concern to LYDO?', confirmLabel: 'Yes, Send', tone: 'primary', icon: 'send' },
      () => send.mutate(concern),
    )
  }

  const askDelete = (id: number) => ask(
    { title: 'Delete Concern?', description: 'Are you sure you want to delete this concern?', confirmLabel: 'Yes, Delete', tone: 'danger', icon: 'trash' },
    () => removeOne.mutate(id),
  )

  const askDeleteAll = () => ask(
    { title: 'Delete All Concerns?', description: 'Are you sure you want to delete all your submitted concerns? This action cannot be undone.', confirmLabel: 'Yes, Delete All', tone: 'danger', icon: 'trash' },
    () => removeAll.mutate(),
  )

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-10">
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-600 text-white"><LifeBuoy size={24} /></span>
          <div>
            <p className="eyebrow">Help Center</p>
            <h1 className="font-display font-extrabold text-2xl text-ink-900">How can we help?</h1>
          </div>
        </div>
        <p className="text-ink-600">Read the answers below, or report a problem and a LYDO staffer will look into it.</p>
      </header>

      <section className="space-y-2">
        <h2 className="font-display font-bold text-lg text-ink-900">Frequently asked questions</h2>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="search"
            value={search}
            onChange={e => { setSearch(e.target.value); setOpen(null) }}
            placeholder="Search the questions"
            aria-label="Search the frequently asked questions"
            className="w-full rounded-xl border border-ink-200 bg-white py-2.5 pl-10 pr-3 text-sm text-ink-900 placeholder-ink-400 focus:border-primary-500 focus:outline-none focus:ring-4 focus:ring-primary-500/15"
          />
        </div>
        {faqs.isLoading && <p className="text-sm text-ink-500">Loading...</p>}
        {faqs.data?.length === 0 && <p className="text-sm text-ink-500">No FAQs yet.</p>}
        {faqs.data && faqs.data.length > 0 && shownFaqs.length === 0 && (
          <p className="rounded-xl border border-ink-100 bg-white p-4 text-sm text-ink-600">No question matches that. Try other words, or open a support ticket below.</p>
        )}
        {shownFaqs.map(f => (
          <div key={f.id} className="rounded-xl border border-ink-100 bg-white">
            <button
              type="button"
              onClick={() => setOpen(open === f.id ? null : f.id)}
              className="w-full flex items-center justify-between gap-3 text-left px-4 py-3"
            >
              <span className="text-sm font-semibold text-ink-800 break-words">{f.question}</span>
              <ChevronDown size={16} className={cn('flex-shrink-0 transition-transform', open === f.id && 'rotate-180')} />
            </button>
            {open === f.id && (
              <div className="px-4 pb-4 text-sm text-ink-600 break-words" dangerouslySetInnerHTML={{ __html: f.answer }} />
            )}
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-bold text-lg text-ink-900">Report a problem or ask for help</h2>
        <form
          className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4"
          onSubmit={submit}
        >
          <input className="input" placeholder="Subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} readOnly={send.isPending} required />
          <textarea className="input resize-none" rows={4} placeholder="Describe the problem" value={message} onChange={e => setMessage(e.target.value)} readOnly={send.isPending} required />
          <button type="submit" disabled={send.isPending} className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
            <Send size={15} /> {send.isPending ? 'Sending...' : 'Send to LYDO'}
          </button>
        </form>
      </section>

      <section id="my-concerns" className="scroll-mt-24 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg text-ink-900">My concerns</h2>
          {total > 0 && (
            <button
              type="button"
              onClick={askDeleteAll}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50"
            >
              <Trash2 size={14} /> Delete All
            </button>
          )}
        </div>
        {tickets.isLoading && <p className="text-sm text-ink-500">Loading...</p>}
        {tickets.isError && <p className="text-sm text-red-600">Could not load your concerns. Please refresh the page.</p>}
        {tickets.data && !tickets.data.gone && total === 0 && (
          <div className="rounded-xl border border-dashed border-ink-200 bg-white px-4 py-8 text-center">
            <LifeBuoy size={28} className="mx-auto mb-2 text-ink-300" />
            <p className="text-sm font-semibold text-ink-700">You have no concerns.</p>
            <p className="text-xs text-ink-500">Concerns you send to LYDO will appear here.</p>
          </div>
        )}
        {mine.map(t => (
          <div key={t.id} className="rounded-xl border border-ink-100 bg-white p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-semibold text-sm text-ink-900 break-words">{t.subject}</p>
              <div className="flex flex-shrink-0 items-center gap-1">
                <span className={cn('text-xs font-semibold px-2 py-0.5 rounded-full', STATUS_STYLE[t.status] ?? STATUS_STYLE.closed)}>
                  {t.status_display}
                </span>
                <button
                  type="button"
                  onClick={() => askDelete(t.id)}
                  disabled={deleting}
                  aria-label={`Delete concern: ${t.subject}`}
                  title="Delete"
                  className="-my-1.5 -mr-1.5 rounded-lg p-2 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-40"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
            <p className="text-sm text-ink-600 whitespace-pre-wrap break-words">{t.message}</p>
            {t.admin_response ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-3 text-sm text-emerald-900">
                <p className="flex items-center gap-1.5 font-semibold mb-1"><CheckCircle2 size={14} /> Reply from LYDO</p>
                <p className="whitespace-pre-wrap break-words">{t.admin_response}</p>
              </div>
            ) : (
              <p className="text-xs text-ink-400 flex items-center gap-1"><Clock size={12} /> Waiting for LYDO</p>
            )}
          </div>
        ))}
        <Pager page={page} count={total} onChange={goTo} disabled={tickets.isPlaceholderData} />
      </section>
    </div>
  )
}
