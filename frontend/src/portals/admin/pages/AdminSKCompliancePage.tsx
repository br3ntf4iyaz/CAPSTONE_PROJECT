import { countOf, plural } from '@/utils/plural'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BellRing, CheckCircle2, ChevronRight, Clock, Crown, Download, FileCheck2, FileText, Globe2, History, Info, Landmark, Medal, MousePointerClick, RotateCcw, Search, ShieldCheck, Trash2, Trophy, X } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { openPrivateFile } from '@/components/ui/SecureImage'
import { complianceTile, compliancePercent } from '@/components/ui/ComplianceBadge'
import { MONTHS, STATUS_META, StatusChip, StatusLegend, fmtDate, type ComplianceStatus } from '@/components/ComplianceStatus'
import { KpiCard, groupTone, type Tone } from '@/components/ComplianceKit'
import ComplianceDial from '@/components/ComplianceDial'
import { apiMessage, downloadWithLogin } from '@/portals/youth/lms'
import AdminSKTrackerPage from './AdminSKTrackerPage'
import AdminDisclosurePage from './AdminDisclosurePage'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface Period { label: string; quarter: number | null; month: number | null; deadline: string | null; status: ComplianceStatus; late: boolean; workflow: string | null; record_id: number | null }
interface Cell { periods: Period[]; kind: 'single' | 'quarterly' | 'monthly'; completed: number; overdue: number; total: number }
interface Row { barangay_id: number; barangay: string; cells: Record<string, Cell>; totals: { total: number; completed: number; overdue: number; progress: number }; percent: number }
interface Overview {
  year: number; years: number[]; percent: number; rows: Row[]
  summary: { total: number; completed: number; pending: number; overdue: number; for_verification: number; returned: number; verified: number; published: number; not_submitted: number }
  categories: { key: string; short: string; label: string; kind: string; description: string; other?: boolean }[]
  barangays: { id: number; name: string }[]; statuses: { key: string; label: string }[]
}
interface Rec {
  id: number; status: ComplianceStatus; title: string; description: string; year: number; period_end_year: number | null; submitted_at: string | null
  submitted_by: string; reviewed_at: string | null; reviewed_by: string; review_remarks: string; is_none_declaration: boolean; has_file: boolean
  filename: string; via_existing_requirement: boolean; total_amount: string | null; published_at: string | null
}
interface Slot { label: string; quarter?: number | null; month?: number | null; deadline: string | null; status: ComplianceStatus; late: boolean; current: Rec | null; history: Rec[] }
interface Detail { barangay: { id: number; name: string }; category: string; year: number; label: string; description: string; slots: Slot[] }
interface QueueRow extends Rec { barangay: string; barangay_id: number; category: string; category_short: string; period: string; waiting_days: number }

/** A soft status pill: tinted background, strong coloured text, readable on white. */
const PILL: Record<ComplianceStatus, string> = {
  draft: 'bg-yellow-50 text-yellow-800 border-yellow-300',
  not_submitted: 'bg-amber-50 text-amber-800 border-amber-200',
  submitted: 'bg-sky-50 text-sky-800 border-sky-200',
  under_verification: 'bg-violet-50 text-violet-800 border-violet-200',
  returned: 'bg-orange-50 text-orange-800 border-orange-200',
  verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  published: 'bg-primary-600 text-white border-primary-700',
  overdue: 'bg-red-100 text-red-800 border-red-200',
}
/* ── Leaderboard: the rank of a barangay comes only from its real compliance numbers (verified + published periods out of the periods that apply) ── */
type Tier = 'champion' | 'silver' | 'bronze' | 'high' | 'low' | 'zero'
interface RankInfo { rank: number | null; tier: Tier; pct: number; done: number; total: number; progress: number }

/** Rank 1, 2, 3 ... by compliance: the barangay's own percent, which the server counts from its real records with the same rule as the overall percent
 *  (a requirement is complete when every one of its periods is verified; a part done one, like 1 of 4 quarters, counts in part). Submitted, draft,
 *  under-review and returned documents add nothing. Equal shares get the same rank (1, 1, 3): never split by name or by the order of the records.
 *  A barangay with nothing verified is not ranked. The shares are compared before rounding, so 3% and 3% are only equal when they really are. */
function computeRanks(rows: Row[]): Map<number, RankInfo> {
  const out = new Map<number, RankInfo>()
  const items = rows.map(r => ({ id: r.barangay_id, done: r.totals.completed, total: r.totals.total, pct: r.percent ?? 0, progress: r.totals.progress ?? 0, share: r.totals.total ? (r.totals.progress ?? 0) / r.totals.total : 0 }))
  const ranked = items.filter(i => i.share > 1e-9).sort((a, b) => b.share - a.share)
  let rank = 0
  ranked.forEach((it, i) => {
    const prev = ranked[i - 1]
    if (!prev || Math.abs(prev.share - it.share) > 1e-9) rank = i + 1
    const pct = it.pct
    const tier: Tier = rank === 1 ? 'champion' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : pct >= 50 ? 'high' : 'low'
    out.set(it.id, { rank, tier, pct, done: it.done, total: it.total, progress: it.progress })
  })
  for (const it of items) if (!out.has(it.id)) out.set(it.id, { rank: null, tier: 'zero', pct: 0, done: it.done, total: it.total, progress: it.progress })
  return out
}

const TIER_TEXT: Record<Tier, string> = { champion: 'Champion', silver: 'Top 2', bronze: 'Top 3', high: 'Strong', low: 'Behind', zero: 'Not started' }

function rankLabel(info: RankInfo) {
  if (info.rank === null) return 'Not ranked yet: no requirement is verified or published (0% compliance)'
  const head = info.tier === 'champion' ? 'Champion' : info.tier === 'silver' ? 'Top 2' : info.tier === 'bronze' ? 'Top 3' : `Rank ${info.rank}`
  return `${head}: rank ${info.rank} with ${info.pct}% compliance (${Number(info.progress.toFixed(2))} of ${countOf(info.total, 'requirement')} verified; a part done requirement counts in part)`
}

/** The icon of a barangay: a gold crown for the champion, silver and bronze medals, a blue or green number for the next ones, plain grey when nothing is done. */
function RankBadge({ info, size = 'md' }: { info: RankInfo; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-8 w-8 rounded-xl'
  const ic = size === 'lg' ? 22 : 15
  const label = rankLabel(info)
  const base = cn('relative inline-flex shrink-0 items-center justify-center font-extrabold tabular-nums', box)
  if (info.tier === 'champion') return <span role="img" aria-label={label} title={label} className={cn(base, 'rank-gold bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 text-amber-950 ring-2 ring-amber-300/80')}><Crown size={ic} strokeWidth={2.4} /></span>
  if (info.tier === 'silver') return <span role="img" aria-label={label} title={label} className={cn(base, 'bg-gradient-to-br from-slate-100 via-slate-300 to-slate-400 text-slate-700 ring-2 ring-slate-300 shadow-sm')}><Medal size={ic} strokeWidth={2.2} /></span>
  if (info.tier === 'bronze') return <span role="img" aria-label={label} title={label} className={cn(base, 'bg-gradient-to-br from-orange-200 via-amber-500 to-orange-700 text-white ring-2 ring-orange-300/70 shadow-sm')}><Medal size={ic} strokeWidth={2.2} /></span>
  if (info.tier === 'high') return <span role="img" aria-label={label} title={label} className={cn(base, 'bg-gradient-to-br from-primary-500 to-emerald-500 text-white text-xs shadow-sm')}>{info.rank}</span>
  if (info.tier === 'low') return <span role="img" aria-label={label} title={label} className={cn(base, 'bg-primary-50 text-primary-700 text-xs ring-1 ring-primary-100')}>{info.rank}</span>
  return <span role="img" aria-label={label} title={label} className={cn(base, 'bg-ink-100 text-ink-400')}><FileText size={ic} /></span>
}

/** A percent that counts to its value (from where it was, not from zero again) and stays still when reduced motion is on. */
const PCT_SEEN = new Map<string, number>()
function AnimatedPct({ id, value, className }: { id: string; value: number; className?: string }) {
  const [shown, setShown] = useState(() => PCT_SEEN.get(id) ?? 0)
  const from = useRef(shown)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(value); from.current = value; PCT_SEEN.set(id, value); return }
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 850)
      const v = Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3)))
      setShown(v)
      from.current = v
      if (k < 1) raf = requestAnimationFrame(tick)
      else PCT_SEEN.set(id, value)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, id])
  return <span className={cn('inline-block min-w-[3.2ch] text-right tabular-nums', className)}>{shown}%</span>
}

/** A progress bar that grows to its value and follows the value when it changes. */
function GrowBar({ id, value, barClass, className }: { id: string; value: number; barClass?: string; className?: string }) {
  const [w, setW] = useState(() => PCT_SEEN.get(id) ?? 0)
  useEffect(() => { const r = requestAnimationFrame(() => setW(value)); return () => cancelAnimationFrame(r) }, [value])
  return <span className={cn('block h-1.5 overflow-hidden rounded-full bg-ink-100', className)}><span className={cn('block h-full rounded-full transition-[width] duration-[900ms] ease-out motion-reduce:transition-none', barClass ?? 'bg-primary-600')} style={{ width: `${w}%` }} /></span>
}

const PODIUM: Record<'champion' | 'silver' | 'bronze', { card: string; label: string; text: string; bar: string }> = {
  champion: { card: 'border-amber-300 bg-gradient-to-br from-amber-50 via-white to-yellow-50 shadow-lg shadow-amber-500/20', label: 'bg-amber-400 text-amber-950', text: 'text-amber-700', bar: 'bg-gradient-to-r from-amber-400 to-yellow-500' },
  silver: { card: 'border-slate-300 bg-gradient-to-br from-slate-50 via-white to-slate-100 shadow-md', label: 'bg-slate-300 text-slate-800', text: 'text-slate-600', bar: 'bg-gradient-to-r from-slate-300 to-slate-500' },
  bronze: { card: 'border-orange-300 bg-gradient-to-br from-orange-50 via-white to-amber-50 shadow-md', label: 'bg-orange-400 text-white', text: 'text-orange-700', bar: 'bg-gradient-to-r from-orange-300 to-orange-600' },
}

/** The leaders of the selected year and filters: the same ranks as the matrix, read from the same numbers. */
function Podium({ rows, ranks, onPick }: { rows: Row[]; ranks: Map<number, RankInfo>; onPick: (name: string) => void }) {
  const top = rows.map(r => ({ r, info: ranks.get(r.barangay_id)! })).filter(x => x.info && x.info.rank !== null && x.info.rank <= 3)
    .sort((a, b) => a.info.rank! - b.info.rank! || a.r.barangay.localeCompare(b.r.barangay, undefined, { numeric: true }))
  const shown = top.slice(0, 6)
  return (
    <section aria-label="Barangay leaderboard" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900"><Trophy size={18} className="text-amber-500" /> Barangay leaderboard</h2>
          <p className="text-xs text-ink-500">Ranked by compliance percent: only verified or published documents count (submitted, draft, under review and returned ones do not). Equal percentages share the same rank.</p>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink-200 bg-white px-4 py-5 text-center text-sm text-ink-500">No barangay has a verified or published document yet for these filters, so nobody is ranked.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map(({ r, info }) => {
            const tone = PODIUM[info.tier as 'champion' | 'silver' | 'bronze']
            return (
              <button key={r.barangay_id} type="button" onClick={() => onPick(r.barangay)} title={rankLabel(info)}
                className={cn('group relative overflow-hidden rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500', tone.card)}>
                <div className="flex items-center gap-3">
                  <RankBadge info={info} size="lg" />
                  <div className="min-w-0 flex-1">
                    <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider', tone.label)}>{TIER_TEXT[info.tier]}{info.tier !== 'champion' ? '' : ''}</span>
                    <p className="mt-1 truncate font-display text-base font-extrabold text-ink-900">{r.barangay}</p>
                  </div>
                  <AnimatedPct id={`pod-${r.barangay_id}`} value={info.pct} className={cn('font-display text-3xl font-extrabold', tone.text)} />
                </div>
                <GrowBar id={`pod-${r.barangay_id}`} value={info.pct} barClass={tone.bar} className="mt-3 !h-2" />
                <p className="mt-1.5 text-[11px] font-semibold text-ink-500">{Number(info.progress.toFixed(2))} of {countOf(info.total, 'requirement')} verified <span className="font-normal">(a part done one counts in part)</span></p>
              </button>
            )
          })}
        </div>
      )}
      {top.length > shown.length && <p className="text-xs text-ink-500">+ {countOf(top.length - shown.length, 'more barangay')} {plural(top.length - shown.length, 'shares', 'share')} these ranks. Search a barangay below to see its rank.</p>}
    </section>
  )
}

/** The SK figures of the whole city, shown inside LYDO's Analytics page. Same records and same rules as Monitoring. */
export function SKAnalytics() {
  const navigate = useNavigate()
  const [year, setYear] = useState('')
  const [barangay, setBarangay] = useState('')
  const params = Object.fromEntries(Object.entries({ year, barangay }).filter(([, v]) => v))
  const q = useQuery({
    queryKey: ['sk-compliance-overview', 'analytics', params],
    queryFn: () => apiClient.get('/compliance/sk/overview/', { params }).then(r => r.data as Overview),
    placeholderData: prev => prev,
    refetchInterval: 60_000,
  })
  if (q.isError) return <p className="text-sm text-red-600">Could not load the SK compliance records.</p>
  if (!q.data) return <p className="text-sm text-ink-500">Loading SK figures…</p>
  const o = q.data
  const s = o.summary
  const ranks = computeRanks(o.rows)
  const documents = o.categories.map(c => {
    let done = 0, total = 0
    for (const r of o.rows) { const cell = r.cells[c.key]; if (cell && cell.total) { done += cell.completed; total += cell.total } }
    return { key: c.key, label: c.short, done, total }
  }).filter(d => d.total > 0)
  const kpis: { label: string; value: number; icon: React.ReactNode; tone: Tone; hint?: string }[] = [
    { label: 'Total required', value: s.total, icon: <FileText size={16} />, tone: 'ink' },
    { label: 'Completed', value: s.completed, icon: <CheckCircle2 size={16} />, tone: 'green', hint: 'every period verified (verified + published)' },
    { label: plural(s.pending, 'Draft in progress', 'Drafts in progress'), value: s.pending, icon: <Clock size={16} />, tone: 'yellow', hint: 'saved by the SK, not sent yet' },
    { label: 'Overdue', value: s.overdue, icon: <AlertTriangle size={16} />, tone: 'red' },
    { label: 'Submitted for verification', value: s.for_verification, icon: <FileCheck2 size={16} />, tone: 'sky' },
    { label: 'Returned for correction', value: s.returned, icon: <RotateCcw size={16} />, tone: 'orange' },
    { label: 'Verified, not yet published', value: s.verified, icon: <ShieldCheck size={16} />, tone: 'teal', hint: 'approved by LYDO · ready to publish' },
    { label: 'Published', value: s.published, icon: <Globe2 size={16} />, tone: 'blue', hint: 'on the public FPDPB' },
  ]

  return (
    <section id="sk-analytics" aria-label="SK analytics" className="scroll-mt-24 space-y-4 rounded-3xl border-2 border-primary-100 bg-primary-50/30 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="section-title !mb-1 flex items-center gap-2"><Landmark size={18} className="text-primary-700" /> SK Analytics</h2>
          <p className="text-sm text-ink-500">Sangguniang Kabataan compliance only: {countOf(o.rows.length, 'barangay')}, {o.percent}% compliance in {o.year}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Sel label="Year" value={year || String(o.year)} onChange={setYear}>{o.years.map(y => <option key={y} value={y}>{y}</option>)}</Sel>
          <Sel label="Barangay" value={barangay} onChange={setBarangay}><option value="">All barangays</option>{o.barangays.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>
        </div>
      </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpis.map(c => <KpiCard key={c.label} {...c} />)}
          </div>

          <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-600"><span>Compliance for the selected year and barangay</span><span className="text-primary-700">{o.percent}% · {s.completed} of {s.total} requirements verified · {s.not_submitted} not yet submitted</span></div>
            <div className="h-2.5 overflow-hidden rounded-full bg-ink-100"><div data-bar className="h-full rounded-full bg-gradient-to-r from-primary-600 to-emerald-500 transition-all duration-700" style={{ width: `${o.percent}%` }} /></div>
            <div className="mt-3"><StatusLegend /></div>
            <p className="mt-3 rounded-xl bg-primary-50/60 px-3 py-2 text-[11px] leading-relaxed text-ink-600"><strong className="text-primary-800">How the stages work:</strong> a document is <em>Submitted</em> by the SK, LYDO reviews it (<em>Under verification</em>) and either <em>Returns</em> it for correction or <em>Verifies</em> it, and a verified document can then be <em>Published</em>. Only <strong>Verified and Published</strong> count as <strong>Completed</strong>: a submitted, draft, under-review or returned document does not.</p>
          </div>

          <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-bold text-ink-900">Progress by document</h3>
            <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {documents.map(d => (
                <li key={d.key}>
                  <div className="flex justify-between text-xs"><span className="font-semibold text-ink-700">{d.label}</span><span className="tabular-nums text-ink-500">{d.done} of {d.total} verified</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink-100"><div data-bar className="h-full rounded-full bg-primary-600" style={{ width: `${Math.round((d.done / d.total) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          </div>

          <Podium rows={o.rows} ranks={ranks} onPick={name => navigate(`/admin/sk-compliance?find=${encodeURIComponent(name)}`)} />

          <Link to="/admin/sk-compliance" className="btn-secondary btn-sm inline-flex">Open SK Compliance Monitoring</Link>
    </section>
  )
}

/** New submissions that are not opened yet: who sent what, and a button to review each one. */
function IncomingPanel({ rows, onOpen, onQueue }: { rows: QueueRow[]; onOpen: (r: QueueRow) => void; onQueue: () => void }) {
  if (rows.length === 0) return null
  const sorted = [...rows].sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))
  return (
    <section aria-label="New SK submissions" className="overflow-hidden rounded-2xl border border-red-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5">
        <p className="flex items-center gap-2 text-sm font-extrabold text-red-800"><span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60 motion-reduce:animate-none" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" /></span>{rows.length} new SK submission{rows.length === 1 ? '' : 's'} waiting to be opened</p>
        <button type="button" onClick={onQueue} className="text-xs font-bold text-primary-700 hover:underline">Open the verification queue</button>
      </div>
      <ul className="divide-y divide-ink-100">
        {sorted.slice(0, 5).map(r => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-ink-900">{r.barangay} · {r.period}</p>
              <p className="text-xs text-ink-500">Submitted by {r.submitted_by || 'an SK official'} · {r.submitted_at ? new Date(r.submitted_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : ''} · {STATUS_META[r.status]?.label ?? r.status}</p>
            </div>
            <button type="button" className="btn-primary btn-sm" onClick={() => onOpen(r)}>Review</button>
          </li>
        ))}
      </ul>
      {rows.length > 5 && <p className="border-t border-ink-100 px-4 py-2 text-xs text-ink-500">+ {rows.length - 5} more in the verification queue.</p>}
    </section>
  )
}

export default function AdminSKCompliancePage() {
  const [search, setSearch] = useSearchParams()
  const tab = (['monitor', 'queue', 'other', 'office', 'setup'].includes(search.get('tab') ?? '') ? search.get('tab') : 'monitor') as 'monitor' | 'queue' | 'other' | 'office' | 'setup'
  const setTab = (t: 'monitor' | 'queue' | 'other' | 'office' | 'setup') => setSearch(t === 'monitor' ? {} : { tab: t }, { replace: true })
  const [f, setF] = useState({ year: '', barangay: '', category: '', quarter: '', month: '', status: '', publication: '' })
  const [open, setOpen] = useState<{ barangay_id: number; barangay: string; category: string; year: number; focusRecord?: number | null } | null>(null)
  const [highlightOther, setHighlightOther] = useState<number | null>(null)
  const qc = useQueryClient()
  const [otherOpen, setOtherOpen] = useState<{ barangay: string; label: string; id: number | null; status: ComplianceStatus } | null>(null)
  const [sort, setSort] = useState<'name' | 'behind' | 'best' | 'rank'>('name')
  const [find, setFind] = useState(search.get('find') ?? '')
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v))
  const q = useQuery({
    queryKey: ['sk-compliance-overview', 'admin', params],
    queryFn: () => apiClient.get('/compliance/sk/overview/', { params }).then(r => r.data as Overview),
    placeholderData: prev => prev,
    refetchInterval: 15_000,
  })
  const queue = useQuery({ queryKey: ['sk-compliance-queue'], refetchInterval: 20_000, queryFn: () => apiClient.get('/compliance/sk/queue/').then(r => r.data as { to_verify: QueueRow[]; ready_to_publish: QueueRow[] }) })
  // the submissions of SK councils that nobody opened yet (the unread notifications), by submission key
  const unreadQ = useQuery({
    queryKey: ['sk-submissions-unread'], refetchInterval: 20_000,
    queryFn: () => apiClient.get('/notifications/', { params: { type: 'sk_compliance', unread: 1, page_size: 200 } }).then(r => {
      const d = r.data
      return ((Array.isArray(d) ? d : d.results ?? []) as { submission_key?: string | null }[]).map(n => String(n.submission_key ?? ''))
    }).catch(() => [] as string[]),
  })
  const unreadKeys = new Set(unreadQ.data ?? [])
  const markSeen = (key: string) => apiClient.post('/notifications/mark_submission_read/', { key }).then(() => {
    for (const k of ['sk-submissions-unread', 'admin-sk-unread', 'admin-notifications-bell']) qc.invalidateQueries({ queryKey: [k] })
  }).catch(() => null)
  // a notification opens its exact submission: /admin/sk-compliance?tab=queue&record=..&barangay=..&category=..&year=.. (or &other=.. for the other documents)
  useEffect(() => {
    const d = q.data
    if (!d) return
    const record = Number(search.get('record')) || null
    const barangay = Number(search.get('barangay')) || null
    const category = search.get('category')
    const year = Number(search.get('year')) || null
    const other = Number(search.get('other')) || null
    if (barangay && category && year) {
      const b = d.barangays.find(x => x.id === barangay)
      setOpen({ barangay_id: barangay, barangay: b?.name ?? `Barangay ${barangay}`, category, year, focusRecord: record })
      if (String(year) !== String(f.year || d.year)) setF(p => ({ ...p, year: String(year) }))
      if (record) markSeen(`rec:${record}`)
    } else if (other) {
      setHighlightOther(other)
      markSeen(`req:${other}:`)
    } else return
    setSearch(prev => { const n = new URLSearchParams(prev); for (const k of ['record', 'barangay', 'category', 'year', 'other']) n.delete(k); return n }, { replace: true })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, search])

  const set = (k: keyof typeof f, v: string) => setF(p => ({ ...p, [k]: v }))

  if (q.isLoading) return <PageSpinner />
  if (q.isError || !q.data) return <p className="p-6 text-sm text-red-600">Could not load the SK compliance records.</p>
  const o = q.data
  const s = o.summary
  const ranks = computeRanks(o.rows)
  const newRows = [...queue.data?.to_verify ?? [], ...queue.data?.ready_to_publish ?? []].filter(r => unreadKeys.has(`rec:${r.id}`))
  const rowsShown = [...o.rows]
    .filter(r => r.barangay.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((x, y) => {
      const px = x.totals.total ? x.totals.completed / x.totals.total : 0
      const py = y.totals.total ? y.totals.completed / y.totals.total : 0
      if (sort === 'behind') return px - py || y.totals.overdue - x.totals.overdue
      if (sort === 'best') return py - px
      if (sort === 'rank') return (ranks.get(x.barangay_id)?.rank ?? 1e9) - (ranks.get(y.barangay_id)?.rank ?? 1e9) || x.barangay.localeCompare(y.barangay, undefined, { numeric: true })
      return x.barangay.localeCompare(y.barangay, undefined, { numeric: true })
    })
  // how far each document is done across all the barangays shown in the overview
  const colStats: Record<string, { done: number; total: number }> = {}
  for (const c of o.categories) {
    let done = 0, total = 0
    for (const r of o.rows) { const cell = r.cells[c.key]; if (cell && cell.total) { done += cell.completed; total += cell.total } }
    colStats[c.key] = { done, total }
  }
  const openCell = (r: Row, c: Overview['categories'][number], cell: Cell) => {
    if (c.other) setOtherOpen({ barangay: r.barangay, label: c.label, id: cell.periods[0]?.record_id ?? null, status: cell.periods[0]?.status ?? 'not_submitted' })
    else setOpen({ barangay_id: r.barangay_id, barangay: r.barangay, category: c.key, year: o.year })
  }
  const waiting = (queue.data?.to_verify.length ?? 0) + (queue.data?.ready_to_publish.length ?? 0)
  const tabs = [['monitor', 'Monitoring (10 requirements)'], ['queue', `Verification queue${waiting ? ` (${waiting})` : ''}`], ['setup', 'Deadlines & guidance'], ['other', 'LYDO manual records'], ['office', 'LYDO office documents']] as const

  return (
    <div className="space-y-6">
      {/* Banner */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white shadow-lg">
        <div className="ph-stripe h-1 w-full" />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-16 h-64 w-64 rounded-full bg-accent-400/20 blur-2xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-6 p-6 sm:p-8">
          <div className="min-w-0 max-w-3xl">
            <p className="eyebrow-on-dark mb-2 flex items-center gap-1.5"><Landmark size={13} /> LYDO · City of Lucena</p>
            <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tightish sm:text-3xl">SK Compliance Monitoring System</h1>
            <p className="mt-2 text-sm leading-relaxed text-primary-100">
              Monitor the CBYDP, ABYIP, SK Approved Annual Budget, quarterly RCB and monthly MIL of every barangay. Verified documents are published on the
              FPDPB (Full Public Disclosure Policy Board).
            </p>
            <Link to="/fpdpb" target="_blank" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-primary-800 shadow-sm transition hover:bg-primary-50">
              <Globe2 size={15} /> Open FPDPB (public)
            </Link>
          </div>
          <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur-sm">
            <ComplianceDial percent={o.percent} size={112} />
            <div>
              <p className="font-display text-base font-bold">Compliance</p>
              <p className="text-xs text-primary-100">{s.completed} of {countOf(s.total, 'document')}</p>
              <p className="mt-1 text-[11px] text-primary-200">{o.year}{o.rows.length ? ` · ${o.rows.length} barangay${o.rows.length === 1 ? '' : 's'}` : ''}</p>
            </div>
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-primary-100 bg-white p-1 shadow-sm" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cn('inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors',
              tab === k ? 'bg-primary-600 text-white shadow' : 'text-ink-600 hover:bg-primary-50 hover:text-primary-700')}>
            {label}
            {k === 'queue' && waiting > 0 && tab !== 'queue' && <span className="h-2 w-2 rounded-full bg-accent-400" aria-hidden />}
          </button>
        ))}
      </div>

      {tab === 'monitor' ? (
        <>
          <section aria-label="Filters" className="grid grid-cols-2 gap-3 rounded-2xl border border-primary-100 bg-primary-50/50 p-4 md:grid-cols-4 min-[1700px]:grid-cols-7">
            <Sel label="Year" value={f.year || String(o.year)} onChange={v => set('year', v)}>{o.years.map(y => <option key={y} value={y}>{y}</option>)}</Sel>
            <Sel label="Barangay" value={f.barangay} onChange={v => set('barangay', v)}><option value="">All barangays</option>{o.barangays.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>
            <Sel label="Document" value={f.category} onChange={v => set('category', v)}><option value="">All documents</option>{o.categories.map(c => <option key={c.key} value={c.key}>{c.short}</option>)}</Sel>
            <Sel label="Quarter" value={f.quarter} onChange={v => set('quarter', v)}><option value="">Any quarter</option>{[1, 2, 3, 4].map(n => <option key={n} value={n}>Q{n}</option>)}</Sel>
            <Sel label="Month" value={f.month} onChange={v => set('month', v)}><option value="">Any month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Sel>
            <Sel label="Status" value={f.status} onChange={v => set('status', v)}><option value="">Any status</option>{o.statuses.map(st => <option key={st.key} value={st.key}>{st.label}</option>)}</Sel>
            <Sel label="Publication" value={f.publication} onChange={v => set('publication', v)}><option value="">Published or not</option><option value="published">Published</option><option value="unpublished">Not published</option></Sel>
          </section>

          <Link to="/admin/analytics#sk-analytics" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary-100 bg-primary-50/60 px-4 py-3 text-sm text-primary-900 hover:bg-primary-50">
            <span><strong>SK analytics</strong> (totals, progress and the barangay leaderboard) are now in <strong>Analytics</strong>, with the rest of the platform.</span>
            <span className="inline-flex items-center gap-1 font-semibold">Open <ChevronRight size={14} /></span>
          </Link>

          <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm"><StatusLegend /></div>

          <details className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-sm text-white shadow-lg">
            <div className="ph-stripe h-1 w-full" />
            <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
            <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-accent-400/20 blur-2xl" />
            <summary className="relative flex cursor-pointer list-none items-center gap-2 px-5 py-4 font-display text-base font-bold">
              <Info size={18} className="text-accent-300" /> What do CBYDP, ABYIP, RCB and MIL mean?
              <ChevronRight size={16} className="ml-auto text-primary-200 transition-transform group-open:rotate-90" />
            </summary>
            <dl className="relative grid gap-3 px-5 pb-5 md:grid-cols-2">
              {o.categories.map(c => (
                <div key={c.key} className="rounded-2xl border border-white/15 border-l-4 border-l-accent-400 bg-white/10 p-3.5 backdrop-blur-sm">
                  <dt className="font-bold text-white">{c.short} <span className="font-medium text-primary-100">&middot; {c.label}</span></dt>
                  <dd className="mt-1 text-xs leading-relaxed text-primary-50">{c.description}</dd>
                </div>
              ))}
            </dl>
          </details>
          <IncomingPanel rows={newRows} onQueue={() => setTab('queue')} onOpen={r => { setOpen({ barangay_id: r.barangay_id, barangay: r.barangay, category: r.category, year: r.year, focusRecord: r.id }); markSeen(`rec:${r.id}`) }} />


          {/* Quick filters: one press shows only the cells in that status (it uses the same Status filter as above) */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick status filter">
            <span className="text-xs font-bold uppercase tracking-wide text-ink-500">Show</span>
            {([['', 'All'], ['overdue', 'Overdue'], ['submitted', 'Submitted'], ['under_verification', 'Under review'], ['returned', 'Returned'], ['verified', 'Verified'], ['published', 'Published'], ['not_submitted', 'Not submitted']] as const).map(([k, label]) => (
              <button key={k || 'all'} type="button" onClick={() => set('status', k)} aria-pressed={f.status === k}
                className={cn('rounded-full border px-3 py-1.5 text-xs font-bold transition-all',
                  f.status === k ? 'border-primary-600 bg-primary-600 text-white shadow-md shadow-primary-600/25' : 'border-ink-200 bg-white text-ink-600 hover:-translate-y-0.5 hover:border-primary-300 hover:text-primary-700')}>
                {label}
              </button>
            ))}
          </div>

          <section id="sk-matrix" aria-label="Barangay compliance matrix" className="overflow-hidden rounded-3xl border border-primary-100 bg-white shadow-lg shadow-primary-900/5">
            {/* matrix header */}
            <div className="relative flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-primary-900 via-primary-800 to-primary-700 px-5 py-4 text-white">
              <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
              <div className="relative min-w-0 flex-1 basis-[20rem]">
                <p className="font-display text-lg font-extrabold leading-tight tabular-nums">{rowsShown.length} of {o.rows.length} barangay{o.rows.length === 1 ? '' : 's'} <span className="text-accent-300">· {o.year}</span></p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-primary-100"><MousePointerClick size={13} /> Click any cell to open the document, review it, and see its history. Bars show each quarter or month.</p>
              </div>
              <div className="relative flex min-w-0 max-w-full flex-wrap items-center gap-2">
                <label className="relative block w-full sm:w-52 sm:shrink-0">
                  <span className="sr-only">Find a barangay</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input value={find} onChange={e => setFind(e.target.value)} placeholder="Find a barangay" className="w-full rounded-xl border-0 bg-white py-2 pl-8 pr-3 text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-accent-300" />
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-primary-100">
                  Sort by
                  <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} className="rounded-xl border-0 bg-white py-2 pl-3 pr-8 text-sm font-semibold text-ink-900 focus:outline-none focus:ring-2 focus:ring-accent-300">
                    <option value="name">Barangay name</option>
                    <option value="behind">Most behind first</option>
                    <option value="best">Best compliance first</option>
                    <option value="rank">Leaderboard rank</option>
                  </select>
                </label>
              </div>
            </div>

            {/* wide screens: the matrix, always the same height (so typing in the search never makes the page jump). The header row and the barangay column stay in view while scrolling. */}
            <div className="no-stack hidden h-[72vh] min-h-[26rem] overflow-auto [scrollbar-gutter:stable] md:block">
              {rowsShown.length === 0 ? (
                <p className="px-4 py-16 text-center text-sm text-ink-500">No barangay matches. Change the filters or the search.</p>
              ) : (
                <table className="no-stack table-fixed border-separate border-spacing-0 text-sm" style={{ width: 270 + o.categories.reduce((n, c) => n + (c.kind === 'single' ? 140 : 180), 0), minWidth: '100%' }}>
                  <colgroup><col style={{ width: 270 }} />{o.categories.map(c => <col key={c.key} style={{ width: c.kind === 'single' ? 140 : 180 }} />)}</colgroup>
                  <thead>
                    <tr>
                      <th className="sticky left-0 top-0 z-30 border-b border-r border-primary-100 bg-primary-50 px-4 py-3 text-left text-[11px] font-extrabold uppercase tracking-wider text-primary-900">Barangay</th>
                      {o.categories.map(c => {
                        const st = colStats[c.key]
                        const pctCol = st && st.total ? Math.round((st.done / st.total) * 100) : 0
                        return (
                          <th key={c.key} title={`${c.label}: ${c.description}`} className="sticky top-0 z-20 border-b border-primary-100 bg-primary-50 px-2.5 py-2.5 text-left align-top">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-extrabold uppercase tracking-wide text-primary-900">{c.short}</span>
                              <span className="text-[10px] font-bold tabular-nums text-primary-700">{pctCol}%</span>
                            </span>
                            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white"><span className="block h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${pctCol}%` }} /></span>
                            <span className="mt-1 line-clamp-2 text-[10px] font-medium normal-case leading-snug tracking-normal text-primary-700">{c.label.replace(/ \([A-Z]+\)$/, '')}</span>
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rowsShown.map(r => {
                      return (
                        <tr key={r.barangay_id} className="group">
                          <td className="sticky left-0 z-10 border-b border-r border-ink-100 bg-white !px-4 !py-1.5 transition-colors group-hover:bg-primary-50">
                            <BarangayCell name={r.barangay} info={ranks.get(r.barangay_id)!} overdue={r.totals.overdue} />
                          </td>
                          {o.categories.map(c => {
                            const cell = r.cells[c.key]
                            return (
                              <td key={c.key} className="border-b border-ink-100 !px-1.5 !py-1 transition-colors group-hover:bg-primary-50/60">
                                {!cell || cell.total === 0
                                  ? <span className="flex h-9 items-center justify-center rounded-lg bg-ink-50 text-xs text-ink-300" title="Does not apply">n/a</span>
                                  : <button type="button" title={`Open ${r.barangay} · ${c.short}`} aria-label={`${r.barangay} ${c.short}`} onClick={() => openCell(r, c, cell)}
                                      className="block w-full rounded-lg text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                                      <CellChip cell={cell} />
                                    </button>}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* phones: one card per barangay, with its documents as a small grid */}
            {rowsShown.length === 0 && <p className="px-4 py-12 text-center text-sm text-ink-500 md:hidden">No barangay matches. Change the filters or the search.</p>}
            {rowsShown.length > 0 && (
              <ul className="min-h-[60vh] divide-y divide-ink-100 md:hidden">
                {rowsShown.map(r => {
                  return (
                    <li key={r.barangay_id} className="p-3.5">
                      <BarangayCell name={r.barangay} info={ranks.get(r.barangay_id)!} overdue={r.totals.overdue} />
                      <div className="mt-3 grid grid-cols-2 gap-2 min-[480px]:grid-cols-3">
                        {o.categories.map(c => {
                          const cell = r.cells[c.key]
                          if (!cell || cell.total === 0) return null
                          return (
                            <button key={c.key} type="button" aria-label={`${r.barangay} ${c.short}`} onClick={() => openCell(r, c, cell)} className="min-w-0 text-left">
                              <span className="mb-1 block truncate text-[10px] font-extrabold uppercase tracking-wide text-ink-500">{c.short}</span>
                              <CellChip cell={cell} />
                            </button>
                          )
                        })}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      ) : tab === 'setup' ? (
        <SetupPanel barangays={o.barangays} />
      ) : tab === 'other' ? (
        <AdminSKTrackerPage embedded />
      ) : tab === 'office' ? (
        <AdminDisclosurePage embedded />
      ) : (
        <Queue data={queue.data} loading={queue.isLoading} unread={unreadKeys} highlightOther={highlightOther}
          onOpen={r => { setOpen({ barangay_id: r.barangay_id, barangay: r.barangay, category: r.category, year: r.year, focusRecord: r.id }); if (unreadKeys.has(`rec:${r.id}`)) markSeen(`rec:${r.id}`) }} />
      )}

      {open && <DetailModal {...open} onClose={() => setOpen(null)} />}
      {otherOpen && <OtherCellModal {...otherOpen} onClose={() => setOtherOpen(null)} />}
    </div>
  )
}

/** The short word shown in a matrix cell (the long names are in the legend and the tooltip). */
const SHORT_LABEL: Record<ComplianceStatus, string> = {
  not_submitted: 'Not yet', draft: 'Draft', submitted: 'Submitted', under_verification: 'Under review',
  returned: 'Returned', verified: 'Verified', published: 'Published', overdue: 'Overdue',
}

/** One cell of the matrix: a quiet dashed box when nothing was sent yet, a coloured chip for everything that needs attention or is done. */
function CellChip({ cell }: { cell: Cell }) {
  if (cell.kind === 'single') {
    const st = cell.periods[0].status
    const m = STATUS_META[st]
    if (st === 'not_submitted') {
      return <span title={m.label} className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-dashed border-ink-200 bg-white px-2 text-[11px] font-semibold text-ink-400"><m.icon size={12} className="shrink-0" /><span className="truncate">{SHORT_LABEL[st]}</span></span>
    }
    return (
      <span title={m.label} className={cn('flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold', PILL[st], st === 'overdue' && 'ring-1 ring-red-300')}>
        <m.icon size={13} className="shrink-0" /><span className="truncate">{SHORT_LABEL[st]}</span>
      </span>
    )
  }
  const tone = groupTone(cell.completed, cell.overdue, cell.total)
  const muted = tone === 'not_submitted'
  return (
    <span className={cn('flex min-h-9 flex-col justify-center gap-1 rounded-lg border px-2.5 py-1', muted ? 'border-dashed border-ink-200 bg-white' : PILL[tone], tone === 'overdue' && 'ring-1 ring-red-300')}>
      <span className="flex items-center justify-between gap-1 text-[11px] font-extrabold tabular-nums">
        <span className={muted ? 'text-ink-400' : undefined}>{cell.completed}/{cell.total}</span>
        {cell.overdue > 0 && <span className="rounded-full bg-red-600 px-1.5 py-px text-[9px] font-bold leading-none text-white">{cell.overdue} late</span>}
      </span>
      <span className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${cell.periods.length}, minmax(0, 1fr))` }}>
        {cell.periods.map((p, i) => <span key={i} title={`${p.label}: ${STATUS_META[p.status].label}`} className={cn('h-1 rounded-full', p.status === 'not_submitted' ? 'bg-ink-200' : STATUS_META[p.status].dot)} />)}
      </span>
    </span>
  )
}

/** The barangay's rank icon and name with how far it is: a small bar, the percent, and a red tag when something is late. */
function BarangayCell({ name, info, overdue }: { name: string; info: RankInfo; overdue: number }) {
  const tone = complianceTile(info.pct)
  const idKey = `row-${name}`
  return (
    <div className="flex items-center gap-3">
      <RankBadge info={info} />
      <div className="min-w-0 flex-1" title={`${info.done} of ${countOf(info.total, 'requirement')} done`}>
        <div className="flex items-center gap-1.5">
          <p className="truncate font-extrabold text-ink-900">{name}</p>
          {info.rank !== null && info.rank <= 3 && <span className={cn('shrink-0 rounded-full px-1.5 py-px text-[9px] font-extrabold uppercase tracking-wide', info.tier === 'champion' ? 'bg-amber-400 text-amber-950' : info.tier === 'silver' ? 'bg-slate-300 text-slate-800' : 'bg-orange-400 text-white')}>{TIER_TEXT[info.tier]}</span>}
          {info.rank !== null && info.rank > 3 && <span className="shrink-0 text-[10px] font-bold text-ink-400">#{info.rank}</span>}
          {overdue > 0 && <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">{overdue} overdue</span>}
          <AnimatedPct id={idKey} value={info.pct} className={cn('ml-auto shrink-0 text-xs font-extrabold', tone.text)} />
        </div>
        <GrowBar id={idKey} value={info.pct} barClass={tone.bar} className="mt-1" />
      </div>
    </div>
  )
}

function Sel({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return <label className="min-w-0 text-xs font-bold uppercase tracking-wide text-primary-800">{label}<select className="input mt-1 w-full bg-white py-2 text-sm font-normal normal-case tracking-normal text-ink-900" value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
}

/** One of the five documents reviewed on the requirement itself: open the file, then verify or return it. */
function OtherCellModal({ barangay, label, id, status, onClose }: { barangay: string; label: string; id: number | null; status: ComplianceStatus; onClose: () => void }) {
  const qc = useQueryClient()
  const [remarks, setRemarks] = useState('')
  const [returning, setReturning] = useState(false)
  const decide = useMutation({
    mutationFn: (v: { decision: 'approve' | 'return' }) => apiClient.post(`/sk-requirements/requirements/${id}/review/`, { decision: v.decision, remarks }),
    onSuccess: () => { toast.success('Saved. The SK was notified.'); qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] }); qc.invalidateQueries({ queryKey: ['sk-other-awaiting'] }); onClose() },
    onError: (e: any) => toast.error(String(e?.response?.data?.detail ?? 'Could not save.')),
  })
  const hasFile = status === 'submitted' || status === 'verified' || status === 'returned'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={`${barangay} ${label}`} onClick={onClose}>
      <div className="relative w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-full p-1.5 text-gray-500 hover:bg-gray-100"><X size={16} /></button>
        <h3 className="pr-8 text-base font-bold text-gray-900">{barangay}: {label}</h3>
        <StatusChip status={status} />
        {status === 'not_submitted' && <p className="text-sm text-gray-600">The SK has not submitted this document yet.</p>}
        {status === 'draft' && <p className="text-sm text-gray-600">The SK saved a draft. It has not been sent to LYDO.</p>}
        {status === 'overdue' && <p className="text-sm text-gray-600">An official deadline passed and nothing is waiting for review.</p>}
        {hasFile && id && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => openPrivateFile(`/api/sk-requirements/requirements/${id}/file/`).catch(() => toast.error('Could not open the file'))}>Open file</button>
        )}
        {status === 'submitted' && id && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <button type="button" className="btn-primary btn-sm" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'approve' })}>Verify</button>
              <button type="button" className="btn-secondary btn-sm text-amber-700" onClick={() => setReturning(r => !r)}>Return</button>
            </div>
            {returning && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <textarea className="input resize-none text-sm" rows={2} maxLength={1000} placeholder="What must the SK correct? They will read this." value={remarks} onChange={e => setRemarks(e.target.value)} />
                <button type="button" disabled={remarks.trim().length < 5 || decide.isPending} onClick={() => decide.mutate({ decision: 'return' })} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Return to the SK</button>
              </div>
            )}
          </div>
        )}
        <p className="text-[11px] text-gray-500">Every review is recorded in the audit log.</p>
      </div>
    </div>
  )
}

interface ReqConfig { id: number; code: string; label: string; description: string; instructions: string; is_active: boolean; applies_to_all: boolean; barangays: number[] }
interface DeadlineRow { id: number; code: string; label: string; year: number; quarter: number | null; month: number | null; deadline: string; is_active: boolean; applies_to_all: boolean; barangays: number[]; note: string }

function BarangayPicker({ all, ids, options, onChange }: { all: boolean; ids: number[]; options: { id: number; name: string }[]; onChange: (all: boolean, ids: number[]) => void }) {
  return (
    <div className="space-y-1.5 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={e => onChange(e.target.checked, ids)} /> Applies to all barangays</label>
      {!all && (
        <div className="grid max-h-36 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2 sm:grid-cols-3">
          {options.map(b => (
            <label key={b.id} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={ids.includes(b.id)} onChange={e => onChange(false, e.target.checked ? [...ids, b.id] : ids.filter(x => x !== b.id))} /> {b.name}</label>
          ))}
        </div>
      )}
    </div>
  )
}

/** LYDO sets up the ten requirements (guidance, who owes them) and their OFFICIAL deadlines. Nothing is overdue unless a deadline is set here. */
function SetupPanel({ barangays }: { barangays: { id: number; name: string }[] }) {
  const qc = useQueryClient()
  const cfgs = useQuery({ queryKey: ['sk-config'], queryFn: () => apiClient.get('/sk-requirements/config/').then(r => r.data as ReqConfig[]) })
  const dls = useQuery({ queryKey: ['sk-deadlines'], queryFn: () => apiClient.get('/sk-requirements/deadlines/').then(r => r.data as DeadlineRow[]) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] }); qc.invalidateQueries({ queryKey: ['sk-config'] }); qc.invalidateQueries({ queryKey: ['sk-deadlines'] }) }
  const err = (e: any) => toast.error(String(e?.response?.data?.detail ?? Object.values(e?.response?.data ?? {}).flat()[0] ?? 'Could not save.'))
  const saveCfg = useMutation({ mutationFn: (c: ReqConfig) => apiClient.patch(`/sk-requirements/config/${c.id}/`, { description: c.description, instructions: c.instructions, is_active: c.is_active, applies_to_all: c.applies_to_all, barangays: c.barangays }), onSuccess: () => { toast.success('Saved'); refresh() }, onError: err })
  const addDl = useMutation({ mutationFn: (d: Record<string, unknown>) => apiClient.post('/sk-requirements/deadlines/', d), onSuccess: () => { toast.success('Deadline set'); refresh() }, onError: err })
  const patchDl = useMutation({ mutationFn: (v: { id: number; body: Record<string, unknown> }) => apiClient.patch(`/sk-requirements/deadlines/${v.id}/`, v.body), onSuccess: refresh, onError: err })
  const delDl = useMutation({ mutationFn: (id: number) => apiClient.delete(`/sk-requirements/deadlines/${id}/`), onSuccess: () => { toast.success('Deadline removed'); refresh() }, onError: err })

  const [edit, setEdit] = useState<ReqConfig | null>(null)
  const year = new Date().getFullYear()
  const [nd, setNd] = useState({ code: 'annual_budget', year, quarter: '', month: '', deadline: '', all: true, ids: [] as number[] })
  const codes = cfgs.data ?? []

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <h2 className="border-b border-gray-100 bg-gray-50 px-5 py-3 text-sm font-semibold text-gray-900">Official deadlines</h2>
        <div className="space-y-3 p-5">
          <p className="text-xs text-gray-600">A requirement is overdue only when a deadline is listed here, applies to the barangay, and has passed. With no deadline, it simply stays Not Yet Submitted.</p>
          <div className="grid gap-2 rounded-xl bg-gray-50 p-3 sm:grid-cols-6">
            <select className="input text-sm sm:col-span-2" value={nd.code} onChange={e => setNd(p => ({ ...p, code: e.target.value, quarter: '', month: '' }))}>
              {codes.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
            <input className="input text-sm" type="number" min={2020} max={2100} value={nd.year} onChange={e => setNd(p => ({ ...p, year: Number(e.target.value) }))} aria-label="Year" />
            {nd.code === 'quarterly_cash' ? (
              <select className="input text-sm" value={nd.quarter} onChange={e => setNd(p => ({ ...p, quarter: e.target.value }))}><option value="">Quarter</option>{[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q}</option>)}</select>
            ) : nd.code === 'monthly_pr' ? (
              <select className="input text-sm" value={nd.month} onChange={e => setNd(p => ({ ...p, month: e.target.value }))}><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
            ) : <span className="self-center text-xs text-gray-500">whole year</span>}
            <input className="input text-sm" type="date" value={nd.deadline} onChange={e => setNd(p => ({ ...p, deadline: e.target.value }))} aria-label="Deadline date" />
            <button type="button" className="btn-primary btn-sm" disabled={!nd.deadline || addDl.isPending || (nd.code === 'quarterly_cash' && !nd.quarter) || (nd.code === 'monthly_pr' && !nd.month) || (!nd.all && nd.ids.length === 0)}
              onClick={() => addDl.mutate({ code: nd.code, year: nd.year, quarter: nd.quarter ? Number(nd.quarter) : null, month: nd.month ? Number(nd.month) : null, deadline: nd.deadline, applies_to_all: nd.all, barangays: nd.ids })}>Set deadline</button>
            <div className="sm:col-span-6"><BarangayPicker all={nd.all} ids={nd.ids} options={barangays} onChange={(all, ids) => setNd(p => ({ ...p, all, ids }))} /></div>
          </div>
          {(dls.data ?? []).length === 0 ? <p className="text-sm text-gray-500">No official deadline has been set. Nothing is overdue.</p> : (
            <ul className="divide-y divide-gray-100">
              {(dls.data ?? []).map(d => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span><strong>{d.label}</strong> {d.year}{d.quarter ? ` Q${d.quarter}` : ''}{d.month ? ` ${MONTHS[d.month - 1]}` : ''}: {fmtDate(d.deadline)} · {d.applies_to_all ? 'all barangays' : `${d.barangays.length} barangay${d.barangays.length === 1 ? '' : 's'}`}{d.is_active ? '' : ' · inactive'}</span>
                  <span className="flex gap-2">
                    <button type="button" className="text-xs font-semibold text-primary-700" onClick={() => patchDl.mutate({ id: d.id, body: { is_active: !d.is_active } })}>{d.is_active ? 'Deactivate' : 'Activate'}</button>
                    <button type="button" className="text-xs font-semibold text-red-600" onClick={async () => { if (await confirmDialog({ title: 'Remove this deadline?', confirmLabel: 'Remove', tone: 'danger' })) delDl.mutate(d.id) }}>Remove</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <h2 className="border-b border-gray-100 bg-gray-50 px-5 py-3 text-sm font-semibold text-gray-900">The ten requirements: guidance and who owes them</h2>
        <ul className="divide-y divide-gray-100">
          {codes.map(c => (
            <li key={c.id} className="space-y-2 px-5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900">{c.label} {!c.is_active && <span className="ml-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">inactive</span>}</p>
                <button type="button" className="text-xs font-semibold text-primary-700" onClick={() => setEdit(edit?.id === c.id ? null : { ...c })}>{edit?.id === c.id ? 'Close' : 'Edit'}</button>
              </div>
              <p className="text-xs text-gray-600">{c.instructions}</p>
              {edit?.id === c.id && (
                <div className="space-y-2 rounded-xl bg-gray-50 p-3">
                  <label className="block text-xs font-semibold text-gray-700">Short description<input className="input mt-1 text-sm" maxLength={1000} value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} /></label>
                  <label className="block text-xs font-semibold text-gray-700">What the SK should submit<textarea className="input mt-1 resize-none text-sm" rows={3} maxLength={2000} value={edit.instructions} onChange={e => setEdit({ ...edit, instructions: e.target.value })} /></label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_active} onChange={e => setEdit({ ...edit, is_active: e.target.checked })} /> This requirement is active</label>
                  <BarangayPicker all={edit.applies_to_all} ids={edit.barangays} options={barangays} onChange={(all, ids) => setEdit({ ...edit, applies_to_all: all, barangays: ids })} />
                  <button type="button" className="btn-primary btn-sm" disabled={saveCfg.isPending} onClick={() => saveCfg.mutate(edit, { onSuccess: () => setEdit(null) })}>Save</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

interface AwaitingDoc { id: number; barangay: string; label: string; submitted_at: string | null; sk_remarks: string; filename: string }

/** The documents SK councils submitted (Annex H, Policies, Minutes, KK Assembly, Linggo ng Kabataan): LYDO opens each one, then approves it or returns it with remarks. */
function OtherDocsQueue({ unread, highlightId }: { unread: Set<string>; highlightId: number | null }) {
  const qc = useQueryClient()
  const [returning, setReturning] = useState<number | null>(null)
  const [remarks, setRemarks] = useState('')
  const q = useQuery({ queryKey: ['sk-other-awaiting'], queryFn: () => apiClient.get('/sk-requirements/requirements/awaiting/').then(r => r.data as AwaitingDoc[]) })
  const decide = useMutation({
    mutationFn: (v: { id: number; decision: 'approve' | 'return'; remarks?: string }) => apiClient.post(`/sk-requirements/requirements/${v.id}/review/`, { decision: v.decision, remarks: v.remarks ?? '' }),
    onSuccess: (_r, v) => {
      toast.success(v.decision === 'approve' ? 'Verified. The SK was notified.' : 'Returned. The SK was notified.')
      setReturning(null); setRemarks('')
      qc.invalidateQueries({ queryKey: ['sk-other-awaiting'] })
      qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] })
    },
    onError: (e: any) => toast.error(String(e?.response?.data?.detail ?? 'Could not save.')),
  })
  const rows = q.data ?? []
  useEffect(() => { if (highlightId && rows.length) document.getElementById(`other-doc-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [highlightId, rows.length])
  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <h2 className="border-b border-gray-100 bg-gray-50 px-5 py-3 text-sm font-semibold text-gray-900">Other documents waiting for review ({rows.length})</h2>
      {rows.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">No other SK document is waiting for review.</p> : (
        <ul className="divide-y divide-gray-100">
          {rows.map(r => (
            <li key={r.id} id={`other-doc-${r.id}`} className={cn('space-y-2 px-5 py-3', [...unread].some(k => k.startsWith(`req:${r.id}:`)) && 'bg-red-50/50', highlightId === r.id && 'ring-2 ring-inset ring-primary-400')}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">{[...unread].some(k => k.startsWith(`req:${r.id}:`)) && <span className="rounded-full bg-red-600 px-1.5 py-px text-[9px] font-extrabold uppercase tracking-wide text-white">New</span>}{r.barangay}: {r.label}</p>
                  <p className="text-xs text-gray-500">Submitted {fmtDate(r.submitted_at)} · {r.filename}</p>
                  {r.sk_remarks && <p className="mt-1 text-xs text-gray-600"><strong>SK remarks:</strong> {r.sk_remarks}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => openPrivateFile(`/api/sk-requirements/requirements/${r.id}/file/`).catch(() => toast.error('Could not open the file'))}>Open file</button>
                  <button type="button" className="btn-primary btn-sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'approve' })}>Verify</button>
                  <button type="button" className="btn-secondary btn-sm text-amber-700" onClick={() => { setReturning(returning === r.id ? null : r.id); setRemarks('') }}>Return</button>
                </div>
              </div>
              {returning === r.id && (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <textarea className="input resize-none text-sm" rows={2} maxLength={1000} placeholder="What must the SK correct? They will read this." value={remarks} onChange={e => setRemarks(e.target.value)} />
                  <button type="button" disabled={remarks.trim().length < 5 || decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'return', remarks })} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Return to the SK</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Queue({ data, loading, onOpen, unread, highlightOther }: { data?: { to_verify: QueueRow[]; ready_to_publish: QueueRow[] }; loading: boolean; onOpen: (r: QueueRow) => void; unread: Set<string>; highlightOther: number | null }) {
  if (loading || !data) return <PageSpinner />
  const Block = ({ title, rows, empty }: { title: string; rows: QueueRow[]; empty: string }) => (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <h2 className="border-b border-gray-100 bg-gray-50 px-5 py-3 text-sm font-semibold text-gray-900">{title} ({rows.length})</h2>
      {rows.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">{empty}</p> : (
        <ul className="divide-y divide-gray-100">
          {[...rows].sort((a, b) => Number(unread.has(`rec:${b.id}`)) - Number(unread.has(`rec:${a.id}`))).map(r => (
            <li key={r.id} className={cn('flex flex-wrap items-center justify-between gap-3 px-5 py-3', unread.has(`rec:${r.id}`) && 'bg-red-50/50')}>
              <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-semibold text-gray-900">{unread.has(`rec:${r.id}`) && <span className="rounded-full bg-red-600 px-1.5 py-px text-[9px] font-extrabold uppercase tracking-wide text-white">New</span>}{r.barangay}: {r.period}</p>
                <p className="text-xs text-gray-500">Submitted {fmtDate(r.submitted_at)} by {r.submitted_by || 'LYDO'} · waiting {r.waiting_days} day{r.waiting_days === 1 ? '' : 's'}{r.is_none_declaration ? ' · NONE FOR THE PERIOD' : ''}</p></div>
              <div className="flex items-center gap-2"><StatusChip status={r.status} /><button type="button" className="btn-primary btn-sm" onClick={() => onOpen(r)}>Review</button></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
  return <div className="space-y-5"><OtherDocsQueue unread={unread} highlightId={highlightOther} /><Block title="Waiting for verification" rows={data.to_verify} empty="Nothing is waiting for verification." />
    <Block title="Verified and ready to publish" rows={data.ready_to_publish} empty="No verified documents are waiting for publication." /></div>
}

/** The usual things LYDO has to tell an SK about a document: one press fills the message, and it can be edited. */
const MESSAGE_PRESETS = [
  ['Wrong document', 'This is not the document we asked for. Please send the correct one.'],
  ['Incomplete', 'The document is incomplete. Please complete it and send it again.'],
  ['Wrong period', 'This document is for a different period. Please check the period and send the right one.'],
  ['Cannot be read', 'The file cannot be opened or read. Please upload it again.'],
]

function Presets({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {MESSAGE_PRESETS.map(([label, text]) => (
        <button key={label} type="button" onClick={() => onPick(text)} className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 transition-colors hover:border-primary-300 hover:text-primary-700">{label}</button>
      ))}
    </div>
  )
}

/** For a period where nothing was sent: remind the SK of that barangay. */
function MissingReminder({ barangay_id, category, year, slot }: { barangay_id: number; category: string; year: number; slot: Slot }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const send = useMutation({
    mutationFn: () => apiClient.post('/compliance/sk/remind/', { barangay: barangay_id, category, year, quarter: slot.quarter ?? '', month: slot.month ?? '', message: message.trim() }).then(r => r.data as { recipients: number }),
    onSuccess: d => { toast.success(d.recipients ? 'The reminder was sent to the SK.' : 'No SK official of this barangay has an account yet, so nobody was told.'); setOpen(false); setMessage('') },
    onError: e => toast.error(apiMessage(e)),
  })
  return (
    <div className="mt-2 text-sm">
      <p className="text-gray-400">Nothing submitted for this period.</p>
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setMessage(`Please send ${slot.label}.`) }} className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-primary-700 hover:underline"><BellRing size={13} /> Remind the SK</button>
      ) : (
        <div className="mt-2 space-y-2 rounded-xl bg-gray-50 p-3">
          <textarea className="input text-sm" rows={2} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary btn-sm" disabled={message.trim().length < 5 || send.isPending} onClick={() => send.mutate()}><BellRing size={13} /> {send.isPending ? 'Sending…' : 'Send reminder'}</button>
          </div>
        </div>
      )}
    </div>
  )
}

function DetailModal({ barangay_id, barangay, category, year, focusRecord, onClose }: { barangay_id: number; barangay: string; category: string; year: number; focusRecord?: number | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['sk-compliance-detail', barangay_id, category, year],
    queryFn: () => apiClient.get('/compliance/sk/slots/', { params: { barangay: barangay_id, category, year } }).then(r => r.data as Detail),
  })
  const [hist, setHist] = useState<number | null>(null)
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`${barangay} ${category}`}>
      <div className="my-6 w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div><h2 className="text-lg font-bold text-gray-900">{barangay}</h2><p className="text-sm font-medium text-gray-700">{q.data?.label ?? ''} · {year}</p>
            {q.data?.description && <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-500">{q.data.description}</p>}</div>
          <button type="button" aria-label="Close" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100" onClick={onClose}><X size={18} /></button>
        </div>
        {q.isLoading ? <PageSpinner /> : q.isError || !q.data ? <p className="text-sm text-red-600">Could not load.</p> : (
          <ul className="space-y-3">
            {q.data.slots.map((s, i) => (
              <li key={i} ref={el => { if (el && focusRecord && s.current?.id === focusRecord) el.scrollIntoView({ block: 'center' }) }}
                className={cn('rounded-xl border p-4', focusRecord && s.current?.id === focusRecord ? 'border-primary-400 bg-primary-50/40 ring-2 ring-primary-300' : 'border-gray-200')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="font-semibold text-gray-900">{s.label}</p>
                    <p className="text-xs text-gray-500">{s.deadline ? `Deadline ${fmtDate(s.deadline)}` : 'No deadline set'}{s.late ? ' · submitted late' : ''}</p></div>
                  <StatusChip status={s.status} />
                </div>
                {s.current ? <Review rec={s.current} category={category} onDone={() => q.refetch()} /> : <MissingReminder barangay_id={barangay_id} category={category} year={year} slot={s} />}
                {s.history.length > 1 && (
                  <div className="mt-2"><button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline" onClick={() => setHist(hist === i ? null : i)}><History size={12} /> History ({s.history.length})</button>
                    {hist === i && <ul className="mt-1.5 space-y-1 rounded-lg bg-gray-50 p-2.5 text-xs">{s.history.map(h => (
                      <li key={h.id} className="flex flex-wrap items-center gap-2"><StatusChip status={h.status} /> {fmtDate(h.submitted_at)}{h.review_remarks ? ` · ${h.review_remarks}` : ''}
                        {h.has_file && <button type="button" className="font-semibold text-primary-700 hover:underline" onClick={() => downloadWithLogin(`/compliance/sk/records/${h.id}/file/`, h.filename).catch(e => toast.error(apiMessage(e)))}>Download</button>}</li>))}</ul>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {(category === 'cbydp' || category === 'abyip' || category === 'annual_budget') && (
          <p className="mt-4 text-xs text-gray-500">The SK uploads this document in the SK Requirements page of their account. You can also record it for them under <Link to="/admin/sk-compliance?tab=other" onClick={onClose} className="font-semibold text-primary-700 hover:underline">Other requirements</Link>.</p>
        )}
      </div>
    </div>
  )
}

function Review({ rec, category, onDone }: { rec: Rec; category: string; onDone: () => void }) {
  const qc = useQueryClient()
  const [remarks, setRemarks] = useState('')
  const [description, setDescription] = useState(rec.description)
  const [meta, setMeta] = useState({ year: String(rec.year), period_end_year: rec.period_end_year ? String(rec.period_end_year) : '', total_amount: rec.total_amount ?? '' })
  const act = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.post(`/compliance/sk/records/${rec.id}/review/`, body).then(r => r.data),
    onSuccess: (_d, b) => {
      toast.success({ start: 'Review started.', verify: 'Verified.', return: 'Returned for correction.', publish: 'Published on the FPDPB.', unpublish: 'Removed from the FPDPB.', update: 'Saved.', remind: 'Your message was sent to the SK.', remove: 'The document was removed. The SK was told why.' }[String(b.action)] ?? 'Done.')
      qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] }); qc.invalidateQueries({ queryKey: ['sk-compliance-queue'] })
      onDone()
    },
    onError: e => toast.error(apiMessage(e)),
  })
  const go = async (action: string, confirm?: string, extra: Record<string, unknown> = {}) => {
    if (confirm && !(await confirmDialog({ title: confirm, confirmLabel: 'Yes, continue', tone: 'primary' }))) return
    act.mutate({ action, remarks, description, ...extra })
  }
  const existing = category === 'cbydp' || category === 'abyip' || category === 'annual_budget'
  const st = rec.status
  return (
    <div className="mt-3 space-y-3 border-t border-gray-100 pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
        <StatusChip status={st} />
        <span>Submitted {fmtDate(rec.submitted_at)}{rec.submitted_by ? ` by ${rec.submitted_by}` : ''}</span>
        {rec.reviewed_by && <span>· reviewed by {rec.reviewed_by} on {fmtDate(rec.reviewed_at)}</span>}
        {rec.is_none_declaration && <span className="font-bold tracking-wide text-gray-800">NONE FOR THE PERIOD</span>}
        {rec.via_existing_requirement && <span className="rounded bg-primary-50 px-1.5 py-0.5 text-primary-800">from SK Requirements</span>}
      </div>
      {rec.review_remarks && <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700"><strong>Remarks:</strong> {rec.review_remarks}</p>}
      <div className="flex flex-wrap gap-2">
        {rec.has_file && <button type="button" className="btn-secondary btn-sm" onClick={() => downloadWithLogin(`/compliance/sk/records/${rec.id}/file/`, rec.filename).catch(e => toast.error(apiMessage(e)))}><Download size={13} /> Download</button>}
      </div>

      {existing && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="text-xs font-semibold text-gray-500">{category === 'cbydp' ? 'Valid from (year)' : 'Reporting year'}<input className="input mt-1 py-1.5 text-sm" value={meta.year} onChange={e => setMeta({ ...meta, year: e.target.value })} /></label>
          {category === 'cbydp' && <label className="text-xs font-semibold text-gray-500">Valid until (year)<input className="input mt-1 py-1.5 text-sm" value={meta.period_end_year} onChange={e => setMeta({ ...meta, period_end_year: e.target.value })} /></label>}
          {category === 'annual_budget' && <label className="text-xs font-semibold text-gray-500">Total approved budget (₱)<input className="input mt-1 py-1.5 text-sm" inputMode="decimal" value={meta.total_amount} onChange={e => setMeta({ ...meta, total_amount: e.target.value })} /></label>}
          <button type="button" className="btn-secondary btn-sm self-end" disabled={act.isPending} onClick={() => go('update', undefined, { year: meta.year, ...(category === 'cbydp' ? { period_end_year: meta.period_end_year || meta.year } : {}), ...(category === 'annual_budget' ? { total_amount: meta.total_amount } : {}) })}>Save details</button>
        </div>
      )}

      <div><label className="text-xs font-semibold text-gray-500">Message to the SK <span className="font-normal text-gray-400">(needed to send a message, return or remove; never shown to the public)</span></label>
        <textarea className="input mt-1 text-sm" rows={2} maxLength={2000} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Say what is wrong or missing" />
        <Presets onPick={setRemarks} /></div>
      {(st === 'verified' || st === 'published') && (
        <div><label className="text-xs font-semibold text-gray-500">Public description <span className="font-normal text-gray-400">(shown on the FPDPB)</span></label>
          <input className="input mt-1 text-sm" maxLength={3000} value={description} onChange={e => setDescription(e.target.value)} /></div>
      )}
      <div className="flex flex-wrap gap-2">
        {st === 'submitted' && <button type="button" className="btn-secondary btn-sm" disabled={act.isPending} onClick={() => go('start')}><Search size={13} /> Start review</button>}
        {(st === 'submitted' || st === 'under_verification') && <button type="button" className="btn-primary btn-sm" disabled={act.isPending} onClick={() => go('verify', 'Verify this document? You have checked it.')}><ShieldCheck size={13} /> Verify</button>}
        {(st === 'submitted' || st === 'under_verification' || st === 'verified') && <button type="button" className="btn-secondary btn-sm text-orange-700" disabled={act.isPending || !remarks.trim()} title={remarks.trim() ? undefined : 'Write the remarks first'} onClick={() => go('return', 'Return this document to the SK for correction?')}><RotateCcw size={13} /> Return for correction</button>}
        {st === 'verified' && <button type="button" className="btn-primary btn-sm" disabled={act.isPending} onClick={() => go('publish', 'Publish this document on the public FPDPB? Anyone will be able to see it.')}><Globe2 size={13} /> Approve and publish</button>}
        {st === 'published' && <button type="button" className="btn-secondary btn-sm" disabled={act.isPending} onClick={() => go('unpublish', 'Remove this document from the public FPDPB?')}>Unpublish</button>}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-dashed border-gray-200 pt-3">
        <button type="button" className="btn-secondary btn-sm" disabled={act.isPending || remarks.trim().length < 5} title={remarks.trim().length < 5 ? 'Write the message first' : 'Tell the SK what is wrong or missing. The status does not change.'}
          onClick={() => go('remind')}><BellRing size={13} /> Send message to the SK</button>
        <button type="button" className="btn-secondary btn-sm text-red-700" disabled={act.isPending || remarks.trim().length < 3} title={remarks.trim().length < 3 ? 'Write why it is removed first' : 'Delete this submission and its file'}
          onClick={() => go('remove', st === 'published' ? 'Delete this document for good? It is public now: it also leaves the FPDPB.' : 'Delete this submission for good?')}><Trash2 size={13} /> Remove document</button>
      </div>
    </div>
  )
}
