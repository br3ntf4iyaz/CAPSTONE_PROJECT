import { countOf } from '@/utils/plural'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ClipboardList, CheckCircle2, ChevronRight, ArrowLeft, Send,
  Star, Lock, Users, ArrowRight,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { QueryError } from '@/components/ui/QueryError'
import { EmptyState } from '@/components/ui/EmptyState'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import { formatDate, toArray } from '@/utils'
import { useAuthStore } from '@/store/authStore'

// ─── Types ────────────────────────────────────────────────────────────────────

interface SurveyQuestion {
  id: number
  question: string
  question_type: 'text' | 'rating' | 'scale' | 'multiple_choice' | 'yes_no' | 'number'
  choices: string[]
  order: number
}

interface Survey {
  id: number
  title: string
  description: string
  event: number | null
  is_active: boolean
  created_at: string
  response_count: number
  has_responded: boolean
  questions: SurveyQuestion[]
}

type Answers = Record<string, string | number>

// ─── Question input components ────────────────────────────────────────────────

function RatingInput({ value, onChange }: { value?: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          className={`transition-all ${(value ?? 0) >= n ? 'text-amber-400 scale-110' : 'text-gray-200 hover:text-amber-300'}`}
        >
          <Star size={44} fill={(value ?? 0) >= n ? 'currentColor' : 'none'} />
        </button>
      ))}
      {value ? <span className="ml-2 text-sm text-gray-500 font-medium">{value}/5</span> : null}
    </div>
  )
}

function ScaleInput({ value, onChange }: { value?: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex gap-2 flex-wrap">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`w-12 h-12 rounded-xl text-base font-semibold border-2 transition-all ${
              value === n
                ? 'bg-primary text-white border-primary scale-110 shadow-md'
                : 'border-gray-200 text-gray-600 hover:border-primary/50 hover:text-primary'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-gray-400 px-1">
        <span>Low</span>
        <span>High</span>
      </div>
    </div>
  )
}

function YesNoInput({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-3">
      {['yes', 'no'].map(opt => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={`flex-1 py-4 rounded-2xl text-base font-semibold border-2 transition-all capitalize ${
            value === opt
              ? opt === 'yes'
                ? 'bg-green-500 text-white border-green-500 shadow-md'
                : 'bg-red-400 text-white border-red-400 shadow-md'
              : 'border-gray-200 text-gray-600 hover:border-gray-300'
          }`}
        >
          {opt === 'yes' ? '👍 Yes' : '👎 No'}
        </button>
      ))}
    </div>
  )
}

function MultipleChoiceInput({
  choices,
  value,
  onChange,
  questionId,
}: {
  choices: string[]
  value?: string
  onChange: (v: string) => void
  questionId: number
}) {
  if (!choices?.length) return <TextInput value={value} onChange={onChange} />  // never leave a question without a way to answer
  return (
    <div className="flex flex-col gap-3">
      {choices.map(opt => (
        <label
          key={opt}
          className={`flex items-center gap-4 cursor-pointer px-5 py-4 rounded-2xl border-2 transition-all ${
            value === opt
              ? 'border-primary bg-primary/5 shadow-sm'
              : 'border-gray-100 hover:border-gray-300 bg-white'
          }`}
        >
          <input
            type="radio"
            name={`q_${questionId}`}
            value={opt}
            checked={value === opt}
            onChange={() => onChange(opt)}
            className="w-5 h-5 text-primary accent-primary"
          />
          <span className={`text-base ${value === opt ? 'text-primary font-semibold' : 'text-gray-700'}`}>{opt}</span>
        </label>
      ))}
    </div>
  )
}

function NumberInput({ value, onChange }: { value?: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number"
      min={0}
      value={value ?? ''}
      onChange={e => {
        const n = parseFloat(e.target.value)
        if (!isNaN(n)) onChange(n)
      }}
      placeholder="Enter a number…"
      className="input w-48 text-xl font-semibold text-center"
    />
  )
}

function TextInput({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <textarea
      rows={5}
      value={value ?? ''}
      onChange={e => onChange(e.target.value)}
      placeholder="Write your answer here…"
      className="input w-full resize-none text-base p-4"
    />
  )
}

// ─── Question renderer ────────────────────────────────────────────────────────

function QuestionInput({
  question,
  value,
  onChange,
}: {
  question: SurveyQuestion
  value: string | number | undefined
  onChange: (val: string | number) => void
}) {
  switch (question.question_type) {
    case 'rating':
      return <RatingInput value={value as number} onChange={onChange} />
    case 'scale':
      return <ScaleInput value={value as number} onChange={onChange} />
    case 'yes_no':
      return <YesNoInput value={value as string} onChange={onChange} />
    case 'multiple_choice':
      return (
        <MultipleChoiceInput
          choices={question.choices}
          value={value as string}
          onChange={onChange}
          questionId={question.id}
        />
      )
    case 'number':
      return <NumberInput value={value as number} onChange={onChange} />
    default:
      return <TextInput value={value as string} onChange={onChange} />
  }
}

// ─── Survey Form (sequential locked questions) ────────────────────────────────

function SurveyForm({ survey, onBack }: { survey: Survey; onBack: () => void }) {
  const qc = useQueryClient()
  const [answers, setAnswers] = useState<Answers>({})
  const [currentIdx, setCurrentIdx] = useState(0)
  const [submitted, setSubmitted] = useState(false)

  const questions = survey.questions
  const total = questions.length
  const currentQ = questions[currentIdx]
  const currentAnswer = currentQ ? answers[String(currentQ.id)] : undefined
  const hasAnswer = currentAnswer !== undefined && currentAnswer !== ''

  const submit = useMutation({
    mutationFn: () => apiClient.post(`/events/surveys/${survey.id}/submit/`, { answers }),
    onSuccess: () => {
      setSubmitted(true)
      qc.invalidateQueries({ queryKey: ['youth-surveys'] })
    },
    onError: (err: any) => {
      const raw: string =
        err?.response?.data?.non_field_errors?.[0] ??
        err?.response?.data?.detail ??
        'Failed to submit survey.'
      toast.error(/unique set/i.test(raw) ? 'You have already answered this survey.' : raw)
    },
  })

  if (submitted) {
    return (
      <div className="space-y-5 max-w-2xl mx-auto text-center">
        <div className="card p-10 flex flex-col items-center gap-4">
          <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center">
            <CheckCircle2 size={40} className="text-green-500" />
          </div>
          <h2 className="text-xl font-semibold text-gray-800">Thank you!</h2>
          <p className="text-gray-500 text-sm max-w-xs">
            Your response has been recorded. Your feedback helps improve youth services in Lucena City.
          </p>
          <button onClick={onBack} className="btn-primary mt-2">Back to Surveys</button>
        </div>
      </div>
    )
  }

  const progressPct = total > 0 ? Math.round((currentIdx / total) * 100) : 0

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      {/* Back */}
      <button onClick={onBack} className="btn-secondary px-4 py-2 text-sm">
        <ArrowLeft size={15} /> Back to Surveys
      </button>

      {/* Header card */}
      <div className="card p-6">
        <h2 className="text-2xl font-bold text-gray-900">{survey.title}</h2>
        {survey.description && <p className="text-base text-gray-500 mt-1.5">{survey.description}</p>}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-sm text-gray-500">
            <span>Question {currentIdx + 1} of {total}</span>
            <span>{progressPct}% complete</span>
          </div>
          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Current question */}
      {currentQ && (
        <div className="card p-6 sm:p-8 space-y-6">
          {/* Answered earlier questions (collapsed) */}
          {currentIdx > 0 && (
            <div className="flex items-center gap-2 text-sm text-green-600 font-medium">
              <CheckCircle2 size={15} />
              {currentIdx} question{currentIdx !== 1 ? 's' : ''} answered
            </div>
          )}

          <div className="flex items-start gap-4">
            <span className="w-10 h-10 rounded-full bg-primary text-white text-base font-bold flex items-center justify-center flex-shrink-0">
              {currentIdx + 1}
            </span>
            <p className="text-xl font-semibold text-gray-900 leading-snug pt-1">{currentQ.question}</p>
          </div>

          <div>
            <QuestionInput
              question={currentQ}
              value={currentAnswer}
              onChange={val => setAnswers(prev => ({ ...prev, [String(currentQ.id)]: val }))}
            />
          </div>
        </div>
      )}

      {/* Locked upcoming questions */}
      {questions.slice(currentIdx + 1, currentIdx + 3).map((q, offset) => (
        <div key={q.id} className="card p-4 opacity-50 pointer-events-none">
          <div className="flex items-center gap-3 text-gray-400">
            <Lock size={16} />
            <span className="text-base">Question {currentIdx + offset + 2}: {q.question.length > 60 ? q.question.slice(0, 60) + '…' : q.question}</span>
          </div>
        </div>
      ))}
      {questions.length > currentIdx + 3 && (
        <p className="text-xs text-gray-400 text-center">
          +{questions.length - currentIdx - 3} more question{questions.length - currentIdx - 3 !== 1 ? 's' : ''} to unlock
        </p>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => setCurrentIdx(i => Math.max(0, i - 1))}
          disabled={currentIdx === 0}
          className="btn-secondary px-5 py-3 text-base disabled:opacity-40"
        >
          <ArrowLeft size={16} /> Previous
        </button>

        {currentIdx < total - 1 ? (
          <button
            onClick={() => { if (hasAnswer) setCurrentIdx(i => i + 1) }}
            disabled={!hasAnswer}
            className="btn-primary px-6 py-3 text-base disabled:opacity-40 disabled:cursor-not-allowed"
            title={!hasAnswer ? 'Please answer this question first' : ''}
          >
            Next <ChevronRight size={16} />
          </button>
        ) : (
          <button
            onClick={() => submit.mutate()}
            disabled={!hasAnswer || submit.isPending}
            className="btn-primary px-6 py-3 text-base disabled:opacity-40 disabled:cursor-not-allowed"
            title={!hasAnswer ? 'Please answer this question first' : ''}
          >
            <Send size={16} />
            {submit.isPending ? 'Submitting…' : 'Submit Survey'}
          </button>
        )}
      </div>

      {!hasAnswer && (
        <p className="text-sm text-gray-400 text-center">
          Answer this question to {currentIdx < total - 1 ? 'continue' : 'submit'}.
        </p>
      )}
    </div>
  )
}

// ─── Survey card ──────────────────────────────────────────────────────────────

function SurveyCard({ survey, onSelect }: { survey: Survey; onSelect: () => void }) {
  if (survey.has_responded) {
    return (
      <div className="card p-5 opacity-80 cursor-default">
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
            <CheckCircle2 size={18} className="text-green-600" />
          </div>
          <span className="text-xs font-semibold bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
            Answered ✓
          </span>
        </div>
        <h3 className="font-semibold text-gray-700 mt-3 text-sm leading-snug">{survey.title}</h3>
        {survey.description && (
          <p className="text-xs text-gray-400 mt-1 line-clamp-2">{survey.description}</p>
        )}
        <div className="flex items-center gap-3 mt-3 text-xs text-gray-400">
          <span className="flex items-center gap-1"><Users size={11} />{countOf(survey.response_count, 'response')}</span>
          <span className="ml-auto">{formatDate(survey.created_at)}</span>
        </div>
      </div>
    )
  }

  return (
    <button
      onClick={onSelect}
      className="card p-5 text-left border-t-4 border-t-teal-400 hover:border-teal-300 hover:shadow-lg hover:-translate-y-0.5 transition-all group w-full"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="w-11 h-11 rounded-2xl bg-teal-50 ring-1 ring-teal-100 flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-110">
          <ClipboardList size={20} className="text-teal-600" />
        </div>
        <ChevronRight size={16} className="text-gray-400 group-hover:text-teal-600 transition-colors mt-1 flex-shrink-0" />
      </div>
      <h3 className="font-semibold text-gray-800 mt-3 text-sm leading-snug">{survey.title}</h3>
      {survey.description && (
        <p className="text-xs text-gray-500 mt-1 line-clamp-2">{survey.description}</p>
      )}
      <div className="flex items-center gap-2 mt-3 text-xs text-gray-400 flex-wrap">
        <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-700">{countOf(survey.questions.length, 'question')}</span>
        <span className="flex items-center gap-1"><Users size={11} />{countOf(survey.response_count, 'response')}</span>
        <span className="ml-auto">{formatDate(survey.created_at)}</span>
      </div>
      <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-teal-700 transition-all group-hover:gap-2">
        Take the survey <ArrowRight size={12} />
      </span>
    </button>
  )
}

// ─── Main page ─────────────────────────────────────────────────────────────────

export default function YouthSurveysPage() {
  const [selected, setSelected] = useState<Survey | null>(null)
  const { isAuthenticated } = useAuthStore()

  const { data: surveys = [], isLoading, isError, refetch } = useQuery<Survey[]>({
    queryKey: ['youth-surveys'],
    queryFn: () => apiClient.get('/events/surveys/').then(r => toArray<Survey>(r.data)),
    enabled: isAuthenticated,
  })

  if (isLoading) return <ListSkeleton />
  if (isError) return <QueryError onRetry={() => refetch()} />

  if (selected) return <SurveyForm survey={selected} onBack={() => setSelected(null)} />

  const pending = surveys.filter(s => !s.has_responded)
  const answered = surveys.filter(s => s.has_responded)

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Participate" title="Surveys & Feedback" description="Share your opinions to help improve youth programs in Lucena City." icon={ClipboardList}>
        {isAuthenticated && surveys.length > 0 && (
          <>
            <HeroPill><ClipboardList size={15} className="text-accent-300" /> {pending.length} awaiting your response</HeroPill>
            <HeroPill><CheckCircle2 size={15} className="text-emerald-300" /> {answered.length} answered</HeroPill>
          </>
        )}
      </PageHero>

      {!isAuthenticated && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-sm">
          <Lock size={16} className="flex-shrink-0" />
          <span>
            Please{' '}
            <Link to="/login" className="font-semibold underline hover:text-blue-900">
              log in
            </Link>{' '}
            to access surveys.
          </span>
        </div>
      )}

      {!isAuthenticated ? null : surveys.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No surveys available"
          description="Check back later for new surveys and feedback forms."
        />
      ) : (
        <>
          {/* Pending surveys */}
          {pending.length > 0 && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-teal-800">
                <span className="h-2 w-2 rounded-full bg-teal-500" /> Awaiting Your Response
                <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-700">{pending.length}</span>
              </h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {pending.map(s => (
                  <SurveyCard key={s.id} survey={s} onSelect={() => setSelected(s)} />
                ))}
              </div>
            </div>
          )}

          {/* Answered surveys */}
          {answered.length > 0 && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-gray-500">
                <span className="h-2 w-2 rounded-full bg-gray-300" /> Already Answered
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-500">{answered.length}</span>
              </h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {answered.map(s => (
                  <SurveyCard key={s.id} survey={s} onSelect={() => {}} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
