import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { formatDateTime } from '@/utils'

interface RequestRow { id: number; barangay: string; name: string; email: string; position: string; verified: boolean; status_display: string; created_at: string; current_representative: string | null; decision_note: string }
interface Data { pending: RequestRow[]; decided: RequestRow[]; barangays: { id: number; name: string; representative: string | null }[] }

/** One SK account submits the requirements of each barangay. LYDO decides who, from the requests SK officials send. */
export default function SKRepresentatives() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['sk-representatives'], queryFn: () => apiClient.get('/sk-requirements/representative/requests/').then(r => r.data as Data) })
  const [reasonFor, setReasonFor] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const done = () => { qc.invalidateQueries({ queryKey: ['sk-representatives'] }); qc.invalidateQueries({ queryKey: ['sk-requirements-mine'] }) }
  const decide = useMutation({
    mutationFn: (v: { id: number; decision: 'approve' | 'reject'; note?: string }) => apiClient.post(`/sk-requirements/representative/requests/${v.id}/decide/`, { decision: v.decision, note: v.note ?? '' }),
    onSuccess: (_r, v) => { toast.success(v.decision === 'approve' ? 'Approved. The SK was told.' : 'Not approved. The SK was told.'); setReasonFor(null); setReason(''); done() },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not save.'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => apiClient.post(`/sk-requirements/representative/${id}/remove/`),
    onSuccess: () => { toast.success('The representative was removed.'); done() },
    onError: () => toast.error('Could not remove.'),
  })
  if (q.isLoading || !q.data) return <PageSpinner />
  const d = q.data
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-600">Only one SK account submits the requirements of a barangay. The other SK officials can look. An SK official asks to be the representative, and you decide.</p>
      <section className="space-y-2">
        <h3 className="font-display font-bold">Requests waiting ({d.pending.length})</h3>
        {d.pending.length === 0 ? <p className="rounded-xl border border-ink-200 bg-white p-4 text-sm text-ink-500">No request is waiting.</p> : d.pending.map(r => (
          <div key={r.id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="text-sm">
                <p className="font-semibold text-ink-900">{r.name} <span className="font-normal text-ink-500">({r.email})</span></p>
                <p className="text-ink-700">Barangay {r.barangay}{r.position ? ` · ${r.position}` : ''} · asked {formatDateTime(r.created_at)}</p>
                <p className="text-xs text-ink-600">{r.verified ? 'ID verified.' : 'ID not verified yet.'} {r.current_representative ? `Current representative: ${r.current_representative}. Approving replaces them.` : 'No representative yet.'}</p>
              </div>
              <div className="flex gap-2">
                <button className="btn-primary btn-sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'approve' })}>Approve</button>
                <button className="btn-secondary btn-sm" onClick={() => { setReasonFor(reasonFor === r.id ? null : r.id); setReason('') }}>Not approve</button>
              </div>
            </div>
            {reasonFor === r.id && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input className="input flex-1 text-sm" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="Reason (the SK will read it)" aria-label="Reason" />
                <button className="btn-primary btn-sm" disabled={!reason.trim() || decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'reject', note: reason.trim() })}>Send</button>
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h3 className="font-display font-bold">Representative of each barangay</h3>
        <div className="overflow-x-auto rounded-xl border border-ink-200 bg-white">
          <table className="w-full min-w-[420px] text-sm">
            <thead className="border-b border-ink-100 bg-ink-50 text-left text-xs text-ink-500"><tr><th className="p-2.5">Barangay</th><th className="p-2.5">Representative</th><th className="p-2.5" /></tr></thead>
            <tbody>
              {d.barangays.map(b => (
                <tr key={b.id} className="border-b border-ink-50">
                  <td className="p-2.5 font-medium text-ink-900">{b.name}</td>
                  <td className="p-2.5">{b.representative ?? <span className="text-amber-700">None yet</span>}</td>
                  <td className="p-2.5 text-right">{b.representative && <button className="btn-ghost btn-sm text-red-700" disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove ${b.representative} as the representative of ${b.name}? No one can submit for this barangay until you approve another request.`)) remove.mutate(b.id) }}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
