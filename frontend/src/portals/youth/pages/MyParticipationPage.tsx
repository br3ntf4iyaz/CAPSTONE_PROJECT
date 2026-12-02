import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BookOpen, CalendarDays, ListChecks, Star } from 'lucide-react'
import { fetchMyParticipation } from '@/api/participation'
import { EmptyState } from '@/components/ui/EmptyState'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import Pager from '@/components/ui/Pager'
import { QueryError } from '@/components/ui/QueryError'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { formatDate } from '@/utils'

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

/** The signed-in person's own participation: every activity that gave them credits. */
export default function MyParticipationPage() {
  const [page, setPage] = useState(1)
  const mine = useQuery({ queryKey: ['my-participation', page], queryFn: () => fetchMyParticipation(page), placeholderData: keepPreviousData })

  if (mine.isLoading) return <ListSkeleton />
  if (mine.isError || !mine.data) return <QueryError onRetry={() => mine.refetch()} />
  const d = mine.data
  const rate = d.automatic_credits

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Participate" title="My Participation" description="The youth activities you took part in, and the credits you earned." icon={ListChecks}>
        <HeroPill><Star size={15} className="text-accent-300" /> {plural(d.total_credits, 'credit')}</HeroPill>
        <HeroPill><ListChecks size={15} className="text-accent-300" /> {d.count.toLocaleString()} recorded</HeroPill>
      </PageHero>

      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { to: '/calendar', icon: CalendarDays, title: 'Join events', text: `Register, then check in on the day: +${rate.event_attendance} credits.` },
          { to: '/learn', icon: BookOpen, title: 'Finish a course', text: `Complete every lesson in Learn: +${rate.course_completion} credits.` },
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
              <span className="font-semibold text-ink-900">{t.label}</span> · {plural(t.credits, 'credit')}
            </li>
          ))}
        </ul>
      )}

      {d.count === 0 ? (
        <EmptyState icon={ListChecks} title="No activities yet" description="Your first credits appear here after you check in to an event or finish a course." className="py-12" />
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-ink-100">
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
