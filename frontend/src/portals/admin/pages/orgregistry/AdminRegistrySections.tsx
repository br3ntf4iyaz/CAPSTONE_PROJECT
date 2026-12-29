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
        <KpiCard label="Registered with NYC / YORP" value={c.nyc_registered ?? 0} icon={Send} tone="violet" hint="Only what NYC itself confirmed" />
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
      <p className="text-xs text-ink-600">Change these when the local registration policy changes. New approvals use them.</p>
      <div className="grid gap-3 sm:grid-cols-3"><F k="min_members" label="Minimum active members" type="number" /></div>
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
  for (const k of ['registry-detail', 'registry-registered', 'registry-stats', 'registry-records', 'registry-apps']) qc.invalidateQueries({ queryKey: k === 'registry-detail' ? [k, id] : [k] })
}

export function CertPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const q = useDetail(id)
  const d = q.data
  if (!d) return <PageSpinner />
  return (
    <div className="space-y-3 text-sm">
      <p className="rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">This is the <strong>local</strong> registration with the Lucena City LYDO. It is not NYC / YORP accreditation. The certificate is made from this approved record; no signature or seal is drawn, so sign the printed copy.</p>
      <dl className="grid gap-3 rounded-xl border border-ink-200 bg-white p-4 sm:grid-cols-2">
        {([['Registration no.', d.local_reg_number], ['Certificate ID', d.certificate_number], ['Registered on', fmtDate(d.local_reg_date)]] as [string, string][]).map(([k, v]) => <div key={k}><dt className="text-[11px] font-bold uppercase text-ink-500">{k}</dt><dd className="font-semibold text-ink-900">{v || '-'}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => openCertificate(id).catch(e => toast.error(errorText(e)))} className="btn-primary btn-sm"><Download size={14} /> View / download PDF</button>
        <button onClick={() => openCertificate(id, true).catch(e => toast.error(errorText(e)))} className="btn-secondary btn-sm"><Printer size={14} /> Print</button>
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
  useEffect(() => { if (d && !f) setF({ status: d.nyc.status, reference: d.nyc.reference, registered_at: d.nyc.registered_at ?? '' }) }, [d, f])
  if (!d || !f) return <PageSpinner />
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  const save = async () => { try { await apiClient.post(`${REGISTRY}/${id}/nyc/`, f); toast.success('Saved'); refreshAll(qc, id) } catch (e) { toast.error(errorText(e)) } }
  return (
    <div className="space-y-4 text-sm">
      <p className="rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">Registration with the National Youth Commission (NYC / YORP) is done with NYC itself, outside LYDOP. Record it here only when NYC confirmed it, with the reference number NYC gave.</p>
      <div className="grid gap-3 rounded-xl border border-ink-200 bg-white p-4 sm:grid-cols-2">
        <label className="text-xs font-semibold sm:col-span-2">NYC registration
          <select className="input mt-1 w-full font-normal" value={f.status} onChange={e => set('status', e.target.value)}>{NYC_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        {f.status === 'registered' && (
          <>
            <label className="text-xs font-semibold">NYC / YORP reference no.<input className="input mt-1 w-full font-normal" value={f.reference} onChange={e => set('reference', e.target.value)} /></label>
            <label className="text-xs font-semibold">Date NYC confirmed it<input type="date" className="input mt-1 w-full font-normal" value={f.registered_at} onChange={e => set('registered_at', e.target.value)} /></label>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button onClick={save} className="btn-primary btn-sm">Save</button>
          <label className="btn-secondary btn-sm cursor-pointer">Upload NYC document<input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
            const fd = new FormData(); fd.append('file', file)
            try { await apiClient.post(`${REGISTRY}/${id}/nyc-document/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); toast.success('Uploaded'); refreshAll(qc, id) } catch (er) { toast.error(errorText(er)) }
          }} /></label>
          {d.nyc.has_document && <button onClick={() => setPreview(true)} className="btn-ghost btn-sm"><Eye size={13} /> View document</button>}
        </div>
      </div>
      {preview && <DocPreview url={`/api${REGISTRY}/${id}/nyc-document/`} name="NYC document" onClose={() => setPreview(false)} />}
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
