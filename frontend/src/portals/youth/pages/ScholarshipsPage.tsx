import { useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Award, Search, X, ExternalLink, BookOpen,
  Calendar, DollarSign, Users, ChevronRight, Filter,
  AlertCircle,
} from 'lucide-react'
import { cn, toArray } from '@/utils'
import { EmptyState } from '@/components/ui/EmptyState'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'
import { prefStorage } from '@/lib/consent'
import apiClient from '@/api/client'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Scholarship {
  id: number
  title: string
  provider: string
  provider_type: string
  coverage: string
  amount: string
  deadline: string
  slots: string
  description: string
  requirements: string[]
  application_url: string
  is_featured: boolean
  category: string
  eligibility?: string[]
  instructions?: string
  requires_gwa?: boolean
  opens_on?: string | null
  closes_on?: string | null
  is_sample?: boolean
  application_status?: 'open' | 'closing_soon' | 'closed' | 'not_yet_open'
  document_requirements?: { key: string; label: string; required: boolean }[]
}

// ── Constants ─────────────────────────────────────────────────────────────────

const CATEGORIES = [
  { value: '',                 label: 'All Scholarships' },
  { value: 'tuition',          label: 'Tuition Grants' },
  { value: 'stem',             label: 'STEM / Science' },
  { value: 'vocational',       label: 'Vocational / TESDA' },
  { value: 'youth_leadership', label: 'Youth Leadership' },
  { value: 'board_exam',       label: 'Board Exam Review' },
  { value: 'private',          label: 'Private Sector' },
  { value: 'loan',             label: 'Educational Loans' },
  { value: 'assistance',       label: 'Financial Assistance' },
]

const TYPE_LABELS: Record<string, string> = {
  government:       'Government',
  local_government: 'Local Government',
  private:          'Private',
  ngo:              'NGO',
}

const TYPE_COLORS: Record<string, string> = {
  government:       'bg-primary-100 text-primary-800',
  local_government: 'bg-green-100 text-green-800',
  private:          'bg-purple-100 text-purple-800',
  ngo:              'bg-gray-100 text-gray-700',
}

const ROLLING_DEADLINES = new Set(['Rolling', 'Per semester', 'Per batch', 'Rolling — anytime'])

function isDeadlinePassed(deadline: string): boolean {
  if (!deadline || ROLLING_DEADLINES.has(deadline)) return false
  return new Date(deadline).getTime() < Date.now()
}

function isDeadlineSoon(deadline: string): boolean {
  if (!deadline || ROLLING_DEADLINES.has(deadline)) return false
  const diff = new Date(deadline).getTime() - Date.now()
  return diff > 0 && diff < 30 * 24 * 60 * 60 * 1000
}

function isClosed(s: Scholarship): boolean {
  return s.application_status === 'closed' || s.application_status === 'not_yet_open' || isDeadlinePassed(s.deadline)
}
function isSoon(s: Scholarship): boolean {
  return s.application_status === 'closing_soon' || isDeadlineSoon(s.deadline)
}
/** Government (national and city) / NGO / Private, used by the boxes at the top. */
function groupOf(s: Scholarship): 'government' | 'ngo' | 'private' {
  if (s.provider_type === 'government' || s.provider_type === 'local_government') return 'government'
  return s.provider_type === 'ngo' ? 'ngo' : 'private'
}
function fmtDate(d?: string | null): string {
  return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : ''
}
const STATUS_CHIP: Record<string, { label: string; cls: string }> = {
  open:         { label: 'Open',         cls: 'bg-emerald-100 text-emerald-800' },
  closing_soon: { label: 'Closing Soon', cls: 'bg-amber-100 text-amber-800' },
  closed:       { label: 'Closed',       cls: 'bg-ink-100 text-ink-600' },
  not_yet_open: { label: 'Opens soon',   cls: 'bg-blue-100 text-blue-800' },
}

// ── Detail Drawer ─────────────────────────────────────────────────────────────

function ScholarshipDetailDrawer({
  s, onClose,
}: {
  s: Scholarship
  onClose: () => void
}) {
  const passed = isClosed(s)

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-primary-950/60 backdrop-blur-sm px-0 sm:px-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:rounded-2xl sm:max-w-xl max-h-[92vh] overflow-y-auto shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10">
        <div className="relative bg-gradient-to-br from-primary-600 to-primary-800 text-white px-6 py-4 flex items-start justify-between gap-4">
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
          <div className="relative flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className={cn('text-xs font-semibold px-2.5 py-0.5 rounded-full', TYPE_COLORS[s.provider_type] ?? 'bg-gray-100 text-gray-700')}>
                {TYPE_LABELS[s.provider_type] ?? s.provider_type}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white leading-snug">{s.title}</h2>
            <p className="text-sm text-primary-100 mt-0.5">{s.provider}</p>
          </div>
          <div className="relative flex items-center gap-1.5 flex-shrink-0">
            <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="ph-stripe h-1 w-full" />
        </div>

        {/* Meta grid */}
        <div className="px-6 py-4 border-b border-primary-100 bg-primary-50/50 grid grid-cols-2 gap-3">
          <div className="bg-green-50 border border-green-200 rounded-xl p-3">
            <p className="text-[10px] font-semibold text-green-700 uppercase tracking-wider mb-1">Coverage</p>
            <p className="text-sm font-semibold text-green-800">{s.coverage}</p>
            <p className="text-xs text-green-700 mt-0.5">{s.amount}</p>
          </div>
          <div className="bg-white border border-primary-200 rounded-xl p-3">
            <p className="text-[10px] font-bold text-primary-700 uppercase tracking-wider mb-1">Slots</p>
            <p className="text-sm font-bold text-primary-900">{s.slots}</p>
            <p className={cn('text-xs mt-0.5', passed ? 'text-red-600' : isSoon(s) ? 'text-amber-600 font-medium' : 'text-primary-700')}>
              {passed ? (s.application_status === 'not_yet_open' ? `Opens ${fmtDate(s.opens_on)}` : 'Applications closed')
                : s.closes_on ? `Closes ${fmtDate(s.closes_on)}` : s.deadline ? `Deadline: ${s.deadline}` : 'Open'}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5">
          {s.description && (
            <div>
              <h3 className="text-sm font-bold text-primary-900 mb-2 flex items-center gap-1.5 border-l-4 border-primary-500 pl-2">
                <BookOpen size={14} className="text-primary-600" /> About this scholarship
              </h3>
              <p className="text-sm text-gray-600 leading-relaxed">{s.description}</p>
            </div>
          )}
          {s.is_sample && (
            <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
              Sample record for system demonstration. The details here are not verified information.
            </p>
          )}
          {(s.eligibility?.length ?? 0) > 0 && (
            <div>
              <h3 className="text-sm font-bold text-primary-900 mb-2 flex items-center gap-1.5 border-l-4 border-primary-500 pl-2">
                <Users size={14} className="text-primary-600" /> Eligibility
              </h3>
              <ul className="list-disc rounded-xl border border-primary-100 bg-primary-50/50 py-3 pl-8 pr-3 space-y-1 text-sm text-ink-800">
                {s.eligibility!.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}
          {(s.document_requirements?.length ?? 0) > 0 && (
            <div>
              <h3 className="text-sm font-bold text-primary-900 mb-2 border-l-4 border-primary-500 pl-2">Required documents</h3>
              <ul className="space-y-2 rounded-xl border border-primary-100 bg-primary-50/50 p-3 text-sm text-ink-800">
                {s.document_requirements!.map(d => (
                  <li key={d.key} className="flex items-start gap-2">
                    <span className={cn('mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase', d.required ? 'bg-primary-100 text-primary-700' : 'bg-ink-100 text-ink-500')}>
                      {d.required ? 'Required' : 'Optional'}
                    </span>
                    {d.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.instructions && (
            <div>
              <h3 className="text-sm font-bold text-primary-900 mb-2 border-l-4 border-primary-500 pl-2">How to apply</h3>
              <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">{s.instructions}</p>
            </div>
          )}
          {s.requirements.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-primary-900 mb-2 flex items-center gap-1.5 border-l-4 border-primary-500 pl-2">
                <Users size={14} className="text-primary-600" /> Requirements
              </h3>
              <ul className="space-y-1.5">
                {s.requirements.map((req, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-600">
                    <span className="flex-shrink-0 w-4 h-4 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-[9px] font-bold mt-0.5">
                      {i + 1}
                    </span>
                    {req}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* CTA */}
        <div className="sticky bottom-0 bg-white border-t border-primary-100 px-6 py-4 space-y-2 shadow-[0_-8px_16px_-12px_rgba(0,48,135,0.25)]">
          {passed ? (
            <p className="text-sm text-center text-gray-500">Applications for this scholarship are closed.</p>
          ) : (
            <p className="text-center text-sm text-ink-700">LYDO only posts this scholarship. Apply directly with <strong>{s.provider}</strong>.</p>
          )}
          {s.application_url && (
            <a href={s.application_url} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 text-xs text-primary-600 hover:underline">
              Provider website <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Scholarship Card ───────────────────────────────────────────────────────────

function ScholarshipCard({
  s, onClick,
}: {
  s: Scholarship
  onClick: () => void
}) {
  const passed = isClosed(s)
  const soon   = isSoon(s)
  const chip = STATUS_CHIP[s.application_status ?? (passed ? 'closed' : 'open')]

  return (
    <div className={cn(
      'bg-white rounded-2xl border border-l-4 transition-all duration-200 p-4 sm:p-5 group relative shadow-sm',
      passed
        ? 'border-gray-200 border-l-gray-300 opacity-60'
        : 'border-primary-100 border-l-primary-500 hover:border-primary-300 hover:border-l-primary-600 hover:shadow-lg hover:shadow-primary-600/10 hover:-translate-y-0.5',
      soon && !passed && 'ring-1 ring-amber-300',
    )}>
      <button onClick={onClick} className="w-full text-left">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:gap-4">
          <div className={cn('flex-shrink-0 w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shadow-md', passed ? 'bg-gray-300' : 'bg-accent-400 shadow-accent-500/40')}>
            <Award size={20} className={passed ? 'text-white' : 'text-primary-900'} />
          </div>
          <div className="w-full flex-1 min-w-0 sm:pr-8">
            <div className="flex items-start justify-between gap-2 mb-1">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                  {soon && !passed && (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full border border-amber-200">
                      ⚠ Closing Soon
                    </span>
                  )}
                  <span className={cn('text-[10px] font-semibold px-2 py-0.5 rounded-full', TYPE_COLORS[s.provider_type] ?? 'bg-gray-100 text-gray-700')}>
                    {TYPE_LABELS[s.provider_type] ?? s.provider_type}
                  </span>
                  <span className={cn('text-[10px] font-semibold px-2 py-0.5 rounded-full', chip.cls)}>{chip.label}</span>
                  {s.is_sample && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">Sample data</span>}
                </div>
                <h3 className="font-bold text-primary-900 text-sm leading-snug group-hover:text-primary-700 transition-colors">
                  {s.title}
                </h3>
              </div>
              <ChevronRight size={16} className="hidden sm:block text-gray-300 group-hover:text-primary-400 flex-shrink-0 mt-0.5 transition-colors" />
            </div>
            <p className="text-xs font-semibold text-primary-700 mb-1">{s.provider}</p>
            {s.description && <p className="text-xs text-ink-700 mb-2.5 line-clamp-2">{s.description}</p>}
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className="flex max-w-full items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 font-medium text-green-800">
                <DollarSign size={10} /> {s.amount}
              </span>
              <span className="flex items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5 font-medium text-primary-800">
                <Users size={10} className="text-primary-500" /> {s.slots}
              </span>
              <span className={cn('flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium', passed ? 'border-red-200 bg-red-50 text-red-600' : soon ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-primary-200 bg-primary-50 text-primary-800')}>
                <Calendar size={10} className={passed || soon ? '' : 'text-primary-500'} />
                {passed ? 'Closed'
                  : s.closes_on ? `Closes ${fmtDate(s.closes_on)}`
                  : soon ? `Closing soon — ${s.deadline}`
                  : s.deadline ? `Due ${s.deadline}`
                  : 'Open'}
              </span>
            </div>
          </div>
        </div>
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-2 pl-0 sm:pl-[60px]">
        <button onClick={onClick} className="btn-secondary btn-sm border-primary-200 text-primary-700 hover:bg-primary-50">View Details</button>
      </div>

    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ScholarshipsPage() {
  const [search, setSearch]         = useState('')
  const [category, setCategory]     = useState('')
  const [provider, setProvider]     = useState<'' | 'government' | 'ngo' | 'private'>('')
  const [showFilters, setShowFilters] = useState(false)
  const [selected, setSelected]     = useState<Scholarship | null>(null)

  const { data: scholarships = [], isLoading, isError, refetch } = useQuery<Scholarship[]>({
    queryKey: ['scholarships'],
    queryFn: () => apiClient.get('/scholarships/').then(r => toArray<Scholarship>(r.data)),
  })

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />

  const closingSoon = scholarships.filter(s => isSoon(s) && !isClosed(s))

  const filtered = scholarships.filter(s => {
    const matchesSearch = !search ||
      s.title.toLowerCase().includes(search.toLowerCase()) ||
      s.provider.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase())
    const matchesCategory = !category || s.category === category
    const matchesProvider = !provider || groupOf(s) === provider
    return matchesSearch && matchesCategory && matchesProvider
  })

  const open         = filtered.filter(s => !isClosed(s))
  const rolling      = open.filter(s => ROLLING_DEADLINES.has(s.deadline))
  const datedOpen    = open.filter(s => !ROLLING_DEADLINES.has(s.deadline))

  const hasFilters = !!(category || search || provider)

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="page-title flex items-center gap-2">
          <Award size={22} className="text-primary-700" /> Scholarships &amp; Grants
        </h1>
        <p className="page-subtitle">City, provincial, and national scholarship programs available to Lucena youth</p>
      </div>

      {/* Closing-soon alert */}
      {closingSoon.length > 0 && (
        <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
          <AlertCircle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-800">
              {closingSoon.length} scholarship{closingSoon.length !== 1 ? 's' : ''} closing within 30 days
            </p>
            <p className="text-xs text-amber-700 mt-0.5 line-clamp-1">
              {closingSoon.map(s => s.title).join(' · ')}
            </p>
          </div>
        </div>
      )}

      {/* Provider boxes: click one to show only those scholarships, click again to show all */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {([
          { key: 'government', label: 'Government', color: 'text-primary-700', ring: 'border-primary-500 bg-primary-50' },
          { key: 'ngo',        label: 'NGO',        color: 'text-emerald-700', ring: 'border-emerald-500 bg-emerald-50' },
          { key: 'private',    label: 'Private',    color: 'text-purple-700',  ring: 'border-purple-500 bg-purple-50' },
        ] as const).map(stat => (
          <button
            key={stat.key}
            type="button"
            onClick={() => setProvider(provider === stat.key ? '' : stat.key)}
            aria-pressed={provider === stat.key}
            className={cn(
              'rounded-xl border px-1 py-2 sm:p-4 text-center transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
              provider === stat.key ? stat.ring : 'bg-white border-gray-200 hover:border-primary-300 hover:shadow-sm',
            )}
          >
            <p className={cn('text-2xl font-bold', stat.color)}>{scholarships.filter(s => groupOf(s) === stat.key && !isClosed(s)).length}</p>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5">{stat.label}</p>
          </button>
        ))}
      </div>

      {/* Filter chips row */}
      {/* Search + category filter */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              className="input pl-9 w-full"
              placeholder="Search scholarships, providers..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                <X size={14} />
              </button>
            )}
          </div>
          <button
            onClick={() => setShowFilters(v => !v)}
            className={cn('btn-secondary btn-sm gap-1.5 flex-shrink-0', showFilters && 'bg-primary-50 text-primary-700 border-primary-300')}
          >
            <Filter size={14} /> Filter
            {category && <span className="w-2 h-2 rounded-full bg-primary-600" />}
          </button>
        </div>

        {showFilters && (
          <div className="flex flex-wrap gap-3 p-4 bg-gray-50 rounded-xl border border-gray-200">
            <div className="flex flex-col gap-1 flex-1 min-w-[140px]">
              <label className="text-xs font-medium text-gray-600">Category</label>
              <select
                className="input text-sm py-1.5"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            {hasFilters && (
              <div className="flex items-end">
                <button
                  onClick={() => { setCategory(''); setSearch(''); setProvider('') }}
                  className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1 py-1.5"
                >
                  <X size={12} /> Clear all
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Results */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Award}
          title="No scholarships found"
          description="Try adjusting your search or clearing filters."
          className="py-16"
        />
      ) : (
        <div className="space-y-6">
          {/* Dated open */}
          {datedOpen.length > 0 && (
            <section className="space-y-2">
              <div className="space-y-2">
                {datedOpen.map(s => (
                  <ScholarshipCard
                    key={s.id} s={s}
                    onClick={() => setSelected(s)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Rolling / always available */}
          {rolling.length > 0 && (
            <section className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">Always Available</p>
              <div className="space-y-2">
                {rolling.map(s => (
                  <ScholarshipCard
                    key={s.id} s={s}
                    onClick={() => setSelected(s)}
                  />
                ))}
              </div>
            </section>
          )}


          <p className="text-xs text-center text-gray-400 pt-2">
            Showing {filtered.length} scholarship{filtered.length !== 1 ? 's' : ''}
            {hasFilters ? ' matching your filters' : ''}
            {' '}—{' '}
            <a href="mailto:lydolucenacity@gmail.com" className="text-primary-600 hover:underline">
              Contact LYDO for assistance
            </a>
          </p>
        </div>
      )}

      {/* Detail drawer */}
      {selected && (
        <ScholarshipDetailDrawer
          s={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}
