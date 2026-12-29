import { countOf, plural } from '@/utils/plural'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart2, BarChart3 as HeroIcon, Building2, Calendar, Download, FileText, Info, Landmark, Layers, MapPin, Printer, Tag, Users } from 'lucide-react'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { QueryError } from '@/components/ui/QueryError'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn, formatDate } from '@/utils'

interface Tally { label: string; count: number }
interface Counts { received: number; accepted: number; waiting: number; revision: number }

interface Item {
  id: number
  title: string
  type: 'proposal' | 'ppa' | 'policy'
  kind: string
  state: 'accepted' | 'waiting' | 'revision'
  status_label: string
  accepted: boolean
  submitter: string
  submitter_type: string
  barangay: string
  category: string
  reported_on: string
  activity_on: string
  accepted_on: string
  participants: number
  spent: number
}

interface Report {
  period_label: string
  period: string
  filters: { barangay: string; category: string; category_label: string }
  summary: {
    total: number; activity_reports: number; policy_reports: number; accepted: number; waiting: number; revision: number
    accomplishments: Counts; policies: Counts
    participants: number; male_participants: number; female_participants: number; lgbtq_participants: number; prefer_not_say_participants: number
    unspecified_participants: number; participants_waiting: number
    budget: number; spent: number; barangays_reached: number
  }
  ppa: {
    total_proposals: number; pending_reviews: number; approved: number; ongoing: number; pending_accomplishments: number; completed: number
    revision_requests: number; rejected: number; cancelled: number
  }
  plan_vs_actual: { verified: number; expected_participants: number; actual_participants: number; proposed_budget: number; actual_spent: number }
  by_category: Tally[]
  by_barangay: Tally[]
  by_submitter_type: Tally[]
  by_organization: Tally[]
  by_month: Tally[]
  items: Item[]
  narrative: string
  options: { categories: { value: string; label: string }[]; barangays: string[] }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CURRENT_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: 5 }, (_, i) => CURRENT_YEAR - i)
const peso = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const STATE_TONE = { accepted: 'bg-emerald-100 text-emerald-700', waiting: 'bg-amber-100 text-amber-800', revision: 'bg-orange-100 text-orange-800' }

/** The records shown on the page (period, barangay and category already applied by the server), as a spreadsheet. A cell a spreadsheet would run as a formula is kept as plain text. */
function downloadCsv(r: Report) {
  const s = r.summary
  const rows: (string | number)[][] = [
    ['LYDO Report'], ['Report Period', r.period_label],
    ['Barangay', r.filters.barangay || 'All barangays'], ['Category', r.filters.category_label || 'All categories'],
    ['Generated', new Date().toLocaleString('en-PH')],
    [],
    ['PPA proposals sent in this period'],
    ['Total PPA proposals', r.ppa.total_proposals], ['Pending proposal review', r.ppa.pending_reviews], ['Approved PPAs', r.ppa.approved],
    ['Ongoing PPAs', r.ppa.ongoing], ['Completed PPAs (verified)', r.ppa.completed], ['Revision requests', r.ppa.revision_requests], ['Rejected', r.ppa.rejected], ['Cancelled', r.ppa.cancelled],
    [],
    ['Reports that reached LYDO in this period', 'Received', 'Accepted', 'Waiting', 'Revision requested'],
    ['Accomplishment reports', s.accomplishments.received, s.accomplishments.accepted, s.accomplishments.waiting, s.accomplishments.revision],
    ['Policy reports', s.policies.received, s.policies.accepted, s.policies.waiting, s.policies.revision],
    [],
    ['Reach (accepted accomplishment reports only)'],
    ['Participants', s.participants], ['Male', s.male_participants], ['Female', s.female_participants], ['LGBTQ+', s.lgbtq_participants], ['Prefer not to say', s.prefer_not_say_participants], ['Total only, no breakdown', s.unspecified_participants],
    ['Participants of reports not yet accepted (not counted above)', s.participants_waiting],
    ['Barangays reached', s.barangays_reached], ['Budget allotted', s.budget], ['Actual spending', s.spent],
    [],
    ['Summary', r.narrative],
    [],
    // the same breakdowns the page shows
    ...([['Reports by category', r.by_category], ['Reports by barangay (top 10)', r.by_barangay], ['Reports by submitter', r.by_submitter_type],
      ['PPA proposals per youth organization (top 10)', r.by_organization], [r.period === 'annual' ? 'Reports per month' : 'Reports per month of the quarter', r.by_month]] as [string, Tally[]][])
      .flatMap(([title, list]) => list.length ? [[title, 'Count'], ...list.map(t => [t.label, t.count]), []] : []),
    ['Title', 'Record type', 'Category', 'Submitted by', 'Barangay', 'Submitted (reached LYDO)', 'Activity date', 'Status', 'Accepted by LYDO on', 'Participants', 'Actual spending'],
    ...r.items.map(i => [i.title, i.kind, i.category, i.submitter, i.barangay, i.reported_on, i.activity_on, i.status_label, i.accepted_on, i.type === 'policy' ? '' : i.participants, i.type === 'policy' ? '' : i.spent]),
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
    <div className="card p-4 text-center print:break-inside-avoid print:shadow-none">
      <p className={cn('break-words text-3xl font-bold', tone ?? 'text-gray-800')}>{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>}
    </div>
  )
}

function Group({ title, children, cols = 'sm:grid-cols-4' }: { title: string; note: string; children: React.ReactNode; cols?: string }) {
  return (
    <section className="space-y-2 print:break-inside-avoid">
      <div>
        <h3 className="text-sm font-bold text-gray-800">{title}</h3>
      </div>
      <div className={cn('grid grid-cols-2 gap-3', cols)}>{children}</div>
    </section>
  )
}

function Breakdown({ title, icon: Icon, rows }: { title: string; icon: React.ElementType; rows: Tally[] }) {
  if (rows.length === 0) return null
  const max = Math.max(...rows.map(r => r.count))
  return (
    <div className="card space-y-3 p-5 print:break-inside-avoid print:shadow-none">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700"><Icon size={14} className="text-primary" /> {title}</h3>
      <div className="space-y-2">
        {rows.map(r => (
          <div key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
            <span className="truncate text-gray-700" title={r.label}>{r.label}</span>
            <div className="h-3 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary-600 print:bg-gray-600" style={{ width: `${Math.round((r.count / max) * 100)}%` }} /></div>
            <span className="text-right font-medium tabular-nums text-gray-600">{r.count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The consolidated report of LYDO: what SK councils and youth organizations sent, counted from the same records Project Monitoring works on. */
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
  const nothing = !!report && s!.total === 0 && report.ppa.total_proposals === 0

  return (
    <div className="space-y-5 print:space-y-4">
      <AdminHero eyebrow="Insights" title="Reports" description="The consolidated report of what SK councils and youth organizations sent to LYDO, by month, quarter or year. Reviewing and approving is done in Project Monitoring."
        icon={HeroIcon}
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
            {/* only on paper: who made it, for what, and when */}
            <div className="hidden border-b-2 border-gray-800 pb-3 print:block">
              <p className="text-xs font-bold uppercase tracking-widest text-gray-500">City Government of Lucena · Local Youth Development Office</p>
              <h1 className="text-2xl font-extrabold text-gray-900">LYDO Report: {report.period_label}</h1>
              <p className="text-sm text-gray-600">
                {report.filters.barangay ? `Barangay ${report.filters.barangay}` : 'All barangays'} · {report.filters.category_label || 'All categories'} · Generated {new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 print:hidden">
              <h2 className="text-xl font-bold text-gray-800">{report.period_label}</h2>
              {report.filters.barangay && <span className="chip-primary flex items-center gap-1 text-xs"><MapPin size={10} /> {report.filters.barangay}</span>}
              {report.filters.category_label && <span className="chip-primary flex items-center gap-1 text-xs"><Tag size={10} /> {report.filters.category_label}</span>}
            </div>

            <div className="card border-l-4 border-primary/40 p-5 print:shadow-none">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-700"><FileText size={16} className="text-primary" /> Summary</h3>
              <p className="text-sm leading-relaxed text-gray-700">{report.narrative}</p>
            </div>

            <Group title="PPA proposals" note={`Proposals sent in ${report.period_label}, each counted in its own stage. An approved PPA is not a completed one: it is completed only when LYDO verifies its accomplishment report.`} cols="sm:grid-cols-3 xl:grid-cols-6">
              <Stat label={plural(report.ppa.total_proposals, 'PPA proposal')} value={report.ppa.total_proposals} tone="text-primary-700" />
              <Stat label="Pending review" value={report.ppa.pending_reviews} tone={report.ppa.pending_reviews ? 'text-amber-600' : undefined} />
              <Stat label={plural(report.ppa.approved, 'Approved PPA')} value={report.ppa.approved} tone="text-emerald-600" />
              <Stat label={plural(report.ppa.ongoing, 'Ongoing PPA')} value={report.ppa.ongoing} tone="text-blue-600" />
              <Stat label="Completed and verified" value={report.ppa.completed} tone="text-emerald-700" />
              <Stat label="Revision or rejected" value={report.ppa.revision_requests + report.ppa.rejected} sub={`${report.ppa.revision_requests} revision · ${report.ppa.rejected} rejected`} />
            </Group>

            <Group title="Accomplishment reports" note={`Reports that reached LYDO in ${report.period_label}. A report is counted once, however many times it was sent again.`}>
              <Stat label={plural(s.accomplishments.received, 'Accomplishment report')} value={s.accomplishments.received} tone="text-primary-700" />
              <Stat label="Accepted by LYDO" value={s.accomplishments.accepted} tone="text-emerald-600" />
              <Stat label="Waiting for LYDO" value={s.accomplishments.waiting} tone={s.accomplishments.waiting ? 'text-amber-600' : undefined} />
              <Stat label="Revision requested" value={s.accomplishments.revision} tone={s.accomplishments.revision ? 'text-orange-600' : undefined} />
            </Group>

            <Group title="Policy reports" note="Policies sent by SK councils and youth organizations in this period.">
              <Stat label={plural(s.policies.received, 'Policy report')} value={s.policies.received} tone="text-purple-600" />
              <Stat label="Accepted by LYDO" value={s.policies.accepted} tone="text-emerald-600" />
              <Stat label="Waiting for LYDO" value={s.policies.waiting} tone={s.policies.waiting ? 'text-amber-600' : undefined} />
              <Stat label="Revision requested" value={s.policies.revision} tone={s.policies.revision ? 'text-orange-600' : undefined} />
            </Group>

            <Group title="Reach" note="Counted from accepted accomplishment reports only. Reports still waiting are shown apart, so nothing unaccepted is counted as done." cols="sm:grid-cols-3">
              <Stat label={plural(s.participants, 'Participant')} value={s.participants.toLocaleString()} tone="text-blue-600"
                sub={s.participants ? `${s.male_participants}M · ${s.female_participants}F · ${s.lgbtq_participants} LGBTQ+ · ${s.prefer_not_say_participants} not said${s.unspecified_participants ? ` · ${s.unspecified_participants} no breakdown` : ''}` : undefined} />
              <Stat label={plural(s.barangays_reached, 'Barangay reached', 'Barangays reached')} value={s.barangays_reached} sub="each barangay counted once" />
              <Stat label="In reports not yet accepted" value={s.participants_waiting.toLocaleString()} sub="participants, not counted" tone="text-gray-500" />
            </Group>

            {(s.spent > 0 || s.budget > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="card p-4 print:shadow-none"><p className="text-xs text-gray-500">Budget allotted (accepted reports)</p><p className="text-xl font-bold text-gray-800">{peso(s.budget)}</p></div>
                <div className="card p-4 print:shadow-none"><p className="text-xs text-gray-500">Actual spending reported (accepted reports)</p><p className="text-xl font-bold text-gray-800">{peso(s.spent)}</p></div>
              </div>
            )}

            <p className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 print:hidden">
              <Info size={13} className="shrink-0" /> Unique participants cannot be told from these reports, because they give numbers and no names. They are counted from event check-ins in
              <Link to="/admin/analytics" className="font-semibold text-primary-700 underline">Analytics</Link>.
            </p>

            {nothing ? (
              <div className="card p-10 text-center">
                <BarChart2 size={40} className="mx-auto mb-3 text-gray-300" />
                <p className="text-sm text-gray-500">No proposals or reports for this period.</p>
                <p className="mt-1 text-xs text-gray-400">Choose another period or clear the filters. The figures come from what SK councils and youth organizations send in the youth portal; they are never filled in by hand.</p>
              </div>
            ) : (
              <>
                <div className="grid gap-5 lg:grid-cols-3">
                  <Breakdown title="Reports by category" icon={Layers} rows={report.by_category} />
                  <Breakdown title="Reports by barangay (top 10)" icon={Building2} rows={report.by_barangay} />
                  <Breakdown title="Reports by submitter" icon={Users} rows={report.by_submitter_type} />
                  <Breakdown title="PPA proposals per youth organization (top 10)" icon={Building2} rows={report.by_organization} />
                  <Breakdown title={report.period === 'annual' ? 'Reports per month' : 'Reports per month of the quarter'} icon={Calendar} rows={report.by_month} />
                  {report.plan_vs_actual.verified > 0 && (
                    <div className="card p-5 print:break-inside-avoid print:shadow-none">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700"><Landmark size={14} className="text-primary" /> Proposed against actual ({report.plan_vs_actual.verified} verified)</h3>
                      <dl className="space-y-3 text-sm">
                        <div><dt className="text-xs text-gray-500">Participants</dt><dd className="font-semibold text-gray-900">{report.plan_vs_actual.actual_participants.toLocaleString()} actual of {report.plan_vs_actual.expected_participants.toLocaleString()} expected</dd></div>
                        <div><dt className="text-xs text-gray-500">Budget</dt><dd className="font-semibold text-gray-900">{peso(report.plan_vs_actual.actual_spent)} spent of {peso(report.plan_vs_actual.proposed_budget)} proposed</dd></div>
                      </dl>
                    </div>
                  )}
                </div>

                <div className="card overflow-hidden print:overflow-visible print:shadow-none">
                  <h3 className="border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-700">Records in this report ({report.items.length})</h3>
                  {report.items.length === 0 ? (
                    <p className="p-6 text-center text-sm text-gray-500">No accomplishment or policy report reached LYDO in this period. The PPA proposals above were only sent, not yet reported.</p>
                  ) : (
                    <div className="table-wrap !rounded-none !border-0">
                      <table className="text-sm">
                        <thead>
                          <tr><th>Title</th><th>Type</th><th>Category</th><th>Submitted by</th><th>Barangay</th><th>Submitted</th><th>Activity date</th><th>Status</th><th>Accepted on</th></tr>
                        </thead>
                        <tbody>
                          {report.items.map(i => (
                            <tr key={i.id} className="print:break-inside-avoid">
                              <td className="max-w-[240px] font-medium [overflow-wrap:anywhere]">
                                <Link to={`/admin/projects?review=${i.id}`} className="text-primary-700 hover:underline print:text-gray-900 print:no-underline">{i.title}</Link>
                                {i.type !== 'policy' && i.participants > 0 && <span className="block text-xs font-normal text-gray-500">{countOf(i.participants, 'participant')}{i.spent > 0 && ` · ${peso(i.spent)}`}</span>}
                              </td>
                              <td className="whitespace-nowrap">{i.kind}</td>
                              <td>{i.category || '—'}</td>
                              <td>{i.submitter}</td>
                              <td>{i.barangay || '—'}</td>
                              <td className="whitespace-nowrap">{formatDate(i.reported_on)}</td>
                              <td className="whitespace-nowrap">{i.activity_on ? formatDate(i.activity_on) : '—'}</td>
                              <td><span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', STATE_TONE[i.state])}>{i.status_label}</span></td>
                              <td className="whitespace-nowrap">{i.accepted_on ? formatDate(i.accepted_on) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <details className="card p-4 text-sm text-gray-700 print:hidden">
                  <summary className="cursor-pointer font-semibold">How these figures are counted</summary>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-gray-600">
                    <li><strong>PPA proposals</strong> are counted by the day they were sent. Pending, approved, ongoing and completed are separate stages: a proposal is never counted as an accomplishment.</li>
                    <li><strong>Accomplishment and policy reports</strong> are counted in the period they reached LYDO. For a PPA with an approved proposal that is the day its accomplishment report was sent.</li>
                    <li><strong>Accepted</strong> means LYDO approved it (or verified the completed PPA). <strong>Waiting</strong> means it is waiting for LYDO. <strong>Revision requested</strong> means LYDO sent it back. Rejected and cancelled records are not counted as accepted.</li>
                    <li>A report sent again after a revision is still one record. It is counted once.</li>
                    <li><strong>Participants, spending and barangays reached</strong> come from accepted accomplishment reports only. A barangay is counted once, however many reports it sent. The barangay is the one written on the report, or that of its organization when the report has none.</li>
                    <li>SK compliance records are a separate matter. They are in <Link to="/admin/sk-compliance" className="font-semibold text-primary-700 underline">SK Compliance Monitoring</Link> and in Analytics.</li>
                  </ul>
                </details>
              </>
            )}
          </div>
        )}
    </div>
  )
}
