import { filterBox, type FilterTone } from '@/components/ui/filterBox'
import { plural } from '@/utils/plural'

/** The three kinds of youth account, so LYDO reviews each group on its own and nothing is mixed up. */
export type AccountGroup = 'all' | 'general_youth' | 'youth_org_leader' | 'sk'

export const ACCOUNT_GROUPS: { key: AccountGroup; label: string; one?: string; tone: FilterTone }[] = [
  { key: 'all', label: 'Everyone', tone: 'blue' },
  { key: 'general_youth', label: 'General Youth', tone: 'sky' },
  { key: 'youth_org_leader', label: 'Youth Organization Leaders', one: 'Youth Organization Leader', tone: 'violet' },
  { key: 'sk', label: 'SK Officials', one: 'SK Official', tone: 'amber' },
]

/** An account with no type counts as general youth. */
export const groupOf = (t?: string | null): Exclude<AccountGroup, 'all'> => (t === 'sk' || t === 'youth_org_leader' ? t : 'general_youth')

export function inGroup(group: AccountGroup, t?: string | null) {
  return group === 'all' || groupOf(t) === group
}

export function AccountGroupTabs({ value, onChange, types }: { value: AccountGroup; onChange: (g: AccountGroup) => void; types: (string | null | undefined)[] }) {
  const count = (g: AccountGroup) => types.filter(t => inGroup(g, t)).length
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Account type">
      {ACCOUNT_GROUPS.map(g => (
        <button key={g.key} type="button" role="tab" aria-selected={value === g.key} onClick={() => onChange(g.key)}
          className={filterBox(g.tone, value === g.key)}>
          {plural(count(g.key), g.one ?? g.label, g.label)} <span>({count(g.key)})</span>
        </button>
      ))}
    </div>
  )
}
