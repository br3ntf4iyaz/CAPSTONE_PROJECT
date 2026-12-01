import { cn } from '@/utils'
import type { LucideIcon } from 'lucide-react'

interface Props {
  icon?: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

/** Shown when a list has nothing in it yet: what is missing, why, and what to do next. Used in every portal. */
export function EmptyState({ icon: Icon, title, description, action, className }: Props) {
  return (
    <div className={cn('mx-auto flex w-full max-w-md flex-col items-center justify-center px-4 py-14 text-center', className)}>
      {Icon && (
        <div className="relative mb-5">
          {/* a soft ring behind the icon, in the navy of the brand */}
          <span aria-hidden className="absolute -inset-2 rounded-3xl bg-primary-50" />
          <span aria-hidden className="absolute -inset-4 rounded-[1.75rem] border border-dashed border-primary-100" />
          <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-primary-100">
            <Icon size={26} className="text-primary-600" />
          </div>
        </div>
      )}
      <h3 className="font-display text-base font-bold text-ink-900">{title}</h3>
      {description && <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-ink-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
