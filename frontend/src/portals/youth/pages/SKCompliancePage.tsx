import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckSquare, ChevronDown, Eye, History, RotateCcw, ShieldAlert, Square, Undo2, Upload, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { StatusChip, fmtDate, type ComplianceStatus } from '@/components/ComplianceStatus'
import ComplianceDial from '@/components/ComplianceDial'
import { apiMessage, downloadWithLogin } from '../lms'
import { RequirementActions, SubmitDocumentModal, useMyChecklist, type MyRequirement } from '../components/RequirementSubmit'
import RepresentativeBanner from '../components/RepresentativeBanner'
import FrequencyGroups from '../components/FrequencyGroups'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface Rec {
  id: number; status: ComplianceStatus; status_label: string; title: string; description: string; submitted_at: string | null
  submitted_by: string; review_remarks?: string; reviewed_at?: string | null; is_none_declaration: boolean; has_file: boolean
  filename: string; via_existing_requirement: boolean; published_at: string | null; total_amount: string | null
}
interface Slot {
  label: string; quarter: number | null; month: number | null; deadline: string | null
  status: ComplianceStatus; status_label: string; late: boolean; current: Rec | null; history: Rec[]
}
interface Detail {
  barangay: { id: number; name: string }; category: string; year: number; label: string; slots: Slot[]
  requirement?: { id: number; status: string; due_date: string | null; has_file: boolean; submitted_at: string | null } | null
  manage_url?: string; manage_ppa_url?: string; ppa_budget_total?: string
  ppas?: { id: number; title: string; abyip_reference_code: string; status: string; estimated_budget: string | null; period_of_implementation: string }[]
}
interface Overview {
  year: number; years: number[]; percent: number
  summary: { total: number; completed: number; pending: number; overdue: number; for_verification: number; returned: number; verified: number; published: number }
  me: { role: 'admin' | 'sk'; barangay: { id: number; name: string } | null; can_submit: boolean; needs_verification: boolean }
  categories: { key: string; short: string; label: string; kind: 'single' | 'quarterly' | 'monthly'; description: string; other?: boolean }[]
  rows?: { cells: Record<string, { periods: Period[] }> }[]
}

interface Period { quarter: number | null; month: number | null; status: ComplianceStatus; workflow: string | null }

type Mark = 'todo' | 'overdue' | 'draft' | 'returned' | 'sent' | 'verified'
const MARK: Record<Mark, { Icon: React.ElementType; box: string; word: string }> = {
  todo: { Icon: Square, box: 'text-gray-400', word: 'Not yet submitted' },
  overdue: { Icon: AlertTriangle, box: 'text-red-600', word: 'Overdue' },
  draft: { Icon: Square, box: 'text-yellow-600', word: 'Draft saved, not sent yet' },
  returned: { Icon: RotateCcw, box: 'text-orange-600', word: 'Returned: correct it and send again' },
  sent: { Icon: CheckSquare, box: 'text-sky-600', word: 'Submitted, waiting for LYDO' },
  verified: { Icon: CheckSquare, box: 'text-emerald-600', word: 'Verified by LYDO' },
}
const SENT = ['submitted', 'under_verification', 'verified', 'published']
const DONE = ['verified', 'published']

/** Where one requirement stands, from the same records as the rest of the page. A monthly or quarterly one is ticked when every
 *  month or quarter that has already ended was sent. */
function markOf(periods: Period[], kind: 'single' | 'quarterly' | 'monthly', year: number, draft: boolean): { mark: Mark; text: string } {
  const is = (p: Period, list: string[]) => list.includes(p.workflow ?? p.status)
  if (kind === 'single') {
    const p = periods[0]
    const mark: Mark = !p ? 'todo' : is(p, DONE) ? 'verified' : is(p, SENT) ? 'sent' : is(p, ['returned']) ? 'returned'
      : draft || p.status === 'draft' ? 'draft' : p.status === 'overdue' ? 'overdue' : 'todo'
    return { mark, text: MARK[mark].word }
  }
  const unit = kind === 'monthly' ? 'month' : 'quarter'
  const today = new Date()
  const ended = periods.filter(p => new Date(year, p.month ?? (p.quarter ?? 0) * 3, 1) <= today)
  const missing = ended.filter(p => !is(p, SENT)).length
  const sent = periods.filter(p => is(p, SENT)).length
  const count = `${sent} of ${periods.length} ${unit}s sent`
  if (periods.some(p => is(p, ['returned']))) return { mark: 'returned', text: `${MARK.returned.word} · ${count}` }
  if (missing) return { mark: ended.some(p => p.status === 'overdue') ? 'overdue' : 'todo', text: `${missing} ${unit}${missing === 1 ? '' : 's'} to send now · ${count}` }
  if (!sent) return { mark: 'todo', text: `No ${unit} has ended yet · ${count}` }
  const verified = periods.every(p => is(p, DONE))
  return { mark: verified ? 'verified' : 'sent', text: `${verified ? 'All verified' : 'Up to date'} · ${count}` }
}

/** One line of the checklist. It opens to show what to submit and what was sent. */
function ChecklistRow({ title, mark, text, open, onToggle, action, children }: {
  title: string; mark: Mark; text: string; open: boolean; onToggle: () => void; action?: React.ReactNode; children: React.ReactNode
}) {
  const m = MARK[mark]
  return (
    <section className={cn('overflow-hidden rounded-2xl border bg-white', open ? 'border-primary-300' : 'border-gray-200')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 basis-60 items-center gap-3 text-left">
          <m.Icon size={22} aria-hidden className={cn('shrink-0', m.box)} />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-gray-900">{title}</span>
            <span className={cn('block text-xs font-medium', mark === 'todo' ? 'text-gray-500' : m.box)}>{text}</span>
          </span>
        </button>
        <div className="ml-auto flex items-center gap-2">
          {action}
          <button type="button" onClick={onToggle} aria-label={`${open ? 'Hide' : 'Show'} details of ${title}`} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
            <ChevronDown size={18} className={cn('transition-transform', open && 'rotate-180')} />
          </button>
        </div>
      </div>
      {open && <div className="border-t border-gray-100">{children}</div>}
    </section>
  )
}

const peso = (v: string | null | undefined) => (v ? `₱${Number(v).toLocaleString('en-PH', { minimumFractionDigits: 2 })}` : null)

export default function SKCompliancePage() {
  const [year, setYear] = useState<number | null>(null)
  const q = useQuery({
    queryKey: ['sk-compliance-overview', year],
    queryFn: () => apiClient.get('/compliance/sk/overview/', { params: year ? { year } : {} }).then(r => r.data as Overview),
    retry: false,
    refetchInterval: 30_000,   // LYDO's review shows up without reloading
  })
  const mine = useMyChecklist()

  if (q.isLoading) return <PageSpinner />
  if (q.isError || !q.data) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <ShieldAlert className="mx-auto mb-3 text-gray-300" size={40} />
        <p className="font-display text-lg font-bold text-gray-900">SK Compliance Monitoring System</p>
        <p className="mt-2 text-sm text-gray-600">{apiMessage(q.error, 'This page is for SK officials whose profile has a barangay with an SK council.')}</p>
      </div>
    )
  }
  const o = q.data
  const cells = o.rows?.[0]?.cells ?? {}
  const list = o.categories.filter(c => cells[c.key]?.periods.length).map(c => ({
    ...c, ...markOf(cells[c.key].periods, c.kind, o.year, mine.data?.requirements.find(r => r.type === c.key)?.status === 'draft'),
  }))
  const count = (...marks: Mark[]) => list.filter(c => marks.includes(c.mark)).length
  const submitted = count('sent', 'verified')

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 p-7 text-white shadow-lg sm:p-9">
        <div className="ph-stripe absolute inset-x-0 top-0 h-1" aria-hidden />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-16 h-64 w-64 rounded-full bg-accent-400/20 blur-2xl" />
        <div className="absolute right-6 top-6 hidden sm:block"><ComplianceDial percent={o.percent} size={108} /></div>
        <h1 className="font-display text-3xl font-extrabold leading-tight">{o.me.barangay?.name ?? 'Your barangay'}</h1>
        <p className="mt-2 max-w-2xl text-sm text-primary-100">
          Upload your SK documents and follow their deadlines. Only the CBYDP, ABYIP and Annual Budget are checked by LYDO. The others count as soon as you upload them. The CBYDP, ABYIP, Annual Budget, RCB and MIL can also be published on the{' '}
          <Link to="/fpdpb" className="font-semibold underline">FPDPB</Link>.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <select aria-label="Reporting year" className="rounded-xl border-0 bg-white/95 px-3 py-2 text-sm font-semibold text-gray-900" value={o.year} onChange={e => setYear(Number(e.target.value))}>
            {o.years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <span className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">{o.percent}% complete</span>

        </div>
      </header>

      <RepresentativeBanner />

      {o.me.needs_verification && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>You can see your barangay's records, but you must <Link to="/verify-identity" className="font-semibold underline">verify your identity</Link> before you can submit RCB and MIL documents.</p>
        </div>
      )}

      <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-gray-900">Requirements checklist {o.year}</h2>
          <p className="text-sm font-bold text-primary-700">{submitted} of {list.length} submitted</p>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-label="Requirements submitted" aria-valuenow={submitted} aria-valuemin={0} aria-valuemax={list.length}>
          <div className="h-full rounded-full bg-gradient-to-r from-primary-600 to-emerald-500 transition-all duration-700" style={{ width: `${list.length ? (submitted / list.length) * 100 : 0}%` }} />
        </div>
        <p className="mt-2 text-xs text-ink-600">
          A box turns green when the document counts ({count('verified')} so far). The CBYDP, ABYIP and Annual Budget stay blue while LYDO checks them.
          {count('returned') > 0 && <strong className="text-orange-700"> {count('returned')} returned.</strong>}
          {count('overdue') > 0 && <strong className="text-red-700"> {count('overdue')} overdue.</strong>}
        </p>
      </div>

      <FrequencyGroups items={list} keyOf={c => c.key} list="space-y-2">
        {c => c.other
          ? <OtherCategory cat={c} mark={c.mark} text={c.text} />
          : <Category cat={c} mark={c.mark} text={c.text} year={o.year} barangayId={o.me.barangay?.id ?? 0} canSubmit={o.me.can_submit} />}
      </FrequencyGroups>
    </div>
  )
}

/** CBYDP, ABYIP and the Annual Budget: the upload button (and the draft, if one is saved). What was sent is listed below it, with its
 *  own download and withdraw buttons. */
function SingleUpload({ code, year }: { code: string; year: number }) {
  const [submitting, setSubmitting] = useState<MyRequirement | null>(null)
  const mine = useMyChecklist()
  const item = mine.data?.requirements.find(r => r.type === code)
  const thisYear = new Date().getFullYear()
  if (!item) return null
  return (
    <div className="mb-4 space-y-2.5 rounded-xl border border-primary-100 bg-primary-50/50 p-3.5">
      {year !== thisYear ? <p className="text-sm text-gray-600">You are looking at {year}. To upload, switch the year at the top to {thisYear}.</p> : (
        <>
          {item.instructions && item.status !== 'verified' && <p className="text-xs text-primary-900"><strong>What to submit:</strong> {item.instructions}</p>}
          {item.status === 'draft' && <p className="text-xs font-semibold text-yellow-800">You saved a draft. It is not sent to LYDO yet.</p>}
          {item.status === 'returned' && <p className="text-xs font-semibold text-amber-900">LYDO returned it. Read the remarks below, then send the corrected file.</p>}
          {item.status === 'submitted' && <p className="text-xs text-gray-600">Sent. It is waiting for LYDO.</p>}
          {item.status === 'verified' && <p className="text-xs text-gray-600">This requirement is complete.</p>}
          <RequirementActions item={item} onSubmit={setSubmitting} only="upload" />
        </>
      )}
      {submitting && <SubmitDocumentModal item={submitting} onClose={() => setSubmitting(null)} />}
    </div>
  )
}

/** Annex H, Policies, Minutes, KK Assembly, Linggo ng Kabataan: one document each, accepted as soon as it is uploaded. */
function OtherCategory({ cat, mark, text }: { cat: Overview['categories'][number]; mark: Mark; text: string }) {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState<MyRequirement | null>(null)
  const mine = useMyChecklist()
  const item = mine.data?.requirements.find(r => r.type === cat.key)
  return (
    <>
      <ChecklistRow title={cat.label} mark={mark} text={text} open={open} onToggle={() => setOpen(o => !o)}
        action={!open && item?.can_submit && <button type="button" className="btn-primary btn-sm" onClick={() => setSubmitting(item)}><Upload size={13} /> {item.status === 'returned' ? 'Submit again' : item.status === 'draft' ? 'Edit draft' : 'Submit'}</button>}>
        <div className="space-y-3 p-4">
          <p className="text-xs leading-relaxed text-gray-500">{cat.description}</p>
          {mine.isLoading ? <PageSpinner /> : !item ? <p className="text-sm text-gray-500">This requirement does not apply to your barangay.</p> : (
            <>
              <p className="text-xs text-gray-500">{item.due_date ? `Deadline ${fmtDate(item.due_date)}` : 'No deadline has been set yet'}</p>
              {(item.period_year || item.submitted_at) && <p className="text-xs text-gray-600">{[item.period_year ? `For ${item.period_year}${item.period_label ? `, ${item.period_label}` : ''}` : '', item.submitted_at ? `Submitted ${fmtDate(item.submitted_at)}` : ''].filter(Boolean).join(' · ')}</p>}
              {item.instructions && item.status !== 'verified' && <p className="rounded-lg bg-primary-50/70 px-3 py-2 text-xs text-primary-900"><strong>What to submit:</strong> {item.instructions}</p>}
              {item.status === 'verified' && item.remarks && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900"><strong>LYDO:</strong> {item.remarks}</p>}
              {item.sk_remarks && item.status !== 'not_submitted' && <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600"><strong>Your remarks:</strong> {item.sk_remarks}</p>}
              {item.status === 'returned' && item.remarks && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"><strong>LYDO asked you to correct:</strong> {item.remarks}</p>}
              {item.status === 'verified' && <p className="text-xs text-gray-500">Accepted. This requirement is complete. You can upload a new file to replace it.</p>}
              <RequirementActions item={item} onSubmit={setSubmitting} />
            </>
          )}
        </div>
      </ChecklistRow>
      {submitting && <SubmitDocumentModal item={submitting} onClose={() => setSubmitting(null)} />}
    </>
  )
}

function Category({ cat, mark, text, year, barangayId, canSubmit }: { cat: Overview['categories'][number]; mark: Mark; text: string; year: number; barangayId: number; canSubmit: boolean }) {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState<MyRequirement | null>(null)
  const mine = useMyChecklist()
  const item = mine.data?.requirements.find(r => r.type === cat.key)
  const [modal, setModal] = useState<Slot | null>(null)
  const [history, setHistory] = useState<number | null>(null)
  const qc = useQueryClient()
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sk-compliance-slots'] }); qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] }); qc.invalidateQueries({ queryKey: ['sk-requirements-mine'] }) }
  // take back a submission that LYDO has not verified yet
  const withdraw = useMutation({
    mutationFn: (id: number) => apiClient.post(`/compliance/sk/records/${id}/withdraw/`).then(r => r.data as { back_to_draft: boolean }),
    onSuccess: d => {
      toast.success(d.back_to_draft ? 'Withdrawn. Your file is saved as a draft: you can change it, send it again or delete it.' : 'Withdrawn and deleted. You can submit it again.')
      refresh()
    },
    onError: e => toast.error(apiMessage(e)),
  })
  const q = useQuery({
    queryKey: ['sk-compliance-slots', cat.key, year, barangayId],
    queryFn: () => apiClient.get('/compliance/sk/slots/', { params: { category: cat.key, year } }).then(r => r.data as Detail),
    enabled: open,
  })
  const d = q.data

  return (
    <>
      <ChecklistRow title={cat.label} mark={mark} text={text} open={open} onToggle={() => setOpen(o => !o)}
        action={!open && (cat.kind === 'single'
          ? item?.can_submit && year === new Date().getFullYear() && <button type="button" className="btn-primary btn-sm" onClick={() => setSubmitting(item)}><Upload size={13} /> {item.status === 'returned' ? 'Submit again' : item.status === 'draft' ? 'Edit draft' : 'Submit'}</button>
          : canSubmit && (mark === 'todo' || mark === 'overdue' || mark === 'returned') && <button type="button" className="btn-primary btn-sm" onClick={() => setOpen(true)}><Upload size={13} /> Submit</button>)}>
        <div className="p-4">
          <p className="mb-3 text-xs leading-relaxed text-gray-500">{cat.description}</p>
          {q.isLoading ? <PageSpinner /> : q.isError || !d ? <p className="text-sm text-red-600">Could not load this section.</p> : (
            <>
              {cat.kind === 'single' && <SingleUpload code={cat.key} year={year} />}

              <ul className="divide-y divide-gray-100">
                {d.slots.map((s, i) => {
                  const key = `${cat.key}-${i}`
                  const rec = s.current
                  const canAct = cat.kind !== 'single' && canSubmit && (!rec || rec.status === 'returned')
                  return (
                    <li key={key} className="py-3.5">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-gray-900">{s.label}</p>
                            <StatusChip status={s.status} />
                            {s.late && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">Submitted late</span>}
                            {rec?.is_none_declaration && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">NONE FOR THE PERIOD</span>}
                          </div>
                          <p className="mt-0.5 text-xs text-gray-500">
                            {s.deadline ? <>Deadline: <strong className="text-gray-700">{fmtDate(s.deadline)}</strong></> : 'No deadline set'}
                            {rec?.submitted_at && <> · Submitted {fmtDate(rec.submitted_at)}</>}
                            {rec?.status === 'verified' || rec?.status === 'published' ? <> · Verified {fmtDate(rec.reviewed_at)}</> : null}
                          </p>
                          {rec?.review_remarks && ['returned', 'submitted', 'under_verification'].includes(rec.status) && (
                            <p className="mt-1.5 rounded-lg bg-orange-50 px-3 py-2 text-xs text-orange-900"><strong>{rec.status === 'returned' ? 'LYDO remarks' : 'Message from LYDO'}:</strong> {rec.review_remarks}</p>
                          )}
                          {cat.key === 'annual_budget' && rec?.total_amount && <p className="mt-1 text-xs text-gray-600">Total approved budget: {peso(rec.total_amount)}</p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {rec?.has_file && (
                            <button type="button" className="btn-secondary btn-sm"
                              onClick={() => downloadWithLogin(`/compliance/sk/records/${rec.id}/file/`, rec.filename).catch(err => toast.error(apiMessage(err)))}>
                              <Eye size={13} /> Download
                            </button>
                          )}
                          {canAct && (
                            <button type="button" className="btn-primary btn-sm" onClick={() => setModal(s)}>
                              <Upload size={13} /> {rec?.status === 'returned' ? 'Submit again' : 'Submit'}
                            </button>
                          )}
                          {rec && (rec.status === 'submitted' || rec.status === 'under_verification') && (
                            <button type="button" disabled={withdraw.isPending}
                              onClick={async () => { if (await confirmDialog({ title: `Withdraw ${s.label}?`, description: 'LYDO will no longer review it. ' + (cat.kind === 'single' ? 'Your file goes back to a draft, which you can change, send again or delete.' : 'The document you sent is deleted and you can submit it again.'), confirmLabel: 'Withdraw', tone: 'danger' })) withdraw.mutate(rec.id) }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-50 disabled:opacity-50">
                              <Undo2 size={13} /> Withdraw
                            </button>
                          )}
                          {s.history.length > 1 && (
                            <button type="button" className="btn-secondary btn-sm" onClick={() => setHistory(history === i ? null : i)}><History size={13} /> History ({s.history.length})</button>
                          )}
                        </div>
                      </div>
                      {history === i && (
                        <ul className="mt-2 space-y-1 rounded-xl bg-gray-50 p-3 text-xs">
                          {s.history.map(h => (
                            <li key={h.id} className="flex flex-wrap items-center gap-2">
                              <StatusChip status={h.status} /> <span>{fmtDate(h.submitted_at)}</span>
                              {h.is_none_declaration && <span className="font-semibold">NONE FOR THE PERIOD</span>}
                              {h.review_remarks && <span className="text-gray-600">({h.review_remarks})</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>

              {d.ppas && (
                <div className="mt-5 rounded-xl border border-gray-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-4 py-2.5">
                    <p className="text-sm font-semibold text-gray-900">Programs, Projects and Activities (PPAs) from your submissions</p>
                    {d.manage_ppa_url && <Link to={d.manage_ppa_url} className="text-xs font-semibold text-primary-700 hover:underline">Open PPAs &amp; Reports</Link>}
                  </div>
                  {d.ppas.length === 0 ? <p className="px-4 py-3 text-sm text-gray-500">No PPAs submitted yet.</p> : (
                    <>
                      <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="px-4 py-2">PPA</th><th>ABYIP code</th><th>Status</th><th className="pr-4 text-right">Budget</th></tr></thead>
                        <tbody>{d.ppas.map(p => (
                          <tr key={p.id} className="border-t border-gray-100"><td className="px-4 py-2 font-medium text-gray-900">{p.title}</td><td>{p.abyip_reference_code || '—'}</td><td className="capitalize">{p.status.replace('_', ' ')}</td><td className="pr-4 text-right">{peso(p.estimated_budget) ?? '—'}</td></tr>
                        ))}</tbody></table>
                      <p className="border-t border-gray-100 px-4 py-2 text-right text-xs text-gray-600">Total PPA budget: <strong>{peso(d.ppa_budget_total)}</strong></p>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </ChecklistRow>

      {submitting && <SubmitDocumentModal item={submitting} onClose={() => setSubmitting(null)} />}
      {modal && d && <SubmitModal cat={cat} slot={modal} year={year} onClose={() => setModal(null)} />}
    </>
  )
}

function SubmitModal({ cat, slot, year, onClose }: { cat: Overview['categories'][number]; slot: Slot; year: number; onClose: () => void }) {
  const qc = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [none, setNone] = useState(false)
  const [description, setDescription] = useState('')
  const m = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append('category', cat.key); fd.append('year', String(year))
      if (slot.quarter) fd.append('quarter', String(slot.quarter))
      if (slot.month) fd.append('month', String(slot.month))
      if (description.trim()) fd.append('description', description.trim())
      if (none) fd.append('none_declaration', 'true')
      else {
        const f = file.current?.files?.[0]
        if (!f) throw new Error('Choose the document to upload.')
        fd.append('file', f)
      }
      return apiClient.post('/compliance/sk/records/', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
    },
    onSuccess: () => {
      toast.success(none ? 'Declaration submitted. It counts for this period.' : 'Uploaded. It counts for this period.')
      qc.invalidateQueries({ queryKey: ['sk-compliance-slots'] })
      qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] })
      onClose()
    },
    onError: (e: any) => toast.error(e?.message && !e?.response ? e.message : apiMessage(e)),
  })
  // the SK checks that this is the right file for the right period before LYDO gets it
  const confirmAndSend = async () => {
    const chosen = file.current?.files?.[0]
    if (!none && !chosen) { toast.error('Choose the document to upload.'); return }
    const ok = await confirmDialog(none
      ? { title: 'Declare none for this period?', description: `You are declaring NONE FOR THE PERIOD for ${slot.label}. It counts as soon as you submit it.`, confirmLabel: 'Submit declaration', tone: 'primary' }
      : { title: 'Is this the correct document?', description: `"${chosen!.name}" will be sent to LYDO as the ${cat.short} for ${slot.label}. Check that it is the right file and period.`, confirmLabel: 'Yes, submit it', tone: 'primary' })
    if (ok) m.mutate()
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`Submit ${slot.label}`}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div><h2 className="text-lg font-bold text-gray-900">{cat.short}: {slot.label}</h2><p className="text-xs text-gray-500">Deadline {fmtDate(slot.deadline)}</p></div>
          <button type="button" aria-label="Close" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100" onClick={onClose}><X size={18} /></button>
        </div>

        {cat.kind === 'monthly' && (
          <div className="mb-4 space-y-2 rounded-xl border border-gray-200 p-3 text-sm">
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="mode" className="mt-1 accent-primary-700" checked={!none} onChange={() => setNone(false)} />
              <span><strong>Upload the Itemized List of Purchase Requests</strong> and supporting Purchase Request documents.</span></label>
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="mode" className="mt-1 accent-primary-700" checked={none} onChange={() => setNone(true)} />
              <span><strong>NONE FOR THE PERIOD</strong>: there were no purchase requests this month. This is a formal declaration that LYDO must verify.</span></label>
          </div>
        )}

        {!none && (
          <div className="mb-3"><label className="label">Document</label>
            <input ref={file} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" className="input" />
            <p className="mt-1 text-xs text-gray-500">PDF, Word or Excel, up to 15 MB.</p></div>
        )}
        <div><label className="label">Note <span className="font-normal text-gray-400">(optional)</span></label>
          <textarea className="input" rows={2} maxLength={3000} value={description} onChange={e => setDescription(e.target.value)} /></div>

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary btn-sm" disabled={m.isPending}
            onClick={confirmAndSend}>
            {m.isPending ? 'Submitting…' : none ? 'Submit declaration' : 'Submit document'}
          </button>
        </div>
      </div>
    </div>
  )
}
