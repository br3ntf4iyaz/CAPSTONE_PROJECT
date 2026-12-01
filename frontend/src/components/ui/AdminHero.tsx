import type { ReactNode } from 'react'
import { cn } from '@/utils'

/**
 * The navy banner at the top of an admin page: where the page sits in the menu (eyebrow), its name, one line about it, an optional icon,
 * small pills for the numbers, and the page's main buttons on the right. It is the same banner on every admin page.
 * Buttons inside it should use btn-accent (the main one) or btn-on-dark (the others), which are made for a dark background.
 */
export default function AdminHero({
  eyebrow, title, description, icon: Icon, actions, children, className,
}: {
  eyebrow: string
  title: string
  description?: ReactNode
  icon?: React.ElementType
  actions?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white shadow-lg print:hidden', className)}>
      <div className="ph-stripe h-1 w-full" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-16 h-56 w-56 rounded-full bg-accent-400/20 blur-2xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-4">
          {Icon && (
            <span aria-hidden className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-accent-300 ring-1 ring-white/20 backdrop-blur-sm sm:inline-flex">
              <Icon size={26} strokeWidth={1.9} />
            </span>
          )}
          <div className="min-w-0">
            <p className="eyebrow-on-dark mb-1">{eyebrow}</p>
            <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tightish sm:text-3xl">{title}</h1>
            {description && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-primary-100">{description}</p>}
            {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}
