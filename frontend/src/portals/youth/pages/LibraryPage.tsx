import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen, Search, ExternalLink, Download, Star, Scale,
  GraduationCap, HeartPulse, ShieldCheck, Landmark, Users,
  ScrollText, FileText, X, Gavel, Building2, ChevronRight,
} from 'lucide-react'
import apiClient from '@/api/client'
import { cn, formatDate } from '@/utils'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'

// ── Types ───────────────────────────────────────────────────────────────────

interface Resource {
  id: number
  title: string
  description: string
  resource_type: 'document' | 'video' | 'link' | 'form'
  category: string
  law_number: string
  year_enacted: number | null
  tags: string
  file_url: string | null
  external_url: string
  author?: string
  source_url?: string
  download_url?: string
  material_type?: string
  source_kind?: string
  status_note?: string
  verified_on?: string | null
  is_published: boolean
  is_featured: boolean
  download_count: number
  created_at: string
}

// ── Category config ─────────────────────────────────────────────────────────

type CategoryKey = 'all' | 'legal' | 'governance' | 'education' | 'health' | 'financial' | 'leadership' | 'other'

const CATEGORIES: { key: CategoryKey; label: string; icon: React.ReactNode; color: string; bg: string }[] = [
  { key: 'all',        label: 'All Materials',  icon: <BookOpen size={16} />,     color: 'text-ink-700',       bg: 'bg-ink-100' },
  { key: 'legal',      label: 'Laws & Acts',     icon: <Scale size={16} />,        color: 'text-blue-700',      bg: 'bg-blue-100' },
  { key: 'governance', label: 'Governance',      icon: <Landmark size={16} />,     color: 'text-violet-700',    bg: 'bg-violet-100' },
  { key: 'education',  label: 'Education',       icon: <GraduationCap size={16} />, color: 'text-emerald-700',  bg: 'bg-emerald-100' },
  { key: 'health',     label: 'Health',          icon: <HeartPulse size={16} />,   color: 'text-rose-700',      bg: 'bg-rose-100' },
  { key: 'financial',  label: 'Financial',       icon: <ScrollText size={16} />,   color: 'text-amber-700',     bg: 'bg-amber-100' },
  { key: 'leadership', label: 'Leadership',      icon: <Users size={16} />,        color: 'text-teal-700',      bg: 'bg-teal-100' },
  { key: 'other',      label: 'Other',           icon: <FileText size={16} />,     color: 'text-gray-700',      bg: 'bg-gray-100' },
]

// Soft tinted filter tabs (the "All Materials" tab is the solid blue one). The color of a tab is the color of the pill on its cards: one color for each category.
const TAB_TONES: Record<string, string> = {
  legal:      'bg-blue-100 text-blue-800 border-blue-300 hover:bg-blue-200 hover:border-blue-500 ring-blue-400',
  governance: 'bg-violet-100 text-violet-800 border-violet-300 hover:bg-violet-200 hover:border-violet-500 ring-violet-400',
  education:  'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200 hover:border-emerald-500 ring-emerald-400',
  health:     'bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-200 hover:border-rose-500 ring-rose-400',
  financial:  'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200 hover:border-amber-500 ring-amber-400',
  leadership: 'bg-teal-100 text-teal-800 border-teal-300 hover:bg-teal-200 hover:border-teal-500 ring-teal-400',
  other:      'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200 hover:border-gray-400 ring-gray-300',
}

const CATEGORY_MAP =Object.fromEntries(CATEGORIES.map(c => [c.key, c]))

// ── Resource type badge ─────────────────────────────────────────────────────

const TYPE_LABELS: Record<string, string> = {
  document: 'PDF',
  link: 'Link',
  video: 'Video',
  form: 'Form',
}
const TYPE_COLORS: Record<string, string> = {
  document: 'bg-red-50 text-red-600',
  link: 'bg-blue-50 text-blue-600',
  video: 'bg-purple-50 text-purple-600',
  form: 'bg-teal-50 text-teal-600',
}

const MATERIAL_LABELS: Record<string, string> = {
  pdf: 'PDF', article: 'Article', website: 'Website', handbook: 'Handbook', guide: 'Guide', video: 'Video', learning: 'Learning Material',
}
const SOURCE_KIND: Record<string, { label: string; cls: string }> = {
  government:    { label: 'Official government publication', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  international: { label: 'International organization',      cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  institution:   { label: 'Educational or research institution', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  other:         { label: 'Third-party material',            cls: 'bg-amber-50 text-amber-700 border-amber-200' },
}
function typeLabel(r: Resource): string {
  return (r.material_type && MATERIAL_LABELS[r.material_type]) || TYPE_LABELS[r.resource_type] || r.resource_type
}
function readUrl(r: Resource): string { return r.external_url || r.file_url || '' }
function downloadUrl(r: Resource): string { return r.file_url || r.download_url || '' }

// ── Resource Card ───────────────────────────────────────────────────────────

function ResourceCard({ resource, featured = false }: { resource: Resource; featured?: boolean }) {
  const qc = useQueryClient()
  const category = CATEGORY_MAP[resource.category as CategoryKey] ?? CATEGORY_MAP['other']
  const tags = resource.tags ? resource.tags.split(',').map(t => t.trim()).filter(Boolean) : []

  const trackDownload = useMutation({
    mutationFn: (id: number) => apiClient.get(`/resources/${id}/download/`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library-resources'] }),
  })
  // the link opens by itself; this only counts the visit
  const handleOpen = () => trackDownload.mutate(resource.id)

  return (
    <div
      className={cn(
        'group/card flex h-full flex-col gap-3 p-5 bg-white rounded-2xl border border-l-4 border-primary-100 border-l-primary-500 shadow-sm hover:shadow-lg hover:shadow-primary-600/10 hover:border-primary-300 hover:-translate-y-0.5 transition-all duration-200',
        featured && 'border-l-accent-400 bg-gradient-to-br from-accent-50/60 to-white',
      )}
    >
      {/* Top row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {resource.law_number && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary-800 text-white text-[10px] font-bold tracking-wide shadow-sm">
              <Gavel size={9} className="text-accent-300" />
              {resource.law_number}
            </span>
          )}
          {resource.year_enacted && (
            <span className="text-[11px] text-ink-600 font-semibold">{resource.year_enacted}</span>
          )}
        </div>
        <span className={cn('flex-shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full', TYPE_COLORS[resource.resource_type] ?? TYPE_COLORS.link)}>
          {typeLabel(resource)}
        </span>
      </div>

      {/* Category pill */}
      <div className="flex items-center gap-1.5">
        <span className={cn('inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full', category.bg, category.color)}>
          {category.icon}
          {category.label}
        </span>
      </div>

      {/* Title */}
      <h3 className="font-bold text-sm text-primary-900 leading-snug line-clamp-2">
        {resource.title}
      </h3>

      {resource.author && (
        <p className="-mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-primary-700">
          <Building2 size={12} className="flex-shrink-0 text-primary-400" />
          <span className="line-clamp-1">{resource.author}</span>
        </p>
      )}

      {/* Description */}
      {resource.description && (
        <p className="text-xs text-ink-700 leading-relaxed line-clamp-3 flex-1">
          {resource.description}
        </p>
      )}

      {/* Tags */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.slice(0, 4).map(tag => (
            <span key={tag} className="text-[10px] font-medium px-2 py-0.5 bg-primary-50 text-primary-700 border border-primary-100 rounded-full">
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Footer: one main button, the download as a small icon, the details by clicking the card */}
      <div className="flex items-center justify-between gap-2 mt-auto pt-3 border-t border-ink-50" onClick={e => e.stopPropagation()}>
        <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary-700 group-hover/card:gap-1.5 transition-all">Details <ChevronRight size={13} /></span>
        <div className="flex items-center gap-2">
          {readUrl(resource) && downloadUrl(resource) && (
            <a
              href={downloadUrl(resource)}
              onClick={() => trackDownload.mutate(resource.id)}
              target="_blank"
              rel="noopener noreferrer"
              title="Download"
              aria-label={`Download ${resource.title}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200 text-ink-600 transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700"
            >
              <Download size={14} />
            </a>
          )}
          {readUrl(resource) ? (
            <a
              href={readUrl(resource)}
              onClick={handleOpen}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
            >
              <ExternalLink size={12} /> Read Online
            </a>
          ) : downloadUrl(resource) ? (
            <a
              href={downloadUrl(resource)}
              onClick={() => trackDownload.mutate(resource.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
            >
              <Download size={12} /> Download
            </a>
          ) : null}
        </div>
      </div>
    </div>
  )
}

// ── Detail Modal ────────────────────────────────────────────────────────────

function ResourceModal({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const qc = useQueryClient()
  const category = CATEGORY_MAP[resource.category as CategoryKey] ?? CATEGORY_MAP['other']
  const tags = resource.tags ? resource.tags.split(',').map(t => t.trim()).filter(Boolean) : []
  const href = resource.external_url || resource.file_url

  const trackDownload = useMutation({
    mutationFn: (id: number) => apiClient.get(`/resources/${id}/download/`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library-resources'] }),
  })

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary-950/60 backdrop-blur-sm px-4 py-6"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 rounded-t-2xl overflow-hidden">
        <div className="relative bg-gradient-to-br from-primary-600 to-primary-800 text-white px-6 py-4 flex items-start justify-between gap-4">
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
          <div className="relative flex-1 min-w-0">
            {resource.law_number && (
              <div className="flex items-center gap-2 mb-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 text-primary-800 text-xs font-bold">
                  <Gavel size={11} />
                  {resource.law_number}
                </span>
                {resource.year_enacted && (
                  <span className="text-xs text-primary-100">Enacted {resource.year_enacted}</span>
                )}
              </div>
            )}
            <h2 className="font-display font-bold text-lg text-white leading-snug">
              {resource.title}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="relative flex-shrink-0 p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>
        <div className="ph-stripe h-1 w-full" />
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Category + type */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full', category.bg, category.color)}>
              {category.icon}
              {category.label}
            </span>
            <span className={cn('text-xs font-semibold px-2.5 py-1 rounded-full', TYPE_COLORS[resource.resource_type] ?? TYPE_COLORS.link)}>
              {typeLabel(resource)}
            </span>
            {resource.source_kind && SOURCE_KIND[resource.source_kind] && (
              <span className={cn('text-xs font-semibold px-2.5 py-1 rounded-full border', SOURCE_KIND[resource.source_kind].cls)}>
                {SOURCE_KIND[resource.source_kind].label}
              </span>
            )}
            {resource.is_featured && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full">
                <Star size={10} fill="currentColor" /> Featured Resource
              </span>
            )}
          </div>

          {/* Description */}
          {resource.description && (
            <div>
              <p className="text-xs font-bold text-primary-800 uppercase tracking-wider mb-2 border-l-4 border-primary-500 pl-2">About This Resource</p>
              <p className="text-sm text-ink-700 leading-relaxed">{resource.description}</p>
            </div>
          )}

          {/* Details */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm rounded-2xl border border-primary-100 bg-primary-50/50 p-4">
            {resource.author && (
              <div><dt className="text-xs text-ink-400">Author or publisher</dt><dd className="font-medium text-ink-800">{resource.author}</dd></div>
            )}
            {resource.year_enacted && (
              <div><dt className="text-xs text-ink-400">Year</dt><dd className="font-medium text-ink-800">{resource.year_enacted}</dd></div>
            )}
            <div><dt className="text-xs text-ink-400">Resource type</dt><dd className="font-medium text-ink-800">{typeLabel(resource)}</dd></div>
            {resource.verified_on && (
              <div><dt className="text-xs text-ink-400">Link last checked</dt><dd className="font-medium text-ink-800">{formatDate(resource.verified_on)}</dd></div>
            )}
          </dl>
          {resource.status_note && (
            <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">{resource.status_note}</p>
          )}

          {/* Tags */}
          {tags.length > 0 && (
            <div>
              <p className="text-xs font-bold text-primary-800 uppercase tracking-wider mb-2 border-l-4 border-primary-500 pl-2">Topics</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.map(tag => (
                  <span key={tag} className="text-xs px-2.5 py-1 bg-paper-100 text-ink-600 rounded-lg">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Stats */}
          <div className="flex items-center gap-4 text-xs text-ink-400 pt-2 border-t border-ink-50">
            <span>Added {formatDate(resource.created_at)}</span>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2">
            {readUrl(resource) && (
              <a href={readUrl(resource)} target="_blank" rel="noopener noreferrer"
                onClick={() => trackDownload.mutate(resource.id)}
                className="flex-1 flex items-center justify-center gap-2 btn-primary py-3 text-sm font-semibold rounded-xl">
                <ExternalLink size={16} /> Read Online
              </a>
            )}
            {downloadUrl(resource) && (
              <a href={downloadUrl(resource)} target="_blank" rel="noopener noreferrer"
                onClick={() => trackDownload.mutate(resource.id)}
                className="flex-1 flex items-center justify-center gap-2 btn-secondary py-3 text-sm font-semibold rounded-xl">
                <Download size={16} /> Download
              </a>
            )}
            {resource.source_url && resource.source_url !== readUrl(resource) && (
              <a href={resource.source_url} target="_blank" rel="noopener noreferrer"
                className="flex-1 flex items-center justify-center gap-2 btn-secondary py-3 text-sm font-semibold rounded-xl">
                <Landmark size={16} /> Visit Official Source
              </a>
            )}
          </div>
          {!href && !resource.source_url && (
            <div className="flex items-center justify-center gap-2 w-full py-3 text-sm text-ink-400 bg-paper-50 rounded-xl">
              <FileText size={16} /> No external link available yet
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Main Page ───────────────────────────────────────────────────────────────

export default function LibraryPage() {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('all')
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null)

  const { data: resources = [], isLoading, isError, refetch } = useQuery<Resource[]>({
    queryKey: ['library-resources'],
    queryFn: () =>
      apiClient.get('/resources/').then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? [])
      }),
  })

  const filtered = useMemo(() => {
    let list = resources.filter(r => r.is_published)

    if (activeCategory !== 'all') {
      list = list.filter(r => r.category === activeCategory)
    }

    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(
        r =>
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.law_number.toLowerCase().includes(q) ||
          (r.author ?? '').toLowerCase().includes(q) ||
          (r.material_type ?? '').toLowerCase().includes(q) ||
          r.tags.toLowerCase().includes(q),
      )
    }

    return list
  }, [resources, activeCategory, search])

  const featured = resources.filter(r => r.is_featured && r.is_published)

  const countByCategory = useMemo(() => {
    const counts: Record<string, number> = {}
    resources.filter(r => r.is_published).forEach(r => {
      counts[r.category] = (counts[r.category] ?? 0) + 1
    })
    return counts
  }, [resources])

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />

  return (
    <div className="space-y-8">
      {/* ── Hero Header: the same banner as the other pages, with the search inside ──────── */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white p-8 sm:p-10">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }}
        />
        <div aria-hidden className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-accent-400/20 blur-2xl pointer-events-none" />

        <div className="relative max-w-3xl">
          <p className="eyebrow-on-dark mb-3">Resource library</p>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tighter2 leading-[1.05] mb-3">
            Laws, Policies &amp; Government Materials
          </h1>
          <p className="text-primary-100 text-lg leading-relaxed mb-5">
            Republic Acts, DILG circulars, and official government materials on SK governance, youth rights, education, health, and more.
          </p>

          {/* Search */}
          <div className="relative max-w-lg">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by title, keyword, organization, topic…"
              className="w-full pl-10 pr-4 py-3 rounded-xl bg-white text-ink-900 text-sm placeholder:text-ink-400 border-0 shadow-lg focus:outline-none focus:ring-2 focus:ring-accent-400"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label="Clear the search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-ink-400 hover:text-ink-700"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* The numbers of the library: the same pills as the other banners, and each one opens its list */}
          <div className="mt-5 flex flex-wrap gap-3">
            {[
              { key: 'all' as CategoryKey, Icon: BookOpen, value: resources.filter(r => r.is_published).length, label: 'materials' },
              { key: 'legal' as CategoryKey, Icon: Scale, value: countByCategory['legal'] ?? 0, label: 'laws & acts' },
              { key: 'governance' as CategoryKey, Icon: Landmark, value: countByCategory['governance'] ?? 0, label: 'on governance' },
            ].filter(x => x.value > 0).map(({ key, Icon, value, label }) => (
              <button key={key} type="button" onClick={() => { setSearch(''); setActiveCategory(key) }}
                className="group inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20">
                <Icon size={15} className="text-accent-300" />
                <span><span className="font-extrabold">{value}</span> {label}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* ── Category tabs ─────────────────────────────────────────────── */}
      <div className="flex gap-2 flex-wrap">
        {CATEGORIES.map(cat => {
          const count = cat.key === 'all'
            ? resources.filter(r => r.is_published).length
            : (countByCategory[cat.key] ?? 0)
          const isActive = activeCategory === cat.key
          const isAll = cat.key === 'all'
          const tone = TAB_TONES[cat.key]
          return (
            <button
              key={cat.key}
              onClick={() => setActiveCategory(cat.key)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border',
                isAll
                  ? cn('bg-primary-700 text-white border-primary-800 shadow-lg shadow-primary-700/35 hover:bg-primary-800', isActive && 'ring-2 ring-primary-300')
                  : cn(tone, isActive && 'ring-2 shadow-sm font-bold'),
              )}
            >
              {cat.icon}
              {cat.label}
              <span className={cn('ml-0.5', isAll ? 'text-primary-100' : 'opacity-70')}>
                ({count})
              </span>
            </button>
          )
        })}
      </div>

      {/* ── Featured section (show only when "all" + no search) ───────── */}
      {activeCategory === 'all' && !search && featured.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Star size={15} className="text-amber-500" fill="currentColor" />
            <h2 className="font-display font-bold text-base text-ink-900">Start here</h2>
            <span className="text-xs text-ink-400">Essential reading for SK officials and youth leaders</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {featured.slice(0, 3).map(r => (
              <div key={r.id} onClick={() => setSelectedResource(r)} className="cursor-pointer h-full">
                <ResourceCard resource={r} featured />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── All / filtered results ─────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="font-display font-bold text-base text-ink-900">
            {search
              ? `Search results for "${search}"`
              : activeCategory === 'all'
              ? 'All Resources'
              : CATEGORY_MAP[activeCategory]?.label ?? 'Resources'}
          </h2>
          <span className="text-xs text-ink-400">
            {filtered.length} {filtered.length === 1 ? 'resource' : 'resources'}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="card p-16 text-center">
            <BookOpen size={40} className="mx-auto mb-3 text-ink-200" />
            <p className="font-semibold text-ink-600 mb-1">No resources found</p>
            <p className="text-sm text-ink-400">
              {search ? `No results for "${search}" \u2014 try a different keyword.` : 'No resources in this category yet.'}
            </p>
            {(search || activeCategory !== 'all') && (
              <button
                onClick={() => { setSearch(''); setActiveCategory('all') }}
                className="mt-4 btn-secondary btn-sm"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map(r => (
              <div key={r.id} onClick={() => setSelectedResource(r)} className="cursor-pointer h-full">
                <ResourceCard resource={r} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Disclaimer ────────────────────────────────────────────────── */}
      <div className="card p-4 bg-amber-50 border border-amber-100">
        <div className="flex items-start gap-3">
          <ShieldCheck size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-amber-800 mb-0.5">Legal Disclaimer</p>
            <p className="text-xs text-amber-700 leading-relaxed">
              Each resource is labeled by its source: official government publication, international
              organization, or third-party material. Links were checked on the date shown in each
              resource. For the most current version of any law or regulation, always verify with the
              official government repository. Listing here does not mean LYDO Lucena City endorses a
              resource. This library is for informational purposes only.
            </p>
          </div>
        </div>
      </div>

      {/* ── Detail modal ─────────────────────────────────────────────── */}
      {selectedResource && (
        <ResourceModal
          resource={selectedResource}
          onClose={() => setSelectedResource(null)}
        />
      )}
    </div>
  )
}
