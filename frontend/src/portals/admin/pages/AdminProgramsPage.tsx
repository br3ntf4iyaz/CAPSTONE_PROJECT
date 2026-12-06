import AdminHero from '@/components/ui/AdminHero'
import { UploadProgress, VideoPicker, uploadPercent } from '@/components/ui/Video'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, X, FolderOpen } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate, cn, toArray } from '@/utils'
import PhotoManager from '../components/PhotoManager'
import { draftFromProgram, emptyDraft, photoProblem, photosChanged, syncProgramPhotos, type PhotoDraft } from '../components/jobPhotos'

// ── Types ─────────────────────────────────────────────────────────────────────

interface YouthProgram {
  id: number
  thumbnail_url?: string | null
  video_url?: string | null
  title: string
  category: string
  category_display: string
  second_category: string
  categories: { key: string; label: string }[]
  status: string
  status_display: string
  submitter_type: string
  source?: string
  source_display?: string
  proposal_id?: number | null
  barangay: string
  description: string
  objectives: string
  target_beneficiaries: string
  male_participants: number
  female_participants: number
  start_date: string | null
  end_date: string | null
  location: string
  is_featured: boolean
  is_published: boolean
  contact_person: string
  contact_email: string
  contact_phone: string
  created_at: string
}

interface ProgramFormData {
  title: string
  category: string
  second_category: string
  status: string
  submitter_type: string
  barangay: string
  description: string
  objectives: string
  target_beneficiaries: string
  male_participants: number
  female_participants: number
  start_date: string
  end_date: string
  location: string
  is_featured: boolean
  is_published: boolean
  contact_person: string
  contact_email: string
  contact_phone: string
}

// ── Constants ─────────────────────────────────────────────────────────────────

const CATEGORY_OPTIONS = [
  { value: 'social_inclusion', label: 'Social Inclusion and Equity' },
  { value: 'health', label: 'Health' },
  { value: 'active_citizenship', label: 'Active Citizenship' },
  { value: 'peace_building', label: 'Peace Building and Security' },
  { value: 'education', label: 'Education' },
  { value: 'environment', label: 'Environment' },
  { value: 'governance', label: 'Governance' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'global_mobility', label: 'Global Mobility' },
  { value: 'economic', label: 'Economic Environment' },
]

const STATUS_OPTIONS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const SUBMITTER_TYPE_OPTIONS = [
  { value: 'sk', label: 'SK (Sangguniang Kabataan)' },
  { value: 'youth_org', label: 'Youth Organization' },
  { value: '', label: 'LYDO / Citywide' },
]

const EMPTY_FORM: ProgramFormData = {
  title: '',
  category: 'education',
  second_category: '',
  status: 'upcoming',
  submitter_type: '',
  barangay: '',
  description: '',
  objectives: '',
  target_beneficiaries: '',
  male_participants: 0,
  female_participants: 0,
  start_date: '',
  end_date: '',
  location: '',
  is_featured: false,
  is_published: true,
  contact_person: '',
  contact_email: '',
  contact_phone: '',
}

const PROGRAMS_URL = '/programs/'

/** One or two categories. The first one chosen is the main one (it picks the drawing of the card). */
function CategoryPicker({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const full = value.length >= 2
  const toggle = (key: string) => onChange(value.includes(key) ? value.filter(k => k !== key) : [...value, key].slice(0, 2))
  return (
    <fieldset>
      <legend className="label">Categories * <span className="font-normal text-ink-500">(choose one or two · {value.length} of 2)</span></legend>
      <div className="flex flex-wrap gap-2">
        {CATEGORY_OPTIONS.map(o => {
          const position = value.indexOf(o.value)
          const on = position >= 0
          return (
            <button key={o.value} type="button" aria-pressed={on} disabled={!on && full} onClick={() => toggle(o.value)}
              className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', on ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-primary-300', !on && full && 'cursor-not-allowed opacity-40')}>
              {o.label}{on && value.length === 2 && <span className="ml-1 opacity-80">({position === 0 ? 'main' : '2nd'})</span>}
            </button>
          )
        })}
      </div>
      {full && <p className="mt-1 text-xs text-ink-500">Two chosen. Press one again to remove it before picking another.</p>}
    </fieldset>
  )
}

// ── Program form modal ────────────────────────────────────────────────────────

interface ProgramModalProps {
  editProgram: YouthProgram | null
  onClose: () => void
  onSaved: () => void
}

function ProgramModal({ editProgram, onClose, onSaved }: ProgramModalProps) {
  const [form, setForm] = useState<ProgramFormData>(
    editProgram
      ? {
          title: editProgram.title,
          category: editProgram.category,
          second_category: editProgram.second_category ?? '',
          status: editProgram.status,
          submitter_type: editProgram.submitter_type,
          barangay: editProgram.barangay,
          description: editProgram.description,
          objectives: editProgram.objectives,
          target_beneficiaries: editProgram.target_beneficiaries,
          male_participants: editProgram.male_participants,
          female_participants: editProgram.female_participants,
          start_date: editProgram.start_date ?? '',
          end_date: editProgram.end_date ?? '',
          location: editProgram.location,
          is_featured: editProgram.is_featured,
          is_published: editProgram.is_published ?? true,
          contact_person: editProgram.contact_person,
          contact_email: editProgram.contact_email,
          contact_phone: editProgram.contact_phone,
        }
      : EMPTY_FORM
  )

  const setF = <K extends keyof ProgramFormData>(k: K, v: ProgramFormData[K]) =>
    setForm(p => ({ ...p, [k]: v }))

  // the photos: what the server has, and what the form shows. Nothing is sent until Save.
  const [photoOriginal, setPhotoOriginal] = useState<PhotoDraft>(() => draftFromProgram(editProgram ?? {}))
  const [photoDraft, setPhotoDraft] = useState<PhotoDraft>(() => draftFromProgram(editProgram ?? {}))
  const [loadingPhotos, setLoadingPhotos] = useState(!!editProgram)   // the list does not carry the gallery: it is read before any photo can be changed
  const [step, setStep] = useState('')
  useEffect(() => {
    if (!editProgram) return
    let live = true
    apiClient.get(`${PROGRAMS_URL}${editProgram.id}/`).then(r => {
      if (!live) return
      setPhotoOriginal(draftFromProgram(r.data)); setPhotoDraft(draftFromProgram(r.data))
    }).catch(() => toast.error('The photos of this program could not be loaded. Close and open it again before changing photos.'))
      .finally(() => { if (live) setLoadingPhotos(false) })
    return () => { live = false }
  }, [editProgram])

  // the program shows a picture or a video; with a video the picture, if any, is its cover
  const [media, setMedia] = useState<'image' | 'video'>(editProgram?.video_url ? 'video' : 'image')
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [removeVideo, setRemoveVideo] = useState(false)
  const [uploading, setUploading] = useState<number | null>(null)
  // a program already created in this window: pressing Save again after a failed upload must not create it twice
  const [createdId, setCreatedId] = useState<number | null>(null)

  const saveVideo = async (id: number) => {
    const fd = new FormData()
    if (media === 'video' && videoFile) fd.append('video', videoFile)
    else if (editProgram?.video_url && (media === 'image' || removeVideo)) fd.append('video', '')
    if (Array.from(fd.keys()).length === 0) return
    try {
      await apiClient.patch(`${PROGRAMS_URL}${id}/`, fd, { headers: { 'Content-Type': undefined as unknown as string }, onUploadProgress: uploadPercent(setUploading) })
    } finally {
      setUploading(null)
    }
  }

  /** The photos that were changed, after the words are saved. A refused photo says why; the form then shows what the server has so it can be tried again. */
  const savePhotos = async (id: number) => {
    if (!photosChanged(photoOriginal, photoDraft)) return
    try {
      await syncProgramPhotos(id, photoOriginal, photoDraft, (done, total) => setStep(`Saving photos ${done} of ${total}…`))
    } catch (e) {
      try {
        const full = await apiClient.get(`${PROGRAMS_URL}${id}/`).then(r => r.data)
        setPhotoOriginal(draftFromProgram(full)); setPhotoDraft(draftFromProgram(full))
      } catch { /* the form stays as it is */ }
      throw new Error(`The program was saved, but a photo was not: ${photoProblem(e)}`)
    } finally {
      setStep('')
    }
  }

  /** What the server said about a file or a field it refused. */
  const refusal = (err: any, fallback: string) => {
    if (err instanceof Error && !(err as any).response) return err.message
    const d = err?.response?.data
    if (!d || typeof d !== 'object') return fallback
    return Object.values(d).flat().filter(v => typeof v === 'string').join(' ') || fallback
  }

  const createM = useMutation({
    mutationFn: async (data: ProgramFormData) => {
      const res = createdId ? await apiClient.patch(`${PROGRAMS_URL}${createdId}/`, data) : await apiClient.post(PROGRAMS_URL, data)
      setCreatedId(res.data.id)
      await saveVideo(res.data.id)
      await savePhotos(res.data.id)
      return res
    },
    onSuccess: () => { toast.success('Program created'); onSaved(); onClose() },
    onError: (err: any) => { onSaved(); toast.error(refusal(err, 'Failed to create program')) },
  })

  const updateM = useMutation({
    mutationFn: async (data: ProgramFormData) => {
      const res = await apiClient.patch(`${PROGRAMS_URL}${editProgram!.id}/`, data)
      await saveVideo(editProgram!.id)
      await savePhotos(editProgram!.id)
      return res
    },
    onSuccess: () => { toast.success('Program updated'); onSaved(); onClose() },
    onError: (err: any) => { onSaved(); toast.error(refusal(err, 'Failed to update program')) },
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.category) { toast.error('Choose at least one category.'); return }
    const payload = {
      ...form,
      start_date: form.start_date || null,
      end_date: form.end_date || null,
    }
    editProgram ? updateM.mutate(payload as ProgramFormData) : createM.mutate(payload as ProgramFormData)
  }

  const saving = createM.isPending || updateM.isPending
  const section = 'text-xs font-bold uppercase tracking-wider text-primary-700'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 py-4 sm:px-4">
      <div
        role="dialog" aria-modal="true" aria-label={editProgram ? 'Edit Program' : 'New Program'}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5 sm:px-6">
          <h2 className="text-lg font-bold text-gray-900">{editProgram ? 'Edit Program' : 'New Program'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5 sm:px-6">

            {/* 1. Program Information */}
            <fieldset className="space-y-4">
              <legend className={cn(section, 'mb-1')}>1. Program Information</legend>
              <div>
                <label className="label" htmlFor="prog-title">Title *</label>
                <input id="prog-title" className="input w-full" value={form.title} onChange={e => setF('title', e.target.value)} required placeholder="Program title" />
              </div>

              <CategoryPicker
                value={[form.category, form.second_category].filter(Boolean)}
                onChange={([first = '', second = '']) => setForm(p => ({ ...p, category: first, second_category: second }))}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="prog-status">Status *</label>
                  <select id="prog-status" className="input w-full" value={form.status} onChange={e => setF('status', e.target.value)} required>
                    {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="prog-submitter">Submitter Type *</label>
                  <select id="prog-submitter" className="input w-full" value={form.submitter_type} onChange={e => setF('submitter_type', e.target.value)}>
                    {SUBMITTER_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="prog-barangay">Barangay</label>
                  <input id="prog-barangay" className="input w-full" value={form.barangay} onChange={e => setF('barangay', e.target.value)} placeholder="e.g. Barangay Ibabang Dupay" />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-3">
                <input type="checkbox" className="h-4 w-4 accent-primary-700" checked={form.is_featured} onChange={e => setF('is_featured', e.target.checked)} />
                <span className="text-sm font-medium text-gray-700">Featured (shown prominently on programs page, with its Primary Cover Photo)</span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-primary-100 bg-primary-50/40 p-3">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary-700" checked={form.is_published} onChange={e => setF('is_published', e.target.checked)} />
                <span className="text-sm text-gray-700">
                  <span className="font-semibold">Published</span> &mdash; visible to the public on the homepage, without signing in.
                  Untick to keep it as a draft that only administrators can see.
                </span>
              </label>
            </fieldset>

            {/* 2. Program Description */}
            <fieldset className="space-y-4">
              <legend className={cn(section, 'mb-1')}>2. Program Description</legend>
              <div>
                <label className="label" htmlFor="prog-description">Description *</label>
                <textarea id="prog-description" className="input min-h-[80px] w-full resize-y" value={form.description} onChange={e => setF('description', e.target.value)} required placeholder="Program description" />
              </div>
              <div>
                <label className="label" htmlFor="prog-objectives">Objectives</label>
                <textarea id="prog-objectives" className="input min-h-[60px] w-full resize-y" value={form.objectives} onChange={e => setF('objectives', e.target.value)} placeholder="Program objectives" />
              </div>
              <div>
                <label className="label" htmlFor="prog-beneficiaries">Target Beneficiaries</label>
                <textarea id="prog-beneficiaries" className="input min-h-[60px] w-full resize-y" value={form.target_beneficiaries} onChange={e => setF('target_beneficiaries', e.target.value)} placeholder="Who this program benefits" />
              </div>
            </fieldset>

            {/* 3. Program Schedule and Other Details */}
            <fieldset className="space-y-4">
              <legend className={cn(section, 'mb-1')}>3. Program Schedule and Other Details</legend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="prog-start">Start Date</label>
                  <input id="prog-start" type="date" className="input w-full" value={form.start_date} onChange={e => setF('start_date', e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="prog-end">End Date</label>
                  <input id="prog-end" type="date" className="input w-full" value={form.end_date} onChange={e => setF('end_date', e.target.value)} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="prog-location">Location / Venue</label>
                <input id="prog-location" className="input w-full" value={form.location} onChange={e => setF('location', e.target.value)} placeholder="e.g. Barangay Hall, Lucena City" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="prog-male">Male Participants</label>
                  <input id="prog-male" type="number" min={0} className="input w-full" value={form.male_participants} onChange={e => setF('male_participants', Number(e.target.value))} />
                </div>
                <div>
                  <label className="label" htmlFor="prog-female">Female Participants</label>
                  <input id="prog-female" type="number" min={0} className="input w-full" value={form.female_participants} onChange={e => setF('female_participants', Number(e.target.value))} />
                </div>
              </div>
              <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Contact Information</p>
              <div className="space-y-4">
                <div>
                  <label className="label" htmlFor="prog-contact">Contact Person</label>
                  <input id="prog-contact" className="input w-full" value={form.contact_person} onChange={e => setF('contact_person', e.target.value)} placeholder="Full name of the contact person" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="prog-email">Contact Email</label>
                    <input id="prog-email" type="email" className="input w-full" value={form.contact_email} onChange={e => setF('contact_email', e.target.value)} placeholder="contact@example.com" />
                  </div>
                  <div>
                    <label className="label" htmlFor="prog-phone">Contact Phone</label>
                    <input id="prog-phone" type="tel" className="input w-full" value={form.contact_phone} onChange={e => setF('contact_phone', e.target.value)} placeholder="+63 912 345 6789" />
                  </div>
                </div>
              </div>
            </fieldset>

            {/* 4. Program Photos (and the optional video) */}
            <fieldset className="space-y-3">
              <legend className={cn(section, 'mb-1')}>4. Program Photos <span className="font-normal normal-case tracking-normal text-gray-500">(optional)</span></legend>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Picture or video</p>
                <div className="mb-3 inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5" role="radiogroup" aria-label="Picture or video">
                  {(['image', 'video'] as const).map(m => (
                    <button key={m} type="button" role="radio" aria-checked={media === m} onClick={() => setMedia(m)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold ${media === m ? 'bg-white text-primary-700 shadow-sm' : 'text-gray-500'}`}>
                      {m === 'image' ? 'Picture' : 'Video'}
                    </button>
                  ))}
                </div>
                {media === 'video' && (
                  <div className="mb-3">
                    <VideoPicker existing={editProgram?.video_url} file={videoFile} removed={removeVideo}
                      onFile={f => { setVideoFile(f); setRemoveVideo(false) }} onRemove={() => { setVideoFile(null); setRemoveVideo(true) }} label="Choose video" />
                    <p className="mt-3 text-xs font-semibold text-gray-600">The Primary Cover Photo below is the cover picture of the video (optional).</p>
                  </div>
                )}
                {media === 'image' && editProgram?.video_url && <p className="mb-2 text-xs text-amber-700">Saving with “Picture” removes the video of this program.</p>}
              </div>
              {loadingPhotos
                ? <p className="rounded-lg bg-gray-50 px-3 py-6 text-center text-sm text-gray-500">Loading the photos of this program…</p>
                : (
                  <PhotoManager
                    draft={photoDraft}
                    onChange={setPhotoDraft}
                    disabled={saving}
                    tip="Adding a program poster or activity photos can help young people better understand and engage with this program. Photos are optional: the program can be saved and published without them, and they can be changed later, even after it is published."
                    coverHint="Shown first, in 16:9. Best: the official program poster or a promotional graphic."
                    extraHint="Activity, venue, speaker or partner photos. Drag to reorder."
                  />
                )}
              <UploadProgress percent={uploading} />
            </fieldset>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-gray-200 px-5 py-3 sm:px-6">
            {step && <span role="status" className="mr-auto text-xs text-gray-500">{step}</span>}
            <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving || loadingPhotos}>
              {saving ? 'Saving…' : editProgram ? 'Save Changes' : 'Create Program'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AdminProgramsPage() {
  const qc = useQueryClient()
  const [modalOpen, setModalOpen] = useState(false)
  const [editProgram, setEditProgram] = useState<YouthProgram | null>(null)
  const [deleteId, setDeleteId] = useState<number | null>(null)

  const { data, isLoading } = useQuery<YouthProgram[]>({
    queryKey: ['admin-programs-list'],
    queryFn: () => apiClient.get(PROGRAMS_URL).then(r => toArray<YouthProgram>(r.data)),
  })
  const programs = data ?? []

  const deleteM = useMutation({
    mutationFn: (id: number) => apiClient.delete(`${PROGRAMS_URL}${id}/`),
    onSuccess: () => {
      toast.success('Program deleted')
      qc.invalidateQueries({ queryKey: ['admin-programs-list'] })
      setDeleteId(null)
    },
    onError: () => toast.error('Failed to delete program'),
  })

  function openCreate() { setEditProgram(null); setModalOpen(true) }
  function openEdit(p: YouthProgram) { setEditProgram(p); setModalOpen(true) }
  function handleSaved() { qc.invalidateQueries({ queryKey: ['admin-programs-list'] }) }

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-5">
      <AdminHero eyebrow="Programs and content" title="Programs" description="Create and manage youth programs published on the portal" icon={FolderOpen}
        actions={<button onClick={openCreate} className="btn-accent btn-sm"><Plus size={15} /> New Program</button>} />

      <div className="table-wrap">
        {programs.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title="No programs yet"
            description="Click 'New Program' to add the first one."
            className="py-12"
          />
        ) : (
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Categories</th>
                <th>Status</th>
                <th>Visibility</th>
                <th>Source</th>
                <th>Barangay</th>
                <th>Contact</th>
                <th>Start Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {programs.map(prog => (
                <tr key={prog.id}>
                  <td className="font-medium max-w-[200px] truncate">
                    {prog.is_featured && (
                      <span className="inline-block mr-1.5 text-yellow-500 text-[10px] font-bold uppercase">★</span>
                    )}
                    {prog.title}
                  </td>
                  <td className="text-sm">{prog.categories.map(c => c.label).join(', ')}</td>
                  <td>
                    <span className={cn(
                      'badge text-xs',
                      prog.status === 'ongoing' ? 'badge-green' :
                      prog.status === 'upcoming' ? 'badge-blue' :
                      prog.status === 'completed' ? 'badge-gray' : 'badge-red'
                    )}>
                      {prog.status_display}
                    </span>
                  </td>
                  <td>
                    <span className={cn('badge text-xs', prog.is_published ? 'badge-green' : 'badge-gray')}>
                      {prog.is_published ? 'Published' : 'Draft'}
                    </span>
                  </td>
                  <td className="text-sm text-ink-500">
                    {prog.source_display ?? 'LYDO Admin Created'}
                    {prog.submitter_type && prog.source === 'lydo' && <span className="block text-xs text-ink-400">for {prog.submitter_type === 'sk' ? 'SK' : 'Youth Org'}</span>}
                    {prog.proposal_id && <Link to={`/admin/projects?review=${prog.proposal_id}`} className="block text-xs font-semibold text-primary-700 hover:underline">View proposal</Link>}
                  </td>
                  <td className="text-sm text-ink-500">{prog.barangay || '—'}</td>
                  <td className="text-sm text-ink-500">{prog.contact_person || '—'}</td>
                  <td className="text-sm text-ink-500">
                    {prog.start_date ? formatDate(prog.start_date) : '—'}
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openEdit(prog)}
                        className="p-1.5 text-gray-400 hover:text-primary-700 transition-colors"
                        aria-label="Edit"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => setDeleteId(prog.id)}
                        className="p-1.5 text-gray-400 hover:text-red-600 transition-colors"
                        aria-label="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create/Edit modal */}
      {modalOpen && (
        <ProgramModal
          editProgram={editProgram}
          onClose={() => setModalOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {/* Delete confirm */}
      {deleteId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-2">Are you sure you want to delete this program?</h2>
            <p className="text-sm text-gray-500 mb-6">This action cannot be undone. Once deleted, the program will be permanently removed.</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setDeleteId(null)} className="btn-secondary">Cancel</button>
              <button
                onClick={() => deleteM.mutate(deleteId)}
                disabled={deleteM.isPending}
                className="btn-danger"
              >
                {deleteM.isPending ? 'Deleting…' : 'Delete Program'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
