import { useEffect, useRef, useState } from 'react'
import { useMyChecklist } from '../components/RequirementSubmit'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, ChevronDown, Flag, ImagePlus, Inbox, Lock, MessageSquare, Send, ShieldCheck, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { CATEGORIES, RECIPIENTS, STATUSES, feedbackApi, refusal, type Feedback, type FeedbackStatus, type ReceivedFeedback, type Recipient, type SenderInfo } from '@/api/userFeedback'
import { Badges, Body, ReportDialog, aboutText } from '@/components/feedback/Parts'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import PageHero from '@/components/ui/PageHero'
import Pager, { fetchPage } from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { useAuthStore } from '@/store/authStore'
import { cn, formatDateTime } from '@/utils'

// ── Send ────────────────────────────────────────────────────────────────────
function SendForm({ me, onSent }: { me: SenderInfo; onSent: () => void }) {
  const [params] = useSearchParams()
  const asked = params.get('for') as Recipient | null
  const [recipient, setRecipient] = useState<Recipient>(RECIPIENTS.some(r => r.key === asked) ? asked! : 'sk')
  const [barangay, setBarangay] = useState(params.get('barangay') ?? '')
  const [official, setOfficial] = useState('')
  const [organization, setOrganization] = useState('')
  const [category, setCategory] = useState<string>('concern')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState<number | null>(null)
  const [hideName, setHideName] = useState(false)
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [sent, setSent] = useState<Feedback | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()

  const targets = useQuery({ queryKey: ['feedback-targets'], queryFn: feedbackApi.targets })
  const councils = targets.data?.barangays ?? []
  // a person's own council is chosen to begin with
  useEffect(() => {
    if (barangay || !councils.length) return
    const own = councils.find(c => c.name.toLowerCase() === me.barangay.toLowerCase())
    if (own) setBarangay(String(own.id))
  }, [councils, barangay, me.barangay])
  const council = councils.find(c => String(c.id) === barangay)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const pickImage = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Choose an image file.'); return }
    if (file.size > 5 * 1024 * 1024) { toast.error('The image must be 5 MB or smaller.'); return }
    setImage(file); setPreview(URL.createObjectURL(file))
  }

  const clear = () => { setSent(null); setSubject(''); setMessage(''); setRating(null); setHideName(false); setImage(null); setPreview(''); setOfficial(''); setCategory('concern') }

  const send = useMutation({
    mutationFn: () => {
      const form = new FormData()
      form.append('recipient', recipient)
      form.append('category', category)
      form.append('subject', subject.trim())
      form.append('message', message.trim())
      if (rating) form.append('rating', String(rating))
      if (recipient === 'sk') { form.append('barangay', barangay); if (official) form.append('official', official) }
      if (recipient === 'org_leader' && organization) form.append('organization', organization)
      form.append('is_anonymous', String(hideName && hasReader))
      if (image) form.append('image', image)
      return feedbackApi.send(form)
    },
    onSuccess: fb => { setSent(fb); qc.invalidateQueries({ queryKey: ['feedback'] }) },
    onError: e => toast.error(refusal(e, 'The feedback could not be sent.')),
  })

  const hasReader = recipient === 'sk' || (recipient === 'org_leader' && !!organization)
  const ready = !!subject.trim() && !!message.trim() && (recipient !== 'sk' || !!barangay)

  if (!me.can_send) {
    return (
      <div className="card space-y-3 border-amber-200 bg-amber-50 p-6 text-center">
        <Lock size={28} className="mx-auto text-amber-600" />
        <p className="font-semibold text-amber-900">You cannot send feedback right now</p>
        <p className="mx-auto max-w-md text-sm text-amber-800">{me.problem}</p>
        {me.code === 'verify_first' && <Link to="/verify-identity" className="btn-primary btn-sm inline-flex">Verify ID</Link>}
        {me.code === 'account_restricted' && <Link to="/profile#account" className="btn-secondary btn-sm inline-flex">See the restriction</Link>}
      </div>
    )
  }

  if (sent) {
    return (
      <div className="card space-y-3 p-8 text-center">
        <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
        <h2 className="text-lg font-bold text-ink-900">Feedback sent</h2>
        <p className="text-sm text-ink-600">Feedback #{sent.id} was sent for {aboutText(sent)}. Follow its status in “My feedback”.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="btn-primary" onClick={onSent}>View my feedback</button>
          <button type="button" className="btn-secondary" onClick={clear}>Send another</button>
        </div>
      </div>
    )
  }

  const heading = 'mb-2 block text-xs font-semibold uppercase tracking-wide text-ink-600'
  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (ready) send.mutate() }}>
      <div className="rounded-2xl border border-primary-200 bg-primary-50 p-4">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-primary-700"><ShieldCheck size={14} /> Sending as your verified account</p>
        <p className="mt-1 font-bold text-ink-900">{me.name}</p>
        <p className="text-sm text-ink-700">{[me.account_type, me.position, me.organization, me.barangay].filter(Boolean).join(' · ')}</p>
        <p className="break-all text-xs text-ink-500">{me.email}</p>
        <p className="mt-2 text-xs text-ink-600">LYDO sees your name, email and these details. Whoever the feedback is addressed to never sees your email or your ID.</p>
      </div>

      <div className="card space-y-5 p-5 sm:p-6">
        <fieldset>
          <legend className={heading}>Who or what is it about?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {RECIPIENTS.map(r => (
              <button key={r.key} type="button" aria-pressed={recipient === r.key} onClick={() => setRecipient(r.key)}
                className={cn('rounded-xl border p-3 text-left transition-colors', recipient === r.key ? 'border-primary-600 bg-primary-600 text-white shadow-md' : 'border-ink-200 bg-white hover:border-primary-300')}>
                <span className="block text-sm font-bold">{r.label}</span>
                <span className={cn('mt-1 block text-xs', recipient === r.key ? 'text-primary-100' : 'text-ink-500')}>{r.text}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {recipient === 'sk' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={heading} htmlFor="fb-barangay">SK of barangay</label>
              <select id="fb-barangay" className="input w-full" value={barangay} onChange={e => { setBarangay(e.target.value); setOfficial('') }}>
                <option value="">Choose a barangay…</option>
                {councils.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={heading} htmlFor="fb-official">Official (optional)</label>
              <select id="fb-official" className="input w-full" value={official} onChange={e => setOfficial(e.target.value)} disabled={!council?.officials.length}>
                <option value="">{council && !council.officials.length ? 'No officials in the records yet' : 'The whole council'}</option>
                {council?.officials.map(o => <option key={o.key} value={o.key}>{o.name} ({o.position})</option>)}
              </select>
            </div>
            <p className="text-xs text-ink-500 sm:col-span-2">The verified SK officials of that barangay and LYDO can read it.</p>
          </div>
        )}
        {recipient === 'org_leader' && (
          <div>
            <label className={heading} htmlFor="fb-org">Organization (optional)</label>
            <select id="fb-org" className="input w-full" value={organization} onChange={e => setOrganization(e.target.value)}>
              <option value="">Not about one organization</option>
              {targets.data?.organizations.map(o => <option key={o.id} value={o.id}>{o.name}{o.barangay ? ` (${o.barangay})` : ''}</option>)}
            </select>
            <p className="mt-1 text-xs text-ink-500">{organization ? 'The leader of this organization and LYDO can read it.' : 'Only LYDO reads it.'}</p>
          </div>
        )}
        {recipient === 'general_youth' && <p className="text-xs text-ink-500">Only LYDO reads feedback about General Youth.</p>}

        <fieldset>
          <legend className={heading}>Type of feedback</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={category === key} onClick={() => setCategory(key)}
                className={cn('rounded-xl border px-4 py-2 text-sm font-semibold', category === key ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-300')}>{label}</button>
            ))}
          </div>
        </fieldset>

        <div>
          <label className={heading} htmlFor="fb-subject">Subject</label>
          <input id="fb-subject" className="input w-full" maxLength={200} value={subject} onChange={e => setSubject(e.target.value)} placeholder="Brief subject line…" />
        </div>
        <div>
          <label className={heading} htmlFor="fb-message">Message</label>
          <textarea id="fb-message" rows={5} maxLength={2000} className="input w-full resize-none" value={message} onChange={e => setMessage(e.target.value)} placeholder="Describe your feedback in detail…" />
          <p className="mt-1 text-right text-xs text-ink-400">{message.length} / 2000</p>
        </div>

        <div className="flex flex-wrap items-start gap-6">
          <div>
            <span className={heading}>Rating (optional)</span>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map(n => (
                <button key={n} type="button" aria-label={`${n} star${n === 1 ? '' : 's'}`} aria-pressed={rating === n} onClick={() => setRating(rating === n ? null : n)}
                  className={cn('h-10 w-10 rounded-xl border text-xl', n <= (rating ?? 0) ? 'border-amber-300 bg-amber-50 text-amber-400' : 'border-ink-100 bg-ink-50 text-ink-300')}>★</button>
              ))}
            </div>
          </div>
          <div>
            <span className={heading}>Photo (optional, max 5 MB)</span>
            {preview ? (
              <div className="relative inline-block">
                <img src={preview} alt="Attachment preview" className="max-h-32 rounded-xl border border-ink-200" />
                <button type="button" aria-label="Remove photo" onClick={() => { setImage(null); setPreview('') }} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"><X size={12} /></button>
              </div>
            ) : (
              <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-2 rounded-xl border border-dashed border-ink-300 px-4 py-2.5 text-sm text-ink-500 hover:border-primary-400"><ImagePlus size={16} /> Add a photo</button>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => { pickImage(e.target.files?.[0]); e.target.value = '' }} />
          </div>
        </div>

        {hasReader && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink-100 p-3">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={hideName} onChange={e => setHideName(e.target.checked)} />
            <span>
              <span className="block text-sm font-semibold text-ink-800">Hide my name from the {recipient === 'sk' ? 'SK officials' : 'organization'}</span>
              <span className="block text-xs text-ink-500">They see “Name hidden”. LYDO always sees who sent it.</span>
            </span>
          </label>
        )}

        <button type="submit" disabled={!ready || send.isPending} className="btn-primary w-full justify-center"><Send size={16} /> {send.isPending ? 'Sending…' : 'Submit feedback'}</button>
      </div>
    </form>
  )
}

// ── Lists ───────────────────────────────────────────────────────────────────
function Row({ fb, open, onToggle, line, badges, children }: { fb: Feedback; open: boolean; onToggle: () => void; line: string; badges?: React.ReactNode; children: React.ReactNode }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 p-4 text-left hover:bg-paper-50">
        <div className="min-w-0 flex-1 space-y-1">
          <Badges fb={fb}>{badges}</Badges>
          <p className="break-words text-sm font-bold text-ink-900">{fb.subject}</p>
          <p className="break-words text-xs text-ink-500">{line} · {formatDateTime(fb.created_at)}</p>
        </div>
        <ChevronDown size={16} className={cn('mt-1 shrink-0 text-ink-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-3 border-t border-ink-100 px-4 pb-4 pt-3">{children}</div>}
    </article>
  )
}

function StatusFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {[['', 'All'], ...STATUSES].map(([key, label]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold', value === key ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>{label}</button>
      ))}
    </div>
  )
}

function MyFeedback() {
  const qc = useQueryClient()
  const [params] = useSearchParams()
  const linked = Number(params.get('feedback')) || null
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(linked)
  const list = useQuery({
    queryKey: ['feedback', 'mine', status, page],
    queryFn: () => fetchPage<Feedback>('/sk-requirements/feedback/mine/', page, status ? { status } : {}),
    placeholderData: keepPreviousData, refetchInterval: 20_000,
  })
  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])

  const remove = (fb: Feedback) => confirmDialog({
    title: 'Delete this feedback?',
    description: 'Are you sure you want to delete this feedback? It will be removed from your personal Feedback Inbox, but its administrative record may be retained for legitimate review and accountability purposes.',
    confirmLabel: 'Delete Feedback', cancelLabel: 'Cancel', tone: 'danger', busyLabel: 'Deleting…',
    onConfirm: async () => {
      try { await feedbackApi.remove(fb.id) } catch (e) { throw new Error(refusal(e, 'It could not be deleted.')) }
      await qc.invalidateQueries({ queryKey: ['feedback'] })
      toast.success('Feedback deleted from your inbox')
    },
  })

  return (
    <div className="space-y-3">
      <StatusFilter value={status} onChange={v => { setStatus(v); setPage(1) }} />
      {list.isLoading ? <PageSpinner /> : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : !list.data?.results.length ? <EmptyState icon={MessageSquare} title="Nothing here yet" description="Feedback you send appears here with its status and the response" className="py-12" />
        : list.data.results.map(fb => (
          <Row key={fb.id} fb={fb} open={open === fb.id} onToggle={() => setOpen(open === fb.id ? null : fb.id)} line={`About ${aboutText(fb)}`}
            badges={fb.response ? <span className="rounded-full bg-primary-600 px-2 py-0.5 text-xs font-semibold text-white">{fb.responder === 'SK' ? 'SK responded' : 'LYDO responded'}</span> : null}>
            <Body fb={fb} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-400">Feedback #{fb.id}{fb.is_anonymous ? ' · your name is hidden from the recipient' : ''}</p>
              <button type="button" onClick={() => remove(fb)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"><Trash2 size={13} /> Delete</button>
            </div>
          </Row>
        ))}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
    </div>
  )
}

function Received() {
  const qc = useQueryClient()
  const auth = useAuthStore()
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)
  const [reporting, setReporting] = useState<ReceivedFeedback | null>(null)
  const list = useQuery({
    queryKey: ['feedback', 'received', status, page],
    queryFn: () => fetchPage<ReceivedFeedback>('/sk-requirements/feedback/', page, status ? { status } : {}),
    placeholderData: keepPreviousData, refetchInterval: 20_000,
  })
  useEffect(() => { if (list.data?.gone) setPage(p => Math.max(1, p - 1)) }, [list.data])
  const mark = useMutation({
    mutationFn: ({ id, status }: { id: number; status: FeedbackStatus }) => feedbackApi.update(id, { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['feedback'] }); toast.success('Status updated') },
    onError: e => toast.error(refusal(e, 'The status could not be updated.')),
  })

  return (
    <div className="space-y-3">
      <StatusFilter value={status} onChange={v => { setStatus(v); setPage(1) }} />
      {list.isLoading ? <PageSpinner /> : list.isError ? <QueryError onRetry={() => list.refetch()} />
        : !list.data?.results.length ? <EmptyState icon={Inbox} title="No feedback received" description="Feedback addressed to your council or organization appears here" className="py-12" />
        : list.data.results.map(fb => (
          <Row key={fb.id} fb={fb} open={open === fb.id} onToggle={() => setOpen(open === fb.id ? null : fb.id)} line={`From ${fb.submitter_name} · about ${aboutText(fb)}`}>
            <dl className="grid gap-x-4 gap-y-1 rounded-xl bg-paper-100 p-3 text-sm sm:grid-cols-2">
              {([['Sender', fb.submitter_name], ['Account type', fb.sender_type_display], ['Position', fb.sender_position], ['Barangay', fb.sender_barangay], ['Organization', fb.sender_organization]] as const)
                .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-xs text-ink-500">{k}</dt><dd className="break-words font-semibold text-ink-900">{v}</dd></div>)}
            </dl>
            <Body fb={fb} />
            {fb.recipient === 'sk' && auth.user?.youth_type === 'sk' && <SKReply fb={fb} />}
            <div className="flex flex-wrap items-center gap-2">
              {fb.recipient === 'sk' && auth.user?.youth_type === 'sk' && STATUSES.map(([key, label]) => (
                <button key={key} type="button" disabled={fb.status === key || mark.isPending} onClick={() => mark.mutate({ id: fb.id, status: key })}
                  className={cn('rounded-lg border px-3 py-1.5 text-xs font-semibold', fb.status === key ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-400')}>{label}</button>
              ))}
              {!fb.is_own && (fb.reported_by_me
                ? <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-ink-500"><Flag size={13} /> You reported this</span>
                : <button type="button" onClick={() => setReporting(fb)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"><Flag size={13} /> Report</button>)}
            </div>
          </Row>
        ))}
      <Pager page={page} count={list.data?.count ?? 0} onChange={setPage} disabled={list.isPlaceholderData} />
      {reporting && <ReportDialog fb={reporting} onClose={() => setReporting(null)} onSent={() => qc.invalidateQueries({ queryKey: ['feedback'] })} />}
    </div>
  )
}

/** The SK representative answers the feedback addressed to the barangay. The other SK officials only read it. */
function SKReply({ fb }: { fb: ReceivedFeedback }) {
  const qc = useQueryClient()
  const mine = useMyChecklist()
  const [text, setText] = useState('')
  const send = useMutation({
    mutationFn: () => feedbackApi.update(fb.id, { response: text.trim(), status: fb.status === 'received' ? 'acknowledged' : undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['feedback'] }); setText(''); toast.success('Your answer was sent.') },
    onError: e => toast.error(refusal(e, 'The answer could not be sent.')),
  })
  if (!mine.data?.representative?.representative?.is_me) {
    return <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">Only the SK representative of your barangay answers this. You can read it.</p>
  }
  return (
    <div className="space-y-2">
      <textarea className="input min-h-[64px] w-full text-sm" maxLength={2000} value={text} onChange={e => setText(e.target.value)} placeholder={fb.response ? 'Write a new answer' : 'Write your answer. The sender will read it.'} aria-label="Your answer" />
      <button type="button" className="btn-primary btn-sm" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : 'Send answer'}</button>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────────────
/** One place for everybody: send feedback, follow what you sent, and read what is addressed to you. */
export default function FeedbackInboxPage() {
  const auth = useAuthStore()
  const [params, setParams] = useSearchParams()
  const me = useQuery({ queryKey: ['feedback', 'me'], queryFn: feedbackApi.me, enabled: !!auth.user })

  const hero = <PageHero compact eyebrow="Participate" title="Feedback Inbox" description="Send feedback about SK officials, youth organizations or the youth community, and follow what happens to it" icon={MessageSquare} />
  if (!auth.user) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {hero}
        <div className="card space-y-3 p-6 text-center">
          <p className="text-sm text-ink-700">Sign in with a verified account to send feedback.</p>
          <Link to="/login?next=/sk-feedback" className="btn-primary inline-flex">Sign in</Link>
        </div>
      </div>
    )
  }
  if (me.isLoading) return <PageSpinner />
  if (me.isError || !me.data) return <QueryError onRetry={() => me.refetch()} />

  const tabs = [['send', 'Send feedback'], ['mine', 'My feedback'], ...(me.data.reads_inbox ? [['received', 'Received']] : [])]
  const asked = params.get('tab') ?? 'send'
  const tab = tabs.some(([k]) => k === asked) ? asked : 'send'

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {hero}
      <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-ink-200">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => setParams({ tab: key }, { replace: true })}
            className={cn('-mb-px shrink-0 whitespace-nowrap border-b-2 px-2.5 py-2.5 text-sm font-semibold sm:px-4', tab === key ? 'border-primary-600 text-primary-700' : 'border-transparent text-ink-500 hover:text-ink-800')}>{label}</button>
        ))}
      </div>
      {tab === 'send' && <SendForm me={me.data} onSent={() => setParams({ tab: 'mine' }, { replace: true })} />}
      {tab === 'mine' && <MyFeedback />}
      {tab === 'received' && (
        <>
          <p className="text-sm text-ink-600">Addressed to {me.data.inbox_names.join(', ')}. You see who sent each one unless they hid their name; email addresses are never shown.</p>
          <Received />
        </>
      )}
    </div>
  )
}
