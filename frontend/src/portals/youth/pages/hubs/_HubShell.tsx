import { Link } from 'react-router-dom'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/utils'

/**
 * Shared shell + card for the hub pages (Learn, Community, Opportunities,
 * Participate, Need Help). A hub is a landing page that groups several
 * related detail routes &mdash; keeps the nav at 9 items while still letting
 * users discover everything underneath.
 */

export interface HubItem {
  title: string
  description: string
  icon: React.ElementType
  image?: string              // a picture used in place of the line icon
  to?: string                 // omit for "coming soon" cards
  onClick?: () => void        // a card that does something on this page instead of going to another one
  badge?: string              // optional eyebrow tag (e.g. "New", "Coming soon")
  external?: boolean
  accent?: 'primary' | 'accent' | 'neutral'
  tone?: 'violet' | 'teal' | 'rose' | 'amber' | 'sky'   // a colored icon box (white icon on a bright gradient)
  samples?: string[]          // short preview items shown inside the card
}

interface HubShellProps {
  eyebrow: string
  title: string
  description: string
  items: HubItem[]
  /** Optional rendered above the cards grid (e.g. role banner). */
  banner?: React.ReactNode
  /** Optional rendered below the cards grid (more help, guides, contact...). */
  footer?: React.ReactNode
}

export default function HubShell({ eyebrow, title, description, items, banner, footer }: HubShellProps) {
  return (
    <div className="space-y-8">
      {/* ── Hero ────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white p-8 sm:p-10">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div
          aria-hidden
          className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-accent-400/20 blur-2xl pointer-events-none"
        />
        <div className="relative max-w-3xl">
          <p className="eyebrow-on-dark mb-3">{eyebrow}</p>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tighter2 leading-[1.05] mb-4">
            {title}
          </h1>
          <p className="text-primary-100 text-lg leading-relaxed">{description}</p>
        </div>
      </header>

      {banner}

      {/* ── Cards ───────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {items.map(item => <HubCard key={item.title} {...item} />)}
      </div>

      {footer}
    </div>
  )
}

const TONES: Record<NonNullable<HubItem['tone']>, string> = {
  violet: 'bg-gradient-to-br from-violet-400 to-violet-600 text-white shadow-violet-900/40',
  teal:   'bg-gradient-to-br from-teal-300 to-emerald-600 text-white shadow-emerald-900/40',
  rose:   'bg-gradient-to-br from-rose-400 to-pink-600 text-white shadow-rose-900/40',
  amber:  'bg-gradient-to-br from-amber-300 to-orange-500 text-white shadow-orange-900/40',
  sky:    'bg-gradient-to-br from-sky-300 to-blue-600 text-white shadow-sky-900/40',
}

function HubCard({ title, description, icon: Icon, image, to, onClick, badge, accent = 'primary', tone, samples }: HubItem) {
  const accentClasses = {
    primary: 'bg-white text-primary-700 group-hover:bg-primary-50',
    accent:  'bg-accent-400 text-primary-900 group-hover:bg-accent-300',
    neutral: 'bg-white/15 text-white border border-white/30 group-hover:bg-white/25',
  }[accent]

  const isStub = !to && !onClick

  const inner = (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-44 w-44 rounded-full bg-accent-400/20 blur-2xl" />
      <div className="relative flex items-start justify-between mb-5">
        {image ? (
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white shadow-md p-1.5">
            <img src={image} alt="" className="w-full h-full object-contain" />
          </span>
        ) : (
          <span className={cn('inline-flex items-center justify-center w-14 h-14 rounded-2xl shadow-lg transition-all', tone ? cn(TONES[tone], 'group-hover:scale-105') : accentClasses)}>
            <Icon size={26} strokeWidth={2.2} />
          </span>
        )}
        {badge && (
          <span className="chip bg-white/15 text-white text-[10px] font-bold uppercase tracking-wider border border-white/30">
            {badge}
          </span>
        )}
      </div>
      <h3 className="relative font-display font-bold text-xl text-white leading-tight mb-2">{title}</h3>
      <p className="relative text-sm text-primary-100 leading-relaxed">{description}</p>
      {samples && samples.length > 0 && (
        <ul className="relative mt-3 space-y-1.5">
          {samples.map(s => (
            <li key={s} className="flex items-start gap-2 text-xs text-primary-100">
              <span className="mt-1 w-1.5 h-1.5 rounded-full bg-accent-400 flex-shrink-0" />
              {s}
            </li>
          ))}
        </ul>
      )}
      <div className={cn(
        'relative mt-5 inline-flex items-center gap-1 text-sm font-bold transition-all',
        isStub ? 'text-primary-200' : 'text-accent-300 group-hover:text-accent-200 group-hover:gap-2',
      )}>
        {isStub ? 'Coming soon' : (<>Open <ArrowRight size={14} /></>)}
      </div>
    </>
  )

  const baseCls = 'group relative overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 text-white rounded-3xl shadow-lg shadow-primary-900/20 p-6 flex flex-col transition-all'
  const interactiveCls = isStub
    ? 'opacity-70 cursor-not-allowed'
    : 'hover:shadow-xl hover:shadow-primary-900/30 hover:-translate-y-0.5 cursor-pointer'

  if (isStub) {
    return <div className={cn(baseCls, interactiveCls)} aria-disabled>{inner}</div>
  }
  if (onClick) return <button type="button" onClick={onClick} className={cn(baseCls, interactiveCls, 'text-left')}>{inner}</button>
  return <Link to={to!} className={cn(baseCls, interactiveCls)}>{inner}</Link>
}
