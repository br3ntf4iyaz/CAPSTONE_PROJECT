import { plural } from '@/utils/plural'
import { useParams, useNavigate, Navigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Award, Building2, Facebook, Mail, Heart, MapPin, MessageSquare, Shield, ShieldCheck, Tag, UserRound, CheckCircle2 } from 'lucide-react'
import apiClient from '@/api/client'
import { useAuthStore } from '@/store/authStore'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { CommunityFeed } from './hubs/CommunityHubPage'
import PhotoViewer from '@/components/ui/PhotoViewer'
import { useState } from 'react'

interface PublicProfile {
  id: number
  name: string
  avatar_url: string | null
  account_type: string
  is_staff_account: boolean
  is_verified: boolean
  is_own: boolean
  barangay: string
  bio: string
  sk_position: string
  skills: string[]
  interests: string[]
  member_since: string
  badges: { id: number; name: string; category: string; icon: string | null; earned_at: string }[]
  posts_count: number
  contact: { designation: string; office: string; location: string; facebook_url: string; email: string } | null
}

/**
 * Somebody else's My Space, as the rest of LYDOP sees it. It shows only what the person already shows in the Community Feed:
 * name, photo, account type, barangay, bio, skills, interests, badges and the posts this reader may see. Nothing private is ever sent by the
 * server (no email, phone, birthdate, documents or settings), and looking at a profile never gives any access to the account.
 * The same page is used in the youth portal (/people/:id) and in the admin portal (/admin/people/:id).
 */
export default function PublicProfilePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const auth = useAuthStore()
  const [viewing, setViewing] = useState(false)
  const admin = auth.user?.role === 'lgu_admin' || auth.user?.role === 'super_admin'
  const userId = Number(id)

  const { data: p, isLoading, isError, error, refetch } = useQuery<PublicProfile>({
    queryKey: ['public-profile', userId],
    enabled: Number.isFinite(userId) && userId > 0,
    retry: false,
    queryFn: () => apiClient.get(`/auth/users/${userId}/public/`).then(r => r.data),
  })

  if (!Number.isFinite(userId) || userId <= 0) return <Navigate to={admin ? '/admin/community' : '/community'} replace />
  if (isLoading) return <PageSpinner />
  if ((error as any)?.response?.status === 404) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-ink-200 bg-white p-8 text-center">
        <UserRound size={34} className="mx-auto text-ink-300" />
        <p className="mt-3 font-display text-lg font-bold text-ink-900">This profile is not available</p>
        <p className="mt-1 text-sm text-ink-500">The account may have been removed.</p>
        <button onClick={() => navigate(-1)} className="btn-secondary btn-sm mt-4">Go back</button>
      </div>
    )
  }
  if (isError || !p) return <QueryError onRetry={() => refetch()} />
  // your own page is the real My Space, with everything you can edit
  if (p.is_own) return <Navigate to={admin ? '/admin/my-space' : '/profile'} replace />

  return (
    <div className="space-y-6">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-primary-700">
        <ArrowLeft size={15} /> Back
      </button>

      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 text-white shadow-xl shadow-primary-900/20">
        <div className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
        <div aria-hidden className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-accent-400/25 blur-3xl" />
        <div className="relative flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:p-10">
          <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
            {p.avatar_url ? (
              <button type="button" onClick={() => setViewing(true)} aria-label="View photo" title="View photo"
                className="block h-28 w-28 shrink-0 cursor-zoom-in overflow-hidden rounded-3xl border-4 border-white/90 bg-gray-100 shadow-2xl shadow-black/30 sm:h-36 sm:w-36">
                <img src={p.avatar_url} alt={p.name} className="h-full w-full object-cover" />
              </button>
            ) : (
              <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-3xl border-4 border-white/90 bg-primary-100 shadow-2xl shadow-black/30 sm:h-36 sm:w-36">
                <UserRound size={40} className="text-primary-500" />
              </div>
            )}
            {viewing && p.avatar_url && <PhotoViewer src={p.avatar_url} alt={p.name} onClose={() => setViewing(false)} />}
            <div className="min-w-0">
              <p className="eyebrow-on-dark mb-2">My Space</p>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tighter2 break-words sm:text-5xl">{p.name}</h1>
                {p.is_verified && !p.is_staff_account && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-3 py-1 text-sm font-bold text-emerald-200 backdrop-blur-sm">
                    <ShieldCheck size={14} /> Verified
                  </span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className={p.is_staff_account
                  ? 'inline-flex items-center gap-1 rounded-full border border-accent-300/50 bg-accent-400/25 px-3 py-1 text-xs font-bold text-accent-200'
                  : 'rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm'}>
                  {p.is_staff_account && <Shield size={11} className="mr-1 inline" />}{p.is_staff_account ? 'LYDO Administrator' : p.account_type}
                </span>
                {p.barangay && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm"><MapPin size={11} /> {p.barangay}</span>
                )}
                {p.sk_position && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-accent-300/40 bg-accent-400/20 px-3 py-1 text-xs font-semibold text-accent-200"><Shield size={11} /> {p.sk_position}</span>
                )}
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm">
                  Member since {new Date(p.member_since).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })}
                </span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {[...(p.is_staff_account ? [] : [{ label: plural(p.badges.length, 'Badge'), value: p.badges.length }]), { label: plural(p.posts_count, 'Post'), value: p.posts_count }].map(st => (
              <div key={st.label} className="min-w-[6.5rem] rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
                <p className="font-display text-3xl font-extrabold leading-none">{st.value}</p>
                <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary-100">{st.label}</p>
              </div>
            ))}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-5">
          {/* LYDO admins: where to find the office, so anybody can reach LYDO in person */}
          {p.contact && (
            <div className="card border-t-4 border-t-primary-500 p-5">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-800"><Building2 size={16} className="text-primary" /> Contact LYDO</h3>
              <dl className="space-y-3 text-sm">
                {p.contact.designation && <div><dt className="text-xs text-gray-400">Designation</dt><dd className="text-gray-800">{p.contact.designation}</dd></div>}
                <div><dt className="text-xs text-gray-400">Office</dt><dd className="text-gray-800">{p.contact.office || 'Not yet provided'}</dd></div>
                <div>
                  <dt className="text-xs text-gray-400">Location</dt>
                  <dd className="text-gray-800">
                    {p.contact.location
                      ? <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.contact.location)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1.5 hover:text-primary-700 hover:underline"><MapPin size={14} className="mt-0.5 shrink-0" /> {p.contact.location}</a>
                      : 'Not yet provided'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-400">Facebook page</dt>
                  <dd>{p.contact.facebook_url ? <a href={p.contact.facebook_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-blue-600 hover:underline"><Facebook size={14} /> Open the Facebook page</a> : <span className="text-gray-800">Not yet provided</span>}</dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-400">Email</dt>
                  <dd><a href={`mailto:${p.contact.email}`} className="inline-flex items-center gap-1.5 break-all text-primary-700 hover:underline"><Mail size={14} className="shrink-0" /> {p.contact.email}</a></dd>
                </div>
              </dl>
            </div>
          )}

          {p.bio && (
            <div className="card border-t-4 border-t-sky-400 p-5">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-800"><UserRound size={16} className="text-primary" /> About</h3>
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-gray-700">{p.bio}</p>
            </div>
          )}

          {(p.skills.length > 0 || p.interests.length > 0) && (
            <div className="card border-t-4 border-t-violet-400 p-5">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-800"><Tag size={16} className="text-primary" /> Skills &amp; Interests</h3>
              {p.skills.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {p.skills.map(s => <span key={s} className="flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-700"><CheckCircle2 size={10} /> {s}</span>)}
                </div>
              )}
              {p.interests.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {p.interests.map(i => <span key={i} className="flex items-center gap-1 rounded-full bg-pink-50 px-2.5 py-1 text-xs text-pink-700"><Heart size={10} /> {i}</span>)}
                </div>
              )}
            </div>
          )}

          {!p.is_staff_account && (
          <div className="card border-t-4 border-t-amber-400 p-5">
            <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-800"><Award size={16} className="text-primary" /> Achievements</h3>
            {p.badges.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {p.badges.map(b => (
                  <span key={b.id} className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                    <Award size={13} className="shrink-0 text-amber-500" /> {b.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-ink-500">No badges earned yet.</p>
            )}
          </div>
          )}

          <p className="rounded-xl bg-ink-50 px-4 py-3 text-xs leading-relaxed text-ink-500">
            This is the public side of {p.name.split(' ')[0]}&apos;s My Space. Private details, documents and settings are never shown here.
            See something wrong? Use the three dots on a post to <Link to={admin ? '/admin/community-reports' : '/help'} className="font-semibold text-primary-700 hover:underline">{admin ? 'review reports' : 'report it'}</Link>.
          </p>
        </aside>

        <section className="min-w-0 space-y-4" aria-label={`${p.name}'s timeline`}>
          <h2 className="section-title !mb-0 flex items-center gap-2"><MessageSquare size={16} className="text-primary-700" /> Timeline</h2>
          <CommunityFeed scope="all" authorId={p.id} hideTitle />
        </section>
      </div>
    </div>
  )
}
