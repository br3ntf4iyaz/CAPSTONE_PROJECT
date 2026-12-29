import type { ReactNode } from 'react'
import { cn } from '@/utils'

/**
 * The top of an admin page: any small numbers, and the page's main buttons on the right. The page's name is already
 * in the top bar, so it is only read out by screen readers here. (`eyebrow` and `icon` are accepted for older calls and not shown.)
 */
export default function AdminHero({
  title, actions, children, className,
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
    <header className={cn('plain-hero flex flex-wrap items-start justify-between gap-3 print:hidden', className)}>
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="sr-only">{title}</h1>
        {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
