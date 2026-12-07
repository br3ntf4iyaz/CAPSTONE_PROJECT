import { useState } from 'react'
import { Link } from 'react-router-dom'
import apiClient from '@/api/client'
import { ChartCard, ChartEmpty, GradientBars } from '@/components/charts'
import { cn, formatDate } from '@/utils'
import { countOf, plural } from '@/utils/plural'

interface Figures { male: number; female: number; lgbtq: number; prefer_not_say: number; total: number; waiting: number; activities: number }
interface Activity { id: number | null; title: string; held_on: string; by: string; category: string; participants: number; accepted: boolean }
export interface MonthlyParticipants {
  year: number
  years: number[]
  months: (Figures & { month: number; label: string; rows: Activity[] })[]
  totals: Figures
  top_category: string
  activity_options: { key: string; title: string }[]
  attendance: { participations: number; unique: number; months: { month: number; label: string; participations: number; unique: number }[] }
}

export interface MonthlyFilters { participant: string; activity: string; account: string }
export const NO_FILTERS: MonthlyFilters = { participant: '', activity: '', account: '' }

export const monthlyQuery = (year: number, filters: MonthlyFilters = NO_FILTERS) => ({
  queryKey: ['participants-monthly', year, filters],
  queryFn: () => apiClient.get<MonthlyParticipants>('/programs/submissions/participants-monthly/', {
    params: { year, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) },
  }).then(r => r.data),
})

// the number asked for comes first, so a phone shows it without scrolling
const COLUMNS: [keyof Figures, string][] = [['total', 'Participations'], ['male', 'Male'], ['female', 'Female'], ['lgbtq', 'LGBTQ+'], ['prefer_not_say', 'Not said'], ['activities', 'Activities']]

/** January to December of one year: how many took part each month, and in which activities. */
export default function ParticipantsByMonth({ data, year, onYear, filters, onFilters }: {
  data: MonthlyParticipants | undefined; year: number; onYear: (year: number) => void
  filters: MonthlyFilters; onFilters: (filters: MonthlyFilters) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const month = data?.months.find(m => m.month === open)

  return (
    <ChartCard title="Participants by Month" note="Total participations: counted in the month the activity was held, from accomplishment reports and LYDO programs. One person who joins two activities is counted twice."
      total={data ? countOf(data.totals.total, 'participation') : undefined}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-semibold text-ink-700">
          Year
          <select aria-label="Year of the monthly participants" className="input mt-1 w-full" value={year} onChange={e => { onYear(+e.target.value); onFilters({ ...filters, activity: '' }); setOpen(null) }}>
            {(data?.years ?? [year]).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-ink-700">
          Program or activity
          <select aria-label="Program or activity" className="input mt-1 w-full" value={filters.activity} onChange={e => onFilters({ ...filters, activity: e.target.value })}>
            <option value="">All programs and activities</option>
            {data?.activity_options.map(o => <option key={o.key} value={o.key}>{o.title}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-ink-700">
          Participant category
          <select aria-label="Participant category" className="input mt-1 w-full" value={filters.participant} onChange={e => onFilters({ ...filters, participant: e.target.value })}>
            <option value="">Everyone</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="lgbtq">LGBTQ+</option>
            <option value="prefer_not_say">Prefer not to say</option>
          </select>
        </label>
      </div>

      {!data ? <p className="text-sm text-ink-500">Loading…</p> : (
        <div className="space-y-4">
          {data.totals.total === 0
            ? <ChartEmpty title={`No participants recorded in ${data.year}`} note="Numbers appear here once activities with participants are reported." />
            : <GradientBars data={data.months.map(m => ({ name: m.label.slice(0, 3), value: m.total, color: '#0038a8' }))} />}

          <div className="table-wrap">
            {/* twelve months read best as one grid; a phone scrolls it sideways */}
            <table className="no-stack">
              <thead>
                <tr><th>Month</th>{COLUMNS.map(([key, label]) => <th key={key} className="text-center">{label}</th>)}</tr>
              </thead>
              <tbody>
                {data.months.map(m => (
                  <tr key={m.month} className={cn(open === m.month && 'bg-primary-50')}>
                    <td className="font-semibold">
                      {m.activities > 0
                        ? <button type="button" aria-expanded={open === m.month} onClick={() => setOpen(open === m.month ? null : m.month)} className="font-semibold text-primary-700 underline underline-offset-2">{m.label}</button>
                        : m.label}
                    </td>
                    {COLUMNS.map(([key]) => <td key={key} className={cn('text-center tabular-nums', key === 'total' && 'font-bold')}>{m[key].toLocaleString()}</td>)}
                  </tr>
                ))}
                <tr className="bg-ink-50 font-bold">
                  <td>Total {data.year}</td>
                  {COLUMNS.map(([key]) => <td key={key} className="text-center tabular-nums">{data.totals[key].toLocaleString()}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          {data.totals.waiting > 0 && <p className="text-xs text-amber-700">Includes {countOf(data.totals.waiting, 'participant')} from reports still waiting for LYDO.</p>}

          {month && (
            <section aria-label={`Activities of ${month.label}`} className="rounded-2xl border border-primary-100 p-4">
              <h4 className="mb-2 text-sm font-bold text-ink-900">{month.label} {data.year}: {countOf(month.total, 'participation')} in {countOf(month.activities, 'activity', 'activities')}</h4>
              <ul className="divide-y divide-ink-100">
                {month.rows.map((r, i) => (
                  <li key={r.id ?? `own-${i}`} className="flex flex-wrap items-start justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1 basis-56">
                      {r.id
                        ? <Link to={`/admin/projects?review=${r.id}`} className="break-words text-sm font-semibold text-primary-700 hover:underline">{r.title}</Link>
                        : <p className="break-words text-sm font-semibold text-ink-900">{r.title}</p>}
                      <p className="text-xs text-ink-500">{formatDate(r.held_on)}{r.by && ` · ${r.by}`}{r.category && ` · ${r.category}`}{!r.accepted && ' · waiting for LYDO'}</p>
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-ink-900">{countOf(r.participants, 'participant')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="Event attendance with accounts" className="rounded-2xl border border-ink-100 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <h4 className="text-sm font-bold text-ink-900">Unique participants: event check-ins in {data.year}</h4>
                <p className="text-xs text-ink-500">Only check-ins belong to an account, so only here can one person be told apart from many visits. The reports above give numbers without names.</p>
              </div>
              <label className="block text-xs font-semibold text-ink-700">
                Account type
                <select aria-label="Account type of the check-ins" className="input mt-1 w-56" value={filters.account} onChange={e => onFilters({ ...filters, account: e.target.value })}>
                  <option value="">All accounts</option>
                  <option value="general_youth">General youth</option>
                  <option value="sk">SK officials</option>
                  <option value="youth_org_leader">Youth organization leaders</option>
                </select>
              </label>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-md">
              <div className="rounded-xl bg-primary-50 px-4 py-3"><p className="text-2xl font-extrabold text-primary-800">{data.attendance.unique.toLocaleString()}</p><p className="text-xs font-semibold text-ink-600">{plural(data.attendance.unique, 'Unique participant')}</p></div>
              <div className="rounded-xl bg-ink-50 px-4 py-3"><p className="text-2xl font-extrabold text-ink-900">{data.attendance.participations.toLocaleString()}</p><p className="text-xs font-semibold text-ink-600">{plural(data.attendance.participations, 'Total participation')}</p></div>
            </div>
            {data.attendance.participations > 0 && (
              <div className="mt-3 table-wrap">
                <table className="no-stack">
                  <thead><tr><th>Month</th><th className="text-center">Unique participants</th><th className="text-center">Total participations</th></tr></thead>
                  <tbody>
                    {data.attendance.months.map(m => <tr key={m.month}><td>{m.label}</td><td className="text-center tabular-nums">{m.unique}</td><td className="text-center tabular-nums">{m.participations}</td></tr>)}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </ChartCard>
  )
}
