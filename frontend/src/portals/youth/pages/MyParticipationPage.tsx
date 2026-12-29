import { countOf } from '@/utils/plural'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Award, BookOpen, CalendarDays, ListChecks, MessageSquare, Star } from 'lucide-react'
import apiClient from '@/api/client'
import { fetchMyParticipation } from '@/api/participation'
import { EmptyState } from '@/components/ui/EmptyState'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import Pager from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { formatDate } from '@/utils'

/** The signed-in person's own participation: every activity that gave them credits. */
export default function MyParticipationPage() {
  const [page, setPage] = useState(1)
  const [year, setYear] = useState<number | undefined>(undefined)
  const mine = useQuery({ queryKey: ['my-participation', page, year], queryFn: () => fetchMyParticipation(page, year), placeholderData: keepPreviousData })
  const openCertificate = async () => {
    const r = await apiClient.get('/compliance/records/certificate/', { params: { year: mine.data?.year }, responseType: 'blob' })
    window.open(URL.createObjectURL(r.data), '_blank')
  }

  if (mine.isLoading) return <ListSkeleton />
  if (mine.isError || !mine.data) return <QueryError onRetry={() => mine.refetch()} />
  const d = mine.data
  const rate = d.automatic_credits

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Participate" title="Activity Credits" description={`Your credits for ${d.year}. They start again every January, and your history stays.`} icon={ListChecks}>
        <HeroPill><Star size={15} className="text-accent-300" /> {countOf(d.total_credits, 'Credit')} in {d.year}</HeroPill>
        <HeroPill><ListChecks size={15} className="text-accent-300" /> {d.count.toLocaleString()} Recorded</HeroPill>
      </PageHero>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-sm font-semibold text-ink-700">Year{' '}
          <select className="input ml-1 inline-block w-28" value={d.year} onChange={e => { setYear(Number(e.target.value)); setPage(1) }}>
            {d.years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        {d.certificate_ready
          ? <button type="button" onClick={() => openCertificate().catch(() => undefined)} className="btn-primary btn-sm"><Award size={14} /> Certificate of Participation {d.year}</button>
          : <p className="text-xs text-ink-500">Earn {d.certificate_at} credits in a year to get a Certificate of Participation. You have {d.total_credits} for {d.year}.</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { to: '/calendar', icon: CalendarDays, title: 'Join events', text: `Register, then show your digital ID at the door: +${rate.event_attendance} credits.` },
          { to: '/learn', icon: BookOpen, title: 'Finish a course', text: `Complete every lesson in Learn: +${rate.course_completion} credits.` },
          { to: '/participate', icon: MessageSquare, title: 'Vote and answer surveys', text: `Vote in a poll: +${rate.poll_vote}. Answer a survey: +${rate.survey_response}.` },
        ].map(({ to, icon: Icon, title, text }) => (
          <Link key={to} to={to} className="card flex items-center gap-3 p-4 transition-colors hover:border-primary-300 hover:bg-primary-50">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700"><Icon size={19} /></span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-ink-900">{title}</span>
              <span className="block text-xs text-ink-500">{text}</span>
            </span>
          </Link>
        ))}
      </div>
      <p className="text-xs text-ink-500">LYDO may also add credits for council meetings, volunteer work and projects.</p>

      {d.by_type.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Credits by activity">
          {d.by_type.map(t => (
            <li key={t.record_type} className="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs text-ink-600">
              <span className="font-semibold text-ink-900">{t.label}</span> · {countOf(t.credits, 'credit')}
            </li>
          ))}
        </ul>
      )}

      {d.count === 0 ? (
        <EmptyState icon={ListChecks} title="No activities yet" description="Your credits for this year appear here after you are scanned in at an event, finish a course, vote in a poll or answer a survey" className="py-12" />
      ) : (
        <div className="card overflow-hidden">
          <ul className="zebra-list divide-y divide-ink-100">
            {d.results.map(r => (
              <li key={r.id} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-ink-900">{r.description || r.record_type_display}</p>
                  <p className="mt-1 text-xs text-ink-500">
                    {r.record_type_display} · added {formatDate(r.recorded_at)} · {r.recorded_by ? 'by LYDO' : 'automatically'}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-accent-100 px-3 py-1 text-xs font-bold text-ink-900">+{r.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Pager page={page} count={d.count} onChange={setPage} disabled={mine.isPlaceholderData} />
    </div>
  )
}
