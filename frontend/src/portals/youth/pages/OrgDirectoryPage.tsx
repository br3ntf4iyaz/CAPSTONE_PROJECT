import { plural } from '@/utils/plural'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Building2, Search, CheckCircle2, XCircle, Mail, Phone,
  MapPin, Users, X, Award, Calendar, ChevronRight, Plus,
  ShieldCheck, Clock, CheckCheck, Ban, Send, Info, ExternalLink, Target, MoreVertical, Sparkles, HelpCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import OrgCalendarWidget from '@/components/ui/OrgCalendarWidget'
import { QueryError } from '@/components/ui/QueryError'
import { cn } from '@/utils'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { useAuthStore } from '@/store/authStore'
import { JoinFlow, OrgApplicationsPanel, clearRememberedNext } from '../components/OrgJoin'
import ManageOrganization from '../components/ManageOrganization'
import { accentOf } from '../orgAccent'
import OfficersEditor, { POSITIONS, type OfficerRow } from '../components/OfficersEditor'

/** What the signed-in person is: general youth, a youth organization leader, or an SK official. Leaders and SK officials do not recruit or join here. */
interface Viewer { isLeader: boolean; isSK: boolean; barangay: string }

// ── Types ──────────────────────────────────────────────────────────────────────
interface YouthOrg {
  id: number
  name: string
  classification: string
  sub_classification: string
  registration_category: string
  barangay: string
  description: string
  contact_person: string
  is_compliant: boolean
  accepting_members?: boolean
  application_mode?: 'in_app' | 'external' | 'contact'
  external_apply_url?: string
  acronym?: string
  accent?: string
  is_mine?: boolean
  logo_url: string | null
  is_demo?: boolean                 // fictional thesis-demonstration record
  org_kind_display?: string
  advocacy?: string
  primary_center_label?: string
  local_registered?: boolean
  nyc_registered?: boolean
  not_approved?: boolean            // LYDO did not approve it (only people tied to it can still see it)
  my_membership?: MyMembership | null
  lydo_note?: string
}

interface OrgDetail extends YouthOrg {
  mission?: string
  membership_requirements?: string
  how_to_join?: string
  facebook_url?: string
  can_manage?: boolean
  registration_number?: string
  registration_valid_until?: string | null
  source_url?: string
  has_officer_reviewer?: boolean
  officers?: { id: number; position: string; position_label: string; name: string; is_public: boolean }[]
  contact_email: string
  contact_phone: string
  is_active: boolean
  status: string
  admin_notes: string
  created_at: string
  accomplishments: { id: number; title: string; description: string; date_achieved: string | null }[]
}

interface MySubmission {
  id: number
  pending_applications?: number
  name: string
  classification: string
  barangay: string
  status: 'pending' | 'approved' | 'rejected'
  admin_notes: string
  created_at: string
  requirements: OrgRequirementItem[]
  org_kind?: string
  app_status?: string
  is_demo?: boolean
  accent?: string
}

interface OrgRequirementItem {
  id: number
  name: string
  is_submitted: boolean
  submitted_at: string | null
  notes: string
}

// ── Constants ──────────────────────────────────────────────────────────────────
const CLASS_COLORS: Record<string, string> = {
  school_based:    'badge-blue',
  community_based: 'badge-green',
  faith_based:     'badge-purple',
}
const CLASS_LABELS: Record<string, string> = {
  school_based:    'School-Based',
  community_based: 'Community-Based',
  faith_based:     'Faith-Based',
}
const SUBCLASS_LABELS: Record<string, string> = {
  youth_org:     'Youth Organization (15–30)',
  youth_serving: 'Youth Serving Organization',
}
// LYDO and the NYC register organizations under YORP (the Youth Organization Registration Program)
const REG_LABELS: Record<string, string> = {
  lydo:           'LYDO Registered (local)',
  nyc:            'NYC / YORP Registered',
  not_registered: 'Not Yet Registered',
}
const REG_COLORS: Record<string, string> = {
  lydo:           'badge-blue',
  nyc:            'badge-green',
  not_registered: 'badge-gray',
}

const isOpen = (o: { accepting_members?: boolean }) => o.accepting_members !== false


/** Where the signed-in person stands with an organization. Only the people tied to it (members, applicants) ever have one. */
interface MyMembership { status: 'pending' | 'reviewing' | 'revision' | 'accepted' | 'declined' | 'revoked'; status_display: string; reference_number: string; decision_note: string; decided_at: string | null; applied_at: string }

const ON_DATE = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : '')

/** A short chip for the card of the organization in the list. */
function MembershipChip({ org }: { org: { my_membership?: MyMembership | null; not_approved?: boolean } }) {
  const m = org.my_membership
  if (!m) return null
  const look: Record<MyMembership['status'], [string, string]> = {
    accepted: ['You are a member', 'border-emerald-300 bg-emerald-50 text-emerald-800'],
    pending: ['Waiting for approval', 'border-amber-300 bg-amber-50 text-amber-800'],
    reviewing: ['Under review', 'border-sky-300 bg-sky-50 text-sky-800'],
    revision: ['Needs a correction', 'border-orange-300 bg-orange-50 text-orange-800'],
    declined: ['Application not approved', 'border-red-300 bg-red-50 text-red-800'],
    revoked: ['Membership revoked', 'border-red-300 bg-red-50 text-red-800'],
  }
  const [text, cls] = look[m.status]
  const Icon = m.status === 'accepted' ? CheckCircle2 : m.status === 'declined' || m.status === 'revoked' ? XCircle : Clock
  return <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold', cls)}><Icon size={12} /> {text}</span>
}

/** In the profile of an organization: the state of the person's application or membership, instead of the Apply button. */
function MembershipPanel({ org, onJoin }: { org: OrgDetail; onJoin: (o: { id: number; name: string }) => void }) {
  const m = org.my_membership
  return (
    <div className="space-y-2">
      {org.not_approved && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          <p className="flex items-center gap-1.5 font-bold"><XCircle size={15} /> LYDO did not approve this organization</p>
          {org.lydo_note && <p className="mt-1 leading-5"><strong>Reason from LYDO:</strong> {org.lydo_note}</p>}
          <p className="mt-1 text-xs text-red-800">It is hidden from the public directory. You can still see it because you applied to it or are a member.</p>
        </div>
      )}
      {m && m.status === 'accepted' && org.not_approved && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <p className="flex items-center gap-1.5 font-bold"><Info size={15} /> You were approved as a member, but LYDO does not approve this organization now</p>
          <p className="mt-1 text-xs">Reference {m.reference_number}.</p>
        </div>
      )}
      {m && m.status === 'accepted' && !org.not_approved && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
          <p className="flex items-center gap-1.5 font-bold"><CheckCircle2 size={15} /> You are approved: you are a member of this organization</p>
          <p className="mt-1 text-xs text-emerald-800">{m.decided_at ? `Approved on ${ON_DATE(m.decided_at)}. ` : ''}Reference {m.reference_number}.</p>
        </div>
      )}
      {m && (m.status === 'pending' || m.status === 'reviewing') && (
        <div className={cn('rounded-xl border p-3.5 text-sm', m.status === 'pending' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900')}>
          <p className="flex items-center gap-1.5 font-bold"><Clock size={15} /> {m.status === 'pending' ? 'Application sent: waiting for approval' : 'Your application is being reviewed'}</p>
          <p className="mt-1 text-xs">Sent on {ON_DATE(m.applied_at)}. Reference {m.reference_number}. You will be notified when it is decided.</p>
        </div>
      )}
      {m && m.status === 'revision' && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 p-3.5 text-sm text-orange-900">
          <p className="flex items-center gap-1.5 font-bold"><Info size={15} /> Your application needs a correction</p>
          {m.decision_note && <p className="mt-1 leading-5">{m.decision_note}</p>}
          {!org.not_approved && <button type="button" onClick={() => onJoin({ id: org.id, name: org.name })} className="btn-primary mt-3 w-full">Fix and send it again</button>}
        </div>
      )}
      {m && (m.status === 'declined' || m.status === 'revoked') && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          <p className="flex items-center gap-1.5 font-bold"><XCircle size={15} /> {m.status === 'declined' ? 'Your application was not approved' : 'Your membership was revoked'}</p>
          {m.decision_note && <p className="mt-1 leading-5"><strong>Reason:</strong> {m.decision_note}</p>}
          {m.status === 'declined' && !org.not_approved && isOpen(org) && <button type="button" onClick={() => onJoin({ id: org.id, name: org.name })} className="btn-primary mt-3 w-full">Apply again</button>}
        </div>
      )}
    </div>
  )
}

/** The leader deletes an organization they registered, also after LYDO approved it. Asks first and says what happens. */
function useDeleteMyOrg(onDeleted?: () => void) {
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: (id: number) => apiClient.post(`/youth-orgs/${id}/delete-mine/`),
    onSuccess: () => {
      toast.success('Organization deleted')
      qc.invalidateQueries({ queryKey: ['my-org-submissions'] })
      qc.invalidateQueries({ queryKey: ['youth-orgs-directory'] })
      qc.invalidateQueries({ queryKey: ['my-members'] })
      onDeleted?.()
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not delete the organization.'),
  })
  const ask = async (org: { id: number; name: string }, status?: string) => {
    const ok = await confirmDialog({
      title: `Delete ${org.name}?`,
      description: status === 'approved'
        ? 'LYDO already approved this organization and it is listed in the directory. If you delete it, it leaves the directory for good, its member applications are deleted and its members and applicants are told. This cannot be undone.'
        : 'It is deleted for good. You can register it again later if you wish.',
      confirmLabel: 'Yes, delete it',
      tone: 'danger',
    })
    if (ok) remove.mutate(org.id)
  }
  return { ask, pending: remove.isPending }
}

/** Open or closed to new members. */
function MembershipBadge({ org }: { org: { accepting_members?: boolean } }) {
  return isOpen(org)
    ? <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Open for Members</span>
    : <span className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-ink-50 px-2 py-0.5 text-[10px] font-semibold text-ink-600"><span className="h-1.5 w-1.5 rounded-full bg-ink-400" />Membership Closed</span>
}

// ── Org Detail Modal ───────────────────────────────────────────────────────────
function OrgDetailModal({ orgId, onClose, onJoin, onManage, viewer }: { orgId: number; onClose: () => void; onJoin: (o: { id: number; name: string }) => void; onManage: (id: number) => void; viewer: Viewer }) {
  const del = useDeleteMyOrg(onClose)
  const { data: org, isLoading } = useQuery<OrgDetail>({
    queryKey: ['org-detail', orgId],
    queryFn: () => apiClient.get(`/youth-orgs/${orgId}/`).then(r => r.data),
  })

  // one look for every section: a small capital title, then text of one size
  const Section = ({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) => (
    <section className="border-t border-ink-100 pt-5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
  const Fact = ({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: React.ReactNode }) => (
    <div className="flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600"><Icon size={16} /></span>
      <div className="min-w-0">
        <p className="text-xs text-ink-500">{label}</p>
        <div className="text-sm font-semibold leading-5 text-ink-900">{children}</div>
      </div>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        {isLoading ? (
          <div className="p-10 text-center text-ink-500">Loading…</div>
        ) : org ? (
          <>
            {/* Header: stays in place, the content below scrolls under it */}
            <div className={cn('relative shrink-0 bg-gradient-to-br px-6 pb-6 pt-6 text-white', accentOf(org).header)}>
              <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 transition-colors hover:bg-white/25">
                <X size={16} />
              </button>
              <div className="flex items-start gap-4 pr-10">
                {org.logo_url ? (
                  <img src={org.logo_url} alt={org.name} className="h-14 w-14 shrink-0 rounded-2xl border-2 border-white/30 object-cover" />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-white/30 bg-white/20"><Users size={26} className="text-white" /></div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-extrabold leading-snug">{org.name}{org.acronym ? <span className="ml-2 text-base font-bold text-white/80">({org.acronym})</span> : null}</h2>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold">{SUBCLASS_LABELS[org.sub_classification] ?? 'Youth Organization'}</span>
                    <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold">{CLASS_LABELS[org.classification] ?? org.classification}</span>
                    {org.is_compliant && (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-400/30 px-2.5 py-1 text-[11px] font-semibold"><CheckCheck size={11} /> Compliant</span>
                    )}
                    {org.is_demo && <span className="rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide">DEMO ONLY – not an officially registered organization</span>}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Key facts */}
              <div className="grid gap-x-6 gap-y-4 rounded-2xl border border-ink-100 bg-ink-50/50 p-4 sm:grid-cols-2">
                <Fact icon={Award} label="Verification">
                  <p>{REG_LABELS[org.registration_category] ?? org.registration_category}</p>
                  {org.org_kind_display && <p className="mt-0.5 text-xs font-normal text-ink-600">NYC / YORP: {org.nyc_registered ? 'registered (confirmed by NYC)' : 'not registered yet (separate from LYDO local registration)'}</p>}
                  {org.advocacy && <p className="mt-0.5 whitespace-pre-line break-words text-xs font-normal text-ink-600">Advocacy: {org.advocacy}{org.primary_center_label ? ` · ${org.primary_center_label}` : ''}</p>}
                  {org.registration_number && <p className="mt-0.5 text-xs font-normal text-ink-600">Registration no. <span className="font-mono font-semibold">{org.registration_number}</span></p>}
                  {org.registration_valid_until && <p className="text-xs font-normal text-ink-600">Valid until {new Date(org.registration_valid_until).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>}
                </Fact>
                {org.barangay && (
                  <Fact icon={MapPin} label="Barangay">
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${org.barangay.replace(/\s*\(Poblacion\)/, '')}, Lucena City, Quezon, Philippines`)}`} target="_blank" rel="noopener noreferrer"
                      className="font-semibold text-primary-700 underline decoration-primary-300 underline-offset-2 hover:text-primary-900" title="Open in Google Maps">
                      {org.barangay}
                    </a>
                    <span className="mt-0.5 block text-xs font-normal text-ink-500">Tap to see it on the map</span>
                  </Fact>
                )}
                {org.contact_person && <Fact icon={Users} label="Key officer / contact person">{org.contact_person}</Fact>}
                {org.contact_email && <Fact icon={Mail} label="Email"><a href={'mailto:' + org.contact_email} className="break-all text-primary-700 hover:underline">{org.contact_email}</a></Fact>}
                {org.contact_phone && <Fact icon={Phone} label="Phone"><a href={'tel:' + org.contact_phone} className="text-primary-700 hover:underline">{org.contact_phone}</a></Fact>}
              </div>

              {(org.description || org.mission) && (
                <Section title="About">
                  {org.description && <p className="text-sm leading-6 text-ink-700">{org.description}</p>}
                  {org.mission && (
                    <>
                      <h4 className="mb-1 mt-3 text-sm font-bold text-ink-900">Mission and objectives</h4>
                      <p className="whitespace-pre-line text-sm leading-6 text-ink-700">{org.mission}</p>
                    </>
                  )}
                </Section>
              )}

              {(org.source_url || org.registration_category === 'not_registered') && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-[13px] leading-5 text-ink-700">
                  {org.registration_category === 'not_registered' && (
                    <>
                      <p className="font-bold text-ink-900">Not yet confirmed by LYDO</p>
                      <p className="mt-0.5">This listing is for information only and may change once LYDO confirms the details.</p>
                    </>
                  )}
                  {org.source_url && (
                    <p className={org.registration_category === 'not_registered' ? 'mt-2' : ''}>
                      <span className="font-bold text-ink-900">Source: </span>
                      <a href={org.source_url} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-primary-700 underline">{org.source_url}</a>
                    </p>
                  )}
                </div>
              )}

              {(org.officers?.length ?? 0) > 0 && (
                <Section title="Officers">
                  <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    {org.officers!.map(o => (
                      <li key={o.id}>
                        <p className="text-sm font-semibold leading-5 text-ink-900">{o.name}</p>
                        <p className="text-xs text-ink-500">{o.position_label}{!o.is_public && <span className="ml-1.5 rounded-full bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600">Private</span>}</p>
                      </li>
                    ))}
                  </ul>
                  {org.can_manage && <p className="mt-2 text-xs text-ink-500">Officers marked Private are visible only to you and LYDO.</p>}
                </Section>
              )}

              {/* Membership: how this organization takes members (the organization decides) */}
              <Section title="How to join" aside={org.not_approved ? undefined : <MembershipBadge org={org} />}>
                <div className="space-y-3">
                  <p className="text-[13px] leading-5 text-ink-600">LYDO registers and verifies youth organizations. Membership is decided by <strong className="text-ink-800">the organization itself</strong>, not by LYDO.</p>
                  {org.membership_requirements && (
                    <div>
                      <h4 className="mb-0.5 text-sm font-bold text-ink-900">Requirements</h4>
                      <p className="whitespace-pre-line text-sm leading-6 text-ink-700">{org.membership_requirements}</p>
                    </div>
                  )}
                  {org.how_to_join && (
                    <div>
                      <h4 className="mb-0.5 text-sm font-bold text-ink-900">Steps</h4>
                      <p className="whitespace-pre-line text-sm leading-6 text-ink-700">{org.how_to_join}</p>
                    </div>
                  )}
                  {org.facebook_url && (
                    <div className="flex flex-wrap gap-2">
                      <a href={org.facebook_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-[#1877F2]/30 px-3.5 py-1.5 text-xs font-semibold text-[#1877F2] hover:bg-[#1877F2]/5">Facebook page</a>
                    </div>
                  )}
                  {!org.can_manage && <MembershipPanel org={org} onJoin={onJoin} />}
                  {org.can_manage ? (
                    <div className="space-y-2">
                      <p className="inline-flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-800"><ShieldCheck size={12} /> Your Organization</p>
                      <button type="button" onClick={() => onManage(org.id)} className="btn-primary w-full">Manage Organization</button>
                      <Link to="/my-organizations" onClick={onClose} className="btn-secondary flex w-full items-center justify-center gap-1.5"><Users size={15} /> Member applications: you decide who joins</Link>
                      <button type="button" disabled={del.pending} onClick={() => del.ask({ id: org.id, name: org.name }, org.status)}
                        className="w-full rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">Delete this organization…</button>
                    </div>
                  ) : (org.not_approved || org.my_membership) ? null : !isOpen(org) ? (
                    <p className="rounded-xl bg-ink-50 p-3 text-center text-sm font-semibold text-ink-600">Membership is closed right now.</p>
                  ) : org.application_mode === 'external' && org.external_apply_url ? (
                    <a href={org.external_apply_url} target="_blank" rel="noopener noreferrer" className="btn-primary flex w-full items-center justify-center gap-1.5">
                      Apply / Join via the organization&apos;s link <ExternalLink size={14} />
                    </a>
                  ) : org.application_mode === 'contact' ? (
                    org.how_to_join ? null : <p className="rounded-xl bg-primary-50 p-3 text-[13px] leading-5 text-primary-900">To join, please contact the organization directly using the details above.</p>
                  ) : (
                    <>
                      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
                        {org.has_officer_reviewer === false
                          ? 'You can apply here in LYDOP. This organization has no officer account in LYDOP yet, so LYDO will pass your application on to the organization. LYDO does not approve memberships.'
                          : 'You can apply here in LYDOP. The officers of this organization review your application and decide whether to approve it. LYDO does not approve memberships.'}
                      </p>
                      <button type="button" onClick={() => onJoin({ id: org.id, name: org.name })} className="btn-primary w-full">Apply for membership in LYDOP</button>
                    </>
                  )}
                </div>
              </Section>
              {org.can_manage && <div className="-mx-6 border-t border-ink-100 pt-2"><OrgApplicationsPanel orgId={org.id} /></div>}

              <Section title={org.accomplishments.length > 0 ? 'Activities & accomplishments (' + org.accomplishments.length + ')' : 'Activities & accomplishments'}>
                {org.accomplishments.length === 0 ? (
                  <p className="text-sm text-ink-400">No activities recorded yet.</p>
                ) : (
                  <div className="space-y-3">
                    {org.accomplishments.map(a => (
                      <div key={a.id} className="flex gap-3">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-50"><Award size={14} className="text-accent-600" /></span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-5 text-ink-900">{a.title}</p>
                          {a.date_achieved && (
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-400"><Calendar size={11} />{new Date(a.date_achieved).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
                          )}
                          {a.description && <p className="mt-1 text-[13px] leading-5 text-ink-600">{a.description}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            </div>
          </>
        ) : (
          <div className="p-10 text-center text-ink-500">Organization not found.</div>
        )}
      </div>
    </div>
  )
}

// ── Submission Form Modal ──────────────────────────────────────────────────────
const CLASSIFICATIONS = [
  { value: 'school_based',    label: 'School-Based' },
  { value: 'community_based', label: 'Community-Based' },
  { value: 'faith_based',     label: 'Faith-Based' },
]
const SUBCLASSIFICATIONS = [
  { value: 'youth_org',     label: 'Youth Organization (15–30)' },
  { value: 'youth_serving', label: 'Youth Serving Organization (Mixed Ages)' },
]
const REG_CATS = [
  { value: 'lydo',           label: 'LYDO Registered' },
  { value: 'nyc',            label: 'NYC Registered' },
  { value: 'not_registered', label: 'Not Yet Registered' },
]

const STATUS_CONFIG = {
  pending:  { label: 'Pending Verification', icon: Clock,        cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  approved: { label: 'Approved for local registration', icon: CheckCircle2, cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  rejected: { label: 'Rejected',     icon: Ban,          cls: 'text-red-700 bg-red-50 border-red-200' },
}

/** The documents LYDO needs for YORP registration, with an upload button for each. */
function RequirementChecklist({ org }: { org: MySubmission }) {
  const qc = useQueryClient()
  const [uploadingId, setUploadingId] = useState<number | null>(null)
  const reqs = org.requirements ?? []
  const done = reqs.filter(r => r.is_submitted).length
  const locked = org.status === 'rejected'

  const upload = useMutation({
    mutationFn: ({ reqId, file }: { reqId: number; file: File }) => {
      const fd = new FormData()
      fd.append('file', file)
      return apiClient.post(`/youth-orgs/${org.id}/requirements/${reqId}/upload/`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
    },
    onMutate: ({ reqId }) => setUploadingId(reqId),
    onSuccess: () => {
      toast.success('Document uploaded.')
      qc.invalidateQueries({ queryKey: ['my-org-submissions'] })
    },
    onError: (err: any) => {
      const d = err?.response?.data
      toast.error(d?.file?.[0] ?? d?.detail ?? 'Upload failed. Please try again.')
    },
    onSettled: () => setUploadingId(null),
  })

  if (reqs.length === 0) return null
  return (
    <div className="mt-3 border-t border-ink-100 pt-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-ink-700">Required documents</p>
        <span className="text-xs text-ink-500">{done} of {reqs.length} submitted</span>
      </div>
      <div className="h-1.5 bg-ink-100 rounded-full overflow-hidden mb-3">
        <div className="h-full bg-green-500 transition-all" style={{ width: `${(done / reqs.length) * 100}%` }} />
      </div>
      <ul className="space-y-2">
        {reqs.map(r => (
          <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 min-w-0">
              {r.is_submitted
                ? <CheckCircle2 size={15} className="text-green-600 flex-shrink-0" />
                : <Clock size={15} className="text-amber-500 flex-shrink-0" />}
              <span className="truncate text-ink-800">{r.name}</span>
            </span>
            {!locked && (
              <label className={cn('btn-secondary btn-sm text-xs cursor-pointer flex-shrink-0', uploadingId === r.id && 'opacity-60 pointer-events-none')}>
                {uploadingId === r.id ? 'Uploading…' : r.is_submitted ? 'Replace PDF' : 'Upload PDF'}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={e => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    if (file.size > 10 * 1024 * 1024) { toast.error('File must be 10 MB or smaller.'); return }
                    upload.mutate({ reqId: r.id, file })
                  }}
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ink-400 mt-2">PDF only, up to 10 MB each.</p>
    </div>
  )
}

/** What the leader submitted, read-only: shown on a rejected organization so they can see what was sent before deleting or registering again. */
function SubmittedDetails({ id }: { id: number }) {
  const { data: o, isLoading } = useQuery<{
    name: string; acronym: string; classification: string; sub_classification: string; barangay: string; description: string
    contact_person: string; contact_email: string; contact_phone: string; my_position: string; mission: string
    officers: { id: number; position_label: string; name: string; is_public: boolean }[]
  }>({ queryKey: ['manage-org', id], queryFn: () => apiClient.get(`/youth-orgs/${id}/manage/`).then(r => r.data) })
  if (isLoading) return <p className="mt-2 text-xs text-ink-500">Loading the details…</p>
  if (!o) return null
  const rows: [string, string | undefined][] = [
    ['Organization name', o.name + (o.acronym ? ` (${o.acronym})` : '')],
    ['Classification', CLASS_LABELS[o.classification] ?? o.classification],
    ['Type', SUBCLASS_LABELS[o.sub_classification] ?? o.sub_classification],
    ['Barangay', o.barangay],
    ['Your position', o.my_position],
    ['Contact person', o.contact_person],
    ['Email', o.contact_email],
    ['Phone', o.contact_phone],
  ]
  return (
    <div className="mt-2 rounded-xl border border-ink-100 bg-ink-50/50 p-3 text-sm">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-500">What you submitted</p>
      <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink-500">{k}</dt><dd className="break-words font-medium text-ink-800">{v}</dd></div>
        ))}
      </dl>
      {o.description && <p className="mt-2 whitespace-pre-line text-ink-700"><span className="text-ink-500">Description: </span>{o.description}</p>}
      {o.officers.length > 0 && (
        <div className="mt-2">
          <p className="text-ink-500">Officers</p>
          <ul className="mt-0.5 space-y-0.5">
            {o.officers.map(x => <li key={x.id} className="text-ink-800"><span className="font-medium">{x.name}</span> <span className="text-xs text-ink-500">· {x.position_label}</span></li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

function MySubmissions({ onManage }: { onManage: (id: number) => void }) {
  const del = useDeleteMyOrg()
  const { data: subs = [] } = useQuery<MySubmission[]>({
    queryKey: ['my-org-submissions'],
    queryFn: () => apiClient.get('/youth-orgs/my-submissions/').then(r => {
      const d = r.data; return Array.isArray(d) ? d : (d.results ?? [])
    }).catch(() => []),
  })
  if (subs.length === 0) return null

  return (
    <section aria-label="Your organization" className="space-y-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink-900"><ShieldCheck size={18} className="text-primary-600" /> {subs.length === 1 ? 'Your Organization' : 'Your Organizations'}</h2>
      {subs.map(s => {
        const cfg = STATUS_CONFIG[s.status] ?? STATUS_CONFIG.pending
        const Icon = cfg.icon
        const waiting = s.pending_applications ?? 0
        const look = accentOf({ accent: s.accent, classification: s.classification })   // the colour of this organization, the same as in the list below
        return (
          <div key={s.id} className={cn('relative overflow-hidden rounded-3xl border border-l-[6px] p-5 shadow-md', look.card)}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={cn('font-display text-lg font-bold leading-snug', look.name.split(' ')[0])}>{s.name}</p>
                <p className="mt-0.5 text-xs font-medium text-ink-500">{s.barangay} · {CLASS_LABELS[s.classification]}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold', cfg.cls)}>
                  <Icon size={12} /> {cfg.label}
                </span>
                {/* Delete is kept out of the way: it is in this menu, not a button next to the others */}
                <details className="relative [&_summary::-webkit-details-marker]:hidden">
                  <summary className="grid h-8 w-8 cursor-pointer list-none place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label="More options"><MoreVertical size={16} /></summary>
                  <div className="absolute right-0 z-10 mt-1 w-52 rounded-xl border border-ink-100 bg-white p-1 shadow-xl">
                    <button type="button" disabled={del.pending} onClick={e => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; del.ask({ id: s.id, name: s.name }, s.status) }}
                      className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">Delete this organization</button>
                  </div>
                </details>
              </div>
            </div>
            {s.admin_notes && (
              <p className="mt-3 rounded-xl bg-white/80 px-3 py-2 text-xs text-ink-700 ring-1 ring-ink-100">{s.admin_notes}</p>
            )}
            {s.status === 'pending' && <p className="mt-2 text-xs text-ink-500">Visible only to you and LYDO until it is verified.</p>}
            {s.status === 'rejected' && <SubmittedDetails id={s.id} />}
            {s.status === 'approved' && waiting > 0 && (
              <Link to="/my-organizations" className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900 hover:bg-amber-100">
                <span>{waiting} {waiting === 1 ? 'person is' : 'people are'} waiting for your decision</span>
                <span className="text-xs underline">Decide</span>
              </Link>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {s.org_kind && <Link to="/yorp-registration" className={cn('inline-flex items-center rounded-xl px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition', look.button.split(' ').filter(c => !c.startsWith('group-')).join(' '), 'hover:brightness-110')}>Registration status</Link>}
              {s.status !== 'rejected' && <button type="button" onClick={() => onManage(s.id)} className="btn-secondary btn-sm">Manage Organization</button>}
              {s.status === 'approved' && (
                <Link to="/my-organizations" className="btn-secondary btn-sm">
                  {plural(waiting || 2, 'Member application')}{waiting > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[11px] font-extrabold text-white">{waiting}</span>}
                </Link>
              )}
            </div>
            {s.status !== 'rejected' && s.requirements.length > 0 && <RequirementChecklist org={s} />}
          </div>
        )
      })}
    </section>
  )
}

const FILTER_TABS = [
  { value: '',               label: 'All' },
  { value: 'community_based', label: 'Community' },
  { value: 'school_based',    label: 'School' },
  { value: 'faith_based',     label: 'Faith' },
]

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function OrgDirectoryPage() {
  const [search, setSearch] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [joinOrg, setJoinOrg] = useState<{ id: number; name: string } | null>(null)
  const [barangay, setBarangay] = useState('')
  const [openOnly, setOpenOnly] = useState(false)
  const [params, setParams] = useSearchParams()

  const auth = useAuthStore()
  const viewer: Viewer = {
    isLeader: auth.user?.youth_type === 'youth_org_leader',
    isSK: auth.user?.youth_type === 'sk',
    barangay: (auth.user?.profile?.barangay ?? '').trim().toLowerCase(),
  }
  const [manageId, setManageId] = useState<number | null>(null)
  const [mineOnly, setMineOnly] = useState(false)
  const inMyBarangay = (o: { barangay: string }) => !!viewer.barangay && o.barangay.trim().toLowerCase() === viewer.barangay
  const { data: verification } = useQuery<{ is_verified: boolean }>({
    queryKey: ['verification-status'],
    queryFn: () => apiClient.get('/verification/').then(r => r.data).catch(() => ({ is_verified: false })),
    enabled: !!auth.isAuthenticated,
  })
  const isVerified = verification?.is_verified ?? false

  const { data: orgs = [], isLoading, isError, refetch } = useQuery<YouthOrg[]>({
    queryKey: ['youth-orgs-directory'],
    queryFn: () =>
      apiClient.get('/youth-orgs/').then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? [])
      }),
  })

  // a link such as /organizations?org=5&join=1 (also what the sign-in page returns to) opens that organization,
  // and the apply form once the person is signed in
  useEffect(() => {
    const id = Number(params.get('org'))
    if (id) {
      setSelectedId(id)
      if (auth.isAuthenticated) clearRememberedNext()
      if (params.get('join') === '1' && auth.isAuthenticated) setJoinOrg({ id, name: orgs.find(o => o.id === id)?.name ?? 'this organization' })
      if (params.get('join') !== '1' || auth.isAuthenticated) setParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, auth.isAuthenticated])

  // every barangay of the city (from the SK directory, which is public), plus any other place an organization named
  const { data: cityBarangays = [] } = useQuery<string[]>({
    queryKey: ['barangay-names'],
    queryFn: () => apiClient.get('/sk-requirements/barangays/').then(r => (Array.isArray(r.data) ? r.data : r.data.results ?? []).map((b: { barangay_name: string }) => b.barangay_name)).catch(() => []),
    staleTime: 1000 * 60 * 30,
  })
  const barangays = useMemo(
    () => [...new Set([...cityBarangays, ...orgs.map(o => o.barangay)].filter(Boolean))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })),
    [cityBarangays, orgs],
  )

  const directoryOrgs = orgs.filter(o => o.sub_classification !== 'sk_council' && !o.not_approved)

  const filtered = orgs.filter(o => {
    if (o.sub_classification === 'sk_council') return false
    if (classFilter && o.classification !== classFilter) return false
    if (barangay && o.barangay !== barangay) return false
    if (openOnly && !isOpen(o)) return false
    if (mineOnly && !(viewer.isSK ? inMyBarangay(o) : o.is_mine)) return false
    if (!search) return true
    const q = search.toLowerCase()
    return o.name.toLowerCase().includes(q) || o.barangay.toLowerCase().includes(q) || (o.acronym ?? '').toLowerCase().includes(q)
  })

  return (
    <div className="space-y-6">
      {selectedId && <OrgDetailModal orgId={selectedId} onClose={() => setSelectedId(null)} onJoin={o => setJoinOrg(o)} onManage={id => { setSelectedId(null); setManageId(id) }} viewer={viewer} />}
      {manageId && <ManageOrganization orgId={manageId} onClose={() => setManageId(null)} />}
      {joinOrg && <JoinFlow org={joinOrg} onClose={() => setJoinOrg(null)} />}

      {/* Hero: what this page is, three numbers, and the one thing most people come to do */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 p-7 text-white shadow-xl shadow-primary-900/15 sm:p-9">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-10 h-72 w-72 rounded-full bg-accent-400/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="eyebrow-on-dark mb-2 flex items-center gap-1.5"><Building2 size={13} /> Youth organizations</p>
            <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">Youth Organizations of Lucena</h1>
            <p className="mt-2 text-base text-primary-100">Find a group, join it, or register your own.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              {[
                [directoryOrgs.length, plural(directoryOrgs.length, 'Registered organization')],
                [directoryOrgs.filter(isOpen).length, 'Open for members'],
                [new Set(directoryOrgs.map(o => o.barangay).filter(Boolean)).size, plural(new Set(directoryOrgs.map(o => o.barangay).filter(Boolean)).size, 'Barangay reached', 'Barangays reached')],
              ].map(([n, l]) => (
                <div key={String(l)} className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur">
                  <p className="font-display text-2xl font-extrabold leading-none text-accent-300">{n}</p>
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-primary-100">{l}</p>
                </div>
              ))}
            </div>
          </div>
          {auth.isAuthenticated && (
            isVerified ? (
              <Link to="/yorp-registration" className="inline-flex items-center gap-2 rounded-full bg-accent-400 px-5 py-3 text-sm font-extrabold text-primary-900 shadow-lg shadow-black/20 transition hover:bg-accent-300 hover:-translate-y-0.5">
                <Plus size={16} /> Register an organization
              </Link>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-300/40 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-100">
                <ShieldCheck size={14} />
                <span>Verify your ID to register an organization</span>
              </div>
            )
          )}
        </div>
        <details className="relative mt-5 text-sm text-primary-100 [&_summary::-webkit-details-marker]:hidden">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-primary-100 underline decoration-white/30 underline-offset-4 hover:text-white">
            <HelpCircle size={14} /> What does "LYDO Registered" mean?
          </summary>
          <div className="mt-3 max-w-2xl rounded-2xl border border-white/15 bg-white/10 p-4 text-xs leading-5 backdrop-blur">
            <p><strong className="text-white">LYDO Registered (local)</strong> means the Lucena City LYDO checked the organization's documents and registered it locally. It is not the same as registration with the National Youth Commission (NYC / YORP), which is shown separately and only when NYC confirmed it.</p>
            <p className="mt-2"><strong className="text-white">To join,</strong> follow how each organization takes members: on its own link, by contacting it, or right here in LYDOP.</p>
          </div>
        </details>
      </header>

      {/* Your organization comes first, so the leader sees what is waiting */}
      {auth.isAuthenticated && <MySubmissions onManage={setManageId} />}

      <div className="flex flex-col lg:flex-row gap-6">
        <div className="flex-1 min-w-0 space-y-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input
              type="text"
              placeholder="Search by organization name or barangay…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="input pl-9"
            />
          </div>

          {/* Classification filter chips */}
          <div className="flex gap-2 flex-wrap">
            {FILTER_TABS.map(tab => (
              <button
                key={tab.value}
                onClick={() => setClassFilter(tab.value)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors',
                  classFilter === tab.value
                    ? 'bg-primary-700 text-white border-primary-700'
                    : 'bg-white text-ink-600 border-ink-200 hover:border-primary-300 hover:text-primary-700',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" role="switch" aria-checked={openOnly} onClick={() => setOpenOnly(v => !v)}
              className={cn('inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                openOnly ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-300')}>
              <span className={cn('relative h-4 w-7 rounded-full transition-colors', openOnly ? 'bg-emerald-500' : 'bg-ink-300')}>
                <span className={cn('absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all', openOnly ? 'left-3.5' : 'left-0.5')} />
              </span>
              Open for Members only
            </button>
            {(viewer.isSK && viewer.barangay) || viewer.isLeader ? (
              <button type="button" role="switch" aria-checked={mineOnly} onClick={() => setMineOnly(v => !v)}
                className={cn('inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                  mineOnly ? 'border-primary-300 bg-primary-50 text-primary-800' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-300')}>
                {viewer.isSK ? 'In my barangay only' : 'My organizations only'}
              </button>
            ) : null}
            {barangays.length > 1 && (
              <select className="input w-auto text-sm" value={barangay} onChange={e => setBarangay(e.target.value)} aria-label="Filter by barangay">
                <option value="">All barangays</option>
                {barangays.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            )}
          </div>

          <p className="text-xs text-ink-500">
            {isLoading ? 'Loading…' : `${filtered.length} organization${filtered.length !== 1 ? 's' : ''} found`}
          </p>

          {isLoading ? (
            <div className="space-y-3">
              {[1,2,3].map(i => <div key={i} className="skeleton h-24 w-full rounded-xl" />)}
            </div>
          ) : isError ? (
            <QueryError onRetry={() => refetch()} />
          ) : filtered.length === 0 ? (
            <div className="card p-12 text-center text-ink-500">
              <Building2 size={36} className="mx-auto mb-3 opacity-30" />
              <p>No organizations found.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map(org => (
                <div
                  key={org.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(org.id)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(org.id) } }}
                  className={cn('w-full rounded-3xl border border-l-[6px] shadow-sm p-5 hover:shadow-xl hover:-translate-y-1 transition-all duration-200 text-left group cursor-pointer', accentOf(org).card)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-4 min-w-0">
                      {org.logo_url ? (
                        <img src={org.logo_url} alt={org.name} className="h-16 w-16 flex-shrink-0 rounded-2xl border-2 border-white bg-white object-cover shadow-md ring-1 ring-ink-100" />
                      ) : (
                        <div className={cn('flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br shadow-lg', accentOf(org).tile)}>
                          <Users size={28} className="text-white" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className={cn('font-display text-lg font-bold leading-snug transition-colors', accentOf(org).name)}>{org.name}{org.acronym ? <span className="font-semibold text-ink-500"> ({org.acronym})</span> : null}</h3>
                          {org.local_registered && <span title="Registered locally with LYDO"><CheckCircle2 size={16} className="text-emerald-500" /></span>}
                        </div>
                        {/* What it is and what it works on */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${org.barangay.replace(/\s*\(Poblacion\)/, '')}, Lucena City, Quezon, Philippines`)}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-bold text-primary-800 ring-1 ring-primary-200 hover:bg-primary-50" title="Open in Google Maps">
                            <MapPin size={12} /> {org.barangay || 'Lucena City'}
                          </a>
                          <span className={cn('badge text-[11px]', CLASS_COLORS[org.classification] ?? 'badge-gray')}>{CLASS_LABELS[org.classification] ?? org.classification}</span>
                          {org.org_kind_display && <span className="badge badge-gray text-[11px]">{org.org_kind_display}</span>}
                          {org.advocacy && <span title={org.advocacy} className="inline-flex max-w-full items-center gap-1 rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-800 ring-1 ring-violet-200"><Target size={11} className="shrink-0" /> <span className="line-clamp-1 break-all">{org.advocacy}</span></span>}
                          {org.primary_center_label && org.primary_center_label.trim().toLowerCase() !== (org.advocacy ?? '').trim().toLowerCase() && <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-800 ring-1 ring-sky-200"><Sparkles size={11} /> {org.primary_center_label}</span>}
                        </div>
                        {/* Where it stands */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className={cn('badge text-[10px]', REG_COLORS[org.registration_category] ?? 'badge-gray')}>{REG_LABELS[org.registration_category] ?? org.registration_category}</span>
                          {!org.not_approved && <MembershipBadge org={org} />}
                          {org.is_demo && <span className="inline-flex rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-red-700">Demo only – not an officially registered organization</span>}
                          {org.not_approved && <span className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-800"><XCircle size={10} /> Not approved by LYDO</span>}
                          {org.is_mine && <span className="inline-flex items-center gap-1 rounded-full border border-primary-300 bg-primary-50 px-2 py-0.5 text-[10px] font-bold text-primary-800"><ShieldCheck size={10} /> Your Organization</span>}
                          {viewer.isSK && inMyBarangay(org) && <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"><MapPin size={10} /> In your barangay</span>}
                        </div>
                        {org.description && (
                          <p className="mt-3 line-clamp-2 text-sm leading-6 text-ink-700">{org.description}</p>
                        )}
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <span className={cn('rounded-full px-5 py-2 text-xs font-bold text-white shadow-md', accentOf(org).button)}>View Profile</span>
                          {org.is_mine ? (
                            <button type="button" onClick={e => { e.stopPropagation(); setManageId(org.id) }}
                              className="rounded-full border-2 border-primary-300 bg-primary-50 px-4 py-1.5 text-xs font-bold text-primary-800 hover:border-primary-500">
                              Manage Organization
                            </button>
                          ) : org.my_membership && !org.not_approved ? (
                            <MembershipChip org={org} />
                          ) : org.not_approved ? null : isOpen(org) && org.application_mode === 'external' && org.external_apply_url ? (
                            <a href={org.external_apply_url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-full border-2 border-primary-200 bg-white px-4 py-1.5 text-xs font-bold text-primary-700 hover:border-primary-400">
                              Apply via link <ExternalLink size={12} />
                            </a>
                          ) : isOpen(org) && (org.application_mode ?? 'in_app') === 'in_app' ? (
                            <button type="button" onClick={e => { e.stopPropagation(); setJoinOrg({ id: org.id, name: org.name }) }}
                              className="rounded-full border-2 border-primary-200 bg-white px-4 py-1.5 text-xs font-bold text-primary-700 hover:border-primary-400">
                              Apply in LYDOP
                            </button>
                          ) : (
                            <button type="button" onClick={e => { e.stopPropagation(); setSelectedId(org.id) }}
                              className="rounded-full border-2 border-primary-200 bg-white px-4 py-1.5 text-xs font-bold text-primary-700 hover:border-primary-400">
                              Contact Org
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} className="text-ink-300 group-hover:text-primary-500 transition-colors flex-shrink-0 mt-1" />
                  </div>
                </div>
              ))}
            </div>
          )}

        </div>

        <div className="w-full lg:w-72 flex-shrink-0">
          <OrgCalendarWidget title="Organization Events and Activities" />
        </div>
      </div>
    </div>
  )
}
