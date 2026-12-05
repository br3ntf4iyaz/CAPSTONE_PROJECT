import { countOf } from '@/utils/plural'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, CheckCircle2, Clock, Eye, FileText, Loader2, Plus, Save, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { LUCENA_BARANGAYS } from './YouthRegisterPage'
import {
  DOC_STATUS, DemoBadge, DocPreview, NYC_STATUS, REGISTRY, StatusBadge, errorText, fmtDate, openCertificate, useRegistryConfig,
  type RegDetail, type RegDoc, type RegRow,
} from '@/portals/orgregistry/shared'

/** The leader's registration page: a guided 7-step application, the status tracker, and (once registered) reports, renewal and opportunities. */

const STEPS = ['Classification', 'Organization Profile', 'Membership', 'Advocacy & Centers', 'Documents', 'Review', 'Submitted']

const EMPTY = {
  id: 0, name: '', org_kind: '', classification: '', date_established: '', address: '', barangay: '', contact_phone: '', contact_email: '',
  contact_person: '', advocacy: '', purpose: '', activities: '', primary_center: '', centers: [] as string[],
}
type Form = typeof EMPTY
interface MemberRow { name: string; age: string; gender: string; barangay: string; residency: 'resident' | 'student'; school: string; guardian_consent: boolean }
interface OfficerRow { name: string; position: string; is_adviser: boolean; age: string; barangay: string; contact: string; guardian_consent: boolean }

const Req = () => <span className="text-red-500"> *</span>
const field = 'input w-full'

export default function YORPRegistrationPage() {
  const [params, setParams] = useSearchParams()
  // undefined: the list; null: a new application; number: that organization ("?org=12" opens it from My Organizations)
  const [openId, setOpenId] = useState<number | null | undefined>(() => params.get('org') === 'new' ? null : Number(params.get('org')) || undefined)
  const mine = useQuery({ queryKey: ['registry-mine'], queryFn: async () => (await apiClient.get(`${REGISTRY}/mine/`)).data as RegRow[] })

  if (openId !== undefined) return <Wizard orgId={openId} onClose={() => { setOpenId(undefined); if (params.get('org')) setParams({}, { replace: true }); mine.refetch() }} />
  if (mine.isLoading) return <PageSpinner />
  const rows = mine.data ?? []
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Organization Registration</h1>
          <p className="page-subtitle">Register your youth organization with the Lucena City Local Youth Development Office (LYDO). LYDO checks every document by hand.</p>
        </div>
        <button onClick={() => setOpenId(null)} className="btn-primary btn-sm"><Plus size={15} /> Register a new organization</button>
      </header>
      <div className="rounded-xl border border-primary-100 bg-primary-50/60 p-4 text-sm leading-6 text-primary-900">
        <p className="font-bold">How it works</p>
        <p>Your application is checked by LYDO. If it is approved, your organization is registered <strong>locally</strong> with LYDO. Registration with the National Youth Commission (NYC / YORP) is a separate step that LYDO tracks later; it is never automatic.</p>
      </div>
      {rows.length === 0 && (
        <div className="card p-8 text-center">
          <Building2 className="mx-auto text-primary-600" size={34} />
          <p className="mt-3 font-display text-lg font-bold text-ink-900">You have no organization application yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-600">You will need at least 10 members who live or study in Lucena City, your constitution and by-laws, and a few other documents. You can save your work as a draft at any time.</p>
          <button onClick={() => setOpenId(null)} className="btn-primary mt-4">Start the application</button>
        </div>
      )}
      {rows.map(r => <OrgCard key={r.id} row={r} onOpen={() => setOpenId(r.id)} />)}
    </div>
  )
}

function OrgCard({ row, onOpen }: { row: RegRow; onOpen: () => void }) {
  const detail = useQuery({ queryKey: ['registry-detail', row.id], queryFn: async () => (await apiClient.get(`${REGISTRY}/${row.id}/detail/`)).data as RegDetail })
  const d = detail.data
  const registered = row.app_status === 'approved'
  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-lg font-bold text-ink-900">{row.name}</p>
          <p className="text-xs text-ink-600">{row.org_kind_display} · {row.classification_display}{row.reference_number ? ` · Ref. ${row.reference_number}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">{row.is_demo && <DemoBadge />}<StatusBadge status={row.app_status} /></div>
      </div>
      <p className="text-xs text-ink-500">Last update: {fmtDate(row.updated_at)}</p>
      {row.app_status === 'returned' && d && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-center gap-1.5 font-bold"><AlertTriangle size={15} /> LYDO returned your application</p>
          {d.admin_notes && <p className="mt-1">{d.admin_notes}</p>}
          <ul className="mt-2 list-disc pl-5">
            {d.documents.filter(x => x.review_status === 'revision' || x.review_status === 'rejected').map(x => <li key={x.code}><strong>{x.name}:</strong> {x.review_note || x.review_status_display}</li>)}
          </ul>
          <p className="mt-2 font-semibold">Next: upload the corrected documents, then resubmit.</p>
        </div>
      )}
      {d && !['draft', 'approved'].includes(row.app_status) && d.documents.some(x => x.has_file) && (
        <details open={d.documents.some(x => x.review_status === 'revision' || x.review_status === 'rejected')} className="rounded-xl border border-ink-200 bg-white p-3 text-sm">
          <summary className="cursor-pointer font-bold text-ink-800">How LYDO is reviewing your documents</summary>
          <ul className="mt-2 space-y-2">
            {d.documents.filter(x => x.has_file).map(x => (
              <li key={x.code} className="rounded-lg bg-ink-50 p-2.5">
                <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-ink-900">{x.name}</span><span className={DOC_STATUS[x.review_status]}>{x.review_status_display}</span></p>
                {x.review_note && <p className="mt-1 text-xs text-ink-700"><strong>LYDO comment:</strong> {x.review_note}</p>}
              </li>
            ))}
          </ul>
          {d.documents.some(x => x.review_status === 'revision' || x.review_status === 'rejected') && row.app_status !== 'returned' && (
            <p className="mt-2 text-xs text-amber-800">Some documents need correction. LYDO will return the application to you when it finishes reviewing, and then you can upload corrected files.</p>
          )}
        </details>
      )}
      {row.app_status === 'rejected' && d?.admin_notes && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900"><strong>Reason:</strong> {d.admin_notes}</p>}
      {(row.app_status === 'draft') && <p className="text-sm text-ink-700">Still missing: {(row.blockers ?? []).length ? countOf(row.blockers!.length, 'item') : 'nothing; you can submit it'}.</p>}
      {['pending_review', 'submitted', 'under_evaluation', 'resubmitted'].includes(row.app_status) && <p className="flex items-center gap-1.5 text-sm text-ink-700"><Clock size={14} /> Waiting for LYDO. You will be notified of every update.</p>}
      {registered && <RegisteredPanel row={row} detail={d} />}
      <div className="flex flex-wrap gap-2 pt-1">
        <button onClick={onOpen} className="btn-secondary btn-sm">
          {row.app_status === 'draft' ? 'Continue the application' : row.app_status === 'returned' ? 'Fix and resubmit' : registered ? 'View or edit details' : 'View the application'}
        </button>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Registered: status, certificate, reports, renewal, opportunities. Local registration and NYC are shown apart on purpose.
// ---------------------------------------------------------------------------------------------------------------------------------

function RegisteredPanel({ row, detail }: { row: RegRow; detail?: RegDetail }) {
  const [tab, setTab] = useState<'status' | 'reports' | 'renewal' | 'opportunities'>('status')
  const qc = useQueryClient()
  const reports = useQuery({ queryKey: ['registry-reports', row.id], enabled: tab === 'reports', queryFn: async () => (await apiClient.get(`${REGISTRY}/${row.id}/reports/`)).data as any[] })
  const opps = useQuery({ queryKey: ['registry-opps'], enabled: tab === 'opportunities', queryFn: async () => (await apiClient.get(`${REGISTRY}/opportunities/`)).data as any[] })
  const [form, setForm] = useState({ kind: 'annual', year: String(new Date().getFullYear() - 1), title: '', activities: '', description: '', beneficiaries: '', accomplishments: '', challenges: '', amount_note: '' })
  const [file, setFile] = useState<File | null>(null)
  const send = useMutation({
    mutationFn: async () => {
      const fd = new FormData()
      Object.entries(form).forEach(([k, v]) => fd.append(k, v))
      if (file) fd.append('file', file)
      return apiClient.post(`${REGISTRY}/${row.id}/reports/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
    },
    onSuccess: () => { toast.success('Report sent to LYDO'); setFile(null); setForm(f => ({ ...f, title: '', activities: '', description: '', accomplishments: '', challenges: '', amount_note: '', beneficiaries: '' })); qc.invalidateQueries({ queryKey: ['registry-reports', row.id] }) },
    onError: e => toast.error(errorText(e)),
  })
  const renew = useMutation({
    mutationFn: () => apiClient.post(`${REGISTRY}/${row.id}/renew/`, { note: (document.getElementById('renew-note') as HTMLTextAreaElement)?.value ?? '' }),
    onSuccess: () => { toast.success('Renewal sent to LYDO'); qc.invalidateQueries({ queryKey: ['registry-mine'] }) },
    onError: e => toast.error(errorText(e)),
  })
  const interest = useMutation({
    mutationFn: (id: number) => apiClient.post(`${REGISTRY}/opportunities/${id}/interest/`, { organization: row.id }),
    onSuccess: () => toast.success('LYDO was told you are interested. This is not an approval or a funding promise.'),
    onError: e => toast.error(errorText(e)),
  })
  const tabs = [['status', 'Registration'], ['reports', 'Reports'], ['renewal', 'Renewal'], ['opportunities', 'Opportunities']] as const
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
      <div className="mb-3 flex flex-wrap gap-1">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn('rounded-full px-3 py-1 text-xs font-bold', tab === k ? 'bg-primary-700 text-white' : 'bg-white text-ink-700')}>{l}</button>)}
      </div>
      {tab === 'status' && (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-white p-3">
            <p className="text-[11px] font-bold uppercase text-ink-500">LYDO local registration</p>
            <p className="font-bold text-emerald-800">{row.lifecycle_display}: No. {row.local_reg_number}</p>
            <p className="text-xs text-ink-600">Registered {fmtDate(row.local_reg_date)} · valid until {fmtDate(row.valid_until)}{row.days_left != null ? ` (${row.days_left >= 0 ? `${countOf(row.days_left, 'day')} left` : 'expired'})` : ''}</p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => openCertificate(row.id).catch(e => toast.error(errorText(e)))} className="btn-secondary btn-sm">View certificate</button>
              <button onClick={() => openCertificate(row.id, true).catch(e => toast.error(errorText(e)))} className="btn-ghost btn-sm">Print</button>
            </div>
          </div>
          <div className="rounded-lg bg-white p-3">
            <p className="text-[11px] font-bold uppercase text-ink-500">NYC / YORP (separate from local registration)</p>
            <p><span className={NYC_STATUS[row.nyc_status] ?? 'badge-gray'}>{row.nyc_status_display}</span></p>
            <p className="mt-1 text-xs text-ink-600">LYDO updates this only from the actual endorsement and NYC's own confirmation. {detail?.nyc.reference ? `NYC reference: ${detail.nyc.reference}` : ''}</p>
          </div>
        </div>
      )}
      {tab === 'reports' && (
        <div className="space-y-3 text-sm">
          <div className="grid gap-2 rounded-lg bg-white p-3 sm:grid-cols-2">
            <select className={field} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })}>
              <option value="annual">Annual accomplishment report</option><option value="activity">Activity report / project update</option><option value="financial">Financial report</option>
            </select>
            <input className={field} placeholder="Reporting year" value={form.year} onChange={e => setForm({ ...form, year: e.target.value })} />
            <input className={cn(field, 'sm:col-span-2')} placeholder="Title *" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            <textarea className={cn(field, 'sm:col-span-2')} rows={2} placeholder="Activities conducted" value={form.activities} onChange={e => setForm({ ...form, activities: e.target.value })} />
            <textarea className={cn(field, 'sm:col-span-2')} rows={2} placeholder="Project descriptions" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
            <input className={field} placeholder="Number of youth beneficiaries" inputMode="numeric" value={form.beneficiaries} onChange={e => setForm({ ...form, beneficiaries: e.target.value })} />
            {form.kind === 'financial' && <input className={field} placeholder="Short summary only (no bank or account numbers)" value={form.amount_note} onChange={e => setForm({ ...form, amount_note: e.target.value })} />}
            <textarea className={cn(field, 'sm:col-span-2')} rows={2} placeholder="Accomplishments" value={form.accomplishments} onChange={e => setForm({ ...form, accomplishments: e.target.value })} />
            <textarea className={cn(field, 'sm:col-span-2')} rows={2} placeholder="Challenges encountered" value={form.challenges} onChange={e => setForm({ ...form, challenges: e.target.value })} />
            <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => setFile(e.target.files?.[0] ?? null)} className="text-xs sm:col-span-2" />
            <button onClick={() => send.mutate()} disabled={send.isPending || !form.title.trim()} className="btn-primary btn-sm sm:col-span-2">Send report to LYDO</button>
          </div>
          {(reports.data ?? []).map(r => (
            <div key={r.id} className="rounded-lg bg-white p-3">
              <p className="font-bold">{r.title} <span className="text-xs font-normal text-ink-500">({r.kind_display}, {r.year})</span></p>
              <p className="text-xs"><span className={r.status === 'accepted' ? 'badge-green' : r.status === 'revision' ? 'badge-yellow' : 'badge-gray'}>{r.status_display}</span> {r.review_note}</p>
            </div>
          ))}
        </div>
      )}
      {tab === 'renewal' && (
        <div className="space-y-2 rounded-lg bg-white p-3 text-sm">
          <p>Registration valid until <strong>{fmtDate(row.valid_until)}</strong>{row.days_left != null && ` (${row.days_left >= 0 ? `${countOf(row.days_left, 'day')} remaining` : 'expired'})`}.</p>
          {row.renewal_state === 'due' || row.renewal_state === 'expired' ? (
            <>
              <textarea id="renew-note" className={field} rows={3} placeholder="What changed since your registration (new officers, address, activities)?" />
              <button onClick={() => renew.mutate()} disabled={renew.isPending} className="btn-primary btn-sm">Submit renewal</button>
            </>
          ) : <p className="text-ink-600">Renewal opens when the registration is close to its end. You will be notified.</p>}
        </div>
      )}
      {tab === 'opportunities' && (
        <div className="space-y-2 text-sm">
          {(opps.data ?? []).length === 0 && <p className="rounded-lg bg-white p-3 text-ink-600">No opportunity for your organization right now.</p>}
          {(opps.data ?? []).map(o => (
            <div key={o.id} className="rounded-lg bg-white p-3">
              <p className="font-bold">{o.title} <span className="badge-blue ml-1">{o.kind_display}</span></p>
              <p className="text-ink-700">{o.description}</p>
              {o.eligibility && <p className="text-xs text-ink-600">Who can join: {o.eligibility}</p>}
              <p className="text-[11px] text-ink-500">{o.note}</p>
              <button onClick={() => interest.mutate(o.id)} className="btn-secondary btn-sm mt-2">We are interested</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The wizard
// ---------------------------------------------------------------------------------------------------------------------------------

function Wizard({ orgId, onClose }: { orgId: number | null; onClose: () => void }) {
  const qc = useQueryClient()
  const cfg = useRegistryConfig()
  const [step, setStep] = useState(1)
  const [form, setForm] = useState<Form>(EMPTY)
  const [members, setMembers] = useState<MemberRow[]>([])
  const [officers, setOfficers] = useState<OfficerRow[]>([])
  const [id, setId] = useState<number | null>(orgId)
  const [consent, setConsent] = useState(false)
  const [accurate, setAccurate] = useState(false)
  const [done, setDone] = useState<RegDetail | null>(null)
  const [docsChecked, setDocsChecked] = useState(false)   // "Missing" is only shown after the person tried to move on or submit
  const loaded = useRef(false)

  const detail = useQuery({ queryKey: ['registry-detail', id], enabled: !!id, queryFn: async () => (await apiClient.get(`${REGISTRY}/${id}/detail/`)).data as RegDetail })
  const d = detail.data
  const editable = !id || !!d?.can_edit
  const approved = d?.app_status === 'approved' && !!d.can_edit_details
  const detailsEditable = editable || approved     // an approved organization keeps its details up to date

  useEffect(() => {
    if (!d || loaded.current) return
    loaded.current = true
    setForm({
      id: d.id, name: d.name, org_kind: d.org_kind, classification: d.classification, date_established: d.date_established ?? '', address: d.address,
      barangay: d.barangay, contact_phone: d.contact_phone, contact_email: d.contact_email, contact_person: d.contact_person, advocacy: d.advocacy,
      purpose: d.purpose, activities: d.activities, primary_center: d.primary_center, centers: d.centers,
    })
    setMembers(d.members_list.map(m => ({ name: m.name, age: String(m.age), gender: m.gender, barangay: m.barangay, residency: m.residency as any, school: m.school, guardian_consent: m.guardian_consent })))
    setOfficers(d.officers_list.map(o => ({ name: o.name, position: o.position, is_adviser: o.is_adviser, age: o.age == null ? '' : String(o.age), barangay: o.barangay, contact: o.contact, guardian_consent: o.guardian_consent })))
    if (d.app_status === 'approved' && d.can_edit_details) setStep(2)
    else if (!['draft', 'returned'].includes(d.app_status)) setStep(6)
    else if (d.app_status === 'returned') setStep(5)
    else if (d.name) setStep(2)
  }, [d])

  const set = (k: keyof Form, v: any) => setForm(f => ({ ...f, [k]: v }))
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-detail', id] }); qc.invalidateQueries({ queryKey: ['registry-mine'] }) }

  const saveProfile = useMutation({
    mutationFn: async () => (await apiClient.post(`${REGISTRY}/save/`, { ...form, id: id ?? undefined })).data as RegDetail,
    onSuccess: r => { loaded.current = true; setId(r.id); qc.setQueryData(['registry-detail', r.id], r); refresh() },   // the form on screen is the newest copy
  })
  const saveLists = useMutation({
    mutationFn: async () => {
      if (!id) return
      await apiClient.put(`${REGISTRY}/${id}/members/`, { members: members.filter(m => m.name.trim()).map(m => ({ ...m, age: Number(m.age) })) })
      await apiClient.put(`${REGISTRY}/${id}/officers/`, { officers: officers.filter(o => o.name.trim()).map(o => ({ ...o, age: o.age === '' ? null : Number(o.age) })) })
    },
    onSuccess: refresh,
  })
  const submit = useMutation({
    mutationFn: async () => (await apiClient.post(`${REGISTRY}/${id}/submit/`, { privacy_consent: consent, accuracy_confirmed: accurate })).data as RegDetail,
    onSuccess: r => { setDone(r); setStep(7); refresh() },
    onError: e => toast.error(errorText(e)),
  })

  const guard = async (fn: () => Promise<unknown>, next?: number, okText?: string) => {
    try { await fn(); if (okText) toast.success(okText); if (next) setStep(next) } catch (e) { toast.error(errorText(e)) }
  }

  const stepNext = () => {
    if (step === 1) {
      if (!form.org_kind) return toast.error('Choose Youth Organization (YO) or Youth-Serving Organization (YSO).')
      if (!form.classification) return toast.error('Choose the affiliation of your organization.')
      return setStep(2)
    }
    if (step === 2) {
      if (!form.name.trim()) return toast.error('Write the official name of the organization.')
      return editable ? guard(() => saveProfile.mutateAsync(), 3, 'Saved as a draft') : setStep(3)
    }
    if (step === 3) return editable ? guard(() => saveLists.mutateAsync(), 4, 'Saved') : setStep(4)
    if (step === 4) {
      if (!form.centers.length || !form.primary_center) return toast.error('Select at least one Center of Participation and mark your primary one.')
      return editable ? guard(() => saveProfile.mutateAsync(), 5, 'Saved') : setStep(5)
    }
    if (step === 5) { if ((d?.documents ?? []).some(x => !x.is_optional && !x.has_file)) setDocsChecked(true); return setStep(6) }
  }
  const saveDraft = () => guard(async () => {
    if (step <= 2 || !id) await saveProfile.mutateAsync()
    else { if (step === 3) await saveLists.mutateAsync(); if (step === 4) await saveProfile.mutateAsync() }
  }, undefined, 'Draft saved')

  if (detail.isLoading && id) return <PageSpinner />
  const kindInfo = cfg.data?.kinds.find(k => k.key === form.org_kind)
  const endorser = cfg.data?.affiliations.find(a => a.key === form.classification)?.endorser

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <button onClick={onClose} className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"><ArrowLeft size={15} /> Back to my applications</button>
      <header>
        <h1 className="page-title">{form.name || 'Register a youth organization'}</h1>
        {d && <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-600"><StatusBadge status={d.app_status} />{d.is_demo && <DemoBadge />}{d.reference_number && <span>Reference {d.reference_number}</span>}</p>}
      </header>

      <nav aria-label="Progress" className="overflow-x-auto">
        <ol className="flex min-w-max items-center gap-1.5">
          {STEPS.map((s, i) => {
            const n = i + 1
            const state = step > n ? 'done' : step === n ? 'now' : 'todo'
            return (
              <li key={s} className="flex items-center gap-1.5">
                <button disabled={n > 6 || (n > 2 && !id) || (n === 7 && !done)} onClick={() => n <= 6 && setStep(n)}
                  className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-bold', state === 'now' ? 'bg-primary-700 text-white' : state === 'done' ? 'bg-emerald-100 text-emerald-800' : 'bg-ink-100 text-ink-500')}>
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-white/30 text-[11px]">{state === 'done' ? <CheckCircle2 size={13} /> : n}</span>{s}
                </button>
                {i < STEPS.length - 1 && <span className="h-px w-3 bg-ink-200" />}
              </li>
            )
          })}
        </ol>
      </nav>

      {!detailsEditable && d && <div className="rounded-xl border border-ink-200 bg-ink-50 p-3 text-sm text-ink-700">This application is with LYDO, so it is read-only. If LYDO returns it, you can correct it here.</div>}
      {approved && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><strong>Approved for local registration.</strong> You can still edit the details in steps 2 and 4, then press <strong>Save changes</strong>. LYDO is told what changed. The type and affiliation stay as approved.</div>}
      {d?.app_status === 'returned' && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-bold">LYDO returned this application</p>
          {d.admin_notes && <p className="mt-1">{d.admin_notes}</p>}
          <p className="mt-1">Replace the flagged documents in step 5, then resubmit in step 6.</p>
        </div>
      )}

      <section className="card space-y-5 p-5">
        {step === 1 && (
          <>
            <h2 className="font-display text-lg font-bold">Step 1: Organization classification</h2>
            <p className="text-sm text-ink-600">Which one describes your organization?</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {cfg.data?.kinds.map(k => (
                <button key={k.key} type="button" disabled={!editable} onClick={() => set('org_kind', k.key)}
                  className={cn('rounded-xl border-2 p-4 text-left transition', form.org_kind === k.key ? 'border-primary-600 bg-primary-50' : 'border-ink-200 hover:border-primary-300')}>
                  <p className="font-bold text-ink-900">{k.label}</p>
                  <p className="mt-1 text-sm text-ink-600">{k.description}</p>
                </button>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Affiliation <Req /></label>
              <select disabled={!editable} className={field} value={form.classification} onChange={e => set('classification', e.target.value)}>
                <option value="">Choose…</option>
                {cfg.data?.affiliations.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
              </select>
              {endorser && <p className="mt-1.5 text-xs text-ink-600">Your endorsement or certification letter must come from {endorser}.</p>}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="font-display text-lg font-bold">Step 2: Organization profile</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Official organization name <Req /></label><input disabled={!detailsEditable} className={field} maxLength={200} value={form.name} onChange={e => set('name', e.target.value)} /></div>
              <div><label className="mb-1 block text-sm font-semibold">Date established <Req /></label><input disabled={!detailsEditable} type="date" className={field} value={form.date_established} onChange={e => set('date_established', e.target.value)} /></div>
              <div><label className="mb-1 block text-sm font-semibold">Barangay <Req /></label><input disabled={!detailsEditable} className={field} value={form.barangay} onChange={e => set('barangay', e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Organization address <Req /></label><input disabled={!detailsEditable} className={field} value={form.address} onChange={e => set('address', e.target.value)} /><p className="mt-1 text-xs text-ink-500">Private: only LYDO sees it. It is never shown in the public directory.</p></div>
              <div><label className="mb-1 block text-sm font-semibold">Contact number <Req /></label><input disabled={!detailsEditable} className={field} inputMode="tel" value={form.contact_phone} onChange={e => set('contact_phone', e.target.value)} /></div>
              <div><label className="mb-1 block text-sm font-semibold">Official email address <Req /></label><input disabled={!detailsEditable} type="email" className={field} value={form.contact_email} onChange={e => set('contact_email', e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Organization president or head <Req /></label><input disabled={!detailsEditable} className={field} value={form.contact_person} onChange={e => set('contact_person', e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Primary advocacy <Req /></label><textarea disabled={!detailsEditable} rows={3} className={field} placeholder="e.g. Environmental protection" value={form.advocacy} onChange={e => set('advocacy', e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Organization purpose <Req /></label><textarea disabled={!detailsEditable} rows={5} className={field} value={form.purpose} onChange={e => set('purpose', e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="mb-1 block text-sm font-semibold">Description of activities <Req /></label><textarea disabled={!detailsEditable} rows={3} className={field} value={form.activities} onChange={e => set('activities', e.target.value)} /></div>
            </div>
          </>
        )}

        {step === 3 && <MembershipStep editable={editable} members={members} setMembers={setMembers} officers={officers} setOfficers={setOfficers} min={cfg.data?.min_members ?? 10} kind={form.org_kind} kindInfo={kindInfo?.label} />}

        {step === 4 && (
          <>
            <h2 className="font-display text-lg font-bold">Step 4: Advocacy and Centers of Participation</h2>
            <p className="text-sm text-ink-600">Your organization must work in at least one of the 10 Centers of Participation of the Philippine Youth Development Plan. Tick all that apply, then mark the primary one.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {cfg.data?.centers.map(c => {
                const on = form.centers.includes(c.key)
                return (
                  <div key={c.key} className={cn('rounded-xl border-2 p-3', on ? 'border-primary-500 bg-primary-50' : 'border-ink-200')}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" disabled={!detailsEditable} className="mt-1" checked={on} onChange={() => setForm(f => {
                        const centers = on ? f.centers.filter(x => x !== c.key) : [...f.centers, c.key]
                        return { ...f, centers, primary_center: centers.includes(f.primary_center) ? f.primary_center : (centers[0] ?? '') }
                      })} />
                      <span><span className="block text-sm font-bold">{c.label}</span><span className="block text-xs text-ink-600">{c.description}</span></span>
                    </label>
                    {on && <label className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-primary-800"><input type="radio" disabled={!detailsEditable} name="primary" checked={form.primary_center === c.key} onChange={() => set('primary_center', c.key)} /> This is our primary area</label>}
                  </div>
                )
              })}
            </div>
          </>
        )}

        {step === 5 && id && cfg.data && <DocumentsStep showMissing={docsChecked} orgId={id} docs={d?.documents ?? []} editable={editable} endorser={endorser ?? d?.endorser} maxMb={cfg.data.max_upload_mb} onChange={refresh} />}

        {step === 6 && (
          <>
            <h2 className="font-display text-lg font-bold">Step 6: Review your application</h2>
            <Summary form={form} d={d} members={members} officers={officers} cfgMin={cfg.data?.min_members ?? 10} centers={cfg.data?.centers ?? []} />
            {editable && (
              <>
                {d && d.blockers.length > 0 && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                    <p className="flex items-center gap-1.5 font-bold"><AlertTriangle size={15} /> Missing requirements (you cannot submit yet)</p>
                    <ul className="mt-1 list-disc pl-5">{d.blockers.map(b => <li key={b}>{b}</li>)}</ul>
                  </div>
                )}
                <div className="rounded-xl border border-primary-100 bg-primary-50/60 p-3 text-xs leading-5 text-primary-950">
                  <p className="flex items-center gap-1.5 text-sm font-bold"><ShieldCheck size={15} /> Data privacy notice</p>
                  <p>LYDO collects the names, ages, barangays and contact details of your officers and members only to verify your organization, under the Data Privacy Act of 2012 (RA 10173). Only authorized LYDO personnel and you can see them; they are never shown in the public directory. Members aged 15 to 17 need the consent of a parent or guardian, which you confirmed in step 3.</p>
                </div>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={consent} onChange={e => setConsent(e.target.checked)} /> I have read the data privacy notice and the people listed agreed to share their information with LYDO.</label>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={accurate} onChange={e => setAccurate(e.target.checked)} /> I confirm that the information and documents I submitted are accurate.</label>
              </>
            )}
          </>
        )}

        {step === 7 && (
          <div className="py-6 text-center">
            <CheckCircle2 className="mx-auto text-emerald-600" size={44} />
            <h2 className="mt-3 font-display text-xl font-bold">Application submitted</h2>
            <p className="mt-1 text-sm text-ink-600">Your reference number</p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-primary-800">{done?.reference_number}</p>
            <p className="mx-auto mt-3 max-w-md text-sm text-ink-700">It is now awaiting LYDO evaluation. You will be notified when it is under review, returned for corrections, approved or rejected. You can follow the status on your registration page.</p>
            <button onClick={onClose} className="btn-primary mt-5">Back to my applications</button>
          </div>
        )}

        {step < 7 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-4">
            <button onClick={() => setStep(s => Math.max(1, s - 1))} disabled={step === 1} className="btn-ghost btn-sm"><ArrowLeft size={14} /> Back</button>
            <div className="flex flex-wrap gap-2">
              {approved && (step === 2 || step === 4) && <button onClick={() => guard(() => saveProfile.mutateAsync(), undefined, 'Changes saved. LYDO was told.')} disabled={saveProfile.isPending} className="btn-primary btn-sm"><Save size={14} /> Save changes</button>}
              {editable && step < 6 && <button onClick={saveDraft} disabled={saveProfile.isPending || saveLists.isPending} className="btn-secondary btn-sm"><Save size={14} /> Save as draft</button>}
              {step < 6 && <button onClick={stepNext} disabled={saveProfile.isPending || saveLists.isPending} className="btn-primary btn-sm">{(saveProfile.isPending || saveLists.isPending) ? <Loader2 size={14} className="animate-spin" /> : null} Next <ArrowRight size={14} /></button>}
              {step === 6 && editable && <button onClick={() => submit.mutate()} disabled={submit.isPending || !consent || !accurate || (d?.blockers.length ?? 1) > 0} className="btn-primary btn-sm">{submit.isPending ? <Loader2 size={14} className="animate-spin" /> : null} {d?.app_status === 'returned' ? 'Resubmit to LYDO' : 'Submit to LYDO'}</button>}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

// ---- step 3 ---------------------------------------------------------------------------------------------------------------------

const GENDERS = ['Female', 'Male', 'Prefer not to say']

/** Ages to choose from: 15 to 30 for a Youth Organization, wider for a Youth-Serving one (and for advisers). The saved value is always kept in the list. */
function ageOptions(max: number, min: number, current: string) {
  const list = Array.from({ length: max - min + 1 }, (_, i) => String(min + i))
  return current && !list.includes(current) ? [current, ...list] : list
}

function Pick({ value, onChange, options, placeholder, disabled, label }: { value: string; onChange: (v: string) => void; options: string[]; placeholder: string; disabled?: boolean; label: string }) {
  const list = value && !options.includes(value) ? [value, ...options] : options
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs font-semibold text-ink-600">{label}</span>
      <select disabled={disabled} className="input w-full" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {list.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  )
}

function MembershipStep(p: {
  editable: boolean; members: MemberRow[]; setMembers: (m: MemberRow[]) => void; officers: OfficerRow[]; setOfficers: (o: OfficerRow[]) => void; min: number; kind: string; kindInfo?: string
}) {
  const [paste, setPaste] = useState('')
  const schools = useQuery({
    queryKey: ['lucena-school-names'], staleTime: 3_600_000,
    queryFn: async () => {
      const r = await apiClient.get('/schools/', { params: { page_size: 200 } })
      const rows: { name: string }[] = Array.isArray(r.data) ? r.data : (r.data.results ?? [])
      return [...new Set(rows.map(s => s.name))].sort((a, b) => a.localeCompare(b))
    },
  })
  const count = p.members.filter(m => m.name.trim()).length
  const ok = count >= p.min
  const maxMember = p.kind === 'yo' ? 30 : 70
  const patchM = (i: number, v: Partial<MemberRow>) => p.setMembers(p.members.map((m, j) => j === i ? { ...m, ...v } : m))
  const patchO = (i: number, v: Partial<OfficerRow>) => p.setOfficers(p.officers.map((m, j) => j === i ? { ...m, ...v } : m))
  const importList = () => {
    const rows: MemberRow[] = paste.split('\n').map(l => l.split(',').map(x => x.trim())).filter(c => c[0]).map(c => ({
      name: c[0], age: c[1] ?? '', gender: c[2] ?? '', barangay: c[3] ?? '', residency: /stud/i.test(c[4] ?? '') ? 'student' : 'resident', school: c[5] ?? '', guardian_consent: false,
    }))
    p.setMembers([...p.members.filter(m => m.name.trim()), ...rows])
    setPaste('')
    toast.success(`${countOf(rows.length, 'member')} added`)
  }
  const barangays = LUCENA_BARANGAYS
  return (
    <>
      <h2 className="font-display text-lg font-bold">Step 3: Qualifications and membership</h2>
      <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm', ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900')}>
        <p className="font-bold">{count} of at least {countOf(p.min, 'active member')}</p>
        <p>{ok ? 'Minimum membership met' : `${p.min - count} more needed`}</p>
      </div>
      <p className="text-xs text-ink-600">Members must live in Lucena City or study in Lucena City. {p.kind === 'yo' ? 'A Youth Organization has members and officers aged 15 to 30 only.' : 'A Youth-Serving Organization may have older members, officers or advisers.'} Members aged 15 to 17 need the consent of a parent or guardian.</p>

      <datalist id="lucena-schools">{(schools.data ?? []).map(s => <option key={s} value={s} />)}</datalist>

      <h3 className="text-sm font-bold">Masterlist of members</h3>
      <ul className="space-y-3">
        {p.members.map((m, i) => (
          <li key={i} className="rounded-xl border border-ink-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink-500">Member {i + 1}</span>
              {p.editable && <button onClick={() => p.setMembers(p.members.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 rounded p-1 text-xs font-semibold text-red-600 hover:bg-red-50" aria-label={`Remove member ${i + 1}`}><Trash2 size={13} /> Remove</button>}
            </div>
            <div className="grid gap-3 sm:grid-cols-6">
              <label className="block sm:col-span-6">
                <span className="mb-1 block text-xs font-semibold text-ink-600">Full name</span>
                <input disabled={!p.editable} className="input w-full" placeholder="First name, middle initial, last name" value={m.name} onChange={e => patchM(i, { name: e.target.value })} />
              </label>
              <div className="sm:col-span-2"><Pick label="Age" placeholder="Select age" disabled={!p.editable} value={m.age} onChange={v => patchM(i, { age: v })} options={ageOptions(maxMember, 15, m.age)} /></div>
              <div className="sm:col-span-2"><Pick label="Gender" placeholder="Select gender" disabled={!p.editable} value={m.gender} onChange={v => patchM(i, { gender: v })} options={GENDERS} /></div>
              <div className="sm:col-span-2"><Pick label="Barangay" placeholder="Select barangay" disabled={!p.editable} value={m.barangay} onChange={v => patchM(i, { barangay: v })} options={barangays} /></div>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-ink-600">Lives or studies in Lucena</span>
                <select disabled={!p.editable} className="input w-full" value={m.residency} onChange={e => patchM(i, { residency: e.target.value as any })}><option value="resident">Lives in Lucena City</option><option value="student">Studies in Lucena City</option></select>
              </label>
              <label className="block sm:col-span-4">
                <span className="mb-1 block text-xs font-semibold text-ink-600">School {m.residency === 'student' ? '(required)' : '(only if studying)'}</span>
                <input disabled={!p.editable || m.residency !== 'student'} list="lucena-schools" className="input w-full" placeholder="Choose from the list of Lucena schools" value={m.school} onChange={e => patchM(i, { school: e.target.value })} />
              </label>
              {Number(m.age) >= 15 && Number(m.age) < 18 && (
                <label className="flex items-center gap-2 text-sm font-semibold text-amber-800 sm:col-span-6"><input disabled={!p.editable} type="checkbox" checked={m.guardian_consent} onChange={e => patchM(i, { guardian_consent: e.target.checked })} /> A parent or guardian agreed to this member's information being shared with LYDO</label>
              )}
            </div>
          </li>
        ))}
      </ul>
      {p.editable && (
        <div className="space-y-2">
          <button onClick={() => p.setMembers([...p.members, { name: '', age: '', gender: '', barangay: '', residency: 'resident', school: '', guardian_consent: false }])} className="btn-secondary btn-sm"><Plus size={14} /> Add a member</button>
          <details className="rounded-xl border border-ink-200 p-3 text-xs">
            <summary className="cursor-pointer font-semibold">Paste many members at once</summary>
            <p className="mt-2 text-ink-600">One person per line: name, age, gender, barangay, resident or student, school</p>
            <textarea rows={4} className="input mt-2 w-full" value={paste} onChange={e => setPaste(e.target.value)} placeholder="Juan Dela Cruz, 22, Male, Cotta, resident" />
            <button onClick={importList} disabled={!paste.trim()} className="btn-secondary btn-sm mt-2">Add these members</button>
          </details>
        </div>
      )}

      <h3 className="pt-2 text-sm font-bold">Directory of officers and advisers</h3>
      <ul className="space-y-3">
        {p.officers.map((o, i) => (
          <li key={i} className="rounded-xl border border-ink-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink-500">{o.is_adviser ? 'Adviser' : 'Officer'} {i + 1}</span>
              {p.editable && <button onClick={() => p.setOfficers(p.officers.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 rounded p-1 text-xs font-semibold text-red-600 hover:bg-red-50" aria-label={`Remove officer ${i + 1}`}><Trash2 size={13} /> Remove</button>}
            </div>
            <div className="grid gap-3 sm:grid-cols-6">
              <label className="block sm:col-span-4"><span className="mb-1 block text-xs font-semibold text-ink-600">Full name</span><input disabled={!p.editable} className="input w-full" value={o.name} onChange={e => patchO(i, { name: e.target.value })} /></label>
              <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-semibold text-ink-600">Position</span><input disabled={!p.editable} className="input w-full" placeholder="e.g. President" value={o.position} onChange={e => patchO(i, { position: e.target.value })} /></label>
              <div className="sm:col-span-2"><Pick label="Age" placeholder="Select age" disabled={!p.editable} value={o.age} onChange={v => patchO(i, { age: v })} options={ageOptions(o.is_adviser || p.kind !== 'yo' ? 80 : 30, o.is_adviser ? 18 : 15, o.age)} /></div>
              <div className="sm:col-span-2"><Pick label="Barangay" placeholder="Select barangay" disabled={!p.editable} value={o.barangay} onChange={v => patchO(i, { barangay: v })} options={barangays} /></div>
              <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-semibold text-ink-600">Contact number</span><input disabled={!p.editable} inputMode="tel" className="input w-full" value={o.contact} onChange={e => patchO(i, { contact: e.target.value })} /></label>
              <label className="flex items-center gap-2 text-sm sm:col-span-3"><input disabled={!p.editable} type="checkbox" checked={o.is_adviser} onChange={e => patchO(i, { is_adviser: e.target.checked })} /> This person is an adviser</label>
              {o.age !== '' && Number(o.age) < 18 && !o.is_adviser && <label className="flex items-center gap-2 text-sm font-semibold text-amber-800 sm:col-span-3"><input disabled={!p.editable} type="checkbox" checked={o.guardian_consent} onChange={e => patchO(i, { guardian_consent: e.target.checked })} /> Parent or guardian agreed</label>}
            </div>
          </li>
        ))}
      </ul>
      {p.editable && <button onClick={() => p.setOfficers([...p.officers, { name: '', position: '', is_adviser: false, age: '', barangay: '', contact: '', guardian_consent: false }])} className="btn-secondary btn-sm"><Plus size={14} /> Add an officer or adviser</button>}
    </>
  )
}

// ---- step 5 ---------------------------------------------------------------------------------------------------------------------

function DocumentsStep({ showMissing, orgId, docs, editable, endorser, maxMb, onChange }: { showMissing: boolean; orgId: number; docs: RegDoc[]; editable: boolean; endorser?: string; maxMb: number; onChange: () => void }) {
  const [preview, setPreview] = useState<RegDoc | null>(null)
  const [progress, setProgress] = useState<Record<string, number>>({})
  const required = docs.filter(x => !x.is_optional)
  const have = required.filter(x => x.has_file).length
  const upload = async (doc: RegDoc, file: File) => {
    if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return toast.error('Only PDF, JPG, JPEG or PNG files are accepted.')
    if (file.size > maxMb * 1024 * 1024) return toast.error(`The file is bigger than ${maxMb} MB.`)
    const fd = new FormData()
    fd.append('file', file)
    try {
      await apiClient.post(`${REGISTRY}/${orgId}/document/${doc.code}/`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, onUploadProgress: e => setProgress(p => ({ ...p, [doc.code]: Math.round((e.loaded / (e.total || file.size)) * 100) })) })
      toast.success('Uploaded')
      onChange()
    } catch (e) { toast.error(errorText(e)) } finally { setProgress(p => { const n = { ...p }; delete n[doc.code]; return n }) }
  }
  const remove = async (doc: RegDoc) => { try { await apiClient.delete(`${REGISTRY}/${orgId}/document/${doc.code}/`); onChange() } catch (e) { toast.error(errorText(e)) } }
  return (
    <>
      <h2 className="font-display text-lg font-bold">Step 5: Documentary requirements</h2>
      <p className="text-sm text-ink-600">PDF, JPG, JPEG or PNG, up to {maxMb} MB each. LYDO checks each document by hand.</p>
      <div className={cn('rounded-xl border p-3 text-sm font-bold', have === required.length ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : showMissing ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-ink-200 bg-ink-50 text-ink-800')}>
        {have} of {countOf(required.length, 'required document')} uploaded{have < required.length && showMissing ? ': the missing ones are marked below.' : '.'}
      </div>
      <ul className="space-y-2">
        {docs.map(doc => {
          const flagged = doc.review_status === 'revision' || doc.review_status === 'rejected'
          const canReplace = editable && doc.review_status !== 'verified'
          return (
            <li key={doc.code} className={cn('rounded-xl border p-3', flagged ? 'border-amber-400 bg-amber-50' : !doc.has_file && !doc.is_optional && showMissing ? 'border-red-200 bg-red-50/40' : 'border-ink-200')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink-900">{doc.name} {doc.is_optional ? <span className="badge-gray ml-1">Optional</span> : <span className="badge-blue ml-1">Required</span>}</p>
                  <p className="text-xs text-ink-600">{doc.code === 'endorsement' && endorser ? `Issued by ${endorser}.` : doc.hint}</p>
                </div>
                {doc.has_file ? <span className={DOC_STATUS[doc.review_status]}>{doc.review_status_display}</span> : !doc.is_optional && (showMissing ? <span className="badge-red">Missing</span> : <span className="badge-gray">Not uploaded yet</span>)}
              </div>
              {flagged && <p className="mt-2 rounded-lg bg-white p-2 text-xs text-amber-900"><strong>LYDO says:</strong> {doc.review_note}</p>}
              {doc.has_file && <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-700"><FileText size={13} /> {doc.original_name}</p>}
              {progress[doc.code] != null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100"><div className="h-full bg-primary-600 transition-all" style={{ width: `${progress[doc.code]}%` }} /></div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {doc.has_file && <button onClick={() => setPreview(doc)} className="btn-ghost btn-sm"><Eye size={13} /> Preview</button>}
                {canReplace && (
                  <label className="btn-secondary btn-sm cursor-pointer"><Upload size={13} /> {doc.has_file ? 'Replace' : 'Upload'}
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(doc, f) }} />
                  </label>
                )}
                {canReplace && doc.has_file && <button onClick={() => remove(doc)} className="btn-ghost btn-sm text-red-700"><X size={13} /> Remove</button>}
              </div>
            </li>
          )
        })}
      </ul>
      {preview?.file_url && <DocPreview url={preview.file_url} name={preview.original_name || preview.name} onClose={() => setPreview(null)} />}
    </>
  )
}

// ---- step 6 ---------------------------------------------------------------------------------------------------------------------

function Summary({ form, d, members, officers, cfgMin, centers }: { form: Form; d?: RegDetail; members: MemberRow[]; officers: OfficerRow[]; cfgMin: number; centers: { key: string; label: string }[] }) {
  const count = d?.members_list.length ?? members.filter(m => m.name.trim()).length
  const rows: [string, string][] = useMemo(() => [
    ['Classification', form.org_kind === 'yo' ? 'Youth Organization (YO)' : form.org_kind === 'yso' ? 'Youth-Serving Organization (YSO)' : '-'],
    ['Affiliation', d?.classification_display ?? form.classification],
    ['Date established', fmtDate(form.date_established)], ['Barangay', form.barangay || '-'], ['Address', form.address || '-'],
    ['Contact', `${form.contact_phone || '-'} · ${form.contact_email || '-'}`], ['President / head', form.contact_person || '-'],
    ['Primary advocacy', form.advocacy || '-'], ['Purpose', form.purpose || '-'], ['Activities', form.activities || '-'],
    ['Active members', `${count} (minimum ${cfgMin}) - ${count >= cfgMin ? 'qualified' : 'not yet qualified'}`],
    ['Officers and advisers', String(d?.officers_list.length ?? officers.filter(o => o.name.trim()).length)],
    ['Centers of Participation', form.centers.map(c => centers.find(x => x.key === c)?.label + (c === form.primary_center ? ' (primary)' : '')).join(', ') || '-'],
  ], [form, d, count, officers, cfgMin, centers])
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-ink-100 rounded-xl border border-ink-200 text-sm">
        {rows.map(([k, v]) => <div key={k} className="grid gap-1 p-2.5 sm:grid-cols-[190px_1fr]"><dt className="font-semibold text-ink-600">{k}</dt><dd className="break-words text-ink-900">{v}</dd></div>)}
      </dl>
      <div className="rounded-xl border border-ink-200 p-3 text-sm">
        <p className="mb-1 font-bold">Documents</p>
        <ul className="space-y-1">
          {(d?.documents ?? []).map(x => <li key={x.code} className="flex items-center justify-between gap-2"><span>{x.name}</span>{x.has_file ? <span className="badge-green">Uploaded</span> : x.is_optional ? <span className="badge-gray">Optional, not uploaded</span> : <span className="badge-red">Missing</span>}</li>)}
        </ul>
      </div>
    </div>
  )
}
