import { Fragment, type ReactNode } from 'react'
import { CalendarClock } from 'lucide-react'

/** The SK requirements by how often they are owed. A requirement that is not listed has no set schedule in LYDOP. */
const GROUPS: { title: string; note: string; keys: string[] }[] = [
  { title: 'Monthly', note: 'Submit one every month.', keys: ['monthly_pr'] },
  { title: 'Quarterly', note: 'Submit one every quarter: four in a year.', keys: ['quarterly_cash'] },
  { title: 'Annually', note: 'Submit once every year.', keys: ['abyip', 'annual_budget', 'linggo_kabataan'] },
  { title: 'Every 3 years', note: 'One plan covers three years.', keys: ['cbydp'] },
  { title: 'No set schedule', note: 'Submit the document when you have it, or when LYDO sets a deadline.', keys: [] },
]

/** The same list of requirements, under one heading for each schedule. */
export default function FrequencyGroups<T>({ items, keyOf, children, list }: {
  items: T[]; keyOf: (item: T) => string; children: (item: T) => ReactNode; list?: string
}) {
  const scheduled = new Set(GROUPS.flatMap(g => g.keys))
  return (
    <>
      {GROUPS.map(g => {
        const mine = items.filter(i => (g.keys.length ? g.keys.includes(keyOf(i)) : !scheduled.has(keyOf(i))))
        if (!mine.length) return null
        return (
          <section key={g.title} aria-label={`Requirements: ${g.title}`} className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-primary-100 pb-2 pt-2">
              <h2 className="inline-flex items-center gap-1.5 rounded-full bg-primary-700 px-3 py-1 text-sm font-bold text-white"><CalendarClock size={14} /> {g.title}</h2>
              <p className="text-xs text-ink-600">{g.note}</p>
            </div>
            <div className={list ?? 'space-y-3'}>{mine.map(i => <Fragment key={keyOf(i)}>{children(i)}</Fragment>)}</div>
          </section>
        )
      })}
    </>
  )
}
