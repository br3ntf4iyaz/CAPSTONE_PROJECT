import type { ReactNode } from 'react'
import { cn } from '@/utils'

/** The navy banner at the top of a page (the same one as Events, Opportunities and Home): an eyebrow, the title, a line about the page and, on the right, a big icon. */
export default function PageHero({
  eyebrow, title, description, icon: Icon, children, className, compact,
}: {
  eyebrow: string
  title: string
  description: string
  icon?: React.ElementType
  children?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <header className={cn('relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white', compact ? 'p-6 sm:p-7' : 'p-8 sm:p-10', className)}>
      <div className="absolute inset-0 opacity-[0.07] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-accent-400/20 blur-2xl pointer-events-none" />
      <div className="relative flex items-center justify-between gap-6">
        <div className="max-w-2xl">
          {eyebrow && <p className="eyebrow-on-dark mb-3">{eyebrow}</p>}
          <h1 className={cn('font-display font-extrabold tracking-tighter2 leading-[1.05] mb-3', compact ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl')}>{title}</h1>
          <p className={cn('text-primary-100 leading-relaxed', compact ? 'text-base' : 'text-lg')}>{description}</p>
          {children && <div className={cn('flex flex-wrap items-center gap-3', compact ? 'mt-4' : 'mt-5')}>{children}</div>}
        </div>
        {Icon && (
          <span aria-hidden className={cn('hidden sm:inline-flex flex-shrink-0 items-center justify-center rounded-3xl bg-white/10 text-accent-300 ring-1 ring-white/20 backdrop-blur-sm', compact ? 'h-16 w-16' : 'h-24 w-24')}>
            <Icon size={compact ? 30 : 44} strokeWidth={1.8} />
          </span>
        )}
      </div>
    </header>
  )
}

/** A small pill for the numbers in a hero (for example "9 awaiting your response"). */
export function HeroPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm">
      {children}
    </span>
  )
}
