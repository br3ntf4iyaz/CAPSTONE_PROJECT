import { useEffect, useState } from 'react'
import { Outlet, NavLink, Link, useLocation } from 'react-router-dom'
import {
  Menu, X, LayoutDashboard, Home, Newspaper, BookOpen, CalendarDays, Briefcase, Users, Library, HandHeart,
  MessageSquareWarning, ChevronDown, LayoutGrid,
} from 'lucide-react'
import { ViewableLogo } from '@/components/ui/LydoLogo'
import { inSection } from '@/components/ui/navSection'
import PublicFooter from '../components/PublicFooter'
import { cn } from '@/utils'
import { useAuthStore } from '@/store/authStore'
import { useMe } from '@/hooks/useAuth'
import FloatingChatbot from '../components/FloatingChatbot'
import NavGlider from '@/components/ui/NavGlider'
import { ConfirmDialogHost } from '@/components/ui/ConfirmDialog'

// The same places, in the same order, as the bar a signed-in person sees. Looking around is free; doing something asks to sign in.
const MAIN_LINKS = [
  { label: 'Home', icon: Home, to: '/' },
  { label: 'News', icon: Newspaper, to: '/news' },
  { label: 'Events', icon: CalendarDays, to: '/events' },
  { label: 'Programs', icon: LayoutGrid, to: '/programs' },
  { label: 'Learn', icon: BookOpen, to: '/learn' },
  { label: 'Opportunities', icon: Briefcase, to: '/opportunities' },
  { label: 'Community', icon: Users, to: '/community' },
]
const MORE_LINKS = [
  { label: 'Resources', icon: Library, to: '/resources' },
  { label: 'Participate', icon: HandHeart, to: '/participate' },
  { label: 'Need Help?', icon: MessageSquareWarning, to: '/help' },
]

const navItemClass = (active: boolean) => cn('lyd-tab px-1.5 min-[1180px]:px-2 min-[1280px]:px-2.5 2xl:px-3.5 min-h-[44px]', active && 'is-active')

/** The less used places, in one menu. The button shows the name of the page when the person is on one of them. */
function PublicMore() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const current = MORE_LINKS.find(l => inSection(l.to, pathname))
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <div className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className={cn(navItemClass(!!current), !current && open && 'is-open')}>
        {current ? current.label : 'More'} <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[60]" onMouseDown={() => setOpen(false)} aria-hidden />
          <div role="menu" className="absolute right-0 top-full z-[61] mt-2 w-56 rounded-2xl border border-ink-100 bg-white py-1.5 shadow-xl">
            {MORE_LINKS.map(({ label, icon: Icon, to }) => (
              <NavLink key={to} to={to} role="menuitem" onClick={() => setOpen(false)}
                className={cn('flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold transition-colors', inSection(to, pathname) ? 'bg-primary-50 text-primary-700' : 'text-ink-700 hover:bg-primary-50 hover:text-primary-700')}>
                <Icon size={16} /> {label}
              </NavLink>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default function YouthPublicLayout({ contained = false }: { contained?: boolean }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { pathname, key } = useLocation()
  // just arrived and nothing pressed yet (the router calls that first entry 'default'): Home is not gold until the person presses it
  const justArrived = key === 'default'
  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      setScrolled(window.scrollY > 8)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (raf) cancelAnimationFrame(raf) }
  }, [])
  const auth = useAuthStore()
  // Re-hydrate user on refresh so the auth-aware nav works correctly
  useMe()
  const isLoggedIn = auth.isAuthenticated && !!auth.user

  return (
    <div className="min-h-screen flex flex-col bg-paper-50">
      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className={cn('lyd-header sticky top-0 z-50', scrolled && 'is-scrolled')}>
        <span aria-hidden className="lyd-aura" />
        <div className="relative w-full px-4 sm:px-6 lg:px-8">
          <div className="pub-head-row flex items-center justify-between h-16 gap-4">

            {/* Brand */}
            <div className="flex items-center gap-2.5 flex-shrink-0 px-1">
              <ViewableLogo size={44} />
              <Link
                to="/"
                aria-label="LYDO home"
                className="flex flex-col leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-lg"
              >
                <span className="lyd-word font-display font-extrabold text-xl tracking-tightish">
                  LYDO
                </span>
                <span className="text-[10px] font-bold text-accent-300 uppercase tracking-[0.18em]">
                  Local Youth
                </span>
              </Link>
            </div>

            {/* Desktop nav */}
            {/* The links stay in the middle of the window, over the content below. On a wide window (or zoomed out) they run exactly
                from the left edge to the right edge of the page content, while the logo and Sign in stay at the edges (see .pub-head-row). */}
            {/* room on both sides: between the LYDO logo and Home, and between More and Sign in */}
            <nav aria-label="Main" className="relative hidden min-w-0 flex-1 items-center justify-center gap-0.5 lg:flex min-[1280px]:w-full min-[1280px]:max-w-[76rem] min-[1280px]:justify-between min-[1280px]:justify-self-center min-[1536px]:mx-14">
              <NavGlider />
              {/* the gold pill is for a place the person pressed their way to, so Home stays plain on the first arrival */}
              {MAIN_LINKS.map(({ label, icon: Icon, to }) => (
                <NavLink key={to} to={to} end={to === '/'} data-quiet={to === '/' && justArrived ? '' : undefined} className={navItemClass(inSection(to, pathname))}>
                  <Icon size={16} className="hidden min-[1760px]:block" aria-hidden /> {label}
                </NavLink>
              ))}
              <PublicMore />
            </nav>

            {/* Right side */}
            <div className="flex items-center gap-2 min-[1536px]:ml-8">
              {isLoggedIn ? (
                <>
                  <span className="hidden sm:block text-sm font-semibold text-primary-100 truncate max-w-[120px]">
                    {auth.user!.first_name}
                  </span>
                  <Link
                    to="/dashboard"
                    className="lyd-cta hidden sm:inline-flex"
                  >
                    <LayoutDashboard size={15} /> Dashboard
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden sm:inline-flex items-center font-semibold text-[15px] px-4 min-h-[44px] text-white/85 hover:text-white hover:bg-white/10 transition-colors rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/register"
                    className="lyd-cta hidden sm:inline-flex"
                  >
                    Get started
                  </Link>
                </>
              )}

              {/* Mobile hamburger */}
              <button
                className="lg:hidden p-2.5 rounded-lg text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
                onClick={() => setMobileOpen(!mobileOpen)}
                aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileOpen}
                aria-controls="mobile-menu"
              >
                {mobileOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile dropdown */}
        {mobileOpen && (
          <div id="mobile-menu" className="lg:hidden max-h-[calc(100vh-4.5rem)] overflow-y-auto border-t border-ink-100 bg-white px-4 py-3 space-y-1">
            {[...MAIN_LINKS, ...MORE_LINKS].map(({ label, icon: Icon, to }) => (
              <NavLink key={to} to={to} end={to === '/'} onClick={() => setMobileOpen(false)}
                className={cn('flex min-h-[44px] items-center gap-3 rounded-lg px-3 font-semibold', inSection(to, pathname) ? 'bg-primary-50 text-primary-700' : 'text-ink-700 hover:bg-primary-50 hover:text-primary-700')}>
                <Icon size={18} /> {label}
              </NavLink>
            ))}
            <div className="pt-2 border-t border-ink-100 mt-2">
              {isLoggedIn ? (
                <Link to="/dashboard" onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center gap-2 min-h-[44px] font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors shadow-sm">
                  <LayoutDashboard size={16} /> Go to Dashboard
                </Link>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link to="/login" onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-center min-h-[44px] font-semibold text-primary-700 border border-primary-200 hover:bg-primary-50 rounded-xl transition-colors">
                    Sign in
                  </Link>
                  <Link to="/register" onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-center min-h-[44px] font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors shadow-sm">
                    Get started
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Page content */}
      <main className={cn('plain-ui flex-1', contained && 'mx-auto w-full max-w-[80rem] px-4 py-6 sm:px-6 lg:px-8')}>
        <Outlet />
      </main>
      <ConfirmDialogHost />

      <FloatingChatbot />

      <PublicFooter links={[...MAIN_LINKS, ...MORE_LINKS]} />
    </div>
  )
}
