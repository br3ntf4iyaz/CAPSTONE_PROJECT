import { useState } from 'react'
import { requireSignIn } from '@/utils/requireSignIn'
import { useAuthStore, authStore } from '@/store/authStore'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, MapPin, Users, ExternalLink, ShieldCheck, Lock, UserMinus, Download, Hash, CheckCircle2, ChevronDown } from 'lucide-react'
import MapLink from '@/components/ui/MapLink'
import { Link, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { formatDateTime, cn, toArray } from '@/utils'
import { EVENT_TYPE_COLORS, isUpcomingEvent } from '@/utils/events'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'
import { EmptyState } from '@/components/ui/EmptyState'
import CalendarIcon from '@/components/ui/CalendarIcon'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import EventRegisterModal, { type RegistrationDetails } from '../components/EventRegisterModal'
import GalleryViewer from '@/components/ui/GalleryViewer'

interface Event {
  id: number
  title: string
  event_type: string
  description: string
  location?: string
  meeting_link?: string
  thumbnail?: string | null
  photos?: { id: number; url: string }[]
  start_datetime: string
  end_datetime?: string
  capacity?: number
  registration_count: number
  is_registered?: boolean
  is_attended?: boolean
  check_in_active?: boolean
  requires_approval?: boolean
  registration_status?: 'pending' | 'approved' | 'declined' | null
}

const ALL_TYPES = ['webinar', 'town_hall', 'workshop', 'consultation', 'training', 'other']

function toICSDate(dateStr: string): string {
  return new Date(dateStr).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
}

function downloadICS(event: Event) {
  const start = toICSDate(event.start_datetime)
  const end   = event.end_datetime ? toICSDate(event.end_datetime) : start
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LYDO//LYDOP//EN',
    'BEGIN:VEVENT',
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${event.title}`,
    event.description ? `DESCRIPTION:${event.description.replace(/\n/g, '\\n')}` : '',
    event.location    ? `LOCATION:${event.location}` : '',
    event.meeting_link ? `URL:${event.meeting_link}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).join('\r\n')

  const blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `${event.title.replace(/[^a-z0-9]/gi, '-')}.ics`
  a.click()
  URL.revokeObjectURL(url)
}

/** A proper question in the site's own dialog (not the browser's), before a person gives up their place. */
function confirmCancelRequest(event: { title: string }) {
  return confirmDialog({
    title: 'Are you sure you want to cancel your request?',
    description: `Your registration request for "${event.title}" will be withdrawn and your slot given up. You can register again later if there are still slots.`,
    confirmLabel: 'Yes, cancel request',
    cancelLabel: 'Keep my request',
    tone: 'danger',
  })
}

function confirmUnregister(event: { title: string; requires_approval?: boolean }) {
  return confirmDialog({
    title: 'Are you sure you want to unregister?',
    description: `You will give up your place in "${event.title}".${event.requires_approval ? ' If you register again, LYDO will have to approve you again.' : ''}`,
    confirmLabel: 'Yes, unregister',
    cancelLabel: 'Keep my place',
    tone: 'danger',
  })
}

export default function YouthCalendarPage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'all' | 'upcoming' | 'registered'>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [showPast, setShowPast] = useState(false) // the events that already ended are folded away until asked for
  // /events?event=12 opens the details of that event (the calendars link here)
  const [searchParams] = useSearchParams()
  const [viewing, setViewing] = useState<number | null>(null)   // the photo of the open event shown larger
  const [selectedId, setSelectedId] = useState<number | null>(() => { const n = Number(searchParams.get('event')); return Number.isInteger(n) && n > 0 ? n : null })

  const { data: events = [], isLoading, isError, refetch } = useQuery<Event[]>({
    queryKey: ['youth-events'],
    queryFn: () => apiClient.get('/events/', { params: { page_size: 200 } }).then(r => toArray<Event>(r.data)),
    // always show where the registration really stands: LYDO may have approved it since the page was opened
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 20_000,
  })
  const [registerFor, setRegisterFor] = useState<Event | null>(null)

  const { data: verification } = useQuery<{ is_verified: boolean }>({
    queryKey: ['verification-status'],
    enabled: authStore.isAuthenticated,
    queryFn: () => apiClient.get('/verification/').then(r => r.data),
  })
  const signedIn = useAuthStore().isAuthenticated

  const isVerified = verification?.is_verified ?? false

  const registerMutation = useMutation({
    mutationFn: ({ eventId, details }: { eventId: number; details: RegistrationDetails }) => apiClient.post(`/events/${eventId}/register/`, details),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['youth-events'] })
      if (res?.data?.status === 'pending') toast.success('Request sent. LYDO will review it, and you are not registered until it is approved.', { duration: 6000 })
      else toast.success('Registered successfully!')
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.detail ?? 'Registration failed.'
      toast.error(msg)
    },
  })

  const unregisterMutation = useMutation({
    mutationFn: (eventId: number) => apiClient.post(`/events/${eventId}/unregister/`),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['youth-events'] })
      toast.success(res?.data?.detail?.includes('request') ? 'Registration request cancelled.' : 'Unregistered from event.')
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.detail ?? 'Failed to unregister.'
      toast.error(msg)
    },
  })

  const [checkinState, setCheckinState] = useState<{ eventId: number; code: string } | null>(null)

  const checkinMutation = useMutation({
    mutationFn: ({ eventId, code }: { eventId: number; code: string }) =>
      apiClient.post(`/events/${eventId}/checkin/`, { code }).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['youth-events'] })
      setCheckinState(null)
      toast.success('Checked in successfully!')
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.detail ?? 'Incorrect code. Try again.'
      toast.error(msg)
    },
  })

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />
  const registerModal = registerFor && (
    <EventRegisterModal event={registerFor} onClose={() => setRegisterFor(null)} onSubmit={details => registerMutation.mutateAsync({ eventId: registerFor.id, details })} />
  )

  const filteredEvents = events
    .filter(event => {
      if (tab === 'upcoming' && !isUpcomingEvent(event)) return false
      if (tab === 'registered' && !event.registration_status) return false
      if (typeFilter !== 'all' && event.event_type !== typeFilter) return false
      return true
    })
    .sort((a, b) => new Date(a.start_datetime).getTime() - new Date(b.start_datetime).getTime())

  // The events that are still to come come first, by month. The ones that ended are folded under "Past events", the newest first.
  type Item = { kind: 'heading'; label: string } | { kind: 'pastToggle'; count: number; open: boolean } | { kind: 'event'; event: Event }
  const monthOf = (e: Event) => new Date(e.start_datetime).toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const upcomingList = filteredEvents.filter(isUpcomingEvent)
  const pastList = filteredEvents.filter(e => !isUpcomingEvent(e)).reverse()
  const upcomingCount = events.filter(isUpcomingEvent).length
  const displayItems: Item[] = []
  const pushGrouped = (list: Event[]) => {
    let last = ''
    for (const e of list) {
      const m = monthOf(e)
      if (m !== last) { displayItems.push({ kind: 'heading', label: m }); last = m }
      displayItems.push({ kind: 'event', event: e })
    }
  }
  pushGrouped(upcomingList)
  if (tab !== 'upcoming' && pastList.length > 0) {
    const open = showPast || upcomingList.length === 0
    displayItems.push({ kind: 'pastToggle', count: pastList.length, open })
    if (open) pushGrouped(pastList)
  }

  return (
    <div className="space-y-6">
      {registerModal}
      {/* Hero, in the same banner style as the other pages */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white p-8 sm:p-10">
        <div className="absolute inset-0 opacity-[0.07] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div aria-hidden className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-accent-400/20 blur-2xl pointer-events-none" />
        <div className="relative max-w-3xl">
          <p className="eyebrow-on-dark mb-3">Events</p>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tighter2 leading-[1.05] mb-3">Calendar &amp; Events</h1>
          <p className="text-primary-100 text-lg leading-relaxed">Stay updated on upcoming events and activities across Lucena City.</p>
          <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm">
            <CalendarDays size={15} className="text-accent-300" />
            {upcomingCount === 0 ? 'No Upcoming Events Yet' : `${upcomingCount} Upcoming Event${upcomingCount === 1 ? '' : 's'}`}
          </span>
        </div>
      </header>

      {/* A visitor can read every event; registering needs an account */}
      {!signedIn && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary-200 bg-primary-50 p-4">
          <Lock size={18} className="flex-shrink-0 text-primary-600" />
          <p className="min-w-0 flex-1 basis-48 text-sm text-primary-900">
            <span className="font-semibold">Sign in to join</span> — anyone can browse the events; registering needs an account with a verified ID.
          </p>
          <Link to="/login?next=%2Fevents" className="btn-primary btn-sm flex-shrink-0">Sign in</Link>
        </div>
      )}

      {/* Verification banner */}
      {signedIn && !isVerified && (
        <div className="flex flex-wrap items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200">
          <Lock size={18} className="text-amber-600 flex-shrink-0" />
          <p className="min-w-0 flex-1 basis-48 text-sm text-amber-800">
            <span className="font-semibold">Identity verification required</span> — you must verify your ID before registering for events.
          </p>
          <Link
            to="/verify-identity"
            className="btn-sm text-xs font-semibold text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg px-3 py-1.5 transition-colors flex-shrink-0"
          >
            Verify now →
          </Link>
        </div>
      )}

      {/* Status Tabs */}
      <div className="flex gap-2 flex-wrap">
        {[
          { key: 'all',        label: 'All Events' },
          { key: 'upcoming',   label: 'Upcoming' },
          { key: 'registered', label: 'My Events' },
        ].map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key as any)}
            className={cn(
              'px-4 py-2 rounded-xl text-sm font-semibold transition-colors',
              tab === key
                ? 'bg-primary-600 text-white border border-primary-600 shadow-md shadow-primary-600/20'
                : 'bg-white text-primary-700 border border-primary-200 hover:bg-primary-50'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Event Type Filter */}
      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setTypeFilter('all')}
          className={cn(
            'px-3 py-1 rounded-full text-xs font-medium transition-colors border',
            typeFilter === 'all'
              ? 'bg-primary-600 text-white border-primary-600'
              : 'bg-white text-primary-700 border-primary-200 hover:border-primary-400 hover:bg-primary-50'
          )}
        >
          All Types
        </button>
        {ALL_TYPES.map(type => (
          <button
            key={type}
            onClick={() => setTypeFilter(type === typeFilter ? 'all' : type)}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-medium transition-colors border capitalize',
              typeFilter === type
                ? 'bg-primary-600 text-white border-primary-600'
                : 'bg-white text-primary-700 border-primary-200 hover:border-primary-400 hover:bg-primary-50'
            )}
          >
            {type.replace('_', ' ')}
          </button>
        ))}
      </div>

      {/* Events List */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filteredEvents.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No events found"
            description={
              tab === 'registered'
                ? "You haven't registered for any events yet."
                : 'No events match your current filter.'
            }
            className="py-12 md:col-span-2"
          />
        ) : (
          displayItems.map(item => {
            if (item.kind === 'heading') {
              return (
                <h2 key={`h-${item.label}-${displayItems.indexOf(item)}`} className="flex items-center gap-2 pt-2 text-sm font-extrabold uppercase tracking-wider text-primary-800 md:col-span-2">
                  <span className="h-px flex-1 bg-primary-100" />{item.label}<span className="h-px flex-1 bg-primary-100" />
                </h2>
              )
            }
            if (item.kind === 'pastToggle') {
              return (
                <button key="past-toggle" type="button" onClick={() => setShowPast(v => !v)} aria-expanded={item.open}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-primary-200 bg-white px-5 py-3.5 text-left text-base font-bold text-primary-800 shadow-sm transition-all duration-200 hover:border-primary-500 hover:bg-primary-50 hover:shadow-md hover:shadow-primary-600/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 md:col-span-2">
                  <span className="flex items-center gap-2">
                    <CalendarDays size={18} className="text-primary-500" />
                    Past events
                    <span className="rounded-full bg-primary-600 px-2.5 py-0.5 text-xs font-bold text-white">{item.count}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-primary-600 group-hover:text-primary-800">
                    {item.open ? 'Hide' : 'Show'}
                    <ChevronDown size={18} className={cn('transition-transform duration-200', item.open && 'rotate-180')} />
                  </span>
                </button>
              )
            }
            const event = item.event
            const isPast = !isUpcomingEvent(event)
            const isFull = event.capacity != null && event.registration_count >= event.capacity

            return (
              <div key={event.id}
                role="button"
                tabIndex={0}
                aria-label={`View details of ${event.title}`}
                onClick={e => { if (!(e.target as HTMLElement).closest('a,button,input')) setSelectedId(event.id) }}
                onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) setSelectedId(event.id) }}
                className={cn(
                'cursor-pointer bg-white rounded-2xl border border-l-4 shadow-sm overflow-hidden transition-all duration-200 hover:shadow-lg hover:shadow-primary-600/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
                'border-primary-100 border-l-primary-500 hover:border-primary-300',   // a finished event keeps its colours: it is part of what LYDO did
                event.is_registered && 'ring-1 ring-emerald-200',
              )}>
                {/* Primary Event Cover Photo, or a placeholder of the same size */}
                <div className="aspect-video w-full overflow-hidden bg-ink-100">
                  {event.thumbnail
                    ? <img src={event.thumbnail} alt={event.title} loading="lazy" className="h-full w-full object-cover" />
                    : (
                      <div aria-hidden className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary-50 via-white to-accent-50 text-primary-300">
                        <CalendarDays size={40} />
                      </div>
                    )}
                </div>

                <div className="p-4 sm:p-6">
                  <div className="flex flex-col items-stretch gap-4">
                    <div className="flex items-start gap-4">
                    <CalendarIcon date={new Date(event.start_datetime)} className="hidden sm:flex" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-2">
                        <h3 className="text-lg font-bold text-primary-900">{event.title}</h3>
                        <span className={cn('badge', EVENT_TYPE_COLORS[event.event_type] || 'badge-gray')}>
                          {event.event_type.replace('_', ' ')}
                        </span>
                        {!isPast && !isFull && !event.registration_status && (
                          <span className="badge badge-green">Open</span>
                        )}
                        {!event.registration_status && event.requires_approval && !isPast && (
                          <span className="badge badge-gray" title="LYDO reviews each registration">Needs approval</span>
                        )}
                        {event.registration_status === 'pending' && (
                          <span className="badge badge-yellow flex items-center gap-1">Pending approval</span>
                        )}
                        {event.registration_status === 'declined' && (
                          <span className="badge badge-red flex items-center gap-1">Not approved</span>
                        )}
                        {event.is_registered && (
                          <span className="badge badge-green flex items-center gap-1">
                            <ShieldCheck size={10} /> Registered
                          </span>
                        )}
                        {isFull && !event.registration_status && (
                          <span className="badge badge-red">Full</span>
                        )}
                      </div>

                      {event.description && (
                        <p className="text-ink-700 mb-4 line-clamp-2">{event.description}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-sm text-primary-900">
                        <div className="flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-3 py-1">
                          <CalendarDays size={15} className="text-primary-500" />
                          {formatDateTime(event.start_datetime)}
                          {event.end_datetime && (
                            <span> – {formatDateTime(event.end_datetime)}</span>
                          )}
                        </div>
                        {event.location && (
                          <div className="flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-3 py-1">
                            <MapPin size={15} className="text-primary-500" />
                            <MapLink place={event.location} />
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-3 py-1">
                          <Users size={15} className="text-primary-500" />
                          {event.capacity
                            ? `${event.registration_count} / ${event.capacity}`
                            : `${event.registration_count} registered`}
                        </div>
                        {event.capacity != null && !isPast && (
                          isFull
                            ? <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-700">Full: no slots left</span>
                            : event.capacity - event.registration_count <= 5
                              ? <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">Only {event.capacity - event.registration_count} slot{event.capacity - event.registration_count === 1 ? '' : 's'} left</span>
                              : null
                        )}
                      </div>
                    </div>
                    </div>

                    {/* Action buttons, under the details so two cards fit side by side */}
                    <div className="flex flex-wrap items-center gap-2">
                      {event.meeting_link && (
                        <a
                          href={event.meeting_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary btn-sm flex items-center gap-1"
                        >
                          <ExternalLink size={14} /> Join
                        </a>
                      )}

                      {event.registration_status === 'pending' ? (
                        <>
                          <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-xs font-semibold text-amber-800">
                            Waiting for LYDO to approve
                          </span>
                          {!isPast && (
                            <button
                              className="btn-sm text-xs flex items-center gap-1 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 transition-colors rounded-lg px-3 py-1.5"
                              disabled={unregisterMutation.isPending}
                              onClick={async () => { if (await confirmCancelRequest(event)) unregisterMutation.mutate(event.id) }}
                            >
                              <UserMinus size={13} />
                              {unregisterMutation.isPending && unregisterMutation.variables === event.id ? 'Cancelling…' : 'Cancel request'}
                            </button>
                          )}
                        </>
                      ) : event.registration_status === 'declined' ? (
                        <div className="flex flex-col items-end gap-1.5">
                          <span className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-center text-xs font-semibold text-red-700">LYDO did not approve this</span>
                          {isPast ? null : isFull ? (
                            <span className="text-xs font-semibold text-ink-500">Sorry, no slots left</span>
                          ) : (
                            <button className="btn-primary btn-sm" disabled={registerMutation.isPending} onClick={() => setRegisterFor(event)}>Register again</button>
                          )}
                        </div>
                      ) : event.is_registered ? (
                        <>
                          <button
                            onClick={() => downloadICS(event)}
                            className="btn-sm text-xs flex items-center gap-1 border border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors rounded-lg px-3 py-1.5"
                            title="Save to your calendar app"
                          >
                            <Download size={13} /> Add to Calendar
                          </button>
                          {!isPast && (
                            <button
                              className="btn-sm text-xs flex items-center gap-1 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 transition-colors rounded-lg px-3 py-1.5"
                              disabled={unregisterMutation.isPending}
                              onClick={async () => {
                                if (await confirmUnregister(event)) unregisterMutation.mutate(event.id)
                              }}
                            >
                              <UserMinus size={13} />
                              {unregisterMutation.isPending && unregisterMutation.variables === event.id ? 'Removing…' : 'Unregister'}
                            </button>
                          )}
                        </>
                      ) : isPast ? (
                        <span className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-primary-200 bg-primary-50 text-primary-700">
                          Event Ended
                        </span>
                      ) : !signedIn ? (
                        <button type="button" onClick={e => { e.stopPropagation(); requireSignIn('register for events', '/events') }} className="btn-primary btn-sm">
                          Sign in to Register
                        </button>
                      ) : !isVerified ? (
                        <Link
                          to="/verify-identity"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg hover:bg-amber-100 transition-colors"
                        >
                          <Lock size={13} /> Verify to Register
                        </Link>
                      ) : isFull ? (
                        <span className="text-xs text-ink-400 font-medium px-3 py-1.5 bg-gray-100 rounded-lg">
                          Event Full
                        </span>
                      ) : (
                        <button
                          className="btn-primary btn-sm"
                          disabled={registerMutation.isPending}
                          onClick={() => setRegisterFor(event)}
                        >
                          {registerMutation.isPending && registerMutation.variables?.eventId === event.id ? 'Registering…' : 'Register'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ── Check-in section ── */}
                  {event.is_registered && event.is_attended && (
                    <div className="mt-4 pt-4 border-t border-emerald-100 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 size={13} /> Checked in
                    </div>
                  )}
                  {event.is_registered && event.check_in_active && !event.is_attended && (
                    <div className="mt-4 pt-4 border-t border-ink-100">
                      <p className="text-xs font-semibold text-emerald-700 mb-2 flex items-center gap-1.5">
                        <Hash size={12} /> Check-in is open
                      </p>
                      {checkinState?.eventId === event.id ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={checkinState.code}
                            onChange={e => setCheckinState({ eventId: event.id, code: e.target.value.replace(/\D/g, '') })}
                            placeholder="6-digit code"
                            className="input text-sm w-36"
                            autoFocus
                          />
                          <button
                            onClick={() => checkinMutation.mutate({ eventId: event.id, code: checkinState.code })}
                            disabled={checkinState.code.length !== 6 || checkinMutation.isPending}
                            className="btn-primary btn-sm text-xs"
                          >
                            {checkinMutation.isPending ? 'Checking in…' : 'Submit'}
                          </button>
                          <button
                            onClick={() => setCheckinState(null)}
                            className="text-xs text-ink-500 hover:text-ink-700 transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setCheckinState({ eventId: event.id, code: '' })}
                          className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors rounded-lg px-3 py-1.5"
                        >
                          <Hash size={12} /> Enter check-in code
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* ── Event details ── */}
      {(() => {
        const ev = events.find(e => e.id === selectedId)
        if (!ev) return null
        const past = !isUpcomingEvent(ev)
        const full = ev.capacity != null && ev.registration_count >= ev.capacity
        const close = () => { setSelectedId(null); setViewing(null) }
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary-950/60 backdrop-blur-sm" onClick={close}>
            <div role="dialog" aria-modal="true" aria-label={ev.title} onClick={e => e.stopPropagation()}
              className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-white shadow-2xl">
              <div className="relative overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 text-white p-6">
                <div aria-hidden className="absolute inset-0 opacity-[0.07] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
                <div aria-hidden className="absolute -bottom-12 -right-12 w-40 h-40 rounded-full bg-accent-400/20 blur-2xl pointer-events-none" />
                <button onClick={close} aria-label="Close" className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white text-lg leading-none">×</button>
                <div className="relative flex items-center gap-4 pr-8">
                  <CalendarIcon date={new Date(ev.start_datetime)} className="flex" />
                  <div className="min-w-0">
                    <span className="inline-block mb-1 rounded-full bg-white/15 border border-white/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">{ev.event_type.replace('_', ' ')}</span>
                    <h2 className="font-display font-extrabold text-xl leading-tight">{ev.title}</h2>
                  </div>
                </div>
              </div>
              {/* the Primary Event Cover Photo in 16:9, or a placeholder of the same size */}
              {(() => {
                const everyPhoto = [...(ev.thumbnail ? [{ id: -1, url: ev.thumbnail }] : []), ...(ev.photos ?? [])]
                return (
                  <>
                    <div className="relative aspect-video w-full overflow-hidden bg-ink-100">
                      {ev.thumbnail
                        ? <img src={ev.thumbnail} alt={ev.title} className="h-full w-full object-cover" />
                        : <div aria-hidden className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary-50 via-white to-accent-50 text-primary-300"><CalendarDays size={48} /></div>}
                      {ev.thumbnail && everyPhoto.length > 1 && (
                        <button type="button" onClick={() => setViewing(0)} aria-label="View the photos larger" className="absolute inset-0 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white" />
                      )}
                    </div>
                    {(ev.photos?.length ?? 0) > 0 && (
                      <section className="px-6 pt-4" aria-label="Photos">
                        <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-primary-600">Photos</h3>
                        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {ev.photos!.map((ph, n) => (
                            <li key={ph.id}>
                              <button type="button" onClick={() => setViewing((ev.thumbnail ? 1 : 0) + n)} aria-label={`View photo ${n + 1} larger`}
                                className="block aspect-square w-full cursor-zoom-in overflow-hidden rounded-xl border border-ink-100 bg-ink-50">
                                <img src={ph.url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 hover:scale-105" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    {viewing !== null && everyPhoto.length > 0 && <GalleryViewer photos={everyPhoto} start={Math.min(viewing, everyPhoto.length - 1)} onClose={() => setViewing(null)} layer={90} />}
                  </>
                )
              })()}
              <div className="p-6 space-y-4">
                {ev.description && <p className="text-sm text-ink-700 leading-relaxed whitespace-pre-line">{ev.description}</p>}
                <div className="flex flex-col gap-2 text-sm text-primary-900">
                  <div className="flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2">
                    <CalendarDays size={15} className="text-primary-500 shrink-0" />
                    <span>{formatDateTime(ev.start_datetime)}{ev.end_datetime && <> – {formatDateTime(ev.end_datetime)}</>}</span>
                  </div>
                  {ev.location && (
                    <div className="flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2">
                      <MapPin size={15} className="text-primary-500 shrink-0" /> <MapLink place={ev.location} />
                    </div>
                  )}
                  <div className="flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2">
                    <Users size={15} className="text-primary-500 shrink-0" />
                    {ev.capacity ? `${ev.registration_count} / ${ev.capacity} registered` : `${ev.registration_count} registered`}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {ev.meeting_link && (
                    <a href={ev.meeting_link} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm flex items-center gap-1">
                      <ExternalLink size={14} /> Join
                    </a>
                  )}
                  {ev.registration_status !== 'pending' && ev.registration_status !== 'declined' && (
                    <button onClick={() => downloadICS(ev)} className="btn-sm text-xs flex items-center gap-1 border border-primary-200 text-primary-700 bg-primary-50 hover:bg-primary-100 transition-colors rounded-lg px-3 py-1.5">
                      <Download size={13} /> Add to Calendar
                    </button>
                  )}
                  {ev.registration_status === 'pending' ? (
                    <>
                      <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">Waiting for LYDO to approve</span>
                      {!past && (
                        <button
                          className="btn-sm text-xs flex items-center gap-1 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 transition-colors rounded-lg px-3 py-1.5"
                          disabled={unregisterMutation.isPending}
                          onClick={async () => { if (await confirmCancelRequest(ev)) unregisterMutation.mutate(ev.id) }}
                        >
                          <UserMinus size={13} /> Cancel request
                        </button>
                      )}
                    </>
                  ) : ev.registration_status === 'declined' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700">LYDO did not approve this</span>
                      {past ? null : full ? <span className="text-xs font-semibold text-ink-500">Sorry, no slots left</span> : <button className="btn-primary btn-sm" onClick={() => setRegisterFor(ev)}>Register again</button>}
                    </div>
                  ) : ev.is_registered ? (
                    !past && (
                      <button
                        className="btn-sm text-xs flex items-center gap-1 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 transition-colors rounded-lg px-3 py-1.5"
                        disabled={unregisterMutation.isPending}
                        onClick={async () => { if (await confirmUnregister(ev)) unregisterMutation.mutate(ev.id) }}
                      >
                        <UserMinus size={13} /> Unregister
                      </button>
                    )
                  ) : past ? (
                    <span className="text-xs text-ink-400 font-medium px-3 py-1.5 bg-gray-100 rounded-lg">Event Ended</span>
                  ) : !signedIn ? (
                    <button type="button" onClick={() => requireSignIn('register for events', '/events')} className="btn-primary btn-sm">Sign in to Register</button>
                  ) : !isVerified ? (
                    <Link to="/verify-identity" className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg hover:bg-amber-100 transition-colors">
                      <Lock size={13} /> Verify to Register
                    </Link>
                  ) : full ? (
                    <span className="text-xs text-ink-400 font-medium px-3 py-1.5 bg-gray-100 rounded-lg">Event Full</span>
                  ) : (
                    <button className="btn-primary btn-sm" disabled={registerMutation.isPending} onClick={() => setRegisterFor(ev)}>
                      {registerMutation.isPending && registerMutation.variables?.eventId === ev.id ? 'Registering…' : 'Register'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
