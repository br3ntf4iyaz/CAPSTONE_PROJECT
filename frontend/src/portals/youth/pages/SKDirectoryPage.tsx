import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Users, Search, CheckCircle2, Circle, ChevronDown, ChevronUp, X, Mail, Phone, MapPin, Award, Camera, Star, MessageSquare, ImagePlus, User as UserIcon, ArrowLeft, ZoomIn, Trash2, Facebook, Crown, Pencil, ExternalLink, Trophy, Info } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { skFeedbackApi } from '@/api/skFeedback'
import OrgCalendarWidget from '@/components/ui/OrgCalendarWidget'
import ImageLightbox from '@/components/ui/ImageLightbox'
import { ComplianceBadge, ComplianceMeter, ExemplaryAward, compliancePercent, complianceTile } from '@/components/ui/ComplianceBadge'
import SKSocialEditor, { type SKSocial } from '@/components/ui/SKSocialEditor'
import SKOfficialProfile from '../components/SKOfficialProfile'
import { RequirementActions, StateBadge, SubmitDocumentModal, useMyChecklist, type MyRequirement } from '../components/RequirementSubmit'
import { shrinkImage } from '@/utils/shrinkImage'
import ImageCropper from '@/components/ui/ImageCropper'
import { useAuthStore } from '@/store/authStore'
import { formatDate, cn } from '@/utils'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface Requirement {
  key: string
  label: string
  // the honest state: only "verified" means completed; "submitted" is waiting for LYDO
  status: 'not_submitted' | 'draft' | 'submitted' | 'returned' | 'verified' | 'overdue'
  detail?: string
  remarks?: string
  submitted_at?: string
}

interface SKMember {
  id: number
  name: string
  position: 'kagawad' | 'secretary' | 'treasurer'
  position_display: string
  photo_url: string | null
}

interface SKOfficial {
  key: string
  id: number | null
  name: string
  position: 'chairperson' | 'kagawad' | 'secretary' | 'treasurer'
  position_display: string
  photo_url: string | null
  order: number
  social?: SKSocial
}

interface SKBarangay {
  members?: SKMember[]
  officials?: SKOfficial[]
  chairperson_photo_url?: string | null
  group_photo_url?: string | null
  can_edit_officials?: boolean
  id: number
  barangay_name: string
  sk_chairperson: string
  contact_email: string
  contact_phone: string
  facebook_url?: string
  address?: string
  logo_url: string | null
  submitted_count: number
  pending_count: number
  overdue_count: number
  requirements?: Requirement[]
}

const CATEGORIES = [
  { value: 'concern', label: 'Concern' },
  { value: 'suggestion', label: 'Suggestion' },
  { value: 'praise', label: 'Praise' },
] as const

function FeedbackModal({ barangayName, onClose }: { barangayName: string; onClose: () => void }) {
  const [category, setCategory] = useState<'concern' | 'suggestion' | 'praise'>('concern')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState<number | null>(null)
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [image, setImage] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Please select an image file.'); return }
    if (file.size > 5 * 1024 * 1024) { toast.error('Image must be under 5 MB.'); return }
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImage(file)
    setImagePreview(URL.createObjectURL(file))
    e.target.value = ''
  }

  const removeImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImage(null); setImagePreview(null)
  }

  const mutation = useMutation({
    mutationFn: () => skFeedbackApi.submit({ category, subject, message, rating, is_anonymous: isAnonymous, image }),
    onSuccess: () => {
      toast.success('Feedback submitted. Thank you!')
      onClose()
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.detail ?? 'Failed to submit feedback.'
      toast.error(msg)
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !message.trim()) return
    mutation.mutate()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-ink-100">
          <div>
            <h2 className="font-display font-bold text-lg text-ink-900">Send Feedback</h2>
            <p className="text-sm text-ink-500 mt-0.5">To SK {barangayName}</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-ink-100 hover:bg-ink-200 flex items-center justify-center transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5 uppercase tracking-wide">Category</label>
            <div className="flex gap-2">
              {CATEGORIES.map(c => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setCategory(c.value)}
                  className={cn(
                    'flex-1 py-1.5 rounded-lg text-sm font-medium border transition-colors',
                    category === c.value
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-white text-ink-600 border-ink-200 hover:border-primary-300',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {/* Subject */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5 uppercase tracking-wide">Subject</label>
            <input
              className="input"
              type="text"
              placeholder="Brief subject..."
              value={subject}
              maxLength={200}
              onChange={e => setSubject(e.target.value)}
              required
            />
          </div>

          {/* Message */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5 uppercase tracking-wide">Message</label>
            <textarea
              className="input resize-none"
              rows={4}
              placeholder="Describe your feedback..."
              value={message}
              maxLength={2000}
              onChange={e => setMessage(e.target.value)}
              required
            />
            <p className="text-xs text-ink-400 mt-1 text-right">{message.length}/2000</p>
          </div>

          {/* Rating */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5 uppercase tracking-wide">
              Rating <span className="text-ink-400 font-normal">(optional)</span>
            </label>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(rating === n ? null : n)}
                  className={cn(
                    'w-9 h-9 rounded-lg text-lg transition-colors',
                    n <= (rating ?? 0)
                      ? 'text-amber-400 bg-amber-50 border border-amber-200'
                      : 'text-ink-300 bg-ink-50 border border-ink-100 hover:border-ink-300',
                  )}
                >
                  ★
                </button>
              ))}
            </div>
          </div>

          {/* Photo attachment */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5 uppercase tracking-wide">
              Photo <span className="font-normal text-ink-400">(optional)</span>
            </label>
            {imagePreview ? (
              <div className="relative">
                <img src={imagePreview} alt="preview" className="w-full max-h-40 object-cover rounded-xl border border-ink-200" />
                <button type="button" onClick={removeImage} className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center text-white">
                  <X size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-ink-300 hover:border-primary-400 text-sm text-ink-500 hover:text-primary-700 transition-colors"
              >
                <ImagePlus size={15} /> Add a photo
              </button>
            )}
            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
          </div>

          {/* Anonymous */}
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <div
              className={cn(
                'w-10 h-6 rounded-full transition-colors flex-shrink-0',
                isAnonymous ? 'bg-primary-600' : 'bg-ink-200',
              )}
              onClick={() => setIsAnonymous(v => !v)}
            >
              <div className={cn(
                'w-5 h-5 bg-white rounded-full shadow-sm mt-0.5 transition-transform',
                isAnonymous ? 'translate-x-4.5 ml-0.5' : 'translate-x-0.5',
              )} />
            </div>
            <span className="text-sm text-ink-700">Submit anonymously</span>
          </label>

          <button
            type="submit"
            disabled={mutation.isPending || !subject.trim() || !message.trim()}
            className="w-full btn-primary"
          >
            {mutation.isPending ? 'Submitting…' : 'Submit Feedback'}
          </button>
        </form>
      </div>
    </div>
  )
}

/** One official: square picture (face-first crop), full name, then the position. */
function OfficialCard({
  o, featured = false, light = false, onZoom, canEdit = false, busy = false, onPick, onRemove, onRename, onOpen,
}: {
  light?: boolean   // the Secretary and Treasurer: a full-colour TEAL card, so they read as a different group from the navy kagawads
  onOpen?: () => void
  onRename?: (name: string) => void
  o: SKOfficial
  featured?: boolean
  onZoom?: () => void
  canEdit?: boolean
  busy?: boolean
  onPick?: (file: File) => void
  onRemove?: () => void
}) {
  const [broken, setBroken] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [cropFile, setCropFile] = useState<File | null>(null) // the chosen picture, until it is framed
  const showPhoto = !!o.photo_url && !broken
  return (
    <article
      {...(onOpen ? {
        role: 'button',
        tabIndex: 0,
        'aria-label': `View the profile of ${o.name}`,
        onClick: (e: React.MouseEvent<HTMLElement>) => { if (!(e.target as HTMLElement).closest('button,a,input')) onOpen() },
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() },
      } : {})}
      className={cn(
        // every card in a grid has the same width and height, whatever the name length
        'group/card relative overflow-hidden flex flex-col items-center text-center rounded-2xl border p-1.5 h-full w-full transition-shadow',
        onOpen && 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400',
        // the council is calm navy; the chairperson is the most colourful card: bright blue, a thick yellow frame,
        // the red-yellow-blue stripe of the system and warm glows
        light
          ? 'border-teal-700 bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-md shadow-teal-700/30 hover:shadow-lg hover:shadow-teal-700/40 hover:-translate-y-0.5'
          : featured
          ? 'max-w-[14rem] border-[3px] border-accent-400 ring-4 ring-accent-400/25 bg-gradient-to-br from-primary-500 via-primary-600 to-primary-700 text-white shadow-2xl shadow-primary-700/40 p-2 pt-5'
          : 'border-primary-800 bg-gradient-to-br from-primary-700 to-primary-900 text-white shadow-md shadow-primary-800/25 hover:shadow-lg hover:shadow-primary-800/35 hover:-translate-y-0.5',
      )}
    >
      <div className={cn('relative w-full overflow-hidden rounded-xl bg-gradient-to-br from-primary-50 to-primary-100 flex items-center justify-center', featured ? 'aspect-[4/5] shadow-lg shadow-primary-900/30' : 'aspect-[4/5]')}>
        {showPhoto ? (
          <>
            <img
              src={o.photo_url!}
              alt={`${o.name}, ${o.position_display}`}
              loading="lazy"
              onError={() => setBroken(true)}
              className="h-full w-full object-cover object-top transition-transform duration-200 group-hover/card:scale-105"
            />
            <button
              type="button"
              onClick={onZoom}
              aria-label={`View a larger picture of ${o.name}`}
              title="View larger"
              className="absolute top-1.5 right-1.5 inline-flex h-7 w-7 cursor-zoom-in items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ZoomIn size={14} />
            </button>
          </>
        ) : (
          <UserIcon className="text-primary-300" size={featured ? 64 : 52} strokeWidth={1.5} aria-label="No picture yet" />
        )}
        {(o.social?.facebook_profile_url || o.social?.facebook_page_url) && (
          <span className="absolute left-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#1877F2] text-white shadow" title="Has a Facebook link" aria-label="Has a Facebook link">
            <Facebook size={14} />
          </span>
        )}
        {/* the name on the picture, over a dark fade, like a trading card */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 pb-2 pt-10 text-center">
          <h4 className={cn('font-extrabold leading-tight break-words text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]', featured ? 'text-lg' : 'text-sm')}>{o.name}</h4>
          <p className={cn('mt-0.5 text-[10px] font-semibold uppercase tracking-wider', o.position === 'chairperson' ? 'text-accent-300' : 'text-white/75')}>
            {o.position === 'chairperson' && <Crown size={10} className="mr-1 inline -mt-0.5" />}{o.position_display}
          </p>

        </div>
      </div>
      {featured && (
        // red | yellow | white stripe: visible on the blue, unlike a blue segment
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex h-2.5">
          <span className="flex-1 bg-alert-500" /><span className="flex-1 bg-accent-400" /><span className="flex-1 bg-white" />
        </div>
      )}
      {onOpen && (
        // a small button that fits its text, under the picture
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            'relative mt-2 mb-1 inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-[11px] font-bold transition-colors',
            featured ? 'bg-accent-400 text-primary-900 hover:bg-white active:bg-white' : 'bg-white/15 text-white hover:bg-white hover:text-primary-800 active:bg-white active:text-primary-800 focus-visible:bg-white focus-visible:text-primary-800',
          )}
        >
          View profile
        </button>
      )}

      {canEdit && (
        <div className="mt-2.5 flex w-full flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50', light ? 'bg-white text-teal-700 hover:bg-teal-50' : 'bg-white text-primary-700 hover:bg-primary-50')}
          >
            <Camera size={12} /> {busy ? 'Saving...' : showPhoto ? 'Change picture' : 'Upload picture'}
          </button>
          {o.photo_url && (
            <button
              type="button"
              onClick={async () => { if (await confirmDialog({ title: `Remove the picture of ${o.name}?`, confirmLabel: 'Remove picture', tone: 'danger' })) onRemove?.() }}
              disabled={busy}
              aria-label={`Remove the picture of ${o.name}`}
              title="Remove the picture"
              className={cn('inline-flex h-6 w-6 items-center justify-center rounded-full border disabled:opacity-50', 'border-white/50 text-white hover:bg-red-500 hover:border-red-500')}
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const n = window.prompt('Official name', o.name)?.trim()
              if (n && n !== o.name) onRename?.(n)
            }}
            disabled={busy}
            className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50', 'border-white/50 text-white hover:bg-white/15')}
          >
            Edit name
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) setCropFile(f)
              e.target.value = ''
            }}
          />
          {cropFile && (
            <ImageCropper file={cropFile} title={'Adjust the picture of ' + o.name} aspect={4 / 5} outputSize={1000}
              onCancel={() => setCropFile(null)} onConfirm={f => { setCropFile(null); onPick?.(f) }} />
          )}
        </div>
      )}
    </article>
  )
}

/** Opens the place on Google Maps. A saved address is searched as it is; without one, the barangay name inside Lucena City. */
function mapUrl(b: { barangay_name: string; address?: string }) {
  const q = (b.address ?? '').trim() || `${b.barangay_name}, Lucena City, Quezon, Philippines`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

function SKProfileModal({ barangay, onClose }: { barangay: SKBarangay; onClose: () => void }) {
  const total = barangay.submitted_count + barangay.pending_count + barangay.overdue_count
  // same calculation as before, but rounding can no longer show 100% (or 0%) unless it is exactly true
  const pct = compliancePercent(barangay.submitted_count, total)
  const tile = complianceTile(pct)

  // Always the 10 seats of THIS barangay, in order: Chairperson, 7 Kagawads, Secretary, Treasurer
  const officials: SKOfficial[] = barangay.officials ?? [
    {
      key: 'chairperson', id: null, name: barangay.sk_chairperson || 'SK Chairperson', position: 'chairperson',
      position_display: 'SK Chairperson', photo_url: barangay.chairperson_photo_url ?? null, order: 0,
    },
    ...(barangay.members ?? []).map(m => ({ key: `m-${m.id}`, id: m.id, name: m.name, position: m.position, position_display: m.position_display, photo_url: m.photo_url, order: 0 })),
  ]
  const qc = useQueryClient()
  const auth = useAuthStore()
  const canEdit = !!barangay.can_edit_officials
  const isSkOfThisBarangay =
    auth.user?.youth_type === 'sk' &&
    (auth.user?.profile?.barangay ?? '').trim().toLowerCase() === barangay.barangay_name.trim().toLowerCase()
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const picture = useMutation({
    mutationFn: async ({ o, file }: { o: SKOfficial; file: File | null }) => {
      const fd = new FormData()
      if (file) fd.append('photo', await shrinkImage(file, 900, 0.88))
      else fd.append('remove', 'true')
      const headers = { 'Content-Type': undefined as unknown as string }
      if (o.position === 'chairperson') {
        return apiClient.post(`/sk-requirements/barangays/${barangay.id}/chairperson-photo/`, fd, { headers })
      }
      fd.append('member', String(o.id))
      return apiClient.post(`/sk-requirements/barangays/${barangay.id}/member-photo/`, fd, { headers })
    },
    onMutate: ({ o }) => setBusyKey(o.key),
    onSettled: () => setBusyKey(null),
    onSuccess: (res, { o, file }) => {
      toast.success(file ? 'Picture updated' : 'Picture removed')
      // show the new picture at once, then let the list refresh in the background
      const url: string | null = res.data?.photo_url ?? res.data?.chairperson_photo_url ?? null
      qc.setQueryData<SKBarangay[]>(['sk-barangays-directory'], old =>
        old?.map(b => b.id !== barangay.id ? b : {
          ...b,
          chairperson_photo_url: o.position === 'chairperson' ? url : b.chairperson_photo_url,
          officials: b.officials?.map(x => x.key === o.key ? { ...x, photo_url: url } : x),
          members: b.members?.map(m => o.id !== null && m.id === o.id ? { ...m, photo_url: url } : m),
        }),
      )
      qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] })
    },
    onError: (e: any) => {
      const d = e?.response?.data
      toast.error(d?.detail ?? 'Could not save the picture. Use a JPG or PNG under 5 MB.')
    },
  })
  const rename = useMutation({
    mutationFn: ({ o, name }: { o: SKOfficial; name: string }) =>
      apiClient.post(`/sk-requirements/barangays/${barangay.id}/official-name/`, o.id !== null ? { name, member: o.id } : { name }),
    onMutate: ({ o }) => setBusyKey(o.key),
    onSettled: () => setBusyKey(null),
    onSuccess: () => {
      toast.success('Name updated')
      qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] })
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not save the name.'),
  })
  const editProps = (o: SKOfficial) => ({
    canEdit,
    onRename: (name: string) => rename.mutate({ o, name }),
    busy: busyKey === o.key,
    onPick: (file: File) => picture.mutate({ o, file }),
    onRemove: () => picture.mutate({ o, file: null }),
    onOpen: () => setProfileKey(o.key),
  })

  // the public email and phone of this barangay's SK: the SK (once verified) or LYDO can change them
  const [editingContact, setEditingContact] = useState(false)
  const [emailDraft, setEmailDraft] = useState('')
  const [phoneDraft, setPhoneDraft] = useState('')
  const [fbDraft, setFbDraft] = useState('')
  const [addressDraft, setAddressDraft] = useState('')
  const saveContact = useMutation({
    mutationFn: () => apiClient.post(`/sk-requirements/barangays/${barangay.id}/contact/`, { contact_email: emailDraft.trim(), contact_phone: phoneDraft.trim(), facebook_url: fbDraft.trim(), address: addressDraft.trim() }).then(r => r.data),
    onSuccess: (d: { contact_email: string; contact_phone: string; facebook_url: string; address: string }) => {
      toast.success('Contact details updated')
      qc.setQueryData<SKBarangay[]>(['sk-barangays-directory'], old => old?.map(b => b.id !== barangay.id ? b : { ...b, contact_email: d.contact_email, contact_phone: d.contact_phone, facebook_url: d.facebook_url, address: d.address }))
      qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] })
      setEditingContact(false)
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not save the contact details.'),
  })
  const startEditContact = () => { setEmailDraft(barangay.contact_email ?? ''); setPhoneDraft(barangay.contact_phone ?? ''); setFbDraft(barangay.facebook_url ?? ''); setAddressDraft(barangay.address ?? ''); setEditingContact(true) }

  const [zoomKey, setZoomKey] = useState<string | null>(null)
  const [groupZoom, setGroupZoom] = useState(false)
  const groupFile = useRef<HTMLInputElement>(null)
  const [groupCrop, setGroupCrop] = useState<File | null>(null) // the chosen group picture, until it is framed
  const groupPhoto = useMutation({
    mutationFn: async (file: File | null) => {
      const fd = new FormData()
      if (file) fd.append('photo', await shrinkImage(file, 1600, 0.88))
      else fd.append('remove', 'true')
      return apiClient.post(`/sk-requirements/barangays/${barangay.id}/group-photo/`, fd, { headers: { 'Content-Type': undefined as unknown as string } })
    },
    onSuccess: (_r, file) => { toast.success(file ? 'Group picture updated' : 'Group picture removed'); qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] }) },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not save the picture. Use a JPG or PNG under 8 MB.'),
  })
  const [profileKey, setProfileKey] = useState<string | null>(null)
  const [editKey, setEditKey] = useState<string | null>(null)
  const profileOf = officials.find(o => o.key === profileKey) ?? null
  const editOf = officials.find(o => o.key === editKey) ?? null
  const withPhotos = officials.filter(o => !!o.photo_url)
  const zoomIndex = withPhotos.findIndex(o => o.key === zoomKey)
  const zoomed = zoomIndex >= 0 ? withPhotos[zoomIndex] : null
  const step = (d: number) => setZoomKey(withPhotos[(zoomIndex + d + withPhotos.length) % withPhotos.length].key)
  const chair = officials.find(o => o.position === 'chairperson')
  const kagawads = officials.filter(o => o.position === 'kagawad')
  const secretary = officials.filter(o => o.position === 'secretary')
  const treasurer = officials.filter(o => o.position === 'treasurer')

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-0 sm:p-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`SK officials of ${barangay.barangay_name}`}
    >
      <div
        className="bg-white sm:rounded-3xl shadow-2xl w-full max-w-4xl h-full sm:h-auto max-h-screen sm:max-h-[94vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative bg-gradient-to-br from-primary-600 to-primary-800 px-5 sm:px-8 pt-6 pb-10 text-white">
          <div className="flex items-center justify-between mb-4">
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/90 hover:text-white"
            >
              <ArrowLeft size={16} /> Back to directory
            </button>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex items-center gap-4">
            <div className="shrink-0">
              {barangay.group_photo_url ? (
                <button
                  type="button"
                  onClick={() => setGroupZoom(true)}
                  aria-label={`View a larger group picture of the ${barangay.barangay_name} SK council`}
                  title="Click to enlarge"
                  className={cn('group relative block h-24 w-32 sm:h-28 sm:w-36 cursor-zoom-in overflow-hidden rounded-2xl bg-white/20', tile.ring)}
                >
                  <img src={barangay.group_photo_url} alt={`${barangay.barangay_name} SK council`} className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105" />
                  <span className="absolute bottom-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white"><ZoomIn size={12} /></span>
                </button>
              ) : (
                <div className={cn('w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center overflow-hidden', tile.ring, barangay.logo_url ? 'bg-white/20' : tile.bg)} title={`Compliance ${pct}%`}>
                  {barangay.logo_url
                    ? <img src={barangay.logo_url} alt={`${barangay.barangay_name} logo`} className="w-full h-full object-cover" />
                    : <tile.Icon size={34} className={tile.icon} />
                  }
                </div>
              )}
              {canEdit && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button type="button" onClick={() => groupFile.current?.click()} disabled={groupPhoto.isPending}
                    className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/30 disabled:opacity-50">
                    <Camera size={11} /> {groupPhoto.isPending ? 'Saving...' : barangay.group_photo_url ? 'Change group picture' : 'Add group picture'}
                  </button>
                  {barangay.group_photo_url && (
                    <button type="button" aria-label="Remove the group picture" title="Remove the group picture" disabled={groupPhoto.isPending}
                      onClick={async () => { if (await confirmDialog({ title: 'Remove the council group picture?', confirmLabel: 'Remove picture', tone: 'danger' })) groupPhoto.mutate(null) }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30 disabled:opacity-50"><Trash2 size={11} /></button>
                  )}
                  <input ref={groupFile} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) setGroupCrop(f); e.target.value = '' }} />
                  {groupCrop && (
                    <ImageCropper file={groupCrop} title="Adjust the council picture" aspect={4 / 3} outputSize={1600}
                      onCancel={() => setGroupCrop(null)} onConfirm={f => { setGroupCrop(null); groupPhoto.mutate(f) }} />
                  )}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary-100">Sangguniang Kabataan</p>
              <h2 className="font-display font-extrabold text-2xl sm:text-3xl leading-tight break-words">{barangay.barangay_name}</h2>
              <p className="text-primary-100 text-sm sm:text-base font-medium break-words">SK Chairperson: {barangay.sk_chairperson || 'to be announced'}</p>
            </div>
          </div>
        </div>

        {/* Contact + compliance (unchanged information, laid out side by side on wide screens) */}
        <div className="relative z-10 -mt-5 mx-4 sm:mx-8 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-gradient-to-br from-primary-50 to-white rounded-2xl border border-l-4 border-primary-100 border-l-primary-500 shadow-md shadow-primary-600/10 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-alert-500 shadow-md shadow-alert-500/30 flex items-center justify-center shrink-0"><MapPin size={15} className="text-white" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-ink-500 font-medium">Barangay</p>
                <a
                  href={mapUrl(barangay)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open on the map"
                  className="inline-flex items-center gap-1 font-semibold text-ink-900 hover:text-primary-700 hover:underline"
                >
                  {barangay.barangay_name}
                  <ExternalLink size={12} className="text-primary-500" aria-hidden />
                  <span className="sr-only"> (opens the map in a new tab)</span>
                </a>
                {barangay.address && <p className="text-xs text-ink-500 break-words">{barangay.address}</p>}
              </div>
              {canEdit && !editingContact && (
                <button type="button" onClick={startEditContact} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-primary-700 hover:bg-primary-600 hover:text-white hover:border-primary-600 transition-colors">
                  <Pencil size={11} /> Edit contact
                </button>
              )}
            </div>
            {editingContact ? (
              <form
                className="space-y-2.5"
                onSubmit={e => { e.preventDefault(); saveContact.mutate() }}
              >
                <label className="block">
                  <span className="text-xs font-medium text-ink-500">Barangay hall address <span className="font-semibold text-primary-700">(opens on the map)</span></span>
                  <input type="text" value={addressDraft} onChange={e => setAddressDraft(e.target.value)} maxLength={255} placeholder="Barangay Hall, Street, Ilayang Talim, Lucena City" className="mt-0.5 w-full rounded-lg border border-primary-200 bg-white px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200" />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-500">Facebook page <span className="font-semibold text-primary-700">(how the youth message your SK)</span></span>
                  <input type="url" value={fbDraft} onChange={e => setFbDraft(e.target.value)} maxLength={200} placeholder="https://www.facebook.com/your-sk-page" className="mt-0.5 w-full rounded-lg border border-primary-200 bg-white px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200" />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-500">Email</span>
                  <input type="email" value={emailDraft} onChange={e => setEmailDraft(e.target.value)} maxLength={254} placeholder="sk.barangay@lucena.gov.ph" className="mt-0.5 w-full rounded-lg border border-primary-200 bg-white px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200" />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-500">Phone <span className="font-semibold text-primary-700">(Philippine number, +63)</span></span>
                  <input type="tel" value={phoneDraft} onChange={e => setPhoneDraft(e.target.value)} maxLength={20} placeholder="+63 9XX XXX XXXX" className="mt-0.5 w-full rounded-lg border border-primary-200 bg-white px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200" />
                </label>
                <p className="text-[11px] text-ink-500">Use a Philippine number: <strong>+63 917 123 4567</strong> or <strong>0917 123 4567</strong> (it is saved in the +63 form). For a landline, include the area code, like (042) 710 1234. These are shown to the public; leave a box empty to remove it. Paste the link of your SK's Facebook page: it opens in a new tab.</p>
                <div className="flex gap-2">
                  <button type="submit" disabled={saveContact.isPending} className="rounded-full bg-primary-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-primary-700 disabled:opacity-60">{saveContact.isPending ? 'Saving…' : 'Save'}</button>
                  <button type="button" onClick={() => setEditingContact(false)} disabled={saveContact.isPending} className="rounded-full border border-ink-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50">Cancel</button>
                </div>
              </form>
            ) : (<>
            {barangay.facebook_url && (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#1877F2] shadow-md shadow-[#1877F2]/30 flex items-center justify-center shrink-0"><Facebook size={15} className="text-white" /></div>
                <div className="min-w-0">
                  <p className="text-xs text-ink-500 font-medium">Facebook</p>
                  <a href={barangay.facebook_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-sm text-primary-700 hover:underline inline-flex items-center gap-1">
                    Message or follow our page <ExternalLink size={11} aria-hidden />
                    <span className="sr-only"> (opens Facebook in a new tab)</span>
                  </a>
                </div>
              </div>
            )}
            {barangay.contact_email && (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary-600 shadow-md shadow-primary-600/30 flex items-center justify-center shrink-0"><Mail size={15} className="text-white" /></div>
                <div className="min-w-0">
                  <p className="text-xs text-ink-500 font-medium">Email</p>
                  <a href={`mailto:${barangay.contact_email}`} className="font-semibold text-sm text-primary-700 hover:underline break-all">{barangay.contact_email}</a>
                </div>
              </div>
            )}
            {barangay.contact_phone && (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-accent-400 shadow-md shadow-accent-500/40 flex items-center justify-center shrink-0"><Phone size={15} className="text-primary-900" /></div>
                <div>
                  <p className="text-xs text-ink-500 font-medium">Phone</p>
                  <a href={`tel:${barangay.contact_phone}`} className="font-semibold text-sm text-primary-700 hover:underline">{barangay.contact_phone}</a>
                </div>
              </div>
            )}
            {canEdit && !barangay.facebook_url && !barangay.contact_email && !barangay.contact_phone && (
              <p className="text-sm text-ink-500">No Facebook page, email or phone yet. Use <strong>Edit contact</strong> to add them.</p>
            )}
            </>)}
          </div>
          <div className="bg-gradient-to-br from-primary-50 to-white rounded-2xl border border-l-4 border-primary-100 border-l-accent-400 shadow-md shadow-primary-600/10 p-4">
            <p className="text-xs font-extrabold text-primary-800 mb-2.5 uppercase tracking-wide">Compliance</p>
            <div className="mb-3"><ComplianceBadge pct={pct} /></div>
            <div className="mb-2.5"><ComplianceMeter pct={pct} /></div>
            {pct >= 100 && <div className="mb-3"><ExemplaryAward /></div>}
            <div className="flex flex-wrap gap-2">
              <span className="badge badge-green text-sm">{barangay.submitted_count} verified</span>
              <span className="badge badge-gray text-sm">{barangay.pending_count} not yet verified</span>
              {barangay.overdue_count > 0 && <span className="badge badge-red text-sm">{barangay.overdue_count} overdue</span>}
            </div>
          </div>
        </div>

        {/* The council */}
        <section className="mt-6 px-4 sm:px-8 py-6 space-y-7 bg-gradient-to-b from-primary-50/70 to-white border-t border-primary-100" aria-label="SK officials">
          <div>
            <h3 className="font-display font-extrabold text-xl text-primary-900">SK Officials of {barangay.barangay_name}</h3>
            <p className="text-sm text-ink-500">The elected and appointed members of the Sangguniang Kabataan council.</p>
            {canEdit && (
              <p className="mt-2 rounded-xl border border-primary-100 bg-primary-50 px-3 py-2 text-sm text-primary-800">
                You can change the pictures of your council. Use <strong>Change picture</strong> under each official, anytime.
              </p>
            )}
            {!canEdit && isSkOfThisBarangay && (
              <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                You are signed in as SK of this barangay. To change your council&apos;s pictures, first{' '}
                <a href="/verify-identity" className="font-semibold underline">verify your identity</a>.
              </p>
            )}
          </div>

          {chair && (
            <div className="flex justify-center">
              <OfficialCard o={chair} featured onZoom={() => setZoomKey(chair.key)} {...editProps(chair)} />
            </div>
          )}

          {kagawads.length > 0 && (
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-primary-700 mb-3 flex items-center gap-2"><span className="h-3 w-1 rounded-full bg-accent-400" />SK Kagawads ({kagawads.length})</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {kagawads.map(o => <OfficialCard key={o.key} o={o} onZoom={() => setZoomKey(o.key)} {...editProps(o)} />)}
              </div>
            </div>
          )}

          {(secretary.length > 0 || treasurer.length > 0) && (
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-primary-700 mb-3 flex items-center gap-2"><span className="h-3 w-1 rounded-full bg-teal-500" />SK Secretary and Treasurer</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {[...secretary, ...treasurer].map(o => <OfficialCard key={o.key} o={o} light onZoom={() => setZoomKey(o.key)} {...editProps(o)} />)}
              </div>
            </div>
          )}
        </section>
      </div>

      {groupZoom && barangay.group_photo_url && (
        <ImageLightbox
          src={barangay.group_photo_url}
          alt={`${barangay.barangay_name} SK council`}
          caption={`SK Council of ${barangay.barangay_name}`}
          subcaption="Sangguniang Kabataan"
          onClose={() => setGroupZoom(false)}
        />
      )}
      {profileOf && (
        <SKOfficialProfile
          o={profileOf}
          barangayName={barangay.barangay_name}
          canManage={canEdit}
          onManage={() => setEditKey(profileOf.key)}
          onClose={() => setProfileKey(null)}
        />
      )}
      {editOf && (
        <SKSocialEditor
          key={editOf.key}
          barangayId={barangay.id}
          official={editOf}
          onClose={() => setEditKey(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ['sk-barangays-directory'] })}
        />
      )}

      {zoomed && (
        <ImageLightbox
          src={zoomed.photo_url!}
          alt={`${zoomed.name}, ${zoomed.position_display}`}
          caption={zoomed.name}
          subcaption={`${zoomed.position_display} · ${barangay.barangay_name}`}
          onClose={() => setZoomKey(null)}
          onPrev={withPhotos.length > 1 ? () => step(-1) : undefined}
          onNext={withPhotos.length > 1 ? () => step(1) : undefined}
        />
      )}
    </div>
  )
}

function BarangayCard({
  b,
  rank,
  onViewProfile,
  canEditLogo,
  isOwn,
  onSendFeedback,
  onExpandedChange,
}: {
  b: SKBarangay
  rank?: number
  onViewProfile: (b: SKBarangay) => void
  canEditLogo: boolean
  isOwn: boolean
  onSendFeedback?: () => void
  /** tells the list when this card is open, so an open card can take the whole width */
  onExpandedChange?: (open: boolean) => void
}) {
  const [expanded, setExpanded] = useState(false)
  useEffect(() => { onExpandedChange?.(expanded) }, [expanded]) // eslint-disable-line react-hooks/exhaustive-deps
  // in two columns a card is compact (the compliance under the name); YOUR card and an open card are wide
  const compact = !isOwn && !expanded
  const [groupZoom, setGroupZoom] = useState(false)
  const [submitting, setSubmitting] = useState<MyRequirement | null>(null)
  const authUser = useAuthStore().user
  // the SK of this barangay manages its documents right here (their own checklist, with the buttons)
  const isMySK = isOwn && authUser?.youth_type === 'sk'
  const mine = useMyChecklist(isMySK && expanded)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()

  const total = b.submitted_count + b.pending_count + b.overdue_count
  const pct = compliancePercent(b.submitted_count, total)
  const tile = complianceTile(pct)
  const notYet = b.pending_count + b.overdue_count

  const uploadLogoMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData()
      fd.append('logo', file)
      return apiClient
        .post(`/sk-requirements/barangays/${b.id}/upload_logo/`, fd, {
          headers: { 'Content-Type': undefined },
        })
        .then(r => r.data as { logo_url: string })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sk-barangays-directory'] })
    },
  })

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) uploadLogoMutation.mutate(file)
    e.target.value = ''
  }

  return (
    <div className={cn(
      'bg-white rounded-2xl border-2 shadow-lg shadow-ink-900/15 overflow-hidden hover:-translate-y-0.5 hover:shadow-xl transition-all',
      // the card of YOUR barangay is framed in yellow
      isOwn ? 'border-accent-400 ring-4 ring-accent-400/25' : 'border-transparent',
      // the top 3 in compliance (once they have submitted something) get a golden edge and a soft glow
      !isOwn && rank && rank <= 3 && pct > 0 && 'border-amber-300 shadow-[0_0_22px_rgba(251,191,36,0.55)]',
    )}>
      <div role="button" tabIndex={0}
        className={cn('group/row relative w-full cursor-pointer flex items-stretch text-left text-white bg-gradient-to-br from-primary-600 via-primary-700 to-primary-900 hover:from-primary-500 hover:via-primary-600 hover:to-primary-800 transition-colors', compact && 'xl:flex-col')}
        onClick={() => setExpanded(e => !e)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(x => !x) } }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
        <div className={cn('relative flex items-center gap-4 min-w-0 flex-1 p-4 sm:p-5', compact && 'xl:flex-none xl:pb-3')}>
          {/* Logo / icon — bigger so uploaded logos are visible */}
          {b.group_photo_url ? (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setGroupZoom(true) }}
              onKeyDown={e => e.stopPropagation()}
              aria-label={`View a larger group picture of the ${b.barangay_name} SK council`}
              title={`Compliance ${pct}% · click to enlarge`}
              className={cn('group relative block h-[4.5rem] w-24 sm:h-20 sm:w-28 flex-shrink-0 cursor-zoom-in overflow-hidden rounded-2xl bg-primary-100', tile.ring)}
            >
              <img src={b.group_photo_url} alt={`${b.barangay_name} SK council`} loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105" />
            </button>
          ) : (
          <div className={cn('relative w-16 h-16 rounded-2xl flex items-center justify-center flex-shrink-0 overflow-hidden group', tile.ring, b.logo_url ? 'bg-primary-100' : tile.bg)} title={`Compliance ${pct}%`}>
            {b.logo_url
              ? <img src={b.logo_url} alt={b.barangay_name} className="w-full h-full object-cover" />
              : <tile.Icon size={26} className={tile.icon} />
            }
            {canEditLogo && (
              <button
                type="button"
                title="Upload barangay logo"
                onClick={e => { e.stopPropagation(); fileInputRef.current?.click() }}
                className={cn(
                  'absolute inset-0 flex items-center justify-center rounded-2xl transition-opacity',
                  'bg-black/50 opacity-0 group-hover:opacity-100',
                  uploadLogoMutation.isPending && 'opacity-100',
                )}
              >
                {uploadLogoMutation.isPending
                  ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : <Camera size={16} className="text-white" />
                }
              </button>
            )}
          </div>
          )}
          {groupZoom && b.group_photo_url && (
            <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
              <ImageLightbox
                src={b.group_photo_url}
                alt={`${b.barangay_name} SK council`}
                caption={`SK Council of ${b.barangay_name}`}
                subcaption="Sangguniang Kabataan"
                onClose={() => setGroupZoom(false)}
              />
            </div>
          )}

          <div className="relative min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-extrabold text-base text-white drop-shadow-sm">{b.barangay_name}</p>
              {rank && rank <= 3 && pct > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-primary-900 text-xs font-extrabold leading-none flex-shrink-0 shadow-sm" title={`Number ${rank} in compliance`}>
                  <Trophy size={10} className="text-amber-500" /> #{rank}
                </span>
              )}
              {isOwn && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-400 text-primary-900 text-xs font-bold leading-none flex-shrink-0 shadow-sm">
                  <Star size={10} className="fill-current" /> Yours
                </span>
              )}
            </div>
            {b.sk_chairperson && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onViewProfile(b) }}
                className="block text-sm text-accent-300 hover:text-accent-200 hover:underline font-semibold transition-colors mt-0.5 text-left"
              >
                {b.sk_chairperson}
              </button>
            )}
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onViewProfile(b) }}
              className="mt-1.5 ml-0 inline-flex items-center gap-1 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-full px-2.5 py-1 transition-colors"
            >
              <Users size={12} /> View SK officials
            </button>
            {/* Mobile compliance summary */}
            <div className="flex items-center gap-2 mt-1 sm:hidden">
              <div className="flex-1 h-1.5 bg-white/25 rounded-full overflow-hidden max-w-[80px]">
                <div className={cn('h-full rounded-full', tile.bar)} style={{ width: `${pct}%` }} />
              </div>
              <span className="text-xs font-bold whitespace-nowrap text-white">{pct}%</span>
            </div>
          </div>
        </div>

        <div className={cn('relative flex items-center justify-end gap-3 sm:flex-1 min-w-0 px-3 sm:px-5', compact && 'xl:flex-none xl:justify-between xl:px-4 xl:pb-4')}>
          {/* The compliance, in a white pill so it reads on any color */}
          <div className={cn('hidden sm:flex items-center gap-3 rounded-2xl bg-white/95 px-3.5 py-2 shadow-md text-ink-900', compact && 'xl:flex-1')}>
            <div className={cn('flex items-center gap-2', compact && 'xl:flex-1')}>
              <div className={cn('w-24 h-2.5 bg-ink-200 rounded-full overflow-hidden', compact && 'xl:w-auto xl:flex-1')}>
                <div className={cn('h-full rounded-full transition-all', tile.bar)} style={{ width: `${pct}%` }} />
              </div>
              <span className={cn('text-sm font-extrabold min-w-[2.75rem] whitespace-nowrap', tile.text)}>{pct}%</span>
            </div>
            <div className="hidden lg:flex gap-1.5">
              <span className="badge badge-green text-xs">{b.submitted_count} done</span>
              <span className="badge badge-gray text-xs">{notYet} left</span>
            </div>
          </div>
          {expanded ? <ChevronUp size={20} className="text-white" /> : <ChevronDown size={20} className="text-white" />}
        </div>
      </div>

      {/* Hidden file input for logo upload */}
      {canEditLogo && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />
      )}

      {uploadLogoMutation.isError && (
        <p className="px-5 pb-2 text-sm text-red-600">
          Upload failed — please try a smaller image.
        </p>
      )}

      {isOwn && onSendFeedback && (
        <div className="px-5 py-3 bg-primary-50 border-t border-primary-100">
          <button
            type="button"
            onClick={onSendFeedback}
            className="flex items-center gap-2 text-sm font-medium text-primary-700 hover:text-primary-900 bg-primary-50 hover:bg-primary-100 px-4 py-2 rounded-xl transition-colors border border-primary-100"
          >
            <MessageSquare size={15} />
            Send Feedback to Your SK
          </button>
        </div>
      )}

      {expanded && b.requirements && b.requirements.length > 0 && (
        <div className="border-t border-ink-100 px-5 py-4 space-y-3">
          {b.requirements.map(req => {
            const mineRow = mine.data?.requirements.find(m => m.type === req.key)
            const remarks = req.status === 'returned' ? (mineRow?.remarks || req.remarks) : ''
            return (
              <div key={req.key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-sm text-ink-800">{req.label}</span>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    {req.detail && <span className="hidden text-xs text-ink-500 sm:inline">{req.detail}</span>}
                    {req.submitted_at && <span className="text-xs text-ink-500">{formatDate(req.submitted_at)}</span>}
                    <StateBadge state={req.status} />
                  </div>
                </div>
                {remarks && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><strong>LYDO remarks:</strong> {remarks}</p>}
                {isMySK && mineRow && <RequirementActions item={mineRow} onSubmit={setSubmitting} />}
              </div>
            )
          })}
          {isOwn && authUser?.youth_type === 'sk' && (
            <p className="pt-1 text-xs text-ink-500">Only documents verified by LYDO count as done. A document you submit waits for LYDO to review it.</p>
          )}
        </div>
      )}
      {submitting && <SubmitDocumentModal item={submitting} onClose={() => setSubmitting(null)} />}
    </div>
  )
}

const TOP_N = 10

export default function SKDirectoryPage() {
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [openCards, setOpenCards] = useState<Set<number>>(new Set()) // the cards that are open take the whole width
  const [profileBarangay, setProfileBarangay] = useState<SKBarangay | null>(null)
  const [feedbackBarangay, setFeedbackBarangay] = useState<SKBarangay | null>(null)

  const auth = useAuthStore()
  const userBarangay = auth.user?.profile.barangay?.trim().toLowerCase() ?? ''
  const isSKUser = auth.user?.youth_type === 'sk'
  const isAdmin = auth.user?.role === 'lgu_admin' || auth.user?.role === 'super_admin'
  const canSendFeedback = !!auth.user && !isSKUser && !isAdmin

  const { data: barangays = [], isLoading } = useQuery<SKBarangay[]>({
    queryKey: ['sk-barangays-directory'],
    queryFn: () =>
      apiClient.get('/sk-requirements/barangays/').then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? [])
      }),
  })

  // Sort by compliance % descending, own barangay always first
  const sorted = [...barangays].sort((a, b) => {
    const aIsOwn = a.barangay_name.trim().toLowerCase() === userBarangay
    const bIsOwn = b.barangay_name.trim().toLowerCase() === userBarangay
    if (aIsOwn !== bIsOwn) return aIsOwn ? -1 : 1
    const totalA = a.submitted_count + a.pending_count + a.overdue_count
    const totalB = b.submitted_count + b.pending_count + b.overdue_count
    const pctA = totalA > 0 ? a.submitted_count / totalA : 0
    const pctB = totalB > 0 ? b.submitted_count / totalB : 0
    return pctB - pctA
  })

  // the number of a barangay in compliance (only the ones that already submitted something are ranked)
  const rankOf = new Map<number, number>()
  ;[...barangays]
    .filter(x => x.submitted_count > 0)
    .sort((a, b) => {
      const ta = a.submitted_count + a.pending_count + a.overdue_count, tb = b.submitted_count + b.pending_count + b.overdue_count
      return (tb > 0 ? b.submitted_count / tb : 0) - (ta > 0 ? a.submitted_count / ta : 0)
    })
    .forEach((x, i) => rankOf.set(x.id, i + 1))

const isSearching = search.trim().length > 0

  const filtered = isSearching
    ? sorted.filter(b =>
        b.barangay_name.toLowerCase().includes(search.toLowerCase()) ||
        (b.sk_chairperson ?? '').toLowerCase().includes(search.toLowerCase())
      )
    : showAll ? sorted : sorted.slice(0, TOP_N)

  const hiddenCount = sorted.length - TOP_N

  return (
    <div className="space-y-6">
      {profileBarangay && (
        <SKProfileModal barangay={barangays.find(b => b.id === profileBarangay.id) ?? profileBarangay} onClose={() => setProfileBarangay(null)} />
      )}
      {feedbackBarangay && (
        <FeedbackModal barangayName={feedbackBarangay.barangay_name} onClose={() => setFeedbackBarangay(null)} />
      )}

      <div>
        <h1 className="page-title">SK Barangay Directory</h1>
        <p className="page-subtitle">Sangguniang Kabataan councils and their compliance status</p>
        <p className="mt-2 flex items-start gap-2 text-sm text-primary-800">
          <Info size={16} className="mt-0.5 flex-shrink-0 text-primary-500" aria-hidden />
          <span><strong className="text-primary-900">Not listed yet?</strong> Coordinate with LYDO for SK verification and registration.</span>
        </p>
      </div>

      {/* The numbers of the whole city, computed from the list */}
      {!isLoading && barangays.length > 0 && (() => {
        const pcts = barangays.map(x => compliancePercent(x.submitted_count, x.submitted_count + x.pending_count + x.overdue_count))
        const full = pcts.filter(v => v >= 100).length
        const avg = Math.round(pcts.reduce((a, v) => a + v, 0) / pcts.length)
        return (
          <div className="grid grid-cols-3 gap-3" aria-label="SK compliance of the city">
            {[
              { label: 'Barangays', value: String(barangays.length), Icon: Users, tint: 'bg-primary-50 text-primary-700 border-primary-100' },
              { label: 'Fully compliant', value: String(full), Icon: Trophy, tint: 'bg-amber-50 text-amber-700 border-amber-200' },
              { label: 'Average compliance', value: `${avg}%`, Icon: Award, tint: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
            ].map(({ label, value, Icon, tint }) => (
              <div key={label} className="flex items-center gap-3 rounded-2xl border bg-white px-3.5 py-3 shadow-sm">
                <span className={cn('inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border', tint)}><Icon size={18} /></span>
                <div className="min-w-0">
                  <p className="font-display text-xl font-extrabold leading-none text-primary-900">{value}</p>
                  <p className="mt-1 truncate text-[11px] font-medium text-ink-500 sm:text-xs">{label}</p>
                </div>
              </div>
            ))}
          </div>
        )
      })()}

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Left: Barangay list */}
        <div className="flex-1 min-w-0 space-y-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input
              type="text"
              placeholder="Search by barangay or chairperson..."
              value={search}
              onChange={e => { setSearch(e.target.value); setShowAll(false) }}
              className="input pl-9"
            />
          </div>

          <p className="flex items-center gap-1.5 text-sm font-semibold text-primary-900">
            {!isLoading && !isSearching && !showAll && <Trophy size={15} className="text-amber-500" aria-hidden />}
            {isLoading
              ? 'Loading...'
              : isSearching
              ? `${filtered.length} result${filtered.length !== 1 ? 's' : ''} for "${search}"`
              : showAll
              ? `All ${sorted.length} barangays — sorted by compliance`
              : `Top ${Math.min(TOP_N, sorted.length)} most compliant barangays`}
          </p>

          {isLoading ? (
            <div className="space-y-3">
              {[1,2,3,4].map(i => <div key={i} className="skeleton h-16 w-full rounded-xl" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="card p-12 text-center text-ink-500">
              <Users size={36} className="mx-auto mb-3 opacity-30" />
              <p>No barangays found.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {filtered.map(b => {
                  const isOwnCard = !!userBarangay && b.barangay_name.trim().toLowerCase() === userBarangay
                  return (
                    <div key={b.id} className={cn('min-w-0', (isOwnCard || openCards.has(b.id)) && 'xl:col-span-2')}>
                    <BarangayCard
                      b={b}
                      onExpandedChange={open => setOpenCards(prev => { const next = new Set(prev); if (open) next.add(b.id); else next.delete(b.id); return next })}
                      rank={rankOf.get(b.id)}
                      onViewProfile={setProfileBarangay}
                      canEditLogo={isAdmin || (isSKUser && isOwnCard)}
                      isOwn={isOwnCard}
                      onSendFeedback={canSendFeedback && isOwnCard ? () => setFeedbackBarangay(b) : undefined}
                    />
                    </div>
                  )
                })}
              </div>

              {/* Show all / collapse toggle — only visible when not searching */}
              {!isSearching && sorted.length > TOP_N && (
                <button
                  onClick={() => setShowAll(v => !v)}
                  className="w-full py-2.5 text-sm font-semibold text-primary-700 hover:text-primary-800 bg-primary-50 hover:bg-primary-100 rounded-xl transition-colors border border-primary-100"
                >
                  {showAll
                    ? 'Show top 10 only'
                    : `Show all ${sorted.length} barangays (+${hiddenCount} more)`}
                </button>
              )}
            </>
          )}
        </div>

        {/* Right: Calendar */}
        <div className="w-full lg:w-72 flex-shrink-0">
          <OrgCalendarWidget title="SK Events & Deadlines" />
        </div>
      </div>
    </div>
  )
}
