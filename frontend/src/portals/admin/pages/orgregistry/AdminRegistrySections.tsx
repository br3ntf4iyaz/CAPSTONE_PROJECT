import { countOf, plural } from '@/utils/plural'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Award, Building2, CalendarClock, CheckCircle2, Download, Eye, FileWarning, Loader2, PauseCircle, Plus, Printer, Send, Trash2, X } from 'lucide-react'
import { ChartCard, Donut, KpiCard, RankedBars } from '@/components/charts'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { DemoBadge, DocPreview, LIFE, NYC_OPTIONS, NYC_STATUS, REGISTRY, StatusBadge, apiPath, errorText, fmtDate, openCertificate, type RegDetail, type RegRow } from '@/portals/orgregistry/shared'

type Scope = 'all' | 'actual' | 'demo'

// ---------------------------------------------------------------------------------------------------------------------------------
// small shared pieces
// ---------------------------------------------------------------------------------------------------------------------------------

interface AskField { key: string; label: string; type?: 'text' | 'textarea' | 'date' | 'select'; required?: boolean; options?: [string, string][]; value?: string }

/** A small form in a dialog: used when LYDO must write a reason or fill in a few details. */
function AskModal({ title, intro, fields, confirm, onSubmit, onClose }: { title: string; intro?: string; fields: AskField[]; confirm: string; onSubmit: (v: Record<string, string>) => Promise<unknown>; onClose: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.key, f.value ?? ''])))
  const [busy, setBusy] = useState(false)
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const go = async () => {
    const missing = fields.find(f => f.required && !v[f.key]?.trim())
    if (missing) return toast.error(`${missing.label} is required.`)
    setBusy(true)
    try { await onSubmit(v); onClose() } catch (e) { toast.error(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2"><h3 className="font-display text-lg font-bold">{title}</h3><button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-ink-100"><X size={16} /></button></div>
        {intro && <p className="text-sm text-ink-600">{intro}</p>}
        {fields.map(f => (
          <label key={f.key} className="block text-sm font-semibold">{f.label}{f.required && <span className="text-red-500"> *</span>}
            {f.type === 'textarea' ? <textarea rows={3} className="input mt-1 w-full font-normal" value={v[f.key]} onChange={e => setV({ ...v, [f.key]: e.target.value })} />
              : f.type === 'select' ? <select className="input mt-1 w-full font-normal" value={v[f.key]} onChange={e => setV({ ...v, [f.key]: e.target.value })}>{f.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : <input type={f.type ?? 'text'} className="input mt-1 w-full font-normal" value={v[f.key]} onChange={e => setV({ ...v, [f.key]: e.target.value })} />}
          </label>
        ))}
        <div className="flex justify-end gap-2 pt-1"><button onClick={onClose} className="btn-ghost btn-sm">Cancel</button><button onClick={go} disabled={busy} className="btn-primary btn-sm">{busy && <Loader2 size={14} className="animate-spin" />} {confirm}</button></div>
      </div>
    </div>
  )
}

function Table({ head, children, empty }: { head: string[]; children: React.ReactNode; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b border-ink-100 bg-ink-50"><tr>{head.map(h => <th key={h} className="whitespace-nowrap p-2.5 text-left text-[11px] font-bold uppercase text-ink-500">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="p-8 text-center text-sm text-ink-500">{empty}</p>}
    </div>
  )
}

const Name = ({ r }: { r: { name: string; is_demo?: boolean } }) => <><p className="font-semibold text-ink-900">{r.name}</p>{r.is_demo && <DemoBadge className="mt-1" />}</>

const useRegistered = (scope: Scope, extra: Record<string, string> = {}) =>
  useQuery({ queryKey: ['registry-registered', scope, extra], queryFn: async () => (await apiClient.get(`${REGISTRY}/registered/`, { params: { scope, ...extra } })).data as (RegRow & { annual_report_done: boolean; report_year: number; report_owed: boolean })[] })

// ---------------------------------------------------------------------------------------------------------------------------------
// 6. LYDC participation
// ---------------------------------------------------------------------------------------------------------------------------------

export function LydcSection({ scope }: { scope: Scope }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['registry-lydc', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/lydc/`, { params: { scope } })).data as { nominations: any[]; registered: any[] } })
  const [add, setAdd] = useState<number | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['registry-lydc'] })
  const patch = useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => apiClient.patch(`${REGISTRY}/lydc/${id}/`, body), onSuccess: refresh, onError: e => toast.error(errorText(e)) })
  if (q.isLoading) return <PageSpinner />
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Local registration does <strong>not</strong> give an organization a seat or a vote in the Local Youth Development Council. LYDO verifies each representative and decides eligibility under the LYDC rules; both are off until you turn them on.</div>
      <h3 className="font-display font-bold">Locally Registered Organizations</h3>
      <Table head={['Organization', 'Contact person', 'Contact', 'Nomination']} empty={q.data?.registered.length ? undefined : 'No active registered organization.'}>
        {q.data?.registered.map(o => <tr key={o.id} className="border-b border-ink-50"><td className="p-2.5"><Name r={o} /></td><td className="p-2.5 text-xs">{o.contact_person}</td><td className="p-2.5 text-xs">{o.contact_phone} · {o.contact_email}</td><td className="p-2.5"><button onClick={() => setAdd(o.id)} className="btn-secondary btn-sm"><Plus size={13} /> Record nominee</button></td></tr>)}
      </Table>
      <h3 className="font-display font-bold">Nominations and Participation</h3>
      <Table head={['Organization', 'Representative', 'Contact', 'Nominated', 'Verified', 'Eligible', 'Participation']} empty={q.data?.nominations.length ? undefined : 'No nomination recorded yet.'}>
        {q.data?.nominations.map(n => (
          <tr key={n.id} className="border-b border-ink-50 align-top">
            <td className="p-2.5"><Name r={{ name: n.organization, is_demo: n.is_demo }} /></td><td className="p-2.5 text-xs">{n.representative}<span className="block text-ink-500">{n.position}</span></td><td className="p-2.5 text-xs">{n.contact}</td><td className="p-2.5 text-xs">{fmtDate(n.nominated_at)}</td>
            <td className="p-2.5"><input type="checkbox" checked={n.verified} onChange={e => patch.mutate({ id: n.id, body: { verified: e.target.checked } })} aria-label="Verified" /></td>
            <td className="p-2.5"><input type="checkbox" checked={n.eligible} disabled={!n.verified} onChange={e => patch.mutate({ id: n.id, body: { eligible: e.target.checked } })} aria-label="Eligible" /></td>
            <td className="p-2.5"><textarea defaultValue={n.participation} rows={2} className="input w-full text-xs" placeholder="Meetings / activities attended" onBlur={e => e.target.value !== n.participation && patch.mutate({ id: n.id, body: { participation: e.target.value } })} /></td>
          </tr>
        ))}
      </Table>
      {add && (
        <AskModal title="Record a nominated representative" confirm="Save nominee" onClose={() => setAdd(null)}
          fields={[{ key: 'representative', label: 'Representative name', required: true }, { key: 'position', label: 'Position in the organization' }, { key: 'contact', label: 'Contact' }, { key: 'nominated_at', label: 'Nomination date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { key: 'remarks', label: 'Remarks', type: 'textarea' }]}
          onSubmit={async v => { await apiClient.post(`${REGISTRY}/lydc/`, { organization: add, ...v }); toast.success('Recorded'); refresh() }} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 7. Monitoring and compliance
// ---------------------------------------------------------------------------------------------------------------------------------

export function MonitoringSection({ scope }: { scope: Scope }) {
  const qc = useQueryClient()
  const reports = useQuery({ queryKey: ['registry-all-reports', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/all-reports/`, { params: { scope } })).data as any[] })
  const orgs = useRegistered(scope)
  const [review, setReview] = useState<any | null>(null)
  const [preview, setPreview] = useState<any | null>(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-all-reports'] }); qc.invalidateQueries({ queryKey: ['registry-registered'] }) }
  const late = (orgs.data ?? []).filter(o => o.report_owed && !o.annual_report_done && o.lifecycle === 'active')
  const remind = async (o: { id: number; name: string }) => {
    try { const r = await apiClient.post(`${REGISTRY}/${o.id}/remind-report/`); toast.success(r.data?.has_leader === false ? 'This organization has no leader account to notify.' : `A reminder was sent to ${o.name}.`) } catch (e) { toast.error(errorText(e)) }
  }
  return (
    <div className="space-y-4">
      <h3 className="font-display font-bold">Annual Accomplishment Reports Not Yet Submitted ({late.length})</h3>
      <p className="text-sm text-ink-600">Every registered organization sends one annual accomplishment report for the previous year. The organizations below have not sent theirs. They submit it themselves under Organization Registration, then Reports. You may send them a reminder.</p>
      <Table head={['Organization', 'Report Missing', 'What Is Needed', 'Action']} empty={late.length ? undefined : 'Every active registered organization has submitted its annual accomplishment report.'}>
        {late.map(o => (
          <tr key={o.id} className="border-b border-ink-50 align-top">
            <td className="p-2.5"><Name r={o} /><p className="text-xs text-ink-500">Registered on {fmtDate(o.local_reg_date)}</p></td>
            <td className="p-2.5 text-sm"><span className="badge-yellow">Not Submitted</span><p className="mt-1 font-semibold text-ink-800">Annual Accomplishment Report for {o.report_year}</p></td>
            <td className="p-2.5 text-xs leading-5 text-ink-700">The activities conducted, the number of youth beneficiaries, the accomplishments and the challenges encountered, with supporting documents if there are any.</td>
            <td className="p-2.5"><button onClick={() => remind(o)} className="btn-secondary btn-sm whitespace-nowrap">Send Reminder</button></td>
          </tr>
        ))}
      </Table>
      <h3 className="font-display font-bold">Reports and Updates Submitted</h3>
      <Table head={['Organization', 'Kind', 'Year', 'Title', 'Beneficiaries', 'Status', 'Actions']} empty={reports.data?.length ? undefined : 'No report submitted yet.'}>
        {(reports.data ?? []).map(r => (
          <tr key={r.id} className="border-b border-ink-50 align-top">
            <td className="p-2.5"><Name r={{ name: r.organization, is_demo: r.is_demo }} /></td><td className="p-2.5 text-xs">{r.kind_display}</td><td className="p-2.5 text-xs">{r.year}</td>
            <td className="p-2.5 text-xs"><strong>{r.title}</strong>{r.accomplishments && <span className="block text-ink-600">{r.accomplishments}</span>}{r.amount_note && <span className="block text-ink-600">Summary: {r.amount_note}</span>}</td>
            <td className="p-2.5 text-center">{r.beneficiaries}</td><td className="p-2.5"><span className={r.status === 'accepted' ? 'badge-green' : r.status === 'revision' ? 'badge-yellow' : 'badge-gray'}>{r.status_display}</span>{r.review_note && <span className="block text-[11px] text-ink-500">{r.review_note}</span>}</td>
            <td className="p-2.5"><div className="flex gap-1">{r.file_url && <button onClick={() => setPreview(r)} className="btn-ghost btn-sm"><Eye size={13} /></button>}<button onClick={() => setReview(r)} className="btn-secondary btn-sm">Evaluate</button></div></td>
          </tr>
        ))}
      </Table>
      {review && (
        <AskModal title={`Evaluate: ${review.title}`} confirm="Save evaluation" onClose={() => setReview(null)}
          fields={[{ key: 'status', label: 'Result', type: 'select', options: [['accepted', 'Accepted'], ['revision', 'Needs revision']], value: 'accepted' }, { key: 'note', label: 'Comment (required for needs revision)', type: 'textarea' }]}
          onSubmit={async v => { await apiClient.post(`${REGISTRY}/reports/${review.id}/review/`, v); toast.success('Saved'); refresh() }} />
      )}
      {preview?.file_url && <DocPreview url={preview.file_url} name={preview.original_name || preview.title} onClose={() => setPreview(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 8. Renewals
// ---------------------------------------------------------------------------------------------------------------------------------

export function RenewalsSection({ scope }: { scope: Scope }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['registry-renewals', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/renewals/`, { params: { scope } })).data as (RegRow & { renewal: any })[] })
  const [decide, setDecide] = useState<(RegRow & { renewal: any }) | null>(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-renewals'] }); qc.invalidateQueries({ queryKey: ['registry-stats'] }); qc.invalidateQueries({ queryKey: ['registry-registered'] }) }
  const state: Record<string, [string, string]> = { valid: ['badge-green', 'Valid'], due: ['badge-yellow', 'Renewal due'], expired: ['badge-red', 'Expired'], none: ['badge-gray', '-'] }
  if (q.isLoading) return <PageSpinner />
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-600">The renewal period and the reminder window are set under Database &amp; Reports. Leaders are reminded automatically by the daily <code>send_renewal_reminders</code> task.</p>
      <Table head={['Organization', 'Registered', 'Expires / renew by', 'Days left', 'Renewal status', 'Renewal application', 'Action']} empty={q.data?.length ? undefined : 'No registered organization yet.'}>
        {(q.data ?? []).map(r => (
          <tr key={r.id} className="border-b border-ink-50">
            <td className="p-2.5"><Name r={r} /></td><td className="p-2.5 text-xs">{fmtDate(r.local_reg_date)}</td><td className="p-2.5 text-xs">{fmtDate(r.valid_until)}</td>
            <td className={cn('p-2.5 text-center font-bold', (r.days_left ?? 1) < 0 ? 'text-red-700' : (r.days_left ?? 999) <= 60 ? 'text-amber-700' : '')}>{r.days_left ?? '-'}</td>
            <td className="p-2.5"><span className={state[r.renewal_state][0]}>{state[r.renewal_state][1]}</span></td>
            <td className="p-2.5 text-xs">{r.renewal ? <><span className="badge-blue">{r.renewal.status_display}</span><span className="block text-ink-500">{r.renewal.note}</span></> : 'None'}</td>
            <td className="p-2.5">{r.renewal?.status === 'submitted' && <button onClick={() => setDecide(r)} className="btn-secondary btn-sm">Decide</button>}</td>
          </tr>
        ))}
      </Table>
      {decide && (
        <AskModal title={`Renewal of ${decide.name}`} confirm="Save decision" onClose={() => setDecide(null)}
          fields={[{ key: 'status', label: 'Decision', type: 'select', options: [['approved', 'Renew the registration'], ['returned', 'Return for corrections'], ['rejected', 'Do not renew']], value: 'approved' }, { key: 'valid_until', label: 'New valid-until date (optional: default is the configured period)', type: 'date' }, { key: 'note', label: 'Comment (required unless renewing)', type: 'textarea' }]}
          onSubmit={async v => { await apiClient.post(`${REGISTRY}/renewals/${decide.renewal.id}/decide/`, v); toast.success('Saved'); refresh() }} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 9. Suspension and revocation records
// ---------------------------------------------------------------------------------------------------------------------------------

export function LifecycleRecords({ scope }: { scope: Scope }) {
  const q = useQuery({ queryKey: ['registry-records', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/lifecycle-records/`, { params: { scope } })).data as any[] })
  if (q.isLoading) return <PageSpinner />
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-600">Every suspension, deactivation, revocation, inactive mark and restoration, with the reason, the date and who did it. Records are never deleted.</p>
      <Table head={['Date', 'Organization', 'Action', 'From → To', 'Justification and remarks', 'Administrator']} empty={q.data?.length ? undefined : 'No status change recorded yet.'}>
        {(q.data ?? []).map(e => <tr key={e.id} className="border-b border-ink-50 align-top"><td className="whitespace-nowrap p-2.5 text-xs">{fmtDate(e.at)}</td><td className="p-2.5"><Name r={{ name: e.organization, is_demo: e.is_demo }} /></td><td className="p-2.5 font-semibold capitalize">{e.action}</td><td className="p-2.5 text-xs">{e.from} → {e.to}</td><td className="p-2.5 text-xs">{e.note}</td><td className="p-2.5 text-xs">{e.by}</td></tr>)}
      </Table>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 10. Capacity building
// ---------------------------------------------------------------------------------------------------------------------------------

export function CapacitySection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['registry-opps-admin'], queryFn: async () => (await apiClient.get(`${REGISTRY}/opportunities/`)).data as any[] })
  const cfg = useQuery({ queryKey: ['registry-config'], queryFn: async () => (await apiClient.get(`${REGISTRY}/config/`)).data })
  const [edit, setEdit] = useState<any | 'new' | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['registry-opps-admin'] })
  const KINDS: [string, string][] = [['training', 'Training'], ['seminar', 'Seminar'], ['technical', 'Technical assistance'], ['program', 'Youth development program'], ['partnership', 'Partnership opportunity'], ['grant', 'City-level grant opportunity']]
  const o = edit && edit !== 'new' ? edit : null
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-600">Registered organizations see the published opportunities they are eligible for. Nothing here promises funding: grants stay subject to actual availability and approval.</p>
        <button onClick={() => setEdit('new')} className="btn-primary btn-sm"><Plus size={14} /> New opportunity</button>
      </div>
      <Table head={['Opportunity', 'Kind', 'Eligibility', 'Deadline', 'Published', 'Participation', 'Actions']} empty={q.data?.length ? undefined : 'No opportunity yet.'}>
        {(q.data ?? []).map(x => (
          <tr key={x.id} className="border-b border-ink-50 align-top">
            <td className="p-2.5"><strong>{x.title}</strong><span className="block text-xs text-ink-600">{x.description}</span></td><td className="p-2.5 text-xs">{x.kind_display}</td>
            <td className="p-2.5 text-xs">{x.eligible_kind ? x.eligible_kind.toUpperCase() : 'YO and YSO'}{x.eligible_center ? `, ${cfg.data?.centers.find((c: any) => c.key === x.eligible_center)?.label}` : ''}{x.eligibility ? <span className="block text-ink-500">{x.eligibility}</span> : null}</td>
            <td className="p-2.5 text-xs">{fmtDate(x.deadline)}</td><td className="p-2.5">{x.is_published ? <span className="badge-green">Published</span> : <span className="badge-gray">Draft</span>}</td>
            <td className="p-2.5 text-xs">{x.records.length ? x.records.map((r: any) => <span key={r.org_id} className="block">{r.organization}: {r.status}</span>) : 'None'}</td>
            <td className="p-2.5"><div className="flex gap-1"><button onClick={() => setEdit(x)} className="btn-secondary btn-sm">Edit</button><button aria-label="Delete" onClick={async () => { if (await confirmDialog({ title: `Delete "${x.title}"?`, description: 'The opportunity and its participation records are removed.', confirmLabel: 'Delete', tone: 'danger' })) { await apiClient.delete(`${REGISTRY}/opportunities/${x.id}/`); refresh() } }} className="btn-ghost btn-sm text-red-700"><Trash2 size={13} /></button></div></td>
          </tr>
        ))}
      </Table>
      {edit && (
        <AskModal key={o?.id ?? 'new'} title={o ? 'Edit opportunity' : 'New opportunity'} confirm="Save" onClose={() => setEdit(null)}
          fields={[
            { key: 'title', label: 'Title', required: true, value: o?.title }, { key: 'kind', label: 'Kind', type: 'select', options: KINDS, value: o?.kind ?? 'training' },
            { key: 'description', label: 'Description', type: 'textarea', value: o?.description }, { key: 'eligibility', label: 'Eligibility criteria', type: 'textarea', value: o?.eligibility },
            { key: 'eligible_kind', label: 'Open to', type: 'select', options: [['', 'YO and YSO'], ['yo', 'Youth Organizations only'], ['yso', 'Youth-Serving Organizations only']], value: o?.eligible_kind ?? '' },
            { key: 'eligible_center', label: 'Center of Participation', type: 'select', options: [['', 'Any center'], ...((cfg.data?.centers ?? []).map((c: any) => [c.key, c.label] as [string, string]))], value: o?.eligible_center ?? '' },
            { key: 'deadline', label: 'Deadline', type: 'date', value: o?.deadline ?? '' }, { key: 'is_published', label: 'Show to registered organizations', type: 'select', options: [['', 'Not yet (draft)'], ['1', 'Publish']], value: o?.is_published ? '1' : '' },
          ]}
          onSubmit={async v => { const body = { ...v, is_published: v.is_published === '1', deadline: v.deadline || null }; o ? await apiClient.patch(`${REGISTRY}/opportunities/${o.id}/`, body) : await apiClient.post(`${REGISTRY}/opportunities/`, body); toast.success('Saved'); refresh() }} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 11. Database and reports
// ---------------------------------------------------------------------------------------------------------------------------------

function Bars({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.count))
  return (
    <section className="card p-4">
      <h4 className="mb-2 text-sm font-bold">{title}</h4>
      {rows.length === 0 ? <p className="text-xs text-ink-500">No data yet.</p> : (
        <ul className="space-y-1.5">{rows.slice(0, 10).map(r => (
          <li key={r.label} className="text-xs"><div className="flex justify-between"><span className="truncate pr-2">{r.label}</span><span className="font-bold">{r.count}</span></div><div className="h-1.5 rounded-full bg-ink-100"><div className="h-full rounded-full bg-primary-600" style={{ width: `${(r.count / max) * 100}%` }} /></div></li>
        ))}</ul>
      )}
    </section>
  )
}

export function Analytics({ scope }: { scope: Scope }) {
  const q = useQuery({ queryKey: ['registry-stats', scope], queryFn: async () => (await apiClient.get(`${REGISTRY}/stats/`, { params: { scope } })).data })
  if (q.isLoading) return <PageSpinner />
  const a = q.data?.analytics ?? {}
  const c = q.data?.cards ?? {}
  const active = Math.max(0, (a.registered ?? 0) - (a.inactive ?? 0))
  const exportCsv = async () => {
    try {
      const r = await apiClient.get(`${REGISTRY}/export/`, { params: { scope }, responseType: 'blob' })
      const url = URL.createObjectURL(r.data); const el = document.createElement('a'); el.href = url; el.download = 'lydo-organizations.csv'; el.click(); URL.revokeObjectURL(url)
    } catch (e) { toast.error(errorText(e)) }
  }
  const bars = (rows: { label: string; count: number }[] = []) => rows.map(r => ({ name: r.label, value: r.count }))
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold">Organization Database and Statistics</h3>
          <p className="text-xs text-ink-500">Counted from the registered records ({scope === 'all' ? 'demonstration records included' : scope === 'actual' ? 'real applications only' : 'demonstration records only'}).</p>
        </div>
        <button onClick={exportCsv} className="btn-secondary btn-sm"><Download size={14} /> Export CSV</button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard label={plural(a.registered ?? 0, 'Locally Registered Organization')} value={a.registered ?? 0} icon={Building2} tone="blue" />
        <KpiCard label={plural(active, 'Active Organization')} value={active} icon={CheckCircle2} tone="green" hint="Registered and in good standing" />
        <KpiCard label="Inactive or Suspended" value={a.inactive ?? 0} icon={PauseCircle} tone="slate" />
        <KpiCard label="Pending Renewal" value={a.pending_renewal ?? 0} icon={CalendarClock} tone="gold" hint="Ending soon or already ended" />
        <KpiCard label={`Incomplete ${a.report_year ?? ''} ${plural(a.incomplete_reports ?? 0, 'Annual Report')}`.replace('  ', ' ')} value={a.incomplete_reports ?? 0} icon={FileWarning} tone="red" />
        <KpiCard label="Endorsed to NYC" value={c.endorsed ?? 0} icon={Send} tone="violet" hint={`${c.nyc_registered ?? 0} confirmed by NYC / YORP`} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard title="Youth Organizations and Youth-Serving Organizations" note="By classification" total={`${a.registered ?? 0} registered`}>
          <Donut data={[{ name: plural(a.yo ?? 0, 'Youth Organization (YO)', 'Youth Organizations (YO)'), value: a.yo ?? 0, color: '#0038a8' }, { name: plural(a.yso ?? 0, 'Youth-Serving Organization (YSO)', 'Youth-Serving Organizations (YSO)'), value: a.yso ?? 0, color: '#fcd116' }]} centerLabel="Registered" />
        </ChartCard>
        <ChartCard title="Active and Inactive" note="Standing of every registered organization" total={`${a.registered ?? 0} registered`}>
          <Donut data={[{ name: 'Active', value: active, color: '#10b981' }, { name: 'Inactive or Suspended', value: a.inactive ?? 0, color: '#94a3b8' }]} centerLabel="Registered" />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ChartCard title="By Barangay" note="Where the organizations are"><RankedBars data={bars(a.by_barangay)} /></ChartCard>
        <ChartCard title="By Advocacy" note="What the organizations work on"><RankedBars data={bars(a.by_advocacy)} color="#10b981" /></ChartCard>
        <ChartCard title="By Center of Participation" note="The ten centers of the youth development plan"><RankedBars data={bars(a.by_center)} color="#7c3aed" /></ChartCard>
      </div>
    </div>
  )
}

export function SettingsPanel() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['registry-policy'], queryFn: async () => (await apiClient.get(`${REGISTRY}/settings/`)).data as Record<string, any> })
  const [v, setV] = useState<Record<string, any> | null>(null)
  useEffect(() => { if (q.data && !v) setV(q.data) }, [q.data, v])
  if (!v) return null
  const save = async () => { try { await apiClient.patch(`${REGISTRY}/settings/`, v); toast.success('Policy saved'); qc.invalidateQueries({ queryKey: ['registry-policy'] }); qc.invalidateQueries({ queryKey: ['registry-config'] }) } catch (e) { toast.error(errorText(e)) } }
  const F = ({ k, label, type = 'text' }: { k: string; label: string; type?: string }) => <label className="block text-xs font-semibold">{label}<input type={type} className="input mt-1 w-full font-normal" value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>
  return (
    <section className="card space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-display font-bold"><Award size={16} /> Registration Policy and Certificate Signatory</h3>
      <p className="text-xs text-ink-600">Change these when the local registration policy changes. New approvals and renewals use them; existing registrations keep their dates.</p>
      <div className="grid gap-3 sm:grid-cols-3"><F k="validity_years" label="Registration validity (years)" type="number" /><F k="reminder_days" label="Renewal reminder (days before)" type="number" /><F k="min_members" label="Minimum active members" type="number" /></div>
      <div className="grid gap-3 sm:grid-cols-3"><F k="issuing_office" label="Issuing office" /><F k="signatory_name" label="Authorized signatory (printed name)" /><F k="signatory_title" label="Signatory position" /></div>
      <button onClick={save} className="btn-primary btn-sm">Save policy</button>
    </section>
  )
}

export { StatusBadge, apiPath }

// ---------------------------------------------------------------------------------------------------------------------------------
// The page of ONE registered organization: certificate, NYC endorsement, status and activity are done here, where the organization is.
// ---------------------------------------------------------------------------------------------------------------------------------

const useDetail = (id: number) => useQuery({ queryKey: ['registry-detail', id], queryFn: async () => (await apiClient.get(`${REGISTRY}/${id}/detail/`)).data as RegDetail })
const refreshAll = (qc: ReturnType<typeof useQueryClient>, id: number) => {
  for (const k of ['registry-detail', 'registry-registered', 'registry-stats', 'registry-records', 'registry-renewals', 'registry-apps']) qc.invalidateQueries({ queryKey: k === 'registry-detail' ? [k, id] : [k] })
}

export function CertPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const q = useDetail(id)
  const [until, setUntil] = useState('')
  const d = q.data
  if (!d) return <PageSpinner />
  const save = async () => { try { await apiClient.post(`${REGISTRY}/${id}/validity/`, { valid_until: until }); toast.success('Validity saved'); refreshAll(qc, id) } catch (e) { toast.error(errorText(e)) } }
  return (
    <div className="space-y-3 text-sm">
      <p className="rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">This is the <strong>local</strong> registration with the Lucena City LYDO. It is not NYC / YORP accreditation. The certificate is made from this approved record; no signature or seal is drawn, so sign the printed copy.</p>
      <dl className="grid gap-3 rounded-xl border border-ink-200 bg-white p-4 sm:grid-cols-2">
        {([['Registration no.', d.local_reg_number], ['Certificate ID', d.certificate_number], ['Registered on', fmtDate(d.local_reg_date)], ['Valid until', `${fmtDate(d.valid_until)}${d.days_left != null ? ` (${d.days_left >= 0 ? `${d.days_left} days left` : 'expired'})` : ''}`]] as [string, string][]).map(([k, v]) => <div key={k}><dt className="text-[11px] font-bold uppercase text-ink-500">{k}</dt><dd className="font-semibold text-ink-900">{v || '-'}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => openCertificate(id).catch(e => toast.error(errorText(e)))} className="btn-primary btn-sm"><Download size={14} /> View / download PDF</button>
        <button onClick={() => openCertificate(id, true).catch(e => toast.error(errorText(e)))} className="btn-secondary btn-sm"><Printer size={14} /> Print</button>
      </div>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-ink-200 bg-white p-3">
        <label className="text-xs font-semibold">Change the valid-until date<input type="date" className="input mt-1 block" value={until} onChange={e => setUntil(e.target.value)} /></label>
        <button onClick={save} disabled={!until} className="btn-secondary btn-sm">Save date</button>
      </div>
    </div>
  )
}

export function NycPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const q = useDetail(id)
  const [f, setF] = useState<Record<string, string> | null>(null)
  const [preview, setPreview] = useState(false)
  const d = q.data
  useEffect(() => { if (d && !f) setF({ status: d.nyc.status, endorsement_ref: d.nyc.endorsement_ref, endorsed_at: d.nyc.endorsed_at ?? '', reference: d.nyc.reference, registered_at: d.nyc.registered_at ?? '', remarks: d.nyc.remarks }) }, [d, f])
  if (!d || !f) return <PageSpinner />
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  const save = async () => { try { await apiClient.post(`${REGISTRY}/${id}/nyc/`, f); toast.success('Saved'); refreshAll(qc, id) } catch (e) { toast.error(errorText(e)) } }
  const steps: [string, string, string, boolean][] = [
    ['1', 'LYDO local registration', 'Done when LYDO approves the application.', d.app_status === 'approved'],
    ['2', 'Endorsement to NYC', 'LYDO prepares and sends the endorsement.', ['endorsed', 'submitted', 'evaluation', 'registered'].includes(d.nyc.status)],
    ['3', 'NYC / YORP registration', 'Only NYC can confirm it. Record the reference number NYC gave.', d.nyc.status === 'registered'],
  ]
  return (
    <div className="space-y-4 text-sm">
      <ol className="grid gap-2 sm:grid-cols-3">
        {steps.map(([n, t, h, done]) => <li key={n} className={cn('rounded-xl border p-3', done ? 'border-emerald-300 bg-emerald-50' : 'border-ink-200 bg-white')}><p className="text-xs font-bold text-ink-500">Step {n} {done && '· done'}</p><p className="font-bold text-ink-900">{t}</p><p className="text-xs text-ink-600">{h}</p></li>)}
      </ol>
      <div className="grid gap-3 rounded-xl border border-ink-200 bg-white p-4 sm:grid-cols-2">
        <label className="text-xs font-semibold sm:col-span-2">Where the endorsement stands
          <select className="input mt-1 w-full font-normal" value={f.status} onChange={e => set('status', e.target.value)}>{NYC_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="text-xs font-semibold">Endorsement reference no.<input className="input mt-1 w-full font-normal" value={f.endorsement_ref} onChange={e => set('endorsement_ref', e.target.value)} /></label>
        <label className="text-xs font-semibold">Date of endorsement<input type="date" className="input mt-1 w-full font-normal" value={f.endorsed_at} onChange={e => set('endorsed_at', e.target.value)} /></label>
        <label className="text-xs font-semibold">NYC / YORP reference no. (only from NYC)<input className="input mt-1 w-full font-normal" value={f.reference} onChange={e => set('reference', e.target.value)} /></label>
        <label className="text-xs font-semibold">Date NYC confirmed it<input type="date" className="input mt-1 w-full font-normal" value={f.registered_at} onChange={e => set('registered_at', e.target.value)} /></label>
        <label className="text-xs font-semibold sm:col-span-2">Remarks<textarea rows={2} className="input mt-1 w-full font-normal" value={f.remarks} onChange={e => set('remarks', e.target.value)} /></label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button onClick={save} className="btn-primary btn-sm">Save</button>
          <label className="btn-secondary btn-sm cursor-pointer">Upload endorsement document<input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
            const fd = new FormData(); fd.append('file', file)
            try { await apiClient.post(`${REGISTRY}/${id}/nyc-document/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); toast.success('Uploaded'); refreshAll(qc, id) } catch (er) { toast.error(errorText(er)) }
          }} /></label>
          {d.nyc.has_document && <button onClick={() => setPreview(true)} className="btn-ghost btn-sm"><Eye size={13} /> View document</button>}
        </div>
      </div>
      {preview && <DocPreview url={`/api${REGISTRY}/${id}/nyc-document/`} name="NYC endorsement document" onClose={() => setPreview(false)} />}
    </div>
  )
}

export function StatusPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const q = useDetail(id)
  const [ask, setAsk] = useState<string | null>(null)
  const d = q.data
  if (!d) return <PageSpinner />
  const LABEL: Record<string, string> = { suspend: 'Suspend', deactivate: 'Deactivate', revoke: 'Revoke registration', inactive: 'Mark inactive', restore: 'Restore' }
  const acts = d.lifecycle === 'active' ? ['suspend', 'deactivate', 'inactive', 'revoke'] : ['restore']
  const hist = d.history.filter(h => h.kind === 'lifecycle')
  return (
    <div className="space-y-3 text-sm">
      <p className="flex items-center gap-2">Current status: <span className={LIFE[d.lifecycle]}>{d.lifecycle_display}</span></p>
      <p className="text-xs text-ink-600">Every change needs a reason. The organization is told, and nothing is deleted: the history below stays.</p>
      <div className="flex flex-wrap gap-2">{acts.map(a => <button key={a} onClick={() => setAsk(a)} className={cn('btn-sm', a === 'restore' ? 'btn-primary' : a === 'revoke' ? 'btn-danger' : 'btn-secondary')}>{LABEL[a]}</button>)}</div>
      <h4 className="pt-2 text-xs font-bold uppercase text-ink-500">History of Status Changes</h4>
      {hist.length === 0 ? <p className="text-xs text-ink-500">No change yet.</p> : (
        <ul className="space-y-1.5 text-xs">{hist.map(h => <li key={h.id} className="rounded-lg bg-white p-2 ring-1 ring-ink-100"><span className="font-mono text-ink-500">{fmtDate(h.at)}</span> <strong className="capitalize">{h.action}</strong> ({h.from_value} → {h.to_value}) by {h.by}<br />{h.note}</li>)}</ul>
      )}
      {ask && (
        <AskModal title={`${LABEL[ask]}: ${d.name}`} confirm={LABEL[ask]} onClose={() => setAsk(null)}
          intro="The organization is told. The action, your name, the date and your reason stay in the history."
          fields={[{ key: 'justification', label: 'Administrative justification', type: 'textarea', required: true }, { key: 'remarks', label: 'Supporting remarks or reference to documents', type: 'textarea' }]}
          onSubmit={async v => { await apiClient.post(`${REGISTRY}/${id}/lifecycle/`, { action: ask, ...v }); toast.success('Saved'); refreshAll(qc, id) }} />
      )}
    </div>
  )
}

export function ActivityPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const reports = useQuery({ queryKey: ['registry-org-reports', id], queryFn: async () => (await apiClient.get(`${REGISTRY}/${id}/reports/`)).data as any[] })
  const renewals = useQuery({ queryKey: ['registry-renewals', 'all'], queryFn: async () => (await apiClient.get(`${REGISTRY}/renewals/`)).data as (RegRow & { renewal: any })[] })
  const [review, setReview] = useState<any | null>(null)
  const [decide, setDecide] = useState<any | null>(null)
  const [preview, setPreview] = useState<any | null>(null)
  const me = (renewals.data ?? []).find(r => r.id === id)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-org-reports', id] }); refreshAll(qc, id); qc.invalidateQueries({ queryKey: ['registry-all-reports'] }) }
  return (
    <div className="space-y-4 text-sm">
      <section className="rounded-xl border border-ink-200 bg-white p-4">
        <h4 className="font-bold">Renewal</h4>
        {me ? (
          <>
            <p className="mt-1">Valid until <strong>{fmtDate(me.valid_until)}</strong>{me.days_left != null && ` (${me.days_left >= 0 ? `${countOf(me.days_left, 'day')} left` : 'expired'})`}.</p>
            {me.renewal ? <p className="mt-1 text-xs">Last renewal application: <span className="badge-blue">{me.renewal.status_display}</span> {me.renewal.note}</p> : <p className="mt-1 text-xs text-ink-500">No renewal application yet.</p>}
            {me.renewal?.status === 'submitted' && <button onClick={() => setDecide(me)} className="btn-secondary btn-sm mt-2">Decide on the renewal</button>}
          </>
        ) : <p className="text-xs text-ink-500">Loading…</p>}
      </section>
      <section className="rounded-xl border border-ink-200 bg-white p-4">
        <h4 className="font-bold">Reports and Updates From the Organization</h4>
        {(reports.data ?? []).length === 0 ? <p className="mt-1 text-xs text-ink-500">Nothing submitted yet.</p> : (
          <ul className="mt-2 space-y-2">{(reports.data ?? []).map(r => (
            <li key={r.id} className="rounded-lg bg-ink-50 p-2.5">
              <p className="font-semibold">{r.title} <span className="text-xs font-normal text-ink-500">({r.kind_display}, {r.year}, {r.beneficiaries} beneficiaries)</span></p>
              {r.accomplishments && <p className="text-xs text-ink-700">{r.accomplishments}</p>}
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs"><span className={r.status === 'accepted' ? 'badge-green' : r.status === 'revision' ? 'badge-yellow' : 'badge-gray'}>{r.status_display}</span>{r.review_note}
                {r.file_url && <button onClick={() => setPreview(r)} className="btn-ghost btn-sm"><Eye size={12} /> File</button>}<button onClick={() => setReview(r)} className="btn-secondary btn-sm">Evaluate</button></p>
            </li>
          ))}</ul>
        )}
      </section>
      {review && <AskModal title={`Evaluate: ${review.title}`} confirm="Save evaluation" onClose={() => setReview(null)}
        fields={[{ key: 'status', label: 'Result', type: 'select', options: [['accepted', 'Accepted'], ['revision', 'Needs revision']], value: 'accepted' }, { key: 'note', label: 'Comment (required for needs revision)', type: 'textarea' }]}
        onSubmit={async v => { await apiClient.post(`${REGISTRY}/reports/${review.id}/review/`, v); toast.success('Saved'); refresh() }} />}
      {decide && <AskModal title={`Renewal of ${decide.name}`} confirm="Save decision" onClose={() => setDecide(null)}
        fields={[{ key: 'status', label: 'Decision', type: 'select', options: [['approved', 'Renew the registration'], ['returned', 'Return for corrections'], ['rejected', 'Do not renew']], value: 'approved' }, { key: 'valid_until', label: 'New valid-until date (optional)', type: 'date' }, { key: 'note', label: 'Comment (required unless renewing)', type: 'textarea' }]}
        onSubmit={async v => { await apiClient.post(`${REGISTRY}/renewals/${decide.renewal.id}/decide/`, v); toast.success('Saved'); qc.invalidateQueries({ queryKey: ['registry-renewals'] }); refresh() }} />}
      {preview?.file_url && <DocPreview url={preview.file_url} name={preview.original_name || preview.title} onClose={() => setPreview(null)} />}
    </div>
  )
}
