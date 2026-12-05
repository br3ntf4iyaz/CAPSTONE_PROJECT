import { useEffect, useId, useRef, useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/utils'

/**
 * One look for every chart and number card of the admin portal: navy and gold of the brand, soft gradients, rounded shapes,
 * numbers that count up, and tooltips that read well. Used by the Dashboard and Analytics pages.
 */

export const PALETTE = ['#0038a8', '#fcd116', '#10b981', '#ce1126', '#7c3aed', '#06b6d4', '#f97316', '#64748b']

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A number that counts up from 0 when it appears. Text (like "—" or "62%") is shown as it is. */
export function AnimatedNumber({ value, className }: { value: number | string; className?: string }) {
  const numeric = typeof value === 'number' ? value : /^\d+$/.test(value) ? Number(value) : null
  const [shown, setShown] = useState(numeric === null || reduced() ? numeric ?? 0 : 0)
  const raf = useRef(0)
  useEffect(() => {
    if (numeric === null || reduced()) return
    const from = 0
    const start = performance.now()
    const dur = 900
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur)
      const eased = 1 - Math.pow(1 - k, 3)
      setShown(Math.round(from + (numeric - from) * eased))
      if (k < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [numeric])
  return <span className={className}>{numeric === null ? value : shown}</span>
}

const TONES = {
  blue:   { grad: 'from-primary-600 to-primary-800', ring: 'ring-primary-100', glow: 'bg-primary-500/10', bar: 'bg-primary-600' },
  gold:   { grad: 'from-accent-400 to-accent-600',   ring: 'ring-accent-100',  glow: 'bg-accent-400/15', bar: 'bg-accent-400' },
  green:  { grad: 'from-emerald-400 to-emerald-600', ring: 'ring-emerald-100', glow: 'bg-emerald-500/10', bar: 'bg-emerald-500' },
  red:    { grad: 'from-rose-500 to-red-700',        ring: 'ring-rose-100',    glow: 'bg-rose-500/10',   bar: 'bg-rose-500' },
  violet: { grad: 'from-violet-500 to-violet-700',   ring: 'ring-violet-100',  glow: 'bg-violet-500/10', bar: 'bg-violet-500' },
  sky:    { grad: 'from-sky-400 to-cyan-600',        ring: 'ring-sky-100',     glow: 'bg-sky-500/10',    bar: 'bg-sky-500' },
  slate:  { grad: 'from-slate-400 to-slate-600',     ring: 'ring-slate-100',   glow: 'bg-slate-500/10',  bar: 'bg-slate-400' },
} as const
export type Tone = keyof typeof TONES

/** A number card: a gradient icon, a count-up number, a label, a coloured line at the top and a soft glow. */
export function KpiCard({ label, value, icon: Icon, tone = 'blue', hint, onClick }: {
  label: string; value: number | string; icon: LucideIcon; tone?: Tone; hint?: string; onClick?: () => void
}) {
  const t = TONES[tone]
  const Wrapper: any = onClick ? 'button' : 'div'
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-ink-100 bg-white p-4 text-left shadow-sm transition-all dark:bg-slate-800 sm:p-5',
        onClick && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
      )}
    >
      <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1', t.bar)} />
      <span aria-hidden className={cn('pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full blur-2xl transition-opacity group-hover:opacity-100', t.glow)} />
      <div className="relative flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">   {/* on a phone the icon sits above the words, so a word is never broken in two */}
        <span className={cn('grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-lg ring-4', t.grad, t.ring)}>
          <Icon size={22} strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <AnimatedNumber value={value} className="block font-display text-3xl font-extrabold leading-none tracking-tight text-ink-900 dark:text-white" />
          <p className="mt-1.5 text-sm font-semibold leading-snug text-ink-600 dark:text-slate-300">{label}</p>
          {hint && <p className="text-[11px] text-ink-400">{hint}</p>}
        </div>
      </div>
    </Wrapper>
  )
}

/** The frame of one chart: title, a small note, and the total as a chip. */
export function ChartCard({ title, note, total, children, className }: { title: string; note?: string; total?: string | number; children: React.ReactNode; className?: string }) {
  return (
    <section data-chart-card className={cn('relative overflow-hidden rounded-2xl border border-ink-100 bg-white p-5 shadow-sm dark:bg-slate-800', className)}>
      <span aria-hidden data-chart-edge className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary-700 via-primary-500 to-accent-400" />
      <div className="mb-4 flex flex-col items-start gap-2 min-[400px]:flex-row min-[400px]:justify-between min-[400px]:gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-tight text-ink-900 dark:text-white">{title}</h3>
          {note && <p className="mt-0.5 text-xs text-ink-500">{note}</p>}
        </div>
        {total !== undefined && <span className="flex-shrink-0 rounded-full bg-primary-50 px-3 py-1 text-xs font-extrabold text-primary-700">{total}</span>}
      </div>
      {children}
    </section>
  )
}

export function ChartEmpty({ title = 'Nothing to show yet', note }: { title?: string; note?: string }) {
  return (
    <div className="flex h-48 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-ink-200 bg-ink-50/50 text-center">
      <span className="text-sm font-bold text-ink-600">{title}</span>
      {note && <span className="max-w-xs text-xs text-ink-400">{note}</span>}
    </div>
  )
}

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl bg-primary-950 px-3 py-2 text-xs text-white shadow-xl ring-1 ring-white/10" style={{ background: '#001140' }}>
      {label !== undefined && <p className="mb-1 font-bold text-accent-300">{label}</p>}
      {payload.map((p: any) => (
        <p key={p.dataKey ?? p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color ?? p.payload?.color ?? p.payload?.fill }} />
          <span className="text-white/80">{p.name ?? p.dataKey}</span>
          <span className="ml-auto font-extrabold">{p.value}</span>
        </p>
      ))}
    </div>
  )
}

export interface Slice { name: string; value: number; color?: string }

/** A ring chart with the total in the middle and a legend that shows each part and its percent. */
export function Donut({ data, centerLabel = 'Total', height = 230 }: { data: Slice[]; centerLabel?: string; height?: number }) {
  const [spin, setSpin] = useState(0)   // click the ring to watch it turn again
  const [lit, setLit] = useState<number | null>(null)
  const total = data.reduce((s, d) => s + d.value, 0)
  const colored = data.map((d, i) => ({ ...d, color: d.color ?? PALETTE[i % PALETTE.length] }))
  if (total === 0) return <ChartEmpty />
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative w-full max-w-[220px] flex-shrink-0 cursor-pointer" style={{ height }} onClick={() => setSpin(n => n + 1)} title="Click to replay">
        <div key={spin} className="absolute inset-0 donut-spin">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={colored} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={colored.length > 1 ? 3 : 0} cornerRadius={8} stroke="none" startAngle={90} endAngle={-270}
              animationDuration={1300} animationEasing="ease-out">
              {colored.map((d, i) => <Cell key={i} fill={d.color} fillOpacity={lit === null || lit === i ? 1 : 0.3} style={{ transition: 'fill-opacity .25s' }}
                onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)} />)}
            </Pie>
            <Tooltip content={<Tip />} />
          </PieChart>
        </ResponsiveContainer>
        </div>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <AnimatedNumber value={total} className="block font-display text-3xl font-extrabold leading-none text-ink-900 dark:text-white" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{centerLabel}</span>
          </div>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-2">
        {colored.map((d, i) => (
          <li key={d.name} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)} className={cn('flex items-center gap-2.5 rounded-lg px-1.5 py-0.5 text-sm transition', lit === i && 'translate-x-1 bg-primary-50 dark:bg-slate-700', lit !== null && lit !== i && 'opacity-50')}>
            <span className="h-3 w-3 flex-shrink-0 rounded-full ring-2 ring-white" style={{ background: d.color }} />
            <span className="min-w-0 flex-1 truncate font-semibold text-ink-700 dark:text-slate-200">{d.name}</span>
            <span className="font-extrabold text-ink-900 dark:text-white">{d.value}</span>
            <span className="w-10 text-right text-xs font-semibold text-ink-400">{Math.round((d.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The shape of a bar: it rises from the bottom, and its top is a moving wave (two layers, so it looks like water). */
function WaveBar(props: any) {
  const { x, y, width, height, fill, index = 0 } = props
  const uid = useId().replace(/:/g, '')
  if (!height || height <= 0 || !width) return null
  const amp = Math.min(5, height / 4)
  const w = width
  const wave = (a: number, phase: number) => {
    let d = `M ${-w} ${a + phase}`
    for (let i = 0; i < 4; i++) d += ` q ${w / 4} ${-a * 2} ${w / 2} 0 t ${w / 2} 0`
    return d + ` V ${height + 10} H ${-w} Z`
  }
  return (
    <g transform={`translate(${x},${y})`}>
      <g style={{ transformBox: 'fill-box', transformOrigin: '50% 100%', animation: `bar-rise 1s cubic-bezier(.2,.8,.2,1) ${index * 90}ms both` }}>
        <defs><clipPath id={`${uid}-c`}><rect x={0} y={0} width={w} height={height} rx={10} ry={10} /></clipPath></defs>
        <g clipPath={`url(#${uid}-c)`}>
          <rect x={0} y={0} width={w} height={height} fill={fill} />
          <path d={wave(amp, 0)} fill="#ffffff" opacity={0.28}>
            <animateTransform attributeName="transform" type="translate" from="0 0" to={`${w} 0`} dur={`${2.6 + index * 0.3}s`} repeatCount="indefinite" />
          </path>
          <path d={wave(amp * 0.7, amp * 0.8)} fill="#ffffff" opacity={0.18}>
            <animateTransform attributeName="transform" type="translate" from={`${w} 0`} to="0 0" dur={`${3.8 + index * 0.4}s`} repeatCount="indefinite" />
          </path>
        </g>
      </g>
    </g>
  )
}

/** Vertical bars with a gradient, rounded tops and the value on top. One colour per bar, or one gradient for all. */
export function GradientBars({ data, height = 240, valueKey = 'value' }: { data: (Slice & Record<string, any>)[]; height?: number; valueKey?: string }) {
  const uid = useId().replace(/:/g, '')
  if (data.length === 0 || data.every(d => !d[valueKey])) return <ChartEmpty />
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 22, right: 8, left: -18, bottom: 0 }} barCategoryGap="28%">
        <defs>
          {data.map((d, i) => {
            const c = d.color ?? PALETTE[i % PALETTE.length]
            return (
              <linearGradient key={i} id={`${uid}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c} stopOpacity={1} />
                <stop offset="100%" stopColor={c} stopOpacity={0.55} />
              </linearGradient>
            )
          })}
        </defs>
        <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
        <Tooltip content={<Tip />} cursor={{ fill: 'rgba(0,56,168,0.06)', radius: 8 }} />
        <Bar dataKey={valueKey} maxBarSize={56} isAnimationActive={false} shape={<WaveBar />}>
          {data.map((_, i) => <Cell key={i} fill={`url(#${uid}-${i})`} />)}
          <LabelList dataKey={valueKey} position="top" style={{ fontSize: 12, fontWeight: 800, fill: '#0f172a' }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Two or more series side by side (for example male and female), each with its own gradient. */
export function GroupedBars({ data, series, height = 240 }: { data: Record<string, any>[]; series: { key: string; color: string }[]; height?: number }) {
  const uid = useId().replace(/:/g, '')
  if (data.length === 0) return <ChartEmpty />
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barCategoryGap="24%">
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`${uid}-g${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} /><stop offset="100%" stopColor={s.color} stopOpacity={0.5} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
        <Tooltip content={<Tip />} cursor={{ fill: 'rgba(0,56,168,0.06)', radius: 8 }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12, fontWeight: 600 }} />
        {series.map((s, i) => <Bar key={s.key} dataKey={s.key} fill={`url(#${uid}-g${i})`} radius={[8, 8, 3, 3]} maxBarSize={30} animationDuration={900} />)}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** A ranked list with a bar for each row: every label is shown in full (nothing is cut off), the biggest first. */
export function RankedBars({ data, color = '#0038a8' }: { data: { name: string; value: number }[]; color?: string }) {
  const rows = [...data].sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...rows.map(r => r.value))
  if (rows.length === 0 || rows.every(r => r.value === 0)) return <ChartEmpty />
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.name}>
          <div className="mb-1 flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-semibold text-ink-700 dark:text-slate-200">{r.name}</span>
            <span className="font-extrabold text-ink-900 dark:text-white">{r.value}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-ink-100 dark:bg-slate-700">
            <div data-bar className="h-full rounded-full transition-[width] duration-700 ease-out"
              style={{ width: r.value === 0 ? 0 : `${Math.max(6, (r.value / max) * 100)}%`, background: `linear-gradient(90deg, ${color}, ${i === 0 ? '#fcd116' : color}99)` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
