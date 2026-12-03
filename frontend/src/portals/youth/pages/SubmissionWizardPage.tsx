import { countOf } from '@/utils/plural'
import { useState, useRef, useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft, ChevronRight, Check, Save, Send,
  Paperclip, X, FileText, ClipboardList, CheckCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { cn } from '@/utils'
import { useAuthStore } from '@/store/authStore'
import { PageSpinner } from '@/components/ui/Spinner'
import { Facts, peso, problem, schedule, submitterName } from '../../ppa/shared'

const CATEGORY_CHOICES = [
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

const STEPS = ['Type', 'Details', 'Review & Submit']

interface WizardData {
  submission_type: 'policy' | 'ppa'
  submitter_type: 'sk' | 'youth_org'
  // Shared
  title: string
  // Policy-only
  policy_type: string
  policy_date_passed: string
  description: string
  // PPA-only
  category: string
  abyip_reference_code: string
  expected_result: string
  performance_indicator: string
  objectives: string
  period_of_implementation: string
  estimated_budget: string
  actual_disbursement: string
  location: string
  actual_start_date: string
  actual_end_date: string
  actual_activities: string
  actual_beneficiaries: string
  outcomes_narrative: string
  male_participants: number
  female_participants: number
  lgbtq_participants: number
  prefer_not_say_participants: number
  // Files
  file: File | null
  thumbnail: File | null
  supporting: File[]
}

type DetailsFormValues = {
  title: string
  policy_type: string
  policy_date_passed: string
  description: string
  category: string
  abyip_reference_code: string
  expected_result: string
  performance_indicator: string
  objectives: string
  period_of_implementation: string
  estimated_budget: string
  actual_disbursement: string
  location: string
  actual_start_date: string
  actual_end_date: string
  actual_activities: string
  actual_beneficiaries: string
  outcomes_narrative: string
}

interface Evidence { kind: 'completion_photo' | 'attendance' | 'completion_document'; file: File }

const EVIDENCE_KINDS: { kind: Evidence['kind']; label: string; accept: string }[] = [
  { kind: 'completion_photo', label: 'Photographs', accept: '.jpg,.jpeg,.png,.webp' },
  { kind: 'attendance', label: 'Attendance sheet', accept: '.pdf,.doc,.docx,.jpg,.jpeg,.png' },
  { kind: 'completion_document', label: 'Other documents', accept: '.pdf,.doc,.docx,.jpg,.jpeg,.png' },
]

const Group = ({ title }: { title: string }) => <h3 className="border-b border-ink-100 pb-1.5 text-xs font-bold uppercase tracking-[0.14em] text-primary-700">{title}</h3>

function Field({ label, required, error, hint, children }: { label: string; required?: boolean; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}{required && <span className="text-red-600"> *</span>}</label>
      {children}
      {error ? <p className="error-msg">{error}</p> : hint ? <p className="mt-1 text-xs text-ink-500">{hint}</p> : null}
    </div>
  )
}

// ── Summary card shown at the top of step 2 ──────────────────────────────────

function SubmitSummary({ data, existingAttachments }: {
  data: WizardData
  existingAttachments?: Submission['attachments']
}) {
  const catLabel = CATEGORY_CHOICES.find(c => c.value === data.category)?.label ?? data.category

  if (data.submission_type === 'policy') {
    return (
      <div className="bg-ink-50/60 rounded-xl border border-ink-100 p-4 space-y-3">
        <p className="text-xs font-semibold text-ink-500 uppercase tracking-wide">Summary</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-ink-400">Title</p>
            <p className="font-medium text-ink-800 leading-snug">{data.title || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-ink-400">Type of Policy</p>
            <p className="font-medium text-ink-800">{data.policy_type || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-ink-400">Date Passed</p>
            <p className="font-medium text-ink-800">{data.policy_date_passed || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-ink-400">Submitted by</p>
            <p className="font-medium text-ink-800">
              {data.submitter_type === 'sk' ? 'SK (Sangguniang Kabataan)' : 'Youth Organization'}
            </p>
          </div>
          {data.description && (
            <div className="col-span-full">
              <p className="text-xs text-ink-400">Brief Description</p>
              <p className="font-medium text-ink-800 leading-snug">{data.description}</p>
            </div>
          )}
        </div>
        {existingAttachments && existingAttachments.length > 0 && (
          <div className="pt-2 border-t border-ink-100">
            <p className="text-xs text-ink-400 mb-1">Already attached</p>
            <div className="flex flex-wrap gap-1.5">
              {existingAttachments.map(a => (
                <span key={a.id} className="inline-flex items-center gap-1 text-[11px] bg-white border border-ink-100 rounded-md px-2 py-0.5 text-ink-600">
                  <Paperclip size={10} /> {a.label || a.kind.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  // activity report summary
  const total = data.male_participants + data.female_participants + data.lgbtq_participants + data.prefer_not_say_participants
  return (
    <div className="space-y-3 rounded-xl border border-ink-100 bg-ink-50/60 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Summary</p>
      <Facts items={[
        ['Title', data.title], ['Center of Participation', catLabel], ['ABYIP Reference Code', data.abyip_reference_code],
        ['Date conducted', schedule({ start_date: data.actual_start_date, end_date: data.actual_end_date })], ['Venue', data.location],
        ['Participants', `${total} (male ${data.male_participants}, female ${data.female_participants}, LGBT+ ${data.lgbtq_participants}, prefer not to say ${data.prefer_not_say_participants})`],
        ['Budget Allotted', data.estimated_budget ? peso(data.estimated_budget) : ''], ['Actual Disbursement', peso(data.actual_disbursement)],
        ['Objectives', data.objectives], ['Actual activities conducted', data.actual_activities], ['Who benefited', data.actual_beneficiaries],
        ['Results and accomplishments', data.outcomes_narrative], ['Performance indicator', data.performance_indicator],
        ['Submitted by', data.submitter_type === 'sk' ? 'SK (Sangguniang Kabataan)' : 'Youth Organization'],
      ]} />
      {existingAttachments && existingAttachments.length > 0 && (
        <p className="border-t border-ink-100 pt-2 text-xs text-ink-500">Already attached: {existingAttachments.map(a => a.label || a.kind).join(', ')}</p>
      )}
    </div>
  )
}

type PpaSource = '' | 'approved' | 'none'

/** Asks first whether the activity had an approved proposal, because the two reports go to different lists at LYDO. A report of an
 *  approved PPA is filled in on that PPA itself, so nothing is typed twice and no second record is made. */
function PpaSourcePicker({ source, onSource }: { source: PpaSource; onSource: (s: PpaSource) => void }) {
  const navigate = useNavigate()
  const [chosen, setChosen] = useState('')
  const { data = [], isLoading } = useQuery<Submission[]>({ queryKey: ['my-submissions'], queryFn: () => submissionsApi.list() })
  const ready = data.filter(s => s.submission_type === 'proposal' && s.status === 'approved' && ['not_started', 'ongoing', 'revision_requested'].includes(s.implementation_status ?? ''))
  const pick = ready.find(s => String(s.id) === chosen)
  const options: { key: PpaSource; label: string; hint: string }[] = [
    { key: 'approved', label: 'With an approved PPA proposal', hint: isLoading ? 'Checking your approved PPAs…' : `${ready.length} approved PPA${ready.length === 1 ? '' : 's'} waiting for a report` },
    { key: 'none', label: 'Without an approved PPA proposal', hint: 'The activity was done, but it has no approved proposal' },
  ]
  return (
    <div className="space-y-3">
      <p id="ppa-source" className="text-sm font-semibold text-ink-800">Does this activity have an approved PPA proposal?</p>
      <div role="radiogroup" aria-labelledby="ppa-source" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {options.map(o => (
          <button key={o.key} type="button" role="radio" aria-checked={source === o.key} onClick={() => onSource(o.key)}
            className={cn('flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-all', source === o.key ? 'border-primary-500 bg-primary-50' : 'border-gray-200 hover:border-primary-300')}>
            <span className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2', source === o.key ? 'border-primary-600' : 'border-gray-300')}>
              {source === o.key && <span className="h-2 w-2 rounded-full bg-primary-600" />}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-900">{o.label}</span>
              <span className="mt-0.5 block text-xs text-gray-500">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
      {source === 'approved' && (
        <div className="space-y-3 rounded-xl border border-primary-100 bg-primary-50 p-4">
          {!isLoading && !ready.length ? (
            <p className="text-sm text-ink-700">You have no approved PPA waiting for a report. A proposal can be reported once LYDO approves it. A report you already sent is in <Link to="/submissions" className="font-semibold text-primary-700 underline">My PPAs</Link>.</p>
          ) : (
            <div>
              <label className="label" htmlFor="approved-ppa">Select Approved PPA</label>
              <select id="approved-ppa" className="input" value={chosen} onChange={e => setChosen(e.target.value)} disabled={isLoading}>
                <option value="">{isLoading ? 'Loading…' : 'Choose the activity you carried out'}</option>
                {ready.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </div>
          )}
          {pick && (
            <div className="rounded-lg bg-white p-3 text-sm">
              <Facts items={[['PPA title', pick.title], ['Category', pick.category_display], ['Barangay or organization', submitterName(pick)], ['Approved schedule', schedule(pick)]]} />
              <button type="button" className="btn-primary btn-sm mt-3" onClick={() => navigate(`/submissions/${pick.id}`)}>Continue to its accomplishment report</button>
            </div>
          )}
          {ready.length > 0 && <p className="text-xs text-ink-600">LYDO receives this under <strong>Accomplishment Review (Approved PPAs)</strong>, together with the approved proposal.</p>}
        </div>
      )}
      {source === 'none' && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Press <strong>Next</strong> to fill in the report. LYDO receives it under <strong>Activities Without Proposal</strong>, and it is not counted as an approved PPA.</p>}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function SubmissionWizardPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('edit') ? Number(searchParams.get('edit')) : null
  const wanted: 'policy' | 'ppa' = searchParams.get('type') === 'policy' ? 'policy' : 'ppa'

  const auth = useAuthStore()
  const youthType = (auth.user as any)?.youth_type ?? 'sk'
  const defaultSubmitterType: 'sk' | 'youth_org' = youthType === 'youth_org_leader' ? 'youth_org' : 'sk'

  const [step, setStep] = useState(0)
  const [submissionId, setSubmissionId] = useState<number | null>(editId)

  const wizardData = useRef<WizardData>({
    submission_type: wanted,
    submitter_type: defaultSubmitterType,
    title: '',
    policy_type: '',
    policy_date_passed: '',
    description: '',
    category: '',
    abyip_reference_code: '',
    expected_result: '',
    performance_indicator: '',
    objectives: '',
    period_of_implementation: '',
    estimated_budget: '',
    actual_disbursement: '',
    location: '',
    actual_start_date: '',
    actual_end_date: '',
    actual_activities: '',
    actual_beneficiaries: '',
    outcomes_narrative: '',
    male_participants: 0,
    female_participants: 0,
    lgbtq_participants: 0,
    prefer_not_say_participants: 0,
    file: null,
    thumbnail: null,
    supporting: [],
  })

  const [subType, setSubType] = useState<'policy' | 'ppa'>(wizardData.current.submission_type)
  const [ppaSource, setPpaSource] = useState<PpaSource>('')

  // ── Load existing draft when editing ─────────────────────────────────────

  const { data: existingSubmission, isLoading: loadingExisting } = useQuery<Submission>({
    queryKey: ['submission', editId],
    queryFn: () => submissionsApi.get(editId!),
    enabled: !!editId,
  })

  const detailsForm = useForm<DetailsFormValues>({
    defaultValues: {
      title: wizardData.current.title,
      policy_type: wizardData.current.policy_type,
      policy_date_passed: wizardData.current.policy_date_passed,
      description: wizardData.current.description,
      category: wizardData.current.category,
      abyip_reference_code: wizardData.current.abyip_reference_code,
      expected_result: wizardData.current.expected_result,
      performance_indicator: wizardData.current.performance_indicator,
      objectives: wizardData.current.objectives,
      period_of_implementation: wizardData.current.period_of_implementation,
      estimated_budget: wizardData.current.estimated_budget,
      actual_disbursement: wizardData.current.actual_disbursement,
      location: wizardData.current.location,
      actual_start_date: wizardData.current.actual_start_date,
      actual_end_date: wizardData.current.actual_end_date,
      actual_activities: wizardData.current.actual_activities,
      actual_beneficiaries: wizardData.current.actual_beneficiaries,
      outcomes_narrative: wizardData.current.outcomes_narrative,
    },
  })

  // Populate form once the existing submission loads
  useEffect(() => {
    if (!existingSubmission) return
    const s = existingSubmission as any

    wizardData.current.submission_type          = s.submission_type ?? 'ppa'
    wizardData.current.submitter_type           = s.submitter_type ?? defaultSubmitterType
    wizardData.current.title                    = s.title ?? ''
    wizardData.current.policy_type              = s.policy_type ?? ''
    wizardData.current.policy_date_passed       = s.policy_date_passed ?? ''
    wizardData.current.description              = s.description ?? ''
    wizardData.current.category                 = s.category ?? ''
    wizardData.current.abyip_reference_code     = s.abyip_reference_code ?? ''
    wizardData.current.expected_result          = s.expected_result ?? ''
    wizardData.current.performance_indicator    = s.performance_indicator ?? ''
    wizardData.current.objectives               = s.objectives ?? ''
    wizardData.current.period_of_implementation = s.period_of_implementation ?? ''
    wizardData.current.estimated_budget         = s.estimated_budget ?? ''
    wizardData.current.actual_disbursement      = s.actual_disbursement ?? ''
    wizardData.current.location = s.location ?? ''
    wizardData.current.actual_start_date = s.actual_start_date ?? ''
    wizardData.current.actual_end_date = s.actual_end_date ?? ''
    wizardData.current.actual_activities = s.actual_activities ?? ''
    wizardData.current.actual_beneficiaries = s.actual_beneficiaries ?? ''
    wizardData.current.outcomes_narrative = s.outcomes_narrative ?? ''
    wizardData.current.male_participants        = s.male_participants ?? 0
    wizardData.current.female_participants      = s.female_participants ?? 0
    wizardData.current.lgbtq_participants       = s.lgbtq_participants ?? 0
    wizardData.current.prefer_not_say_participants = s.prefer_not_say_participants ?? 0

    setSubType(wizardData.current.submission_type)
    setParticipantTotal(
      wizardData.current.male_participants +
      wizardData.current.female_participants +
      wizardData.current.lgbtq_participants +
      wizardData.current.prefer_not_say_participants
    )

    detailsForm.reset({
      title: wizardData.current.title,
      policy_type: wizardData.current.policy_type,
      policy_date_passed: wizardData.current.policy_date_passed,
      description: wizardData.current.description,
      category: wizardData.current.category,
      abyip_reference_code: wizardData.current.abyip_reference_code,
      expected_result: wizardData.current.expected_result,
      performance_indicator: wizardData.current.performance_indicator,
      objectives: wizardData.current.objectives,
      period_of_implementation: wizardData.current.period_of_implementation,
      estimated_budget: wizardData.current.estimated_budget,
      actual_disbursement: wizardData.current.actual_disbursement,
      location: wizardData.current.location,
      actual_start_date: wizardData.current.actual_start_date,
      actual_end_date: wizardData.current.actual_end_date,
      actual_activities: wizardData.current.actual_activities,
      actual_beneficiaries: wizardData.current.actual_beneficiaries,
      outcomes_narrative: wizardData.current.outcomes_narrative,
    })
  }, [existingSubmission])

  // ── File state for step 2 ─────────────────────────────────────────────────
  const [mainFile, setMainFile] = useState<File | null>(null)
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null)
  const [supportingFiles, setSupportingFiles] = useState<File[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])

  // Participant total — kept in state so changes in uncontrolled inputs re-render the display
  const [participantTotal, setParticipantTotal] = useState(
    wizardData.current.male_participants +
    wizardData.current.female_participants +
    wizardData.current.lgbtq_participants +
    wizardData.current.prefer_not_say_participants
  )

  // ── Navigation guard ──────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  // ── Helpers ───────────────────────────────────────────────────────────────

  function buildFormData(): FormData {
    const d = wizardData.current
    const fd = new FormData()
    fd.append('submission_type', d.submission_type)
    fd.append('submitter_type', d.submitter_type)
    fd.append('title', d.title)
    fd.append('description', d.description)
    fd.append('category', d.category)
    fd.append('policy_type', d.policy_type)
    if (d.policy_date_passed) fd.append('policy_date_passed', d.policy_date_passed)
    fd.append('abyip_reference_code', d.abyip_reference_code)
    fd.append('expected_result', d.expected_result)
    fd.append('performance_indicator', d.performance_indicator)
    fd.append('objectives', d.objectives)
    fd.append('period_of_implementation', d.period_of_implementation)
    if (d.estimated_budget) fd.append('estimated_budget', d.estimated_budget)
    if (d.actual_disbursement) fd.append('actual_disbursement', d.actual_disbursement)
    fd.append('male_participants', String(d.male_participants))
    fd.append('female_participants', String(d.female_participants))
    fd.append('lgbtq_participants', String(d.lgbtq_participants))
    fd.append('prefer_not_say_participants', String(d.prefer_not_say_participants))
    if (d.submission_type === 'ppa') {
      for (const k of ['location', 'actual_activities', 'actual_beneficiaries', 'outcomes_narrative'] as const) fd.append(k, d[k])
      for (const k of ['actual_start_date', 'actual_end_date'] as const) if (d[k]) fd.append(k, d[k])
    }
    if (mainFile) fd.append('file', mainFile)
    if (thumbnailFile) fd.append('thumbnail', thumbnailFile)
    return fd
  }

  async function uploadSupportingFiles(id: number) {
    for (const file of supportingFiles) {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('kind', 'supporting')
      fd.append('label', file.name)
      await submissionsApi.addAttachment(id, fd)
      setSupportingFiles(list => list.filter(f => f !== file))   // sent: a second try must not add it again
    }
    for (const item of evidence) {
      const fd = new FormData()
      fd.append('file', item.file)
      fd.append('kind', item.kind)
      fd.append('label', item.file.name.slice(0, 200))
      await submissionsApi.addAttachment(id, fd)
      setEvidence(list => list.filter(e => e !== item))
    }
  }

  // ── Mutations ─────────────────────────────────────────────────────────────

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      const fd = buildFormData()
      let sub: Submission
      if (submissionId) {
        sub = await submissionsApi.update(submissionId, fd)
      } else {
        sub = await submissionsApi.create(fd)
        setSubmissionId(sub.id)
      }
      if (supportingFiles.length || evidence.length) {
        await uploadSupportingFiles(sub.id)
      }
      return sub
    },
    onSuccess: (sub) => {
      qc.invalidateQueries({ queryKey: ['my-submissions'] })
      if (sub?.id) qc.invalidateQueries({ queryKey: ['submission', sub.id] })
      toast.success('Draft saved!', { position: 'top-center' })
      navigate(`/submissions?view=${wizardData.current.submission_type === 'policy' ? 'policy' : 'other'}`)
    },
    onError: err => toast.error(problem(err, 'Failed to save draft. Please try again.'), { position: 'top-center' }),
  })

  const submitForReviewMutation = useMutation({
    mutationFn: async () => {
      const fd = buildFormData()
      let id = submissionId
      if (id) {
        await submissionsApi.update(id, fd)
      } else {
        const created = await submissionsApi.create(fd)
        id = created.id
        setSubmissionId(id)
      }
      if (supportingFiles.length || evidence.length) {
        await uploadSupportingFiles(id!)
      }
      return submissionsApi.submitForReview(id!)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-submissions'] })
      if (submissionId) qc.invalidateQueries({ queryKey: ['submission', submissionId] })
      const policy = wizardData.current.submission_type === 'policy'
      toast.success(policy ? 'Policy report sent to LYDO.' : 'Accomplishment report sent to LYDO.', { position: 'top-center' })
      navigate(`/submissions?view=${policy ? 'policy' : 'other'}`)
    },
    onError: err => toast.error(problem(err, 'Failed to submit. Please try again.'), { position: 'top-center' }),
  })

  // ── Step navigation ───────────────────────────────────────────────────────

  // a new PPA report starts with that question; with an approved proposal the report is written on the proposal, not here
  const asksSource = subType === 'ppa' && !editId
  const mustChoose = asksSource && ppaSource === ''
  const reportsElsewhere = asksSource && ppaSource === 'approved'

  async function handleNext() {
    if (step === 0) {
      if (mustChoose) { toast.error('Choose whether the activity has an approved PPA proposal.', { position: 'top-center' }); return }
      setStep(s => s + 1)
      return
    }
    if (step === 1) {
      const valid = await detailsForm.trigger(
        subType === 'policy'
          ? ['title', 'policy_type', 'policy_date_passed', 'description']
          : ['title', 'category', 'objectives', 'actual_start_date', 'location', 'actual_activities', 'actual_beneficiaries', 'outcomes_narrative', 'actual_disbursement']
      )
      if (!valid) return
      if (subType === 'ppa' && participantTotal === 0) { toast.error('Enter the number of participants.', { position: 'top-center' }); return }
      const data = detailsForm.getValues()
      Object.assign(wizardData.current, data)
    }
    setStep(s => Math.min(s + 1, 2))
  }

  function handleBack() {
    setStep(s => Math.max(s - 1, 0))
  }

  async function handleSaveDraft() {
    if (step === 0) {
      if (mustChoose) { toast.error('Choose whether the activity has an approved PPA proposal.', { position: 'top-center' }); return }
      // Title is required by the backend — move the user to the details step first
      toast('Please fill in the details before saving as draft.', { position: 'top-center' })
      setStep(1)
      return
    }
    if (step === 1) {
      const data = detailsForm.getValues()
      if (!data.title.trim()) {
        toast.error('Please enter a title before saving')
        return
      }
      Object.assign(wizardData.current, data)
    }
    saveDraftMutation.mutate()
  }

  // ── Loading state when editing ────────────────────────────────────────────

  if (editId && loadingExisting) return <PageSpinner />

  const isBusy = saveDraftMutation.isPending || submitForReviewMutation.isPending
  const isEditing = !!editId

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="page-title">{isEditing ? (existingSubmission?.status === 'draft' ? 'Edit Draft' : 'Revise Report') : subType === 'policy' ? 'New Policy Report' : 'New Accomplishment Report'}</h1>
        <p className="page-subtitle">
          {isEditing
            ? (existingSubmission?.status === 'draft' ? 'Finish your draft and send it when ready' : 'Correct what LYDO asked for, then send it again')
            : subType === 'policy' ? 'Send a policy your SK or organization passed' : 'Report an activity that was already done'}
        </p>
      </div>

      {/* Step progress bar */}
      <div className="flex items-center gap-0">
        {STEPS.map((name, idx) => (
          <div key={name} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center">
              <div
                className={cn(
                  'w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold border-2 transition-all',
                  idx < step
                    ? 'bg-primary-600 border-primary-600 text-white'
                    : idx === step
                    ? 'bg-white border-primary-600 text-primary-600'
                    : 'bg-white border-gray-200 text-gray-400',
                )}
              >
                {idx < step ? <Check size={14} /> : idx + 1}
              </div>
              <span
                className={cn(
                  'text-[10px] mt-1 font-medium',
                  idx === step ? 'text-primary-700' : 'text-ink-400',
                )}
              >
                {name}
              </span>
            </div>
            {idx < STEPS.length - 1 && (
              <div
                className={cn('h-0.5 flex-1 mb-4 transition-all', idx < step ? 'bg-primary-600' : 'bg-gray-200')}
              />
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* ── Step indicator sidebar ─────────────────────────────── */}
        <div className="hidden lg:block w-48 flex-shrink-0">
          <div className="card p-4 space-y-1">
            {STEPS.map((name, idx) => (
              <div
                key={name}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-lg text-sm',
                  idx === step
                    ? 'bg-primary-50 text-primary-700 font-semibold'
                    : idx < step
                    ? 'text-ink-500'
                    : 'text-ink-300',
                )}
              >
                <div
                  className={cn(
                    'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0',
                    idx < step
                      ? 'bg-primary-600 text-white'
                      : idx === step
                      ? 'bg-primary-600 text-white'
                      : 'bg-gray-200 text-gray-400',
                  )}
                >
                  {idx < step ? <Check size={10} /> : idx + 1}
                </div>
                {name}
              </div>
            ))}
          </div>
        </div>

        {/* ── Form area ──────────────────────────────────────────── */}
        <div className="flex-1 min-w-0">
          <div className="card p-6 space-y-5">

            {/* STEP 0 — Type Selection */}
            {step === 0 && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-ink-800">Step 1: Submission Type</h2>
                <p className="text-sm text-ink-500">What are you submitting a report for?</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Policy card */}
                  <button
                    type="button"
                    onClick={() => { wizardData.current.submission_type = 'policy'; setSubType('policy') }}
                    className={`rounded-xl border-2 p-5 text-left transition-all ${
                      subType === 'policy'
                        ? 'border-primary-500 bg-primary-50'
                        : 'border-gray-200 hover:border-primary-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                        subType === 'policy' ? 'bg-primary-100 text-primary-600' : 'bg-gray-100 text-gray-500'
                      }`}>
                        <FileText size={18} />
                      </div>
                      <span className="font-semibold text-sm text-gray-900">Policy</span>
                      {subType === 'policy' && <CheckCircle size={16} className="ml-auto text-primary-500" />}
                    </div>
                    <p className="text-xs text-gray-500">Report a policy passed by your SK or Youth Organization.</p>
                  </button>

                  {/* PPA card */}
                  <button
                    type="button"
                    onClick={() => { wizardData.current.submission_type = 'ppa'; setSubType('ppa') }}
                    className={`rounded-xl border-2 p-5 text-left transition-all ${
                      subType === 'ppa'
                        ? 'border-primary-500 bg-primary-50'
                        : 'border-gray-200 hover:border-primary-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                        subType === 'ppa' ? 'bg-primary-100 text-primary-600' : 'bg-gray-100 text-gray-500'
                      }`}>
                        <ClipboardList size={18} />
                      </div>
                      <span className="font-semibold text-sm text-gray-900">PPA</span>
                      {subType === 'ppa' && <CheckCircle size={16} className="ml-auto text-primary-500" />}
                    </div>
                    <p className="text-xs text-gray-500">Report a Program, Project, or Activity conducted.</p>
                  </button>
                </div>
                {asksSource && <PpaSourcePicker source={ppaSource} onSource={setPpaSource} />}
              </div>
            )}

            {/* STEP 1 — Policy Details */}
            {step === 1 && subType === 'policy' && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-ink-800">Step 2: Policy Details</h2>

                <div>
                  <label className="label">Title *</label>
                  <input {...detailsForm.register('title', { required: 'Title is required' })} className="input" placeholder="e.g. SK Youth Development Policy 2026" maxLength={300} />
                  {detailsForm.formState.errors.title && <p className="error-msg">{detailsForm.formState.errors.title.message}</p>}
                </div>

                <div>
                  <label className="label">Type of Policy *</label>
                  <input {...detailsForm.register('policy_type', { required: 'Policy type is required' })} className="input" placeholder="e.g. Resolution, Ordinance, Executive Order" />
                  {detailsForm.formState.errors.policy_type && <p className="error-msg">{detailsForm.formState.errors.policy_type.message}</p>}
                </div>

                <div>
                  <label className="label">Date Passed *</label>
                  <input type="date" max={new Date().toLocaleDateString('en-CA')} {...detailsForm.register('policy_date_passed', { required: 'Date is required' })} className="input" />
                  {detailsForm.formState.errors.policy_date_passed && <p className="error-msg">{detailsForm.formState.errors.policy_date_passed.message}</p>}
                </div>

                <div>
                  <label className="label">Brief Description *</label>
                  <textarea {...detailsForm.register('description', { required: 'Description is required' })} className="input min-h-[100px]" placeholder="Summarize the policy and its objectives." />
                  {detailsForm.formState.errors.description && <p className="error-msg">{detailsForm.formState.errors.description.message}</p>}
                </div>

                <div>
                  <label className="label">Submitted by</label>
                  <div className="flex items-center gap-3 mt-1">
                    <div className="px-4 py-2 rounded-lg border-2 border-primary-600 bg-primary-50 text-primary-700 text-sm font-medium">
                      {defaultSubmitterType === 'sk' ? 'SK (Sangguniang Kabataan)' : 'Youth Organization'}
                    </div>
                    <span className="text-xs text-ink-400">Auto-detected from your account</span>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1 — an activity that was done without an approved proposal */}
            {step === 1 && subType === 'ppa' && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-ink-800">Step 2: Activity Details (without approved proposal)</h2>
                <p className="text-sm text-ink-500">Tell LYDO what was actually done. For an activity you have not done yet, send a PPA proposal instead.</p>

                <Group title="The activity" />
                <Field label="Title" required error={detailsForm.formState.errors.title?.message}>
                  <input {...detailsForm.register('title', { required: 'Title is required' })} className="input" placeholder="e.g. Barangay Relief Operation" maxLength={300} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Center of Participation" required error={detailsForm.formState.errors.category?.message}>
                    <select {...detailsForm.register('category', { required: 'Center of Participation is required' })} className="input">
                      <option value="">Select…</option>
                      {CATEGORY_CHOICES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </Field>
                  <Field label="ABYIP Reference Code" hint="Optional">
                    <input {...detailsForm.register('abyip_reference_code')} className="input" placeholder="e.g. ABYIP-2026-001" />
                  </Field>
                </div>
                <Field label="Objectives" required error={detailsForm.formState.errors.objectives?.message}>
                  <textarea {...detailsForm.register('objectives', { required: 'Objectives are required' })} className="input min-h-[80px]" placeholder="What was the activity meant to achieve?" />
                </Field>

                <Group title="When and where" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Date conducted" required error={detailsForm.formState.errors.actual_start_date?.message}>
                    <input type="date" max={new Date().toLocaleDateString('en-CA')} {...detailsForm.register('actual_start_date', { required: 'Date conducted is required' })} className="input" />
                  </Field>
                  <Field label="End date" hint="Only if it ran for more than one day">
                    <input type="date" max={new Date().toLocaleDateString('en-CA')} {...detailsForm.register('actual_end_date')} className="input" />
                  </Field>
                </div>
                <Field label="Venue" required error={detailsForm.formState.errors.location?.message}>
                  <input {...detailsForm.register('location', { required: 'Venue is required' })} className="input" maxLength={200} placeholder="Where was it held?" />
                </Field>

                <Group title="What was accomplished" />
                <Field label="Actual activities conducted" required error={detailsForm.formState.errors.actual_activities?.message}>
                  <textarea {...detailsForm.register('actual_activities', { required: 'This is required' })} className="input min-h-[90px]" placeholder="What took place?" />
                </Field>
                <Field label="Who benefited" required error={detailsForm.formState.errors.actual_beneficiaries?.message}>
                  <textarea {...detailsForm.register('actual_beneficiaries', { required: 'This is required' })} className="input min-h-[70px]" placeholder="e.g. 50 families of Purok 3" />
                </Field>
                <Field label="Results and accomplishments" required error={detailsForm.formState.errors.outcomes_narrative?.message}>
                  <textarea {...detailsForm.register('outcomes_narrative', { required: 'This is required' })} className="input min-h-[90px]" placeholder="What came out of it?" />
                </Field>
                <Field label="Performance indicator" hint="Optional: how success was measured">
                  <textarea {...detailsForm.register('performance_indicator')} className="input min-h-[60px]" />
                </Field>

                <Group title="Budget and participants" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Budget Allotted (₱)" hint="Optional if none was set">
                    <input type="number" min={0} step="0.01" {...detailsForm.register('estimated_budget')} className="input" placeholder="0.00" />
                  </Field>
                  <Field label="Actual Disbursement (₱)" required error={detailsForm.formState.errors.actual_disbursement?.message} hint="Enter 0 if nothing was spent">
                    <input type="number" min={0} step="0.01" {...detailsForm.register('actual_disbursement', { required: 'Enter the amount spent (0 if none)' })} className="input" placeholder="0.00" />
                  </Field>
                </div>

                <div>
                  <label className="label">Participants *</label>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-ink-500 mb-1 block">Male</label>
                      <input type="number" min={0} defaultValue={wizardData.current.male_participants}
                        onChange={e => {
                          wizardData.current.male_participants = Number(e.target.value) || 0
                          setParticipantTotal(wizardData.current.male_participants + wizardData.current.female_participants + wizardData.current.lgbtq_participants + wizardData.current.prefer_not_say_participants)
                        }}
                        className="input" placeholder="0" />
                    </div>
                    <div>
                      <label className="text-xs text-ink-500 mb-1 block">Female</label>
                      <input type="number" min={0} defaultValue={wizardData.current.female_participants}
                        onChange={e => {
                          wizardData.current.female_participants = Number(e.target.value) || 0
                          setParticipantTotal(wizardData.current.male_participants + wizardData.current.female_participants + wizardData.current.lgbtq_participants + wizardData.current.prefer_not_say_participants)
                        }}
                        className="input" placeholder="0" />
                    </div>
                    <div>
                      <label className="text-xs text-ink-500 mb-1 block">LGBT+</label>
                      <input type="number" min={0} defaultValue={wizardData.current.lgbtq_participants}
                        onChange={e => {
                          wizardData.current.lgbtq_participants = Number(e.target.value) || 0
                          setParticipantTotal(wizardData.current.male_participants + wizardData.current.female_participants + wizardData.current.lgbtq_participants + wizardData.current.prefer_not_say_participants)
                        }}
                        className="input" placeholder="0" />
                    </div>
                    <div>
                      <label className="text-xs text-ink-500 mb-1 block">Prefer not to say</label>
                      <input type="number" min={0} defaultValue={wizardData.current.prefer_not_say_participants}
                        onChange={e => {
                          wizardData.current.prefer_not_say_participants = Number(e.target.value) || 0
                          setParticipantTotal(wizardData.current.male_participants + wizardData.current.female_participants + wizardData.current.lgbtq_participants + wizardData.current.prefer_not_say_participants)
                        }}
                        className="input" placeholder="0" />
                    </div>
                  </div>
                  <p className="text-xs text-ink-400 mt-2">
                    Total: {countOf(participantTotal, 'participant')}
                  </p>
                </div>

                <div>
                  <label className="label">Submitted by</label>
                  <div className="flex items-center gap-3 mt-1">
                    <div className="px-4 py-2 rounded-lg border-2 border-primary-600 bg-primary-50 text-primary-700 text-sm font-medium">
                      {defaultSubmitterType === 'sk' ? 'SK (Sangguniang Kabataan)' : 'Youth Organization'}
                    </div>
                    <span className="text-xs text-ink-400">Auto-detected from your account</span>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2 — Review & Submit */}
            {step === 2 && (
              <>
                <h2 className="text-base font-semibold text-ink-800">Step 3: Review &amp; Submit</h2>
                <p className="text-sm text-ink-500">
                  Confirm your details below, then attach your accomplishment report and any supporting files.
                </p>

                <SubmitSummary
                  data={wizardData.current}
                  existingAttachments={existingSubmission?.attachments}
                />

                {/* Main report document */}
                <div>
                  <label className="label">
                    {subType === 'policy' ? 'Policy Document' : 'Monitoring Report'}
                    {!existingSubmission?.file && subType === 'policy' && <span className="text-red-500 ml-0.5">*</span>}
                    {subType === 'ppa' && <span className="ml-2 text-xs font-normal text-ink-400">attach this or at least one file below</span>}
                    {existingSubmission?.file && (
                      <span className="ml-2 text-xs text-ink-400 font-normal">
                        already uploaded — upload a new one to replace it
                      </span>
                    )}
                  </label>
                  {mainFile ? (
                    <div className="flex items-center gap-2 p-3 bg-primary-50 rounded-lg border border-primary-200">
                      <FileText size={16} className="text-primary-600 flex-shrink-0" />
                      <span className="text-sm text-primary-700 truncate flex-1">{mainFile.name}</span>
                      <button type="button" onClick={() => setMainFile(null)} className="text-ink-400 hover:text-ink-700">
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={e => setMainFile(e.target.files?.[0] ?? null)}
                      className="input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-sm file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100"
                    />
                  )}
                  <p className="text-xs text-ink-400 mt-1">PDF only (.pdf, max 10 MB)</p>
                </div>

                {/* Thumbnail / cover photo */}
                <div>
                  <label className="label">Cover Photo (optional)</label>
                  {thumbnailFile ? (
                    <div className="flex items-center gap-2 p-3 bg-paper-50 rounded-lg border border-paper-200">
                      <Paperclip size={16} className="text-ink-400 flex-shrink-0" />
                      <span className="text-sm text-ink-600 truncate flex-1">{thumbnailFile.name}</span>
                      <button type="button" onClick={() => setThumbnailFile(null)} className="text-ink-400 hover:text-ink-700">
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <input
                      type="file"
                      accept="image/*"
                      onChange={e => setThumbnailFile(e.target.files?.[0] ?? null)}
                      className="input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-sm file:bg-paper-50 file:text-ink-600 hover:file:bg-paper-100"
                    />
                  )}
                </div>

                {subType === 'ppa' && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    {EVIDENCE_KINDS.map(k => (
                      <div key={k.kind} className="rounded-xl border border-ink-100 p-3">
                        <label className="label" htmlFor={`ev-${k.kind}`}>{k.label}</label>
                        <input id={`ev-${k.kind}`} type="file" multiple accept={k.accept} className="w-full text-xs"
                          onChange={e => { const files = Array.from(e.target.files ?? []); setEvidence(list => [...list, ...files.map(file => ({ kind: k.kind, file }))]); e.target.value = '' }} />
                        <ul className="mt-2 space-y-1">
                          {evidence.filter(e => e.kind === k.kind).map((e, i) => (
                            <li key={`${e.file.name}-${i}`} className="flex items-center gap-1.5 text-xs text-ink-700">
                              <span className="min-w-0 flex-1 truncate">{e.file.name}</span>
                              <button type="button" aria-label={`Remove ${e.file.name}`} onClick={() => setEvidence(list => list.filter(x => x !== e))} className="text-ink-400 hover:text-red-600"><X size={12} /></button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}

                {/* Supporting documents */}
                <div className={subType === 'ppa' ? 'hidden' : ''}>
                  <label className="label">Supporting Documents (optional — photos, certificates, etc.)</label>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                    onChange={e => {
                      const f = e.target.files?.[0]
                      if (f) setSupportingFiles(prev => [...prev, f])
                      e.target.value = ''
                    }}
                    className="input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-sm file:bg-paper-50 file:text-ink-600 hover:file:bg-paper-100"
                  />
                  {supportingFiles.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {supportingFiles.map((f, idx) => (
                        <div key={idx} className="flex items-center gap-2 p-2 bg-paper-50 rounded-lg text-sm">
                          <FileText size={13} className="text-ink-400 flex-shrink-0" />
                          <span className="truncate flex-1 text-ink-600">{f.name}</span>
                          <button
                            type="button"
                            onClick={() => setSupportingFiles(prev => prev.filter((_, i) => i !== idx))}
                            className="text-ink-400 hover:text-red-500"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-xs text-ink-400 bg-paper-50 rounded-lg p-3">
                  You can save as draft now and add attachments later before submitting.
                </div>
              </>
            )}
          </div>

          {/* Navigation buttons */}
          <div className={cn('flex items-center justify-between mt-4', step === 0 && reportsElsewhere && 'hidden')}>
            <div className="flex items-center gap-2">
              {step > 0 && (
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={isBusy}
                  className="btn-secondary btn-sm flex items-center gap-1"
                >
                  <ChevronLeft size={15} /> Back
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={isBusy}
                className="btn-secondary btn-sm flex items-center gap-1"
              >
                <Save size={14} />
                {saveDraftMutation.isPending ? 'Saving…' : 'Save Draft'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              {step < 2 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={isBusy}
                  className="btn-primary btn-sm flex items-center gap-1"
                >
                  Next <ChevronRight size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!wizardData.current.title.trim()) {
                      toast.error('Title is required')
                      return
                    }
                    if (wizardData.current.submission_type === 'ppa' && !wizardData.current.category) {
                      toast.error('Category is required')
                      return
                    }
                    // a policy needs its document; an activity report needs at least one file of any of these kinds
                    const attached = mainFile || existingSubmission?.file
                    if (wizardData.current.submission_type === 'policy' && !attached) {
                      toast.error('Please attach the policy document before submitting')
                      return
                    }
                    if (!attached && !evidence.length && !supportingFiles.length && !existingSubmission?.attachments?.length) {
                      toast.error('Attach at least one file: monitoring report, photograph, attendance sheet or document')
                      return
                    }
                    submitForReviewMutation.mutate()
                  }}
                  disabled={isBusy}
                  className="btn-primary btn-sm flex items-center gap-1"
                >
                  <Send size={14} />
                  {submitForReviewMutation.isPending ? 'Submitting…' : 'Submit Report'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
