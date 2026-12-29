import { useState } from 'react'
import toast from 'react-hot-toast'
import { Download, Paperclip, Trash2, Upload } from 'lucide-react'
import { submissionsApi, type Submission, type SubmissionAttachment } from '@/api/submissions'
import { openPrivateFile } from '@/components/ui/SecureImage'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { cn, formatDate, formatDateTime } from '@/utils'

export const PPA_CATEGORIES = [
  { value: 'social_inclusion', label: 'Social Inclusion and Equity' },
  { value: 'health', label: 'Health' },
  { value: 'active_citizenship', label: 'Active Citizenship' },
  { value: 'peace_building', label: 'Peace Building and Security' },
  { value: 'education', label: 'Education' },
  { value: 'environment', label: 'Environment' },
  { value: 'governance', label: 'Governance' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'global_mobility', label: 'Global Mobility' },
  { value: 'economic', label: 'Economic Environment' },
]

// The same words and colours wherever a state is shown; the values are the database's.
export const PROPOSAL_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-gray-100 text-gray-700' },
  pending: { label: 'Pending Review', cls: 'bg-amber-100 text-amber-800' },
  revision_requested: { label: 'Revision Requested', cls: 'bg-orange-100 text-orange-800' },
  resubmitted: { label: 'Resubmitted', cls: 'bg-sky-100 text-sky-800' },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-ink-200 text-ink-700' },
}

export const IMPLEMENTATION_STATUS: Record<string, { label: string; cls: string }> = {
  not_started: { label: 'Not Started', cls: 'bg-gray-100 text-gray-700' },
  ongoing: { label: 'Ongoing', cls: 'bg-blue-100 text-blue-800' },
  completion_submitted: { label: 'Completion Submitted', cls: 'bg-purple-100 text-purple-800' },
  awaiting_verification: { label: 'Awaiting Verification', cls: 'bg-indigo-100 text-indigo-800' },
  revision_requested: { label: 'Revision Requested', cls: 'bg-orange-100 text-orange-800' },
  completed: { label: 'Completed', cls: 'bg-emerald-600 text-white' },
}

const pill = 'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold'

export function ProposalBadge({ status }: { status: string }) {
  const s = PROPOSAL_STATUS[status] ?? { label: status, cls: 'bg-gray-100 text-gray-700' }
  return <span className={cn(pill, s.cls)}>{s.label}</span>
}

export function ImplementationBadge({ status }: { status?: string }) {
  if (!status) return null
  const s = IMPLEMENTATION_STATUS[status] ?? { label: status, cls: 'bg-gray-100 text-gray-700' }
  return <span className={cn(pill, s.cls)}>{s.label}</span>
}

export const peso = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === '' ? '—' : `₱${Number(value).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`

export const schedule = (s: { start_date?: string | null; end_date?: string | null }) =>
  s.start_date ? `${formatDate(s.start_date)}${s.end_date && s.end_date !== s.start_date ? ` – ${formatDate(s.end_date)}` : ''}` : '—'

export const submitterName = (s: Submission) =>
  s.organization_name || (s.barangay ? `SK ${s.barangay}` : s.submitter_type === 'sk' ? 'SK' : 'Youth Organization')

/** The first error the server sent, in words. */
export function problem(err: any, fallback = 'Something went wrong. Please try again.'): string {
  const data = err?.response?.data
  if (typeof data?.detail === 'string') return data.detail
  if (data && typeof data === 'object') {
    const first = Object.entries(data)[0]
    if (first) return `${String(first[0]).replace(/_/g, ' ')}: ${Array.isArray(first[1]) ? first[1][0] : first[1]}`
  }
  return fallback
}

export const BENEFICIARIES = ['All youth (15 to 30)', 'In-school youth', 'Out-of-school youth', 'Working youth', 'Youth with disabilities',
  'Indigenous youth', 'Young women', 'LGBT+ youth', 'Families and the community']
export const VENUES = ['Barangay Hall', 'Covered court or gymnasium', 'School', 'Multi-purpose hall', 'Plaza or park', 'Online']
export const RESPONSIBLE = {
  sk: ['SK Chairperson', 'SK Council', 'SK Secretary', 'SK Treasurer', 'SK committee'],
  youth_org: ['Organization President', 'Organization officers', 'Organization committee', 'The whole organization'],
}

/** A list to pick from, with "Other" for what is not on it. The saved value is always the words themselves. */
export function ChoiceOrOther({ id, value, onChange, options, placeholder }: {
  id: string; value: string; onChange: (v: string) => void; options: string[]; placeholder?: string
}) {
  const [other, setOther] = useState(false)
  const typed = other || (value !== '' && !options.includes(value))
  return (
    <div className="space-y-2">
      <select id={id} className="input" value={typed ? '__other' : value}
        onChange={e => { const v = e.target.value; setOther(v === '__other'); onChange(v === '__other' ? '' : v) }}>
        <option value="">Select…</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
        <option value="__other">Other (type it)</option>
      </select>
      {typed && <input aria-label="Other, type it" className="input" maxLength={200} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />}
    </div>
  )
}

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{k}</dt>
          <dd className="mt-0.5 whitespace-pre-line text-sm text-ink-900 [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Files of a PPA. `kinds` limits what is listed; `upload` adds one of those kinds. */
export function Files({ sub, kinds, upload, onChange, empty = 'No files attached.' }: {
  sub: Submission
  kinds: SubmissionAttachment['kind'][]
  upload?: { kind: SubmissionAttachment['kind']; label: string; accept: string }[]
  onChange: () => void
  empty?: string
}) {
  const [busy, setBusy] = useState(false)
  const files = (sub.attachments ?? []).filter(a => kinds.includes(a.kind))

  async function add(kind: SubmissionAttachment['kind'], list: FileList | null) {
    if (!list?.length) return
    setBusy(true)
    try {
      for (const file of Array.from(list)) {
        const fd = new FormData()
        fd.append('kind', kind)
        fd.append('file', file)
        fd.append('label', file.name.slice(0, 200))
        await submissionsApi.addAttachment(sub.id, fd)
      }
      toast.success('File added')
    } catch (err) {
      toast.error(problem(err, 'The file could not be added.'))
    } finally {
      setBusy(false)
      onChange()
    }
  }

  async function remove(a: SubmissionAttachment) {
    try {
      await submissionsApi.deleteAttachment(sub.id, a.id)
    } catch (err) {
      toast.error(problem(err, 'The file could not be removed.'))
    }
    onChange()
  }

  return (
    <div className="space-y-2">
      {files.length === 0 && <p className="text-sm text-ink-500">{empty}</p>}
      <ul className="space-y-1.5">
        {files.map(a => (
          <li key={a.id} className="flex items-center gap-2 rounded-xl border border-ink-100 bg-white px-3 py-2">
            <Paperclip size={14} className="shrink-0 text-ink-400" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-ink-800">{a.label || a.kind}</span>
              <span className="block text-[11px] text-ink-500">{a.kind_display ?? a.kind} · {formatDateTime(a.uploaded_at)}</span>
            </span>
            {a.is_private ? (
              <button type="button" aria-label={`Open ${a.label}`} onClick={() => openPrivateFile(a.file_url).catch(() => toast.error('Could not open the file.'))} className="rounded-lg p-2 text-primary-700 hover:bg-primary-50"><Download size={15} /></button>
            ) : (
              <a aria-label={`Open ${a.label}`} href={a.file_url} target="_blank" rel="noopener noreferrer" className="rounded-lg p-2 text-primary-700 hover:bg-primary-50"><Download size={15} /></a>
            )}
            {upload?.some(u => u.kind === a.kind) && (
              <button type="button" aria-label={`Remove ${a.label}`} onClick={() => remove(a)} className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={15} /></button>
            )}
          </li>
        ))}
      </ul>
      {upload && (
        <div className="flex flex-wrap gap-2">
          {upload.map(u => (
            <label key={u.kind} className={cn('btn-secondary btn-sm cursor-pointer', busy && 'pointer-events-none opacity-60')}>
              <Upload size={14} /> {u.label}
              <input type="file" multiple accept={u.accept} className="sr-only" onChange={e => { add(u.kind, e.target.files); e.target.value = '' }} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

const LOG_LABEL: Record<string, string> = {
  submitted: 'Submitted', resubmitted: 'Resubmitted', received: 'Received by LYDO', revision_requested: 'Revision requested',
  approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', progress_updated: 'Progress updated', in_progress_marked: 'Marked in progress',
  completion_submitted: 'Accomplishment report submitted', acknowledged: 'Report received', completion_revision_requested: 'Report revision requested',
  completed: 'Verified and completed',
}

export function History({ sub }: { sub: Submission }) {
  const logs = [...(sub.review_logs ?? [])].reverse()
  if (!logs.length) return <p className="text-sm text-ink-500">Nothing has happened yet.</p>
  return (
    <ol className="space-y-3 border-l-2 border-ink-100 pl-4">
      {logs.map(l => (
        <li key={l.id} className="relative">
          <span aria-hidden className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-primary-600 ring-4 ring-white" />
          <p className="text-sm font-semibold text-ink-900">{LOG_LABEL[l.action] ?? l.action_display}</p>
          <p className="text-[11px] text-ink-500">{formatDateTime(l.created_at)}{l.actor_name ? ` · ${l.actor_name}` : ''}</p>
          {l.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-ink-700 [overflow-wrap:anywhere]">{l.notes}</p>}
        </li>
      ))}
    </ol>
  )
}

/** What a report of an activity (done without an approved proposal) says happened, with its photographs and attendance. */
export function ActivityDone({ sub, withFiles = true }: { sub: Submission; withFiles?: boolean }) {
  const files = (sub.attachments ?? []).filter(a => ['completion_photo', 'attendance', 'completion_document'].includes(a.kind))
  return (
    <div className="card space-y-4 p-5">
      <h3 className="text-sm font-semibold text-ink-700">What was accomplished</h3>
      <Facts items={[
        ['Date conducted', schedule({ start_date: sub.actual_start_date, end_date: sub.actual_end_date })], ['Venue', sub.location],
        ['Participants', `${sub.actual_participants ?? 0} (male ${sub.male_participants ?? 0}, female ${sub.female_participants ?? 0}, LGBT+ ${sub.lgbtq_participants ?? 0}, prefer not to say ${sub.prefer_not_say_participants ?? 0})`],
        ['Budget allotted', peso(sub.estimated_budget)], ['Actual disbursement', peso(sub.actual_disbursement)],
        ['Actual activities conducted', sub.actual_activities], ['Who benefited', sub.actual_beneficiaries], ['Results and accomplishments', sub.outcomes_narrative],
        ['Performance indicator', sub.performance_indicator], ['Note to LYDO', sub.submitter_note],
      ]} />
      {withFiles && files.length > 0 && <Files sub={sub} kinds={['completion_photo', 'attendance', 'completion_document']} onChange={() => {}} />}
    </div>
  )
}

/** A delete button that asks first. Shown only where the server says this person may delete. */
export function DeleteRecord({ sub, onDone, className, label = 'Delete', admin }: { sub: Submission; onDone: () => void; className?: string; label?: string; admin?: boolean }) {
  const [busy, setBusy] = useState(false)
  if (!sub.can_delete) return null
  async function remove(e: React.MouseEvent) {
    e.stopPropagation()
    const ok = await confirmDialog({
      title: `Delete "${sub.title.slice(0, 60)}"?`,
      description: `This removes it for good, with its files.${admin && sub.registry_program ? ' The program it created in the Programs registry is removed too.' : ''}${admin ? ' The submitter will be told.' : ''}`,
      confirmLabel: 'Delete', tone: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await submissionsApi.remove(sub.id)
      toast.success('Deleted.')
      onDone()
    } catch (err) {
      toast.error(problem(err, 'It could not be deleted.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={remove} disabled={busy} aria-label={`Delete ${sub.title}`}
      className={cn('btn-sm inline-flex items-center gap-1.5 text-red-600 hover:bg-red-50', className)}>
      <Trash2 size={14} /> {label}
    </button>
  )
}

