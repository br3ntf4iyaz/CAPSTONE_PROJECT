import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, NavLink, Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import YouthPublicLayout from './YouthPublicLayout'
import { ViewableLogo } from '@/components/ui/LydoLogo'
import {
  Home, BookOpen, Users, Briefcase, CalendarDays,
  Library, MessageSquareWarning, User, LogOut, Bell, Menu, X,
  MessageCircle, FileText, Building2, ChevronDown, HandHeart, Newspaper,
  CheckCheck, ShieldCheck, ShieldAlert, ChevronRight, ChevronLeft, CreditCard, UserCheck,
  Mail, Paperclip, ClipboardCheck, Landmark, MoreVertical, Trash2, CheckCircle2, XCircle, Clock, Award,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuthStore, authStore } from '@/store/authStore'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useMe } from '@/hooks/useAuth'
import apiClient from '@/api/client'
import { cn, timeAgo } from '@/utils'
import { useStackedTables } from '@/hooks/useStackedTables'
import FloatingChatbot from '../components/FloatingChatbot'
import PolicyLinks from '@/components/PolicyLinks'
import { PageSpinner } from '@/components/ui/Spinner'
import { ConfirmDialogHost, confirmDialog } from '@/components/ui/ConfirmDialog'

// ── Tab Definitions ────────────────────────────────────────────────────────────
interface Tab {
  label: string
  icon: React.ElementType
  to: string
  roles?: string[]      // if set, only these youth_types see this tab
  notFor?: string[]     // exclude these youth_types
}

/**
 * Youth portal navigation &mdash; structure agreed with Rick (LYDO):
 *
 *   Home · Learn · Community · Opportunities · Events ·
 *   Resources · Participate · My Space · Need Help?
 *
 * Role overlays:
 *   - SK members          → + Submissions
 *   - Youth Org leaders   → + YORP Registration, + Submissions
 *   - General youth       → base 9 only
 *
 * Hubs (Learn / Community / Opportunities / Participate / Help) are
 * landing pages that link to the existing detail routes underneath.
 */
const TABS: Tab[] = [
  { label: 'Home',          icon: Home,                  to: '/dashboard' },
  { label: 'News',          icon: Newspaper,             to: '/news-feed' },
  { label: 'Learn',         icon: BookOpen,              to: '/learn' },
  { label: 'Community',     icon: Users,                 to: '/community' },
  { label: 'Opportunities', icon: Briefcase,             to: '/opportunities' },
  { label: 'Events',        icon: CalendarDays,          to: '/calendar' },
  { label: 'Resources',     icon: Library,               to: '/library' },
  { label: 'Participate',   icon: HandHeart,             to: '/participate' },
  { label: 'My Space',      icon: User,                  to: '/profile' },
  { label: 'Verify ID',     icon: ShieldCheck,           to: '/verify-identity' },
  { label: 'Need Help?',    icon: MessageSquareWarning,  to: '/help' },

  // Role overlays &mdash; appended after base nav
  { label: 'Member Applications', icon: UserCheck,      to: '/member-applications', roles: ['youth_org_leader'] },
  { label: 'Organization Registration', icon: Building2,        to: '/yorp-registration', roles: ['youth_org_leader'] },
  { label: 'Submissions',       icon: FileText,         to: '/submissions',       roles: ['sk', 'youth_org_leader'] },
  { label: 'SK Compliance',     icon: Landmark,         to: '/sk-compliance',     roles: ['sk'] },  // includes the SK Requirements uploads
  { label: 'Feedback Inbox',    icon: MessageCircle,    to: '/sk-inbox',          roles: ['sk'] },
]

// The few places a young person uses every day stay in the bar; the rest are one click away under "More".
// Each role also keeps its own main page in sight. Nothing was removed: every page of the old bar is still reachable.
const MAIN_PATHS = ['/dashboard', '/news-feed', '/learn', '/calendar', '/opportunities', '/community']
const ROLE_MAIN: Record<string, string> = { sk: '/sk-compliance', youth_org_leader: '/member-applications' }
// On a phone the bottom bar has room for five
const BOTTOM_PATHS = ['/dashboard', '/learn', '/calendar', '/opportunities', '/community']
// The ID has its own small badge next to the avatar, so it is not repeated in the bar
// My Space is in the menu under the avatar, so it is not repeated either
const NOT_IN_BAR = ['/verify-identity', '/profile']

function splitTabs(tabs: Tab[], youthType?: string) {
  const mainPaths = [...MAIN_PATHS, ...(ROLE_MAIN[youthType ?? ''] ? [ROLE_MAIN[youthType ?? '']] : [])]
  return {
    main: mainPaths.map(to => tabs.find(t => t.to === to)).filter(Boolean) as Tab[],
    more: tabs.filter(t => !mainPaths.includes(t.to) && !NOT_IN_BAR.includes(t.to)),
  }
}

function useTabs(youthType?: string) {
  return TABS.filter((tab) => {
    if (tab.roles && !tab.roles.includes(youthType ?? '')) return false
    if (tab.notFor && tab.notFor.includes(youthType ?? '')) return false
    return true
  })
}

// ── Mobile bottom tab bar (top 5 only) ────────────────────────────────────────
function MobileTabBar({ tabs }: { tabs: Tab[] }) {
  const primary = BOTTOM_PATHS.map(to => tabs.find(t => t.to === to)).filter(Boolean) as Tab[]
  return (
    <nav aria-label="Main" className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-ink-100 flex md:hidden pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_2px_rgba(0,0,0,0.04)]">
      {primary.map(({ label, icon: Icon, to }) => (
        <NavLink
          key={to + label}
          to={to}
          end={to === '/dashboard'}
          className={({ isActive }) =>
            cn(
              'flex-1 min-w-0 flex flex-col items-center justify-center px-0.5 py-2.5 text-[10px] font-semibold transition-colors gap-0.5',
              isActive
                ? 'text-primary-700'
                : 'text-ink-500 hover:text-primary-700',
            )
          }
        >
          <Icon size={20} />
          <span className="max-w-full truncate text-center leading-tight tracking-tight [overflow-wrap:normal] max-[359px]:text-[9px] max-[329px]:text-[8px]">{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

// ── Desktop horizontal tab bar ─────────────────────────────────────────────────
/** The pages that are not in the bar, in one menu. The button shows as active when the person is on one of them. */
function MoreMenu({ items }: { items: Tab[] }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  const { pathname } = useLocation()
  if (items.length === 0) return null
  const current = items.find(t => pathname === t.to || pathname.startsWith(t.to + '/'))
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={e => {
          if (at) { setAt(null); return }
          const r = e.currentTarget.getBoundingClientRect()
          setAt({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
        }}
        className={cn(
          'flex flex-shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors 2xl:px-3.5',
          current ? 'bg-primary-600 text-white' : at ? 'bg-primary-50 text-primary-700' : 'text-ink-600 hover:bg-primary-600 hover:text-white hover:shadow-md hover:shadow-primary-600/25',
        )}
      >
        {current ? current.label : 'More'} <ChevronDown size={14} className={cn('transition-transform', at && 'rotate-180')} />
      </button>
      {at && createPortal(
        <div>
          <div className="fixed inset-0 z-[60]" onMouseDown={() => setAt(null)} />
          <div role="menu" className="fixed z-[61] w-56 rounded-2xl border border-ink-100 bg-white py-1.5 shadow-xl" style={{ top: at.top, right: at.right }}>
            {items.map(({ label, icon: Icon, to }) => (
              <NavLink
                key={to + label}
                to={to}
                role="menuitem"
                onClick={() => setAt(null)}
                className={({ isActive }) => cn('flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold transition-colors', isActive ? 'bg-primary-50 text-primary-700' : 'text-ink-700 hover:bg-primary-50 hover:text-primary-700')}
              >
                <Icon size={16} /> {label}
              </NavLink>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

/** The state of the ID, always in sight: a call to action while it is not verified, a quiet check once it is. */
function VerifyBadge() {
  const { data } = useQuery<{ is_verified: boolean }>({
    queryKey: ['verification-status'],
    queryFn: () => apiClient.get('/verification/').then(r => r.data).catch(() => ({ is_verified: false })),
  })
  if (!data) return null
  return data.is_verified ? (
    <Link to="/my-id-card" title="Your ID is verified. Open My Digital ID" aria-label="Your ID is verified. Open My Digital ID"
      className="flex h-9 w-9 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50">
      <ShieldCheck size={19} />
    </Link>
  ) : (
    <Link to="/verify-identity" title="Verify your ID to apply and join events" aria-label="Verify your ID"
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-2.5 text-xs font-bold text-amber-800 sm:py-1.5 transition-colors hover:bg-amber-100">
      <ShieldAlert size={15} /> <span className="hidden 2xl:inline">Verify ID</span>
    </Link>
  )
}

function DesktopTabBar({ tabs, more, badges = {} }: { tabs: Tab[]; more: Tab[]; badges?: Record<string, number> }) {
  const navRef = useRef<HTMLElement>(null)
  const [canScrollLeft, setCanScrollLeft]   = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const check = () => {
      setCanScrollLeft(el.scrollLeft > 4)
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener('scroll', check)
    return () => { ro.disconnect(); el.removeEventListener('scroll', check) }
  }, [tabs])

  const scroll = (dir: 'left' | 'right') => {
    navRef.current?.scrollBy({ left: dir === 'right' ? 160 : -160, behavior: 'smooth' })
  }

  const arrowCls = 'flex-shrink-0 z-10 flex items-center justify-center w-7 h-7 rounded-full bg-white border border-ink-200 shadow-sm text-ink-500 hover:text-primary-700 hover:border-primary-300 transition-colors'

  return (
    <div data-tabbar className="hidden md:flex w-full max-w-[1320px] mx-auto items-center gap-1 min-w-0">
      {canScrollLeft && (
        <button onClick={() => scroll('left')} className={arrowCls} aria-label="Scroll nav left">
          <ChevronLeft size={14} />
        </button>
      )}
      {/* the bar is as wide as its tabs, so "More" sits right after the last one; it scrolls only when the window is too narrow */}
      <nav ref={navRef} className="flex flex-1 items-center justify-between gap-0.5 overflow-x-auto no-scrollbar min-w-0">
        {tabs.map(({ label, icon: Icon, to }) => (
          <NavLink
            key={to + label}
            to={to}
            end={to === '/dashboard'}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors 2xl:px-3.5',
                isActive
                  ? 'bg-primary-600 text-white'
                  : 'text-ink-600 hover:bg-primary-600 hover:text-white hover:shadow-md hover:shadow-primary-600/25',
              )
            }
          >
            <Icon size={16} className="hidden 2xl:block" aria-hidden />   {/* the small icons only where there is room, so 8 tabs fit on a laptop */}
            {label}
            {badges[to] > 0 && <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold text-white">{badges[to]}</span>}
          </NavLink>
        ))}
      </nav>
      {canScrollRight && (
        <button onClick={() => scroll('right')} className={arrowCls} aria-label="Scroll nav right">
          <ChevronRight size={14} />
        </button>
      )}
      <MoreMenu items={more} />
    </div>
  )
}

// ── Notification panel ────────────────────────────────────────────────────────
interface Notification {
  id: number
  title: string
  message: string
  notification_type: string
  is_read: boolean
  link: string
  created_at: string
  actor_name?: string
  actor_avatar?: string | null
  post_id?: number | null
  reaction_type?: string
}

const REACTION_EMOJI: Record<string, string> = { like: '👍', love: '❤️', care: '🥰', haha: '😆', wow: '😮', sad: '😢', angry: '😡' }

const NOTIF_TYPE_ROUTE: Record<string, string> = {
  course:       '/lms',
  badge:        '/badges',
  internship:   '/opportunities',
  event:        '/events',
  project:      '/submissions',
  announcement: '/news-feed',
}

/** An icon and colour for a notification, from what it says (approved, declined, reminder...) and what kind it is. */
function notifLook(n: { title: string; notification_type: string }): { icon: React.ElementType; bg: string; fg: string } {
  const t = n.title.toLowerCase()
  if (/approved|accepted|verified|renewed|registered successfully/.test(t)) return { icon: CheckCircle2, bg: 'bg-emerald-100', fg: 'text-emerald-700' }
  if (/declined|not approved|rejected|cancelled|canceled|removed|revoked|suspended/.test(t)) return { icon: XCircle, bg: 'bg-red-100', fg: 'text-red-700' }
  if (/reminder|ending|expire|due|waiting|pending/.test(t)) return { icon: Clock, bg: 'bg-amber-100', fg: 'text-amber-700' }
  if (n.notification_type === 'badge') return { icon: Award, bg: 'bg-amber-100', fg: 'text-amber-700' }
  if (n.notification_type === 'course') return { icon: BookOpen, bg: 'bg-violet-100', fg: 'text-violet-700' }
  if (n.notification_type === 'event') return { icon: CalendarDays, bg: 'bg-sky-100', fg: 'text-sky-700' }
  if (n.notification_type === 'internship') return { icon: Briefcase, bg: 'bg-teal-100', fg: 'text-teal-700' }
  return { icon: Bell, bg: 'bg-primary-100', fg: 'text-primary-700' }
}

function NotificationPanel() {
  const [open, setOpen]           = useState(false)
  const [activeTab, setActiveTab] = useState<'updates' | 'messages'>('updates')
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ id: number; top: number; right: number } | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const qc  = useQueryClient()
  const navigate = useNavigate()

  useEffect(() => { if (!open) { setMenu(null); setConfirmId(null) } }, [open])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-notif-portal]')) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const { data, isLoading } = useQuery<{ count: number; results: Notification[] }>({
    queryKey: ['notifications'],
    queryFn: () => apiClient.get('/notifications/?page_size=50').then(r => r.data),
    enabled: open,
    staleTime: 0,
    refetchInterval: open ? 3000 : false,
  })

  const unread = useQuery<number>({
    queryKey: ['notifications-unread-count'],
    queryFn: () =>
      apiClient.get('/notifications/unread_count/').then(r => r.data?.count ?? 0).catch(() => 0),
    staleTime: 0,
    refetchInterval: 3000,
  })

  const markRead = useMutation({
    mutationFn: (id: number) => apiClient.post(`/notifications/${id}/mark_read/`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] })
    },
  })

  // Delete ONE update the user owns (the server refuses other users' notifications and announcements)
  const deleteNotif = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/notifications/${id}/`),
    onSuccess: () => {
      setConfirmId(null)
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] })
      toast.success('Notification deleted successfully.')
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.detail ?? 'Could not delete the notification. Please try again.')
    },
  })

  const markAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/mark_all_read/'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] })
    },
  })

  const deleteAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/delete_all/'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] })
    },
  })
  const askDeleteAll = async () => {
    if (await confirmDialog({
      title: 'Delete all notifications?',
      description: 'All your updates will be permanently removed. This cannot be undone. Your messages from LYDO are kept.',
      confirmLabel: 'Yes, delete all',
      cancelLabel: 'Keep them',
      tone: 'danger',
      icon: 'trash',
    })) deleteAll.mutate()
  }

  const all: Notification[]      = data?.results ?? []
  const updates                  = all.filter(n => n.notification_type !== 'announcement')
  const messages                 = all.filter(n => n.notification_type === 'announcement')
  const hasUnread                = all.some(n => !n.is_read)
  const hasUnreadUpdates         = updates.some(n => !n.is_read)
  const unreadMessages           = messages.filter(n => !n.is_read).length

  return (
    <div className="sm:relative" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="relative p-2 rounded-lg text-ink-500 hover:text-primary-700 hover:bg-primary-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
        aria-label="Notifications"
      >
        <Bell size={18} />
        {(unread.data ?? 0) > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-alert-500 rounded-full" />
        )}
      </button>

      {open && (
        <div className="absolute inset-x-3 top-full mt-2 sm:inset-x-auto sm:right-0 sm:w-[26rem] bg-white rounded-2xl shadow-2xl border border-ink-100 z-50 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-ink-100 bg-gradient-to-r from-primary-50/70 to-white">
            <p className="font-display font-bold text-base text-ink-900 flex items-center gap-2">
              Notifications
              {(unread.data ?? 0) > 0 && <span className="rounded-full bg-primary-600 px-2 py-0.5 text-[11px] font-bold text-white">{unread.data} new</span>}
            </p>
            <button onClick={() => setOpen(false)} aria-label="Close notifications" className="rounded-full p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><X size={16} /></button>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-ink-100">
            <button
              onClick={() => setActiveTab('updates')}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors',
                activeTab === 'updates'
                  ? 'border-b-2 border-primary-600 text-primary-700'
                  : 'text-ink-500 hover:text-ink-700',
              )}
            >
              <Bell size={12} /> Updates
              {hasUnreadUpdates && <span className="w-1.5 h-1.5 bg-primary-500 rounded-full" />}
            </button>
            <button
              onClick={() => setActiveTab('messages')}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors',
                activeTab === 'messages'
                  ? 'border-b-2 border-primary-600 text-primary-700'
                  : 'text-ink-500 hover:text-ink-700',
              )}
            >
              <Mail size={12} /> Messages
              {unreadMessages > 0 && (
                <span className="min-w-[16px] h-4 px-1 bg-primary-600 text-white text-[9px] font-bold rounded-full inline-flex items-center justify-center">
                  {unreadMessages}
                </span>
              )}
            </button>
          </div>

          {/* What can be done with all of them at once */}
          {activeTab === 'updates' && updates.length > 0 && (
            <div className="flex items-center justify-between gap-3 border-b border-ink-100 bg-paper-50/60 px-4 py-2">
              <button onClick={() => markAll.mutate()} disabled={!hasUnreadUpdates || markAll.isPending} className="flex items-center gap-1.5 text-xs font-semibold text-primary-700 hover:text-primary-900 disabled:cursor-default disabled:text-ink-300">
                <CheckCheck size={14} /> Mark all as read
              </button>
              <button onClick={askDeleteAll} disabled={deleteAll.isPending} className="flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-50">
                <Trash2 size={14} /> Delete all
              </button>
            </div>
          )}

          {/* List */}
          <div className="max-h-[65vh] sm:max-h-[28rem] overflow-y-auto">
            {isLoading ? (
              <div className="p-6 text-center text-sm text-ink-500">Loading…</div>

            ) : activeTab === 'updates' ? (
              /* ── Updates tab ──────────────────────────────────────── */
              updates.length === 0 ? (
                <div className="p-8 text-center">
                  <Bell size={28} className="mx-auto mb-2 text-ink-300" />
                  <p className="text-sm font-semibold text-ink-700">No notifications yet.</p>
                  <p className="text-xs text-ink-400 mt-1">You&apos;re all caught up! New updates will appear here.</p>
                </div>
              ) : (
                (['New', 'Earlier'] as const).map(group => {
                  const rows = updates.filter(n => (group === 'New' ? !n.is_read : n.is_read))
                  if (rows.length === 0) return null
                  return (
                    <div key={group}>
                      <p className="sticky top-0 z-10 bg-paper-50/95 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-500 backdrop-blur">{group}{group === 'New' ? ` · ${rows.length}` : ''}</p>
                      <div className="divide-y divide-ink-50">
                        {rows.map(n => {
                          const dest = n.link || NOTIF_TYPE_ROUTE[n.notification_type] || null
                          const isExternal = !!dest && (dest.startsWith('http://') || dest.startsWith('https://'))
                          const look = notifLook(n)
                          const Icon = look.icon
                          return (
                            <div key={n.id} className="group relative">
                              <button
                                onClick={() => {
                                  if (!n.is_read) markRead.mutate(n.id)
                                  if (dest) {
                                    setOpen(false)
                                    if (isExternal) window.open(dest, '_blank', 'noopener noreferrer')
                                    else navigate(dest)
                                  }
                                }}
                                className={cn('relative w-full text-left pl-4 pr-11 py-3 transition-colors hover:bg-primary-50', !n.is_read && 'bg-primary-50/60', dest && 'cursor-pointer')}
                              >
                                {!n.is_read && <span className="absolute inset-y-0 left-0 w-1 bg-primary-500" aria-hidden />}
                                <div className="flex items-start gap-3">
                                  {n.actor_name ? (
                                    <span className="relative flex-shrink-0 w-10 h-10">
                                      <span className="w-10 h-10 rounded-full bg-primary-100 overflow-hidden inline-flex items-center justify-center text-sm font-bold text-primary-700">
                                        {n.actor_avatar ? <img src={n.actor_avatar} alt="" className="w-full h-full object-cover" /> : n.actor_name[0]}
                                      </span>
                                      {n.notification_type === 'community_reaction' && n.reaction_type && (
                                        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white ring-1 ring-white flex items-center justify-center text-[11px] leading-none">{REACTION_EMOJI[n.reaction_type]}</span>
                                      )}
                                    </span>
                                  ) : (
                                    <span className={cn('flex-shrink-0 w-10 h-10 rounded-full inline-flex items-center justify-center', look.bg)}><Icon size={18} className={look.fg} /></span>
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <p className={cn('text-sm leading-snug', n.is_read ? 'font-medium text-ink-700' : 'font-bold text-ink-900')}>{n.title}</p>
                                    <p className="mt-0.5 text-xs leading-5 text-ink-600 line-clamp-2">{n.message}</p>
                                    <p className={cn('mt-1 text-[11px] font-semibold', n.is_read ? 'text-ink-400' : 'text-primary-600')}>{timeAgo(n.created_at)}</p>
                                  </div>
                                </div>
                              </button>
                              {/* Three-dot menu: always visible on touch screens, on hover for desktop */}
                              <button
                                type="button"
                                aria-label="Notification options"
                                aria-haspopup="menu"
                                onClick={e => {
                                  e.stopPropagation()
                                  if (menu?.id === n.id) { setMenu(null); return }
                                  const r = e.currentTarget.getBoundingClientRect()
                                  setMenu({ id: n.id, top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) })
                                }}
                                className={cn(
                                  'absolute top-3 right-2 w-7 h-7 inline-flex items-center justify-center rounded-full text-ink-500 hover:bg-primary-100 hover:text-primary-700 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
                                  'sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
                                  menu?.id === n.id && 'sm:opacity-100 bg-primary-100 text-primary-700',
                                )}
                              >
                                <MoreVertical size={16} />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })
              )

            ) : (
              /* ── Messages tab (admin announcements) ───────────────── */
              messages.length === 0 ? (
                <div className="p-8 text-center">
                  <Mail size={28} className="mx-auto mb-2 text-ink-300" />
                  <p className="text-sm text-ink-500">No messages yet</p>
                  <p className="text-xs text-ink-400 mt-1">Admin announcements will appear here</p>
                </div>
              ) : (
                messages.map(n => {
                  const isExpanded    = expandedId === n.id
                  const hasAttachment = !!n.link
                  return (
                    <div key={n.id}>
                      <button
                        onClick={() => {
                          if (!n.is_read) markRead.mutate(n.id)
                          setExpandedId(isExpanded ? null : n.id)
                        }}
                        className={cn(
                          'w-full text-left px-4 py-3 hover:bg-primary-50 transition-colors',
                          !n.is_read && 'bg-primary-50/60',
                        )}
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center">
                            <Mail size={14} className="text-primary-600" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] font-semibold text-primary-600 uppercase tracking-wide">LYDO Admin</p>
                              <p className="text-[10px] text-ink-400 flex-shrink-0">
                                {new Date(n.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                              </p>
                            </div>
                            <p className={cn('text-sm leading-snug mt-0.5 truncate', !n.is_read ? 'font-semibold text-ink-900' : 'text-ink-700')}>
                              {n.title}
                            </p>
                            {!isExpanded && (
                              <p className="text-xs text-ink-400 mt-0.5 line-clamp-1">{n.message}</p>
                            )}
                            {hasAttachment && !isExpanded && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-ink-400">
                                <Paperclip size={10} /> 1 attachment
                              </span>
                            )}
                          </div>
                          {!n.is_read && (
                            <span className="flex-shrink-0 w-2 h-2 bg-primary-500 rounded-full mt-1.5" />
                          )}
                        </div>
                      </button>

                      {/* Expanded message body */}
                      {isExpanded && (
                        <div className="mx-4 mb-3 p-3 bg-paper-50 rounded-xl border border-ink-100">
                          <p className="text-xs text-ink-700 leading-relaxed whitespace-pre-line">{n.message}</p>
                          {hasAttachment && (
                            <a
                              href={n.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-primary-600 hover:text-primary-800 transition-colors"
                            >
                              <Paperclip size={12} /> View attachment
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })
              )
            )}
          </div>

          {/* Options menu of one update (fixed, so the scrolling list never clips it) */}
          {menu && createPortal(
            <div data-notif-portal>
              <div className="fixed inset-0 z-[60]" onMouseDown={e => { e.stopPropagation(); setMenu(null) }} />
              <div
                role="menu"
                className="fixed z-[61] min-w-[11rem] rounded-xl bg-white border border-ink-100 shadow-xl py-1"
                style={{ top: menu.top, right: menu.right }}
              >
                <button
                  role="menuitem"
                  onClick={() => { setConfirmId(menu.id); setMenu(null) }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 size={14} /> Delete this notification
                </button>
              </div>
            </div>
          , document.body)}

          {/* Confirmation before anything is deleted */}
          {confirmId !== null && createPortal(
            <div data-notif-portal
              className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-primary-950/60 backdrop-blur-sm"
              onMouseDown={e => { e.stopPropagation(); if (!deleteNotif.isPending) setConfirmId(null) }}
            >
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="del-notif-title"
                onMouseDown={e => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl bg-white shadow-2xl p-6 text-center"
              >
                <span className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <Trash2 size={22} />
                </span>
                <h3 id="del-notif-title" className="font-display font-bold text-lg text-ink-900">Delete Notification?</h3>
                <p className="mt-1.5 text-sm text-ink-600">
                  Are you sure you want to delete this notification? This action cannot be undone.
                </p>
                <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-center">
                  <button
                    onClick={() => setConfirmId(null)}
                    disabled={deleteNotif.isPending}
                    className="px-4 py-2 rounded-xl border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-paper-50 disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => deleteNotif.mutate(confirmId)}
                    disabled={deleteNotif.isPending}
                    className="px-4 py-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {deleteNotif.isPending ? 'Deleting…' : 'Delete Notification'}
                  </button>
                </div>
              </div>
            </div>
          , document.body)}
        </div>
      )}
    </div>
  )
}

// ── User dropdown ──────────────────────────────────────────────────────────────
function UserMenu({ user }: { user: NonNullable<ReturnType<typeof useAuthStore>['user']> }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()
  const navigate = useNavigate()

  const { data: verification } = useQuery<{ is_verified: boolean; status?: string }>({
    queryKey: ['verification-status'],
    queryFn: () => apiClient.get('/verification/').then(r => r.data).catch(() => ({ is_verified: false })),
  })

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  const handleLogout = () => {
    authStore.logout()
    qc.clear()
    navigate('/login')
  }

  const initials = `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase() || 'YU'
  const avatarUrl = (user as any).avatar_url as string | null | undefined

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-paper-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
      >
        <div className="w-8 h-8 rounded-full bg-primary-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 overflow-hidden">
          {avatarUrl
            ? <img src={avatarUrl} alt={user.first_name} className="w-full h-full object-cover" />
            : initials}
        </div>
        <span className="hidden sm:block text-sm font-semibold text-ink-800 max-w-[100px] truncate">
          {user.first_name}
        </span>
        <ChevronDown size={14} className="text-ink-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 w-56 bg-white rounded-2xl shadow-lg border border-ink-100 z-50 py-1.5 overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-ink-100">
            <div className="w-10 h-10 rounded-full bg-primary-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0 overflow-hidden">
              {avatarUrl
                ? <img src={avatarUrl} alt={user.first_name} className="w-full h-full object-cover" />
                : initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900 truncate">{user.first_name} {user.last_name}</p>
              <p className="text-xs text-ink-500 truncate">{user.email}</p>
            </div>
          </div>
          <Link
            to="/profile"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-primary-50 hover:text-primary-700 transition-colors"
          >
            <User size={15} /> My Space
          </Link>
          <Link
            to="/my-id-card"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-primary-50 hover:text-primary-700 transition-colors"
          >
            <CreditCard size={15} /> My Digital ID
          </Link>
          <Link
            to="/verify-identity"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between px-4 py-2.5 text-sm hover:bg-primary-50 transition-colors group"
          >
            <span className="flex items-center gap-2.5 text-ink-700 group-hover:text-primary-700">
              {verification?.is_verified
                ? <ShieldCheck size={15} className="text-emerald-500" />
                : <ShieldAlert size={15} className="text-amber-500" />}
              ID Verification
            </span>
            {verification?.is_verified ? (
              <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Verified</span>
            ) : (
              <span className="text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">Pending</span>
            )}
          </Link>
          <Link
            to="/help"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-primary-50 hover:text-primary-700 transition-colors"
          >
            <MessageSquareWarning size={15} /> Need help?
          </Link>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-alert-600 hover:bg-alert-50 transition-colors"
          >
            <LogOut size={15} /> Log out
          </button>
        </div>
      )}
    </div>
  )
}

/** The account links of the avatar menu, for the narrowest screens where the avatar is not in the header. */
function MobileAccountLinks({ user, onNavigate }: { user: NonNullable<ReturnType<typeof useAuthStore>['user']>; onNavigate: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const row = 'flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-semibold text-ink-700 hover:bg-primary-50 hover:text-primary-700'
  return (
    <div className="border-t border-ink-100 px-4 py-2">
      <p className="truncate px-4 pb-1 pt-1 text-xs text-ink-500">{user.first_name} {user.last_name} · {user.email}</p>
      <Link to="/my-id-card" onClick={onNavigate} className={row}><CreditCard size={17} /> My Digital ID</Link>
      <button type="button" onClick={() => { authStore.logout(); qc.clear(); navigate('/login') }} className={cn(row, 'w-full !justify-start text-left text-alert-600 hover:bg-alert-50 hover:text-alert-600')}>
        <LogOut size={17} /> Log out
      </button>
    </div>
  )
}

// Pages that are publicly browsable without login. Unauthenticated visitors
// clicking these from the public nav get the public layout; logged-in users
// clicking from the tab bar get the full auth layout (tab bar + notifications).
const DISCOVERY_PATHS = [
  '/community', '/opportunities', '/events',
  '/resources', '/participate',
  '/programs', '/sk-directory', '/sk-feedback', '/sk-inbox',
  '/schools',  // the school list is public; the courses of each school need an account
  '/organizations',  // browsing youth organizations is public; applying to join needs an account
]

// ── Main Layout ────────────────────────────────────────────────────────────────
export default function YouthLayout() {
  useStackedTables()
  const auth = useAuthStore()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // Re-hydrate user from the API after a page refresh (token is in localStorage
  // but _user is in-memory only, so it's null until this fetch completes).
  const meQuery = useMe()

  // The page below the header is exactly as wide as the tab bar: its left edge is under the first tab (Home) and its right edge under "More".
  // The bar is measured (it changes with the window), and the numbers go to the page as --page-l / --page-r. On a narrow window the page keeps its normal width.
  const signedIn = !!auth.user
  useEffect(() => {
    if (!signedIn) return
    const root = document.documentElement
    let bar: HTMLElement | null = null
    let ro: ResizeObserver | null = null
    const apply = () => {
      const el = document.querySelector<HTMLElement>('[data-tabbar]')
      if (!el) return
      const r = el.getBoundingClientRect()
      const w = root.clientWidth
      if (window.innerWidth >= 1280 && r.width >= 900) {
        root.style.setProperty('--page-l', `${Math.round(r.left)}px`)
        root.style.setProperty('--page-r', `${Math.round(w - r.right)}px`)
        root.classList.add('page-aligned')
      } else {
        root.classList.remove('page-aligned')
      }
    }
    const watch = () => {
      const el = document.querySelector<HTMLElement>('[data-tabbar]')
      if (el && el !== bar) { ro?.disconnect(); bar = el; ro = new ResizeObserver(apply); ro.observe(el); ro.observe(root) }
      apply()
    }
    watch()
    window.addEventListener('resize', watch)
    const t = window.setTimeout(watch, 400)
    return () => { window.removeEventListener('resize', watch); window.clearTimeout(t); ro?.disconnect(); root.classList.remove('page-aligned') }
  }, [signedIn])

  // a leader sees how many people wait for their decision, on the tab itself (a hook: it stays above every early return)
  const isLeader = (auth.user as any)?.youth_type === 'youth_org_leader'
  const waiting = useQuery<{ pending_applications?: number }[]>({
    queryKey: ['my-org-submissions'],
    enabled: isLeader && auth.isAuthenticated,
    refetchInterval: 30_000,
    queryFn: () => apiClient.get('/youth-orgs/my-submissions/').then(r => (Array.isArray(r.data) ? r.data : r.data.results ?? [])).catch(() => []),
  })

  // No token at all → redirect to login, UNLESS this is a discovery page.
  // Discovery pages are publicly browsable; the public layout's <Outlet /> will
  // render the same child route component so no duplicate route definition needed.
  if (!auth.isAuthenticated) {
    const isDiscovery = DISCOVERY_PATHS.some(
      p => location.pathname === p || location.pathname.startsWith(p + '/')
    )
    if (isDiscovery) return <YouthPublicLayout />
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }

  // Token exists but user not loaded yet → wait (don't redirect mid-flight).
  if (!auth.user) {
    if (meQuery.isError) return <Navigate to="/login" replace />
    return <PageSpinner />
  }

  const tabs = useTabs((auth.user as any).youth_type)
  const { main: mainTabs, more: moreTabs } = splitTabs(tabs, (auth.user as any).youth_type)
  const badges: Record<string, number> = isLeader ? { '/member-applications': (waiting.data ?? []).reduce((n, o) => n + (o.pending_applications ?? 0), 0) } : {}

  return (
    <div className="min-h-screen bg-paper-50 flex flex-col">
      {/* PH flag accent stripe */}
      <div className="ph-stripe h-1 w-full" />

      {/* ── Top Navbar ────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 bg-white border-b border-ink-100 backdrop-blur-md bg-white/95">
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-3">

            {/* Brand */}
            <div className="flex items-center gap-2.5 flex-shrink-0">
              <ViewableLogo size={36} />
              <Link to="/dashboard" aria-label="LYDO home" className="hidden max-[419px]:flex sm:flex flex-col leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-lg">
                <span className="font-display font-extrabold text-lg text-ink-900 tracking-tightish">LYDO</span>
                <span className="text-[10px] font-semibold text-ink-500 uppercase tracking-wider">Local Youth</span>
              </Link>
            </div>

            {/* Desktop tab bar */}
            <div className="flex-1 overflow-hidden">
              <DesktopTabBar tabs={mainTabs} more={moreTabs} badges={badges} />
            </div>

            {/* Right controls */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {/* on the narrowest screens (a very zoomed-in page) only the logo and the menu button remain; the rest is inside the menu */}
              <div className="flex items-center gap-1.5 max-[419px]:hidden">
                <VerifyBadge />
                <NotificationPanel />

                {auth.user && <UserMenu user={auth.user} />}
              </div>

              <button
                className="md:hidden p-2 rounded-lg text-ink-500 hover:bg-primary-50 hover:text-primary-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-menu"
              >
                <Menu size={20} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ── Mobile full-screen menu ────────────────────────────────────── */}
      {mobileMenuOpen && (
        <div id="mobile-menu" className="fixed inset-0 z-[60] bg-white flex flex-col">
          <div className="relative flex items-center justify-between gap-2 px-4 py-4 border-b border-ink-100">
            <span className="font-display font-bold text-lg text-ink-900">Navigation</span>
            <div className="flex items-center gap-1">
              <div className="min-[420px]:hidden"><NotificationPanel /></div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-ink-500 hover:bg-primary-50 hover:text-primary-700"
                aria-label="Close menu"
              >
                <X size={20} />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
          <nav className="p-4 space-y-1">
            {tabs.map(({ label, icon: Icon, to }) => (
              <NavLink
                key={to + label}
                to={to}
                end={to === '/dashboard'}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-4 py-3 rounded-xl text-base font-semibold transition-colors',
                    isActive
                      ? 'bg-primary-600 text-white'
                      : 'text-ink-700 hover:bg-primary-50 hover:text-primary-700',
                  )
                }
              >
                <Icon size={20} />
                {label}
              </NavLink>
            ))}
          </nav>
          {auth.user && <div className="min-[420px]:hidden"><MobileAccountLinks user={auth.user} onNavigate={() => setMobileMenuOpen(false)} /></div>}
          </div>
          <div className="p-4 border-t border-ink-100">
            <Link
              to="/chatbot"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-3 px-4 py-3 rounded-xl bg-accent-50 text-accent-800 font-bold"
            >
              <MessageCircle size={20} /> AI Assistant
            </Link>
          </div>
        </div>
      )}

      {/* ── Page content ──────────────────────────────────────────────── */}
      <main className="youth-main flex-1 max-w-screen-2xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 md:pb-6">
        <Outlet />
        <ConfirmDialogHost />
      </main>

      <footer className="border-t border-ink-100 bg-white py-4 pb-20 text-xs text-ink-500 md:pb-4">
        <div className="youth-foot mx-auto flex max-w-screen-2xl flex-col gap-2 px-4 sm:px-6 lg:px-8 sm:flex-row sm:items-center sm:justify-between">
          <span>&copy; City Government of Lucena · Youth Development Office</span>
          <PolicyLinks disclosure linkClassName="inline-block py-2 hover:text-primary-700 md:py-0" />
        </div>
      </footer>

      {/* ── Mobile bottom tab bar ──────────────────────────────────────── */}
      <MobileTabBar tabs={tabs} />

      {/* ── Floating chatbot ───────────────────────────────────────────── */}
      <FloatingChatbot />
    </div>
  )
}
