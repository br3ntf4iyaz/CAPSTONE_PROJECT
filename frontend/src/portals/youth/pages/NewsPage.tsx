import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Newspaper, MapPin, ArrowRight, CalendarDays } from 'lucide-react'
import apiClient from '@/api/client'
import { formatDate, cn, toArray } from '@/utils'
import { isUpcomingEvent } from '@/utils/events'
import { ListSkeleton } from '@/components/ui/Skeleton'
import NewsCover from '../components/NewsCover'

// ─── Types ────────────────────────────────────────────────────────────────────

interface FeaturedPost {
  id: number
  title: string
  content: string
  post_type: string
  thumbnail?: string
  source?: string
  date_of_event?: string
  is_published: boolean
  order: number
  created_at: string
}

interface DoneProgram { id: number; title: string; description?: string; thumbnail_url?: string | null; start_date?: string | null; end_date?: string | null; created_at: string }
interface DoneEvent { id: number; title: string; description?: string; location?: string; thumbnail?: string | null; start_datetime: string; end_datetime: string }

type Kind = 'program' | 'event' | 'news'
interface Entry { key: string; kind: Kind; when: string; card: React.ComponentProps<typeof NewsCard> }
const FILTERS: { value: 'all' | Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'program', label: 'Programs' },
  { value: 'event', label: 'Events' },
  { value: 'news', label: 'News & Updates' },
]
const FIRST_PAGE = 24

const POST_TYPE_LABELS: Record<string, string> = {
  news:           'News',
  update:         'Update',
  youth_info:     'Youth Info',
  local_event:    'Local Event',
  national_event: 'National Event',
}

// ─── News card ────────────────────────────────────────────────────────────────

function NewsCard({
  image,
  type,
  label,
  labelColor,
  title,
  excerpt,
  meta,
  to,
}: {
  image?: string
  type?: string
  label: string
  labelColor?: string
  title: string
  excerpt: string
  meta?: React.ReactNode
  to: string
}) {
  return (
    <Link
      to={to}
      className="group bg-white rounded-xl overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col"
    >
      {/* Cover */}
      <div className="relative w-full overflow-hidden flex-shrink-0" style={{ aspectRatio: '4/3' }}>
        {image ? (
          <img
            src={image}
            alt={title}
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <NewsCover type={type} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <h3 className="absolute bottom-3 left-3 right-3 text-white font-bold text-sm leading-snug line-clamp-2 drop-shadow-md">
          {title}
        </h3>
      </div>

      {/* Body */}
      <div className="p-4 flex-1 flex flex-col">
        <span className={cn('text-[10px] font-bold uppercase tracking-wider mb-2', labelColor ?? 'text-primary-500')}>
          {label}
        </span>
        <p className="text-[13px] text-ink-600 leading-relaxed line-clamp-4 flex-1">
          {excerpt}
        </p>
        {meta && (
          <div className="mt-3 pt-3 border-t border-ink-100 text-[11px] text-ink-500">
            {meta}
          </div>
        )}
      </div>
    </Link>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

/**
 * What LYDO posted and what already took place: the news and updates, the finished events and the completed programs, newest first.
 * An event still to come is in Calendar & Events, and every program with its highlights is in Programs.
 */
export default function NewsPage() {
  const [filter, setFilter] = useState<'all' | Kind>('all')
  const [shown, setShown] = useState(FIRST_PAGE)

  const postsQ = useQuery({
    queryKey: ['news-featured-posts'],
    queryFn: () =>
      apiClient.get('/events/featured-posts/')
        .then(r => toArray<FeaturedPost>(r.data))
        .catch(() => []),
  })
  const programsQ = useQuery({
    queryKey: ['news-completed-programs'],
    queryFn: () => apiClient.get('/programs/', { params: { status: 'completed', page_size: 200 } }).then(r => toArray<DoneProgram>(r.data)).catch(() => [] as DoneProgram[]),
  })
  const eventsQ = useQuery({
    queryKey: ['news-events'],
    queryFn: () => apiClient.get('/events/', { params: { page_size: 200 } }).then(r => toArray<DoneEvent>(r.data)).catch(() => [] as DoneEvent[]),
  })

  const entries: Entry[] = [
    ...(postsQ.data ?? []).map((post): Entry => ({
      key: `post-${post.id}`, kind: 'news', when: post.date_of_event ?? post.created_at,
      card: {
        to: `/news/${post.id}`, image: post.thumbnail, type: post.post_type,
        label: POST_TYPE_LABELS[post.post_type] ?? post.post_type, title: post.title, excerpt: post.content,
        meta: post.source ? <span className="flex items-center gap-1 truncate"><MapPin size={9} /> {post.source}</span>
          : post.date_of_event ? <span>{formatDate(post.date_of_event)}</span> : null,
      },
    })),
    ...(programsQ.data ?? []).map((p): Entry => ({
      key: `program-${p.id}`, kind: 'program', when: p.end_date ?? p.start_date ?? p.created_at,
      card: {
        to: `/programs?program=${p.id}`, image: p.thumbnail_url ?? undefined, type: 'program', label: 'Program \u00b7 Completed', title: p.title, excerpt: p.description ?? '',
        meta: <span className="flex items-center gap-1 truncate"><CalendarDays size={9} /> {formatDate(p.start_date ?? p.created_at)}</span>,
      },
    })),
    ...(eventsQ.data ?? []).filter(e => !isUpcomingEvent(e)).map((e): Entry => ({
      key: `event-${e.id}`, kind: 'event', when: e.end_datetime ?? e.start_datetime,
      card: {
        to: `/events?event=${e.id}`, image: e.thumbnail ?? undefined, type: 'event', label: 'Event \u00b7 Completed', title: e.title, excerpt: e.description ?? '',
        meta: <span className="flex items-center gap-1 truncate"><CalendarDays size={9} /> {formatDate(e.start_datetime)}{e.location ? <> <MapPin size={9} className="ml-1" /> {e.location}</> : null}</span>,
      },
    })),
  ].sort((a, b) => b.when.localeCompare(a.when))   // the newest first

  const visible = entries.filter(e => filter === 'all' || e.kind === filter)
  const loading = postsQ.isLoading || programsQ.isLoading || eventsQ.isLoading

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">

      {/* Header */}
      <div>
        <h1 className="page-title flex items-center gap-2">
          <Newspaper size={22} className="text-primary-700" /> News &amp; Updates
        </h1>
        <p className="page-subtitle">News and updates from the Local Youth Development Office, and the events and programs that already took place</p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {FILTERS.map(f => (
          <button key={f.value} type="button" aria-pressed={filter === f.value}
            onClick={() => { setFilter(f.value); setShown(FIRST_PAGE) }}
            className={cn('rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors',
              filter === f.value ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300')}>
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <ListSkeleton />
      ) : visible.length === 0 ? (
        <div className="card p-12 sm:p-16 text-center text-ink-500">
          <Newspaper size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold mb-1">Nothing here yet</p>
          <p className="text-sm">Fresh updates coming soon. Meanwhile, see what is coming up and the programs of LYDO:</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link to="/events" className="btn-secondary">Calendar &amp; Events <ArrowRight size={15} /></Link>
            <Link to="/programs" className="btn-secondary">Programs &amp; Highlights <ArrowRight size={15} /></Link>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {visible.slice(0, shown).map(entry => <NewsCard key={entry.key} {...entry.card} />)}
          </div>
          {visible.length > shown && (
            <div className="text-center">
              <button type="button" className="btn-secondary" onClick={() => setShown(n => n + FIRST_PAGE)}>
                Show more ({visible.length - shown} more)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}