import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, BarChart3, ClipboardList, Plus, Vote } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageSpinner } from '@/components/ui/Spinner'
import { confirmDeletion } from '@/components/ui/ConfirmDialog'
import { toArray } from '@/utils'
import { PollCard, PollDialog, type Poll } from '@/portals/admin/pages/AdminPollsPage'
import { AnalyticsPanel, CreateSurveyModal, type Survey } from '@/portals/admin/pages/AdminSurveysPage'
import { useMyChecklist } from '../components/RequirementSubmit'

/** The SK representative asks the youth of their own barangay: polls and surveys, made here and read here. */
export default function SKPollsPage() {
  const qc = useQueryClient()
  const mine = useMyChecklist()
  const barangay = mine.data?.barangay.name
  const isRep = !!mine.data?.representative?.representative?.is_me
  const [newPoll, setNewPoll] = useState(false)
  const [newSurvey, setNewSurvey] = useState(false)
  const [results, setResults] = useState<number | null>(null)

  const polls = useQuery({ queryKey: ['admin-polls', 1], enabled: isRep, queryFn: () => apiClient.get('/events/polls/', { params: { mine: 1 } }).then(r => toArray<Poll>(r.data)) })
  const surveys = useQuery({ queryKey: ['sk-own-surveys'], enabled: isRep, queryFn: () => apiClient.get('/events/surveys/', { params: { mine: 1 } }).then(r => toArray<Survey>(r.data)) })
  const setActive = useMutation({
    mutationFn: ({ id, is_active }: { id: number; is_active: boolean }) => apiClient.patch(`/events/surveys/${id}/`, { is_active }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sk-own-surveys'] }); toast.success('Saved.') },
    onError: () => toast.error('Could not change the survey.'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/events/surveys/${id}/`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sk-own-surveys'] }); toast.success('Survey deleted.') },
    onError: () => toast.error('Could not delete the survey.'),
  })

  if (mine.isLoading) return <PageSpinner />
  if (!isRep) {
    return (
      <div className="mx-auto max-w-xl space-y-3 py-12 text-center">
        <p className="font-display text-lg font-bold text-ink-900">Polls and surveys of your barangay</p>
        <p className="text-sm text-ink-600">Only the SK representative of the barangay makes them. You can ask LYDO to make you the representative in SK Compliance.</p>
        <Link to="/sk-compliance" className="btn-primary btn-sm inline-flex">Open SK Compliance</Link>
      </div>
    )
  }
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      <Link to="/sk-compliance" className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"><ArrowLeft size={15} /> SK Compliance</Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-900">Polls and surveys</h1>
          <p className="text-sm text-ink-600">Only the youth of {barangay} see these. LYDO sees them too.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-primary btn-sm" onClick={() => setNewPoll(true)}><Plus size={14} /> New poll</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setNewSurvey(true)}><Plus size={14} /> New survey</button>
        </div>
      </header>

      <section className="space-y-3">
        <h2 className="font-display font-bold text-ink-900">Your polls</h2>
        {polls.isLoading ? <PageSpinner /> : !(polls.data ?? []).length
          ? <EmptyState icon={Vote} title="No polls yet" description="Ask the youth of your barangay one question" className="py-8" />
          : <div className="grid gap-3 lg:grid-cols-2">{(polls.data ?? []).map(p => <PollCard key={p.id} poll={p} />)}</div>}
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-bold text-ink-900">Your surveys</h2>
        {surveys.isLoading ? <PageSpinner /> : !(surveys.data ?? []).length
          ? <EmptyState icon={ClipboardList} title="No surveys yet" description="Ask several questions at once" className="py-8" />
          : (surveys.data ?? []).map(s => {
            const ended = !!s.ends_at && new Date(s.ends_at).getTime() <= Date.now()
            const open = s.is_active && !ended
            return (
              <article key={s.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink-900">{s.title}</p>
                    <p className="text-xs text-ink-500">{s.questions.length} questions · {s.response_count} answers · {open ? 'Open' : ended ? 'Ended' : 'Closed'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setResults(results === s.id ? null : s.id)}><BarChart3 size={13} /> Results</button>
                    <button type="button" className="btn-secondary btn-sm" disabled={setActive.isPending} onClick={() => setActive.mutate({ id: s.id, is_active: !s.is_active })}>{s.is_active ? 'Close' : 'Reopen'}</button>
                    <button type="button" className="btn-ghost btn-sm text-red-700" onClick={async () => { if (await confirmDeletion({ what: 'survey', name: s.title, note: s.response_count ? `Its ${s.response_count} answers will be removed too.` : '' })) remove.mutate(s.id) }}>Delete</button>
                  </div>
                </div>
                {results === s.id && <div className="mt-3"><AnalyticsPanel surveyId={s.id} onClose={() => setResults(null)} /></div>}
              </article>
            )
          })}
      </section>
      {newPoll && <PollDialog lockedBarangay={barangay} onClose={() => setNewPoll(false)} onSaved={() => { setNewPoll(false); qc.invalidateQueries({ queryKey: ['admin-polls'] }) }} />}
      {newSurvey && <CreateSurveyModal lockedBarangay={barangay} onClose={() => setNewSurvey(false)} />}
    </div>
  )
}
