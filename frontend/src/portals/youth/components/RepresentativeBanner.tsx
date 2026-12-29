import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { UserCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn } from '@/utils'
import { useMyChecklist } from './RequirementSubmit'

/** One SK account submits for the barangay: who it is, and (for the others) how to ask LYDO to be the one. */
export default function RepresentativeBanner() {
  const qc = useQueryClient()
  const mine = useMyChecklist()
  const card = mine.data?.representative
  const ask = useMutation({
    mutationFn: () => apiClient.post('/sk-requirements/representative/', {}).then(r => r.data),
    onSuccess: () => { toast.success('Request sent. LYDO will decide.'); qc.invalidateQueries({ queryKey: ['sk-requirements-mine'] }) },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? 'Could not send the request.'),
  })
  if (!card) return null
  const me = card.representative?.is_me
  const request = card.my_request
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm', me ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900')}>
      <div className="flex items-start gap-2">
        <UserCheck size={18} className="mt-0.5 flex-shrink-0" />
        <div>
          {me ? <p className="font-semibold">You are the SK representative of {card.barangay}. You submit its requirements.</p>
            : card.representative ? <p className="font-semibold">{card.representative.name} is the SK representative of {card.barangay} and submits its requirements. You can see everything here.</p>
            : <p className="font-semibold">{card.barangay} has no SK representative yet, so no one can submit its requirements.</p>}
          {!me && request?.status === 'pending' && <p className="mt-0.5 text-xs">Your request is waiting for LYDO.</p>}
          {!me && request?.status === 'rejected' && <p className="mt-0.5 text-xs">LYDO did not approve your last request{request.note ? `: ${request.note}` : '.'}</p>}
          {!me && !card.verified && <p className="mt-0.5 text-xs">Verify your ID first, so LYDO knows who is asking.</p>}
        </div>
      </div>
      {me && <Link to="/sk-polls" className="btn-secondary btn-sm">Polls and surveys of your barangay</Link>}
      {!me && card.can_request && <button type="button" className="btn-primary btn-sm" disabled={ask.isPending} onClick={() => ask.mutate()}>{card.representative ? 'Ask to be the representative instead' : 'Ask to be the representative'}</button>}
    </div>
  )
}
