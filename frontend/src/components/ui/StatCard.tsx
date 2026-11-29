import { cn } from '@/utils'
import type { LucideIcon } from 'lucide-react'

interface Props {
  label: string
  value: string | number
  icon: LucideIcon
  iconBg?: string
  iconColor?: string
  trend?: string
  trendUp?: boolean
  onClick?: () => void
}

export function StatCard({ label, value, icon: Icon, iconBg = 'bg-primary-100', iconColor = 'text-primary-700', trend, trendUp, onClick }: Props) {
  return (
    <div
      className={cn('stat-card', onClick && 'cursor-pointer hover:shadow-md hover:border-primary-200 transition-all')}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? e => { if (e.key === 'Enter' || e.key === ' ') onClick() } : undefined}
    >
      <div className={cn('stat-icon', iconBg)}>
        <Icon size={22} className={iconColor} />
      </div>
      <div className="min-w-0">
        <p className="font-display text-3xl font-extrabold leading-none tracking-tight text-ink-900">{value}</p>
        <p className="mt-1.5 text-sm leading-snug text-ink-500 [overflow-wrap:normal]">{label}</p>
        {trend && (
          <p className={cn('text-xs mt-0.5', trendUp ? 'text-green-600' : 'text-red-500')}>
            {trendUp ? '↑' : '↓'} {trend}
          </p>
        )}
      </div>
    </div>
  )
}
