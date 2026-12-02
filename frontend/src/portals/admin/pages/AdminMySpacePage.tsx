import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Award, Edit3, Mail, MessageSquare, Phone, Save, Shield, ShieldCheck, User, X, CheckCircle2, Circle, ArrowRight, Briefcase, Building2, Facebook, Globe } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { authStore } from '@/store/authStore'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { cn } from '@/utils'
import CompletenessMeter from '@/portals/youth/components/CompletenessMeter'
import { AvatarUpload, MySpaceTimeline } from '@/portals/youth/pages/YouthProfilePage'

interface AdminProfile {
  id: number
  bio: string
  phone: string
  facebook_url: string
  website_url: string
  lgu_name: string
  lgu_position: string
  completeness_percent: number
  missing_fields?: string[]
}
interface Me {
  id: number
  email: string
  first_name: string
  last_name: string
  full_name: string
  role: string
  avatar_url: string | null
  is_email_verified?: boolean
  date_joined: string
  profile: AdminProfile | null
}

const ROLE_LABEL: Record<string, string> = { super_admin: 'Super Admin', lgu_admin: 'LYDO Administrator' }

/**
 * My Space of a LYDO administrator. It is the same My Space as everybody else's: the same account, the same profile record, the same
 * timeline and the same badges. Nothing here is a separate copy, so a change shows at once in the account menu, the Community Feed and the
 * public profile other people open. Role and permissions are never edited here: they stay under User Management.
 */
export default function AdminMySpacePage() {
  const qc = useQueryClient()
  const { hash } = useLocation()
  const [editingName, setEditingName] = useState(false)
  const [editingInfo, setEditingInfo] = useState(false)
  const [name, setName] = useState({ first_name: '', last_name: '' })
  const [info, setInfo] = useState<Partial<AdminProfile>>({})

  const { data: me, isLoading, isError, refetch } = useQuery<Me>({
    queryKey: ['me'],
    queryFn: () => apiClient.get('/auth/me/').then(r => r.data),
  })

  // Only MY badges: the same record other people see on my public My Space (the general badge list shows everybody's to an admin)
  const { data: badges = [] } = useQuery<{ id: number; badge: { name: string; category: string } }[]>({
    queryKey: ['my-badges-admin', me?.id],
    enabled: !!me,
    queryFn: () => apiClient.get(`/auth/users/${me!.id}/public/`).then(r => (r.data.badges ?? []).map((b: any) => ({ id: b.id, badge: { name: b.name, category: b.category } }))).catch(() => []),
  })

  const { data: postCount = 0 } = useQuery<number>({
    queryKey: ['community-posts', 'mine-count'],
    enabled: !!me,
    queryFn: () => apiClient.get('/community/posts/', { params: { author: me!.id } }).then(r => {
      const d = r.data as any
      return Number(d.count ?? (Array.isArray(d) ? d.length : (d.results ?? []).length))
    }).catch(() => 0),
  })

  const refreshMe = (updated?: Me) => {
    if (updated) { qc.setQueryData(['me'], updated); authStore.setUser(updated as any) }
    qc.invalidateQueries({ queryKey: ['me'] })
  }

  const saveName = useMutation({
    mutationFn: () => apiClient.patch('/auth/me/', name),
    onSuccess: res => { refreshMe(res.data); setEditingName(false); toast.success('Name updated.') },
    onError: () => toast.error('Could not save the name.'),
  })

  const saveInfo = useMutation({
    mutationFn: () => apiClient.patch('/auth/me/profile/', {
      bio: info.bio ?? '', phone: info.phone ?? '', lgu_name: info.lgu_name ?? '', lgu_position: info.lgu_position ?? '',
      facebook_url: info.facebook_url ?? '', website_url: info.website_url ?? '',
    }),
    onSuccess: () => { refreshMe(); setEditingInfo(false); toast.success('Profile updated.') },
    onError: (e: any) => {
      const d = e?.response?.data
      const first = d && typeof d === 'object' ? Object.values(d).flat()[0] : null
      toast.error(first ? String(first) : 'Could not save your profile.')
    },
  })

  useEffect(() => {
    if (!hash || !me) return
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
    return () => window.clearTimeout(t)
  }, [hash, !!me])

  if (isLoading) return <PageSpinner />
  if (isError || !me) return <QueryError onRetry={() => refetch()} />

  const p = me.profile
  const pct = p?.completeness_percent ?? 0
  const roleLabel = ROLE_LABEL[me.role] ?? 'LYDO Administrator'
  const checklist = [
    { label: 'Profile photo', done: !!me.avatar_url, note: 'Click the camera icon on your photo' },
    { label: 'Full name', done: !!(me.first_name?.trim() && me.last_name?.trim()), note: 'Use Edit name' },
    { label: 'Phone number', done: !!p?.phone, note: 'Add it in Personal Information' },
    { label: 'Designation', done: !!p?.lgu_position, note: 'For example: Youth Development Officer' },
    { label: 'Office', done: !!p?.lgu_name, note: 'For example: LYDO, City of Lucena' },
    { label: 'Bio', done: !!p?.bio, note: 'Tell the community who you are' },
    { label: 'Verified email', done: !!me.is_email_verified, note: 'Open the link sent to your email' },
  ]

  const startInfo = () => { setInfo(p ?? {}); setEditingInfo(true); document.getElementById('personal')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className="space-y-6">
      {/* ── The cover: photo, name, role, numbers ───────────────────────────────── */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 text-white shadow-xl shadow-primary-900/20">
        <div className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
        <div aria-hidden className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-accent-400/25 blur-3xl" />
        <div className="relative p-6 sm:p-8 lg:p-10">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
              <AvatarUpload avatarUrl={me.avatar_url} name={me.full_name} big />
              <div className="min-w-0">
                <p className="eyebrow-on-dark mb-2">My Space</p>
                {editingName ? (
                  <div className="space-y-2 text-ink-900">
                    <div className="flex gap-2">
                      <input value={name.first_name} onChange={e => setName(n => ({ ...n, first_name: e.target.value }))} placeholder="First name" className="input flex-1 text-sm" maxLength={100} />
                      <input value={name.last_name} onChange={e => setName(n => ({ ...n, last_name: e.target.value }))} placeholder="Last name" className="input flex-1 text-sm" maxLength={100} />
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => saveName.mutate()} disabled={saveName.isPending || !name.first_name.trim() || !name.last_name.trim()} className="btn-primary btn-sm text-xs">
                        <Save size={12} /> {saveName.isPending ? 'Saving…' : 'Save'}
                      </button>
                      <button onClick={() => setEditingName(false)} className="btn-secondary btn-sm text-xs"><X size={12} /> Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tighter2 break-words sm:text-5xl">{me.full_name}</h1>
                    </div>
                    <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-primary-100"><Mail size={14} className="shrink-0" /> <span className="truncate">{me.email}</span></p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-accent-300/50 bg-accent-400/25 px-3 py-1 text-xs font-bold text-accent-200"><Shield size={11} /> {roleLabel}</span>
                      {p?.lgu_position && <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm"><Briefcase size={11} /> {p.lgu_position}</span>}
                      <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm">Member since {new Date(me.date_joined).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 xl:justify-end">
              {[
                { label: 'Badges', value: badges.length, to: '#achievements' },
                { label: 'Posts', value: postCount, to: '#my-posts' },
                { label: 'Profile', value: `${pct}%`, to: '#personal' },
              ].map(st => (
                <a key={st.label} href={st.to} onClick={e => { e.preventDefault(); document.getElementById(st.to.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                  className="block min-w-[6.5rem] rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-accent-300/60 hover:bg-white/20">
                  <p className="font-display text-3xl font-extrabold leading-none">{st.value}</p>
                  <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-primary-100">{st.label} <ArrowRight size={10} /></p>
                </a>
              ))}
              {!editingName && (
                <button onClick={() => { setName({ first_name: me.first_name, last_name: me.last_name }); setEditingName(true) }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20">
                  <Edit3 size={14} /> Edit name
                </button>
              )}
            </div>
          </div>
          <CompletenessMeter pct={pct} />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {/* Personal information */}
          <div id="personal" className="card scroll-mt-24 border-t-4 border-t-sky-400 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-semibold text-gray-800"><User size={16} className="text-primary" /> Personal Information</h3>
              {!editingInfo && <button onClick={startInfo} className="btn-secondary btn-sm text-xs"><Edit3 size={12} /> Edit</button>}
            </div>
            {editingInfo ? (
              <div className="space-y-4">
                <div>
                  <label className="label">Bio</label>
                  <textarea rows={3} maxLength={1000} value={info.bio ?? ''} onChange={e => setInfo(f => ({ ...f, bio: e.target.value }))} placeholder="A few words about your work with the youth of Lucena…" className="input w-full resize-none text-sm" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Designation</label>
                    <input value={info.lgu_position ?? ''} onChange={e => setInfo(f => ({ ...f, lgu_position: e.target.value }))} maxLength={200} placeholder="Youth Development Officer" className="input w-full text-sm" />
                  </div>
                  <div>
                    <label className="label">Office</label>
                    <input value={info.lgu_name ?? ''} onChange={e => setInfo(f => ({ ...f, lgu_name: e.target.value }))} maxLength={200} placeholder="LYDO, City of Lucena" className="input w-full text-sm" />
                  </div>
                  <div>
                    <label className="label">Contact number <span className="font-normal text-gray-400">(private)</span></label>
                    <input type="tel" value={info.phone ?? ''} onChange={e => setInfo(f => ({ ...f, phone: e.target.value }))} maxLength={20} placeholder="+63 912 345 6789" className="input w-full text-sm" />
                  </div>
                  <div>
                    <label className="label">Facebook page</label>
                    <input type="url" value={info.facebook_url ?? ''} onChange={e => setInfo(f => ({ ...f, facebook_url: e.target.value }))} placeholder="https://facebook.com/…" className="input w-full text-sm" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Website</label>
                    <input type="url" value={info.website_url ?? ''} onChange={e => setInfo(f => ({ ...f, website_url: e.target.value }))} placeholder="https://…" className="input w-full text-sm" />
                  </div>
                </div>
                <p className="text-xs text-ink-500">Your bio, designation and office are visible on your public My Space. Your contact number and email are private: they are never shown to other people.</p>
                <div className="flex gap-2 pt-1">
                  <button onClick={() => saveInfo.mutate()} disabled={saveInfo.isPending} className="btn-primary"><Save size={14} /> {saveInfo.isPending ? 'Saving…' : 'Save Changes'}</button>
                  <button onClick={() => setEditingInfo(false)} className="btn-secondary"><X size={14} /> Cancel</button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {p?.bio ? <p className="whitespace-pre-line text-sm leading-relaxed text-gray-700">{p.bio}</p> : null}
                <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                  {p?.lgu_position && <div className="flex items-center gap-2 text-sm text-gray-600"><Briefcase size={13} className="shrink-0 text-gray-400" /> {p.lgu_position}</div>}
                  {p?.lgu_name && <div className="flex items-center gap-2 text-sm text-gray-600"><Building2 size={13} className="shrink-0 text-gray-400" /> {p.lgu_name}</div>}
                  {p?.phone && <div className="flex items-center gap-2 text-sm text-gray-600"><Phone size={13} className="shrink-0 text-gray-400" /> {p.phone}</div>}
                  <div className="flex items-center gap-2 text-sm text-gray-600"><Mail size={13} className="shrink-0 text-gray-400" /> <span className="break-all">{me.email}</span></div>
                  {p?.facebook_url && <a href={p.facebook_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-blue-600 hover:underline"><Facebook size={13} /> Facebook</a>}
                  {p?.website_url && <a href={p.website_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-blue-600 hover:underline"><Globe size={13} /> Website</a>}
                </div>
                {!p?.bio && !p?.phone && !p?.lgu_position && <p className="text-sm italic text-gray-400">No details yet. Click Edit to add your information.</p>}
              </div>
            )}
          </div>

          {/* Achievements: only what was really earned or awarded */}
          <div id="achievements" className="card scroll-mt-24 border-t-4 border-t-amber-400 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-semibold text-gray-800"><Award size={16} className="text-primary" /> My Achievements</h3>
              <span className="text-xs font-semibold text-primary-700">{badges.length} badge{badges.length === 1 ? '' : 's'}</span>
            </div>
            {badges.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {badges.map(ub => (
                  <span key={ub.id} className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                    <Award size={13} className="shrink-0 text-amber-500" /> {ub.badge.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-ink-500">No badges yet. Badges appear here only when they are earned or awarded to you.</p>
            )}
          </div>

          {/* Timeline: write, edit and manage my own posts */}
          <div id="my-posts" className="scroll-mt-24">
            <MySpaceTimeline />
          </div>
        </div>

        <aside className="min-w-0 space-y-5">
          <div className="card border-t-4 border-t-primary-500 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-800"><CheckCircle2 size={15} className="text-primary-600" /> Profile completion</h3>
              <span className="text-xs font-bold text-primary-700">{pct}%</span>
            </div>
            <ul className="space-y-2">
              {checklist.map(item => (
                <li key={item.label} className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-0.5 py-0.5 text-sm', item.done ? 'text-ink-400 line-through' : 'text-ink-700')}>
                  {item.done ? <CheckCircle2 size={15} className="shrink-0 text-emerald-500" /> : <Circle size={15} className="shrink-0 text-ink-300" />}
                  <span className="font-medium">{item.label}</span>
                  {!item.done && <span className="text-xs font-normal text-ink-400">{item.note}</span>}
                </li>
              ))}
            </ul>
          </div>

          <div id="account" className="card scroll-mt-24 border-t-4 border-t-slate-400 p-5">
            <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800"><Shield size={16} className="text-primary" /> Account Details</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm text-gray-700">
              <div className="min-w-0"><span className="block text-xs text-gray-400">Role</span>{roleLabel}</div>
              <div className="min-w-0"><span className="block text-xs text-gray-400">Status</span><span className="font-semibold text-emerald-700">Active</span></div>
              <div className="min-w-0"><span className="block text-xs text-gray-400">Member since</span>{new Date(me.date_joined).toLocaleDateString()}</div>
              <div className="min-w-0"><span className="block text-xs text-gray-400">Email</span>{me.is_email_verified ? <span className="inline-flex items-center gap-1 text-emerald-700"><ShieldCheck size={13} /> Verified</span> : <span className="text-amber-700">Not verified</span>}</div>
              <div className="col-span-2 min-w-0"><span className="block text-xs text-gray-400">Login email</span><span className="break-all">{me.email}</span></div>
            </div>
            <p className="mt-4 rounded-lg bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-500">
              Your role and permissions are managed by a Super Admin in <Link to="/admin/users" className="font-semibold text-primary-700 hover:underline">User Management</Link>. They cannot be changed from here.
            </p>
          </div>

          <div className="card p-5">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-800"><MessageSquare size={15} className="text-primary" /> Community Feed</h3>
            <p className="mb-3 text-xs leading-relaxed text-ink-500">Your posts show in the Community Feed for everyone who may see them. You are notified when somebody reacts to one of your posts.</p>
            <Link to="/admin/community" className="btn-secondary btn-sm text-xs">Open the Community Feed <ArrowRight size={12} /></Link>
          </div>
        </aside>
      </div>
    </div>
  )
}
