import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BadgeCheck, Building2, ChevronDown, ClipboardList, Clock, Eye, FilePenLine, Plus, Settings2, Users } from 'lucide-react'
import apiClient from '@/api/client'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { cn, formatDate } from '@/utils'
import { countOf } from '@/utils/plural'
import ManageOrganization from '../components/ManageOrganization'
import MemberApplicationsPage from './MemberApplicationsPage'

interface MyOrg {
  id: number
  name: string
  classification: string
  barangay: string
  status: 'pending' | 'approved' | 'rejected'
  org_kind?: string
  logo_url: string | null
  local_reg_number: string
  registration_valid_until: string | null
  pending_applications: number
  members: number
}

const CLASSIFICATION: Record<string, string> = { community_based: 'Community-based', school_based: 'School-based', faith_based: 'Faith-based' }

/**
 * Everything the signed-in person registered that LYDO approved, in one place. Whoever registered an organization decides who
 * joins it; LYDO only checks and verifies the organization.
 */
export default function MyOrganizationsPage() {
  const q = useQuery<MyOrg[]>({
    queryKey: ['my-org-submissions'],
    queryFn: () => apiClient.get('/youth-orgs/my-submissions/').then(r => (Array.isArray(r.data) ? r.data : (r.data.results ?? []))),
    refetchInterval: 20_000,
  })
  const [chosen, setChosen] = useState<number | null | undefined>(undefined)   // undefined: not chosen yet by the person
  const [manage, setManage] = useState<number | null>(null)

  if (q.isLoading) return <PageSpinner />
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />

  const all = q.data ?? []
  const approved = all.filter(o => o.status === 'approved')
  const waitingLydo = all.filter(o => o.status === 'pending').length
  const waiting = approved.reduce((n, o) => n + o.pending_applications, 0)
  // until the person chooses, the first organization with people waiting (or the only one) is open
  const open = chosen !== undefined ? chosen : (approved.find(o => o.pending_applications > 0)?.id ?? (approved.length === 1 ? approved[0].id : null))

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-12">
      <PageHero compact eyebrow="Your organizations" title="My Organizations" icon={Building2}
        description="The organizations you registered that LYDO approved. You decide who becomes a member; LYDO only checks and verifies the organization.">
        <HeroPill><BadgeCheck size={15} className="text-emerald-300" /> {countOf(approved.length, 'Approved Organization')}</HeroPill>
        <HeroPill><Clock size={15} className="text-accent-300" /> {countOf(waiting, 'Application')} Waiting for You</HeroPill>
        <Link to="/yorp-registration?org=new" className="btn-accent btn-sm"><Plus size={14} /> Register an organization</Link>
        <Link to="/yorp-registration" className="btn-on-dark btn-sm"><ClipboardList size={14} /> Registration status</Link>
      </PageHero>

      {waitingLydo > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          {countOf(waitingLydo, 'organization')} of yours {waitingLydo === 1 ? 'is' : 'are'} not approved yet. Follow {waitingLydo === 1 ? 'it' : 'them'} in <Link to="/yorp-registration" className="font-semibold underline">Organization Registration</Link>.
        </p>
      )}

      {approved.length === 0 ? (
        <div className="card p-8 text-center">
          <Building2 className="mx-auto text-primary-600" size={34} />
          <p className="mt-3 font-display text-lg font-bold text-ink-900">No approved organization yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-600">An organization you register appears here once LYDO approves it.</p>
          <Link to="/yorp-registration" className="btn-primary mt-4 inline-flex">Register an organization</Link>
        </div>
      ) : approved.map(o => {
        const isOpen = open === o.id
        return (
          <section key={o.id} aria-label={o.name} className={cn('overflow-hidden rounded-3xl border bg-white shadow-sm', isOpen ? 'border-primary-400' : 'border-ink-100')}>
            <div className="ph-stripe h-1 w-full" />
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-start gap-4">
                {o.logo_url
                  ? <img src={o.logo_url} alt="" className="h-16 w-16 shrink-0 rounded-2xl border border-ink-100 object-cover" />
                  : <span aria-hidden className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-primary-50 text-2xl font-extrabold text-primary-700">{o.name.charAt(0).toUpperCase()}</span>}
                <div className="min-w-0 flex-1 basis-52">
                  <h2 className="break-words font-display text-lg font-bold leading-snug text-ink-900">{o.name}</h2>
                  <p className="text-xs text-ink-600">{[o.barangay, CLASSIFICATION[o.classification]].filter(Boolean).join(' · ')}</p>
                  <p className="mt-1 text-xs text-ink-500">
                    {o.local_reg_number ? `Registration no. ${o.local_reg_number}` : 'Verified by LYDO'}{o.registration_valid_until ? ` · valid until ${formatDate(o.registration_valid_until)}` : ''} · {countOf(o.members, 'member')}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800"><BadgeCheck size={13} /> Approved by LYDO</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" aria-expanded={isOpen} onClick={() => setChosen(isOpen ? null : o.id)} className="btn-primary btn-sm">
                  <Users size={14} /> {o.pending_applications === 1 ? 'Member application' : 'Member applications'}
                  {o.pending_applications > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-extrabold text-white">{o.pending_applications}</span>}
                  <ChevronDown size={14} className={cn('transition-transform', isOpen && 'rotate-180')} />
                </button>
                <button type="button" onClick={() => setManage(o.id)} className="btn-secondary btn-sm"><Settings2 size={14} /> Manage Organization</button>
                {o.org_kind && <Link to={`/yorp-registration?org=${o.id}`} className="btn-secondary btn-sm"><FilePenLine size={14} /> Edit registration details</Link>}
                <Link to={`/organizations?org=${o.id}`} className="btn-ghost btn-sm"><Eye size={14} /> View in directory</Link>
              </div>

              {isOpen && (
                <div className="rounded-2xl border border-primary-100 bg-primary-50/40 p-3 sm:p-4">
                  <p className="mb-3 text-sm font-bold text-ink-900">People who want to join {o.name}</p>
                  <MemberApplicationsPage orgId={o.id} />
                </div>
              )}
            </div>
          </section>
        )
      })}

      {manage && <ManageOrganization orgId={manage} onClose={() => { setManage(null); q.refetch() }} />}
    </div>
  )
}
