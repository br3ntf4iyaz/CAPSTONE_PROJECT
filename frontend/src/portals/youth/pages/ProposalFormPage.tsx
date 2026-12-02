import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Save, Send } from 'lucide-react'
import toast from 'react-hot-toast'
import { submissionsApi, type Submission } from '@/api/submissions'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { Files, PPA_CATEGORIES, problem } from '../../ppa/shared'

const EMPTY = {
  title: '', category: '', description: '', objectives: '', target_beneficiaries: '', expected_participants: '', start_date: '', end_date: '',
  location: '', estimated_budget: '', expected_result: '', responsible: '', abyip_reference_code: '', organization: '',
}
type Form = typeof EMPTY

const REQUIRED: [keyof Form, string][] = [
  ['title', 'PPA title'], ['category', 'Category'], ['description', 'Description'], ['objectives', 'Objectives'], ['target_beneficiaries', 'Target beneficiaries'],
  ['expected_participants', 'Expected number of participants'], ['start_date', 'Proposed implementation date'], ['location', 'Location or venue'],
  ['estimated_budget', 'Proposed budget'], ['expected_result', 'Expected outcomes'], ['responsible', 'Person or organization responsible'],
]

const Section = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <section className="card space-y-4 p-5 sm:p-6">
    <h2 className="flex items-center gap-2.5 text-base font-bold text-ink-900">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-600 text-xs text-white">{n}</span> {title}
    </h2>
    {children}
  </section>
)

/** Propose a PPA that is still to be done. Reporting one that was already done is a different form. */
export default function ProposalFormPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const editId = Number(params.get('edit')) || null
  const [form, setForm] = useState<Form>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({})
  const [busy, setBusy] = useState<'' | 'draft' | 'send'>('')

  const context = useQuery({ queryKey: ['ppa-context'], queryFn: submissionsApi.context })
  const existing = useQuery<Submission>({ queryKey: ['submission', editId], queryFn: () => submissionsApi.get(editId!), enabled: !!editId })

  useEffect(() => {
    const s = existing.data
    if (!s) return
    setForm(Object.fromEntries(Object.keys(EMPTY).map(k => [k, String((s as any)[k] ?? '')])) as Form)
  }, [existing.data?.id, existing.data?.updated_at])

  if (context.isLoading || (editId && existing.isLoading)) return <PageSpinner />
  if (context.isError || (editId && existing.isError)) return <QueryError onRetry={() => { context.refetch(); existing.refetch() }} />
  const me = context.data!
  const sub = existing.data
  const locked = !!sub && !['draft', 'revision_requested'].includes(sub.status)

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm(f => ({ ...f, [k]: e.target.value }))
    setErrors(x => ({ ...x, [k]: undefined }))
  }

  function check(forSending: boolean) {
    const next: Partial<Record<keyof Form, string>> = {}
    if (!form.title.trim()) next.title = 'PPA title is required.'
    if (forSending) for (const [k, label] of REQUIRED) if (!String(form[k]).trim()) next[k] = `${label} is required.`
    if (form.end_date && form.start_date && form.end_date < form.start_date) next.end_date = 'The end date is before the start date.'
    if (form.estimated_budget && Number(form.estimated_budget) < 0) next.estimated_budget = 'The budget cannot be negative.'
    if (form.expected_participants && !/^\d+$/.test(form.expected_participants)) next.expected_participants = 'Enter a whole number.'
    setErrors(next)
    const first = Object.values(next)[0]
    if (first) toast.error(first)
    return !first
  }

  async function save(send: boolean) {
    if (!check(send)) return
    setBusy(send ? 'send' : 'draft')
    let id = editId
    try {
      const fd = new FormData()
      fd.append('submission_type', 'proposal')
      for (const [k, v] of Object.entries(form)) {
        if (k === 'organization') { if (v) fd.append(k, v) }
        else if (['expected_participants', 'start_date', 'end_date', 'estimated_budget'].includes(k) && !v) { if (id) fd.append(k, '') }
        else fd.append(k, v)
      }
      const saved = id ? await submissionsApi.update(id, fd) : await submissionsApi.create(fd)
      id = saved.id
      if (send) await submissionsApi.submitForReview(id)
      toast.success(send ? 'Proposal sent to LYDO for review.' : 'Draft saved.')
      qc.invalidateQueries({ queryKey: ['my-submissions'] })
      qc.invalidateQueries({ queryKey: ['submission', id] })
      if (send || editId) navigate(`/submissions/${id}`)
      else setParams({ edit: String(id) }, { replace: true })   // stay, so supporting documents can be added
    } catch (err) {
      toast.error(problem(err))
      if (id && !editId) setParams({ edit: String(id) }, { replace: true })   // the draft exists: do not make a second one
    } finally {
      setBusy('')
    }
  }

  const field = (k: keyof Form, label: string, control: React.ReactNode, hint?: string, wide = false) => (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <label className="label" htmlFor={`f-${k}`}>{label}{REQUIRED.some(([r]) => r === k) && <span className="text-red-600"> *</span>}</label>
      {control}
      {errors[k] ? <p className="error-msg">{errors[k]}</p> : hint ? <p className="mt-1 text-xs text-ink-500">{hint}</p> : null}
    </div>
  )
  const input = (k: keyof Form, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input id={`f-${k}`} className="input" value={form[k]} onChange={set(k)} {...extra} />
  const area = (k: keyof Form, placeholder: string) => <textarea id={`f-${k}`} className="input min-h-[96px]" value={form[k]} onChange={set(k)} placeholder={placeholder} maxLength={5000} />

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/submissions" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={15} /> Back to my PPAs</Link>
      <header>
        <h1 className="page-title">{editId ? 'Edit PPA Proposal' : 'New PPA Proposal'}</h1>
        <p className="page-subtitle">Propose a program, project or activity you plan to do. LYDO reviews it before you carry it out.</p>
      </header>

      {sub?.status === 'revision_requested' && sub.revision_notes && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900"><strong>LYDO asked for a revision:</strong> {sub.revision_notes}</div>
      )}

      {!me.can_propose ? (
        <div className="card p-6 text-center">
          <p className="font-semibold text-ink-900">You cannot propose a PPA yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-600">{me.reason}</p>
          <Link to={me.verified ? '/profile' : '/verify-identity'} className="btn-primary mt-4">{me.verified ? 'Open My Space' : 'Verify ID'}</Link>
        </div>
      ) : locked ? (
        <div className="card p-6 text-center">
          <p className="font-semibold text-ink-900">This proposal can no longer be edited.</p>
          <Link to={`/submissions/${editId}`} className="btn-primary mt-4">View it</Link>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-primary-100 bg-primary-50 px-4 py-3 text-sm text-primary-900">
            Proposing for{' '}
            <strong>{me.submitter_type === 'sk' ? `the SK of Barangay ${me.barangay}` : me.organizations.find(o => String(o.id) === form.organization)?.name ?? me.organizations[0]?.name}</strong>
            <span className="text-primary-700"> (taken from your account)</span>
            {me.submitter_type === 'youth_org' && me.organizations.length > 1 && (
              <select aria-label="Organization" className="input mt-2" value={form.organization || String(me.organizations[0].id)} onChange={set('organization')}>
                {me.organizations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
          </div>

          <Section n={1} title="The activity">
            <div className="grid gap-4 sm:grid-cols-2">
              {field('title', 'PPA title', input('title', { maxLength: 300, placeholder: 'e.g. Barangay Reading Camp' }), undefined, true)}
              {field('category', 'PPA category', (
                <select id="f-category" className="input" value={form.category} onChange={set('category')}>
                  <option value="">Select…</option>
                  {PPA_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              ))}
              {field('abyip_reference_code', 'ABYIP reference code', input('abyip_reference_code', { maxLength: 100 }), 'Optional')}
              {field('description', 'Description', area('description', 'What will be done?'), undefined, true)}
              {field('objectives', 'Objectives', area('objectives', 'What should it achieve?'), undefined, true)}
              {field('target_beneficiaries', 'Target beneficiaries', input('target_beneficiaries', { placeholder: 'e.g. Out-of-school youth, 15–24' }))}
              {field('expected_participants', 'Expected number of participants', input('expected_participants', { type: 'number', min: 0, inputMode: 'numeric' }))}
            </div>
          </Section>

          <Section n={2} title="Schedule, place and budget">
            <div className="grid gap-4 sm:grid-cols-2">
              {field('start_date', 'Proposed implementation date', input('start_date', { type: 'date' }))}
              {field('end_date', 'Proposed end date', input('end_date', { type: 'date', min: form.start_date || undefined }), 'Optional, for activities of more than one day')}
              {field('location', 'Proposed location or venue', input('location', { maxLength: 200 }))}
              {field('estimated_budget', 'Proposed budget (₱)', input('estimated_budget', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal' }), 'Enter 0 if no budget is needed')}
              {field('responsible', 'Person or organization responsible', input('responsible', { maxLength: 200 }))}
              {field('expected_result', 'Expected outcomes', area('expected_result', 'What will be different afterwards?'), undefined, true)}
            </div>
          </Section>

          <Section n={3} title="Supporting documents">
            {sub ? (
              <Files sub={sub} kinds={['main_proposal', 'supporting']} onChange={() => existing.refetch()} empty="No documents yet (optional)."
                upload={[{ kind: 'supporting', label: 'Add document', accept: '.pdf,.doc,.docx,.jpg,.jpeg,.png' }]} />
            ) : (
              <p className="text-sm text-ink-600">Press <strong>Save as Draft</strong> first, then add documents here (PDF, Word or a picture, up to 10 MB each).</p>
            )}
          </Section>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {sub?.status !== 'revision_requested' && <button type="button" disabled={!!busy} onClick={() => save(false)} className="btn-secondary justify-center"><Save size={15} /> {busy === 'draft' ? 'Saving…' : 'Save as Draft'}</button>}
            {sub?.status === 'revision_requested' && <button type="button" disabled={!!busy} onClick={() => save(false)} className="btn-secondary justify-center"><Save size={15} /> {busy === 'draft' ? 'Saving…' : 'Save changes'}</button>}
            <button type="button" disabled={!!busy} onClick={() => save(true)} className="btn-primary justify-center"><Send size={15} /> {busy === 'send' ? 'Submitting…' : sub?.status === 'revision_requested' ? 'Resubmit for Review' : 'Submit for Review'}</button>
          </div>
        </>
      )}
    </div>
  )
}
