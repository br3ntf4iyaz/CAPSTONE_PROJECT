import type { ReactNode } from 'react'
import { cn } from '@/utils'

/** The top of a page: its name, one line about it, and under them the page's numbers and main buttons. No banner: the page's content
 *  is what should stand out. (`eyebrow`, `icon` and `compact` are accepted for older calls and not shown.) */
export default function PageHero({
  title, children, className,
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
    <header className={cn('plain-hero', className)}>
      <h1 className="font-display text-2xl font-bold leading-tight text-ink-900 sm:text-3xl">{title}</h1>
      {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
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
