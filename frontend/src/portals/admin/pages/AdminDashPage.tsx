import { countOf, plural } from '@/utils/plural'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Users, FolderOpen, Building2, ClipboardList, CalendarDays,
  Eye, Plus, UserCog, BarChart3, Shield, AlertTriangle,
  CheckCircle2, ArrowRight, ClipboardCheck, History, LifeBuoy, FileCheck2,
} from 'lucide-react'
import apiClient from '@/api/client'
import { adminOverviewQuery } from '@/api/adminOverview'
import { QueryError } from '@/components/ui/QueryError'
import { ChartCard, Donut, GradientBars, KpiCard } from '@/components/charts'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDateTime, toArray } from '@/utils'
import { cn } from '@/utils'
import { useAuthStore } from '@/store/authStore'

const ROLE_COLORS: Record<string, string> = {
  youth:       '#6366f1',
  lgu_admin:   '#10b981',
  super_admin: '#ef4444',
}

const STATUS_COLORS: Record<string, string> = {
  proposed:     '#6366f1',
  under_review: '#f59e0b',
  approved:     '#10b981',
  active:       '#3b82f6',
  completed:    '#8b5cf6',
  archived:     '#6b7280',
}

interface Org { id: number; name: string }
interface VerificationRecord { id: number; status: string; user?: { full_name: string; email: string } }
interface SKBarangay { id: number; barangay_name: string; overdue_count: number; submitted_count: number; pending_count: number }

interface WorkItemProps {
  /** review: a submission or application LYDO has to decide on. alert: something to look into, with nothing to approve. */
  tag?: 'review' | 'alert'
  label: string
  count: number
  description: string
  to: string
  urgency: 'high' | 'medium' | 'low'
  icon: React.ElementType
  onClick: () => void
}

function WorkItem({ tag, label, count, description, urgency, icon: Icon, onClick }: WorkItemProps) {
  const urgencyStyle = {
    high:   { dot: 'bg-red-500',    badge: 'bg-red-100 text-red-700 border-red-200',    border: 'border-l-red-500' },
    medium: { dot: 'bg-amber-500',  badge: 'bg-amber-100 text-amber-700 border-amber-200', border: 'border-l-amber-500' },
    low:    { dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-700 border-emerald-200', border: 'border-l-emerald-500' },
  }[urgency]

  if (count === 0) return null

  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full text-left bg-white rounded-xl border border-l-4 p-4 flex items-center gap-4 hover:shadow-md transition-all group',
        urgencyStyle.border
      )}
    >
      <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', urgencyStyle.badge.split(' ').slice(0,1)[0].replace('text', 'bg').replace('-700','-100'))}>
        <Icon size={18} className={urgencyStyle.badge.split(' ')[1]} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-gray-900 text-sm">{label}</p>
        <p className="text-xs text-gray-500 mt-0.5">{description}</p>
        {tag && <span className={cn('mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', tag === 'review' ? 'bg-primary-100 text-primary-800' : 'bg-gray-100 text-gray-600')}>{tag === 'review' ? 'To review' : 'Reminder'}</span>}
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        <span className={cn('inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg text-sm font-bold border', urgencyStyle.badge)}>
          {count}
        </span>
        <ArrowRight size={15} className="text-gray-400 group-hover:text-gray-600 group-hover:translate-x-0.5 transition-all" />
      </div>
    </button>
  )
}

function SetupReminders() {
  const navigate = useNavigate()
  const { data } = useQuery<{ items: { key: string; count: number; label: string; to: string }[] }>({
    queryKey: ['admin-todo'],
    queryFn: () => apiClient.get('/auth/admin/todo/').then(r => r.data),
    staleTime: 60_000,
  })
  const items = data?.items ?? []
  if (!items.length) return null
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
      <h2 className="mb-2 text-sm font-bold text-amber-900">Still to do</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map(i => (
          <li key={i.key}>
            <button onClick={() => navigate(i.to)} className="flex w-full items-center gap-3 rounded-xl border border-amber-100 bg-white px-3 py-2 text-left text-sm hover:border-amber-300">
              <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-amber-500 px-2 text-xs font-bold text-white">{i.count}</span>
              <span className="text-ink-700">{i.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function AdminDashPage() {
  const navigate = useNavigate()
  const me = useAuthStore().user

  const overviewQ = useQuery(adminOverviewQuery)
  const orgsQ = useQuery({
    queryKey: ['admin-orgs'],
    queryFn: () => apiClient.get('/youth-orgs/').then(r => toArray<Org>(r.data)),
  })
  const verificationsQ = useQuery({
    queryKey: ['admin-verifications-count'],
    queryFn: () =>
      apiClient.get('/verification/admin/').then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? []) as VerificationRecord[]
      }).catch(() => [] as VerificationRecord[]),
  })
  // organization applications that really wait for LYDO (the same number as on the menu)
  const orgWaitingQ = useQuery({
    queryKey: ['admin-org-waiting'],
    queryFn: () => apiClient.get('/youth-orgs/registry/stats/').then(r => Number(r.data?.todo?.applications_waiting ?? 0) + Number(r.data?.todo?.under_review ?? 0)).catch(() => 0),
  })
  const ticketsQ = useQuery({
    queryKey: ['admin-tickets', 'open-count'],
    queryFn: () =>
      // the server's total, not the length of the first page
      apiClient.get('/support/tickets/', { params: { status: 'open' } }).then(r => Number(r.data?.count ?? 0)).catch(() => 0),
  })
  const skQ = useQuery({
    queryKey: ['admin-sk-barangays'],
    queryFn: () =>
      apiClient.get('/sk-requirements/barangays/').then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? []) as SKBarangay[]
      }).catch(() => [] as SKBarangay[]),
  })

  const isLoading = overviewQ.isLoading || orgsQ.isLoading
  if (isLoading) return <PageSpinner />
  if (overviewQ.isError || !overviewQ.data) return <QueryError onRetry={() => overviewQ.refetch()} />

  const totals        = overviewQ.data
  const orgs          = orgsQ.data ?? []
  const verifications = verificationsQ.data ?? []
  const skBarangays   = skQ.data ?? []

  const userCount       = totals.users.total
  const programCount    = totals.programs.total
  const activeCount     = totals.programs.active
  const upcomingCount   = totals.upcoming_events
  const reviewCount     = totals.submissions.needs_review
  const pendingVerifs   = verifications.filter(v => v.status === 'pending' || v.status === 'reviewing')
  const overdueSkCount  = skBarangays.filter(b => b.overdue_count > 0).length
  const pendingOrgs     = orgWaitingQ.data ?? 0
  const pendingApps     = totals.applications.jobs_waiting + totals.applications.scholarships_waiting
  const openTickets     = ticketsQ.data ?? 0

  const totalWorkItems = reviewCount + pendingVerifs.length + overdueSkCount + pendingOrgs + pendingApps + openTickets

  // Table: recent submissions needing review
  const actionableSubs = totals.submissions.recent

  // Charts
  const roleGroups = totals.users.by_role
  const titleCase = (w: string) => w.split(/[_\s]+/).map(x => x.charAt(0).toUpperCase() + x.slice(1)).join(' ')
  const BRAND_ROLE: Record<string, string> = { youth: '#0038a8', lgu_admin: '#fcd116', super_admin: '#ce1126' }
  const roleChartData = Object.entries(roleGroups).map(([role, count]) => ({
    name: role === 'lgu_admin' ? 'LGU Admin' : titleCase(role),
    value: count,
    color: BRAND_ROLE[role] ?? ROLE_COLORS[role] ?? '#64748b',
  }))

  const statusGroups = totals.programs.by_status
  const BRAND_STATUS: Record<string, string> = { completed: '#10b981', ongoing: '#0038a8', upcoming: '#fcd116', cancelled: '#94a3b8' }
  const statusChartData = Object.entries(statusGroups).map(([status, count]) => ({
    name: titleCase(status),
    value: count,
    color: BRAND_STATUS[status] ?? STATUS_COLORS[status] ?? '#64748b',
  }))

  return (
    <div className="space-y-6">
      {/* Greeting: who is signed in, today, and what waits for them */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 p-7 text-white shadow-xl shadow-primary-900/15 sm:p-9">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-16 h-72 w-72 rounded-full bg-accent-400/25 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow-on-dark mb-3">{new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            <h1 className="font-display text-3xl font-extrabold leading-[1.05] tracking-tighter2 sm:text-4xl lg:text-5xl">
              {new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'}{me?.first_name ? `, ${me.first_name}` : ''}.
            </h1>
            <p className="mt-3 text-lg text-primary-100">
              {totalWorkItems > 0
                ? `${totalWorkItems} ${totalWorkItems === 1 ? 'thing needs' : 'things need'} your attention today.`
                : 'Nothing is waiting for you. Here is the overview of youth activities in Lucena City.'}
            </p>
          </div>
        </div>

        {/* The things done most often, one click away */}
        <div className="relative mt-6 flex flex-wrap gap-2.5">
          {[
            { label: 'Review IDs', icon: Shield, to: '/admin/verification', main: true },
            { label: 'Review submissions', icon: ClipboardList, to: '/admin/projects' },
            { label: 'Create event', icon: Plus, to: '/admin/calendar' },
            { label: 'Post an update', icon: FileCheck2, to: '/admin/featured' },
            { label: 'Analytics', icon: BarChart3, to: '/admin/analytics' },
            { label: 'Audit log', icon: History, to: '/admin/audit-log' },
          ].map(({ label, icon: Icon, to, main }) => (
            <button
              key={to}
              onClick={() => navigate(to)}
              className={main
                ? 'inline-flex items-center gap-2 rounded-full bg-accent-400 px-4 py-2 text-sm font-extrabold text-primary-900 shadow-lg shadow-accent-400/30 transition-colors hover:bg-accent-300'
                : 'inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20'}
            >
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
      </header>

      <SetupReminders />

      {/* ── Work Queue ─────────────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="section-title !mb-0 flex items-center gap-2">
            Needs Attention
            {totalWorkItems > 0 && (
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-bold">
                {totalWorkItems > 9 ? '9+' : totalWorkItems}
              </span>
            )}
          </h2>
        </div>

        {totalWorkItems === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-6 flex items-center gap-4 text-gray-500">
            <CheckCircle2 size={24} className="text-emerald-500 flex-shrink-0" />
            <div>
              <p className="font-semibold text-gray-700 text-sm">All clear — nothing needs attention right now.</p>
              <p className="text-xs mt-0.5">New submissions, verifications, and SK overdue reports will appear here.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <WorkItem
              tag="review"
              label={plural(reviewCount, 'Submission pending review', 'Submissions pending review')}
              count={reviewCount}
              description="PPA proposals, accomplishment reports and policies, listed below"
              to="/admin/projects"
              urgency="high"
              icon={ClipboardList}
              onClick={() => navigate('/admin/projects')}
            />
            <WorkItem
              tag="review"
              label={plural(pendingVerifs.length, 'Identity verification pending', 'Identity verifications pending')}
              count={pendingVerifs.length}
              description="Youth waiting for ID verification approval"
              to="/admin/verification"
              urgency="high"
              icon={Shield}
              onClick={() => navigate('/admin/verification')}
            />
            <WorkItem
              tag="alert"
              label={plural(overdueSkCount, 'SK council with overdue reports', 'SK councils with overdue reports')}
              count={overdueSkCount}
              description={plural(overdueSkCount, 'Barangay with at least one overdue requirement', 'Barangays with at least one overdue requirement')}
              to="/admin/sk-compliance"
              urgency="medium"
              icon={AlertTriangle}
              onClick={() => navigate('/admin/sk-compliance')}
            />
            <WorkItem
              tag="review"
              label={plural(pendingOrgs, 'Youth org registration pending', 'Youth org registrations pending')}
              count={pendingOrgs}
              description={plural(pendingOrgs, 'YORP application awaiting approval', 'YORP applications awaiting approval')}
              to="/admin/yorp"
              urgency="medium"
              icon={Building2}
              onClick={() => navigate('/admin/yorp')}
            />
            <WorkItem
              tag="review"
              label={plural(pendingApps, 'Job or scholarship application', 'Job and scholarship applications')}
              count={pendingApps}
              description={plural(pendingApps, 'Application waiting for a decision', 'Applications waiting for a decision')}
              to="/admin/applications"
              urgency="high"
              icon={FileCheck2}
              onClick={() => navigate('/admin/applications')}
            />
            <WorkItem
              tag="alert"
              label={plural(openTickets, 'Open support request', 'Open support requests')}
              count={openTickets}
              description={plural(openTickets, 'Concern from youth that needs a reply', 'Concerns from youth that need a reply')}
              to="/admin/support"
              urgency="medium"
              icon={LifeBuoy}
              onClick={() => navigate('/admin/support')}
            />
          </div>
        )}
      </section>

      {/* ── Numbers ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard label={plural(userCount, 'Total User')} value={userCount} icon={Users} tone="blue" onClick={() => navigate('/admin/users')} />
        <KpiCard label={plural(activeCount, 'Active Program')} value={activeCount} icon={FolderOpen} tone="green" hint="Ongoing now" onClick={() => navigate('/admin/programs')} />
        <KpiCard label={plural(orgs.length, 'Youth Organization')} value={orgs.length} icon={Building2} tone="violet" onClick={() => navigate('/admin/yorp')} />
        <KpiCard label="Needs Review" value={reviewCount} icon={ClipboardList} tone={reviewCount > 0 ? 'gold' : 'slate'} hint={reviewCount > 0 ? 'Waiting for your review' : 'Nothing waiting'} onClick={() => navigate('/admin/projects')} />
        <KpiCard label={plural(upcomingCount, 'Upcoming Event')} value={upcomingCount} icon={CalendarDays} tone="red" onClick={() => navigate('/admin/calendar')} />
        <KpiCard label={plural(pendingVerifs.length, 'Pending Verification')} value={pendingVerifs.length} icon={Shield} tone={pendingVerifs.length > 0 ? 'gold' : 'slate'} hint={pendingVerifs.length > 0 ? plural(pendingVerifs.length, 'ID waiting to be checked', 'IDs waiting to be checked') : 'Nothing waiting'} onClick={() => navigate('/admin/verification')} />
      </div>

      {/* ── Charts ─────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard title="Users by Role" note="Everyone with an account" total={countOf(userCount, 'user')}>
          <Donut data={roleChartData} centerLabel={plural(userCount, 'User')} />
        </ChartCard>
        <ChartCard title="Programs by Status" note="Where every program stands" total={countOf(programCount, 'program')}>
          <GradientBars data={statusChartData} />
        </ChartCard>
      </div>

      {/* ── Submissions waiting for LYDO: reviewed in Project Monitoring, never here ──────────────── */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="section-title mb-0 flex items-center gap-2">
            Submissions Needing Review
            {reviewCount > 0 && (
              <span className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-yellow-500 text-[10px] font-bold text-white">{reviewCount}</span>
            )}
          </h3>
          <button onClick={() => navigate('/admin/projects')} className="btn-secondary btn-sm text-xs">Open Project Monitoring</button>
        </div>
        {reviewCount > 0 && (
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            {([['proposal', 'PPA proposal', 'PPA proposals', 'review'], ['accomplishment', 'Accomplishment report', 'Accomplishment reports', 'accomplishment'], ['activity', 'Activity without proposal', 'Activities without proposal', 'other'], ['policy', 'Policy', 'Policies', 'policy']] as const)
              .filter(([k]) => totals.submissions.by_kind[k] > 0)
              .map(([k, one, many, section]) => (
                <button key={k} type="button" onClick={() => navigate(`/admin/projects?section=${section}`)}
                  className="rounded-full border border-primary-200 bg-primary-50 px-3 py-1 font-semibold text-primary-800 hover:bg-primary-100">
                  {totals.submissions.by_kind[k]} {totals.submissions.by_kind[k] === 1 ? one : many}
                </button>
              ))}
          </div>
        )}
        <div className="table-wrap">
          {actionableSubs.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No submissions waiting"
              description="PPA proposals, accomplishment reports and policies appear here when they wait for LYDO."
              className="py-10"
            />
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Submitted by</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {actionableSubs.map(sub => (
                  <tr key={sub.id}>
                    <td className="max-w-[260px] font-medium [overflow-wrap:anywhere]">{sub.title}</td>
                    <td className="whitespace-nowrap">{sub.kind_label}</td>
                    <td>{sub.submitter}</td>
                    <td className="whitespace-nowrap">{formatDateTime(sub.submitted_at)}</td>
                    <td>
                      <button
                        onClick={() => navigate(`/admin/projects?section=${sub.section}&review=${sub.id}`)}
                        className="btn-secondary btn-sm text-xs"
                      >
                        <Eye size={13} /> Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {reviewCount > actionableSubs.length && (
            <p className="border-t border-ink-100 px-4 py-2 text-xs text-ink-500">Showing the latest {actionableSubs.length} of {reviewCount}. The rest are in Project Monitoring.</p>
          )}
        </div>
      </div>
    </div>
  )
}
