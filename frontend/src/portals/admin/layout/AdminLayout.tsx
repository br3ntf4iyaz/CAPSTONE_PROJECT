import { useState, useRef, useEffect } from 'react'
import { useCloseOnScroll } from '@/hooks/useCloseOnScroll'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { Outlet, NavLink, useNavigate, useLocation, Link } from 'react-router-dom'
import { Navigate } from 'react-router-dom'
import {
  LayoutDashboard, FolderOpen, Users, ClipboardCheck, BarChart3,
  CalendarDays, BookOpen, ClipboardList, GraduationCap, UserCog, Library,
  Briefcase, Bell, Shield, LogOut, ChevronLeft, ChevronRight, Menu,
  Newspaper, FileText, CheckCheck, X, CheckCircle2, XCircle, Clock, History, UserCheck, LifeBuoy, Landmark, Scale, MoreVertical, Trash2, Flag,
  ChevronDown, MessagesSquare, MessageSquare, UserRound, CreditCard, Database, Vote,
} from 'lucide-react'
import { useAuthStore, authStore } from '@/store/authStore'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useMe } from '@/hooks/useAuth'
import { cn, timeAgo } from '@/utils'
import apiClient from '@/api/client'
import { authApi } from '@/api/auth'
import { PageSpinner } from '@/components/ui/Spinner'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { ConfirmDialogHost, confirmDialog } from '@/components/ui/ConfirmDialog'
import { useStackedTables } from '@/hooks/useStackedTables'

interface AdminNotification {
  id: number
  title: string
  message: string
  is_read: boolean
  created_at: string
  notification_type?: string
  link?: string
}

// Old addresses that now live inside another page of the menu
const LINK_ALIASES: Record<string, string> = {
  '/admin/membership': '/admin/yorp',
  '/admin/scholarship-applications': '/admin/applications',
  '/admin/sk-tracker': '/admin/sk-compliance',
  '/admin/disclosure': '/admin/sk-compliance',
}

/** Which menu page an address belongs to (the longest match), so a notification can say what it is for. */
function featureOf(link?: string) {
  if (!link || !link.startsWith('/admin')) return null
  let path = link.split(/[?#]/)[0].replace(/\/+$/, '') || '/admin'
  path = LINK_ALIASES[path] ?? path
  let best: { label: string; group: string; to: string; icon: React.ElementType } | null = null
  for (const g of NAV_GROUPS) {
    for (const it of g.items) {
      const hit = it.to === '/admin' ? path === '/admin' : (path === it.to || path.startsWith(it.to + '/'))
      if (hit && (!best || it.to.length > best.to.length)) best = { label: it.label, group: g.title, to: it.to, icon: it.icon }
    }
  }
  return best
}

/** An icon and colour for a notification, from what it says (approved, declined, waiting...) and what kind it is. */
function notifLook(n: { title: string; notification_type?: string }): { icon: React.ElementType; bg: string; fg: string } {
  const t = n.title.toLowerCase()
  if (/approved|accepted|verified|renewed|completed|resolved/.test(t)) return { icon: CheckCircle2, bg: 'bg-emerald-100', fg: 'text-emerald-700' }
  if (/declined|not approved|rejected|cancelled|canceled|removed|revoked|suspended|failed/.test(t)) return { icon: XCircle, bg: 'bg-red-100', fg: 'text-red-700' }
  if (/reminder|ending|expire|due|waiting|pending|overdue/.test(t)) return { icon: Clock, bg: 'bg-amber-100', fg: 'text-amber-700' }
  if (n.notification_type === 'sk_compliance') return { icon: FileText, bg: 'bg-rose-100', fg: 'text-rose-700' }
  if (n.notification_type === 'project') return { icon: FileText, bg: 'bg-primary-100', fg: 'text-primary-700' }
  return { icon: Bell, bg: 'bg-primary-100', fg: 'text-primary-700' }
}

/** The admin's notifications: the bell and the menu read the same list, so they always agree. */
function useAdminNotifs(enabled = true) {
  return useQuery<AdminNotification[]>({
    queryKey: ['admin-notifications-bell'],
    enabled,
    staleTime: 0,
    queryFn: () => apiClient.get('/notifications/?page_size=20&target=admin')
      .then(r => {
        const d = r.data
        return Array.isArray(d) ? d : (d.results ?? [])
      })
      .catch(() => []),
    refetchInterval: 3000,
  })
}

function AdminNotificationBell() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState<{ id: number; top: number; right: number } | null>(null)
  useCloseOnScroll(!!menu, () => setMenu(null))
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => { if (!open) { setMenu(null); setConfirmId(null) } }, [open])

  const { data: notifications = [] } = useAdminNotifs()

  const unreadCount = notifications.filter(n => !n.is_read).length

  const markRead = useMutation({
    mutationFn: (id: number) => apiClient.post(`/notifications/${id}/mark_read/`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }); qc.invalidateQueries({ queryKey: ['admin-sk-unread'] }) },
  })

  const markAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/mark_all_read/'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }); qc.invalidateQueries({ queryKey: ['admin-sk-unread'] }) },
  })

  const deleteAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/delete_all/'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }); qc.invalidateQueries({ queryKey: ['admin-sk-unread'] }) },
  })
  const askDeleteAll = async () => {
    if (await confirmDialog({ title: 'Delete all notifications?', description: 'All your notifications will be permanently removed. This cannot be undone.', confirmLabel: 'Yes, delete all', cancelLabel: 'Keep them', tone: 'danger', icon: 'trash' })) deleteAll.mutate()
  }

  // delete ONE notification of the signed-in admin (the server refuses anyone else's and the announcements)
  const deleteNotif = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/notifications/${id}/`),
    onSuccess: () => {
      setConfirmId(null)
      qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }); qc.invalidateQueries({ queryKey: ['admin-sk-unread'] })
      qc.invalidateQueries({ queryKey: ['admin-notifications'] })
      toast.success('Notification deleted successfully.')
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not delete the notification. Please try again.'),
  })

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-notif-portal]')) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div ref={ref} className="lg:relative">
      <button
        onClick={() => setOpen(v => !v)}
        className="relative p-2 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-colors"
        aria-label="Admin notifications"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-20 lg:absolute lg:inset-x-auto lg:right-0 lg:top-full lg:mt-2 lg:w-[26rem] bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-gray-100 bg-gradient-to-r from-primary-50/70 to-white">
            <p className="font-display font-bold text-base text-gray-900 flex items-center gap-2">
              Notifications
              {unreadCount > 0 && <span className="rounded-full bg-primary-600 px-2 py-0.5 text-[11px] font-bold text-white">{unreadCount} new</span>}
            </p>
            <button onClick={() => setOpen(false)} aria-label="Close notifications" className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X size={16} /></button>
          </div>

          {/* What can be done with all of them at once */}
          {notifications.length > 0 && (
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 bg-gray-50/60 px-4 py-2">
              <button onClick={() => markAll.mutate()} disabled={unreadCount === 0 || markAll.isPending} className="flex items-center gap-1.5 text-xs font-semibold text-primary-700 hover:text-primary-900 disabled:cursor-default disabled:text-gray-300">
                <CheckCheck size={14} /> Mark all as read
              </button>
              <button onClick={askDeleteAll} disabled={deleteAll.isPending} className="flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-50">
                <Trash2 size={14} /> Delete all
              </button>
            </div>
          )}

          <div className="max-h-[65vh] sm:max-h-[28rem] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="p-8 text-center">
                <Bell size={28} className="mx-auto mb-2 text-gray-300" />
                <p className="text-sm font-semibold text-gray-700">No notifications yet.</p>
                <p className="text-xs text-gray-400 mt-1">You&apos;re all caught up! New notifications will appear here.</p>
              </div>
            ) : (
              (['New', 'Earlier'] as const).map(group => {
                const rows = notifications.filter(n => (group === 'New' ? !n.is_read : n.is_read))
                if (rows.length === 0) return null
                return (
                  <div key={group}>
                    <p className="sticky top-0 z-10 bg-gray-50/95 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500 backdrop-blur">{group}{group === 'New' ? ` · ${rows.length}` : ''}</p>
                    <div className="divide-y divide-gray-50">
                      {rows.map(n => {
                        const look = notifLook(n)
                        const Icon = look.icon
                        const f = featureOf(n.link)
                        return (
                          <div
                            key={n.id}
                            onClick={() => {
                              if (!n.is_read) markRead.mutate(n.id)
                              if (n.link) { setOpen(false); navigate(n.link) }
                            }}
                            className={cn('group relative pl-4 pr-11 py-3 transition-colors hover:bg-primary-50', !n.is_read && 'bg-primary-50/60', n.link && 'cursor-pointer')}
                          >
                            {!n.is_read && <span className="absolute inset-y-0 left-0 w-1 bg-primary-500" aria-hidden />}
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
                                'absolute top-3 right-2 inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-all hover:bg-primary-100 hover:text-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
                                'sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
                                menu?.id === n.id && 'sm:opacity-100 bg-primary-100 text-primary-700',
                              )}
                            >
                              <MoreVertical size={16} />
                            </button>
                            <div className="flex items-start gap-3">
                              <span className={cn('flex-shrink-0 w-10 h-10 rounded-full inline-flex items-center justify-center', look.bg)}><Icon size={18} className={look.fg} /></span>
                              <div className="flex-1 min-w-0">
                                <p className={cn('text-sm leading-snug', n.is_read ? 'font-medium text-gray-700' : 'font-bold text-gray-900')}>{n.title}</p>
                                <p className={cn('mt-0.5 text-xs leading-5 text-gray-600', n.notification_type === 'sk_compliance' ? 'line-clamp-4' : 'line-clamp-2')}>{n.message}</p>
                                {f && (
                                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-bold text-primary-700 ring-1 ring-primary-100">
                                    <f.icon size={10} /> {f.label}
                                  </span>
                                )}
                                <p className={cn('mt-1 text-[11px] font-semibold', n.is_read ? 'text-gray-400' : 'text-primary-600')}>{timeAgo(n.created_at)}</p>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {menu && createPortal(
            <div data-notif-portal>
              <div className="fixed inset-0 z-[60]" onMouseDown={e => { e.stopPropagation(); setMenu(null) }} />
              <div role="menu" className="fixed z-[61] min-w-[11rem] rounded-xl border border-gray-100 bg-white py-1 shadow-xl" style={{ top: menu.top, right: menu.right }}>
                <button
                  role="menuitem"
                  onClick={() => { setConfirmId(menu.id); setMenu(null) }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                >
                  <Trash2 size={14} /> Delete this notification
                </button>
              </div>
            </div>,
            document.body,
          )}

          {confirmId !== null && createPortal(
            <div data-notif-portal className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
              onMouseDown={e => { e.stopPropagation(); if (!deleteNotif.isPending) setConfirmId(null) }}>
              <div role="alertdialog" aria-modal="true" aria-labelledby="admin-del-notif-title" onMouseDown={e => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
                <span className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600"><Trash2 size={22} /></span>
                <h3 id="admin-del-notif-title" className="text-lg font-bold text-gray-900">Delete Notification?</h3>
                <p className="mt-1.5 text-sm text-gray-600">Are you sure you want to delete this notification? This action cannot be undone.</p>
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
                  <button onClick={() => setConfirmId(null)} disabled={deleteNotif.isPending}
                    className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
                  <button onClick={() => deleteNotif.mutate(confirmId)} disabled={deleteNotif.isPending}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                    {deleteNotif.isPending ? 'Deleting…' : 'Delete Notification'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

          <div className="border-t border-gray-100 px-4 py-2.5">
            <Link
              to="/admin/notifications"
              onClick={() => setOpen(false)}
              className="text-xs text-primary-600 hover:text-primary-700 font-semibold"
            >
              Manage all notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

// The menu is grouped by what the person is doing, so 22 pages are not one long list.
const NAV_GROUPS = [
  { title: 'Overview', items: [
    { label: 'Dashboard', icon: LayoutDashboard, to: '/admin' },
  ] },
  { title: 'To review', items: [
    { label: 'Applications', icon: ClipboardList, to: '/admin/applications' },
    { label: 'Account Verification', icon: Shield, to: '/admin/verification' },
    { label: 'Support Inbox', icon: LifeBuoy, to: '/admin/support' },
    { label: 'Youth Feedback', icon: MessageSquare, to: '/admin/feedback' },
    { label: 'Community Reports', icon: Flag, to: '/admin/community-reports' },
    { label: 'SK Compliance Monitoring', icon: Landmark, to: '/admin/sk-compliance' },
  ] },
  { title: 'Youth and community', items: [
    { label: 'Youth Organizations', icon: Users, to: '/admin/yorp' },
    { label: 'Youth Participation', icon: UserCheck, to: '/admin/participation' },
    { label: 'SK Officials', icon: Users, to: '/admin/sk-officials' },
    { label: 'User Management', icon: UserCog, to: '/admin/users' },
    { label: 'Community Feed', icon: MessagesSquare, to: '/admin/community' },
  ] },
  { title: 'Programs and content', items: [
    { label: 'Programs', icon: FolderOpen, to: '/admin/programs' },
    { label: 'Project Monitoring', icon: CheckCheck, to: '/admin/projects' },
    { label: 'Calendar', icon: CalendarDays, to: '/admin/calendar' },
    { label: 'Featured Posts', icon: Newspaper, to: '/admin/featured' },
    { label: 'Library', icon: Library, to: '/admin/library' },
    { label: 'Surveys', icon: ClipboardList, to: '/admin/surveys' },
    { label: 'Polls', icon: Vote, to: '/admin/polls' },
    { label: 'Notifications', icon: Bell, to: '/admin/notifications' },
  ] },
  { title: 'Learning and opportunities', items: [
    { label: 'Learning & Recognition', icon: BookOpen, to: '/admin/lms' },
    { label: 'Jobs, Scholarships & Schools', icon: Briefcase, to: '/admin/jobs-schools' },
  ] },
  { title: 'Insights', items: [
    { label: 'Analytics', icon: BarChart3, to: '/admin/analytics' },
    { label: 'Reports', icon: FileText, to: '/admin/reports' },
  ] },
  { title: 'System', items: [
    { label: 'Policies', icon: Scale, to: '/admin/policies' },
    { label: 'Audit Log', icon: History, to: '/admin/audit-log' },
    { label: 'Assistant Data', icon: Database, to: '/admin/assistant-data' },
  ] },
]

/** The page the person is on, and the group it belongs to. */
function currentPage(pathname: string) {
  return featureOf(pathname)
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'A'
}

const ROLE_NAMES: Record<string, string> = { super_admin: 'Super Admin', lgu_admin: 'LYDO Admin' }

/** The account area of the top bar: photo, name and role. It opens a menu with My Space, the account pages and Log out. */
function AdminAccountMenu({ onLogout }: { onLogout: () => void }) {
  const user = useAuthStore().user
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  if (!user) return null
  const avatar = (size: string, text: string) => user.avatar_url
    ? <img src={user.avatar_url} alt="" className={cn(size, 'shrink-0 rounded-full object-cover ring-2 ring-accent-300/70')} />
    : <span aria-hidden className={cn(size, text, 'inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-primary-800 font-extrabold text-white ring-2 ring-accent-300/70')}>{initials(user.full_name)}</span>
  const roleName = ROLE_NAMES[user.role] ?? 'LYDO Admin'
  const items = [
    { to: '/admin/my-space', label: 'My Space', icon: UserRound },
    { to: '/admin/my-space#account', label: 'Account Details', icon: CreditCard },
    { to: '/admin/my-space#personal', label: 'Personal Information', icon: Shield },
  ]

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${user.full_name}`}
        className={cn('flex items-center gap-2.5 rounded-full border bg-paper-50 py-1 pl-1 pr-2 transition-colors hover:border-primary-300 hover:bg-primary-50 sm:pr-3', open ? 'border-primary-300 bg-primary-50' : 'border-ink-100')}>
        {avatar('h-9 w-9', 'text-sm')}
        <div className="hidden text-left leading-tight sm:block">
          <p className="max-w-[10rem] truncate text-sm font-bold text-ink-900">{user.full_name}</p>
          <p className="text-[11px] font-semibold text-ink-500">{roleName}</p>
        </div>
        <ChevronDown size={15} className={cn('shrink-0 text-ink-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-2xl">
          <div className="flex items-center gap-3 border-b border-ink-100 bg-gradient-to-br from-primary-50 to-white p-4">
            {avatar('h-12 w-12', 'text-base')}
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-extrabold text-ink-900">{user.full_name}</p>
              <p className="truncate text-xs text-ink-500">{user.email}</p>
              <span className="mt-1 inline-block rounded-full bg-primary-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-300">{roleName}</span>
            </div>
          </div>
          <div className="p-1.5">
            {items.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} role="menuitem" onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-700 transition-colors hover:bg-primary-50 hover:text-primary-700">
                <Icon size={16} className="text-ink-400" /> {label}
              </Link>
            ))}
          </div>
          <div className="border-t border-ink-100 p-1.5">
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onLogout() }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50">
              <LogOut size={16} /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function AdminLayout() {
  useStackedTables()
  const auth = useAuthStore()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [collapsed, setCollapsed] = useState(false)
  const { pathname } = useLocation()
  const page = currentPage(pathname)
  const [mobileOpen, setMobileOpen] = useState(false)

  const meQuery = useMe()

  // Pending-work counts shown as badges on the sidebar
  const isAdminUser = auth.isAuthenticated && (auth.user?.role === 'lgu_admin' || auth.user?.role === 'super_admin')
  const { data: navCounts } = useQuery<Record<string, number>>({
    queryKey: ['admin-nav-counts'],
    enabled: isAdminUser,
    refetchInterval: 60_000,
    queryFn: async () => {
      const list = (url: string, params?: Record<string, string>) =>
        apiClient.get(url, { params }).then(r => (Array.isArray(r.data) ? r.data : r.data.results ?? []) as { status: string }[]).catch(() => [])
      const [apps, ver, openTickets] = await Promise.all([
        list('/applications/'), list('/verification/admin/'),
        // the server's total, not the length of the first page
        apiClient.get('/support/tickets/', { params: { status: 'open' } }).then(r => Number(r.data?.count ?? 0)).catch(() => 0),
      ])
      const sch = await list('/applications/scholarship/')
      // organization applications that really wait for LYDO (a draft that was not sent yet does not count)
      const orgWaiting = await apiClient.get('/youth-orgs/registry/stats/').then(r => Number(r.data?.todo?.applications_waiting ?? 0) + Number(r.data?.todo?.under_review ?? 0)).catch(() => 0)
      const reports = await apiClient.get('/community/reports/counts/').then(r => Number(r.data?.open ?? 0)).catch(() => 0)
      const skq = await apiClient.get('/compliance/sk/queue/').then(r => (r.data?.to_verify?.length ?? 0) + (r.data?.ready_to_publish?.length ?? 0)).catch(() => 0)
      return {
        '/admin/sk-compliance': skq,
        // one menu entry for both lists: the badge adds them up, and the tabs inside show each one
        '/admin/applications': apps.filter(a => a.status === 'submitted' || a.status === 'under_review').length + sch.filter(a => a.status === 'submitted').length,
        '/admin/applications:jobs': apps.filter(a => a.status === 'submitted' || a.status === 'under_review').length,
        '/admin/applications:scholarships': sch.filter(a => a.status === 'submitted').length,
        '/admin/verification': ver.filter(v => v.status === 'pending' || v.status === 'reviewing').length,
        // LYDO only verifies organizations; the members of an organization are decided by its own leader
        '/admin/yorp': orgWaiting,
        '/admin/support': openTickets,
        '/admin/community-reports': reports,
      }
    },
  })

  // Unread notifications, counted for the menu page each one belongs to
  const notifQ = useAdminNotifs(isAdminUser)
  const unreadByPage: Record<string, number> = {}
  for (const n of notifQ.data ?? []) {
    if (n.is_read || n.notification_type === 'sk_compliance') continue
    const f = featureOf(n.link)
    if (f) unreadByPage[f.to] = (unreadByPage[f.to] ?? 0) + 1
  }
  // SK compliance submissions that were not opened yet: counted by the server from the real notification records (never a fixed number)
  const skUnreadQ = useQuery<number>({
    queryKey: ['admin-sk-unread'],
    enabled: isAdminUser,
    refetchInterval: 4000,
    queryFn: () => apiClient.get('/notifications/unread_count/', { params: { type: 'sk_compliance' } }).then(r => Number(r.data?.count ?? 0)).catch(() => 0),
  })
  const skUnread = skUnreadQ.data ?? 0
  // When a new notification arrives, the counts of work waiting on the menu are refreshed at once instead of on their own slower timer
  const unreadTotal = (notifQ.data ?? []).filter(n => !n.is_read).length
  const lastUnread = useRef(unreadTotal)
  useEffect(() => {
    if (unreadTotal > lastUnread.current) { qc.invalidateQueries({ queryKey: ['admin-nav-counts'] }); qc.invalidateQueries({ queryKey: ['admin-sk-unread'] }); qc.invalidateQueries({ queryKey: ['sk-compliance-queue'] }); qc.invalidateQueries({ queryKey: ['sk-submissions-unread'] }); qc.invalidateQueries({ queryKey: ['sk-compliance-overview'] }) }
    lastUnread.current = unreadTotal
  }, [unreadTotal, qc])

  // Opening a page reads the notifications that were about it
  useEffect(() => {
    if (!isAdminUser || !page) return
    const mine = (notifQ.data ?? []).filter(n => !n.is_read && n.notification_type !== 'sk_compliance' && n.notification_type !== 'community_reaction' && featureOf(n.link)?.to === page.to)
    if (!mine.length) return
    Promise.all(mine.map(n => apiClient.post(`/notifications/${n.id}/mark_read/`).catch(() => null)))
      .then(() => qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.to, notifQ.data])

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  if (!auth.isAuthenticated) {
    return <Navigate to="/admin/login" replace />
  }

  if (!auth.user) {
    if (meQuery.isError) return <Navigate to="/admin/login" replace />
    return <PageSpinner />
  }

  if (auth.user.role !== 'lgu_admin' && auth.user.role !== 'super_admin') {
    return <Navigate to="/admin/login" replace />
  }

  const handleLogout = async () => {
    const ok = await confirmDialog({
      title: 'Log out of the Admin Portal?',
      description: 'You will need to sign in again to continue.',
      confirmLabel: 'Log out', tone: 'primary',
    })
    if (!ok) return
    // the session ends on the server too: the refresh token is cancelled, not only forgotten by this browser
    const refresh = authStore.refresh
    if (refresh) authApi.logout(refresh).catch(() => {})
    authStore.logout()
    qc.clear()
    navigate('/admin/login')
  }

  return (
    <div className="flex h-screen bg-paper-50 overflow-hidden print:block print:h-auto print:overflow-visible">
      {/* Backdrop for the phone drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
      )}

      {/* Sidebar: slides in over the page on phones, stays a column on large screens */}
      <aside
        aria-label="Admin navigation"
        className={cn(
          'flex flex-col bg-gradient-to-b from-primary-900 via-primary-900 to-slate-950 text-white flex-shrink-0 transition-transform duration-300 print:hidden',
          'fixed inset-y-0 left-0 z-50 w-72 lg:static lg:z-auto lg:translate-x-0 lg:transition-all',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed ? 'lg:w-[4.5rem]' : 'lg:w-72'
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-4 py-5 border-b border-white/10 min-h-[76px]">
          <LydoLogo size={38} className="rounded-xl flex-shrink-0 shadow-lg ring-1 ring-white/20" />
          <div className={cn('min-w-0 flex-1 leading-tight', collapsed && 'lg:hidden')}>
            <p className="font-display text-lg font-extrabold text-white tracking-tight truncate">LYDOP</p>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-300 truncate">LGU Admin Portal</p>
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
            className="lg:hidden p-1.5 rounded-lg text-primary-200 hover:text-white hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,.2)_transparent]">
          {NAV_GROUPS.map((group, gi) => (
            <div key={group.title} className={cn(gi > 0 && 'mt-4')}>
              <p className={cn('mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-primary-200/60', collapsed && 'lg:hidden')}>{group.title}</p>
              {collapsed && gi > 0 && <div className="mx-3 mb-2 hidden border-t border-white/10 lg:block" />}
              <div className="space-y-0.5">
                {group.items.map(({ label, icon: Icon, to }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/admin'}
                    title={collapsed ? label : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'relative flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors group',
                        isActive
                          ? 'bg-white/12 text-white shadow-inner'
                          : 'text-primary-100/80 hover:text-white hover:bg-white/8'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span aria-hidden className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-accent-400" />}
                        <Icon size={18} className={cn('flex-shrink-0 transition-colors', isActive ? 'text-accent-300' : 'text-primary-200/70 group-hover:text-accent-300')} />
                        {((unreadByPage[to] ?? 0) > 0 || (to === '/admin/sk-compliance' && skUnread > 0)) && collapsed && (
                          <span aria-hidden className="absolute right-2 top-1.5 hidden h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-primary-900 lg:block" />
                        )}
                        <span className={cn('truncate flex-1', collapsed && 'lg:hidden')}>{label}</span>
                        {to === '/admin/sk-compliance' && skUnread > 0 && (
                          <span
                            className={cn('inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-extrabold text-white shadow-[0_0_0_2px_rgba(0,20,80,0.9)]', collapsed && 'lg:hidden')}
                            title={`${skUnread} new SK submission${skUnread === 1 ? '' : 's'} not opened yet`}
                            aria-label={`${skUnread} new SK submissions`}
                          >
                            {skUnread > 99 ? '99+' : skUnread}
                          </span>
                        )}
                        {(unreadByPage[to] ?? 0) > 0 && (
                          <span
                            className={cn('inline-flex items-center gap-1 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white', collapsed && 'lg:hidden')}
                            title={`${unreadByPage[to]} new notification${unreadByPage[to] === 1 ? '' : 's'}`}
                          >
                            <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                            {unreadByPage[to]} new
                          </span>
                        )}
                        {(navCounts?.[to] ?? 0) > 0 && (
                          <span
                            className={cn('inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-accent-400 text-primary-900 text-[11px] font-extrabold', collapsed && 'lg:hidden')}
                            aria-label={`${navCounts?.[to]} pending`}
                          >
                            {(navCounts?.[to] ?? 0) > 99 ? '99+' : navCounts?.[to]}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Collapse toggle */}
        <div className="hidden lg:block border-t border-white/10 p-2">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-primary-200 hover:text-white hover:bg-white/10 transition-colors text-sm"
          >
            {collapsed ? <ChevronRight size={16} /> : <><ChevronLeft size={16} /><span>Collapse</span></>}
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-col flex-1 min-w-0">
        {/* Topbar */}
        <header className="relative z-30 flex items-center justify-between gap-3 px-4 sm:px-8 py-3.5 bg-white/90 backdrop-blur border-b border-ink-100 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              aria-expanded={mobileOpen}
              className="p-1.5 -ml-1.5 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 lg:hidden"
            >
              <Menu size={22} />
            </button>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-primary-600 max-[479px]:hidden">{page?.group ?? 'Admin Portal'}</p>
              <p className="font-display text-lg font-extrabold tracking-tight text-ink-900 max-sm:line-clamp-2 max-sm:text-base sm:truncate">{page?.label ?? 'Admin Portal'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden xl:inline text-sm text-ink-500">
              {new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </span>
            <AdminNotificationBell />
            <AdminAccountMenu onLogout={handleLogout} />
          </div>
        </header>

        {/* Page content */}
        <main className="admin-main flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 print:overflow-visible print:p-0">
          {/* on a very wide screen the page keeps a comfortable width instead of stretching across the whole monitor */}
          <div className="mx-auto w-full max-w-[110rem]">
            <Outlet />
          </div>
        </main>
      </div>
      <ConfirmDialogHost />
    </div>
  )
}
