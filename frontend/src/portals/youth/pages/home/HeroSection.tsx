import { plural } from '@/utils/plural'
import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown, Sparkles } from 'lucide-react'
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

  // The photo moves slower than the page (parallax), and a soft light follows the pointer. Both are skipped for reduced motion / touch screens.
  const sectionRef = useRef<HTMLElement>(null)
  const bgRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sec = sectionRef.current
    const bg = bgRef.current
    if (!sec || !bg || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const y = Math.max(0, Math.min(window.scrollY, sec.offsetHeight))
        bg.style.transform = `translate3d(0, ${Math.round(y * 0.22)}px, 0)`
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    const fine = window.matchMedia?.('(pointer: fine)').matches
    const onMove = (e: PointerEvent) => {
      const r = sec.getBoundingClientRect()
      sec.style.setProperty('--mx', `${e.clientX - r.left}px`)
      sec.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    if (fine) sec.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (fine) sec.removeEventListener('pointermove', onMove)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <section ref={sectionRef} className="relative overflow-hidden bg-primary-900 text-white">
      {/* Hero background slideshow — crossfade + Ken Burns zoom, inside a layer that moves slowly with the scroll */}
      <div ref={bgRef} className="pointer-events-none absolute inset-x-0 -top-[25%] bottom-0 will-change-transform">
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
      </div>
      {/* Ken Burns keyframe */}
      <style>{`
        @keyframes heroZoom {
          from { transform: scale(1.08); }
          to   { transform: scale(1.0); }
        }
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
      <div aria-hidden className="hero-glow absolute -top-20 -right-20 w-96 h-96 rounded-full bg-accent-400/15 blur-3xl pointer-events-none" />
      {/* soft light that follows the pointer (wide screens with a mouse) */}
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden opacity-70 md:block" style={{ background: 'radial-gradient(520px circle at var(--mx, 50%) var(--my, 30%), rgba(252, 209, 22, 0.13), transparent 62%)' }} />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-24 sm:pt-20 sm:pb-32">
        <div className="max-w-3xl mx-auto text-center">
          <div>
            <div
              className="reveal inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-sm text-[12px] font-semibold mb-6"
              style={{ ['--delay' as any]: '0ms' }}
            >
              <Sparkles size={14} className="text-accent-300" />
              <span>Local Youth Development Office</span>
            </div>

            <h1
              className="reveal font-display font-extrabold text-5xl sm:text-6xl lg:text-7xl leading-[1.02] tracking-tighter2 mb-6"
              style={{ ['--delay' as any]: '120ms' }}
            >
              Built for{' '}
              <span className="relative inline-block">
                <span className="relative z-10 text-accent-300">young Lucenahins</span>
                <span className="hl-draw absolute left-0 right-0 bottom-1 h-3 bg-accent-400/30 rounded-sm -z-0" />
              </span>
              <br />
              ready to lead.
            </h1>

            <p
              className="reveal max-w-xl mx-auto text-primary-100 text-lg leading-relaxed mb-10"
              style={{ ['--delay' as any]: '240ms' }}
            >
              Programs, events, scholarships, and opportunities &mdash; curated by the
              LYDO for every barangay and every young person in the city.
            </p>

            <div
              className="reveal flex flex-col sm:flex-row gap-3 justify-center"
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

            {/* Social proof stats strip */}
            <div
              className="reveal grid grid-cols-2 sm:grid-cols-4 gap-3 mt-12"
              style={{ ['--delay' as any]: '480ms' }}
            >
              {[
                { value: stats?.registered_youth, label: 'Registered Youth' },
                { value: stats?.barangay_sk_councils, label: plural(stats?.barangay_sk_councils, 'Barangay SK Council') },
                { value: stats?.youth_organizations, label: plural(stats?.youth_organizations, 'Youth Organization') },
                { value: stats?.active_jobs, label: plural(stats?.active_jobs, 'Open Job') },
              ].map(({ value, label }) => (
                <div key={label} className="rounded-2xl border border-white/15 bg-white/10 px-4 py-4 text-center backdrop-blur-sm">
                  <p className="font-display font-extrabold text-3xl sm:text-4xl text-accent-300 leading-none">
                    {value != null ? <CountUp value={Number(value)} /> : '—'}
                  </p>
                  <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-primary-100">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <a href="#how-it-works" aria-label="Scroll down" className="absolute bottom-8 left-1/2 z-10 hidden -translate-x-1/2 rounded-full p-2.5 text-white/70 transition-colors hover:bg-white/10 hover:text-accent-300 sm:block">
        <ChevronDown size={26} className="animate-bounce" />
      </a>

      {/* Bottom curve */}
      <svg className="pointer-events-none absolute bottom-0 left-0 right-0 w-full text-paper-50" viewBox="0 0 1440 60" fill="currentColor" preserveAspectRatio="none" aria-hidden>
        <path d="M0,60 L0,30 Q360,0 720,30 T1440,30 L1440,60 Z" />
      </svg>
    </section>
  )
}
