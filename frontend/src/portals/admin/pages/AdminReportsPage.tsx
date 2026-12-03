import { plural } from '@/utils/plural'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart2, BarChart3 as HeroIcon, Building2, Download, FileText, Layers, MapPin, Printer, Tag, Users } from 'lucide-react'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDate } from '@/utils'

interface Tally { label: string; count: number }

interface Item {
  id: number
  title: string
  type: 'proposal' | 'ppa' | 'policy'
  kind: string
  accepted: boolean
  submitter: string
  submitter_type: string
  barangay: string
  category: string
  reported_on: string
  participants: number
  spent: number
}

interface Report {
  period_label: string
  filters: { barangay: string; category: string; category_label: string }
  summary: {
    total: number; activity_reports: number; policy_reports: number; accepted: number; waiting: number
    participants: number; male_participants: number; female_participants: number; lgbtq_participants: number; prefer_not_say_participants: number
    budget: number; spent: number; barangays_reached: number
  }
  by_category: Tally[]
  by_barangay: Tally[]
  by_submitter_type: Tally[]
  items: Item[]
  narrative: string
  options: { categories: { value: string; label: string }[]; barangays: string[] }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CURRENT_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: 5 }, (_, i) => CURRENT_YEAR - i)
const peso = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const state = (i: Item) => (i.accepted ? 'Accepted' : 'Waiting for LYDO')

/** The report as a spreadsheet. A cell that a spreadsheet would run as a formula is kept as plain text. */
function downloadCsv(r: Report) {
  const s = r.summary
  const rows: (string | number)[][] = [
    ['Report Period', r.period_label],
    ...(r.filters.barangay ? [['Barangay', r.filters.barangay]] : []),
    ...(r.filters.category_label ? [['Category', r.filters.category_label]] : []),
    [],
    ['Summary'],
    ['Reports received', s.total], ['Accomplishment reports', s.activity_reports], ['Policy reports', s.policy_reports],
    ['Accepted by LYDO', s.accepted], ['Waiting for LYDO', s.waiting], ['Barangays reached', s.barangays_reached],
    ['Participants', s.participants], ['Male', s.male_participants], ['Female', s.female_participants], ['LGBTQ+', s.lgbtq_participants], ['Prefer not to say', s.prefer_not_say_participants],
    ['Budget allotted', s.budget], ['Actual spending', s.spent],
    [],
    ['Date reported', 'Title', 'Type', 'Submitted by', 'Barangay', 'Category', 'Participants', 'Actual spending', 'Status'],
    ...r.items.map(i => [i.reported_on, i.title, i.kind, i.submitter, i.barangay, i.category, i.participants, i.spent, state(i)]),
  ]
  const cell = (v: string | number) => {
    const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
    return `"${text.replace(/"/g, '""')}"`
  }
  const blob = new Blob(['﻿' + rows.map(row => row.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `lydo-report-${r.period_label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

function Stat({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: string }) {
  return (
    <div className="card p-4 text-center">
      <p className={cn('break-words text-3xl font-bold', tone ?? 'text-gray-800')}>{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>}
    </div>
  )
}

function Breakdown({ title, icon: Icon, rows }: { title: string; icon: React.ElementType; rows: Tally[] }) {
  if (rows.length === 0) return null
  const max = Math.max(...rows.map(r => r.count))
  return (
    <div className="card space-y-3 p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700"><Icon size={14} className="text-primary" /> {title}</h3>
      <div className="space-y-2">
        {rows.map(r => (
          <div key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
            <span className="truncate text-gray-700" title={r.label}>{r.label}</span>
            <div className="h-3 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.round((r.count / max) * 100)}%` }} /></div>
            <span className="text-right font-medium tabular-nums text-gray-600">{r.count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** A summary of what SK councils and youth organizations sent from "PPAs & Reports". */
export default function AdminReportsPage() {
  const now = new Date()
  const [period, setPeriod] = useState<'monthly' | 'quarterly' | 'annual'>('monthly')
  const [year, setYear] = useState(CURRENT_YEAR)
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [quarter, setQuarter] = useState(Math.ceil((now.getMonth() + 1) / 3))
  const [barangay, setBarangay] = useState('')
  const [category, setCategory] = useState('')

  const params: Record<string, string | number> = { period, year }
  if (period === 'monthly') params.month = month
  if (period === 'quarterly') params.quarter = quarter
  if (barangay) params.barangay = barangay
  if (category) params.category = category

  const query = useQuery<Report>({
    queryKey: ['admin-report', params],
    queryFn: () => apiClient.get('/programs/submissions/report/', { params }).then(r => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
  const report = query.data
  const s = report?.summary
  const stale = query.isPlaceholderData

  return (
    <div className="space-y-5 print:space-y-4">
      <AdminHero eyebrow="Insights" title="Reports" description="What SK councils and youth organizations reported in PPAs & Reports, by month, quarter or year." icon={HeroIcon}
        actions={report ? (
          <>
            <button type="button" onClick={() => downloadCsv(report)} disabled={stale} className="btn-on-dark btn-sm print:hidden"><Download size={14} /> Download CSV</button>
            <button type="button" onClick={() => window.print()} disabled={stale} className="btn-accent btn-sm print:hidden"><Printer size={14} /> Print / Save PDF</button>
          </>
        ) : undefined} />

      <div className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 print:hidden">
        <div>
          <label className="label" htmlFor="rep-period">Report period</label>
          <select id="rep-period" className="input" value={period} onChange={e => setPeriod(e.target.value as typeof period)}>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="annual">Annual</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="rep-year">Year</label>
          <select id="rep-year" className="input" value={year} onChange={e => setYear(+e.target.value)}>
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {period === 'monthly' && (
          <div>
            <label className="label" htmlFor="rep-month">Month</label>
            <select id="rep-month" className="input" value={month} onChange={e => setMonth(+e.target.value)}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
        )}
        {period === 'quarterly' && (
          <div>
            <label className="label" htmlFor="rep-quarter">Quarter</label>
            <select id="rep-quarter" className="input" value={quarter} onChange={e => setQuarter(+e.target.value)}>
              <option value={1}>Q1 (Jan–Mar)</option>
              <option value={2}>Q2 (Apr–Jun)</option>
              <option value={3}>Q3 (Jul–Sep)</option>
              <option value={4}>Q4 (Oct–Dec)</option>
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="rep-barangay">Barangay</label>
          <select id="rep-barangay" className="input" value={barangay} onChange={e => setBarangay(e.target.value)}>
            <option value="">All barangays</option>
            {report?.options.barangays.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="rep-category">Category</label>
          <select id="rep-category" className="input" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {report?.options.categories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
      </div>

      {query.isLoading ? <PageSpinner />
        : query.isError || !report || !s ? <QueryError onRetry={() => query.refetch()} />
        : (
          <div className={cn('space-y-5 transition-opacity print:space-y-4', stale && 'opacity-50')} aria-busy={stale}>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold text-gray-800">{report.period_label}</h2>
              {report.filters.barangay && <span className="chip-primary flex items-center gap-1 text-xs"><MapPin size={10} /> {report.filters.barangay}</span>}
              {report.filters.category_label && <span className="chip-primary flex items-center gap-1 text-xs"><Tag size={10} /> {report.filters.category_label}</span>}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <Stat label={plural(s.activity_reports, 'Accomplishment report')} value={s.activity_reports} tone="text-primary-700" />
              <Stat label={plural(s.policy_reports, 'Policy report')} value={s.policy_reports} tone="text-purple-600" />
              <Stat label="Accepted by LYDO" value={s.accepted} tone="text-emerald-600" />
              <Stat label="Waiting for LYDO" value={s.waiting} tone={s.waiting ? 'text-amber-600' : undefined} />
              <Stat label={plural(s.participants, 'Participant')} value={s.participants.toLocaleString()} tone="text-blue-600"
                sub={s.participants ? `${s.male_participants}M · ${s.female_participants}F · ${s.lgbtq_participants} LGBTQ+ · ${s.prefer_not_say_participants} not said` : undefined} />
              <Stat label={plural(s.barangays_reached, 'Barangay reached', 'Barangays reached')} value={s.barangays_reached} />
            </div>

            {(s.spent > 0 || s.budget > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="card p-4"><p className="text-xs text-gray-500">Budget allotted</p><p className="text-xl font-bold text-gray-800">{peso(s.budget)}</p></div>
                <div className="card p-4"><p className="text-xs text-gray-500">Actual spending reported</p><p className="text-xl font-bold text-gray-800">{peso(s.spent)}</p></div>
              </div>
            )}

            <div className="card border-l-4 border-primary/40 p-5">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-700"><FileText size={16} className="text-primary" /> Summary</h3>
              <p className="text-sm leading-relaxed text-gray-700">{report.narrative}</p>
            </div>

            {s.total === 0 ? (
              <div className="card p-10 text-center">
                <BarChart2 size={40} className="mx-auto mb-3 text-gray-300" />
                <p className="text-sm text-gray-500">No reports for this period.</p>
                <p className="mt-1 text-xs text-gray-400">Choose another period or clear the filters. Reports arrive from PPAs &amp; Reports in the youth portal.</p>
              </div>
            ) : (
              <>
                <div className="grid gap-5 lg:grid-cols-3">
                  <Breakdown title="By category" icon={Layers} rows={report.by_category} />
                  <Breakdown title="By barangay (top 10)" icon={Building2} rows={report.by_barangay} />
                  <Breakdown title="By submitter" icon={Users} rows={report.by_submitter_type} />
                </div>

                <div className="card overflow-hidden">
                  <h3 className="border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-700">Reports in this period ({report.items.length})</h3>
                  <ul className="divide-y divide-gray-100">
                    {report.items.map(i => (
                      <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 print:break-inside-avoid">
                        <div className="min-w-0 flex-1 basis-60">
                          <Link to={`/admin/projects?review=${i.id}`} className="break-words text-sm font-semibold text-primary-700 hover:underline">{i.title}</Link>
                          <p className="mt-0.5 text-xs text-gray-500">{i.kind} · {i.submitter}{i.category && ` · ${i.category}`}</p>
                          <p className="text-xs text-gray-400">
                            Reported {formatDate(i.reported_on)}
                            {i.type !== 'policy' && ` · ${i.participants.toLocaleString()} participant${i.participants === 1 ? '' : 's'} · spent ${peso(i.spent)}`}
                          </p>
                        </div>
                        <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold', i.accepted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800')}>{state(i)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        )}
    </div>
  )
}
