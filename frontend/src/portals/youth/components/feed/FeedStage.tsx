import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Building2, CalendarDays, MapPin, MessageSquare, Radio, Sparkles, Trophy, UserRound, Users } from 'lucide-react'
import apiClient from '@/api/client'
import { compliancePercent } from '@/components/ui/ComplianceBadge'
import { useAuthStore } from '@/store/authStore'
import { cn, toArray } from '@/utils'
import { accentOf } from '../../orgAccent'
import BlockedAccounts from './BlockedAccounts'

/**
 * The stage around the Community Feed: the organizations as a row of glowing circles, a living banner, and on wide screens
 * a panel on each side (the reader's own card and shortcuts; what is coming up), so the page is full instead of one narrow
 * column. The looks are under "feed stage" in index.css, and they hold still for a reader who asked for less motion.
 */

export interface StageOrg { id: number; name: string; classification: string; barangay: string; logo_url: string | null; accent?: string }
export interface StageBarangay { id: number; barangay_name: string; submitted_count: number; pending_count: number; overdue_count: number }
interface StageEvent { id: number; title: string; start_datetime: string; location?: string }

const ACCOUNT_LABEL: Record<string, string> = { sk: 'SK Official', youth_org_leader: 'Youth Organization Leader', general_youth: 'General Youth' }

function useUpcoming() {
  return useQuery<StageEvent[]>({
    queryKey: ['feed-stage-events'],
    queryFn: () => apiClient.get('/events/?upcoming=1&ordering=start_datetime&page_size=3').then(r => toArray<StageEvent>(r.data).slice(0, 3)).catch(() => []),
    refetchInterval: 60_000,
  })
}

/** Opens the box for a new post, which lives inside the feed below. */
function startAPost() {
  const box = document.querySelector<HTMLElement>('.feed-stage [data-composer] > div')
  box?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  box?.click()
}

function Stories({ orgs, signedIn, avatar, initial }: { orgs: StageOrg[]; signedIn: boolean; avatar?: string | null; initial: string }) {
  const circle = 'flex w-[5.25rem] shrink-0 snap-start flex-col items-center gap-1.5 text-center focus-visible:outline-none'
  const words = 'line-clamp-2 text-[11px] font-semibold leading-tight text-ink-700 group-hover:text-primary-700'
  return (
    <div className="fs-stories flex snap-x gap-3 overflow-x-auto px-1 pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Organizations and shortcuts">
      {signedIn && (
        <button type="button" onClick={startAPost} className={cn(circle, 'group fs-pop')}>
          <span className="fs-ring fs-ring-gold"><span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-primary-700 text-lg font-extrabold text-white">
            {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : initial}
          </span></span>
          <span aria-hidden className="-mt-5 ml-9 grid h-5 w-5 place-items-center rounded-full border-2 border-white bg-primary-600 text-sm font-bold leading-none text-white">+</span>
          <span className={words}>Share a post</span>
        </button>
      )}
      <Link to="/sk-directory" className={cn(circle, 'group fs-pop')} style={{ animationDelay: '60ms' }}>
        <span className="fs-ring"><span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-white p-1.5"><img src="/images/icons/sk-logo.png" alt="" className="h-full w-full object-contain" /></span></span>
        <span className={words}>SK Directory</span>
      </Link>
      {orgs.map((o, i) => (
        <Link key={o.id} to={`/organizations?org=${o.id}`} title={o.name} className={cn(circle, 'group fs-pop')} style={{ animationDelay: `${120 + i * 60}ms` }}>
          <span className="fs-ring"><span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-white">
            {o.logo_url ? <img src={o.logo_url} alt="" className="h-full w-full object-cover" /> : <span className={cn('grid h-full w-full place-items-center bg-gradient-to-br text-lg font-extrabold text-white', accentOf(o).tile)}>{o.name.charAt(0).toUpperCase()}</span>}
          </span></span>
          <span className={words}>{o.name}</span>
        </Link>
      ))}
      <Link to="/organizations" className={cn(circle, 'group fs-pop')} style={{ animationDelay: `${180 + orgs.length * 60}ms` }}>
        <span className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full border-2 border-dashed border-primary-300 bg-primary-50 text-primary-700 transition group-hover:rotate-12 group-hover:border-primary-600"><ArrowRight size={22} /></span>
        <span className={words}>All Organizations</span>
      </Link>
    </div>
  )
}

/** The banner of the feed: moving lights, and a few sparks that drift upward. */
function Banner() {
  return (
    <header className="fs-banner relative overflow-hidden rounded-3xl p-5 text-white sm:p-6">
      <div aria-hidden className="ph-stripe absolute inset-x-0 top-0 h-1" />
      <span aria-hidden className="fs-light fs-light-1" /><span aria-hidden className="fs-light fs-light-2" /><span aria-hidden className="fs-light fs-light-3" />
      {Array.from({ length: 14 }, (_, i) => <span key={i} aria-hidden className="fs-spark" style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.9}s`, animationDuration: `${6 + (i % 5)}s` }} />)}
      <div className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-accent-300"><Sparkles size={13} /> Voices of Lucena youth</p>
          <h2 className="fs-title font-display text-3xl font-extrabold leading-none sm:text-4xl">Community Feed</h2>
          <p className="mt-2 text-sm text-primary-100">Share what you did, cheer each other on, and see what is happening around the city.</p>
        </div>
        <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold backdrop-blur-sm">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70 motion-reduce:animate-none" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" /></span>
          <Radio size={13} aria-hidden /> Live
        </p>
      </div>
    </header>
  )
}

function Panel({ title, icon: Icon, to, children, delay = 0 }: { title: string; icon: React.ElementType; to?: string; children: React.ReactNode; delay?: number }) {
  return (
    <section className="fs-panel fs-pop overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-sm" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 bg-gradient-to-r from-primary-50 to-white px-4 py-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-primary-900"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-primary-700 text-accent-300"><Icon size={14} /></span>{title}</h3>
        {to && <Link to={to} className="shrink-0 text-xs font-bold text-primary-700 hover:underline">See all</Link>}
      </div>
      <div className="p-3">{children}</div>
    </section>
  )
}

function MyCard() {
  const auth = useAuthStore()
  const user = auth.user as any
  if (!user) {
    return (
      <section className="fs-banner fs-pop relative overflow-hidden rounded-3xl p-5 text-white">
        <span aria-hidden className="fs-light fs-light-1" /><span aria-hidden className="fs-light fs-light-2" />
        <div className="relative">
          <p className="font-display text-xl font-extrabold">Join the conversation</p>
          <p className="mt-1 text-sm text-primary-100">Create an account to post, react and comment.</p>
          <Link to="/register" className="btn-accent btn-sm mt-3 inline-flex">Get started</Link>
        </div>
      </section>
    )
  }
  const name = user.full_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email
  const links = [
    { to: '/profile', label: 'My Space', icon: UserRound },
    { to: '/my-organizations', label: 'My Organizations', icon: Building2 },
    { to: '/sk-feedback', label: 'Feedback Inbox', icon: MessageSquare },
    { to: '/sk-directory', label: 'SK Directory', icon: Users },
  ]
  return (
    <section className="fs-panel fs-pop overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-sm">
      <div className="fs-banner relative h-20 overflow-hidden"><span aria-hidden className="fs-light fs-light-1" /><span aria-hidden className="fs-light fs-light-2" /><div aria-hidden className="ph-stripe absolute inset-x-0 bottom-0 h-1" /></div>
      <div className="px-4 pb-4 text-center">
        <Link to="/profile" aria-label="Open My Space" className="fs-ring fs-ring-gold relative mx-auto -mt-10 block"><span className="grid h-full w-full place-items-center overflow-hidden rounded-full border-2 border-white bg-primary-100 text-2xl font-extrabold text-primary-700">
          {user.avatar_url ? <img src={user.avatar_url} alt="" className="h-full w-full object-cover" /> : name.charAt(0).toUpperCase()}
        </span></Link>
        <p className="mt-2 break-words font-display text-base font-extrabold text-ink-900">{name}</p>
        <p className="text-xs font-semibold text-primary-700">{user.role === 'youth' ? ACCOUNT_LABEL[user.youth_type] ?? 'Youth' : 'LYDO'}</p>
        {user.profile?.barangay && <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-ink-500"><MapPin size={11} /> {user.profile.barangay}</p>}
      </div>
      <nav aria-label="My shortcuts" className="border-t border-ink-100 p-2">
        {links.map(({ to, label, icon: Icon }) => (
          <Link key={label} to={to} className="group flex items-center gap-3 rounded-2xl px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-primary-100 hover:text-primary-800">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-primary-50 text-primary-700 transition group-hover:scale-110 group-hover:bg-primary-700 group-hover:text-accent-300"><Icon size={15} /></span>
            <span className="min-w-0 flex-1">{label}</span>
            <ArrowRight size={13} className="opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
          </Link>
        ))}
      </nav>
    </section>
  )
}

function Upcoming() {
  const { data: events = [] } = useUpcoming()
  return (
    <Panel title="Happening Soon" icon={CalendarDays} to="/calendar" delay={80}>
      {events.length === 0 ? <p className="px-1 py-3 text-center text-xs text-ink-500">No upcoming events yet.</p> : (
        <ul className="space-y-1">
          {events.map(e => {
            const when = new Date(e.start_datetime)
            return (
              <li key={e.id}>
                <Link to={`/events?event=${e.id}`} className="group flex items-center gap-3 rounded-2xl p-2 transition hover:bg-primary-50">
                  <span className="w-11 shrink-0 overflow-hidden rounded-xl bg-white text-center shadow ring-1 ring-ink-100 transition group-hover:-rotate-6 group-hover:scale-105">
                    <span className="block bg-alert-500 py-0.5 text-[9px] font-extrabold uppercase text-white">{when.toLocaleDateString('en-PH', { month: 'short' })}</span>
                    <span className="block py-0.5 text-base font-extrabold text-ink-900">{when.getDate()}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-xs font-bold text-ink-900 group-hover:text-primary-700">{e.title}</span>
                    {e.location && <span className="block truncate text-[11px] text-ink-500">{e.location}</span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

function Organizations({ orgs }: { orgs: StageOrg[] }) {
  if (!orgs.length) return null
  return (
    <Panel title="Active Organizations" icon={Building2} to="/organizations" delay={160}>
      <ul className="space-y-1">
        {orgs.slice(0, 4).map(o => (
          <li key={o.id}>
            <Link to={`/organizations?org=${o.id}`} className="group flex items-center gap-3 rounded-2xl p-2 transition hover:bg-primary-50">
              {o.logo_url ? <img src={o.logo_url} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-ink-100 transition group-hover:scale-110" />
                : <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-sm font-extrabold text-white', accentOf(o).tile)}>{o.name.charAt(0).toUpperCase()}</span>}
              <span className="min-w-0">
                <span className="line-clamp-2 text-xs font-bold text-ink-900 group-hover:text-primary-700">{o.name}</span>
                <span className="block truncate text-[11px] text-ink-500">{o.barangay || 'Lucena City'}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Leaders({ barangays }: { barangays: StageBarangay[] }) {
  const ranked = barangays.map(b => ({ ...b, pct: compliancePercent(b.submitted_count, b.submitted_count + b.pending_count + b.overdue_count) }))
    .sort((a, b) => b.pct - a.pct).slice(0, 5)
  if (!ranked.length) return null
  return (
    <Panel title="Top Compliant Barangays" icon={Trophy} to="/sk-directory" delay={240}>
      <ol className="space-y-2.5 px-1 py-1">
        {ranked.map((b, i) => (
          <li key={b.id}>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2 font-bold text-ink-800"><span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px]', i === 0 ? 'bg-accent-400 text-primary-900' : 'bg-primary-50 text-primary-700')}>{i + 1}</span><span className="truncate">{b.barangay_name}</span></span>
              <span className="font-extrabold tabular-nums text-primary-800">{b.pct}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-primary-50"><div className="fs-bar h-full rounded-full bg-gradient-to-r from-primary-600 via-primary-400 to-accent-400" style={{ width: `${b.pct}%`, animationDelay: `${300 + i * 90}ms` }} /></div>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

export default function FeedStage({ orgs, barangays, children }: { orgs: StageOrg[]; barangays: StageBarangay[]; children: React.ReactNode }) {
  const auth = useAuthStore()
  const user = auth.user as any
  // the light behind the feed follows the pointer
  const ref = useRef<HTMLElement>(null)
  const [pointer, setPointer] = useState(false)
  useEffect(() => { setPointer(window.matchMedia?.('(pointer: fine)').matches ?? false) }, [])
  const follow = (e: React.PointerEvent) => {
    const box = ref.current
    if (!box || !pointer) return
    const r = box.getBoundingClientRect()
    box.style.setProperty('--fx', `${e.clientX - r.left}px`)
    box.style.setProperty('--fy', `${e.clientY - r.top}px`)
  }
  return (
    <section ref={ref} onPointerMove={follow} aria-label="Community Feed" className="feed-stage relative space-y-5">
      {pointer && <span aria-hidden className="fs-follow" />}
      <Stories orgs={orgs.slice(0, 12)} signedIn={!!user} avatar={user?.avatar_url} initial={(user?.first_name?.[0] ?? '+').toUpperCase()} />
      <Banner />
      <div className="relative grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_17rem] min-[1500px]:grid-cols-[15rem_minmax(0,1fr)_18rem]">
        <aside aria-label="About me" className="hidden min-[1500px]:sticky min-[1500px]:top-20 min-[1500px]:block"><MyCard /></aside>
        <div className="min-w-0"><BlockedAccounts />{children}</div>
        <aside aria-label="Around the community" className="hidden space-y-4 lg:block">
          <Upcoming />
          <Organizations orgs={orgs} />
          <Leaders barangays={barangays} />
        </aside>
      </div>
    </section>
  )
}
