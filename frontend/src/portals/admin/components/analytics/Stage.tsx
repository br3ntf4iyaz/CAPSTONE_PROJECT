import { useEffect, useId, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { BarChart3 } from 'lucide-react'
import { AnimatedNumber } from '@/components/charts'
import { cn } from '@/utils'
import { plural } from '@/utils/plural'

/**
 * The moving parts of the Analytics page: the banner that draws the year's participation line, the number tiles with their
 * gauges and small lines, and sections that rise into view while scrolling. All of it stands still for somebody who asked
 * their device for less motion (see "analytics stage" in index.css).
 */

export interface MonthPoint { label: string; value: number }

/**
 * Its children rise into view the first time they are scrolled to, and are mounted again at that moment, so their charts and
 * numbers animate in front of the reader instead of unseen below the fold.
 */
export function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !ref.current) return
    let answered = false
    const watch = new IntersectionObserver(entries => {
      answered = true
      if (entries.some(e => e.isIntersecting)) { setSeen(true); watch.disconnect() }
    }, { rootMargin: '0px 0px -8% 0px' })
    watch.observe(ref.current)
    // a browser that never reports must not leave the page empty
    const fallback = window.setTimeout(() => { if (!answered) setSeen(true) }, 900)
    return () => { watch.disconnect(); window.clearTimeout(fallback) }
  }, [seen])
  return (
    <div ref={ref} className={cn('an-reveal', seen && 'is-in', className)} style={{ animationDelay: `${delay}ms` }}>
      <div key={seen ? 'seen' : 'waiting'}>{children}</div>
    </div>
  )
}

/** A smooth line through the points, never dipping below them or overshooting. */
function smooth(points: [number, number][]): string {
  return points.reduce((d, [x, y], i) => {
    if (i === 0) return `M ${x} ${y}`
    const [px, py] = points[i - 1]
    const half = (x - px) / 2
    return `${d} C ${px + half} ${py}, ${x - half} ${y}, ${x} ${y}`
  }, '')
}

const W = 600
const H = 150

/** The year as one glowing line that draws itself; pointing at a month tells its number. */
function TrendLine({ months, year }: { months: MonthPoint[]; year: number }) {
  const uid = useId().replace(/:/g, '')
  const [at, setAt] = useState<number | null>(null)
  const max = Math.max(0, ...months.map(m => m.value))
  const empty = max === 0
  const points: [number, number][] = (months.length ? months : Array.from({ length: 12 }, () => ({ label: '', value: 0 })))
    .map((m, i, all) => [
      ((i + 0.5) / all.length) * W,
      empty ? H * 0.62 + Math.sin(i * 1.15) * 14 : H - 18 - (m.value / max) * (H - 40),
    ])
  const line = smooth(points)
  const area = `${line} L ${points[points.length - 1][0]} ${H} L ${points[0][0]} ${H} Z`
  const peak = empty ? null : months.reduce((best, m, i) => (m.value > months[best].value ? i : best), 0)
  const shown = at ?? peak

  return (
    <div className="min-w-0">
      <div className="relative" onMouseLeave={() => setAt(null)}>
        <svg key={`${year}-${max}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="an-wipe block h-32 w-full overflow-visible sm:h-40" role="img"
          aria-label={empty ? `No participations recorded in ${year}` : `Participations per month in ${year}: ${months.map(m => `${m.label} ${m.value}`).join(', ')}`}>
          <defs>
            <linearGradient id={`${uid}-s`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#5aa6ff" /><stop offset="50%" stopColor="#ff5a6e" /><stop offset="100%" stopColor="#fcd116" />
            </linearGradient>
            <linearGradient id={`${uid}-a`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5aa6ff" stopOpacity="0.4" /><stop offset="100%" stopColor="#5aa6ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.55, 0.85].map(k => <line key={k} x1="0" x2={W} y1={H * k} y2={H * k} stroke="#ffffff" strokeOpacity="0.08" strokeDasharray="3 7" vectorEffect="non-scaling-stroke" />)}
          <path d={area} fill={`url(#${uid}-a)`} className="an-area" opacity={empty ? 0.5 : 1} />
          <path d={line} fill="none" stroke={`url(#${uid}-s)`} strokeWidth="9" strokeOpacity="0.28" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke={`url(#${uid}-s)`} strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" strokeDasharray={empty ? '6 8' : undefined} />
        </svg>
        {/* dots and the month areas are plain boxes, so the stretched drawing never turns a circle into an oval */}
        {!empty && months.map((m, i) => (
          <button key={m.label} type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} onClick={() => setAt(i)}
            aria-label={`${m.label}: ${m.value}`} className="absolute inset-y-0 -translate-x-1/2 focus:outline-none" style={{ left: `${(points[i][0] / W) * 100}%`, width: `${100 / months.length}%` }}>
            <span aria-hidden className={cn('an-dot absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary-700 transition-transform', shown === i && 'scale-[1.6] bg-accent-400')}
              style={{ top: `${(points[i][1] / H) * 100}%`, animationDelay: `${500 + i * 90}ms` }} />
            {shown === i && <span aria-hidden className="an-ping absolute left-1/2 h-4 w-4 rounded-full border border-accent-300" style={{ top: `${(points[i][1] / H) * 100}%` }} />}
          </button>
        ))}
        {empty && <span className="absolute inset-x-0 top-1/4 text-center text-xs font-semibold text-primary-100">The line draws itself as participation is reported</span>}
      </div>
      <div className="mt-1 grid grid-cols-12 text-center text-[10px] font-bold uppercase text-primary-200">
        {months.map((m, i) => <span key={m.label} className={cn('truncate transition-colors', shown === i && !empty && 'text-accent-300')}>{m.label.slice(0, 3)}</span>)}
      </div>
      <p className="mt-2 min-h-[1.25rem] text-right text-xs font-semibold text-primary-100">
        {!empty && shown !== null && <><span className="text-accent-300">{at === null ? 'Peak month' : 'Month'}:</span> {months[shown].label} · {months[shown].value.toLocaleString()} {plural(months[shown].value, 'participation')}</>}
      </p>
    </div>
  )
}

export function AnalyticsHero({ year, total, months, live, children }: { year: number; total: number; months: MonthPoint[]; live: boolean; children?: React.ReactNode }) {
  return (
    <header className="an-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 text-white shadow-2xl shadow-primary-900/30">
      <div aria-hidden className="ph-stripe absolute inset-x-0 top-0 h-1" />
      <div aria-hidden className="an-grid pointer-events-none absolute inset-0" />
      <span aria-hidden className="an-aurora an-aurora-1" /><span aria-hidden className="an-aurora an-aurora-2" /><span aria-hidden className="an-aurora an-aurora-3" />
      <div className="relative grid gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-center">
        <div className="min-w-0">
          <p className="eyebrow-on-dark mb-2 flex items-center gap-2"><BarChart3 size={14} /> Insights</p>
          <h1 className="font-display text-4xl font-extrabold leading-none tracking-tighter2 sm:text-5xl">Analytics</h1>
          <p className="mt-2 text-sm leading-relaxed text-primary-100 sm:text-base">Data insights for Lucena City youth development.</p>
          <div className="mt-5 flex flex-wrap items-end gap-x-3 gap-y-1">
            <AnimatedNumber key={`${year}-${total}`} value={total} className="an-gold font-display text-6xl font-extrabold leading-none sm:text-7xl" />
            <span className="pb-1.5 text-sm font-semibold leading-snug text-primary-100">{plural(total, 'participation')}<br />in {year}</span>
          </div>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-bold backdrop-blur-sm">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70 motion-reduce:animate-none" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span>
            {live ? 'Updating…' : 'Live · refreshes by itself'}
          </p>
        </div>
        <TrendLine months={months} year={year} />
      </div>
      {children && <div className="relative flex flex-wrap items-center gap-3 border-t border-white/10 bg-white/5 px-6 py-3 backdrop-blur-sm sm:px-8">{children}</div>}
    </header>
  )
}

const TONES = {
  blue: { from: '#2a5fb0', to: '#001f60', ring: '#7fa1d7' },
  sky: { from: '#0ea5e9', to: '#075985', ring: '#bae6fd' },
  rose: { from: '#e11d48', to: '#831843', ring: '#fecdd3' },
  gold: { from: '#b45309', to: '#78350f', ring: '#fde68a' },
} as const

/** A small line of the twelve months inside a tile. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(0, ...values)
  if (!max) return <div aria-hidden className="h-9 border-b border-dashed border-white/25" />
  const points: [number, number][] = values.map((v, i) => [(i / (values.length - 1)) * 100, 32 - (v / max) * 28])
  const line = smooth(points)
  return (
    <svg aria-hidden viewBox="0 0 100 36" preserveAspectRatio="none" className="an-wipe block h-9 w-full overflow-visible">
      <path d={`${line} L 100 36 L 0 36 Z`} fill="#ffffff" opacity="0.14" className="an-area" />
      <path d={line} fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** A ring that fills to the percent. */
function Gauge({ percent, colour, icon: Icon }: { percent: number | null; colour: string; icon: LucideIcon }) {
  return (
    <span className="relative grid h-16 w-16 shrink-0 place-items-center">
      <svg aria-hidden viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
        <circle cx="32" cy="32" r="27" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="6" />
        {!!percent && <circle cx="32" cy="32" r="27" fill="none" stroke={colour} strokeWidth="6" strokeLinecap="round" pathLength={100} strokeDasharray={`${percent} 100`} className="an-gauge" />}
      </svg>
      <Icon size={22} aria-hidden />
    </span>
  )
}

/** A number tile that tilts a little toward the pointer, with a light that follows it. */
export function StatTile({ label, value, hint, icon: Icon, tone, percent, spark, delay = 0 }: {
  label: string; value: number | string; hint: string; icon: LucideIcon; tone: keyof typeof TONES
  percent?: number | null; spark?: number[]; delay?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const t = TONES[tone]
  const move = (e: React.PointerEvent) => {
    const box = ref.current
    if (!box || e.pointerType !== 'mouse') return
    const r = box.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    box.style.setProperty('--mx', `${x * 100}%`)
    box.style.setProperty('--my', `${y * 100}%`)
    box.style.setProperty('--rx', `${(0.5 - y) * 7}deg`)
    box.style.setProperty('--ry', `${(x - 0.5) * 7}deg`)
  }
  const leave = () => { ref.current?.style.setProperty('--rx', '0deg'); ref.current?.style.setProperty('--ry', '0deg') }
  const words = typeof value === 'string' && !/^(\d+%?|—)$/.test(value)
  return (
    <div className="an-pop min-w-0" style={{ animationDelay: `${delay}ms` }}>
      <div ref={ref} onPointerMove={move} onPointerLeave={leave} className="an-tile relative flex h-full flex-col justify-between gap-3 overflow-hidden rounded-3xl p-4 text-white shadow-lg sm:p-5"
        style={{ background: `linear-gradient(135deg, ${t.from}, ${t.to})` }}>
        <span aria-hidden className="an-spot" /><span aria-hidden className="an-shine" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-white/80 sm:text-[11px] sm:tracking-wider">{label}</p>
            {typeof value === 'number'
              ? <AnimatedNumber value={value} className="mt-1 block font-display text-3xl font-extrabold leading-none sm:text-4xl" />
              : <p className={cn('mt-1 [overflow-wrap:anywhere] font-display font-extrabold leading-tight', words ? 'text-lg sm:text-2xl' : 'text-3xl leading-none sm:text-4xl')}>{value}</p>}
          </div>
          {percent !== undefined
            ? <span className="hidden min-[430px]:block"><Gauge percent={percent} colour={t.ring} icon={Icon} /></span>
            : <span aria-hidden className="an-float hidden h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 min-[430px]:grid"><Icon size={22} /></span>}
        </div>
        <div className="relative">
          {spark && <Spark values={spark} />}
          <p className="mt-1 text-[11px] font-semibold text-white/75">{hint}</p>
        </div>
      </div>
    </div>
  )
}
