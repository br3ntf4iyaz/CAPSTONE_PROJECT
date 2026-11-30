import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Award, ChevronLeft, ChevronRight, ChevronRight as Go, Download, Eye, Loader2, Search, ShieldAlert, X, CheckCircle2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import {
  DOC_STATUS, DemoBadge, DocPreview, LIFE, NYC_STATUS, REGISTRY, StatusBadge, errorText, fmtDate, openCertificate,
  type RegDetail, type RegDoc, type RegRow,
} from '@/portals/orgregistry/shared'
import {
  ActivityPanel, Analytics, CapacitySection, CertPanel, LifecycleRecords, LydcSection, MonitoringSection, NycPanel, RenewalsSection, SettingsPanel, StatusPanel,
} from './orgregistry/AdminRegistrySections'

/** LYDO's central place for youth organizations. Five places, by the work LYDO does:
 *  Home (what needs me now) · Applications (review) · Registered organizations (one page for each) · Monitoring · Settings and reports. */

export type Scope = 'all' | 'actual' | 'demo'

const MAIN = [
  { key: 'home', label: 'Home' },
  { key: 'applications', label: 'Organization Applications' },
  { key: 'registered', label: 'Registered Organizations' },
  { key: 'rejected', label: 'Rejected Organizations' },
  { key: 'monitoring', label: 'Monitoring' },
  { key: 'settings', label: 'Settings & Reports' },
] as const
type MainKey = typeof MAIN[number]['key']

function Pills<T extends string>({ items, value, onChange, small }: { items: readonly { key: T; label: string; badge?: number }[]; value: T; onChange: (k: T) => void; small?: boolean }) {
  return (
    <div className="-mx-1 overflow-x-auto pb-1">
      <ul className="flex min-w-max gap-1.5 px-1">
        {items.map(s => (
          <li key={s.key}>
            <button onClick={() => onChange(s.key)} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-bold transition', small ? 'px-3 py-1 text-xs' : 'px-4 py-2 text-sm',
              value === s.key ? 'border-primary-700 bg-primary-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>
              {s.label}{s.badge ? <span className={cn('rounded-full px-1.5 text-[11px]', value === s.key ? 'bg-white/25' : 'bg-amber-100 text-amber-800')}>{s.badge}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function AdminOrgRegistryPage() {
  const [params, setParams] = useSearchParams()
  const section = (params.get('s') as MainKey) || 'home'
  const [scope, setScope] = useState<Scope>('all')
  const [openId, setOpenId] = useState<number | null>(null)
  const go = (s: MainKey) => { setOpenId(null); setParams({ s }) }
  const stats = useQuery({ queryKey: ['registry-stats', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/stats/`, { params: { scope } })).data })
  const todo = stats.data?.todo ?? {}
  const cards = stats.data?.cards ?? {}
  const badges: Record<string, number> = {
    monitoring: (todo.renewals_to_decide ?? 0) + (todo.reports_to_review ?? 0) + (todo.lydc_to_verify ?? 0),
  }
  // the number of organizations in each list, shown in brackets: applications still to be decided, and organizations registered with LYDO
  const counts: Record<string, number> = { applications: Math.max(0, (cards.total ?? 0) - (cards.approved ?? 0) - (cards.rejected ?? 0)), registered: cards.approved ?? 0, rejected: cards.rejected ?? 0 }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Youth Organizations</h1>
          <p className="page-subtitle">Check the applications of youth organizations, register them with LYDO, and keep track of them afterwards.</p>
        </div>
        {(
          <label className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink-600">Show
            <select value={scope} onChange={e => setScope(e.target.value as Scope)} className="input min-w-[15rem] py-2 text-sm font-semibold">
              <option value="all">All Records</option><option value="actual">Real Applications Only</option><option value="demo">Demonstration Records Only</option>
            </select>
          </label>
        )}
      </header>

      <Pills items={MAIN.map(m => ({ ...m, label: m.key in counts ? `${m.label} (${counts[m.key]})` : m.label, badge: badges[m.key] }))} value={section} onChange={go} />

      {scope === 'demo' && <p className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-800">Demonstration records only. They are fictional and are not real organizations.</p>}

      {openId ? <OrgPage id={openId} onBack={() => setOpenId(null)} />
        : section === 'home' ? <Home scope={scope} stats={stats.data} loading={stats.isLoading} onGo={go} />
        : section === 'applications' ? <Applications scope={scope} onOpen={setOpenId} />
        : section === 'registered' ? <Registered scope={scope} onOpen={setOpenId} />
        : section === 'rejected' ? <Applications scope={scope} onOpen={setOpenId} rejectedOnly />
        : section === 'monitoring' ? <Monitoring scope={scope} />
        : <SettingsArea scope={scope} />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Home: what needs LYDO now, then the journey of an application in four steps
// ---------------------------------------------------------------------------------------------------------------------------------

function Home({ scope, stats, loading, onGo }: { scope: Scope; stats: any; loading: boolean; onGo: (s: MainKey) => void }) {
  if (loading || !stats) return <PageSpinner />
  const t = stats.todo ?? {}
  const c = stats.cards ?? {}
  const items = ([
    { n: t.applications_waiting, text: 'Application(s) waiting for you to start the review', to: 'applications' },
    { n: t.under_review, text: 'Application(s) you are still reviewing', to: 'applications' },
    { n: t.renewals_to_decide, text: 'Renewal(s) waiting for your decision', to: 'monitoring' },
    { n: t.reports_to_review, text: 'Report(s) to evaluate', to: 'monitoring' },
    { n: t.lydc_to_verify, text: 'LYDC representative(s) to verify', to: 'monitoring' },
    { n: t.renewals_due, text: 'Registration(s) ending soon or already ended', to: 'monitoring' },
    { n: t.incomplete_reports, text: 'Organization(s) without their annual report', to: 'monitoring' },
  ] as { n: number; text: string; to: MainKey }[]).filter(i => i.n > 0)
  const steps: [string, number, string][] = [
    ['1', (c.pending ?? 0), 'Waiting for Review'], ['2', c.under_review ?? 0, 'Under Review'],
    ['3', c.returned ?? 0, 'Returned to the Applicant'], ['4', c.approved ?? 0, 'Registered With LYDO'],
  ]
  return (
    <div className="space-y-5">
      <section className="card p-5">
        <h2 className="font-display text-lg font-bold text-ink-900">What Needs Your Attention Now</h2>
        {items.length === 0 ? (
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18} /> Nothing is waiting for you. Well done!</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-100">
            {items.map(i => (
              <li key={i.text}>
                <button onClick={() => onGo(i.to)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:text-primary-700">
                  <span className="flex items-center gap-3"><span className="grid h-8 min-w-8 place-items-center rounded-full bg-amber-100 px-2 text-sm font-extrabold text-amber-800">{i.n}</span><span className="text-sm font-semibold">{i.text}</span></span>
                  <Go size={16} className="text-ink-400" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {(t.waiting_for_applicants ?? 0) > 0 && <p className="mt-2 text-xs text-ink-500">{t.waiting_for_applicants} returned application(s) are waiting for the applicant to correct them (nothing to do yet).</p>}
      </section>

      <section>
        <h2 className="mb-2 font-display text-lg font-bold text-ink-900">How the Applications Are Going</h2>
        <ol className="grid gap-3 sm:grid-cols-4">
          {steps.map(([n, v, l]) => (
            <li key={n} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-bold uppercase text-ink-400">Step {n}</p>
              <p className="font-display text-3xl font-extrabold text-primary-800">{v}</p>
              <p className="text-xs font-semibold text-ink-700">{l}</p>
            </li>
          ))}
        </ol>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
          <span>Rejected: <strong>{c.rejected ?? 0}</strong></span><span>Drafts not yet submitted: <strong>{c.drafts ?? 0}</strong></span>
          {(c.suspended ?? 0) > 0 && <span className="font-bold text-amber-800">Suspended: {c.suspended}</span>}
          {(c.expired ?? 0) > 0 && <span className="font-bold text-red-700">Expired registrations: {c.expired}</span>}
        </p>
        <p className="mt-2 rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">
          <strong>Registered with LYDO</strong> is the local registration done by this office. <strong>NYC / YORP</strong> is separate: {c.endorsed ?? 0} endorsed to NYC, {c.nyc_registered ?? 0} confirmed by NYC.
          {scope === 'all' && ' Demonstration records are counted here; use the Show menu above to separate them.'}
        </p>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Registered organizations: one table; each organization has its own page
// ---------------------------------------------------------------------------------------------------------------------------------

function Registered({ scope, onOpen }: { scope: Scope; onOpen: (id: number) => void }) {
  const [search, setSearch] = useState('')
  const [life, setLife] = useState('')
  const q = useQuery({ queryKey: ['registry-registered', scope, { search, lifecycle: life }], queryFn: async () => (await apiClient.get(`${REGISTRY}/registered/`, { params: { scope, search, lifecycle: life } })).data as RegRow[] })
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input className="input w-full pl-8" placeholder="Search name or registration number" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <select className="input" value={life} onChange={e => setLife(e.target.value)}><option value="">All statuses</option>{['active', 'suspended', 'deactivated', 'revoked', 'inactive'].map(x => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select>
      </div>
      <p className="text-xs text-ink-600">Open an organization to see its certificate, NYC endorsement, status and reports in one place.</p>
      {q.isLoading ? <PageSpinner /> : (
        <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="border-b border-ink-100 bg-ink-50"><tr>{['Organization', 'Applicant', 'Type', 'Registration no.', 'Valid until', 'Status', 'NYC / YORP', ''].map(h => <th key={h} className={`whitespace-nowrap p-2.5 text-[11px] font-bold uppercase text-ink-500 ${h === 'Applicant' ? 'text-center' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {(q.data ?? []).map(r => (
                <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer border-b border-ink-50 hover:bg-primary-50/40">
                  <td className="p-2.5"><p className="font-semibold text-ink-900">{r.name}</p>{r.is_demo && <DemoBadge className="mt-1" />}</td>
                  <td className="p-2.5"><Applicant r={r} /></td>
                  <td className="p-2.5"><span className={r.org_kind === 'yo' ? 'badge-blue' : 'badge-purple'}>{r.org_kind.toUpperCase()}</span></td>
                  <td className="p-2.5 font-mono text-xs">{r.local_reg_number}</td>
                  <td className="p-2.5 text-xs">{fmtDate(r.valid_until)}{r.days_left != null && <span className={cn('block', r.days_left < 0 ? 'font-bold text-red-700' : r.days_left <= 60 ? 'font-bold text-amber-700' : 'text-ink-500')}>{r.days_left >= 0 ? `${r.days_left} days left` : 'expired'}</span>}</td>
                  <td className="p-2.5"><span className={LIFE[r.lifecycle]}>{r.lifecycle_display}</span></td>
                  <td className="p-2.5"><span className={NYC_STATUS[r.nyc_status]}>{r.nyc_status_display}</span></td>
                  <td className="p-2.5"><span className="inline-flex items-center gap-1 text-xs font-bold text-primary-700">Open <Go size={13} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data?.length && <p className="p-8 text-center text-sm text-ink-500">No registered organization yet. Approve an application first.</p>}
        </div>
      )}
    </div>
  )
}

const ORG_TABS = [
  { key: 'application', label: 'Application' }, { key: 'certificate', label: 'Certificate' }, { key: 'nyc', label: 'NYC Endorsement' },
  { key: 'status', label: 'Status & History' }, { key: 'activity', label: 'Reports & Renewal' },
] as const

function OrgPage({ id, onBack }: { id: number; onBack: () => void }) {
  const q = useQuery({ queryKey: ['registry-detail', id], queryFn: async () => (await apiClient.get(`${REGISTRY}/${id}/detail/`)).data as RegDetail })
  const [tab, setTab] = useState<typeof ORG_TABS[number]['key']>('application')
  const d = q.data
  if (!d) return <PageSpinner />
  const registered = d.app_status === 'approved'
  return (
    <div className="space-y-4">
      <button onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"><ArrowLeft size={15} /> Back to the list</button>
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="font-display text-xl font-bold">{d.name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-600"><StatusBadge status={d.app_status} />{registered && <span className={LIFE[d.lifecycle]}>{d.lifecycle_display}</span>}{d.is_demo && <DemoBadge />}<span>{d.org_kind_display}</span>{d.applicant && <span>· Applicant: <strong>{d.applicant}</strong> ({d.applicant_type_display})</span>}</p>
        </div>
        {registered && <button onClick={() => openCertificate(id).catch(e => toast.error(errorText(e)))} className="btn-primary btn-sm"><Award size={14} /> Certificate (PDF)</button>}
      </div>
      {registered && <Pills items={ORG_TABS} value={tab} onChange={setTab} small />}
      {(!registered || tab === 'application') && <ApplicationReview id={id} onBack={onBack} embedded />}
      {registered && tab === 'certificate' && <CertPanel id={id} />}
      {registered && tab === 'nyc' && <NycPanel id={id} />}
      {registered && tab === 'status' && <StatusPanel id={id} />}
      {registered && tab === 'activity' && <ActivityPanel id={id} />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Monitoring and Settings: a few related lists under one heading each
// ---------------------------------------------------------------------------------------------------------------------------------

function Monitoring({ scope }: { scope: Scope }) {
  const [tab, setTab] = useState<'reports' | 'renewals' | 'lydc'>('reports')
  return (
    <div className="space-y-4">
      <Pills small value={tab} onChange={setTab} items={[{ key: 'reports', label: 'Annual Reports & Updates' }, { key: 'renewals', label: 'Renewals (Every 3 Years)' }, { key: 'lydc', label: 'LYDC Representatives' }]} />
      {tab === 'reports' ? <MonitoringSection scope={scope} /> : tab === 'renewals' ? <RenewalsSection scope={scope} /> : <LydcSection scope={scope} />}
    </div>
  )
}

function SettingsArea({ scope }: { scope: Scope }) {
  const [tab, setTab] = useState<'stats' | 'capacity' | 'records' | 'policy'>('stats')
  return (
    <div className="space-y-4">
      <Pills small value={tab} onChange={setTab} items={[{ key: 'stats', label: 'Statistics & Export' }, { key: 'capacity', label: 'Trainings & Opportunities' }, { key: 'records', label: 'Suspension & Revocation Records' }, { key: 'policy', label: 'Registration Policy' }]} />
      {tab === 'stats' ? <Analytics scope={scope} /> : tab === 'capacity' ? <CapacitySection /> : tab === 'records' ? <LifecycleRecords scope={scope} /> : <SettingsPanel />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------

const TYPE_BADGE: Record<string, string> = { general_youth: 'badge-blue', sk: 'badge-yellow', youth_org_leader: 'badge-purple' }

/** Who registered (or is registering) the organization: the person and what kind of account they have. */
function Applicant({ r }: { r: RegRow }) {
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <p className="text-sm font-bold leading-tight text-ink-900">{r.applicant || '-'}</p>
      {r.applicant_type_display && <span className={cn('mt-1 inline-block text-[11px]', TYPE_BADGE[r.applicant_type ?? ''] ?? 'badge-gray')}>{r.applicant_type_display}</span>}
    </div>
  )
}

function Applications({ scope, onOpen, rejectedOnly }: { scope: Scope; onOpen: (id: number) => void; rejectedOnly?: boolean }) {
  const [f, setF] = useState({ search: '', kind: '', applicant_type: '', status: rejectedOnly ? 'rejected' : '', date_from: '', date_to: '', ordering: '-submitted_at', page: 1 })
  const q = useQuery({
    queryKey: ['registry-apps', scope, f], placeholderData: p => p,
    queryFn: async () => (await apiClient.get(`${REGISTRY}/applications/`, { params: { ...f, scope, page_size: 10 } })).data as { count: number; page: number; results: RegRow[] },
  })
  const set = (v: Partial<typeof f>) => setF(s => ({ ...s, page: 1, ...v }))
  const pages = Math.max(1, Math.ceil((q.data?.count ?? 0) / 10))
  const sort = (k: string) => set({ ordering: f.ordering === k ? `-${k}` : k })
  const Th = ({ k, children }: { k?: string; children: React.ReactNode }) => (
    <th className="whitespace-nowrap p-2.5 text-left text-[11px] font-bold uppercase text-ink-500">{k ? <button onClick={() => sort(k)} className="uppercase hover:text-primary-700">{children}{f.ordering.replace('-', '') === k ? (f.ordering.startsWith('-') ? ' ↓' : ' ↑') : ''}</button> : children}</th>
  )
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
        <div className="relative lg:col-span-2"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input className="input w-full pl-8" placeholder="Search name, reference or advocacy" value={f.search} onChange={e => set({ search: e.target.value })} /></div>
        <select className="input" value={f.kind} onChange={e => set({ kind: e.target.value })}><option value="">All classifications</option><option value="yo">Youth Organization (YO)</option><option value="yso">Youth-Serving (YSO)</option></select>
        <select className="input" value={f.applicant_type} onChange={e => set({ applicant_type: e.target.value })}><option value="">All Applicants</option><option value="general_youth">General Youth</option><option value="sk">SK Officials</option><option value="youth_org_leader">Youth Organization Leaders</option></select>
        {!rejectedOnly && <select className="input" value={f.status} onChange={e => set({ status: e.target.value })}>
          <option value="">All statuses</option>
          {[['submitted,pending_review,resubmitted', 'Pending'], ['under_evaluation', 'Under evaluation'], ['returned', 'Returned']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>}
        <input type="date" className="input" aria-label="From date" value={f.date_from} onChange={e => set({ date_from: e.target.value })} />
        <input type="date" className="input" aria-label="To date" value={f.date_to} onChange={e => set({ date_to: e.target.value })} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b border-ink-100 bg-ink-50"><tr><Th k="reference_number">Reference</Th><Th k="name">Organization</Th><th className="whitespace-nowrap p-2.5 text-center text-[11px] font-bold uppercase text-ink-500">Applicant</th><Th k="org_kind">Type</Th><Th>Affiliation</Th><Th k="advocacy">Advocacy</Th><Th>Members</Th><Th k="submitted_at">Applied</Th><Th k="app_status">Status</Th><Th>Action</Th></tr></thead>
          <tbody>
            {(q.data?.results ?? []).map(r => (
              <tr key={r.id} className="border-b border-ink-50 hover:bg-ink-50/60">
                <td className="p-2.5 font-mono text-xs">{r.reference_number || '-'}</td>
                <td className="p-2.5"><p className="font-semibold text-ink-900">{r.name}</p>{r.is_demo && <DemoBadge className="mt-1" />}</td>
                <td className="p-2.5"><Applicant r={r} /></td>
                <td className="p-2.5"><span className={r.org_kind === 'yo' ? 'badge-blue' : 'badge-purple'}>{r.org_kind.toUpperCase()}</span></td>
                <td className="p-2.5 text-xs">{r.classification_display}</td>
                <td className="p-2.5 text-xs">{r.advocacy}</td>
                <td className="p-2.5 text-center">{r.members}</td>
                <td className="whitespace-nowrap p-2.5 text-xs">{fmtDate(r.submitted_at)}</td>
                <td className="p-2.5"><StatusBadge status={r.app_status} /></td>
                <td className="p-2.5"><button onClick={() => onOpen(r.id)} className="btn-secondary btn-sm">{rejectedOnly ? 'Review Again' : 'Review'}</button></td>
              </tr>
            ))}
            {q.isLoading && <tr><td colSpan={10} className="p-8 text-center"><Loader2 className="mx-auto animate-spin text-ink-400" /></td></tr>}
            {!q.isLoading && !(q.data?.results.length) && <tr><td colSpan={10} className="p-8 text-center text-sm text-ink-500">{rejectedOnly ? 'No rejected organization. Applications that LYDO rejects are kept here and can be reviewed again.' : 'No organization application matches. New applications appear here; approved ones move to Registered Organizations.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-ink-600">
        <span>{q.data?.count ?? 0} application(s)</span>
        <div className="flex items-center gap-2">
          <button disabled={f.page <= 1} onClick={() => setF(s => ({ ...s, page: s.page - 1 }))} className="btn-ghost btn-sm" aria-label="Previous page"><ChevronLeft size={14} /></button>
          <span>Page {f.page} of {pages}</span>
          <button disabled={f.page >= pages} onClick={() => setF(s => ({ ...s, page: s.page + 1 }))} className="btn-ghost btn-sm" aria-label="Next page"><ChevronRight size={14} /></button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------

function Block({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><h3 className="font-display text-base font-bold text-ink-900">{title}</h3>{right}</div>
      {children}
    </section>
  )
}

function ApplicationReview({ id, onBack, embedded }: { id: number; onBack: () => void; embedded?: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['registry-detail', id], queryFn: async () => (await apiClient.get(`${REGISTRY}/${id}/detail/`)).data as RegDetail })
  const [preview, setPreview] = useState<RegDoc | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [returning, setReturning] = useState(false)
  const [returnNote, setReturnNote] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const d = q.data
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-detail', id] }); qc.invalidateQueries({ queryKey: ['registry-apps'] }); qc.invalidateQueries({ queryKey: ['registry-stats'] }); qc.invalidateQueries({ queryKey: ['registry-registered'] }); qc.invalidateQueries({ queryKey: ['registry-mine'] }) }
  const act = useMutation({
    mutationFn: async ({ path, body }: { path: string; body?: object }) => (await apiClient.post(`${REGISTRY}/${id}/${path}/`, body ?? {})).data,
    onSuccess: () => { toast.success('Saved'); refresh() }, onError: e => toast.error(errorText(e)),
  })
  if (q.isLoading || !d) return <PageSpinner />
  const withLydo = ['submitted', 'pending_review', 'resubmitted', 'under_evaluation'].includes(d.app_status)
  const review = (code: string, status: string, fallbackNote = '') => act.mutate({ path: 'review-doc', body: { code, status, note: notes[code] || fallbackNote } })
  const approve = async () => {
    const ok = await confirmDialog({ title: `Approve ${d.name} for local registration?`, description: `This registers the organization LOCALLY with LYDO and issues a registration number. It does not make the organization NYC / YORP accredited. The registration is valid for the period in your settings unless you pick a date.`, confirmLabel: 'Yes, approve', tone: 'primary' })
    if (ok) act.mutate({ path: 'approve', body: { valid_until: validUntil || undefined } })
  }
  const reject = async () => {
    const reason = window.prompt('Reason for rejecting this application (required). The applicant will read it:')
    if (!reason?.trim()) return
    const ok = await confirmDialog({ title: `Reject ${d.name}?`, description: 'The applicant is told and can read your reason.', confirmLabel: 'Yes, reject it', tone: 'danger' })
    if (ok) act.mutate({ path: 'reject', body: { note: reason } })
  }
  return (
    <div className="space-y-4">
      {!embedded && <button onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"><ArrowLeft size={15} /> Back to the list</button>}
      <div className="card flex flex-wrap items-start justify-between gap-3 p-4">
        <div>
          <h2 className="font-display text-xl font-bold">{d.name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-600"><StatusBadge status={d.app_status} />{d.is_demo && <DemoBadge />}<span>Ref. {d.reference_number || '-'}</span><span>Updated {fmtDate(d.updated_at)}</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          {['submitted', 'pending_review', 'resubmitted'].includes(d.app_status) && <button onClick={() => act.mutate({ path: 'start-review' })} className="btn-secondary btn-sm">Start evaluation</button>}
          {withLydo && <button onClick={() => setReturning(true)} className="btn-secondary btn-sm">Return for compliance</button>}
          {withLydo && <button onClick={reject} className="btn-danger btn-sm">Reject</button>}
          {withLydo && <button onClick={approve} className="btn-primary btn-sm">Approve for local registration</button>}
          {d.app_status === 'rejected' && <button onClick={async () => { if (await confirmDialog({ title: `Review ${d.name} again?`, description: 'The application goes back to Under Evaluation, so you can verify the documents and approve, return or reject it again. The applicant is told.', confirmLabel: 'Yes, reopen it', tone: 'primary' })) act.mutate({ path: 'reopen' }) }} className="btn-primary btn-sm">Reopen for Review</button>}
          {d.app_status === 'approved' && <button onClick={() => openCertificate(d.id).catch(e => toast.error(errorText(e)))} className="btn-primary btn-sm"><Award size={14} /> Certificate (PDF)</button>}
        </div>
      </div>

      {withLydo && (
        <div className="rounded-xl border border-ink-200 bg-white p-3 text-sm">
          {d.approve_blockers && d.approve_blockers.length > 0
            ? <><p className="flex items-center gap-1.5 font-bold text-amber-800"><ShieldAlert size={15} /> Not ready to approve yet</p><ul className="mt-1 list-disc pl-5 text-xs text-ink-700">{d.approve_blockers.map(b => <li key={b}>{b}</li>)}</ul></>
            : <p className="font-bold text-emerald-800">All qualifications are met and every document is verified: it can be approved.</p>}
          <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-600">Registration valid until (optional, otherwise the default period):<input type="date" className="input" value={validUntil} onChange={e => setValidUntil(e.target.value)} /></label>
        </div>
      )}

      {d.app_status === 'rejected' && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-bold">This application was rejected</p>
          {d.admin_notes && <p className="mt-1"><strong>Reason given:</strong> {d.admin_notes}</p>}
          <p className="mt-1 text-xs">The documents and details below are kept. Use Reopen for Review if it should be evaluated again.</p>
        </div>
      )}

      {returning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm font-bold text-amber-900">Return for compliance</p>
          <p className="text-xs text-amber-900">Mark the documents that need correction below (Needs Revision, with a comment), then write the message to the applicant.</p>
          <textarea className="input mt-2 w-full" rows={3} value={returnNote} onChange={e => setReturnNote(e.target.value)} placeholder="e.g. Your Constitution and By-Laws requires revision. Please submit the complete and updated version." />
          <div className="mt-2 flex gap-2"><button className="btn-primary btn-sm" onClick={() => act.mutate({ path: 'return', body: { note: returnNote } }, { onSuccess: () => setReturning(false) })}>Send to applicant</button><button className="btn-ghost btn-sm" onClick={() => setReturning(false)}>Cancel</button></div>
        </div>
      )}

      <Block title="A. Organization profile">
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {([['Classification', `${d.org_kind_display} · ${d.classification_display}`], ['Date established', fmtDate(d.date_established)], ['Address', `${d.address}, ${d.barangay}`], ['Contact', `${d.contact_phone} · ${d.contact_email}`],
            ['President / head', d.contact_person], ['Advocacy', d.advocacy], ['Purpose', d.purpose], ['Activities', d.activities]] as [string, string][]).map(([k, v]) => <div key={k}><dt className="text-[11px] font-bold uppercase text-ink-500">{k}</dt><dd className="break-words text-ink-900">{v || '-'}</dd></div>)}
        </dl>
      </Block>

      <Block title="B. Qualifications">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          <li className="rounded-lg bg-ink-50 p-2.5"><strong>Classification:</strong> {d.org_kind_display}</li>
          <li className={cn('rounded-lg p-2.5', d.members_list.length >= d.min_members ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900')}><strong>Members:</strong> {d.members_list.length} (minimum {d.min_members}) {d.members_list.length >= d.min_members ? 'qualified' : 'not enough'}</li>
          <li className="rounded-lg bg-ink-50 p-2.5"><strong>Residency / school:</strong> {d.members_list.filter(m => m.residency === 'resident').length} residents, {d.members_list.filter(m => m.residency === 'student').length} students in Lucena City</li>
          <li className="rounded-lg bg-ink-50 p-2.5"><strong>Centers of Participation:</strong> {d.center_labels.join(', ') || '-'}</li>
        </ul>
        {d.blockers.length > 0 && <ul className="list-disc pl-5 text-xs text-red-800">{d.blockers.map(b => <li key={b}>{b}</li>)}</ul>}
      </Block>

      <Block title={`C. Officers and advisers (${d.officers_list.length})`}>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-xs"><thead className="text-left text-ink-500"><tr><th className="p-1.5">Name</th><th>Position</th><th>Age</th><th>Barangay</th><th>Contact</th></tr></thead>
          <tbody>{d.officers_list.map(o => <tr key={o.id} className="border-t border-ink-100"><td className="p-1.5 font-semibold">{o.name}</td><td>{o.position}{o.is_adviser ? ' (adviser)' : ''}</td><td>{o.age ?? '-'}</td><td>{o.barangay}</td><td>{o.contact}</td></tr>)}</tbody></table></div>
      </Block>

      <Block title={`D. Masterlist of members (${d.members_list.length})`}>
        <div className="max-h-72 overflow-auto"><table className="w-full min-w-[600px] text-xs"><thead className="sticky top-0 bg-white text-left text-ink-500"><tr><th className="p-1.5">Name</th><th>Age</th><th>Gender</th><th>Barangay</th><th>Lives / studies</th><th>Guardian consent</th></tr></thead>
          <tbody>{d.members_list.map(m => <tr key={m.id} className="border-t border-ink-100"><td className="p-1.5 font-semibold">{m.name}</td><td>{m.age}</td><td>{m.gender}</td><td>{m.barangay}</td><td>{m.residency === 'student' ? `Student, ${m.school}` : 'Resident'}</td><td>{m.age < 18 ? (m.guardian_consent ? 'Yes' : 'No') : '-'}</td></tr>)}</tbody></table></div>
      </Block>

      <Block title="E. Documentary requirements">
        <ul className="space-y-2">
          {d.documents.map(doc => (
            <li key={doc.code} className="rounded-xl border border-ink-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-sm font-bold">{doc.name} {doc.is_optional && <span className="badge-gray ml-1">Optional</span>}</p><p className="text-xs text-ink-500">{doc.hint}</p></div>
                {doc.has_file ? <span className={DOC_STATUS[doc.review_status]}>{doc.review_status_display}</span> : <span className={doc.is_optional ? 'badge-gray' : 'badge-red'}>{doc.is_optional ? 'Not submitted' : 'Missing'}</span>}
              </div>
              {doc.has_file && (
                <>
                  <p className="mt-1 text-xs text-ink-600">{doc.original_name} · uploaded {fmtDate(doc.uploaded_at)}</p>
                  {doc.review_note && <p className="mt-1 rounded bg-ink-50 p-1.5 text-xs"><strong>Comment:</strong> {doc.review_note}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button onClick={() => setPreview(doc)} className="btn-ghost btn-sm"><Eye size={13} /> Open / preview</button>
                    <input className="input h-8 min-w-[180px] flex-1 text-xs" placeholder="Comment (required unless verifying)" value={notes[doc.code] ?? ''} onChange={e => setNotes(n => ({ ...n, [doc.code]: e.target.value }))} />
                    <button onClick={() => review(doc.code, 'verified')} className="btn-secondary btn-sm">Verified</button>
                    <button onClick={() => review(doc.code, 'revision')} className="btn-secondary btn-sm">Needs revision</button>
                    <button onClick={() => review(doc.code, 'rejected')} className="btn-ghost btn-sm text-red-700">Rejected</button>
                    <button onClick={() => review(doc.code, 'revision', 'This document is missing or could not be opened.')} className="btn-ghost btn-sm">Mark missing</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </Block>

      <Block title="History">
        <ul className="space-y-1.5 text-xs">
          {d.history.map(h => <li key={h.id} className="flex flex-wrap gap-x-2 border-b border-ink-50 pb-1.5"><span className="font-mono text-ink-500">{fmtDate(h.at)}</span><span className="badge-gray">{h.kind}</span><span className="font-semibold">{h.action}</span>{h.to_value && <span className="text-ink-500">→ {h.to_value}</span>}{h.note && <span className="text-ink-700">“{h.note}”</span>}<span className="text-ink-400">{h.by}</span></li>)}
          {d.history.length === 0 && <li className="text-ink-500">No history yet.</li>}
        </ul>
      </Block>
      {preview?.file_url && <DocPreview url={preview.file_url} name={preview.original_name || preview.name} onClose={() => setPreview(null)} />}
    </div>
  )
}

