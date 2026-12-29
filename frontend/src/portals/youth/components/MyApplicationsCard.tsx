import { Link } from 'react-router-dom'
import { ShieldCheck, ShieldAlert, Clock, ChevronRight } from 'lucide-react'
import { cn } from '@/utils'

const VERIFY: Record<string, { label: string; text: string; cls: string; Icon: typeof Clock }> = {
  none: { label: 'Not verified', text: 'Verify once to register for events and use the Community.', cls: 'bg-amber-50 text-amber-800 border-amber-200', Icon: ShieldAlert },
  pending: { label: 'Waiting for review', text: 'Your documents are waiting for review.', cls: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Clock },
  revision: { label: 'Returned', text: 'LYDO sent it back. Open it to see what to fix and send it again.', cls: 'bg-orange-50 text-orange-800 border-orange-200', Icon: ShieldAlert },
  approved: { label: 'Verified', text: 'Your account is verified.', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: ShieldCheck },
}

/** My Space: where my account verification stands. */
export function MyApplicationsCard({ verification }: { verification?: { status?: string; reference_number?: string } }) {
  const v = VERIFY[verification?.status ?? 'none'] ?? VERIFY.none
  return (
    <div className="card p-5 space-y-4">
      <h2 className="font-display text-base font-bold text-ink-900">My verification</h2>
      <Link to="/verify-identity" className="flex items-center gap-3 rounded-xl border border-ink-100 p-3 hover:bg-ink-50">
        <span className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', v.cls)}><v.Icon size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink-900">Account verification · <span className="font-bold">{v.label}</span></span>
          <span className="block text-xs text-ink-500">{v.text}{verification?.reference_number ? ` Ref. ${verification.reference_number}` : ''}</span>
        </span>
        <ChevronRight size={16} className="text-ink-400" />
      </Link>
    </div>
  )
}
