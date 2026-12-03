import { plural } from '@/utils/plural'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, MapPin, Clock, ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react'
import MapLink from '@/components/ui/MapLink'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import CalendarIcon from '@/components/ui/CalendarIcon'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { holidayOn, HOLIDAY_KIND_LABEL } from '@/utils/phHolidays'
import { isUpcomingEvent } from '@/utils/events'

interface Event {
  id: number
  title: string
  event_type: string
  start_datetime: string
  end_datetime: string
  location: string
  is_published: boolean
}

const EVENT_TYPE_COLORS: Record<string, string> = {
  webinar:      'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  town_hall:    'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  workshop:     'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  consultation: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300',
  training:     'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  other:        'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
}

const MONTH_NAMES = ['January','February','March','April','May','June',
  'July','August','September','October','November','December']
const DAY_NAMES = ['Su','Mo','Tu','We','Th','Fr','Sa']

function sameDay(a: Date, y: number, m: number, d: number) {
  return a.getFullYear() === y && a.getMonth() === m && a.getDate() === d
}

type Cursor = { year: number; month: number }

/** A day is past once it has ended (today is not past). */
const isPastDay = (y: number, m: number, d: number) => new Date(y, m, d, 23, 59, 59, 999).getTime() < Date.now()

function MiniCalendar({ events, selected, onSelect, cursor, setCursor }: {
  events: Event[]; selected: number | null; onSelect: (day: number | null) => void
  cursor: Cursor; setCursor: (f: (c: Cursor) => Cursor) => void
}) {
  const today = new Date()

  const firstDay = new Date(cursor.year, cursor.month, 1).getDay()
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate()

  const eventDays = new Set(
    events
      .filter(e => {
        const d = new Date(e.start_datetime)
        return d.getFullYear() === cursor.year && d.getMonth() === cursor.month
      })
      .map(e => new Date(e.start_datetime).getDate())
  )

  const prev = () => { onSelect(null); setCursor(c => c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 }) }
  const next = () => { onSelect(null); setCursor(c => c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 }) }

  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  // pad to complete last row
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div className="select-none">
      {/* Month nav */}
      <div className="flex items-center justify-between mb-3">
        <button onClick={prev} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
          <ChevronLeft size={15} />
        </button>
        <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">
          {MONTH_NAMES[cursor.month]} {cursor.year}
        </span>
        <button onClick={next} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
          <ChevronRight size={15} />
        </button>
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 mb-1">
        {DAY_NAMES.map(d => (
          <div key={d} className="text-center text-[10px] font-semibold text-gray-400 dark:text-gray-500 py-1">{d}</div>
        ))}
      </div>

      {/* Days grid */}
      <div className="grid grid-cols-7 gap-y-0.5">
        {cells.map((day, i) => {
          if (!day) return <div key={i} />
          const isToday = day === today.getDate() && cursor.month === today.getMonth() && cursor.year === today.getFullYear()
          const hasEvent = eventDays.has(day)
          const holiday = holidayOn(cursor.year, cursor.month, day)
          const red = (i % 7 === 0) || !!holiday  // Sundays and holidays are red, like a printed calendar
          return (
            <div key={i} className="flex flex-col items-center py-0.5">
              <button
                type="button"
                onClick={() => onSelect(selected === day ? null : day)}
                aria-label={`${MONTH_NAMES[cursor.month]} ${day}${holiday ? `: ${holiday.name}` : ''}${hasEvent ? ': has events' : ': no events'}`}
                title={holiday?.name}
                aria-pressed={selected === day}
                className={cn(
                  'w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium transition-colors',
                  isToday ? 'bg-primary-600 text-white font-bold' : red ? 'text-red-600 dark:text-red-400' : 'text-gray-700 dark:text-gray-300',
                  'cursor-pointer',
                  !isToday && 'hover:bg-primary-50',
                  holiday && !isToday && 'bg-red-50 dark:bg-red-900/20',
                  hasEvent && !isToday && 'font-semibold',
                  selected === day && 'ring-2 ring-primary-500 ring-offset-1',
                )}
              >
                {day}
              </button>
              {hasEvent && <div className={cn('w-1.5 h-1.5 rounded-full mt-0.5', isToday ? 'bg-white' : isPastDay(cursor.year, cursor.month, day) ? 'bg-gray-300 dark:bg-gray-600' : 'bg-primary-500')} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface OrgCalendarWidgetProps {
  title?: string
  className?: string
  /** admin=true fetches all events including unpublished */
  admin?: boolean
}

export default function OrgCalendarWidget({ title = 'Calendar', className, admin }: OrgCalendarWidgetProps) {
  const { data: events = [], isLoading } = useQuery<Event[]>({
    queryKey: ['org-calendar-events'],
    queryFn: () => apiClient.get('/events/?ordering=start_datetime&page_size=200').then(r => {
      const raw = r.data
      return Array.isArray(raw) ? raw : (raw.results ?? [])
    }),
    staleTime: 1000 * 60 * 2,
  })

  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [cursor, setCursor] = useState<Cursor>({ year: new Date().getFullYear(), month: new Date().getMonth() })
  const selectedHoliday = selectedDay == null ? undefined : holidayOn(cursor.year, cursor.month, selectedDay)
  const dayEvents = selectedDay == null ? [] : events.filter(e => sameDay(new Date(e.start_datetime), cursor.year, cursor.month, selectedDay))
  // an event of a day that is over is a PAST event, never an upcoming one
  const selectedIsPast = selectedDay != null && isPastDay(cursor.year, cursor.month, selectedDay)
  const selectedIsToday = selectedDay != null && sameDay(new Date(), cursor.year, cursor.month, selectedDay)
  const upcoming = events
    .filter(e => isUpcomingEvent(e))
    .slice(0, 5)

  return (
    <div className={cn('card p-5 space-y-5', className)}>
      <div className="flex items-center gap-2">
        <CalendarDays size={17} className="text-primary-600 dark:text-primary-400" />
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-sm">{title}</h3>
      </div>

      {/* Mini calendar */}
      <MiniCalendar events={events} selected={selectedDay} onSelect={setSelectedDay} cursor={cursor} setCursor={setCursor} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-gray-500 dark:text-gray-400">
        <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-primary-500" /> Upcoming event</span>
        <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-gray-300 dark:bg-gray-600" /> Past event</span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full bg-red-50 text-center text-[8px] font-bold leading-3 text-red-600 ring-1 ring-red-200">1</span> Holiday</span>
        <span className="font-bold text-red-600">Sunday</span>
      </div>

      {selectedDay != null && selectedHoliday && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs dark:border-red-900 dark:bg-red-900/20" role="status">
          <p className="font-bold text-red-700 dark:text-red-300">{selectedHoliday.name}</p>
          <p className="text-red-600/80 dark:text-red-300/80">{HOLIDAY_KIND_LABEL[selectedHoliday.kind]} · {MONTH_NAMES[cursor.month]} {selectedDay}, {cursor.year}</p>
        </div>
      )}

      {selectedDay != null && dayEvents.length === 0 && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300" role="status">
          No event on {MONTH_NAMES[cursor.month]} {selectedDay}, {cursor.year}.
        </div>
      )}

      {selectedDay != null && dayEvents.length > 0 && (
        <div className={cn('rounded-xl border p-3', selectedIsPast ? 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/60' : 'border-primary-200 bg-primary-50/60 dark:border-primary-900 dark:bg-primary-900/20')} role="status">
          <p className={cn('mb-2 text-xs font-bold', selectedIsPast ? 'text-gray-600 dark:text-gray-300' : 'text-primary-800 dark:text-primary-200')}>
            {selectedIsPast ? 'Past' : selectedIsToday ? "Today's" : 'Upcoming'} {plural(dayEvents.length, 'event')} on {MONTH_NAMES[cursor.month]} {selectedDay}, {cursor.year}
          </p>
          <div className="space-y-2">
            {dayEvents.map(ev => (
              <Link key={ev.id} to={`/events?event=${ev.id}`} className="block rounded-lg bg-white p-2.5 text-xs transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:bg-gray-800">
                <p className="font-semibold text-gray-900 dark:text-gray-100">{ev.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
                  <span className="flex items-center gap-1"><Clock size={10} />{new Date(ev.start_datetime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  {ev.location && <span className="flex items-center gap-1"><MapPin size={10} /><MapLink place={ev.location} /></span>}
                  <span className={cn('rounded px-1.5 py-0.5 font-medium', EVENT_TYPE_COLORS[ev.event_type] ?? EVENT_TYPE_COLORS.other)}>{ev.event_type.replace('_', ' ')}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-gray-100 dark:border-gray-800 pt-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">Upcoming</p>

        {isLoading ? (
          <div className="space-y-2">
            {[1,2,3].map(i => <div key={i} className="skeleton h-10 w-full rounded-lg" />)}
          </div>
        ) : upcoming.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">No upcoming events</p>
        ) : (
          <div className="space-y-1.5">
            {upcoming.map(event => {
              const d = new Date(event.start_datetime)
              return (
                <Link
                  key={event.id}
                  to={`/events?event=${event.id}`}
                  title={`Open ${event.title}`}
                  className="group flex items-start gap-3 rounded-xl p-2 transition-colors hover:bg-primary-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:bg-gray-800"
                >
                  {/* The same turquoise calendar tile as the Events page, a little smaller */}
                  <CalendarIcon date={d} className="flex" sizeClass="w-9 h-9 rounded-lg" />
                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-snug text-gray-800 group-hover:text-primary-800 dark:text-gray-200 line-clamp-2">{event.title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn('text-[10px] px-1.5 py-0.5 rounded font-medium capitalize', EVENT_TYPE_COLORS[event.event_type] ?? EVENT_TYPE_COLORS.other)}>
                        {event.event_type.replace('_', ' ')}
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-gray-500 dark:text-gray-400">
                        <Clock size={9} />
                        {d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {event.location && (
                      <p className="mt-0.5 flex items-start gap-1 text-[10px] leading-snug text-gray-500 dark:text-gray-400">
                        <MapPin size={9} className="mt-0.5 flex-shrink-0" /> <MapLink place={event.location} className="line-clamp-2" />
                      </p>
                    )}
                  </div>
                  <ChevronRight size={14} className="mt-3 flex-shrink-0 text-gray-300 transition-colors group-hover:text-primary-500" aria-hidden />
                </Link>
              )
            })}
            <Link to="/events" className="mt-2 flex items-center justify-center gap-1.5 rounded-xl border border-primary-100 bg-primary-50/60 py-2 text-xs font-semibold text-primary-700 transition-colors hover:bg-primary-100">
              See all events <ArrowRight size={13} />
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
