import AdminHero from '@/components/ui/AdminHero'
import { Briefcase as HeroIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Briefcase, School as SchoolIcon, Award, Plus, Edit2, Trash2, X,
  Star, ExternalLink, CheckCircle2, XCircle, BookOpen, Image as ImageIcon,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate, cn, toArray } from '@/utils'
import AdminSchoolCoursesModal from './AdminSchoolCoursesModal'
import AdminSchoolOfferingsModal from './AdminSchoolOfferingsModal'
import { confirmDeletion } from '@/components/ui/ConfirmDialog'
import JobPhotoManager from '../components/JobPhotoManager'
import { draftFromJob, emptyDraft, photoProblem, photosChanged, syncPhotos, type PhotoDraft } from '../components/jobPhotos'
import { INDUSTRY_LABELS, JOB_TYPE_LABELS, SCHOLARSHIP_CATEGORY_LABELS, SCHOLARSHIP_PROVIDER_LABELS, SCHOOL_TYPE_LABELS, formalLabel, titleCase } from '@/utils/formalLabels'

// ─── Jobs ─────────────────────────────────────────────────────────────────────
interface Job {
  id: number
  title: string
  company_or_org: string
  location: string
  job_type: string
  job_type_display?: string
  industry: string
  industry_display?: string
  salary_range?: string
  application_deadline?: string
  application_link?: string
  contact_email?: string
  description?: string
  requirements?: string
  is_active: boolean
  is_featured: boolean
  cover_url?: string | null
  cover?: { id: number; url: string; is_cover: boolean; order: number } | null
  photos?: { id: number; url: string; is_cover: boolean; order: number }[]
}

const initialJobForm = {
  title: '',
  company_or_org: '',
  location: '',
  job_type: 'full_time',
  industry: 'government',
  salary_range: '',
  application_deadline: '',
  application_link: '',
  contact_email: '',
  description: '',
  requirements: '',
  is_featured: false,
  is_active: true,
}

// ─── Schools ──────────────────────────────────────────────────────────────────
interface School {
  id: number
  name: string
  slug: string
  school_type: string
  municipality: string
  province: string
  address: string
  phone: string
  email: string
  website: string
  facebook_url?: string
  program_count: number
  is_active: boolean
  is_featured: boolean
  offers_college?: boolean
  offers_senior_high?: boolean
  barangay?: string
  acronym?: string
  offers_tvl?: boolean
  tesda_provider?: boolean
  offers_tvet?: boolean
  shs_note?: string
  info_status?: string
  last_verified_at?: string | null
}

const INFO_STATUS: Record<string, string> = { verified: 'Verified', partial: 'Partially verified', website_only: 'Official website available', unavailable: 'Information unavailable', pending: 'Pending verification', needs_update: 'Needs update' }

const initialSchoolForm = {
  barangay: '',
  acronym: '',
  offers_college: true,
  offers_senior_high: false,
  offers_tvl: false,
  tesda_provider: false,
  offers_tvet: false,
  shs_note: '',
  info_status: 'pending',
  name: '',
  school_type: 'public',
  municipality: '',
  province: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  facebook_url: '',
  description: '',
  source_url: '',
  verification_note: '',
  is_featured: false,
  is_active: true,
}

// ─── Scholarships ─────────────────────────────────────────────────────────────
interface Scholarship {
  id: number
  title: string
  provider: string
  provider_type: string
  description: string
  coverage: string
  amount: string
  deadline: string
  slots: string
  requirements: string[]
  application_url: string
  category: string
  is_published: boolean
  is_featured: boolean
  eligibility?: string[]
  instructions?: string
  required_documents?: string[]
  optional_documents?: string[]
  requires_gwa?: boolean
  opens_on?: string | null
  closes_on?: string | null
  accepting_applications?: boolean
  is_sample?: boolean
  applications_count?: number | null
}

const DOC_TYPES: Record<string, string> = {
  valid_id: 'Valid government-issued ID or School ID',
  residency: 'Certificate of Residency',
  indigency: 'Certificate of Indigency',
  enrollment: 'Certificate of Enrollment or Registration Form',
  grades: 'Latest Report Card or Transcript of Records',
  income_proof: 'Proof of Income or Parent/Guardian Income Certificate',
  birth_certificate: 'Birth Certificate',
  id_picture: 'Recent 2x2 ID Picture',
  other: 'Other Supporting Documents',
}

const initialScholarshipForm = {
  title: '',
  provider: '',
  provider_type: 'government',
  description: '',
  coverage: '',
  amount: '',
  deadline: '',
  slots: '',
  requirements_text: '',
  application_url: '',
  category: 'tuition',
  is_published: true,
  is_featured: false,
  eligibility_text: '',
  instructions: '',
  docs: {} as Record<string, 'required' | 'optional'>,
  requires_gwa: false,
  opens_on: '',
  closes_on: '',
  accepting_applications: true,
}

const PROVIDER_TYPES = ['government', 'local_government', 'private', 'ngo']
const SCHOLARSHIP_CATEGORIES = [
  'tuition', 'stem', 'vocational', 'youth_leadership',
  'board_exam', 'private', 'loan', 'assistance', 'other',
]

const TYPE_BADGE: Record<string, string> = {
  government: 'badge-blue',
  local_government: 'badge-green',
  private: 'badge-purple',
  ngo: 'badge-gray',
}

// ─── Constants ────────────────────────────────────────────────────────────────
const JOB_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'volunteer']
const INDUSTRIES = ['government', 'private', 'tech', 'education', 'health', 'ngo', 'business', 'engineering', 'agriculture', 'other']
const SCHOOL_TYPES = ['public', 'private', 'state_university', 'technical_vocational']

type Tab = 'jobs' | 'scholarships' | 'schools'

export default function AdminJobsSchoolsPage() {
  const qc = useQueryClient()
  const [activeTab, setActiveTab] = useState<Tab>('jobs')

  // ── Jobs state ──────────────────────────────────────────────────────────────
  const [showJobModal, setShowJobModal] = useState(false)
  const [editJob, setEditJob] = useState<Job | null>(null)
  const [jobForm, setJobForm] = useState({ ...initialJobForm })
  const [photoOriginal, setPhotoOriginal] = useState<PhotoDraft>(emptyDraft())   // what the server has
  const [photoDraft, setPhotoDraft] = useState<PhotoDraft>(emptyDraft())         // what the form shows
  const [savingJob, setSavingJob] = useState('')                                 // '' when idle, else what is being saved
  const [loadingPhotos, setLoadingPhotos] = useState(false)

  // ── Schools state ────────────────────────────────────────────────────────────
  const [showSchoolModal, setShowSchoolModal] = useState(false)
  const [editSchool, setEditSchool] = useState<School | null>(null)
  const [coursesFor, setCoursesFor] = useState<School | null>(null)
  const [offeringsFor, setOfferingsFor] = useState<School | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [schoolForm, setSchoolForm] = useState({ ...initialSchoolForm })

  // ── Scholarships state ────────────────────────────────────────────────────────
  const [showScholarshipModal, setShowScholarshipModal] = useState(false)
  const [editScholarship, setEditScholarship] = useState<Scholarship | null>(null)
  const [scholarshipForm, setScholarshipForm] = useState({ ...initialScholarshipForm })

  // ─── Jobs queries ─────────────────────────────────────────────────────────
  const { data: jobs = [], isLoading: jobsLoading } = useQuery<Job[]>({
    queryKey: ['admin-jobs'],
    queryFn: () => apiClient.get('/jobs/').then(r => toArray<Job>(r.data)),
    enabled: activeTab === 'jobs',
  })

  const deleteJob = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/jobs/${id}/`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-jobs'] }); toast.success('Job deleted') },
    onError: () => toast.error('Failed to delete job'),
  })

  const openJobCreate = () => { setEditJob(null); setJobForm({ ...initialJobForm }); setPhotoOriginal(emptyDraft()); setPhotoDraft(emptyDraft()); setShowJobModal(true) }
  const fillJobForm = (j: Job) => setJobForm({
    title: j.title,
    company_or_org: j.company_or_org,
    location: j.location,
    job_type: j.job_type,
    industry: j.industry,
    salary_range: j.salary_range ?? '',
    application_deadline: j.application_deadline ?? '',
    application_link: j.application_link ?? '',
    contact_email: j.contact_email ?? '',
    description: j.description ?? '',
    requirements: j.requirements ?? '',
    is_featured: j.is_featured,
    is_active: j.is_active,
  })
  const openJobEdit = async (j: Job) => {
    setEditJob(j)
    fillJobForm(j)
    setPhotoOriginal(emptyDraft())
    setPhotoDraft(emptyDraft())
    setShowJobModal(true)
    // the words come from the list; the photos (and the full text) from the listing itself
    setLoadingPhotos(true)
    try {
      const full = await apiClient.get<Job>(`/jobs/${j.id}/`).then(r => r.data)
      fillJobForm(full)
      setPhotoOriginal(draftFromJob(full))
      setPhotoDraft(draftFromJob(full))
    } catch {
      toast.error('The photos of this listing could not be loaded. Close and open it again before changing photos.')
    } finally {
      setLoadingPhotos(false)
    }
  }
  const closeJobModal = () => {
    if (savingJob) return
    setShowJobModal(false); setEditJob(null); setJobForm({ ...initialJobForm }); setPhotoOriginal(emptyDraft()); setPhotoDraft(emptyDraft())
  }

  /** Saves the words of the listing first, then only the photos that were changed. Saving the words never touches a photo. */
  const handleJobSubmit = async () => {
    if (!jobForm.title || !jobForm.company_or_org) { toast.error('Title and company are required'); return }
    setSavingJob('Saving…')
    let id = editJob?.id
    // an empty deadline is "no deadline" (null), never an empty text the server cannot read as a date
    const payload = { ...jobForm, application_deadline: jobForm.application_deadline || null }
    try {
      if (editJob) await apiClient.patch(`/jobs/${editJob.id}/`, payload)
      else id = (await apiClient.post<Job>('/jobs/', payload)).data.id
    } catch (e: any) {
      const data = e?.response?.data
      const [field, problem] = data && typeof data === 'object' ? (Object.entries(data)[0] ?? []) : []
      const said = Array.isArray(problem) ? problem[0] : problem
      toast.error(typeof said === 'string' ? `${field && field !== 'non_field_errors' && field !== 'detail' ? `${titleCase(String(field))}: ` : ''}${said}` : editJob ? 'Failed to update job' : 'Failed to add job')
      setSavingJob('')
      return
    }
    qc.invalidateQueries({ queryKey: ['admin-jobs'] })
    if (id && photosChanged(photoOriginal, photoDraft)) {
      try {
        await syncPhotos(id, photoOriginal, photoDraft, (done, total) => setSavingJob(`Saving photos ${done} of ${total}…`))
      } catch (e) {
        // the listing is saved; stay here, showing what the server has, so the photo can be tried again (and a new listing is not added twice)
        toast.error(`The listing was saved, but a photo was not: ${photoProblem(e)}`)
        try {
          const full = await apiClient.get<Job>(`/jobs/${id}/`).then(r => r.data)
          setEditJob(full); setPhotoOriginal(draftFromJob(full)); setPhotoDraft(draftFromJob(full))
        } catch { /* the form stays as it is */ }
        qc.invalidateQueries({ queryKey: ['admin-jobs'] })
        setSavingJob('')
        return
      }
    }
    qc.invalidateQueries({ queryKey: ['admin-jobs'] })   // again, now that the photos are saved too
    toast.success(editJob ? 'Job updated' : 'Job listing added')
    setSavingJob('')
    setShowJobModal(false); setEditJob(null); setJobForm({ ...initialJobForm }); setPhotoOriginal(emptyDraft()); setPhotoDraft(emptyDraft())
  }

  // ─── Schools queries ──────────────────────────────────────────────────────
  const { data: schools = [], isLoading: schoolsLoading } = useQuery<School[]>({
    queryKey: ['admin-schools', showArchived],
    queryFn: () => apiClient.get('/schools/', { params: { page_size: 200, ...(showArchived ? { archived: 1 } : {}) } }).then(r => toArray<School>(r.data)),
    enabled: activeTab === 'schools',
  })

  const createSchool = useMutation({
    mutationFn: (data: typeof schoolForm) => apiClient.post('/schools/', data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-schools'] }); toast.success('School added'); closeSchoolModal() },
    onError: () => toast.error('Failed to add school'),
  })

  const updateSchool = useMutation({
    mutationFn: ({ id, data }: { id: number; data: typeof schoolForm }) => apiClient.patch(`/schools/${id}/`, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-schools'] }); toast.success('School updated'); closeSchoolModal() },
    onError: () => toast.error('Failed to update school'),
  })

  const openSchoolCreate = () => { setEditSchool(null); setSchoolForm({ ...initialSchoolForm }); setShowSchoolModal(true) }
  const openSchoolEdit = async (s: School) => {
    setEditSchool(s)
    let full: any = {}
    try { full = (await apiClient.get(`/schools/${s.id}/`, { params: { include_unverified: 1 } })).data } catch { /* keep list data */ }
    setSchoolForm({
      name: s.name,
      school_type: s.school_type,
      municipality: s.municipality,
      province: s.province,
      address: s.address,
      // the list does not carry the contacts: they come from the full record, so saving never blanks them
      phone: full.phone ?? s.phone ?? '',
      email: full.email ?? s.email ?? '',
      website: full.website ?? s.website ?? '',
      facebook_url: full.facebook_url ?? s.facebook_url ?? '',
      description: full.description ?? '',
      source_url: full.source_url ?? '',
      verification_note: full.verification_note ?? '',
      barangay: s.barangay ?? '',
      acronym: s.acronym ?? '',
      offers_college: s.offers_college ?? true,
      offers_senior_high: s.offers_senior_high ?? false,
      offers_tvl: s.offers_tvl ?? false,
      tesda_provider: s.tesda_provider ?? false,
      offers_tvet: s.offers_tvet ?? false,
      shs_note: s.shs_note ?? '',
      info_status: s.info_status ?? 'pending',
      is_featured: s.is_featured,
      is_active: s.is_active,
    })
    setShowSchoolModal(true)
  }
  const closeSchoolModal = () => { setShowSchoolModal(false); setEditSchool(null); setSchoolForm({ ...initialSchoolForm }) }

  const handleSchoolSubmit = () => {
    if (!schoolForm.name) { toast.error('School name is required'); return }
    if (editSchool) updateSchool.mutate({ id: editSchool.id, data: schoolForm })
    else createSchool.mutate(schoolForm)
  }

  // ─── Scholarship queries ───────────────────────────────────────────────────
  const { data: scholarships = [], isLoading: scholarshipsLoading } = useQuery<Scholarship[]>({
    queryKey: ['admin-scholarships'],
    queryFn: () => apiClient.get('/scholarships/').then(r => toArray<Scholarship>(r.data)),
    enabled: activeTab === 'scholarships',
  })

  const createScholarship = useMutation({
    mutationFn: (data: object) => apiClient.post('/scholarships/', data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-scholarships'] }); toast.success('Scholarship added'); closeScholarshipModal() },
    onError: () => toast.error('Failed to add scholarship'),
  })

  const updateScholarship = useMutation({
    mutationFn: ({ id, data }: { id: number; data: object }) => apiClient.patch(`/scholarships/${id}/`, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-scholarships'] }); toast.success('Scholarship updated'); closeScholarshipModal() },
    onError: () => toast.error('Failed to update scholarship'),
  })

  const deleteScholarship = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/scholarships/${id}/`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-scholarships'] }); toast.success('Scholarship deleted') },
    onError: () => toast.error('Failed to delete scholarship'),
  })

  const openScholarshipCreate = () => { setEditScholarship(null); setScholarshipForm({ ...initialScholarshipForm }); setShowScholarshipModal(true) }
  const openScholarshipEdit = (s: Scholarship) => {
    setEditScholarship(s)
    setScholarshipForm({
      title: s.title,
      provider: s.provider,
      provider_type: s.provider_type,
      description: s.description,
      coverage: s.coverage,
      amount: s.amount,
      deadline: s.deadline,
      slots: s.slots,
      requirements_text: s.requirements.join('\n'),
      application_url: s.application_url,
      category: s.category,
      is_published: s.is_published,
      is_featured: s.is_featured,
      eligibility_text: (s.eligibility ?? []).join('\n'),
      instructions: s.instructions ?? '',
      docs: {
        ...Object.fromEntries((s.optional_documents ?? []).map(k => [k, 'optional' as const])),
        ...Object.fromEntries((s.required_documents ?? []).map(k => [k, 'required' as const])),
      },
      requires_gwa: !!s.requires_gwa,
      opens_on: s.opens_on ?? '',
      closes_on: s.closes_on ?? '',
      accepting_applications: s.accepting_applications ?? true,
    })
    setShowScholarshipModal(true)
  }
  const closeScholarshipModal = () => { setShowScholarshipModal(false); setEditScholarship(null); setScholarshipForm({ ...initialScholarshipForm }) }

  const handleScholarshipSubmit = () => {
    if (!scholarshipForm.title || !scholarshipForm.provider) { toast.error('Title and provider are required'); return }
    const payload = {
      title: scholarshipForm.title,
      provider: scholarshipForm.provider,
      provider_type: scholarshipForm.provider_type,
      description: scholarshipForm.description,
      coverage: scholarshipForm.coverage,
      amount: scholarshipForm.amount,
      deadline: scholarshipForm.deadline,
      slots: scholarshipForm.slots,
      requirements: scholarshipForm.requirements_text.split('\n').map(l => l.trim()).filter(Boolean),
      application_url: scholarshipForm.application_url,
      category: scholarshipForm.category,
      is_published: scholarshipForm.is_published,
      is_featured: scholarshipForm.is_featured,
      eligibility: scholarshipForm.eligibility_text.split('\n').map(l => l.trim()).filter(Boolean),
      instructions: scholarshipForm.instructions,
      required_documents: Object.keys(scholarshipForm.docs).filter(k => scholarshipForm.docs[k] === 'required'),
      optional_documents: Object.keys(scholarshipForm.docs).filter(k => scholarshipForm.docs[k] === 'optional'),
      requires_gwa: scholarshipForm.requires_gwa,
      opens_on: scholarshipForm.opens_on || null,
      closes_on: scholarshipForm.closes_on || null,
      accepting_applications: scholarshipForm.accepting_applications,
    }
    if (payload.opens_on && payload.closes_on && payload.closes_on < payload.opens_on) {
      toast.error('The closing date cannot be before the opening date')
      return
    }
    if (editScholarship) updateScholarship.mutate({ id: editScholarship.id, data: payload })
    else createScholarship.mutate(payload)
  }

  const isLoading = (activeTab === 'jobs' && jobsLoading) || (activeTab === 'schools' && schoolsLoading) || (activeTab === 'scholarships' && scholarshipsLoading)

  const TABS: { key: Tab; label: string; icon: React.ElementType }[] = [
    { key: 'jobs', label: 'Jobs', icon: Briefcase },
    { key: 'scholarships', label: 'Scholarships', icon: Award },
    { key: 'schools', label: 'Schools', icon: SchoolIcon },
  ]

  return (
    <div className="space-y-5">
      <AdminHero eyebrow="Learning and opportunities" title="Jobs, Scholarships & Schools" icon={HeroIcon}
        description={<>
          Add and edit what young people can apply for: job listings, scholarships and the school directory. When someone applies, it appears under{' '}
          <Link to="/admin/applications" className="font-semibold text-accent-300 underline-offset-2 hover:underline">Applications</Link>{' '}
          (<Link to="/admin/applications?tab=scholarships" className="font-semibold text-accent-300 underline-offset-2 hover:underline">scholarship applications</Link>).
        </>} />

      {/* Tabs */}
      <div className="flex gap-0 border-b border-gray-200 overflow-x-auto no-scrollbar" role="tablist">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key)}
            className={cn(
              'flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap flex-shrink-0',
              activeTab === key
                ? 'border-primary-700 text-primary-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            )}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {isLoading ? <PageSpinner /> : (
        <>
          {/* ── Jobs Tab ──────────────────────────────────────────────────── */}
          {activeTab === 'jobs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{jobs.length} listing{jobs.length !== 1 ? 's' : ''} total</p>
                <button onClick={openJobCreate} className="btn-primary btn-sm flex items-center gap-1.5">
                  <Plus size={14} /> Add Job
                </button>
              </div>

              <div className="table-wrap">
                {jobs.length === 0 ? (
                  <EmptyState icon={Briefcase} title="No job listings" description="Add job opportunities for youth." className="py-12" />
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Title / Company</th>
                        <th>Type</th>
                        <th>Industry</th>
                        <th>Location</th>
                        <th>Deadline</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobs.map(j => (
                        <tr key={j.id}>
                          <td>
                            <div className="flex items-center gap-2">
                              {j.cover_url
                                ? <img src={j.cover_url} alt="" loading="lazy" className="h-8 w-14 flex-shrink-0 rounded object-cover" />
                                : <span aria-hidden className="flex h-8 w-14 flex-shrink-0 items-center justify-center rounded bg-gray-100 text-gray-300"><ImageIcon size={14} /></span>}
                              {j.is_featured && <Star size={12} className="text-amber-500 flex-shrink-0" fill="currentColor" />}
                              <div>
                                <p className="font-medium text-sm">{j.title}</p>
                                <p className="text-xs text-gray-500">{j.company_or_org}</p>
                              </div>
                            </div>
                          </td>
                          <td className="text-xs">{j.job_type_display || formalLabel(JOB_TYPE_LABELS, j.job_type)}</td>
                          <td className="text-xs">{formalLabel(INDUSTRY_LABELS, j.industry)}</td>
                          <td className="text-xs text-gray-500">{j.location}</td>
                          <td className="text-xs text-gray-500">{j.application_deadline ? formatDate(j.application_deadline) : '\u2014'}</td>
                          <td>
                            <span className={j.is_active ? 'badge-green' : 'badge-gray'}>
                              {j.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              <button onClick={() => openJobEdit(j)} className="btn-secondary btn-sm text-xs p-1.5" title="Edit"><Edit2 size={13} /></button>
                              <button
                                onClick={async () => { if (await confirmDeletion({ what: 'job posting', name: j.title })) deleteJob.mutate(j.id) }}
                                className="btn-danger btn-sm text-xs p-1.5"
                                title="Delete"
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
            </div>
          )}

          {/* ── Scholarships Tab ──────────────────────────────────────────── */}
          {activeTab === 'scholarships' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{scholarships.length} scholarship program{scholarships.length !== 1 ? 's' : ''}</p>
                <button onClick={openScholarshipCreate} className="btn-primary btn-sm flex items-center gap-1.5">
                  <Plus size={14} /> Add Scholarship
                </button>
              </div>

              <div className="table-wrap">
                {scholarships.length === 0 ? (
                  <EmptyState icon={Award} title="No scholarships" description="Add scholarship listings for youth." className="py-12" />
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Program</th>
                        <th>Provider</th>
                        <th>Type</th>
                        <th>Amount</th>
                        <th>Deadline</th>
                        <th>Featured</th>
                        <th>Link</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scholarships.map(s => (
                        <tr key={s.id}>
                          <td>
                            <p className="font-medium text-sm leading-snug">{s.title}</p>
                            <p className="text-xs text-gray-400 mt-0.5">{formalLabel(SCHOLARSHIP_CATEGORY_LABELS, s.category)}</p>
                          </td>
                          <td className="text-xs text-gray-600">{s.provider}</td>
                          <td>
                            <span className={cn('badge text-[10px]', TYPE_BADGE[s.provider_type] ?? 'badge-gray')}>
                              {s.provider_type.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="text-xs text-green-700 font-medium">{s.amount}</td>
                          <td className="text-xs text-gray-500">{s.deadline || 'Rolling'}</td>
                          <td className="text-center">
                            {s.is_featured
                              ? <CheckCircle2 size={14} className="text-green-500 inline" />
                              : <XCircle size={14} className="text-gray-300 inline" />}
                          </td>
                          <td>
                            {s.application_url ? (
                              <a href={s.application_url} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:text-primary-800">
                                <ExternalLink size={13} />
                              </a>
                            ) : (
                              <span className="text-gray-300">&mdash;</span>
                            )}
                          </td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              <button onClick={() => openScholarshipEdit(s)} className="btn-secondary btn-sm text-xs p-1.5" title="Edit"><Edit2 size={13} /></button>
                              <button
                                onClick={async () => { if (await confirmDeletion({ what: 'scholarship', name: s.title, note: 'If it already has applications, it is archived instead so the records stay.' })) deleteScholarship.mutate(s.id) }}
                                className="btn-danger btn-sm text-xs p-1.5"
                                title="Delete"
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
            </div>
          )}

          {/* ── Schools Tab ───────────────────────────────────────────────── */}
          {activeTab === 'schools' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <p className="text-sm text-gray-500">{schools.length} {showArchived ? 'archived ' : ''}school{schools.length !== 1 ? 's' : ''}{showArchived ? '' : ' in directory'}</p>
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                    <input type="checkbox" className="rounded" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Show archived
                  </label>
                </div>
                <button onClick={openSchoolCreate} className="btn-primary btn-sm flex items-center gap-1.5">
                  <Plus size={14} /> Add School
                </button>
              </div>

              <div className="table-wrap">
                {schools.length === 0 ? (
                  <EmptyState icon={SchoolIcon} title="No schools" description="Add schools to the directory." className="py-12" />
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Type</th>
                        <th>Location</th>
                        <th>Programs</th>
                        <th>Level</th>
                        <th>Information</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {schools.map(s => (
                        <tr key={s.id}>
                          <td>
                            <div className="flex items-center gap-2">
                              {s.is_featured && <Star size={12} className="text-amber-500 flex-shrink-0" fill="currentColor" />}
                              <p className="font-medium text-sm">{s.name}</p>
                            </div>
                          </td>
                          <td className="text-xs">{formalLabel(SCHOOL_TYPE_LABELS, s.school_type)}</td>
                          <td className="text-xs text-gray-500">{[s.municipality, s.province].filter(Boolean).join(', ') || '\u2014'}</td>
                          <td className="text-center text-sm">{s.program_count}</td>
                          <td className="text-xs text-gray-600">
                            {[s.offers_college !== false && 'College', s.offers_senior_high && 'Senior High', s.offers_tvl && 'Tech-Voc (TVL)', s.offers_tvet && 'TVET', s.tesda_provider && 'TESDA'].filter(Boolean).join(' · ') || '\u2014'}
                          </td>
                          <td>
                            <span className={s.info_status === 'verified' ? 'badge-green' : s.info_status === 'needs_update' ? 'badge-red' : 'badge-gray'}>
                              {INFO_STATUS[s.info_status ?? 'pending']}
                            </span>
                          </td>
                          <td>
                            <span className={s.is_active ? 'badge-green' : 'badge-gray'}>
                              {s.is_active ? 'Active' : 'Archived'}
                            </span>
                          </td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              <button onClick={() => setCoursesFor(s)} className="btn-secondary btn-sm text-xs p-1.5" title="Manage courses">
                                <BookOpen size={13} />
                              </button>
                              <button onClick={() => setOfferingsFor(s)} className="btn-secondary btn-sm text-xs p-1.5" title="Senior High strands and TESDA qualifications">
                                <Award size={13} />
                              </button>
                              <button onClick={() => openSchoolEdit(s)} className="btn-secondary btn-sm text-xs p-1.5" title="Edit">
                                <Edit2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {coursesFor && <AdminSchoolCoursesModal school={coursesFor} onClose={() => setCoursesFor(null)} />}
      {offeringsFor && <AdminSchoolOfferingsModal school={offeringsFor} onClose={() => setOfferingsFor(null)} />}

      {/* ── Job Modal ──────────────────────────────────────────────────────────── */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 py-4 sm:px-4" onClick={closeJobModal}>
          <div
            role="dialog" aria-modal="true" aria-label={editJob ? 'Edit Job Listing' : 'Add Job Listing'}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3.5 sm:px-6">
              <h2 className="text-base font-semibold">{editJob ? 'Edit Job Listing' : 'Add Job Listing'}</h2>
              <button onClick={closeJobModal} aria-label="Close" className="rounded p-1 hover:bg-gray-100">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">1. Job Information</legend>
                <div>
                  <label className="label" htmlFor="job-title">Job Title *</label>
                  <input id="job-title" className="input" value={jobForm.title} onChange={e => setJobForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g., Junior Software Developer" />
                </div>
                <div>
                  <label className="label" htmlFor="job-company">Company / Organization *</label>
                  <input id="job-company" className="input" value={jobForm.company_or_org} onChange={e => setJobForm(f => ({ ...f, company_or_org: e.target.value }))} placeholder="Organization name" />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="job-type">Job Type</label>
                    <select id="job-type" className="input" value={jobForm.job_type} onChange={e => setJobForm(f => ({ ...f, job_type: e.target.value }))}>
                      {[...new Set([...JOB_TYPES, jobForm.job_type])].map(t => <option key={t} value={t}>{formalLabel(JOB_TYPE_LABELS, t)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="job-industry">Industry</label>
                    <select id="job-industry" className="input" value={jobForm.industry} onChange={e => setJobForm(f => ({ ...f, industry: e.target.value }))}>
                      {[...new Set([...INDUSTRIES, jobForm.industry])].map(i => <option key={i} value={i}>{formalLabel(INDUSTRY_LABELS, i)}</option>)}
                    </select>
                  </div>
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">2. Location and Compensation</legend>
                <div>
                  <label className="label" htmlFor="job-location">Location</label>
                  <input id="job-location" className="input" value={jobForm.location} onChange={e => setJobForm(f => ({ ...f, location: e.target.value }))} placeholder="e.g., Lucena City / Remote" />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="job-salary">Salary Range</label>
                    <input id="job-salary" className="input" value={jobForm.salary_range} onChange={e => setJobForm(f => ({ ...f, salary_range: e.target.value }))} placeholder="e.g., PHP 18,000/month" />
                  </div>
                  <div>
                    <label className="label" htmlFor="job-deadline">Application Deadline</label>
                    <input id="job-deadline" type="date" className="input" value={jobForm.application_deadline} onChange={e => setJobForm(f => ({ ...f, application_deadline: e.target.value }))} />
                  </div>
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">3. Application Information</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="job-link">Application Link</label>
                    <input id="job-link" type="url" className="input" value={jobForm.application_link} onChange={e => setJobForm(f => ({ ...f, application_link: e.target.value }))} placeholder="https://…" />
                  </div>
                  <div>
                    <label className="label" htmlFor="job-email">Contact Email</label>
                    <input id="job-email" type="email" className="input" value={jobForm.contact_email} onChange={e => setJobForm(f => ({ ...f, contact_email: e.target.value }))} placeholder="hr@company.com" />
                  </div>
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">4. Job Description and Requirements</legend>
                <div>
                  <label className="label" htmlFor="job-description">Description</label>
                  <textarea id="job-description" className="input min-h-[80px]" value={jobForm.description} onChange={e => setJobForm(f => ({ ...f, description: e.target.value }))} placeholder="Job description…" />
                </div>
                <div>
                  <label className="label" htmlFor="job-requirements">Requirements</label>
                  <textarea id="job-requirements" className="input min-h-[60px]" value={jobForm.requirements} onChange={e => setJobForm(f => ({ ...f, requirements: e.target.value }))} placeholder="Qualifications and requirements…" />
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={jobForm.is_featured} onChange={e => setJobForm(f => ({ ...f, is_featured: e.target.checked }))} className="rounded" />
                    Mark as Featured
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={jobForm.is_active} onChange={e => setJobForm(f => ({ ...f, is_active: e.target.checked }))} className="rounded" />
                    Active (visible to youth)
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-bold uppercase tracking-wider text-primary-700">5. Job Photos <span className="font-normal normal-case tracking-normal text-gray-500">(optional)</span></legend>
                {loadingPhotos
                  ? <p className="rounded-lg bg-gray-50 px-3 py-6 text-center text-sm text-gray-500">Loading the photos of this listing…</p>
                  : <JobPhotoManager draft={photoDraft} onChange={setPhotoDraft} disabled={!!savingJob} />}
              </fieldset>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-gray-100 px-5 py-3 sm:px-6">
              {savingJob && <span role="status" className="mr-auto text-xs text-gray-500">{savingJob}</span>}
              <button onClick={closeJobModal} disabled={!!savingJob} className="btn-secondary btn-sm">Cancel</button>
              <button
                onClick={handleJobSubmit}
                disabled={!!savingJob || loadingPhotos}
                className="btn-primary btn-sm"
              >
                {savingJob ? 'Saving…' : editJob ? 'Save Changes' : 'Add Job'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Scholarship Modal ──────────────────────────────────────────────────── */}
      {showScholarshipModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6" onClick={closeScholarshipModal}>
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold">{editScholarship ? 'Edit Scholarship' : 'Add Scholarship'}</h2>
              <button onClick={closeScholarshipModal} aria-label="Close" className="p-1 rounded hover:bg-gray-100">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="label">Title *</label>
                <input className="input" value={scholarshipForm.title} onChange={e => setScholarshipForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g., CHED UniFAST Scholarship" />
              </div>
              <div>
                <label className="label">Provider / Organization *</label>
                <input className="input" value={scholarshipForm.provider} onChange={e => setScholarshipForm(f => ({ ...f, provider: e.target.value }))} placeholder="e.g., Commission on Higher Education" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Provider Type</label>
                  <select className="input" value={scholarshipForm.provider_type} onChange={e => setScholarshipForm(f => ({ ...f, provider_type: e.target.value }))}>
                    {PROVIDER_TYPES.map(t => <option key={t} value={t}>{formalLabel(SCHOLARSHIP_PROVIDER_LABELS, t)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Category</label>
                  <select className="input" value={scholarshipForm.category} onChange={e => setScholarshipForm(f => ({ ...f, category: e.target.value }))}>
                    {SCHOLARSHIP_CATEGORIES.map(c => <option key={c} value={c}>{formalLabel(SCHOLARSHIP_CATEGORY_LABELS, c)}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Coverage</label>
                  <input className="input" value={scholarshipForm.coverage} onChange={e => setScholarshipForm(f => ({ ...f, coverage: e.target.value }))} placeholder="e.g., Full tuition + allowance" />
                </div>
                <div>
                  <label className="label">Amount</label>
                  <input className="input" value={scholarshipForm.amount} onChange={e => setScholarshipForm(f => ({ ...f, amount: e.target.value }))} placeholder="e.g., PHP 60,000/year" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Deadline</label>
                  <input className="input" value={scholarshipForm.deadline} onChange={e => setScholarshipForm(f => ({ ...f, deadline: e.target.value }))} placeholder="e.g., 2026-06-30 or Rolling" />
                </div>
                <div>
                  <label className="label">Slots</label>
                  <input className="input" value={scholarshipForm.slots} onChange={e => setScholarshipForm(f => ({ ...f, slots: e.target.value }))} placeholder="e.g., 200 slots / Nationwide" />
                </div>
              </div>

              <div>
                <label className="label">Description</label>
                <textarea className="input min-h-[70px]" value={scholarshipForm.description} onChange={e => setScholarshipForm(f => ({ ...f, description: e.target.value }))} placeholder="Brief description of the scholarship…" />
              </div>

              <div>
                <label className="label">Requirements <span className="text-gray-400 font-normal">(one per line)</span></label>
                <textarea
                  className="input min-h-[80px] font-mono text-sm"
                  value={scholarshipForm.requirements_text}
                  onChange={e => setScholarshipForm(f => ({ ...f, requirements_text: e.target.value }))}
                  placeholder={"Must be a Filipino citizen\nFamily income below PHP 400,000/year"}
                />
              </div>

              <div>
                <label className="label">Application URL</label>
                <input type="url" className="input" value={scholarshipForm.application_url} onChange={e => setScholarshipForm(f => ({ ...f, application_url: e.target.value }))} placeholder="https://…  (leave blank if no direct link)" />
              </div>

              <div className="rounded-xl border border-primary-100 bg-primary-50/40 p-3 space-y-3">
                <p className="text-sm font-semibold text-gray-800">Online application settings</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Applications open on</label>
                    <input type="date" className="input" value={scholarshipForm.opens_on} onChange={e => setScholarshipForm(f => ({ ...f, opens_on: e.target.value }))} />
                  </div>
                  <div>
                    <label className="label">Applications close on</label>
                    <input type="date" className="input" value={scholarshipForm.closes_on} onChange={e => setScholarshipForm(f => ({ ...f, closes_on: e.target.value }))} />
                  </div>
                </div>
                <div>
                  <label className="label">Eligibility qualifications <span className="text-gray-400 font-normal">(one per line)</span></label>
                  <textarea className="input min-h-[70px] text-sm" value={scholarshipForm.eligibility_text}
                    onChange={e => setScholarshipForm(f => ({ ...f, eligibility_text: e.target.value }))} />
                </div>
                <div>
                  <label className="label">How to apply (instructions)</label>
                  <textarea className="input min-h-[60px] text-sm" value={scholarshipForm.instructions}
                    onChange={e => setScholarshipForm(f => ({ ...f, instructions: e.target.value }))} />
                </div>
                <div>
                  <label className="label">Documents the applicant must upload</label>
                  <div className="space-y-1.5">
                    {Object.entries(DOC_TYPES).map(([key, label]) => (
                      <div key={key} className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-gray-700">{label}</span>
                        <select className="input !w-auto py-1 text-xs" value={scholarshipForm.docs[key] ?? ''}
                          onChange={e => setScholarshipForm(f => {
                            const docs = { ...f.docs }
                            if (e.target.value) docs[key] = e.target.value as 'required' | 'optional'
                            else delete docs[key]
                            return { ...f, docs }
                          })}>
                          <option value="">Not needed</option>
                          <option value="required">Required</option>
                          <option value="optional">Optional</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" checked={scholarshipForm.requires_gwa} onChange={e => setScholarshipForm(f => ({ ...f, requires_gwa: e.target.checked }))} className="rounded" />
                    Ask for the applicant&apos;s GWA
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" checked={scholarshipForm.accepting_applications} onChange={e => setScholarshipForm(f => ({ ...f, accepting_applications: e.target.checked }))} className="rounded" />
                    Accepting applications
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                  <input type="checkbox" checked={scholarshipForm.is_featured} onChange={e => setScholarshipForm(f => ({ ...f, is_featured: e.target.checked }))} className="rounded" />
                  Mark as Featured
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                  <input type="checkbox" checked={scholarshipForm.is_published} onChange={e => setScholarshipForm(f => ({ ...f, is_published: e.target.checked }))} className="rounded" />
                  Published (visible to youth)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button onClick={closeScholarshipModal} className="btn-secondary btn-sm">Cancel</button>
              <button
                onClick={handleScholarshipSubmit}
                disabled={createScholarship.isPending || updateScholarship.isPending}
                className="btn-primary btn-sm"
              >
                {(createScholarship.isPending || updateScholarship.isPending) ? 'Saving…' : editScholarship ? 'Save Changes' : 'Add Scholarship'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── School Modal ───────────────────────────────────────────────────────── */}
      {showSchoolModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6" onClick={closeSchoolModal}>
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold">{editSchool ? 'Edit School' : 'Add School'}</h2>
              <button onClick={closeSchoolModal} aria-label="Close" className="p-1 rounded hover:bg-gray-100">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="label">School Name *</label>
                <input className="input" value={schoolForm.name} onChange={e => setSchoolForm(f => ({ ...f, name: e.target.value }))} placeholder="Full official school name" />
              </div>
              <div>
                <label className="label">School Type</label>
                <select className="input" value={schoolForm.school_type} onChange={e => setSchoolForm(f => ({ ...f, school_type: e.target.value }))}>
                  {SCHOOL_TYPES.map(t => <option key={t} value={t}>{formalLabel(SCHOOL_TYPE_LABELS, t)}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Municipality</label>
                  <input className="input" value={schoolForm.municipality} onChange={e => setSchoolForm(f => ({ ...f, municipality: e.target.value }))} placeholder="e.g., Lucena City" />
                </div>
                <div>
                  <label className="label">Province</label>
                  <input className="input" value={schoolForm.province} onChange={e => setSchoolForm(f => ({ ...f, province: e.target.value }))} placeholder="e.g., Quezon" />
                </div>
              </div>

              <div>
                <label className="label">Address</label>
                <input className="input" value={schoolForm.address} onChange={e => setSchoolForm(f => ({ ...f, address: e.target.value }))} placeholder="Full address" />
              </div>
              <div>
                <label className="label">Acronym</label>
                <input className="input" value={schoolForm.acronym} onChange={e => setSchoolForm(f => ({ ...f, acronym: e.target.value }))} placeholder="e.g., MSEUF (separate several with commas)" />
                <p className="mt-1 text-[11px] text-gray-500">Searching the acronym finds this school.</p>
              </div>
              <div>
                <label className="label">Barangay</label>
                <input className="input" value={schoolForm.barangay} onChange={e => setSchoolForm(f => ({ ...f, barangay: e.target.value }))} placeholder="e.g., Ibabang Dupay" />
              </div>

              <div className="rounded-xl border border-primary-100 bg-primary-50/40 p-3 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-primary-800">Levels and categories</p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" className="rounded" checked={schoolForm.offers_college} onChange={e => setSchoolForm(f => ({ ...f, offers_college: e.target.checked }))} /> College
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" className="rounded" checked={schoolForm.offers_senior_high} onChange={e => setSchoolForm(f => ({ ...f, offers_senior_high: e.target.checked }))} /> Senior High School
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" className="rounded" checked={schoolForm.offers_tvl} onChange={e => setSchoolForm(f => ({ ...f, offers_tvl: e.target.checked }))} /> Tech-Voc (TVL track of Senior High)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" className="rounded" checked={schoolForm.offers_tvet} onChange={e => setSchoolForm(f => ({ ...f, offers_tvet: e.target.checked }))} /> TVET (TESDA training, post-secondary)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                    <input type="checkbox" className="rounded" checked={schoolForm.tesda_provider} onChange={e => setSchoolForm(f => ({ ...f, tesda_provider: e.target.checked }))} /> TESDA training provider
                  </label>
                </div>
                <div>
                  <label className="label">Note shown to the public on the Senior High list</label>
                  <textarea className="input min-h-[50px]" value={schoolForm.shs_note} onChange={e => setSchoolForm(f => ({ ...f, shs_note: e.target.value }))} placeholder="e.g., where its Senior High School is, or that this is still being verified" />
                </div>
                <div>
                  <label className="label">Information status</label>
                  <select className="input" value={schoolForm.info_status} onChange={e => setSchoolForm(f => ({ ...f, info_status: e.target.value }))}>
                    {Object.entries(INFO_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <p className="mt-1 text-[11px] text-gray-500">Verified: address, level and offerings were checked against an official source. Partially verified: some of it. Official website available: only the school's own page is known. Information unavailable: nothing could be verified. Students do not see this status.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Phone</label>
                  <input className="input" value={schoolForm.phone} onChange={e => setSchoolForm(f => ({ ...f, phone: e.target.value }))} placeholder="(042) 000-0000" />
                </div>
                <div>
                  <label className="label">Email</label>
                  <input type="email" className="input" value={schoolForm.email} onChange={e => setSchoolForm(f => ({ ...f, email: e.target.value }))} placeholder="info@school.edu.ph" />
                </div>
              </div>

              <div>
                <label className="label">Website</label>
                <input type="url" className="input" value={schoolForm.website} onChange={e => setSchoolForm(f => ({ ...f, website: e.target.value }))} placeholder="https://…" />
              </div>

              <div>
                <label className="label">Official Facebook page</label>
                <input type="url" className="input" value={schoolForm.facebook_url} onChange={e => setSchoolForm(f => ({ ...f, facebook_url: e.target.value }))} placeholder="https://www.facebook.com/…" />
                <p className="mt-1 text-[11px] text-gray-500">Only the school's own, official page. Students see it as "Visit Official Facebook Page".</p>
              </div>

              <div>
                <label className="label">Description</label>
                <textarea className="input min-h-[60px]" value={schoolForm.description} onChange={e => setSchoolForm(f => ({ ...f, description: e.target.value }))} placeholder="Brief school description…" />
              </div>

              <div>
                <label className="label">Official source URL</label>
                <input type="url" className="input" value={schoolForm.source_url} onChange={e => setSchoolForm(f => ({ ...f, source_url: e.target.value }))} placeholder="https://…" />
              </div>
              <div>
                <label className="label">Verification note (admin only)</label>
                <textarea className="input min-h-[50px]" value={schoolForm.verification_note} onChange={e => setSchoolForm(f => ({ ...f, verification_note: e.target.value }))} placeholder="What still needs to be verified…" />
              </div>

              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                  <input type="checkbox" checked={schoolForm.is_featured} onChange={e => setSchoolForm(f => ({ ...f, is_featured: e.target.checked }))} className="rounded" />
                  Featured School
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                  <input type="checkbox" checked={schoolForm.is_active} onChange={e => setSchoolForm(f => ({ ...f, is_active: e.target.checked }))} className="rounded" />
                  Active (visible to youth)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button onClick={closeSchoolModal} className="btn-secondary btn-sm">Cancel</button>
              <button
                onClick={handleSchoolSubmit}
                disabled={createSchool.isPending || updateSchool.isPending}
                className="btn-primary btn-sm"
              >
                {(createSchool.isPending || updateSchool.isPending) ? 'Saving…' : editSchool ? 'Save Changes' : 'Add School'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
