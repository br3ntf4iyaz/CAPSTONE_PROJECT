import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Building2, HeartHandshake } from 'lucide-react'
import apiClient from '@/api/client'
import { ChartCard, GroupedBars, KpiCard } from '@/components/charts'
import { cn, formatDate } from '@/utils'
import { countOf, plural } from '@/utils/plural'

interface Org { id: number; name: string; barangay: string; application: string; approved: boolean; standing: string; registration_number: string; valid_until: string | null; nyc: string }
interface Kind { registered: number; waiting: number; returned: number; rejected: number; active: number; nyc_registered: number; organizations: Org[] }

/** Youth Organizations and Youth-Serving Organizations, side by side, from the registration records. */
export default function OrganizationKinds() {
  const [kind, setKind] = useState<'yo' | 'yso'>('yo')
  const q = useQuery({
    queryKey: ['analytics-org-kinds'], refetchInterval: 60_000,
    queryFn: () => apiClient.get('/youth-orgs/registry/stats/', { params: { scope: 'actual' } }).then(r => r.data.kinds as { yo: Kind; yso: Kind; unclassified: number }),
  })
  if (q.isError) return <p className="text-sm text-red-600">Could not load the organization registration figures.</p>
  const k = q.data
  if (!k) return <p className="text-sm text-ink-500">Loading organization figures…</p>
  const shown = k[kind]
  const compare = ([['Registered', 'registered'], ['Active', 'active'], ['Waiting', 'waiting'], ['Returned', 'returned'], ['Rejected', 'rejected'], ['NYC registered', 'nyc_registered']] as const)
    .map(([name, key]) => ({ name, 'Youth Organizations': k.yo[key], 'Youth-Serving': k.yso[key] }))

  return (
    <section aria-label="Youth and youth-serving organizations" className="space-y-4">
      <div>
        <h2 className="section-title !mb-1">Youth Organizations and Youth-Serving Organizations</h2>
        <p className="text-sm text-ink-500">A <strong>Youth Organization</strong> is made up of young people. A <strong>Youth-Serving Organization</strong> serves the youth, and its members may be of any age. Each is registered as one or the other, so none is counted twice.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <KpiCard label={plural(k.yo.registered, 'Registered Youth Organization')} value={k.yo.registered} icon={Building2} tone="blue" hint={`${k.yo.active} active · ${k.yo.waiting} waiting for LYDO`} />
        <KpiCard label={plural(k.yso.registered, 'Registered Youth-Serving Organization')} value={k.yso.registered} icon={HeartHandshake} tone="gold" hint={`${k.yso.active} active · ${k.yso.waiting} waiting for LYDO`} />
      </div>
      {k.unclassified > 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{countOf(k.unclassified, 'older entry', 'older entries')} {plural(k.unclassified, 'has', 'have')} no kind yet, because {plural(k.unclassified, 'it was', 'they were')} made before registration asked for it, and {plural(k.unclassified, 'is', 'are')} not counted above. <Link to="/admin/yorp" className="font-semibold underline">Youth Organization Directory & Registration</Link></p>
      )}
      <ChartCard title="Comparison" note="Registration and verification, Youth Organizations beside Youth-Serving Organizations">
        <GroupedBars data={compare} series={[{ key: 'Youth Organizations', color: '#0038a8' }, { key: 'Youth-Serving', color: '#fcd116' }]} />
      </ChartCard>
      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b border-ink-100 p-3" role="group" aria-label="Kind of organization">
          {(['yo', 'yso'] as const).map(key => (
            <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}
              className={cn('rounded-full px-4 py-1.5 text-sm font-semibold', kind === key ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>
              {key === 'yo' ? plural(k[key].organizations.length, 'Youth Organization') : 'Youth-Serving (any age)'} ({k[key].organizations.length})
            </button>
          ))}
        </div>
        {shown.organizations.length === 0 ? <p className="p-6 text-center text-sm text-ink-500">No organization of this kind has applied yet.</p> : (
          <div className="table-wrap max-h-96 overflow-auto">
            <table>
              <thead><tr><th>Organization</th><th>Barangay</th><th>Application</th><th>Standing</th><th>Registration no.</th><th>Valid until</th><th>NYC</th></tr></thead>
              <tbody>
                {shown.organizations.map(o => (
                  <tr key={o.id}>
                    <td className="font-semibold">{o.name}</td>
                    <td>{o.barangay || '—'}</td>
                    <td>{o.application}</td>
                    <td>{o.standing || '—'}</td>
                    <td className="font-mono text-xs">{o.registration_number || '—'}</td>
                    <td>{o.valid_until && o.approved ? formatDate(o.valid_until) : '—'}</td>
                    <td>{o.nyc || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
