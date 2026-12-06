import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, MapPin } from 'lucide-react'
import { cn, formatDate } from '@/utils'
import { isUpcomingEvent } from '@/utils/events'
import type { PublicEvent } from './types'

export type HomeEvent = PublicEvent & { thumbnail?: string | null }

/** Up to four events for the home page: the ones still to come first (nearest first), then the latest finished ones. */
export function pickHomeEvents(all: HomeEvent[], count = 4): HomeEvent[] {
  const upcoming = all.filter(isUpcomingEvent).sort((a, b) => a.start_datetime.localeCompare(b.start_datetime))
  const past = all.filter(e => !isUpcomingEvent(e)).sort((a, b) => b.start_datetime.localeCompare(a.start_datetime))
  return [...upcoming, ...past].slice(0, count)
}

function EventTile({ event }: { event: HomeEvent }) {
  const past = !isUpcomingEvent(event)
  const day = new Date(event.start_datetime)
  return (
    <Link to={`/events?event=${event.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primary-300 hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
      <div className="relative aspect-video w-full overflow-hidden bg-ink-100">
        {event.thumbnail
          ? <img src={event.thumbnail} alt={event.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
          : <div aria-hidden className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary-50 via-white to-accent-50 text-primary-300"><CalendarDays size={36} /></div>}
        <div className="absolute left-3 top-3 overflow-hidden rounded-xl bg-white text-center shadow-md" aria-hidden>
          <span className="block bg-alert-500 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-white">{day.toLocaleString('en-US', { month: 'short' })}</span>
          <span className="block px-3 py-1 text-xl font-extrabold leading-none tabular-nums text-ink-900">{day.getDate()}</span>
        </div>
        <span className={cn('absolute right-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-bold shadow', past ? 'bg-primary-700 text-white' : 'bg-emerald-500 text-white')}>
          {past ? 'Completed' : 'Upcoming'}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-2 font-display text-base font-bold leading-snug text-ink-900 group-hover:text-primary-700">{event.title}</h3>
        {event.description && <p className="mt-1.5 line-clamp-3 flex-1 text-[13px] leading-relaxed text-ink-600">{event.description}</p>}
        <div className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-[11px] font-semibold text-ink-500">
          <p className="flex items-center gap-1.5"><CalendarDays size={12} className="shrink-0 text-primary-500" /> {formatDate(event.start_datetime)}</p>
          {event.location && <p className="flex items-center gap-1.5"><MapPin size={12} className="shrink-0 text-primary-500" /> <span className="truncate">{event.location}</span></p>}
        </div>
      </div>
    </Link>
  )
}

/** Events for every young person: what is coming up and what already happened. Anyone can look; no account needed. */
export function EventsHighlightsSection({ events, isLoading }: { events: HomeEvent[]; isLoading: boolean }) {
  return (
    <section id="events" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-3">Calendar &amp; Events</p>
          <h2 className="max-w-3xl font-display text-3xl font-extrabold tracking-tighter2 text-ink-900 sm:text-4xl">
            Events for every young person in Lucena.
          </h2>
          <p className="mt-3 max-w-2xl text-ink-600">See what is coming up and what already happened. No account needed to look; sign in to register for an event.</p>
        </div>
        <Link to="/events" className="btn-secondary self-start whitespace-nowrap sm:self-end">
          Browse all events <ArrowRight size={16} />
        </Link>
      </header>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-72 animate-pulse rounded-2xl bg-ink-100" />)}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-ink-100 bg-white p-10 text-center">
          <CalendarDays size={36} className="mx-auto mb-3 text-ink-300" />
          <p className="text-sm text-ink-500">No events yet. Please check back soon.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {events.map(e => <EventTile key={e.id} event={e} />)}
        </div>
      )}
    </section>
  )
}
