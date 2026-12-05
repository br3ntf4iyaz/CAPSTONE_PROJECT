import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileText, Loader2, X } from 'lucide-react'
import apiClient from '@/api/client'
import { cn } from '@/utils'

/** Shared by the leader's registration pages and the LYDO registry pages. One vocabulary for statuses, one document viewer. */

export const REGISTRY = '/youth-orgs/registry'

export interface Center { key: string; label: string; description: string }
export interface RegistryConfig {
  centers: Center[]
  kinds: { key: 'yo' | 'yso'; label: string; description: string }[]
  affiliations: { key: string; label: string; endorser: string }[]
  documents: { code: string; name: string; hint: string; is_optional: boolean }[]
  min_members: number
  max_upload_mb: number
  allowed_types: string[]
  validity_years: number
}

export interface RegDoc {
  code: string; name: string; hint: string; is_optional: boolean; has_file: boolean; original_name: string; uploaded_at: string | null
  review_status: 'pending' | 'verified' | 'revision' | 'rejected'; review_status_display: string; review_note: string; file_url: string | null; is_image: boolean
}
export interface RegRow {
  id: number; name: string; reference_number: string; org_kind: 'yo' | 'yso' | ''; org_kind_display: string; classification: string; classification_display: string
  advocacy: string; primary_center: string; primary_center_label: string; members: number; barangay: string; is_demo: boolean
  app_status: string; app_status_display: string; submitted_at: string | null; updated_at: string; lifecycle: string; lifecycle_display: string
  local_reg_number: string; local_reg_date: string | null; valid_until: string | null; days_left: number | null; renewal_state: string
  nyc_status: string; nyc_status_display: string; blockers?: string[]
  applicant?: string; applicant_type?: string; applicant_type_display?: string
}
export interface RegDetail extends RegRow {
  date_established: string | null; address: string; contact_phone: string; contact_email: string; contact_person: string; purpose: string; activities: string
  centers: string[]; center_labels: string[]; admin_notes?: string; certificate_number: string; privacy_consent_at: string | null
  documents: RegDoc[]
  members_list: { id: number; name: string; age: number; gender: string; barangay: string; residency: string; school: string; guardian_consent: boolean }[]
  officers_list: { id: number; name: string; position: string; is_adviser: boolean; age: number | null; barangay: string; contact: string; guardian_consent: boolean }[]
  history: { id: number; kind: string; action: string; from_value: string; to_value: string; note: string; at: string; by: string }[]
  blockers: string[]; approve_blockers?: string[]
  nyc: { status: string; status_display: string; endorsement_ref: string; endorsed_at: string | null; reference: string; registered_at: string | null; remarks: string; has_document: boolean }
  is_owner: boolean; can_edit: boolean; can_edit_details: boolean; min_members: number; endorser: string
}

export function useRegistryConfig() {
  return useQuery({ queryKey: ['registry-config'], queryFn: async () => (await apiClient.get(`${REGISTRY}/config/`)).data as RegistryConfig, staleTime: 600_000 })
}

export const APP_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'badge-gray' },
  submitted: { label: 'Submitted', cls: 'badge-blue' },
  pending_review: { label: 'Pending Review', cls: 'badge-yellow' },
  under_evaluation: { label: 'Under Evaluation', cls: 'badge-blue' },
  returned: { label: 'Returned for Compliance', cls: 'badge-red' },
  resubmitted: { label: 'Resubmitted', cls: 'badge-purple' },
  approved: { label: 'Approved for Local Registration', cls: 'badge-green' },
  rejected: { label: 'Rejected', cls: 'badge-red' },
}
export const DOC_STATUS: Record<string, string> = { pending: 'badge-gray', verified: 'badge-green', revision: 'badge-yellow', rejected: 'badge-red' }
export const LIFE: Record<string, string> = { active: 'badge-green', suspended: 'badge-yellow', deactivated: 'badge-gray', revoked: 'badge-red', inactive: 'badge-gray' }
export const NYC_STATUS: Record<string, string> = {
  not_endorsed: 'badge-gray', for_preparation: 'badge-gray', endorsed: 'badge-blue', submitted: 'badge-blue', evaluation: 'badge-purple',
  registered: 'badge-green', returned: 'badge-yellow', not_approved: 'badge-red',
}
export const NYC_OPTIONS = [
  ['not_endorsed', 'Not Yet Endorsed'], ['for_preparation', 'For Endorsement Preparation'], ['endorsed', 'Endorsed to NYC'], ['submitted', 'Submitted to NYC'],
  ['evaluation', 'Under NYC Evaluation'], ['registered', 'NYC Registered / YORP Verified'], ['returned', 'Returned by NYC'], ['not_approved', 'Not Approved by NYC'],
] as const

export function StatusBadge({ status }: { status: string }) {
  const s = APP_STATUS[status] ?? { label: status, cls: 'badge-gray' }
  return <span className={s.cls}>{s.label}</span>
}

/** Visible on every demonstration record: it must never be mistaken for a real, registered organization. */
export function DemoBadge({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-red-700', className)}
      title="Fictional record for the thesis demonstration">
      Demo only – not an officially registered organization
    </span>
  )
}

export const apiPath = (u: string) => u.replace(/^\/api/, '')

export function fmtDate(d?: string | null) {
  return d ? new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '-'
}

export function errorText(err: any, fallback = 'Something went wrong. Please try again.'): string {
  const d = err?.response?.data
  if (!d) return fallback
  if (typeof d === 'string') return fallback
  if (d.blockers?.length) return `${d.detail ?? ''} ${d.blockers.slice(0, 3).join('; ')}`.trim()
  if (d.detail) return String(d.detail)
  const [k, v] = Object.entries(d)[0] ?? []
  const first = Array.isArray(v) ? v[0] : v
  return typeof first === 'string' ? `${k}: ${first}` : fallback
}

/** Opens a private document for someone who is allowed to see it. The file is fetched with the sign-in token, never from a public link. */
export function DocPreview({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [type, setType] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let revoke = ''
    apiClient.get(apiPath(url), { responseType: 'blob' }).then(r => {
      revoke = URL.createObjectURL(r.data)
      setType(r.data.type || '')
      setBlobUrl(revoke)
    }).catch(() => setFailed(true))
    return () => { if (revoke) URL.revokeObjectURL(revoke) }
  }, [url])
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
          <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-ink-900"><FileText size={16} /> <span className="truncate">{name}</span></p>
          <div className="flex items-center gap-2">
            {blobUrl && <a href={blobUrl} download={name} className="btn-secondary btn-sm"><Download size={14} /> Download</a>}
            <button onClick={onClose} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100" aria-label="Close"><X size={18} /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1 bg-ink-50">
          {failed ? <p className="p-8 text-center text-sm text-red-700">The document could not be opened.</p>
            : !blobUrl ? <div className="flex h-full items-center justify-center text-ink-500"><Loader2 className="animate-spin" /></div>
            : type.startsWith('image/') ? <div className="flex h-full items-center justify-center overflow-auto p-4"><img src={blobUrl} alt={name} className="max-h-full max-w-full object-contain" /></div>
            : <iframe src={blobUrl} title={name} className="h-full w-full" />}
        </div>
      </div>
    </div>
  )
}

/** The certificate is a PDF made on demand for an approved organization; fetched with the token and opened in a new tab. */
export async function openCertificate(orgId: number, print = false) {
  const r = await apiClient.get(`${REGISTRY}/${orgId}/certificate/`, { responseType: 'blob' })
  const url = URL.createObjectURL(r.data)
  const w = window.open(url, '_blank')
  if (print && w) w.addEventListener('load', () => w.print())
}
