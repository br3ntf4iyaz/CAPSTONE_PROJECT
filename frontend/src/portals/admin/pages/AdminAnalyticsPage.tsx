import { countOf, plural } from '@/utils/plural'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Users, User, UserRound, Activity } from 'lucide-react'
import { AnalyticsHero, Reveal, StatTile } from '@/portals/admin/components/analytics/Stage'
import apiClient from '@/api/client'
import { adminOverviewQuery } from '@/api/adminOverview'
import OrganizationKinds from '@/portals/admin/components/OrganizationKinds'
import { SKAnalytics } from '@/portals/admin/pages/AdminSKCompliancePage'
import ParticipantsByMonth, { monthlyQuery, NO_FILTERS } from '@/portals/admin/components/ParticipantsByMonth'
import { PageSpinner } from '@/components/ui/Spinner'
import { ChartCard, ChartEmpty, Donut, GradientBars, GroupedBars, RankedBars } from '@/components/charts'
import { toArray } from '@/utils'

const ACRONYMS = new Set(['lydo', 'nyc', 'sk', 'yorp', 'ngo'])
/** school_based -> "School Based", lydo -> "LYDO" */
function pretty(v: string): string {
  return v.split('_').map(w => (ACRONYMS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')
}

interface Org { id: number; classification: string; registration_category: string }
interface Program { id: number; category: string; male_participants?: number; female_participants?: number; start_date?: string }
interface YouthTypeSummary { [key: string]: number }
interface GenderRow { id: number; title: string; male: number; female: number; reported_on: string }

const CLASSIFICATION_COLORS: Record<string, string> = {
  'school_based': '#0038a8',
  'community_based': '#10b981',
  'faith_based': '#fcd116',
}

const REG_COLORS = ['#0038a8', '#10b981', '#fcd116']

const PROGRAM_CATEGORIES = [
  'social_inclusion', 'health', 'active_citizenship', 'peace_building',
  'education', 'environment', 'governance', 'agriculture', 'global_mobility', 'economic',
]

function groupCount<T>(arr: T[], key: keyof T): Record<string, number> {
  return arr.reduce((acc, item) => {
    const k = String(item[key] ?? 'unknown')
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, {} as Record<string, number>)
}

export default function AdminAnalyticsPage() {
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [year, setYear] = useState(new Date().getFullYear())
  const [filters, setFilters] = useState(NO_FILTERS)
  const monthly = useQuery({ ...monthlyQuery(year, filters), placeholderData: keepPreviousData, refetchInterval: 30_000 })

  const orgsQ = useQuery<Org[]>({
    queryKey: ['analytics-orgs'],
    queryFn: () => apiClient.get('/youth-orgs/').then(r => toArray<Org>(r.data)),
  })
  const programsQ = useQuery(adminOverviewQuery)   // every program, not one page of the list
  const usersQ = useQuery<YouthTypeSummary>({
    queryKey: ['analytics-youth-summary'],
    queryFn: () => apiClient.get('/auth/admin/users/youth-type-counts/').then(r => r.data),
  })
  // the latest ACCEPTED accomplishment reports, chosen by the server (a report that waits, was sent back or rejected is never used)
  const genderQ = useQuery<{ available: number; rows: GenderRow[] }>({
    queryKey: ['analytics-gender', dateFrom, dateTo],
    queryFn: () => apiClient.get('/programs/submissions/gender-recent/', { params: { date_from: dateFrom || undefined, date_to: dateTo || undefined } }).then(r => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })

  const isLoading = orgsQ.isLoading || programsQ.isLoading || usersQ.isLoading
  if (isLoading) return <PageSpinner />

  const orgs = orgsQ.data ?? []
  const allPrograms = programsQ.data?.programs.rows ?? []
  const youthSummary = usersQ.data ?? {}

  // Date filter programs
  const programs = allPrograms.filter(p => {
    if (dateFrom && p.start_date && p.start_date < dateFrom) return false
    if (dateTo && p.start_date && p.start_date > dateTo) return false
    return true
  })

  // 1. Orgs by classification
  const orgsByClass = groupCount(orgs, 'classification')
  const orgClassData = Object.entries(orgsByClass).map(([name, value]) => ({
    name: pretty(name), value, color: CLASSIFICATION_COLORS[name] ?? '#6b7280'
  }))

  // 2. Orgs by registration category
  const orgsByReg = groupCount(orgs, 'registration_category')
  const orgRegData = Object.entries(orgsByReg).map(([name, value], i) => ({
    name: pretty(name), value, color: REG_COLORS[i % REG_COLORS.length]
  }))

  // 3. Programs by category
  const programsByCat = PROGRAM_CATEGORIES.map(cat => ({
    name: pretty(cat),
    count: programs.filter(p => p.category === cat || p.second_category === cat).length,
  }))

  // 4. Gender breakdown of the latest accepted accomplishment reports
  const genderData = (genderQ.data?.rows ?? []).map(r => ({
    name: r.title.length > 20 ? r.title.slice(0, 18) + '…' : r.title,
    Male: r.male,
    Female: r.female,
  }))

  // 5. Users by youth type (youth portal members only)
  const YOUTH_TYPE_LABELS: Record<string, string> = {
    general_youth: 'General Youth',
    sk: 'SK',
    youth_org_leader: 'Youth Leaders',
  }
  const YOUTH_TYPE_COLORS = ['#0038a8', '#fcd116', '#10b981']
  const userRoleData = Object.entries(YOUTH_TYPE_LABELS).map(([key, label], i) => ({
    name: key === 'youth_org_leader' ? plural(youthSummary[key] ?? 0, 'Youth Leader') : label,
    value: youthSummary[key] ?? 0,
    color: YOUTH_TYPE_COLORS[i],
  })).filter(d => d.value > 0)

  // Summary numbers of the year chosen under "Participants by Month"
  const figures = monthly.data?.totals
  const totalParticipants = figures?.total ?? 0
  const percent = (n: number) => (totalParticipants > 0 ? Math.round((n / totalParticipants) * 100) : null)
  const share = (n: number) => (totalParticipants > 0 ? `${percent(n)}%` : '—')
  const months = monthly.data?.months ?? []
  const inYear = `In ${monthly.data?.year ?? year}`

  return (
    <div className="analytics-stage space-y-6">
      <AnalyticsHero year={monthly.data?.year ?? year} total={totalParticipants} live={monthly.isFetching}
        months={months.map(m => ({ label: m.label, value: m.total }))}>
        {/* Date range filter */}
        <label className="flex items-center gap-2 text-sm font-semibold text-primary-50">
          From
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="rounded-lg border border-white/25 bg-white px-2.5 py-1.5 text-xs text-ink-900" />
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold text-primary-50">
          To
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="rounded-lg border border-white/25 bg-white px-2.5 py-1.5 text-xs text-ink-900" />
        </label>
        {(dateFrom || dateTo) && (
          <button type="button" onClick={() => { setDateFrom(''); setDateTo('') }} className="text-sm font-semibold text-accent-300 underline underline-offset-2">Clear dates</button>
        )}
      </AnalyticsHero>

      {/* Summary numbers */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label={plural(totalParticipants, 'Total Participation')} value={totalParticipants} icon={Users} tone="blue" hint={inYear} spark={months.map(m => m.total)} />
        <StatTile label="Male Share of Participation" value={share(figures?.male ?? 0)} percent={percent(figures?.male ?? 0)} icon={User} tone="sky" hint={inYear} spark={months.map(m => m.male)} delay={90} />
        <StatTile label="Female Share of Participation" value={share(figures?.female ?? 0)} percent={percent(figures?.female ?? 0)} icon={UserRound} tone="rose" hint={inYear} spark={months.map(m => m.female)} delay={180} />
        <StatTile label="Most Active Category" value={monthly.data?.top_category || '—'} icon={Activity} tone="gold" hint={inYear} delay={270} />
      </div>

      <Reveal><ParticipantsByMonth data={monthly.data} year={year} onYear={setYear} filters={filters} onFilters={setFilters} /></Reveal>

      {/* Organizations */}
      <Reveal>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard title="Organizations by Classification" note="School-based, community-based and faith-based. Every record, including applications still waiting for LYDO" total={countOf(orgs.length, 'organization')}>
            <GradientBars data={orgClassData} />
          </ChartCard>
          <ChartCard title="Organizations by Registration Status" note="Registered locally with LYDO, with NYC, or not yet registered" total={countOf(orgs.length, 'organization')}>
            <Donut data={orgRegData} centerLabel={plural(orgRegData.reduce((n, d) => n + d.value, 0), 'Organization')} />
          </ChartCard>
        </div>
      </Reveal>

      <Reveal><OrganizationKinds /></Reveal>

      <Reveal><SKAnalytics /></Reveal>

      {/* Programs and participants */}
      <Reveal>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard title="Programs by Category" note="The ten centers of participation. A program with two categories is counted in both." total={countOf(programs.length, 'program')}>
            <RankedBars data={programsByCat.map(c => ({ name: c.name, value: c.count }))} />
          </ChartCard>
          <ChartCard title="Male and Female Participants per Accomplishment Report" note={`Male and female participants per report. Only reports accepted by LYDO are used: the latest ${genderData.length}${genderQ.data && genderQ.data.available > genderData.length ? ` of ${genderQ.data.available}` : ''}.`}>
            {genderData.length === 0
              ? <ChartEmpty note="Numbers appear here once LYDO accepts an accomplishment report that gives its male and female participants." />
              : <GroupedBars data={genderData} series={[{ key: 'Male', color: '#0038a8' }, { key: 'Female', color: '#f472b6' }]} />}
          </ChartCard>
        </div>
      </Reveal>

      {/* Users */}
      <Reveal className="max-w-2xl">
        <ChartCard title="Youth Accounts by Type" note="Members of the youth portal" total={countOf(userRoleData.reduce((n, d) => n + d.value, 0), 'user')}>
          <Donut data={userRoleData} centerLabel={plural(userRoleData.reduce((n, d) => n + d.value, 0), 'User')} />
        </ChartCard>
      </Reveal>
    </div>
  )
}
