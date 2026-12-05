import { Link } from 'react-router-dom'
import { plural } from '@/utils/plural'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, Building2, CheckCircle2, Clock, FilePlus2, Landmark, MapPin, MessageCircle, RotateCcw, Users } from 'lucide-react'
import apiClient from '@/api/client'
import ComplianceDial from '@/components/ComplianceDial'
import { cn } from '@/utils'

interface Overview {
  year: number
  percent: number
  summary: { total: number; completed: number; pending: number; overdue: number; for_verification: number; returned: number }
  me: { barangay: { id: number; name: string } | null }
}

const shell = 'relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 p-6 text-white shadow-lg sm:p-7'
const dots = { backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }

function Decor() {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={dots} />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-56 w-56 rounded-full bg-accent-400/20 blur-2xl" />
    </>
  )
}

function Stat({ icon: Icon, label, value, tone }: { icon: React.ElementType; label: string; value: number; tone: 'red' | 'orange' | 'yellow' | 'green' | 'plain' }) {
  const alert = (tone === 'red' || tone === 'orange') && value > 0
  return (
    <div className={cn('rounded-2xl border px-4 py-3 backdrop-blur-sm', alert ? 'border-red-300/50 bg-red-500/20' : 'border-white/15 bg-white/10')}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary-100"><Icon size={12} /> {label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold leading-none">{value}</p>
    </div>
  )
}

const actionCls = 'inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20'

/** SK Official: how the compliance of their barangay council stands, and the next things to do. */
export function SKCouncilCard() {
  const q = useQuery({
    queryKey: ['sk-compliance-overview', null],
    queryFn: () => apiClient.get('/compliance/sk/overview/').then(r => r.data as Overview),
    retry: false,
  })

  if (q.isLoading) return <div className={cn(shell, 'min-h-[11rem] animate-pulse')} aria-busy="true" />

  // No barangay (or no council) on the profile: say what to do
  if (q.isError || !q.data?.me?.barangay) {
    return (
      <section className={shell}>
        <Decor />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20"><Landmark size={22} className="text-accent-300" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-accent-300">Your SK council</p>
            <h2 className="font-display text-xl font-extrabold">Connect your barangay</h2>
            <p className="mt-1 text-sm text-primary-100">Add your barangay in My Space. Then you see here how your council is doing on its requirements.</p>
          </div>
          <Link to="/profile" className={actionCls}><MapPin size={15} /> Add my barangay <ArrowRight size={14} /></Link>
        </div>
      </section>
    )
  }

  const o = q.data
  const s = o.summary
  const needsAttention = s.overdue + s.returned
  return (
    <section className={shell} aria-label="Your SK council">
      <Decor />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center">
        <div className="flex items-center gap-4">
          <ComplianceDial percent={o.percent} size={112} />
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-accent-300">Your SK council · {o.year}</p>
            <h2 className="font-display text-2xl font-extrabold leading-tight">{o.me.barangay?.name}</h2>
            <p className="mt-1 text-sm text-primary-100">
              {needsAttention > 0
                ? `${needsAttention} requirement${needsAttention === 1 ? '' : 's'} need${needsAttention === 1 ? 's' : ''} your attention.`
                : s.total > 0 && s.completed === s.total ? 'All requirements are complete. Well done.' : 'No requirement is late. Keep going.'}
            </p>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat icon={AlertTriangle} label="Overdue" value={s.overdue} tone="red" />
          <Stat icon={RotateCcw} label="Returned" value={s.returned} tone="orange" />
          <Stat icon={Clock} label="Pending" value={s.pending} tone="yellow" />
          <Stat icon={CheckCircle2} label="Completed" value={s.completed} tone="green" />
        </div>
      </div>

      <div className="relative mt-5 flex flex-wrap gap-2">
        <Link to="/sk-compliance" className="inline-flex items-center gap-1.5 rounded-full bg-accent-400 px-4 py-2 text-sm font-bold text-primary-900 shadow transition-colors hover:bg-accent-300">
          <Landmark size={15} /> Open SK Compliance <ArrowRight size={14} />
        </Link>
        <Link to="/submissions/new" className={actionCls}><FilePlus2 size={15} /> New accomplishment report</Link>
        <Link to="/sk-feedback?tab=received" className={actionCls}><MessageCircle size={15} /> Feedback inbox</Link>
      </div>
    </section>
  )
}

/** Youth organization leader: where the recognition of the organization stands, and the next things to do. */
export function OrganizationCard({ org, waiting = 0 }: { org: { name: string; status: string } | null | undefined; waiting?: number }) {
  const status = org?.status
  const copy = !org
    ? { label: 'Not registered yet', text: 'Register your organization to be recognized by LYDO: appear in the directory, apply for grants and submit your accomplishments.', cta: 'Register my organization', tone: 'bg-white/10' }
    : status === 'pending'
      ? { label: 'Under review', text: 'LYDO is reviewing your registration. We will tell you when it is decided.', cta: 'View my registration', tone: 'bg-accent-400/25' }
      : status === 'approved'
        ? { label: 'Recognized by LYDO', text: 'Your organization is in the directory. Share what you do: submit your accomplishments.', cta: 'View my organization', tone: 'bg-emerald-400/25' }
        : { label: 'Needs your attention', text: 'Open your registration to see what LYDO needs from you.', cta: 'Open my registration', tone: 'bg-red-400/25' }
  return (
    <section className={shell} aria-label="Your organization">
      <Decor />
      <div className="relative flex flex-wrap items-center gap-4">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20"><Building2 size={26} className="text-accent-300" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-accent-300">Your organization</p>
          <h2 className="font-display text-2xl font-extrabold leading-tight">{org?.name ?? 'Get your organization recognized'}</h2>
          <span className={cn('mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-white/20', copy.tone)}>{copy.label}</span>
          <p className="mt-2 max-w-2xl text-sm text-primary-100">{copy.text}</p>
        </div>
      </div>
      <div className="relative mt-5 flex flex-wrap gap-2">
        <Link to={org?.status === 'approved' ? '/my-organizations' : '/yorp-registration'} className="inline-flex items-center gap-1.5 rounded-full bg-accent-400 px-4 py-2 text-sm font-bold text-primary-900 shadow transition-colors hover:bg-accent-300">
          <Building2 size={15} /> {copy.cta} <ArrowRight size={14} />
        </Link>
        {org?.status === 'approved' && (
          <Link to="/my-organizations" className={cn(actionCls, waiting > 0 && 'border-accent-300/70 bg-accent-400/20')}>
            <Users size={15} /> {plural(waiting || 2, 'Member application')}{waiting > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">{waiting}</span>}
          </Link>
        )}
        <Link to="/submissions/new" className={actionCls}><FilePlus2 size={15} /> New accomplishment report</Link>
        <Link to="/organizations" className={actionCls}><Users size={15} /> Organization directory</Link>
      </div>
    </section>
  )
}
