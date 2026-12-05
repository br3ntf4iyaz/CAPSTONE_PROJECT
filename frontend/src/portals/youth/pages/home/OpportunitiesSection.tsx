import { useQuery } from '@tanstack/react-query'
import apiClient from '@/api/client'
import { toArray } from '@/utils'
import OpportunityCards, { isDeadlinePassed } from '../../components/OpportunityCards'

export function OpportunitiesSection() {
  // the same numbers as on the Opportunities page; a list that cannot be read simply shows no number
  const list = <T,>(url: string) => () => apiClient.get(url).then(r => toArray<T>(r.data)).catch(() => [] as T[])
  const { data: jobs = [] } = useQuery({ queryKey: ['home-opp-jobs'], queryFn: list<{ deadline_status: string }>('/jobs/?page_size=6') })
  const { data: schools = [] } = useQuery({ queryKey: ['home-opp-schools'], queryFn: list<{ id: number }>('/schools/') })
  const { data: scholarships = [] } = useQuery({ queryKey: ['home-opp-scholarships'], queryFn: list<{ deadline: string }>('/scholarships/') })
  const openJobs = jobs.filter(j => j.deadline_status !== 'closed').length
  const openScholarships = scholarships.filter(x => !isDeadlinePassed(x.deadline)).length

  // ── Opportunities Finder (public, no login needed) ────────────
  return (
    <section id="opportunities" className="mx-2 rounded-[2rem] bg-primary-50/70 py-20 sm:mx-4 sm:rounded-[3rem] sm:py-24 px-2 sm:px-2 lg:px-4">
      <div className="max-w-[76rem] mx-auto">
        <header className="mb-10">
          <p className="eyebrow mb-3">Opportunities Finder</p>
          <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-ink-900 tracking-tighter2 max-w-2xl">
            Jobs, scholarships, and schools — all in one place.
          </h2>
          <p className="text-ink-600 mt-3 max-w-xl">
            Discover what's open to Lucena youth right now. Anyone can browse the school list; sign in to see jobs and scholarships.
          </p>
        </header>
        <OpportunityCards jobs={openJobs} scholarships={openScholarships} schools={schools.length} />
      </div>
    </section>
  )
}
