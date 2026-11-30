import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { Outlet, NavLink, useNavigate, useLocation, Link } from 'react-router-dom'
import { Navigate } from 'react-router-dom'
import {
  LayoutDashboard, FolderOpen, Users, ClipboardCheck, BarChart3,
  CalendarDays, BookOpen, ClipboardList, GraduationCap, UserCog, Library,
  Briefcase, Bell, Shield, LogOut, ChevronLeft, ChevronRight, Menu,
  Newspaper, FileText, CheckCheck, X, History, UserCheck, LifeBuoy, Landmark, Scale, MoreVertical, Trash2, Flag,
} from 'lucide-react'
import { useAuthStore, authStore } from '@/store/authStore'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useMe } from '@/hooks/useAuth'
import { cn, formatDate } from '@/utils'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { ConfirmDialogHost, confirmDialog } from '@/components/ui/ConfirmDialog'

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
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => { if (!open) { setMenu(null); setConfirmId(null) } }, [open])

  const { data: notifications = [] } = useAdminNotifs()

  const unreadCount = notifications.filter(n => !n.is_read).length

  const markRead = useMutation({
    mutationFn: (id: number) => apiClient.post(`/notifications/${id}/mark_read/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }),
  })

  const markAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/mark_all_read/'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }),
  })

  const deleteAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/delete_all/'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] }),
  })
  const askDeleteAll = async () => {
    if (await confirmDialog({ title: 'Delete all notifications?', description: 'All your notifications will be permanently removed. This cannot be undone.', confirmLabel: 'Yes, delete all', cancelLabel: 'Keep them', tone: 'danger', icon: 'trash' })) deleteAll.mutate()
  }

  // delete ONE notification of the signed-in admin (the server refuses anyone else's and the announcements)
  const deleteNotif = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/notifications/${id}/`),
    onSuccess: () => {
      setConfirmId(null)
      qc.invalidateQueries({ queryKey: ['admin-notifications-bell'] })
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
    <div ref={ref} className="sm:relative">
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
        <div className="absolute inset-x-3 top-full mt-2 sm:inset-x-auto sm:right-0 sm:w-80 bg-white rounded-xl shadow-2xl border border-gray-200 z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <span className="font-semibold text-sm text-gray-800">Notifications</span>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  onClick={() => markAll.mutate()}
                  className="text-xs text-primary-600 hover:text-primary-700 font-medium flex items-center gap-1"
                >
                  <CheckCheck size={12} /> Mark all read
                </button>
              )}
              {notifications.length > 0 && (
                <button onClick={askDeleteAll} disabled={deleteAll.isPending} className="text-xs text-red-600 hover:text-red-700 font-medium flex items-center gap-1 disabled:opacity-50">
                  <Trash2 size={12} /> Delete all
                </button>
              )}
              <button onClick={() => setOpen(false)}>
                <X size={15} className="text-gray-400 hover:text-gray-600" />
              </button>
            </div>
          </div>

          <div className="max-h-[60vh] sm:max-h-80 overflow-y-auto divide-y divide-gray-50">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-400 text-sm">
                <Bell size={28} className="mx-auto mb-2 opacity-30" />
                No notifications
              </div>
            ) : (
              notifications.map(n => (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.is_read) markRead.mutate(n.id)
                    if (n.link) { setOpen(false); navigate(n.link) }
                  }}
                  className={cn(
                    'group relative px-4 py-3 pr-11 cursor-pointer hover:bg-gray-50 transition-colors',
                    !n.is_read && 'bg-blue-50/50'
                  )}
                >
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
                      'absolute top-2.5 right-2 inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-all hover:bg-gray-200 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
                      'sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
                      menu?.id === n.id && 'sm:opacity-100 bg-gray-200 text-gray-800',
                    )}
                  >
                    <MoreVertical size={16} />
                  </button>
                  <div className="flex items-start gap-2.5">
                    <div className={cn(
                      'w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5',
                      n.notification_type === 'project' ? 'bg-primary-100' : 'bg-gray-100'
                    )}>
                      {n.notification_type === 'project'
                        ? <FileText size={13} className="text-primary-600" />
                        : <Bell size={13} className="text-gray-500" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={cn('text-sm leading-snug truncate', !n.is_read ? 'font-semibold text-gray-900' : 'text-gray-700')}>
                        {n.title}
                      </p>
                      <p className="text-xs text-gray-500 line-clamp-2 mt-0.5">{n.message}</p>
                      {(() => {
                        const f = featureOf(n.link)
                        return f ? (
                          <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-bold text-primary-700">
                            <f.icon size={10} /> {f.label}
                          </span>
                        ) : null
                      })()}
                      <p className="text-[10px] text-gray-400 mt-1">{formatDate(n.created_at)}</p>
                    </div>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary-500 flex-shrink-0 mt-1.5" />}
                  </div>
                </div>
              ))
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
    { label: 'Community Reports', icon: Flag, to: '/admin/community-reports' },
    { label: 'SK Compliance Monitoring', icon: Landmark, to: '/admin/sk-compliance' },
  ] },
  { title: 'Youth and community', items: [
    { label: 'Youth Organizations', icon: Users, to: '/admin/yorp' },
    { label: 'Youth Participation', icon: UserCheck, to: '/admin/participation' },
    { label: 'SK Officials', icon: Users, to: '/admin/sk-officials' },
    { label: 'User Management', icon: UserCog, to: '/admin/users' },
  ] },
  { title: 'Programs and content', items: [
    { label: 'Programs', icon: FolderOpen, to: '/admin/programs' },
    { label: 'Project Monitoring', icon: CheckCheck, to: '/admin/projects' },
    { label: 'Calendar', icon: CalendarDays, to: '/admin/calendar' },
    { label: 'Featured Posts', icon: Newspaper, to: '/admin/featured' },
    { label: 'Library', icon: Library, to: '/admin/library' },
    { label: 'Surveys', icon: ClipboardList, to: '/admin/surveys' },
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
  ] },
]

/** The page the person is on, and the group it belongs to. */
function currentPage(pathname: string) {
  return featureOf(pathname)
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'A'
}

export default function AdminLayout() {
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
      const [apps, ver, tix] = await Promise.all([
        list('/applications/'), list('/verification/admin/'), list('/support/tickets/', { status: 'open' }),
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
        '/admin/support': tix.filter(t => t.status === 'open').length,
        '/admin/community-reports': reports,
      }
    },
  })

  // Unread notifications, counted for the menu page each one belongs to
  const notifQ = useAdminNotifs(isAdminUser)
  const unreadByPage: Record<string, number> = {}
  for (const n of notifQ.data ?? []) {
    if (n.is_read) continue
    const f = featureOf(n.link)
    if (f) unreadByPage[f.to] = (unreadByPage[f.to] ?? 0) + 1
  }
  // When a new notification arrives, the counts of work waiting on the menu are refreshed at once instead of on their own slower timer
  const unreadTotal = (notifQ.data ?? []).filter(n => !n.is_read).length
  const lastUnread = useRef(unreadTotal)
  useEffect(() => {
    if (unreadTotal > lastUnread.current) qc.invalidateQueries({ queryKey: ['admin-nav-counts'] })
    lastUnread.current = unreadTotal
  }, [unreadTotal, qc])

  // Opening a page reads the notifications that were about it
  useEffect(() => {
    if (!isAdminUser || !page) return
    const mine = (notifQ.data ?? []).filter(n => !n.is_read && featureOf(n.link)?.to === page.to)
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

  const handleLogout = () => {
    authStore.logout()
    qc.clear()
    navigate('/admin/login')
  }

  return (
    <div className="flex h-screen bg-paper-50 overflow-hidden">
      {/* Backdrop for the phone drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
      )}

      {/* Sidebar: slides in over the page on phones, stays a column on large screens */}
      <aside
        aria-label="Admin navigation"
        className={cn(
          'flex flex-col bg-gradient-to-b from-primary-900 via-primary-900 to-slate-950 text-white flex-shrink-0 transition-transform duration-300',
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
                        {(unreadByPage[to] ?? 0) > 0 && collapsed && (
                          <span aria-hidden className="absolute right-2 top-1.5 hidden h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-primary-900 lg:block" />
                        )}
                        <span className={cn('truncate flex-1', collapsed && 'lg:hidden')}>{label}</span>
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
        <header className="relative z-30 flex items-center justify-between gap-3 px-4 sm:px-8 py-3.5 bg-white/90 backdrop-blur border-b border-ink-100">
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
              <p className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-primary-600">{page?.group ?? 'Admin Portal'}</p>
              <p className="truncate font-display text-lg font-extrabold tracking-tight text-ink-900">{page?.label ?? 'Admin Portal'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden xl:inline text-sm text-ink-500">
              {new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </span>
            <AdminNotificationBell />
            <div className="flex items-center gap-2.5 rounded-full border border-ink-100 bg-paper-50 py-1 pl-1 pr-1 sm:pr-4">
              <span aria-hidden className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-primary-800 text-sm font-extrabold text-white ring-2 ring-accent-300/70">{initials(auth.user.full_name)}</span>
              <div className="hidden sm:block text-left leading-tight">
                <p className="text-sm font-bold text-ink-900">{auth.user.full_name}</p>
                <p className="text-[11px] font-semibold capitalize text-ink-500">{auth.user.role.replace('_', ' ')}</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors font-medium"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="admin-main flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
      <ConfirmDialogHost />
    </div>
  )
}
