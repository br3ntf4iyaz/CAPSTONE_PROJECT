import { countOf, plural } from '@/utils/plural'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Database, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import AdminHero from '@/components/ui/AdminHero'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import { cn, formatDateTime } from '@/utils'

interface ModuleRow {
  key: string
  label: string
  access: 'public' | 'members' | 'restricted'
  ok: boolean
  records: number
  last_change: string | null
  error: string
  duration_ms: number
  last_7_days: Partial<Record<Outcome, number>>
}

type Outcome = 'found' | 'not_found' | 'error' | 'to_model'

interface Status {
  modules: ModuleRow[]
  last_7_days: Partial<Record<Outcome, number>> & { average_ms: number | null; slowest_ms: number | null }
  failures: { source: string; error: string; at: string }[]
  sync: { sk_seats_behind: number; versions_behind: Record<string, number> }
}

const ACCESS = { public: 'Public', members: 'Signed-in users', restricted: 'LYDO only' }

/** Where the LYDO Assistant gets its facts, and whether that is working. Counts only: no questions or personal details are kept. */
export default function AdminKnowledgePage() {
  const queryClient = useQueryClient()
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['knowledge-status'],
    queryFn: () => apiClient.get<Status>('/knowledge/status/').then(r => r.data),
  })
  const record = useMutation({
    mutationFn: () => apiClient.post('/knowledge/status/'),
    onSuccess: () => { toast.success('History updated'); queryClient.invalidateQueries({ queryKey: ['knowledge-status'] }) },
    onError: () => toast.error('The history could not be updated. Please try again.'),
  })

  if (isLoading) return <PageSpinner />
  if (isError || !data) return <QueryError onRetry={() => refetch()} />

  const behind = data.sync.sk_seats_behind + Object.values(data.sync.versions_behind).reduce((a, b) => a + b, 0)
  const broken = data.modules.filter(m => !m.ok).length
  const week = data.last_7_days
  const numbers = [
    { label: 'Answered from records', value: week.found ?? 0 },
    { label: 'Nothing found', value: week.not_found ?? 0 },
    { label: 'Left to the AI model', value: week.to_model ?? 0 },
    { label: 'Failed', value: week.error ?? 0 },
  ]

  return (
    <div className="space-y-5">
      <AdminHero
        eyebrow="System"
        title="Assistant Data"
        icon={Database}
        description="The modules the LYDO Assistant reads. Every question reads the database at that moment, so there is no cache that can fall behind."
        actions={(
          <button type="button" onClick={() => refetch()} disabled={isFetching} className="btn-on-dark inline-flex items-center gap-2">
            <RefreshCw size={15} className={cn(isFetching && 'animate-spin')} /> Check again
          </button>
        )}
      />

      <section className={cn('card flex flex-wrap items-center gap-3 p-4', (behind > 0 || broken > 0) && 'border-amber-300')}>
        {behind > 0 || broken > 0 ? <AlertTriangle size={20} className="text-amber-600" /> : <CheckCircle2 size={20} className="text-emerald-600" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink-900">
            {broken > 0 ? `${countOf(broken, 'module')} could not be read` : plural(data.modules.length, 'The module can be read', `All ${data.modules.length} modules can be read`)}
          </p>
          <p className="text-xs text-ink-500">
            {behind > 0
              ? `${countOf(behind, 'change')} ${plural(behind, 'was', 'were')} made outside the usual screens and ${plural(behind, 'is', 'are')} not yet in the history. Answers about current records are not affected.`
              : 'The SK history and record versions are in step with the database.'}
          </p>
        </div>
        {behind > 0 && (
          <button type="button" onClick={() => record.mutate()} disabled={record.isPending} className="btn-primary">Add to history</button>
        )}
      </section>

      <section aria-label="Last 7 days" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {numbers.map(n => (
          <div key={n.label} className="card p-4">
            <p className="text-2xl font-extrabold text-ink-900">{n.value}</p>
            <p className="text-xs text-ink-500">{n.label}, last 7 days</p>
          </div>
        ))}
      </section>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-ink-200 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3">Module</th>
              <th className="px-4 py-3">Who can read</th>
              <th className="px-4 py-3 text-right">Records</th>
              <th className="px-4 py-3">Last change</th>
              <th className="px-4 py-3">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {data.modules.map(m => (
              <tr key={m.key}>
                <td className="px-4 py-3 font-semibold text-ink-900">{m.label}</td>
                <td className="px-4 py-3 text-ink-600">{ACCESS[m.access]}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink-800">{m.records}</td>
                <td className="px-4 py-3 text-ink-600">{m.last_change ? formatDateTime(m.last_change) : 'Not recorded'}</td>
                <td className="px-4 py-3">
                  <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', m.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700')}>
                    {m.ok ? `Working · ${m.duration_ms} ms` : `Failed: ${m.error}`}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {data.failures.length > 0 && (
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold text-ink-900">Recent failures</h2>
          <ul className="space-y-1 text-xs text-ink-600">
            {data.failures.map(f => <li key={`${f.source}-${f.at}`}>{formatDateTime(f.at)}: {f.source} ({f.error})</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
