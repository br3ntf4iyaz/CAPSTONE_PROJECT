import AdminHero from '@/components/ui/AdminHero'
import { plural } from '@/utils/plural'
import { CalendarDays as HeroIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CalendarDays, Plus, Edit2, Trash2, Eye, EyeOff, X, Star,
  Users, CheckCircle2, Circle, UserCheck, Hash, PlayCircle, StopCircle, Image as ImageIcon,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDateTime, cn, toArray } from '@/utils'
import { confirmDeletion } from '@/components/ui/ConfirmDialog'
import { titleCase } from '@/utils/formalLabels'
import PhotoManager from '../components/PhotoManager'
import { draftFromEvent, emptyDraft, photoProblem, photosChanged, syncEventPhotos, type PhotoDraft } from '../components/jobPhotos'

interface Event {
  id: number
  title: string
  event_type: string
  description: string
  location: string
  meeting_link: string
  thumbnail: string | null
  photos?: { id: number; url: string }[]
  start_datetime: string
  end_datetime: string
  capacity: number | null
  is_published: boolean
  is_featured: boolean
  check_in_active: boolean
  requires_approval: boolean
  registration_count: number
  pending_count?: number
}

interface AttendanceRecord {
  id: number
  user: number
  user_email: string
  user_full_name: string
  reg_full_name?: string
  reg_age?: number | null
  reg_barangay?: string
  reg_gender?: string
  registered_at: string
  attended: boolean
  status: 'pending' | 'approved' | 'declined'
}

const EVENT_TYPES = ['webinar', 'town_hall', 'workshop', 'consultation', 'training', 'other']

const EMPTY_FORM = {
  title: '', event_type: 'webinar', description: '', location: '',
  meeting_link: '', start_datetime: '', end_datetime: '', capacity: '',
  is_featured: false,
  is_published: false,
  requires_approval: false,
}

// ── Attendance Modal ───────────────────────────────────────────────────────────

function AttendanceModal({ event, onClose }: { event: Event; onClose: () => void }) {
  const qc = useQueryClient()
  const [activeCode, setActiveCode] = useState<string | null>(null)
  const [checkInActive, setCheckInActive] = useState(event.check_in_active)

  const { data: records = [], isLoading } = useQuery<AttendanceRecord[]>({
    queryKey: ['event-attendance', event.id],
    queryFn: () => apiClient.get(`/events/${event.id}/attendance/`).then(r => toArray<AttendanceRecord>(r.data)),
    refetchInterval: checkInActive ? 5000 : false,
  })

  const toggleAttendance = useMutation({
    mutationFn: ({ regId, attended }: { regId: number; attended: boolean }) =>
      apiClient.patch(`/events/${event.id}/attendance/${regId}/`, { attended }).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['event-attendance', event.id] }),
    onError: () => toast.error('Failed to update attendance'),
  })

  const startCheckin = useMutation({
    mutationFn: () => apiClient.post(`/events/${event.id}/start-checkin/`).then(r => r.data as { check_in_code: string }),
    onSuccess: (data) => {
      setActiveCode(data.check_in_code)
      setCheckInActive(true)
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
    },
    onError: () => toast.error('Failed to start check-in'),
  })

  const endCheckin = useMutation({
    mutationFn: () => apiClient.post(`/events/${event.id}/end-checkin/`),
    onSuccess: () => {
      setActiveCode(null)
      setCheckInActive(false)
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
    },
    onError: () => toast.error('Failed to end check-in'),
  })

  const review = useMutation({
    mutationFn: ({ regId, decision }: { regId: number; decision: 'approve' | 'decline' }) =>
      apiClient.post(`/events/${event.id}/registrations/${regId}/review/`, { decision }).then(r => r.data),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['event-attendance', event.id] })
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
      toast.success(v.decision === 'approve' ? 'Registration approved. The person was notified.' : 'Registration declined. The person was notified.')
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not save your decision. Please try again.'),
  })

  const pendingRecords = records.filter(r => r.status === 'pending')
  const approvedRecords = records.filter(r => r.status === 'approved')
  const declinedRecords = records.filter(r => r.status === 'declined')
  const attendedCount = approvedRecords.filter(r => r.attended).length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4 my-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink-800">Registrations and attendance — {event.title}</h2>
            <p className="text-sm text-ink-500 mt-0.5">
              {approvedRecords.length} registered{event.capacity ? ` of ${event.capacity}` : ''} · {attendedCount} attended
              {pendingRecords.length > 0 && <span className="font-semibold text-amber-700"> · {pendingRecords.length} waiting for approval</span>}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        {/* ── Check-in section ── */}
        <div className={cn(
          'rounded-xl border p-4',
          checkInActive ? 'bg-emerald-50 border-emerald-200' : 'bg-ink-50 border-ink-200'
        )}>
          {checkInActive && activeCode ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Hash size={15} className="text-emerald-600" />
                <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wide">Check-in active</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-4xl font-extrabold tracking-widest text-emerald-800 select-all">
                  {activeCode}
                </span>
                <span className="text-xs text-emerald-600">Announce this code to attendees</span>
              </div>
              <button
                onClick={() => endCheckin.mutate()}
                disabled={endCheckin.isPending}
                className="flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-800 transition-colors"
              >
                <StopCircle size={14} /> End check-in
              </button>
            </div>
          ) : checkInActive ? (
            <div className="space-y-2">
              <p className="text-xs text-emerald-700 font-semibold">Check-in is active (code was set before this session)</p>
              <button
                onClick={() => endCheckin.mutate()}
                disabled={endCheckin.isPending}
                className="flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-800 transition-colors"
              >
                <StopCircle size={14} /> End check-in
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-ink-700">Event code check-in</p>
                <p className="text-xs text-ink-500 mt-0.5">Generate a 6-digit code for attendees to self-check-in</p>
              </div>
              <button
                onClick={() => startCheckin.mutate()}
                disabled={startCheckin.isPending}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-primary-600 text-white hover:bg-primary-700 transition-colors flex-shrink-0"
              >
                <PlayCircle size={14} /> Start check-in
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="py-8 text-center text-ink-400 text-sm">Loading registrations…</div>
        ) : records.length === 0 ? (
          <div className="py-8 text-center text-ink-400 text-sm">
            <Users size={28} className="mx-auto mb-2 opacity-30" />
            No registrations yet.
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto -mx-6 px-6 space-y-4">
            {pendingRecords.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-amber-700">Waiting for your approval ({pendingRecords.length})</p>
                <div className="divide-y divide-ink-100 rounded-xl border border-amber-200 bg-amber-50/50 px-3">
                  {pendingRecords.map(rec => (
                    <div key={rec.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink-800 truncate">{rec.reg_full_name || rec.user_full_name || '—'}</p>
                        <p className="text-xs text-ink-500 truncate">{rec.user_email}</p>
                        {rec.reg_full_name ? <p className="text-xs font-semibold text-ink-700">{[rec.reg_age ? `${rec.reg_age} yrs old` : '', rec.reg_gender, rec.reg_barangay].filter(Boolean).join(' · ')}</p> : <p className="text-xs italic text-ink-400">No details given (registered before they were required)</p>}
                      </div>
                      <div className="flex flex-shrink-0 gap-1.5">
                        <button
                          onClick={() => review.mutate({ regId: rec.id, decision: 'approve' })}
                          disabled={review.isPending}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >Approve</button>
                        <button
                          onClick={() => review.mutate({ regId: rec.id, decision: 'decline' })}
                          disabled={review.isPending}
                          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >Decline</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {approvedRecords.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-emerald-700">Registered ({approvedRecords.length})</p>
              <div className="divide-y divide-ink-100">
                {approvedRecords.map(rec => (
                  <div key={rec.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-800 truncate">{rec.reg_full_name || rec.user_full_name || '—'}</p>
                      <p className="text-xs text-ink-500 truncate">{rec.user_email}</p>
                      {rec.reg_full_name && <p className="text-xs text-ink-600">{[rec.reg_age ? `${rec.reg_age} yrs old` : '', rec.reg_gender, rec.reg_barangay].filter(Boolean).join(' · ')}</p>}
                    </div>
                    <button
                      onClick={() => toggleAttendance.mutate({ regId: rec.id, attended: !rec.attended })}
                      disabled={toggleAttendance.isPending}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border flex-shrink-0',
                        rec.attended
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                      )}
                    >
                      {rec.attended
                        ? <><CheckCircle2 size={13} /> Attended</>
                        : <><Circle size={13} /> Mark Attended</>}
                    </button>
                  </div>
                ))}
              </div>
              </div>
            )}

            {declinedRecords.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-400">Declined ({declinedRecords.length})</p>
                <div className="divide-y divide-ink-100">
                  {declinedRecords.map(rec => (
                    <div key={rec.id} className="flex items-center justify-between gap-3 py-2 opacity-70">
                      <div className="min-w-0">
                        <p className="text-sm text-ink-700 truncate">{rec.reg_full_name || rec.user_full_name || '—'}</p>
                        <p className="text-xs text-ink-500 truncate">{rec.user_email}{rec.reg_full_name ? ` · ${[rec.reg_age ? `${rec.reg_age} yrs` : '', rec.reg_barangay].filter(Boolean).join(' · ')}` : ''}</p>
                      </div>
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">Declined</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button onClick={onClose} className="btn-secondary btn-sm">Close</button>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function AdminCalendarPage() {
  const qc = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [editTarget, setEditTarget] = useState<Event | null>(null)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  // the photos: what the server has, and what the form shows. Nothing is sent until Save.
  const [photoOriginal, setPhotoOriginal] = useState<PhotoDraft>(emptyDraft())
  const [photoDraft, setPhotoDraft] = useState<PhotoDraft>(emptyDraft())
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [saving, setSaving] = useState('')   // '' when idle, else what is being saved
  // an event already created in this window: pressing Save again after a failed photo must not create it twice
  const [createdId, setCreatedId] = useState<number | null>(null)
  const [filter, setFilter] = useState<'all' | 'featured'>('all')
  const [attendanceEvent, setAttendanceEvent] = useState<Event | null>(null)
  const [params, setParams] = useSearchParams()

  const { data: events = [], isLoading } = useQuery<Event[]>({
    queryKey: ['admin-events-full'],
    queryFn: () => apiClient.get('/events/', { params: { page_size: 200 } }).then(r => toArray<Event>(r.data)),
  })

  // a link such as /admin/calendar?event=5 (from the "New event registration" notice) opens the list of people who registered
  useEffect(() => {
    const id = Number(params.get('event'))
    if (!id || events.length === 0) return
    const found = events.find(e => e.id === id)
    if (found) setAttendanceEvent(found)
    setParams({}, { replace: true })
  }, [params, events, setParams])

  /** The words of the event, as JSON. Photos are not part of it, so saving the words never changes a photo. */
  const buildPayload = () => ({
    title: form.title,
    event_type: form.event_type,
    description: form.description,
    location: form.location,
    meeting_link: form.meeting_link,
    start_datetime: form.start_datetime,
    ...(form.end_datetime ? { end_datetime: form.end_datetime } : {}),
    capacity: form.capacity ? Number(form.capacity) : null,
    is_featured: form.is_featured,
    is_published: form.is_published,
    requires_approval: form.requires_approval,
  })

  /** What the server said about a field it refused. */
  const refusal = (err: any, fallback: string) => {
    const d = err?.response?.data
    if (!d || typeof d !== 'object') return fallback
    const [field, problem] = Object.entries(d)[0] ?? []
    const said = Array.isArray(problem) ? problem[0] : problem
    return typeof said === 'string' ? `${field && field !== 'non_field_errors' && field !== 'detail' ? `${titleCase(String(field))}: ` : ''}${said}` : fallback
  }

  /** Saves the words first, then only the photos that were changed (the event may already be published; nothing is unpublished). */
  const saveEvent = async () => {
    if (!form.title || !form.start_datetime || !form.description.trim()) {
      toast.error('Title, start date and description are required')
      return
    }
    setSaving('Saving…')
    let id = editTarget?.id ?? createdId
    try {
      if (id) await apiClient.patch(`/events/${id}/`, buildPayload())
      else { id = (await apiClient.post<Event>('/events/', buildPayload())).data.id; setCreatedId(id) }
    } catch (err) {
      toast.error(refusal(err, editTarget ? 'Failed to update event' : 'Failed to create event'))
      setSaving('')
      return
    }
    qc.invalidateQueries({ queryKey: ['admin-events-full'] })
    if (id && photosChanged(photoOriginal, photoDraft)) {
      try {
        await syncEventPhotos(id, photoOriginal, photoDraft, (done, total) => setSaving(`Saving photos ${done} of ${total}…`))
      } catch (err) {
        // the event is saved; stay here, showing what the server has, so the photo can be tried again
        toast.error(`The event was saved, but a photo was not: ${photoProblem(err)}`)
        try {
          const full = await apiClient.get<Event>(`/events/${id}/`).then(r => r.data)
          setPhotoOriginal(draftFromEvent(full)); setPhotoDraft(draftFromEvent(full))
        } catch { /* the form stays as it is */ }
        qc.invalidateQueries({ queryKey: ['admin-events-full'] })
        setSaving('')
        return
      }
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
    }
    toast.success(editTarget ? 'Event updated' : 'Event created')
    setSaving('')
    closeModal(true)
  }

  const deleteEvent = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/events/${id}/`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
      toast.success('Event deleted')
    },
    onError: () => toast.error('Failed to delete event'),
  })

  const togglePublished = useMutation({
    mutationFn: ({ id, is_published }: { id: number; is_published: boolean }) =>
      apiClient.patch(`/events/${id}/`, { is_published }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
      toast.success('Published status updated')
    },
    onError: () => toast.error('Failed to update'),
  })

  const toggleFeatured = useMutation({
    mutationFn: ({ id, is_featured }: { id: number; is_featured: boolean }) =>
      apiClient.patch(`/events/${id}/`, { is_featured }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['admin-events-full'] })
      toast.success(vars.is_featured ? 'Marked as featured' : 'Removed from featured')
    },
    onError: () => toast.error('Failed to update'),
  })

  const openCreate = () => {
    setEditTarget(null)
    setForm({ ...EMPTY_FORM })
    setPhotoOriginal(emptyDraft())
    setPhotoDraft(emptyDraft())
    setCreatedId(null)
    setShowModal(true)
  }

  const openEdit = async (e: Event) => {
    setEditTarget(e)
    setCreatedId(null)
    setForm({
      title:          e.title,
      event_type:     e.event_type,
      description:    e.description,
      location:       e.location,
      meeting_link:   e.meeting_link,
      start_datetime: e.start_datetime?.slice(0, 16) ?? '',
      end_datetime:   e.end_datetime?.slice(0, 16) ?? '',
      capacity:       e.capacity?.toString() ?? '',
      is_featured:    e.is_featured,
      is_published:   e.is_published,
      requires_approval: e.requires_approval,
    })
    setPhotoOriginal(draftFromEvent(e))
    setPhotoDraft(draftFromEvent(e))
    setShowModal(true)
    // the list may be a page old: the photos are read from the event itself before any can be changed
    setLoadingPhotos(true)
    try {
      const full = await apiClient.get<Event>(`/events/${e.id}/`).then(r => r.data)
      setPhotoOriginal(draftFromEvent(full)); setPhotoDraft(draftFromEvent(full))
    } catch {
      toast.error('The photos of this event could not be loaded. Close and open it again before changing photos.')
    } finally {
      setLoadingPhotos(false)
    }
  }

  const closeModal = (force = false) => {
    if (saving && !force) return
    setShowModal(false)
    setEditTarget(null)
    setForm({ ...EMPTY_FORM })
    setPhotoOriginal(emptyDraft())
    setPhotoDraft(emptyDraft())
    setCreatedId(null)
  }

  const handleSubmit = () => { void saveEvent() }

  if (isLoading) return <PageSpinner />

  const sorted = [...events].sort((a, b) =>
    new Date(a.start_datetime).getTime() - new Date(b.start_datetime).getTime()
  )
  const filtered    = filter === 'featured' ? sorted.filter(e => e.is_featured) : sorted
  const featuredCount = events.filter(e => e.is_featured).length
  const isPending   = !!saving

  return (
    <div className="space-y-5">
      {/* Header */}
      <AdminHero eyebrow="Programs and content" title="Calendar & Events" description={<>Create, publish, and manage youth events, registrations, schedules, and featured activities across Lucena City.<span className="mt-1 block text-xs font-semibold opacity-80">{events.length} total · {featuredCount} featured</span></>} icon={HeroIcon}
        actions={<button onClick={openCreate} className="btn-accent btn-sm"><Plus size={15} /> Create Event</button>} />

      {/* Registrations waiting for LYDO: shown here, so they never have to be searched for */}
      {(() => {
        const waiting = events.filter(e => (e.pending_count ?? 0) > 0)
        if (waiting.length === 0) return null
        const total = waiting.reduce((n, e) => n + (e.pending_count ?? 0), 0)
        return (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <div className="mb-3 flex items-center gap-2">
              <UserCheck size={17} className="text-amber-700" />
              <span className="text-sm font-extrabold text-amber-900">{total} registration{total === 1 ? '' : 's'} waiting for your approval</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {waiting.map(e => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setAttendanceEvent(e)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-amber-400"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink-800">{e.title}</span>
                    <span className="block text-xs text-ink-500">{formatDateTime(e.start_datetime)}</span>
                  </span>
                  <span className="flex-shrink-0 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-extrabold text-white">{e.pending_count} to review</span>
                </button>
              ))}
            </div>
          </div>
        )
      })()}

      {/* Featured strip */}
      {featuredCount > 0 && (
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Star size={16} className="text-yellow-600 fill-yellow-400" />
            <span className="text-sm font-semibold text-yellow-800">
              {plural(featuredCount, 'Featured Event')} ({featuredCount}) — displayed on the public home page
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {sorted.filter(e => e.is_featured).map(e => (
              <div key={e.id} className="flex items-center gap-2 bg-white border border-yellow-200 rounded-lg px-3 py-1.5 text-xs">
                <span className="font-medium text-gray-800">{e.title}</span>
                <span className="text-gray-400">{formatDateTime(e.start_datetime)}</span>
                <button
                  onClick={() => toggleFeatured.mutate({ id: e.id, is_featured: false })}
                  className="text-gray-400 hover:text-red-500 transition-colors ml-1"
                  title="Remove from featured"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex gap-2">
        {(['all', 'featured'] as const).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cn(
              'px-4 py-1.5 rounded-lg text-sm font-medium transition-colors',
              filter === f
                ? 'bg-primary-700 text-white'
                : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
            )}
          >
            {f === 'all' ? 'All Events' : `Featured (${featuredCount})`}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="table-wrap">
        {filtered.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No events"
            description={filter === 'featured' ? 'No featured events yet.' : 'Create your first event to get started.'}
            className="py-12"
          />
        ) : (
          <table className="[&_td]:!px-[7px] [&_th]:!px-[7px]">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Start</th>
                <th>End</th>
                <th>Location</th>
                <th>Reg.</th>
                <th>Featured</th>
                <th>Published</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(e => (
                <tr key={e.id} className="cursor-pointer hover:bg-primary-50/40" title="Click to see who registered"
                  onClick={ev => { if (!(ev.target as HTMLElement).closest('button, a, input, select, label')) setAttendanceEvent(e) }}>
                  <td className="min-w-[10rem] font-medium">
                    <div className="flex items-center gap-2">
                      {e.thumbnail
                        ? <img src={e.thumbnail} alt="" loading="lazy" className="h-8 w-14 flex-shrink-0 rounded object-cover" />
                        : <span aria-hidden className="flex h-8 w-14 flex-shrink-0 items-center justify-center rounded bg-gray-100 text-gray-300"><ImageIcon size={14} /></span>}
                      <div className="flex items-center gap-1">
                        {e.is_featured && <Star size={12} className="text-yellow-500 fill-yellow-400 flex-shrink-0" />}
                        {e.title}
                        {e.requires_approval && <span className="ml-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200">Needs approval</span>}
                      </div>
                    </div>
                  </td>
                  <td className="capitalize text-xs">{e.event_type.replace('_', ' ')}</td>
                  <td className="min-w-[5.5rem] max-w-[7.5rem] text-xs leading-snug">{formatDateTime(e.start_datetime)}</td>
                  <td className="min-w-[5.5rem] max-w-[7.5rem] text-xs leading-snug">{e.end_datetime ? formatDateTime(e.end_datetime) : '—'}</td>
                  {/* the whole place is shown: it wraps inside its column instead of being cut with "..." (the full text is also the tooltip) */}
                  <td className="min-w-[9rem] max-w-[17rem] whitespace-normal break-words text-xs leading-snug text-gray-600" title={e.location || undefined}>{e.location || '—'}</td>
                  <td className="whitespace-nowrap text-sm">
                    <button type="button" onClick={() => setAttendanceEvent(e)} title="See who registered"
                      className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-700 hover:bg-primary-100">
                      <Users size={12} /> {e.registration_count}{e.capacity ? ` / ${e.capacity}` : ''}
                    </button>
                    {(e.pending_count ?? 0) > 0 && (
                      <button type="button" onClick={() => setAttendanceEvent(e)} title="Review the registrations waiting for approval"
                        className="ml-1.5 inline-flex items-center rounded-full bg-amber-500 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-amber-600">
                        {e.pending_count} to approve
                      </button>
                    )}
                  </td>
                  <td>
                    <button
                      onClick={() => toggleFeatured.mutate({ id: e.id, is_featured: !e.is_featured })}
                      className={cn(
                        'p-1.5 rounded-lg transition-colors',
                        e.is_featured
                          ? 'bg-yellow-100 text-yellow-600 hover:bg-yellow-200'
                          : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                      )}
                      title={e.is_featured ? 'Remove from featured' : 'Mark as featured'}
                    >
                      <Star size={14} className={e.is_featured ? 'fill-yellow-500' : ''} />
                    </button>
                  </td>
                  <td>
                    <button
                      onClick={() => togglePublished.mutate({ id: e.id, is_published: !e.is_published })}
                      className={cn(
                        'p-1.5 rounded-lg transition-colors',
                        e.is_published
                          ? 'bg-green-100 text-green-700 hover:bg-green-200'
                          : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                      )}
                      title={e.is_published ? 'Unpublish' : 'Publish'}
                    >
                      {e.is_published ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  </td>
                  <td className="whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setAttendanceEvent(e)}
                        className="btn-secondary btn-sm text-xs p-1.5"
                        title="Registrations and attendance"
                      >
                        <UserCheck size={13} />
                      </button>
                      <button onClick={() => openEdit(e)} className="btn-secondary btn-sm text-xs p-1.5">
                        <Edit2 size={13} />
                      </button>
                      <button
                        onClick={async () => { if (await confirmDeletion({ what: 'event', name: e.title })) deleteEvent.mutate(e.id) }}
                        className="btn-danger btn-sm text-xs p-1.5"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 py-4 sm:px-4" onClick={() => closeModal()}>
          <div
            role="dialog" aria-modal="true" aria-label={editTarget ? 'Edit Event' : 'Create New Event'}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3.5 sm:px-6">
              <h2 className="text-base font-semibold">{editTarget ? 'Edit Event' : 'Create New Event'}</h2>
              <button onClick={() => closeModal()} aria-label="Close" className="rounded p-1 hover:bg-gray-100"><X size={18} className="text-gray-400" /></button>
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
              {/* 1. Event Information */}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">1. Event Information</legend>
                <div>
                  <label className="label" htmlFor="ev-title">Title *</label>
                  <input id="ev-title" className="input" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Event title" />
                </div>
                <div>
                  <label className="label" htmlFor="ev-type">Event Type</label>
                  <select id="ev-type" className="input" value={form.event_type} onChange={e => setForm(f => ({ ...f, event_type: e.target.value }))}>
                    {EVENT_TYPES.map(t => <option key={t} value={t}>{titleCase(t)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="ev-description">Description *</label>
                  <textarea id="ev-description" className="input min-h-[80px]" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Event details…" />
                </div>
              </fieldset>

              {/* 2. Event Schedule */}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">2. Event Schedule</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="ev-start">Start Date &amp; Time *</label>
                    <input id="ev-start" type="datetime-local" className="input" value={form.start_datetime} onChange={e => setForm(f => ({ ...f, start_datetime: e.target.value }))} />
                  </div>
                  <div>
                    <label className="label" htmlFor="ev-end">End Date &amp; Time</label>
                    <input id="ev-end" type="datetime-local" className="input" value={form.end_datetime} onChange={e => setForm(f => ({ ...f, end_datetime: e.target.value }))} />
                  </div>
                </div>
              </fieldset>

              {/* 3. Event Location */}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">3. Event Location</legend>
                <div>
                  <label className="label" htmlFor="ev-location">Location</label>
                  <input id="ev-location" className="input" value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} placeholder="Physical location" />
                </div>
                <div>
                  <label className="label" htmlFor="ev-link">Meeting Link (online)</label>
                  <input id="ev-link" className="input" type="url" value={form.meeting_link} onChange={e => setForm(f => ({ ...f, meeting_link: e.target.value }))} placeholder="https://meet.google.com/…" />
                </div>
              </fieldset>

              {/* 4. Registration Settings */}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">4. Registration Settings</legend>
                <div>
                  <label className="label" htmlFor="ev-capacity">Capacity (blank = unlimited)</label>
                  <input id="ev-capacity" className="input" type="number" value={form.capacity} onChange={e => setForm(f => ({ ...f, capacity: e.target.value }))} placeholder="e.g. 100" min={1} />
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4">
                  <input type="checkbox" id="requires_approval" checked={form.requires_approval} onChange={e => setForm(f => ({ ...f, requires_approval: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-sky-600 focus:ring-sky-400" />
                  <label htmlFor="requires_approval" className="cursor-pointer">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-sky-900">
                      <UserCheck size={14} className="text-sky-600" />
                      Registrations need LYDO approval
                    </div>
                    <p className="mt-0.5 text-xs text-sky-800">
                      When on, a young person who registers is Pending until you approve them under Registrations. When off, they are registered right away.
                    </p>
                  </label>
                </div>
              </fieldset>

              {/* 5. Event Visibility and Publication */}
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">5. Event Visibility and Publication</legend>
                <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-4">
                  <input type="checkbox" id="is_published" checked={form.is_published} onChange={e => setForm(f => ({ ...f, is_published: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-400" />
                  <label htmlFor="is_published" className="cursor-pointer">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-green-900"><Eye size={14} className="text-green-600" /> Published</div>
                    <p className="mt-0.5 text-xs text-green-800">Visible to young people. Untick to keep it as a draft that only administrators see. Photos can be changed any time, even after it is published.</p>
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-xl border-2 border-dashed border-yellow-300 bg-yellow-50 p-4">
                  <input type="checkbox" id="is_featured" checked={form.is_featured} onChange={e => setForm(f => ({ ...f, is_featured: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-yellow-500 focus:ring-yellow-400" />
                  <label htmlFor="is_featured" className="cursor-pointer">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-yellow-800">
                      <Star size={14} className="fill-yellow-500 text-yellow-500" />
                      Mark as Featured Event
                    </div>
                    <p className="mt-0.5 text-xs text-yellow-700">Featured events are highlighted on the public home page, with their Primary Event Cover Photo.</p>
                  </label>
                </div>
              </fieldset>

              {/* 6. Event Photos */}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">6. Event Photos <span className="font-normal normal-case tracking-normal text-gray-500">(optional)</span></legend>
                {loadingPhotos
                  ? <p className="rounded-lg bg-gray-50 px-3 py-6 text-center text-sm text-gray-500">Loading the photos of this event…</p>
                  : (
                    <PhotoManager
                      draft={photoDraft}
                      onChange={setPhotoDraft}
                      disabled={!!saving}
                      tip="Add an event poster or photos to make this event more engaging and recognizable to young people. Photos are optional: the event can be saved and published without them, and they can be changed later, even after it is published."
                      coverHint="Shown first, in 16:9. Best: the official event poster or a promotional graphic."
                      extraHint="Venue, speakers, partners, activities or documentation. Drag to reorder."
                    />
                  )}
              </fieldset>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-gray-100 px-5 py-3 sm:px-6">
              {saving && <span role="status" className="mr-auto text-xs text-gray-500">{saving}</span>}
              <button onClick={() => closeModal()} disabled={!!saving} className="btn-secondary btn-sm">Cancel</button>
              <button onClick={handleSubmit} disabled={isPending || loadingPhotos} className="btn-primary btn-sm">
                {isPending ? 'Saving…' : editTarget ? 'Save Changes' : 'Create Event'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attendance Modal */}
      {attendanceEvent && (
        <AttendanceModal
          event={attendanceEvent}
          onClose={() => setAttendanceEvent(null)}
        />
      )}
    </div>
  )
}
