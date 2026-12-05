import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ArrowRight, MapPin, Users } from 'lucide-react'
import CalendarIcon from '@/components/ui/CalendarIcon'
import MapLink from '@/components/ui/MapLink'
import { cn, formatDateTime } from '@/utils'
import { EVENT_TYPE_COLORS } from '@/utils/events'
import type { PublicEvent } from './types'

const PILL = 'flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-3 py-1'
const monthOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

export function EventsSection({ events, isLoading, gated }: { events?: PublicEvent[]; isLoading: boolean; gated: (dest: string) => () => void }) {
  // ── Upcoming Events ──────────────────────────────────────────────
  return (
    <section id="events" className="bg-paper-50 py-20 sm:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-[76rem] mx-auto">
        <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-10">
          <div>
            <p className="eyebrow mb-3">Events Calendar</p>
            <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-ink-900 tracking-tighter2">
              Upcoming events in Lucena City.
            </h2>
            <p className="text-ink-600 mt-2 max-w-lg">
              Browse what's coming up — sign in to register your spot.
            </p>
          </div>
          <button
            onClick={gated('/calendar')}
            className="btn-secondary self-start sm:self-end whitespace-nowrap"
          >
            View full calendar <ArrowRight size={16} />
          </button>
        </header>

        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-32 rounded-2xl bg-ink-100/50 animate-pulse" />
            ))}
          </div>
        ) : events && events.length > 0 ? (
          // the same cards as the Events page: month dividers, the tear-off calendar, and the details in blue pills
          <div className="space-y-4">
            {events.map((evt, i) => {
              const month = monthOf(evt.start_datetime)
              const isFull = evt.capacity != null && evt.capacity > 0 && evt.registration_count >= evt.capacity
              return (
                <Fragment key={evt.id}>
                  {(i === 0 || monthOf(events[i - 1].start_datetime) !== month) && (
                    <div className="flex items-center gap-3 pt-2">
                      <span className="h-px flex-1 bg-primary-100" />
                      <h3 className="text-sm font-extrabold uppercase tracking-wider text-primary-800">{month}</h3>
                      <span className="h-px flex-1 bg-primary-100" />
                    </div>
                  )}
                  <article className="rounded-2xl border border-l-4 border-primary-100 border-l-primary-500 bg-white shadow-sm overflow-hidden transition-all duration-200 hover:border-primary-300 hover:shadow-lg hover:shadow-primary-600/10">
                    <div className="flex flex-col items-stretch gap-3 p-4 sm:flex-row sm:items-start sm:gap-4 sm:p-6">
                      <CalendarIcon date={new Date(evt.start_datetime)} className="hidden sm:flex" />
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <Link to={`/events?event=${evt.id}`} className="text-lg font-bold text-primary-900 hover:text-primary-600">{evt.title}</Link>
                          {evt.event_type && <span className={cn('badge capitalize', EVENT_TYPE_COLORS[evt.event_type] || 'badge-gray')}>{evt.event_type.replace('_', ' ')}</span>}
                          <span className={cn('badge', isFull ? 'badge-red' : 'badge-green')}>{isFull ? 'Full' : 'Open'}</span>
                          {evt.requires_approval && <span className="badge badge-gray" title="LYDO reviews each registration">Needs approval</span>}
                        </div>
                        {evt.description && <p className="mb-4 line-clamp-2 text-ink-700">{evt.description}</p>}
                        <div className="flex flex-wrap items-center gap-2 text-sm text-primary-900">
                          <div className={PILL}>
                            <CalendarDays size={15} className="shrink-0 text-primary-500" />
                            <span>{formatDateTime(evt.start_datetime)}{evt.end_datetime && ` – ${formatDateTime(evt.end_datetime)}`}</span>
                          </div>
                          {evt.location && (
                            <div className={PILL}>
                              <MapPin size={15} className="shrink-0 text-primary-500" />
                              <MapLink place={evt.location} />
                            </div>
                          )}
                          <div className={PILL}>
                            <Users size={15} className="shrink-0 text-primary-500" />
                            {evt.capacity ? `${evt.registration_count} / ${evt.capacity}` : `${evt.registration_count} registered`}
                          </div>
                        </div>
                      </div>
                      {!isFull && (
                        <button type="button" onClick={gated(`/events?event=${evt.id}`)} className="btn-primary btn-sm shrink-0 justify-center">
                          Register
                        </button>
                      )}
                    </div>
                  </article>
                </Fragment>
              )
            })}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-ink-100 p-10 text-center">
            <CalendarDays size={36} className="text-ink-300 mx-auto mb-3" />
            <p className="text-ink-500 text-sm">No upcoming events right now — check back soon.</p>
          </div>
        )}
      </div>
    </section>
  )
}
