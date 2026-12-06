import type { ElementType, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/utils'

/**
 * One row of an account menu, in the look of the shortcuts card of the Community Feed: a rounded row that turns light
 * blue under the mouse, with its icon in a small tile that grows and turns navy with a gold icon, and an arrow that slides in.
 * `danger` is the red version, for Log out.
 */
export default function MenuRow({ to, onClick, icon: Icon, children, trailing, danger = false, role }: {
  to?: string
  onClick?: () => void
  icon: ElementType
  children: ReactNode
  trailing?: ReactNode
  danger?: boolean
  role?: string
}) {
  const row = cn(
    'group flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm font-semibold transition',
    danger ? 'text-alert-600 hover:bg-alert-50' : 'text-ink-700 hover:bg-primary-50 hover:text-primary-800',
  )
  const inner = (
    <>
      <span className={cn(
        'grid h-8 w-8 shrink-0 place-items-center rounded-xl transition group-hover:scale-110',
        danger ? 'bg-alert-50 text-alert-600 group-hover:bg-alert-600 group-hover:text-white' : 'bg-primary-50 text-primary-700 group-hover:bg-primary-700 group-hover:text-accent-300',
      )}><Icon size={15} /></span>
      <span className="min-w-0 flex-1">{children}</span>
      {trailing ?? <ArrowRight size={13} className="shrink-0 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />}
    </>
  )
  return to
    ? <Link to={to} role={role} onClick={onClick} className={row}>{inner}</Link>
    : <button type="button" role={role} onClick={onClick} className={row}>{inner}</button>
}
