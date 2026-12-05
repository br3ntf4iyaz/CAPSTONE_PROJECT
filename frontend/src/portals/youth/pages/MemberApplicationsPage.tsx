import { countOf, plural } from '@/utils/plural'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, CheckCircle2, Clock, Inbox, RotateCcw, ShieldCheck, Users, XCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { cn } from '@/utils'
import { APP_STATUS, AppHistory, type AppStatus, type OrgApplicationRow } from '../components/OrgJoin'

const TABS: { key: 'waiting' | 'members' | 'closed' | 'all'; label: string; one?: string; match: (s: AppStatus) => boolean }[] = [
  { key: 'waiting', label: 'Waiting for you', match: s => s === 'pending' || s === 'reviewing' },
  { key: 'members', label: 'Members', one: 'Member', match: s => s === 'accepted' },
  { key: 'closed', label: 'Not approved', match: s => s === 'declined' || s === 'revoked' || s === 'revision' },
  { key: 'all', label: 'All', match: () => true },
]

const when = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })

/**
 * Member applications, for the leader of an organization. The leader decides on each applicant (not LYDO): approve, ask for a fix, reject,
 * or remove a member. The person is told right away, and every step is kept in the history.
 */
export default function MemberApplicationsPage({ orgId }: { orgId?: number } = {}) {
  const qc = useQueryClient()
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('waiting')
  const [org, setOrg] = useState<number | 'all'>(orgId ?? 'all')   // with an orgId it is a part of My Organizations, for that one only
  const [acting, setActing] = useState<{ id: number; status: 'declined' | 'revision' | 'revoked' } | null>(null)
  const [note, setNote] = useState('')

  const q = useQuery<OrgApplicationRow[]>({
    queryKey: ['my-members'],
    queryFn: () => apiClient.get('/youth-orgs/my-members/').then(r => r.data),
    refetchInterval: 20_000,
  })

  const decide = useMutation({
    mutationFn: (v: { orgId: number; application: number; status: AppStatus; note?: string }) =>
      apiClient.post(`/youth-orgs/${v.orgId}/decide-application/`, { application: v.application, status: v.status, note: v.note ?? '' }),
    onSuccess: () => {
      toast.success('Saved. The person was told.')
      setActing(null); setNote('')
      qc.invalidateQueries({ queryKey: ['my-members'] })
      qc.invalidateQueries({ queryKey: ['my-org-submissions'] })
    },
    onError: (e: any) => toast.error(String(e?.response?.data?.detail ?? 'Could not save.')),
  })

  if (q.isLoading) return <PageSpinner />
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />

  const embedded = orgId !== undefined
  const all = (q.data ?? []).filter(a => !embedded || a.organization === orgId)
  const orgs = [...new Map(all.map(a => [a.organization, a.organization_name])).entries()]
  const inOrg = all.filter(a => org === 'all' || a.organization === org)
  const t = TABS.find(x => x.key === tab)!
  const rows = inOrg.filter(a => t.match(a.status))
  const count = (key: (typeof TABS)[number]['key']) => inOrg.filter(a => TABS.find(x => x.key === key)!.match(a.status)).length

  const approve = async (a: OrgApplicationRow) => {
    const ok = await confirmDialog({
      title: `Approve ${a.applicant_name}?`,
      description: `${a.applicant_name} becomes a member of ${a.organization_name} and is told right away.`,
      confirmLabel: 'Yes, approve',
      tone: 'primary',
    })
    if (ok) decide.mutate({ orgId: a.organization, application: a.id, status: 'accepted' })
  }
  const send = async (a: OrgApplicationRow, status: 'declined' | 'revision' | 'revoked') => {
    const copy = {
      declined: { title: `Reject ${a.applicant_name}?`, description: 'The person is told and reads your reason. They may apply again later.', confirmLabel: 'Yes, reject', tone: 'danger' as const },
      revision: { title: `Ask ${a.applicant_name} to fix the application?`, description: 'The person reads what to fix and can send the application again.', confirmLabel: 'Yes, ask for a fix', tone: 'primary' as const },
      revoked: { title: `Remove ${a.applicant_name} as a member?`, description: 'The person is told and reads your reason. They cannot just apply again. The history is kept.', confirmLabel: 'Yes, remove', tone: 'danger' as const },
    }[status]
    if (await confirmDialog(copy)) decide.mutate({ orgId: a.organization, application: a.id, status, note: note.trim() })
  }

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-6 pb-12'}>
      {!embedded && <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 p-7 text-white shadow-lg sm:p-9">
        <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-56 w-56 rounded-full bg-accent-400/20 blur-2xl" />
        <p className="text-[11px] font-bold uppercase tracking-wider text-accent-300">Your organization</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Member applications</h1>
        <p className="mt-2 max-w-2xl text-primary-100">
          People who want to join your organization apply here. <strong className="text-white">You decide</strong> who becomes a member, not LYDO.
          LYDO only verifies the organization itself.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-semibold"><Clock size={14} className="text-accent-300" /> {all.filter(a => a.status === 'pending' || a.status === 'reviewing').length} waiting for you</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-semibold"><Users size={14} className="text-accent-300" /> {countOf(all.filter(a => a.status === 'accepted').length, 'member')}</span>
        </div>
      </header>}

      {!embedded && orgs.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose an organization">
          {([['all', 'All my organizations'] as [number | 'all', string], ...orgs]).map(([id, name]) => (
            <button key={String(id)} type="button" onClick={() => setOrg(id)}
              className={cn('rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors', org === id ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>{name}</button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map(x => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}
            className={cn('inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors', tab === x.key ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>
            {plural(count(x.key), x.one ?? x.label, x.label)}
            <span className={cn('rounded-full px-1.5 text-[11px] font-bold', tab === x.key ? 'bg-white/20' : 'bg-ink-100 text-ink-600', x.key === 'waiting' && count('waiting') > 0 && tab !== x.key && 'bg-red-500 text-white')}>{count(x.key)}</span>
          </button>
        ))}
      </div>

      {all.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-ink-200 bg-white p-10 text-center">
          <Inbox className="mx-auto mb-3 text-ink-300" size={36} />
          <p className="font-display text-lg font-bold text-ink-900">No applications yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-600">When someone applies to join your organization, you will see it here and get a notification.
            People can apply once your organization is approved by LYDO and open for members.</p>
          <Link to="/organizations" className="btn-primary btn-sm mt-4 inline-flex">Open the directory</Link>
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-ink-100 bg-white p-6 text-center text-sm text-ink-500">Nothing here right now.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map(a => {
            const st = APP_STATUS[a.status]
            const snap = a.snapshot ?? {}
            const open = acting?.id === a.id
            return (
              <li key={a.id} className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-lg font-bold text-ink-900">{a.applicant_name}</p>
                    <p className="text-xs text-ink-500">{a.organization_name} · {a.reference_number} · sent {when(a.created_at)}</p>
                  </div>
                  <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold', st.cls)}><st.Icon size={12} /> {st.label}</span>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                  <div><dt className="text-[11px] uppercase text-ink-400">Barangay</dt><dd className="font-semibold text-ink-800">{snap.barangay || 'not set'}</dd></div>
                  <div><dt className="text-[11px] uppercase text-ink-400">Age</dt><dd className="font-semibold text-ink-800">{snap.age ?? 'not set'}</dd></div>
                  <div className="col-span-2"><dt className="text-[11px] uppercase text-ink-400">School or workplace</dt><dd className="font-semibold text-ink-800">{snap.school || 'not set'}</dd></div>
                </dl>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700"><ShieldCheck size={13} /> Their identity was verified by LYDO.</p>

                {a.message && <p className="mt-3 rounded-xl bg-ink-50 p-3 text-sm text-ink-700"><span className="mb-0.5 block text-[11px] font-semibold uppercase text-ink-500">Why they want to join</span>{a.message}</p>}
                {a.decision_note && !['pending', 'reviewing'].includes(a.status) && <p className="mt-2 text-xs text-ink-500"><strong>Your note:</strong> {a.decision_note}</p>}

                {(a.status === 'pending' || a.status === 'reviewing' || a.status === 'accepted') && (open ? (
                  <div className="mt-3 space-y-2 rounded-xl border border-ink-100 bg-paper-50 p-3">
                    <textarea className="input resize-none text-sm" rows={2} maxLength={500} autoFocus value={note} onChange={e => setNote(e.target.value)}
                      placeholder={acting!.status === 'revision' ? 'What must the person fix?' : acting!.status === 'revoked' ? 'Why is the person removed? They will read it.' : 'Why is it rejected? The person will read it.'} />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={note.trim().length < 5 || decide.isPending} onClick={() => send(a, acting!.status)}
                        className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40', acting!.status === 'revision' ? 'bg-orange-600' : 'bg-red-600')}>
                        {acting!.status === 'revision' ? 'Ask for a fix' : acting!.status === 'revoked' ? 'Remove member' : 'Reject'}
                      </button>
                      <button type="button" onClick={() => setActing(null)} className="text-sm font-semibold text-ink-500">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {a.status !== 'accepted' && (
                      <>
                        <button type="button" disabled={decide.isPending} onClick={() => approve(a)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"><CheckCircle2 size={15} /> Approve</button>
                        <button type="button" onClick={() => { setActing({ id: a.id, status: 'revision' }); setNote('') }} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50"><RotateCcw size={15} /> Ask for a fix</button>
                        <button type="button" onClick={() => { setActing({ id: a.id, status: 'declined' }); setNote('') }} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"><XCircle size={15} /> Reject</button>
                      </>
                    )}
                    {a.status === 'accepted' && (
                      <button type="button" onClick={() => { setActing({ id: a.id, status: 'revoked' }); setNote('') }} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"><Ban size={15} /> Remove member</button>
                    )}
                  </div>
                ))}

                {a.history.length > 1 && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-xs font-semibold text-primary-700">History ({a.history.length})</summary>
                    <div className="mt-2"><AppHistory rows={a.history} /></div>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
