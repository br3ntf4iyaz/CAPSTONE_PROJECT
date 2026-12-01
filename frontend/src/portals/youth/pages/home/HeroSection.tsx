import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Briefcase, CalendarDays, ChevronDown, GraduationCap, Sparkles, Users } from 'lucide-react'
import type { PublicStats } from './types'

const HERO_IMAGES = [
  '/images/activities/hero-youth-1.jpg',
  '/images/activities/hero-youth-2.jpg',
]

/** Counts up to a number once, unless the visitor prefers reduced motion. */
function CountUp({ value }: { value: number }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(value); return }
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 1200)
      setN(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{n.toLocaleString()}</>
}

export function HeroSection({ isAuthenticated, stats }: { isAuthenticated: boolean; stats?: PublicStats | null }) {
  // Background slideshow: crossfade + Ken Burns zoom
  const [heroIdx, setHeroIdx] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setHeroIdx(i => (i + 1) % HERO_IMAGES.length), 8000)
    return () => clearInterval(t)
  }, [])

  return (
    <section className="relative overflow-hidden bg-primary-900 text-white">
      {/* Hero background slideshow — crossfade + Ken Burns zoom */}
      {HERO_IMAGES.map((src, i) => (
        <img
          key={src}
          src={src}
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
          style={{
            opacity: i === heroIdx ? 1 : 0,
            transition: 'opacity 1.8s ease-in-out',
            animation: i === heroIdx ? 'heroZoom 16s ease-out forwards' : 'none',
            transform: i === heroIdx ? undefined : 'scale(1)',
          }}
        />
      ))}
      {/* Ken Burns keyframe */}
      <style>{`
        @keyframes heroZoom {
          from { transform: scale(1.08); }
          to   { transform: scale(1.0); }
        }
        @keyframes heroFloat {
          0%, 100% { translate: 0 0; }
          50%      { translate: 0 -10px; }
        }
        .hero-float { animation: heroFloat 7s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .hero-float { animation: none; } }
      `}</style>
      {/* Dark gradient overlay — keeps text readable */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary-900/80 via-primary-800/75 to-primary-900/85 pointer-events-none" />
      {/* Decorative dotted grid */}
      <div
        className="absolute inset-0 opacity-[0.06] pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div aria-hidden className="absolute -top-20 -right-20 w-96 h-96 rounded-full bg-accent-400/15 blur-3xl pointer-events-none" />

      <div className="relative mx-auto max-w-[90rem] px-4 sm:px-6 lg:px-10 pt-14 pb-28 sm:pt-20 sm:pb-36">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-8">
          {/* ── Words ── */}
          <div className="text-center lg:col-span-7 lg:text-left">
            <div
              className="reveal inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-sm text-[12px] font-semibold mb-6"
              style={{ ['--delay' as any]: '0ms' }}
            >
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-300 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent-300" /></span>
              <span>Local Youth Development Office · Lucena City</span>
            </div>

            <h1
              className="reveal font-display font-extrabold text-5xl sm:text-6xl xl:text-7xl 2xl:text-8xl leading-[1.02] tracking-tighter2 mb-6"
              style={{ ['--delay' as any]: '120ms' }}
            >
              Built for{' '}
              <span className="relative inline-block">
                <span className="relative z-10 text-accent-300">young Lucenahins</span>
                <span className="absolute left-0 right-0 bottom-1 h-3 bg-accent-400/30 rounded-sm -z-0" />
              </span>
              <br />
              ready to lead.
            </h1>

            <p
              className="reveal mx-auto lg:mx-0 max-w-xl text-primary-100 text-lg xl:text-xl leading-relaxed mb-9"
              style={{ ['--delay' as any]: '240ms' }}
            >
              Programs, events, scholarships, and opportunities &mdash; curated by the
              LYDO for every barangay and every young person in the city.
            </p>

            <div
              className="reveal flex flex-col sm:flex-row gap-3 justify-center lg:justify-start"
              style={{ ['--delay' as any]: '360ms' }}
            >
              {isAuthenticated ? (
                <Link to="/dashboard" className="btn-accent text-base">
                  Go to my dashboard <ArrowRight size={16} />
                </Link>
              ) : (
                <Link to="/register" className="btn-accent text-base">
                  Create your account <ArrowRight size={16} />
                </Link>
              )}
              <a href="#how-it-works" className="btn-ghost-on-dark text-base">
                Explore the platform
              </a>
            </div>

            {/* Quick doors: the four things people come here for */}
            <div
              className="reveal mt-9 flex flex-wrap justify-center gap-2.5 lg:justify-start"
              style={{ ['--delay' as any]: '440ms' }}
            >
              {[
                { to: '/scholarships', label: 'Scholarships', Icon: GraduationCap },
                { to: '/events', label: 'Events', Icon: CalendarDays },
                { to: '/jobs', label: 'Jobs', Icon: Briefcase },
                { to: '/organizations', label: 'Youth organizations', Icon: Users },
              ].map(({ to, label, Icon }) => (
                <Link
                  key={to}
                  to={to}
                  className="group inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-accent-300/70 hover:bg-white/20"
                >
                  <Icon size={15} className="text-accent-300" />
                  {label}
                  <ArrowRight size={13} className="-ml-0.5 opacity-0 transition-all group-hover:ml-0 group-hover:opacity-100" />
                </Link>
              ))}
            </div>
          </div>

          {/* ── Photo collage (wide screens): real photos of LYDO activities, with the live numbers floating on them ── */}
          <div className="reveal relative hidden h-[34rem] lg:col-span-5 lg:block xl:h-[38rem]" style={{ ['--delay' as any]: '300ms' }} aria-hidden>
            <figure className="hero-float absolute right-0 top-0 w-[72%] rotate-[3deg] overflow-hidden rounded-[2rem] border-4 border-white/90 shadow-2xl shadow-black/40" style={{ animationDelay: '0s' }}>
              <img src="/images/activities/youth-training.jpg" alt="" className="aspect-[4/3] w-full object-cover" decoding="async" />
            </figure>
            <figure className="hero-float absolute bottom-0 left-0 w-[62%] -rotate-[4deg] overflow-hidden rounded-[2rem] border-4 border-accent-300 shadow-2xl shadow-black/40" style={{ animationDelay: '-2.5s' }}>
              <img src="/images/activities/sk-dalahican-1.jpg" alt="" className="aspect-[4/3] w-full object-cover" decoding="async" />
            </figure>
            <div className="hero-float absolute right-[4%] bottom-[10%] rounded-2xl border border-white/30 bg-primary-900/70 px-5 py-4 text-center shadow-xl backdrop-blur-md" style={{ animationDelay: '-1.2s' }}>
              <p className="font-display text-4xl font-extrabold leading-none text-accent-300">{stats?.registered_youth != null ? <CountUp value={Number(stats.registered_youth)} /> : '—'}</p>
              <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary-100">Registered youth</p>
            </div>
            <div className="hero-float absolute left-[6%] top-[6%] flex items-center gap-2.5 rounded-full border border-white/30 bg-white/90 py-2 pl-2 pr-5 shadow-xl" style={{ animationDelay: '-3.6s' }}>
              <span className="grid h-9 w-9 place-items-center rounded-full bg-primary-600 text-white"><Sparkles size={16} /></span>
              <span className="text-sm font-bold text-primary-900">Made for every barangay</span>
            </div>
          </div>
        </div>

        {/* Social proof stats strip */}
        <div
          className="reveal mx-auto mt-14 grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-4"
          style={{ ['--delay' as any]: '520ms' }}
        >
          {[
            { value: stats?.registered_youth, label: 'Registered youth' },
            { value: stats?.barangay_sk_councils, label: 'Barangay SK councils' },
            { value: stats?.youth_organizations, label: 'Youth organizations' },
            { value: stats?.active_jobs, label: 'Open jobs' },
          ].map(({ value, label }) => (
            <div key={label} className="rounded-2xl border border-white/15 bg-white/10 px-4 py-4 text-center backdrop-blur-sm transition-colors hover:bg-white/15">
              <p className="font-display font-extrabold text-3xl sm:text-4xl text-accent-300 leading-none">
                {value != null ? <CountUp value={Number(value)} /> : '—'}
              </p>
              <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-primary-100">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <a href="#how-it-works" aria-label="Scroll down" className="absolute bottom-10 left-1/2 hidden -translate-x-1/2 text-white/60 transition-colors hover:text-accent-300 sm:block">
        <ChevronDown size={26} className="animate-bounce" />
      </a>

      {/* Bottom curve */}
      <svg className="absolute bottom-0 left-0 right-0 w-full text-paper-50" viewBox="0 0 1440 60" fill="currentColor" preserveAspectRatio="none" aria-hidden>
        <path d="M0,60 L0,30 Q360,0 720,30 T1440,30 L1440,60 Z" />
      </svg>
    </section>
  )
}
