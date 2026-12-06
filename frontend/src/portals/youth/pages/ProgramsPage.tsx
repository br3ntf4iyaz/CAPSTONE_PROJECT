import { countOf } from '@/utils/plural'
import { MediaCover } from '@/components/ui/Video'
import { useState } from 'react'
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import ProgramDetailDialog from '../components/ProgramDetailDialog'
import { useQuery } from '@tanstack/react-query'
import { Search, FolderOpen, Users, MapPin, Clock, Star } from 'lucide-react'
import MapLink from '@/components/ui/MapLink'

const CATEGORY_GRADIENT: Record<string, string> = {
  livelihood:   'from-emerald-600 to-emerald-900',
  education:    'from-blue-600 to-blue-900',
  health:       'from-rose-600 to-rose-900',
  environment:  'from-green-600 to-green-900',
  sports:       'from-orange-500 to-orange-900',
  arts:         'from-purple-600 to-purple-900',
  governance:   'from-primary-600 to-primary-900',
  peace:        'from-sky-600 to-sky-900',
  tech:         'from-indigo-600 to-indigo-900',
  other:        'from-slate-600 to-slate-900',
}
import apiClient from '@/api/client'
import { useAuthStore } from '@/store/authStore'
import { formatDate, getStatusColor, cn, toArray } from '@/utils'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'
import { EmptyState } from '@/components/ui/EmptyState'
import { useActivitySlides } from './activitySlides'

interface Program {
  id: number
  title: string
  description?: string
  category: string
  categories: { key: string; label: string }[]
  status: string
  thumbnail_url?: string | null
  video_url?: string | null
  total_participants?: number
  is_featured: boolean
  start_date?: string
  end_date?: string
  barangay?: string
  submitter_type?: string
  contact_person?: string
  contact_email?: string
  contact_phone?: string
}

// the categories the records really use (apps/programs/models.py CATEGORY_CHOICES)
const CATEGORIES = [
  { value: '', label: 'All Categories' },
  { value: 'active_citizenship', label: 'Active Citizenship' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'economic', label: 'Economic Environment' },
  { value: 'education', label: 'Education' },
  { value: 'environment', label: 'Environment' },
  { value: 'global_mobility', label: 'Global Mobility' },
  { value: 'governance', label: 'Governance' },
  { value: 'health', label: 'Health' },
  { value: 'peace_building', label: 'Peace Building and Security' },
  { value: 'social_inclusion', label: 'Social Inclusion and Equity' },
]

const STATUSES = [
  { value: '', label: 'All Statuses' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const SUBMITTER_TYPES = [
  { value: '', label: 'All Types' },
  { value: 'sk', label: 'SK (Sangguniang Kabataan)' },
  { value: 'youth_org', label: 'Youth Organization' },
]

const TYPE_LABEL: Record<string, string> = { sk: 'SK', youth_org: 'Youth Org' }

/** What a card can do: open the program, or narrow the list to one of its tags. */
interface CardActions {
  onOpen: (id: number) => void
  onCategory: (value: string) => void
  onStatus: (value: string) => void
  onType: (value: string) => void
}

/** A tag that filters the list. It sits above the card's own click area. */
function Tag({ className, label, title, onClick }: { className: string; label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" title={title} onClick={onClick}
      className={cn('relative z-10 cursor-pointer transition hover:brightness-95 hover:ring-2 hover:ring-primary-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500', className)}>
      {label}
    </button>
  )
}

/** The title is the card's button; its click area is stretched over the whole card. */
function OpenTitle({ prog, onOpen, className }: { prog: Program; onOpen: (id: number) => void; className: string }) {
  return (
    <h3 className={className}>
      <button type="button" onClick={() => onOpen(prog.id)}
        className="text-left after:absolute after:inset-0 after:z-[1] after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary-500">
        <span className="line-clamp-2">{prog.title}</span>
      </button>
    </h3>
  )
}

function FeaturedProgramCard({ prog, onOpen, onCategory, onStatus, onType }: { prog: Program } & CardActions) {
  return (
    <div className="group relative cursor-pointer bg-white rounded-xl overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col">
      {/* the whole card opens the program; the tags and the map link sit above this button */}
      <button type="button" onClick={() => onOpen(prog.id)} aria-label={`Open ${prog.title}`} className="absolute inset-0 z-[1] rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500" />
      {/* Image block */}
      <div className="relative w-full overflow-hidden flex-shrink-0" style={{ aspectRatio: '4/3' }}>
        <MediaCover image={prog.thumbnail_url} video={prog.video_url} title={prog.title} category={prog.category} labelClass="left-3 top-3" />

        {/* Scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

        <h3 className="absolute bottom-3 left-3 right-3 text-white font-bold text-sm leading-snug line-clamp-2 drop-shadow-md">
          {prog.title}
        </h3>
        {/* Status badge — top right */}
        <span className="absolute top-3 right-3 z-10">
          <Tag className={cn('badge text-[10px] capitalize', getStatusColor(prog.status))} label={prog.status} title={`Show ${prog.status} programs`} onClick={() => onStatus(prog.status)} />
        </span>
      </div>
      {/* Body */}
      <div className="p-4 flex-1 flex flex-col">
        {/* Category + type badges */}
        <div className="flex flex-wrap gap-1.5 mb-2">
          {prog.categories.map(c => <Tag key={c.key} className="badge-blue text-[10px]" label={c.label} title="Show this category" onClick={() => onCategory(c.key)} />)}
          {prog.submitter_type && (
            <Tag className="badge-gray text-[10px]" label={TYPE_LABEL[prog.submitter_type] ?? prog.submitter_type} title="Show programs of this type" onClick={() => onType(prog.submitter_type!)} />
          )}
        </div>

        <p className="text-[13px] text-ink-600 leading-relaxed line-clamp-3 flex-1">
          {prog.description}
        </p>

        {/* Meta row */}
        <div className="mt-3 pt-3 border-t border-ink-100 flex flex-wrap gap-3 text-[11px] text-ink-500">
          {!!prog.total_participants && (
            <span className="flex items-center gap-1">
              <Users size={10} /> {countOf(prog.total_participants, 'participant')}
            </span>
          )}
          {prog.barangay && (
            <span className="relative z-10 flex items-center gap-1">
              <MapPin size={10} /> <MapLink place={prog.barangay} />
            </span>
          )}
          {prog.start_date && (
            <span className="flex items-center gap-1">
              <Clock size={10} /> {formatDate(prog.start_date)}
              {prog.end_date && ` – ${formatDate(prog.end_date)}`}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ProgramsPage() {
  const auth = useAuthStore()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [barangay, setBarangay] = useState('')
  const [submitterType, setSubmitterType] = useState('')
  // the open program is in the address, so Back closes it and the link can be shared
  const [query, setQuery] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const openId = Number(query.get('program')) || null
  const actions: CardActions = {
    onOpen: id => setQuery(prev => { const next = new URLSearchParams(prev); next.set('program', String(id)); return next }, { state: { opened: true } }),
    onCategory: value => { setCategory(value); window.scrollTo({ top: 0, behavior: 'smooth' }) },
    onStatus: value => { setStatus(value); window.scrollTo({ top: 0, behavior: 'smooth' }) },
    onType: value => { setSubmitterType(value); window.scrollTo({ top: 0, behavior: 'smooth' }) },
  }
  const closeProgram = () => {
    if ((location.state as { opened?: boolean } | null)?.opened) navigate(-1)
    else setQuery(prev => { const next = new URLSearchParams(prev); next.delete('program'); return next }, { replace: true })
  }

  const params = new URLSearchParams({ page_size: '200' })   // all the programs, finished ones too, not only the first 20
  if (category) params.set('category', category)
  if (status) params.set('status', status)
  if (barangay) params.set('barangay', barangay)
  if (submitterType) params.set('submitter_type', submitterType)
  if (search) params.set('search', search)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['programs', category, status, barangay, submitterType, search],
    queryFn: () =>
      apiClient.get(`/programs/?${params.toString()}`)
        .then(r => toArray<Program>(r.data)),
  })

  const programs = data ?? []
  // the Activity Slides of the home slider are shown among the programs; they have no category or status, so a filter of those hides them
  const allHighlights = useActivitySlides().data ?? []
  const highlights = (category || status || barangay || submitterType) ? [] : allHighlights.filter(h => !search || `${h.title} ${h.description}`.toLowerCase().includes(search.toLowerCase()))
  const featured = programs.filter(p => p.is_featured)
  const rest = programs.filter(p => !p.is_featured)

  const hasFilters = !!(category || status || barangay || submitterType || search)

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="page-title">Programs &amp; Projects</h1>
          <p className="page-subtitle">Browse SK and Youth Organization programs across Lucena City</p>
        </div>
        {auth.isAuthenticated && (
          <Link to="/submissions" className="btn-primary">
            <FolderOpen size={16} /> Submit Program
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="card p-4 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-4 gap-3">
          <div className="relative lg:col-span-2">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="input pl-9"
              placeholder="Search programs..."
            />
          </div>
          <select value={category} onChange={e => setCategory(e.target.value)} className="input">
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <select value={status} onChange={e => setStatus(e.target.value)} className="input">
            {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select value={submitterType} onChange={e => setSubmitterType(e.target.value)} className="input">
            {SUBMITTER_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <label htmlFor="barangay-filter" className="label mb-0 shrink-0 whitespace-nowrap">Barangay:</label>
          <input
            id="barangay-filter"
            value={barangay}
            onChange={e => setBarangay(e.target.value)}
            className="input min-w-0 flex-1 basis-40 sm:max-w-xs sm:flex-none"
            placeholder="Filter by barangay..."
          />
          {hasFilters && (
            <button
              onClick={() => { setCategory(''); setStatus(''); setBarangay(''); setSubmitterType(''); setSearch('') }}
              className="text-sm text-ink-500 hover:text-red-600 transition-colors ml-auto"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <ListSkeleton />
      ) : isError ? (
        <QueryError onRetry={() => refetch()} />
      ) : programs.length === 0 && highlights.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No programs found"
          description="Try adjusting your filters or search term"
        />
      ) : (
        <div className="space-y-10">

          {/* ── Featured programs — news card style ── */}
          {featured.length > 0 && (
            <section>
              <p className="text-[11px] font-bold tracking-[0.25em] uppercase text-primary-500 flex items-center gap-1.5 mb-4">
                <Star size={11} fill="currentColor" /> Featured Programs
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {featured.map(prog => (
                  <FeaturedProgramCard key={prog.id} prog={prog} {...actions} />
                ))}
              </div>
            </section>
          )}

          {/* ── All other programs ── */}
          {(rest.length > 0 || highlights.length > 0) && (
            <section>
              {featured.length > 0 && (
                <p className="text-[11px] font-bold tracking-[0.25em] uppercase text-ink-500 mb-4">
                  All Programs
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {rest.map(prog => (
                  <div
                    key={prog.id}
                    className="card relative cursor-pointer overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-lg"
                  >
                    <div className="relative w-full h-40 overflow-hidden bg-paper-100">
                      <MediaCover image={prog.thumbnail_url} video={prog.video_url} title={prog.title} category={prog.category} labelClass="left-3 bottom-3" />
                    </div>
                    <div className="p-4">
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        {prog.categories.map(c => <Tag key={c.key} className="badge-blue" label={c.label} title="Show this category" onClick={() => actions.onCategory(c.key)} />)}
                        <Tag className={cn('badge capitalize', getStatusColor(prog.status))} label={prog.status} title={`Show ${prog.status} programs`} onClick={() => actions.onStatus(prog.status)} />
                        {prog.submitter_type && (
                          <Tag className="badge-gray" label={TYPE_LABEL[prog.submitter_type] ?? prog.submitter_type} title="Show programs of this type" onClick={() => actions.onType(prog.submitter_type!)} />
                        )}
                      </div>
                      <OpenTitle prog={prog} onOpen={actions.onOpen} className="mb-1.5 font-semibold text-ink-900" />
                      <p className="text-sm text-ink-500 line-clamp-3 mb-3">{prog.description}</p>
                      {(prog.contact_person || prog.contact_email || prog.contact_phone) && (
                        <div className="relative z-10 mt-4 rounded-lg bg-indigo-50 border border-indigo-100 p-4">
                          <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wide mb-2">Direct Contact</p>
                          {prog.contact_person && (
                            <p className="text-sm text-gray-700 flex items-center gap-2">
                              <span className="font-medium">Contact Person:</span> {prog.contact_person}
                            </p>
                          )}
                          {prog.contact_email && (
                            <p className="text-sm text-gray-700 flex items-center gap-2 mt-1">
                              <span className="font-medium">Email:</span>
                              <a href={`mailto:${prog.contact_email}`} className="text-indigo-600 hover:underline">{prog.contact_email}</a>
                            </p>
                          )}
                          {prog.contact_phone && (
                            <p className="text-sm text-gray-700 flex items-center gap-2 mt-1">
                              <span className="font-medium">Phone:</span>
                              <a href={`tel:${prog.contact_phone}`} className="text-indigo-600 hover:underline">{prog.contact_phone}</a>
                            </p>
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-3 text-xs text-ink-500">
                        {!!prog.total_participants && (
                          <span className="flex items-center gap-1">
                            <Users size={12} /> {countOf(prog.total_participants, 'participant')}
                          </span>
                        )}
                        {prog.barangay && (
                          <span className="relative z-10 flex items-center gap-1">
                            <MapPin size={12} /> <MapLink place={prog.barangay} />
                          </span>
                        )}
                        {prog.start_date && (
                          <span className="flex items-center gap-1">
                            <Clock size={12} /> {formatDate(prog.start_date)}
                            {prog.end_date && ` – ${formatDate(prog.end_date)}`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                {highlights.map(h => (
                  <Link key={`slide-${h.id}`} to={`/news-feed/${h.id}`} className="card relative block cursor-pointer overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-lg">
                    <div className="relative w-full h-40 overflow-hidden bg-paper-100">
                      {h.image_url && <img src={h.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    </div>
                    <div className="p-4">
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        <span className="badge badge-blue">{h.tag_label}</span>
                      </div>
                      <h3 className="mb-1.5 font-semibold text-ink-900 line-clamp-2">{h.title}</h3>
                      <p className="text-sm text-ink-500 line-clamp-3 mb-3">{h.description}</p>
                      <div className="flex flex-wrap gap-3 text-xs text-ink-500">
                        <span className="flex items-center gap-1"><Users size={12} /> {h.organizer}</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

        </div>
      )}

      {openId && <ProgramDetailDialog key={openId} id={openId} onClose={closeProgram} />}
    </div>
  )
}
