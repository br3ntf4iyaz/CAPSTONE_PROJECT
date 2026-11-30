import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Award, BarChart3, Building2, CalendarClock, ChevronLeft, ChevronRight, ClipboardCheck, Download, Eye, FileText, Gavel, GraduationCap, Handshake,
  LayoutDashboard, Loader2, Search, ShieldAlert, Users, Landmark, X,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import {
  DOC_STATUS, DemoBadge, DocPreview, REGISTRY, StatusBadge, errorText, fmtDate, openCertificate,
  type RegDetail, type RegDoc, type RegRow,
} from '@/portals/orgregistry/shared'
import AdminYORPPage from './AdminYORPPage'
import { Analytics, CapacitySection, LifecycleRecords, LydcSection, MonitoringSection, NycSection, RegisteredSection, RenewalsSection, SettingsPanel } from './orgregistry/AdminRegistrySections'

/** LYDO's central place for youth organizations: applications, verification, local registration, NYC tracking, monitoring. */

export type Scope = 'all' | 'actual' | 'demo'

const SECTIONS = [
  { key: 'dashboard', label: 'Registration Dashboard', icon: LayoutDashboard },
  { key: 'applications', label: 'Applications & Verification', icon: ClipboardCheck },
  { key: 'registered', label: 'Registered Organizations', icon: Building2 },
  { key: 'certificates', label: 'Local Certificates', icon: Award },
  { key: 'nyc', label: 'NYC Endorsement & YORP', icon: Landmark },
  { key: 'lydc', label: 'LYDC Participation', icon: Users },
  { key: 'monitoring', label: 'Monitoring & Compliance', icon: FileText },
  { key: 'renewals', label: 'Renewal Management', icon: CalendarClock },
  { key: 'records', label: 'Suspension & Revocation', icon: Gavel },
  { key: 'capacity', label: 'Capacity Building', icon: GraduationCap },
  { key: 'database', label: 'Database & Reports', icon: BarChart3 },
  { key: 'directory', label: 'Directory entries & members', icon: Handshake },
] as const
type SectionKey = typeof SECTIONS[number]['key']

export default function AdminOrgRegistryPage() {
  const [params, setParams] = useSearchParams()
  const legacyTab = params.get('tab')
  const section = (legacyTab ? 'directory' : (params.get('s') as SectionKey)) || 'dashboard'
  const [scope, setScope] = useState<Scope>('all')
  const [openId, setOpenId] = useState<number | null>(null)
  const go = (s: SectionKey) => { setOpenId(null); setParams({ s }) }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Youth Organization Registration and Verification</h1>
          <p className="page-subtitle">Verify applications, register organizations locally, track the NYC / YORP endorsement and monitor registered organizations.</p>
        </div>
        {section !== 'directory' && (
          <div role="group" aria-label="Which records" className="inline-flex rounded-xl border border-ink-200 bg-white p-1 text-xs font-bold">
            {([['all', 'All records'], ['actual', 'Actual applications'], ['demo', 'Demonstration records']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setScope(k)} className={cn('rounded-lg px-3 py-1.5', scope === k ? 'bg-primary-700 text-white' : 'text-ink-700 hover:bg-ink-50')}>{l}</button>
            ))}
          </div>
        )}
      </header>

      <nav aria-label="Sections" className="-mx-1 overflow-x-auto pb-1">
        <ul className="flex min-w-max gap-1.5 px-1">
          {SECTIONS.map(s => (
            <li key={s.key}>
              <button onClick={() => go(s.key)} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold transition',
                section === s.key ? 'border-primary-700 bg-primary-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>
                <s.icon size={13} /> {s.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {scope === 'demo' && section !== 'directory' && <p className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-800">You are looking at demonstration records only. They are fictional and are not real organizations.</p>}

      {openId ? <ApplicationReview id={openId} onBack={() => setOpenId(null)} />
        : section === 'dashboard' ? <Dashboard scope={scope} onGo={go} />
        : section === 'applications' ? <Applications scope={scope} onOpen={setOpenId} />
        : section === 'registered' ? <RegisteredSection scope={scope} onOpen={setOpenId} />
        : section === 'certificates' ? <RegisteredSection scope={scope} onOpen={setOpenId} certificates />
        : section === 'nyc' ? <NycSection scope={scope} />
        : section === 'lydc' ? <LydcSection scope={scope} />
        : section === 'monitoring' ? <MonitoringSection scope={scope} />
        : section === 'renewals' ? <RenewalsSection scope={scope} />
        : section === 'records' ? <LifecycleRecords scope={scope} />
        : section === 'capacity' ? <CapacitySection />
        : section === 'database' ? <><Analytics scope={scope} /><SettingsPanel /></>
        : <AdminYORPPage />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------

function Dashboard({ scope, onGo }: { scope: Scope; onGo: (s: SectionKey) => void }) {
  const q = useQuery({ queryKey: ['registry-stats', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/stats/`, { params: { scope } })).data })
  if (q.isLoading) return <PageSpinner />
  const c = q.data?.cards ?? {}
  const cards: [string, number, string, string][] = [
    ['Total applications', c.total, 'text-primary-800 bg-primary-50', 'applications'], ['Pending applications', c.pending, 'text-amber-800 bg-amber-50', 'applications'],
    ['Under review', c.under_review, 'text-sky-800 bg-sky-50', 'applications'], ['Returned for compliance', c.returned, 'text-orange-800 bg-orange-50', 'applications'],
    ['Approved / locally registered', c.approved, 'text-emerald-800 bg-emerald-50', 'registered'], ['Rejected', c.rejected, 'text-red-800 bg-red-50', 'applications'],
    ['Endorsed to NYC', c.endorsed, 'text-violet-800 bg-violet-50', 'nyc'], ['NYC / YORP registered (confirmed)', c.nyc_registered, 'text-emerald-800 bg-emerald-50', 'nyc'],
    ['Active registered', c.active, 'text-emerald-800 bg-emerald-50', 'registered'], ['Suspended', c.suspended, 'text-amber-800 bg-amber-50', 'records'],
    ['Expired registrations', c.expired, 'text-red-800 bg-red-50', 'renewals'], ['Drafts (not submitted)', c.drafts, 'text-ink-700 bg-ink-50', 'applications'],
  ]
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, n, cls, to]) => (
          <button key={label} onClick={() => onGo(to as SectionKey)} className={cn('rounded-2xl border border-ink-100 p-4 text-left shadow-sm transition hover:shadow-md', cls)}>
            <p className="font-display text-3xl font-extrabold">{n ?? 0}</p>
            <p className="mt-0.5 text-xs font-bold">{label}</p>
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-500">Every number is counted from the records in the database{scope === 'all' ? ', demonstration records included (use the switch above to separate them)' : scope === 'actual' ? ' (actual applications only)' : ' (demonstration records only)'}.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------

function Applications({ scope, onOpen }: { scope: Scope; onOpen: (id: number) => void }) {
  const [f, setF] = useState({ search: '', kind: '', status: '', date_from: '', date_to: '', ordering: '-submitted_at', page: 1 })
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
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input className="input w-full pl-8" placeholder="Search name, reference or advocacy" value={f.search} onChange={e => set({ search: e.target.value })} /></div>
        <select className="input" value={f.kind} onChange={e => set({ kind: e.target.value })}><option value="">All classifications</option><option value="yo">Youth Organization (YO)</option><option value="yso">Youth-Serving (YSO)</option></select>
        <select className="input" value={f.status} onChange={e => set({ status: e.target.value })}>
          <option value="">All statuses</option>
          {[['submitted,pending_review,resubmitted', 'Pending'], ['under_evaluation', 'Under evaluation'], ['returned', 'Returned'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input type="date" className="input" aria-label="From date" value={f.date_from} onChange={e => set({ date_from: e.target.value })} />
        <input type="date" className="input" aria-label="To date" value={f.date_to} onChange={e => set({ date_to: e.target.value })} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b border-ink-100 bg-ink-50"><tr><Th k="reference_number">Reference</Th><Th k="name">Organization</Th><Th k="org_kind">Type</Th><Th>Affiliation</Th><Th k="advocacy">Advocacy</Th><Th>Members</Th><Th k="submitted_at">Applied</Th><Th k="app_status">Status</Th><Th>Action</Th></tr></thead>
          <tbody>
            {(q.data?.results ?? []).map(r => (
              <tr key={r.id} className="border-b border-ink-50 hover:bg-ink-50/60">
                <td className="p-2.5 font-mono text-xs">{r.reference_number || '-'}</td>
                <td className="p-2.5"><p className="font-semibold text-ink-900">{r.name}</p>{r.is_demo && <DemoBadge className="mt-1" />}</td>
                <td className="p-2.5"><span className={r.org_kind === 'yo' ? 'badge-blue' : 'badge-purple'}>{r.org_kind.toUpperCase()}</span></td>
                <td className="p-2.5 text-xs">{r.classification_display}</td>
                <td className="p-2.5 text-xs">{r.advocacy}</td>
                <td className="p-2.5 text-center">{r.members}</td>
                <td className="whitespace-nowrap p-2.5 text-xs">{fmtDate(r.submitted_at)}</td>
                <td className="p-2.5"><StatusBadge status={r.app_status} /></td>
                <td className="p-2.5"><button onClick={() => onOpen(r.id)} className="btn-secondary btn-sm">Review</button></td>
              </tr>
            ))}
            {q.isLoading && <tr><td colSpan={9} className="p-8 text-center"><Loader2 className="mx-auto animate-spin text-ink-400" /></td></tr>}
            {!q.isLoading && !(q.data?.results.length) && <tr><td colSpan={9} className="p-8 text-center text-sm text-ink-500">No application matches. Submitted applications appear here.</td></tr>}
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

function ApplicationReview({ id, onBack }: { id: number; onBack: () => void }) {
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
      <button onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"><ArrowLeft size={15} /> Back to the list</button>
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

export { Download, X }
