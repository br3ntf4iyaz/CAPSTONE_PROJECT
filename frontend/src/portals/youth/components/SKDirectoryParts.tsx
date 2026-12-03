import { countOf, plural } from '@/utils/plural'
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, MessageSquare, Search, Sparkles, Trophy, Users } from 'lucide-react'
import MapLink from '@/components/ui/MapLink'
import { AnimatedNumber } from '@/components/charts'
import { cn } from '@/utils'
import { useMyChecklist } from './RequirementSubmit'

/** The pieces of the SK Barangay Directory: a ring that fills like water, the status of a council, the hero, your own council, the podium, the deadlines. */

export interface DirBarangay {
  id: number
  barangay_name: string
  sk_chairperson: string
  logo_url: string | null
  group_photo_url?: string | null
  submitted_count: number
  pending_count: number
  overdue_count: number
}

export const pctOf = (b: DirBarangay) => {
  const total = b.submitted_count + b.pending_count + b.overdue_count
  if (total <= 0 || b.submitted_count <= 0) return 0
  if (b.submitted_count === total) return 100
  return Math.min(99, Math.max(1, Math.round((b.submitted_count / total) * 100)))
}

export type CouncilStatus = 'full' | 'overdue' | 'progress' | 'notstarted'
export const statusOf = (b: DirBarangay): CouncilStatus =>
  pctOf(b) >= 100 ? 'full' : b.overdue_count > 0 ? 'overdue' : b.submitted_count > 0 ? 'progress' : 'notstarted'

// Every council keeps the navy of the brand; the STATUS is told by the colour of its water, its chip and the edge of the card (never by greying a card out)
export const STATUS_LOOK: Record<CouncilStatus, { label: string; chip: string; water: string; water2: string; card: string; edge: string; bar: string; glow: string }> = {
  full:       { label: 'Fully Compliant', chip: 'bg-emerald-100 text-emerald-800 ring-emerald-300', water: '#34d399', water2: '#10b981', card: 'from-emerald-700 via-primary-800 to-primary-900', edge: 'border-l-emerald-400', bar: 'bg-emerald-400', glow: 'hover:shadow-emerald-500/30' },
  overdue:    { label: 'Overdue',         chip: 'bg-red-100 text-red-800 ring-red-300',             water: '#f87171', water2: '#ef4444', card: 'from-primary-600 via-primary-700 to-primary-900', edge: 'border-l-red-500', bar: 'bg-red-500', glow: 'hover:shadow-red-500/30' },
  progress:   { label: 'On Track',        chip: 'bg-amber-100 text-amber-800 ring-amber-300',       water: '#fcd116', water2: '#fbbf24', card: 'from-primary-600 via-primary-700 to-primary-900', edge: 'border-l-accent-400', bar: 'bg-accent-400', glow: 'hover:shadow-amber-400/40' },
  notstarted: { label: 'Not Started',     chip: 'bg-primary-50 text-primary-800 ring-primary-200',  water: '#adc3e8', water2: '#7fa1d7', card: 'from-primary-600 via-primary-700 to-primary-900', edge: 'border-l-primary-300', bar: 'bg-primary-300', glow: 'hover:shadow-primary-400/30' },
}

export function StatusChip({ status, className }: { status: CouncilStatus; className?: string }) {
  const l = STATUS_LOOK[status]
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold ring-1', l.chip, className)}>{l.label}</span>
}

/** A round gauge that fills like water to the percent, with two waves on top that keep moving. */
export function WaveRing({ pct, size = 64, status, tone = 'dark' }: { pct: number; size?: number; status: CouncilStatus; tone?: 'dark' | 'light' }) {
  const uid = useId().replace(/:/g, '')
  const [level, setLevel] = useState(100)
  useEffect(() => {
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setLevel(94 - (88 * pct) / 100)))
    return () => cancelAnimationFrame(t)
  }, [pct])
  const look = STATUS_LOOK[status]
  const wave = 'M 0 0 q 12.5 -6 25 0 t 25 0 t 25 0 t 25 0 t 25 0 t 25 0 t 25 0 t 25 0 V 140 H 0 Z'
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${pct}% compliant`} className="flex-shrink-0 drop-shadow-md">
      <defs>
        <clipPath id={`${uid}c`}><circle cx="50" cy="50" r="44" /></clipPath>
        <linearGradient id={`${uid}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={look.water} /><stop offset="1" stopColor={look.water2} /></linearGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill={tone === 'light' ? '#eef3fb' : 'rgba(255,255,255,0.10)'} stroke={tone === 'light' ? '#cbd5e1' : 'rgba(255,255,255,0.55)'} strokeWidth="2.5" />
      <g clipPath={`url(#${uid}c)`}>
        <g style={{ transform: `translateY(${level}px)`, transition: 'transform 1.6s cubic-bezier(.2,.8,.2,1)' }}>
          <path d={wave} fill={look.water2} opacity="0.55" transform="translate(0 -2)">
            <animateTransform attributeName="transform" type="translate" from="-50 -2" to="0 -2" dur="3.6s" repeatCount="indefinite" />
          </path>
          <path d={wave} fill={`url(#${uid}g)`} opacity="0.95">
            <animateTransform attributeName="transform" type="translate" from="0 0" to="-50 0" dur="2.4s" repeatCount="indefinite" />
          </path>
        </g>
      </g>
      <text x="50" y="58" textAnchor="middle" fontSize="26" fontWeight="800" fill={tone === 'light' ? '#0b2a5b' : '#fff'} stroke={tone === 'light' ? 'rgba(255,255,255,0.9)' : 'rgba(0,20,70,0.55)'} strokeWidth="3.5" paintOrder="stroke" style={{ fontFamily: 'inherit' }}>{pct}%</text>
    </svg>
  )
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Hero
// ------------------------------------------------------------------------------------------------------------------------------------

export function DirectoryHero({ barangays, loading }: { barangays: DirBarangay[]; loading: boolean }) {
  const pcts = barangays.map(pctOf)
  const full = pcts.filter(v => v >= 100).length
  const avg = pcts.length ? Math.round(pcts.reduce((a, v) => a + v, 0) / pcts.length) : 0
  const submitted = barangays.filter(b => b.submitted_count > 0).length
  return (
    <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 p-7 text-white shadow-xl shadow-primary-900/15 sm:p-9">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-10 h-72 w-72 rounded-full bg-accent-400/20 blur-3xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="max-w-xl">
          <p className="eyebrow-on-dark mb-2 flex flex-wrap items-center gap-x-3 gap-y-1"><span className="inline-flex items-center gap-1.5"><Users size={13} /> Sangguniang Kabataan</span><span className="text-[11px] font-medium normal-case tracking-normal text-primary-100/80">Not listed? Coordinate with LYDO.</span></p>
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">SK Barangay Directory</h1>
          <p className="mt-2 text-base text-primary-100">The SK council of every barangay of Lucena, and how complete their requirements are.</p>
          {!loading && barangays.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-3">
              {([[barangays.length, plural(barangays.length, 'Barangay')], [full, 'Fully compliant'], [submitted, 'Already submitted']] as [number, string][]).map(([n, l]) => (
                <div key={l} className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur">
                  <AnimatedNumber value={n} className="block font-display text-2xl font-extrabold leading-none text-accent-300" />
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-primary-100">{l}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        {!loading && barangays.length > 0 && (
          <div className="neon-flame flex items-center gap-4 p-6">
            <WaveRing pct={avg} size={104} status={avg >= 100 ? 'full' : avg > 0 ? 'progress' : 'notstarted'} />
            <div className="max-w-[10rem]">
              <p className="font-display text-base font-bold leading-tight">City average</p>
              <p className="mt-1 text-xs leading-5 text-primary-100">{submitted === 0 ? 'No barangay has submitted a requirement yet.' : `${submitted} of ${countOf(barangays.length, 'barangay')} ${plural(submitted, 'has', 'have')} submitted something.`}</p>
            </div>
          </div>
        )}
      </div>
    </header>
  )
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Your own council
// ------------------------------------------------------------------------------------------------------------------------------------

const daysUntil = (iso: string) => Math.ceil((new Date(iso + (iso.length <= 10 ? 'T23:59:59' : '')).getTime() - Date.now()) / 86_400_000)

export function Countdown({ iso }: { iso: string }) {
  const d = daysUntil(iso)
  const [cls, text] = d < 0 ? ['bg-red-100 text-red-800', `Overdue by ${-d} day${d === -1 ? '' : 's'}`] : d === 0 ? ['bg-red-100 text-red-800', 'Due today'] : d <= 7 ? ['bg-amber-100 text-amber-800', `${d} day${d === 1 ? '' : 's'} left`] : ['bg-slate-100 text-slate-700', `${d} days left`]
  return <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-extrabold', cls)}>{text}</span>
}

export function YourCouncilCard({ b, rank, ranked, total, isSK, onViewProfile, onFeedback }: {
  b: DirBarangay & { requirements?: unknown[] }; rank?: number; ranked: number; total: number; isSK: boolean
  onViewProfile: () => void; onFeedback?: () => void
}) {
  const pct = pctOf(b)
  const status = statusOf(b)
  const mine = useMyChecklist(isSK)
  // every requirement that LYDO has not verified yet counts (monitored or not), so this agrees with "x of 10 verified"
  const open = (mine.data?.requirements ?? []).filter(r => r.status !== 'verified')
  const next = [...open].filter(r => r.due_date).sort((a, c) => (a.due_date! < c.due_date! ? -1 : 1))[0]
  const left = isSK ? open.length : b.pending_count + b.overdue_count
  const all = b.submitted_count + b.pending_count + b.overdue_count
  const done = b.submitted_count
  const everything = left === 0 && pct >= 100
  return (
    <section aria-label="Your SK council" className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 p-6 text-white shadow-2xl shadow-primary-900/25 ring-1 ring-primary-300/30 sm:p-7">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
      <div aria-hidden className="pointer-events-none absolute -left-10 -top-16 h-56 w-56 rounded-full bg-accent-400/15 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-6 lg:flex-nowrap">
        {/* the ring; at 0% it breathes and says where to start */}
        <div className="flex flex-col items-center gap-2">
          <div className={pct === 0 ? 'sk-ring-breathe' : undefined}><WaveRing pct={pct} size={150} status={status} /></div>
          {pct === 0 && <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-accent-300">Start here</p>}
        </div>

        <div className="min-w-0 flex-1" style={{ minWidth: '15rem' }}>
          <p className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-widest text-accent-300">
            <Sparkles size={13} /> {isSK ? 'Your SK council' : 'Your barangay'} <StatusChip status={status} />
            {rank
              ? <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[11px] font-bold normal-case tracking-normal text-white"><Trophy size={11} className="text-accent-300" /> #{rank} of {ranked}</span>
              : <span className="inline-flex items-center rounded-full bg-white/10 px-2 py-1 text-[11px] font-semibold normal-case tracking-normal text-primary-100">Be the first of {total}</span>}
          </p>
          <h2 className="mt-1 font-display text-2xl font-extrabold leading-tight sm:text-3xl"><MapLink place={b.barangay_name}>{b.barangay_name}</MapLink></h2>
          {b.sk_chairperson && (
            <div className="mt-2">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-accent-300">SK Chairperson</p>
              <p className="font-display text-xl font-bold leading-tight text-white sm:text-2xl">{b.sk_chairperson}</p>
            </div>
          )}

          {/* What to do next: one box, with how far along the council is */}
          <div className="mt-4 rounded-2xl bg-white/10 p-3.5 text-sm backdrop-blur">
            {everything ? (
              <p className="flex items-center gap-2 font-bold"><CheckCircle2 size={16} className="text-emerald-300" /> Every requirement is complete. Well done!</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-bold"><ClipboardList size={16} className="text-accent-300" /> {left} requirement{left === 1 ? '' : 's'} still to complete</p>
                  <span className="text-xs font-semibold text-primary-100">{done} of {all || left} verified</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-gradient-to-r from-accent-400 to-emerald-300 transition-all duration-700" style={{ width: `${all ? Math.max(done === 0 ? 0 : 4, Math.round((done / all) * 100)) : 0}%` }} /></div>
                {isSK && next?.due_date && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-primary-100">Next deadline: <strong className="text-white">{next.label}</strong> <Countdown iso={next.due_date} /></p>
                )}
                {isSK && !next && open.length > 0 && <p className="mt-2 text-primary-100">Open your compliance page to see each one and upload it.</p>}
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {isSK && <Link to="/sk-compliance" className="inline-flex items-center gap-1.5 rounded-full bg-accent-400 px-4 py-2 text-xs font-extrabold text-primary-900 shadow-lg transition hover:bg-accent-300">Upload requirements</Link>}
            <button type="button" onClick={onViewProfile} className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"><Users size={13} /> {isSK ? 'Manage officials and photos' : 'View SK officials'}</button>
            {onFeedback && <button type="button" onClick={onFeedback} className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"><MessageSquare size={13} /> Send feedback to your SK</button>}
          </div>
        </div>

        {/* The picture of the council fills the right side; without one, the requirements of the SK council */}
        {b.group_photo_url ? (
          <button type="button" onClick={onViewProfile} aria-label="Open the SK officials" className="group hidden w-72 shrink-0 self-center overflow-hidden rounded-3xl shadow-xl shadow-black/30 lg:block xl:w-80">
            <img src={b.group_photo_url} alt={`${b.barangay_name} SK council`} className="block h-auto w-full transition-transform duration-500 group-hover:scale-[1.03]" />
          </button>
        ) : isSK && (mine.data?.requirements?.length ?? 0) > 0 ? (
          <ul className="hidden w-72 shrink-0 space-y-1.5 rounded-3xl bg-white/10 p-4 text-xs backdrop-blur lg:block">
            <p className="mb-1 text-[11px] font-extrabold uppercase tracking-widest text-accent-300">Your requirements</p>
            {mine.data!.requirements.slice(0, 6).map(r => (
              <li key={`${r.type}-${r.id ?? ''}`} className="flex items-center justify-between gap-2">
                <span className="truncate text-primary-50">{r.label}</span>
                <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', r.status === 'verified' ? 'bg-emerald-400' : r.status === 'overdue' ? 'bg-red-400' : r.status === 'submitted' ? 'bg-amber-300' : 'bg-white/30')} title={r.status} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Podium
// ------------------------------------------------------------------------------------------------------------------------------------

export function Podium<T extends DirBarangay>({ top, onOpen }: { top: T[]; onOpen: (b: T) => void }) {
  if (top.length === 0) {
    return (
      <div className="flex items-center gap-4 rounded-3xl border border-dashed border-primary-200 bg-primary-50/50 p-5">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-accent-400 text-primary-900"><Trophy size={22} /></span>
        <div>
          <p className="font-display text-base font-bold text-primary-900">No barangay has submitted yet</p>
          <p className="text-sm text-ink-600">The most compliant barangays will stand here once the first requirements are verified. Be the first!</p>
        </div>
      </div>
    )
  }
  const order = [top[1], top[0], top[2]].filter(Boolean) as T[]
  const MEDAL: Record<number, { name: string; grad: string; h: string; ring: string }> = {
    1: { name: 'Gold', grad: 'from-amber-300 to-amber-500', h: 'h-28', ring: 'ring-amber-300' },
    2: { name: 'Silver', grad: 'from-slate-200 to-slate-400', h: 'h-20', ring: 'ring-slate-300' },
    3: { name: 'Bronze', grad: 'from-orange-300 to-orange-600', h: 'h-14', ring: 'ring-orange-300' },
  }
  return (
    <section aria-label="Most compliant barangays" className="rounded-3xl border border-amber-200 bg-gradient-to-b from-amber-50 to-white p-5">
      <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-primary-900"><Trophy size={18} className="text-amber-500" /> Most Compliant Barangays</h2>
      <div className="mx-auto flex max-w-xl items-end justify-center gap-3">
        {order.map(b => {
          const rank = top.indexOf(b) + 1
          const m = MEDAL[rank]
          return (
            <button key={b.id} type="button" onClick={() => onOpen(b)} className="group flex min-w-0 max-w-[10rem] flex-1 flex-col items-center text-center">
              <WaveRing pct={pctOf(b)} size={rank === 1 ? 84 : 68} status={statusOf(b)} />
              <p className="mt-2 w-full truncate text-sm font-extrabold text-primary-900 group-hover:underline">{b.barangay_name}</p>
              <p className="w-full truncate text-[11px] font-medium text-ink-500">{b.sk_chairperson || ' '}</p>
              <div className={cn('mt-2 flex w-full items-start justify-center rounded-t-2xl bg-gradient-to-b pt-2 text-white shadow-inner ring-2', m.grad, m.h, m.ring)}>
                <span className="font-display text-2xl font-extrabold drop-shadow">{rank}</span>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Deadlines (for an SK official: the requirements of their own council with a countdown)
// ------------------------------------------------------------------------------------------------------------------------------------

export function DeadlinesPanel({ enabled }: { enabled: boolean }) {
  const mine = useMyChecklist(enabled)
  if (!enabled) return null
  const rows = (mine.data?.requirements ?? []).filter(r => r.status !== 'verified' && r.due_date).sort((a, c) => (a.due_date! < c.due_date! ? -1 : 1)).slice(0, 6)
  return (
    <section aria-label="Your deadlines" className="rounded-3xl border border-primary-100 bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 font-display text-base font-bold text-primary-900"><CalendarClock size={16} className="text-primary-600" /> Your Deadlines</h2>
      {mine.isLoading ? (
        <p className="mt-3 text-xs text-ink-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 size={16} /> No deadline is waiting.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map(r => (
            <li key={`${r.type}-${r.id ?? ''}`} className="rounded-2xl bg-ink-50 p-2.5">
              <p className="text-sm font-semibold leading-snug text-ink-900">{r.label}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-600">{new Date(r.due_date!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })} <Countdown iso={r.due_date!} /></p>
            </li>
          ))}
        </ul>
      )}
      <Link to="/sk-compliance" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary-700 hover:underline"><AlertTriangle size={12} /> Open my compliance page</Link>
    </section>
  )
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Search, filter chips and sort
// ------------------------------------------------------------------------------------------------------------------------------------

export type Chip = 'all' | CouncilStatus
export type SortKey = 'compliance' | 'name' | 'help'

export function FilterBar({ search, onSearch, onEnter, hint, chip, onChip, counts, sort, onSort }: {
  search: string; onSearch: (v: string) => void; onEnter?: () => void; hint?: string; chip: Chip; onChip: (c: Chip) => void; counts: Record<Chip, number>; sort: SortKey; onSort: (s: SortKey) => void
}) {
  const chips: [Chip, string][] = [['all', 'All'], ['full', 'Fully compliant'], ['progress', 'In progress'], ['overdue', 'Overdue'], ['notstarted', 'Not started']]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[14rem] flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500" />
          <input type="text" placeholder="Search by barangay or chairperson…" aria-label="Search by barangay or chairperson" value={search} onChange={e => onSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }} className="input w-full rounded-2xl pl-10" />
          {hint && <p className="mt-1 pl-1 text-[11px] text-ink-500">Press <kbd className="rounded border border-ink-200 bg-ink-50 px-1 font-sans text-[10px] font-semibold text-ink-700">Enter</kbd> to open {hint}</p>}
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-600">Sort by
          <select value={sort} onChange={e => onSort(e.target.value as SortKey)} className="input w-auto py-2 text-sm">
            <option value="compliance">Most compliant first</option>
            <option value="help">Needs help first</option>
            <option value="name">Barangay name (A to Z)</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {chips.map(([k, l]) => (
          <button key={k} type="button" onClick={() => onChip(k)} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition',
            chip === k ? 'border-primary-700 bg-primary-700 text-white shadow' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>
            {l} <span className={cn('rounded-full px-1.5 text-[11px]', chip === k ? 'bg-white/25' : 'bg-ink-100 text-ink-600')}>{counts[k]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
