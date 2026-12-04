import { useState } from 'react'
import { Link } from 'react-router-dom'
import apiClient from '@/api/client'
import { ChartCard, ChartEmpty, GradientBars } from '@/components/charts'
import { cn, formatDate } from '@/utils'
import { countOf } from '@/utils/plural'

interface Figures { male: number; female: number; lgbtq: number; prefer_not_say: number; total: number; waiting: number; activities: number }
interface Activity { id: number | null; title: string; held_on: string; by: string; category: string; participants: number; accepted: boolean }
export interface MonthlyParticipants {
  year: number
  years: number[]
  months: (Figures & { month: number; label: string; rows: Activity[] })[]
  totals: Figures
  top_category: string
}

export const monthlyQuery = (year: number) => ({
  queryKey: ['participants-monthly', year],
  queryFn: () => apiClient.get<MonthlyParticipants>('/programs/submissions/participants-monthly/', { params: { year } }).then(r => r.data),
})

// the number asked for comes first, so a phone shows it without scrolling
const COLUMNS: [keyof Figures, string][] = [['total', 'Participants'], ['male', 'Male'], ['female', 'Female'], ['lgbtq', 'LGBTQ+'], ['prefer_not_say', 'Not said'], ['activities', 'Activities']]

/** January to December of one year: how many took part each month, and in which activities. */
export default function ParticipantsByMonth({ data, year, onYear }: { data: MonthlyParticipants | undefined; year: number; onYear: (year: number) => void }) {
  const [open, setOpen] = useState<number | null>(null)
  const month = data?.months.find(m => m.month === open)

  return (
    <ChartCard title="Participants by Month" note="Counted in the month the activity was held, from accomplishment reports and LYDO programs"
      total={data ? countOf(data.totals.total, 'participant') : undefined}>
      <label className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink-700">
        Year
        <select aria-label="Year of the monthly participants" className="input w-auto" value={year} onChange={e => { onYear(+e.target.value); setOpen(null) }}>
          {(data?.years ?? [year]).map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>

      {!data ? <p className="text-sm text-ink-500">Loading…</p> : (
        <div className="space-y-4">
          {data.totals.total === 0
            ? <ChartEmpty title={`No participants recorded in ${data.year}`} note="Numbers appear here once activities with participants are reported." />
            : <GradientBars data={data.months.map(m => ({ name: m.label.slice(0, 3), value: m.total, color: '#0038a8' }))} />}

          <div className="table-wrap">
            <table className="no-stack">   {/* twelve months read best as one grid; a phone scrolls it sideways */}
              <thead>
                <tr><th>Month</th>{COLUMNS.map(([key, label]) => <th key={key} className="text-right">{label}</th>)}</tr>
              </thead>
              <tbody>
                {data.months.map(m => (
                  <tr key={m.month} className={cn(open === m.month && 'bg-primary-50')}>
                    <td className="font-semibold">
                      {m.activities > 0
                        ? <button type="button" aria-expanded={open === m.month} onClick={() => setOpen(open === m.month ? null : m.month)} className="font-semibold text-primary-700 underline underline-offset-2">{m.label}</button>
                        : m.label}
                    </td>
                    {COLUMNS.map(([key]) => <td key={key} className={cn('text-right tabular-nums', key === 'total' && 'font-bold')}>{m[key].toLocaleString()}</td>)}
                  </tr>
                ))}
                <tr className="bg-ink-50 font-bold">
                  <td>Total {data.year}</td>
                  {COLUMNS.map(([key]) => <td key={key} className="text-right tabular-nums">{data.totals[key].toLocaleString()}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          {data.totals.waiting > 0 && <p className="text-xs text-amber-700">Includes {countOf(data.totals.waiting, 'participant')} from reports still waiting for LYDO.</p>}

          {month && (
            <section aria-label={`Activities of ${month.label}`} className="rounded-2xl border border-primary-100 p-4">
              <h4 className="mb-2 text-sm font-bold text-ink-900">{month.label} {data.year}: {countOf(month.total, 'participant')} in {countOf(month.activities, 'activity', 'activities')}</h4>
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
        </div>
      )}
    </ChartCard>
  )
}
