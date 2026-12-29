import { useQuery } from '@tanstack/react-query'
import apiClient from '@/api/client'
import { toArray } from '@/utils'

export type Audience = 'all' | 'barangay' | 'sk'
export interface AudienceValue { audience: Audience; audience_barangay: string }
export const EVERYONE: AudienceValue = { audience: 'all', audience_barangay: '' }

/** Who a poll or survey is for. The SK representative's are always for their own barangay (`locked`). */
export default function AudiencePicker({ value, onChange, locked }: { value: AudienceValue; onChange: (v: AudienceValue) => void; locked?: string }) {
  const barangays = useQuery({ queryKey: ['audience-barangays'], enabled: !locked, staleTime: 600_000,
    queryFn: () => apiClient.get('/sk-requirements/barangays/').then(r => toArray<{ id: number; barangay_name: string }>(r.data).map(b => b.barangay_name)) })
  if (locked) return <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">This is for the youth of <strong>{locked}</strong>.</p>
  return (
    <div className="space-y-2">
      <label className="label" htmlFor="audience">Who can see and answer it</label>
      <select id="audience" className="input" value={value.audience} onChange={e => onChange({ audience: e.target.value as Audience, audience_barangay: '' })}>
        <option value="all">Everyone signed in</option>
        <option value="barangay">The youth of one barangay</option>
        <option value="sk">SK officials only</option>
      </select>
      {value.audience === 'barangay' && (
        <select aria-label="Barangay" className="input" value={value.audience_barangay} onChange={e => onChange({ ...value, audience_barangay: e.target.value })}>
          <option value="">Choose the barangay</option>
          {(barangays.data ?? []).map(b => <option key={b} value={b}>{b}</option>)}
        </select>
      )}
    </div>
  )
}
