import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Newspaper, MapPin, Users, CalendarDays } from 'lucide-react'
import apiClient from '@/api/client'
import { formatDate, cn, toArray } from '@/utils'
import { isUpcomingEvent } from '@/utils/events'
import { ListSkeleton } from '@/components/ui/Skeleton'
import NewsCover from '../components/NewsCover'
import { useActivitySlides } from './activitySlides'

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

interface NewsProgram {
  id: number
  title: string
  description: string
  status: string
  thumbnail_url?: string | null
  start_date?: string | null
  created_at: string
}

interface NewsEvent {
  id: number
  title: string
  description: string
  location?: string
  thumbnail?: string | null
  start_datetime: string
  end_datetime: string
}

const PROGRAM_STATUS_LABELS: Record<string, string> = { ongoing: 'Ongoing', completed: 'Completed', upcoming: 'Upcoming', cancelled: 'Cancelled' }

/** What the page can show: each item has the day it belongs to, so everything can be listed newest first. */
type Kind = 'program' | 'event' | 'news'
interface Entry { key: string; kind: Kind; when: number; card: React.ComponentProps<typeof NewsCard> }

const FILTERS: { value: 'all' | Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'program', label: 'Programs' },
  { value: 'event', label: 'Events' },
  { value: 'news', label: 'News & Highlights' },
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
  const slidesQ = useActivitySlides()   // the same slides as the home slider, kept in the admin
  // every published program and event, finished ones too: this is where people browse what already happened
  const programsQ = useQuery({
    queryKey: ['news-programs'],
    queryFn: () => apiClient.get('/programs/', { params: { page_size: 200 } }).then(r => toArray<NewsProgram>(r.data)).catch(() => []),
  })
  const eventsQ = useQuery({
    queryKey: ['news-events'],
    queryFn: () => apiClient.get('/events/', { params: { page_size: 200 } }).then(r => toArray<NewsEvent>(r.data)).catch(() => []),
  })

  const entries: Entry[] = [
    ...(postsQ.data ?? []).map((post): Entry => ({
      key: `post-${post.id}`, kind: 'news', when: new Date(post.date_of_event ?? post.created_at).getTime(),
      card: {
        to: `/news/${post.id}`, image: post.thumbnail, type: post.post_type,
        label: POST_TYPE_LABELS[post.post_type] ?? post.post_type, title: post.title, excerpt: post.content,
        meta: post.source ? <span className="flex items-center gap-1 truncate"><MapPin size={9} /> {post.source}</span>
          : post.date_of_event ? <span>{formatDate(post.date_of_event)}</span> : null,
      },
    })),
    ...(slidesQ.data ?? []).map((slide): Entry => ({
      key: `slide-${slide.id}`, kind: 'news', when: new Date((slide as { created_at?: string }).created_at ?? 0).getTime(),
      card: {
        to: `/news-feed/${slide.id}`, image: slide.image_url, type: 'program', label: slide.tag_label, title: slide.title,
        excerpt: slide.description,
        meta: <span className="flex items-center gap-1 truncate"><Users size={9} /> {slide.organizer}</span>,
      },
    })),
    ...(programsQ.data ?? []).filter(p => p.status !== 'cancelled').map((program): Entry => ({
      key: `program-${program.id}`, kind: 'program', when: new Date(program.start_date ?? program.created_at).getTime(),
      card: {
        to: `/programs?program=${program.id}`, image: program.thumbnail_url ?? undefined, type: 'program',
        label: `Program \u00b7 ${PROGRAM_STATUS_LABELS[program.status] ?? program.status}`, title: program.title, excerpt: program.description,
        meta: <span className="flex items-center gap-1 truncate"><CalendarDays size={9} /> {program.start_date ? formatDate(program.start_date) : 'Dates to be announced'}</span>,
      },
    })),
    ...(eventsQ.data ?? []).map((event): Entry => ({
      key: `event-${event.id}`, kind: 'event', when: new Date(event.start_datetime).getTime(),
      card: {
        to: `/events?event=${event.id}`, image: event.thumbnail ?? undefined, type: 'event',
        label: `Event \u00b7 ${isUpcomingEvent(event) ? 'Upcoming' : 'Past event'}`, title: event.title, excerpt: event.description,
        meta: <span className="flex items-center gap-1 truncate"><CalendarDays size={9} /> {formatDate(event.start_datetime)}{event.location ? <> <MapPin size={9} className="ml-1" /> {event.location}</> : null}</span>,
      },
    })),
  ].sort((a, b) => (Number.isNaN(b.when) ? 0 : b.when) - (Number.isNaN(a.when) ? 0 : a.when))   // newest first

  const visible = entries.filter(e => filter === 'all' || e.kind === filter)
  const loading = postsQ.isLoading || slidesQ.isLoading || programsQ.isLoading || eventsQ.isLoading

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">

      {/* Header */}
      <div>
        <h1 className="page-title flex items-center gap-2">
          <Newspaper size={22} className="text-primary-700" /> News &amp; Updates
        </h1>
        <p className="page-subtitle">What LYDO and the youth of Lucena are doing and have already done: programs, events (finished ones too), news and highlights</p>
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
        <div className="card p-16 text-center text-ink-500">
          <Newspaper size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold mb-1">Nothing here yet</p>
          <p className="text-sm">Fresh updates coming soon.</p>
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