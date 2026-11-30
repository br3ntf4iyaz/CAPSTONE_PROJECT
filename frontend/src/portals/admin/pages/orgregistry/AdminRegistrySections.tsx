import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Award, Download, Eye, Loader2, Plus, Printer, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { DemoBadge, DocPreview, LIFE, NYC_OPTIONS, NYC_STATUS, REGISTRY, StatusBadge, apiPath, errorText, fmtDate, openCertificate, type RegRow } from '@/portals/orgregistry/shared'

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
  useQuery({ queryKey: ['registry-registered', scope, extra], queryFn: async () => (await apiClient.get(`${REGISTRY}/registered/`, { params: { scope, ...extra } })).data as (RegRow & { annual_report_done: boolean; report_year: number })[] })

// ---------------------------------------------------------------------------------------------------------------------------------
// 3 & 4. Registered organizations and certificates
// ---------------------------------------------------------------------------------------------------------------------------------

export function RegisteredSection({ scope, onOpen, certificates }: { scope: Scope; onOpen: (id: number) => void; certificates?: boolean }) {
  const [search, setSearch] = useState('')
  const [life, setLife] = useState('')
  const [ask, setAsk] = useState<{ row: RegRow; action: string } | null>(null)
  const qc = useQueryClient()
  const q = useRegistered(scope, { search, lifecycle: life })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-registered'] }); qc.invalidateQueries({ queryKey: ['registry-stats'] }); qc.invalidateQueries({ queryKey: ['registry-records'] }) }
  const LABEL: Record<string, string> = { suspend: 'Suspend', deactivate: 'Deactivate', revoke: 'Revoke registration', inactive: 'Mark inactive', restore: 'Restore' }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className="input min-w-[220px] flex-1" placeholder="Search name or registration number" value={search} onChange={e => setSearch(e.target.value)} />
        <select className="input" value={life} onChange={e => setLife(e.target.value)}><option value="">All statuses</option>{['active', 'suspended', 'deactivated', 'revoked', 'inactive'].map(x => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select>
      </div>
      {certificates && <p className="rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">A certificate is generated from the approved record only. It shows LOCAL registration with LYDO, not NYC / YORP accreditation. Set the signatory under Database &amp; Reports. No signature or seal is drawn: sign the printed copy. Demonstration records carry a SAMPLE / DEMO ONLY watermark.</p>}
      {q.isLoading ? <PageSpinner /> : (
        <Table head={certificates ? ['Organization', 'Registration no.', 'Certificate ID', 'Registered', 'Valid until', 'Certificate'] : ['Organization', 'Type', 'Registration no.', 'Valid until', 'Local status', 'NYC / YORP', 'Actions']} empty={q.data?.length ? undefined : 'No registered organization yet. Approve an application first.'}>
          {(q.data ?? []).map(r => certificates ? (
            <tr key={r.id} className="border-b border-ink-50">
              <td className="p-2.5"><Name r={r} /></td><td className="p-2.5 font-mono text-xs">{r.local_reg_number}</td><td className="p-2.5 font-mono text-xs">{(r as any).certificate_number || '-'}</td>
              <td className="p-2.5 text-xs">{fmtDate(r.local_reg_date)}</td><td className="p-2.5 text-xs">{fmtDate(r.valid_until)}</td>
              <td className="p-2.5"><div className="flex gap-1.5"><button onClick={() => openCertificate(r.id).catch(e => toast.error(errorText(e)))} className="btn-secondary btn-sm"><Download size={13} /> PDF</button><button onClick={() => openCertificate(r.id, true).catch(e => toast.error(errorText(e)))} className="btn-ghost btn-sm"><Printer size={13} /> Print</button></div></td>
            </tr>
          ) : (
            <tr key={r.id} className="border-b border-ink-50">
              <td className="p-2.5"><Name r={r} /></td><td className="p-2.5"><span className={r.org_kind === 'yo' ? 'badge-blue' : 'badge-purple'}>{r.org_kind.toUpperCase()}</span></td>
              <td className="p-2.5 font-mono text-xs">{r.local_reg_number}</td><td className="p-2.5 text-xs">{fmtDate(r.valid_until)}{r.days_left != null && <span className="block text-ink-500">{r.days_left >= 0 ? `${r.days_left} days left` : 'expired'}</span>}</td>
              <td className="p-2.5"><span className={LIFE[r.lifecycle]}>{r.lifecycle_display}</span></td>
              <td className="p-2.5"><span className={NYC_STATUS[r.nyc_status]}>{r.nyc_status_display}</span></td>
              <td className="p-2.5"><div className="flex flex-wrap gap-1"><button onClick={() => onOpen(r.id)} className="btn-ghost btn-sm"><Eye size={13} /> Open</button>
                <select aria-label="Change status" className="input h-8 text-xs" value="" onChange={e => e.target.value && setAsk({ row: r, action: e.target.value })}>
                  <option value="">Change status…</option>{(r.lifecycle === 'active' ? ['suspend', 'deactivate', 'revoke', 'inactive'] : ['restore', ...['suspend', 'deactivate', 'revoke', 'inactive'].filter(a => a !== ({ suspended: 'suspend', deactivated: 'deactivate', revoked: 'revoke', inactive: 'inactive' } as any)[r.lifecycle]).slice(0, 3)]).map(a => <option key={a} value={a}>{LABEL[a]}</option>)}
                </select></div></td>
            </tr>
          ))}
        </Table>
      )}
      {ask && (
        <AskModal title={`${LABEL[ask.action]}: ${ask.row.name}`} intro="The organization is told. The action, your name, the date and your reason stay in the history; nothing is deleted."
          fields={[{ key: 'justification', label: 'Administrative justification', type: 'textarea', required: true }, { key: 'remarks', label: 'Supporting remarks or reference to documents', type: 'textarea' }]}
          confirm={LABEL[ask.action]} onClose={() => setAsk(null)}
          onSubmit={async v => { await apiClient.post(`${REGISTRY}/${ask.row.id}/lifecycle/`, { action: ask.action, ...v }); toast.success('Saved'); refresh() }} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 5. NYC endorsement and YORP tracking
// ---------------------------------------------------------------------------------------------------------------------------------

export function NycSection({ scope }: { scope: Scope }) {
  const q = useRegistered(scope)
  const qc = useQueryClient()
  const [edit, setEdit] = useState<RegRow | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const detail = useQuery({ queryKey: ['registry-detail', edit?.id], enabled: !!edit, queryFn: async () => (await apiClient.get(`${REGISTRY}/${edit!.id}/detail/`)).data })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['registry-registered'] }); qc.invalidateQueries({ queryKey: ['registry-stats'] }); qc.invalidateQueries({ queryKey: ['registry-detail', edit?.id] }) }
  const n = detail.data?.nyc
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-primary-100 bg-primary-50/60 p-3 text-xs leading-5 text-primary-950">
        <strong>Three different things.</strong> LYDO local registration (approved here) → LYDO endorsement to NYC (you prepare and send it) → NYC / YORP registration (only NYC can confirm it). Never mark an organization as NYC registered unless NYC confirmed it, and record NYC's reference number and date.
      </div>
      {q.isLoading ? <PageSpinner /> : (
        <Table head={['Organization', 'Local registration no.', 'Endorsement ref.', 'NYC status', 'Actions']} empty={q.data?.length ? undefined : 'No locally registered organization yet.'}>
          {(q.data ?? []).map(r => (
            <tr key={r.id} className="border-b border-ink-50">
              <td className="p-2.5"><Name r={r} /></td><td className="p-2.5 font-mono text-xs">{r.local_reg_number}</td>
              <td className="p-2.5 text-xs">{(r as any).nyc_endorsement_ref || '-'}</td><td className="p-2.5"><span className={NYC_STATUS[r.nyc_status]}>{r.nyc_status_display}</span></td>
              <td className="p-2.5"><button onClick={() => setEdit(r)} className="btn-secondary btn-sm">Update tracking</button></td>
            </tr>
          ))}
        </Table>
      )}
      {edit && n && (
        <AskModal key={edit.id + n.status} title={`NYC endorsement: ${edit.name}`} intro={`Local registration no. ${edit.local_reg_number}. Record only what actually happened.`} confirm="Save tracking"
          fields={[
            { key: 'status', label: 'NYC submission status', type: 'select', options: NYC_OPTIONS.map(([k, l]) => [k, l] as [string, string]), value: n.status },
            { key: 'endorsement_ref', label: 'Endorsement reference number', value: n.endorsement_ref },
            { key: 'endorsed_at', label: 'Date of endorsement', type: 'date', value: n.endorsed_at ?? '' },
            { key: 'reference', label: 'NYC / YORP reference number (only when NYC confirmed)', value: n.reference },
            { key: 'registered_at', label: 'Date of NYC registration (when confirmed)', type: 'date', value: n.registered_at ?? '' },
            { key: 'remarks', label: 'Remarks', type: 'textarea', value: n.remarks },
          ]}
          onClose={() => setEdit(null)} onSubmit={async v => { await apiClient.post(`${REGISTRY}/${edit.id}/nyc/`, v); toast.success('Saved'); refresh() }} />
      )}
      {edit && n && (
        <div className="fixed bottom-4 right-4 z-[85] flex gap-2 rounded-xl bg-white p-2 shadow-xl">
          <label className="btn-secondary btn-sm cursor-pointer">Upload endorsement document<input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return
            const fd = new FormData(); fd.append('file', f)
            try { await apiClient.post(`${REGISTRY}/${edit.id}/nyc-document/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); toast.success('Uploaded'); refresh() } catch (er) { toast.error(errorText(er)) }
          }} /></label>
          {n.has_document && <button onClick={() => setPreview(`/api${REGISTRY}/${edit.id}/nyc-document/`)} className="btn-ghost btn-sm"><Eye size={13} /> View</button>}
        </div>
      )}
      {preview && <DocPreview url={preview} name="NYC endorsement document" onClose={() => setPreview(null)} />}
    </div>
  )
}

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
      <h3 className="font-display font-bold">Locally registered organizations</h3>
      <Table head={['Organization', 'Contact person', 'Contact', 'Nomination']} empty={q.data?.registered.length ? undefined : 'No active registered organization.'}>
        {q.data?.registered.map(o => <tr key={o.id} className="border-b border-ink-50"><td className="p-2.5"><Name r={o} /></td><td className="p-2.5 text-xs">{o.contact_person}</td><td className="p-2.5 text-xs">{o.contact_phone} · {o.contact_email}</td><td className="p-2.5"><button onClick={() => setAdd(o.id)} className="btn-secondary btn-sm"><Plus size={13} /> Record nominee</button></td></tr>)}
      </Table>
      <h3 className="font-display font-bold">Nominations and participation</h3>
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
  const late = (orgs.data ?? []).filter(o => !o.annual_report_done && o.lifecycle === 'active')
  return (
    <div className="space-y-4">
      <h3 className="font-display font-bold">Annual accomplishment report: still missing ({late.length})</h3>
      <Table head={['Organization', 'Registered', 'Report year', 'Status']} empty={late.length ? undefined : 'Every active registered organization has an annual report on file.'}>
        {late.map(o => <tr key={o.id} className="border-b border-ink-50"><td className="p-2.5"><Name r={o} /></td><td className="p-2.5 text-xs">{fmtDate(o.local_reg_date)}</td><td className="p-2.5 text-xs">{o.report_year}</td><td className="p-2.5"><span className="badge-yellow">Incomplete</span></td></tr>)}
      </Table>
      <h3 className="font-display font-bold">Reports and updates submitted</h3>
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
  const tiles: [string, number][] = [['Locally registered', a.registered], ['Youth Organizations (YO)', a.yo], ['Youth-Serving (YSO)', a.yso], ['Active', (a.registered ?? 0) - (a.inactive ?? 0)], ['Inactive / suspended', a.inactive], ['Pending renewal', a.pending_renewal], [`Incomplete ${a.report_year} annual reports`, a.incomplete_reports], ['Endorsed to NYC', q.data?.cards.endorsed], ['NYC / YORP confirmed', q.data?.cards.nyc_registered]]
  const exportCsv = async () => {
    try {
      const r = await apiClient.get(`${REGISTRY}/export/`, { params: { scope }, responseType: 'blob' })
      const url = URL.createObjectURL(r.data); const el = document.createElement('a'); el.href = url; el.download = 'lydo-organizations.csv'; el.click(); URL.revokeObjectURL(url)
    } catch (e) { toast.error(errorText(e)) }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-display text-lg font-bold">Organization database and statistics</h3><button onClick={exportCsv} className="btn-secondary btn-sm"><Download size={14} /> Export CSV</button></div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">{tiles.map(([l, n]) => <div key={l} className="rounded-xl border border-ink-100 bg-white p-3"><p className="font-display text-2xl font-extrabold text-primary-800">{n ?? 0}</p><p className="text-[11px] font-semibold text-ink-600">{l}</p></div>)}</div>
      <div className="grid gap-3 lg:grid-cols-3"><Bars title="By barangay" rows={a.by_barangay ?? []} /><Bars title="By advocacy" rows={a.by_advocacy ?? []} /><Bars title="By Center of Participation" rows={a.by_center ?? []} /></div>
      <p className="text-xs text-ink-500">Counted from the registered records ({scope === 'all' ? 'demonstration records included' : scope === 'actual' ? 'actual applications only' : 'demonstration records only'}). Search and filter the full list under Registered Organizations.</p>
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
      <h3 className="flex items-center gap-2 font-display font-bold"><Award size={16} /> Registration policy and certificate signatory</h3>
      <p className="text-xs text-ink-600">Change these when the local registration policy changes. New approvals and renewals use them; existing registrations keep their dates.</p>
      <div className="grid gap-3 sm:grid-cols-3"><F k="validity_years" label="Registration validity (years)" type="number" /><F k="reminder_days" label="Renewal reminder (days before)" type="number" /><F k="min_members" label="Minimum active members" type="number" /></div>
      <div className="grid gap-3 sm:grid-cols-3"><F k="issuing_office" label="Issuing office" /><F k="signatory_name" label="Authorized signatory (printed name)" /><F k="signatory_title" label="Signatory position" /></div>
      <button onClick={save} className="btn-primary btn-sm">Save policy</button>
    </section>
  )
}

export { StatusBadge, apiPath }
