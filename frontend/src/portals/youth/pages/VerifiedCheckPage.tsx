import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { BadgeCheck, ShieldAlert, ShieldCheck } from 'lucide-react'
import apiClient from '@/api/client'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { PageSpinner } from '@/components/ui/Spinner'

interface Check { valid: boolean; name?: string; account_type?: string; verified_at?: string }

/** What LYDO staff see after scanning a person's QR code. Public: no sign-in. It shows a name and "valid", nothing else. */
export default function VerifiedCheckPage() {
  const { token = '' } = useParams()
  const q = useQuery<Check>({
    queryKey: ['verification-check', token],
    queryFn: () => apiClient.get(`/verification/check/${encodeURIComponent(token)}/`).then(r => r.data),
    staleTime: 0,
    retry: false,
  })

  if (q.isLoading) return <PageSpinner />
  const d = q.data
  const checkedAt = new Date().toLocaleString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

  return (
    <div className="mx-auto max-w-md px-4 py-12 text-center">
      <div className="mb-6 flex items-center justify-center gap-2.5">
        <LydoLogo size={36} className="rounded-lg" />
        <div className="text-left leading-tight">
          <p className="font-display text-base font-extrabold text-ink-900">LYDOP</p>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Verification check</p>
        </div>
      </div>

      {d?.valid ? (
        <div className="overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-xl shadow-emerald-900/10">
          <div className="bg-gradient-to-br from-emerald-500 to-emerald-700 px-6 py-8 text-white">
            <span className="mx-auto mb-3 inline-flex h-16 w-16 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40"><ShieldCheck size={34} /></span>
            <p className="font-display text-4xl font-extrabold tracking-tight">VALID</p>
            <p className="mt-1 text-sm font-semibold text-emerald-50">This person is verified by LYDO</p>
          </div>
          <div className="px-6 py-6">
            <p className="font-display text-2xl font-extrabold text-ink-900">{d.name}</p>
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-primary-50 px-3 py-1 text-sm font-semibold text-primary-700"><BadgeCheck size={14} /> {d.account_type}</p>
            {d.verified_at && <p className="mt-3 text-sm text-ink-600">Verified on {new Date(d.verified_at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>}
            <p className="mt-5 text-xs text-ink-500">Checked {checkedAt}</p>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-red-200 bg-white shadow-xl shadow-red-900/10">
          <div className="bg-gradient-to-br from-red-500 to-red-700 px-6 py-8 text-white">
            <span className="mx-auto mb-3 inline-flex h-16 w-16 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40"><ShieldAlert size={34} /></span>
            <p className="font-display text-4xl font-extrabold tracking-tight">NOT VALID</p>
          </div>
          <div className="px-6 py-6">
            <p className="text-sm leading-relaxed text-ink-700">{q.isError ? 'The check could not be done right now. Please try again.' : 'This QR is not valid. It may be old, replaced by a new one, or the account is not verified.'}</p>
            <p className="mt-3 text-xs text-ink-500">Please ask the person to open a new QR from their Verify ID page, or to show their ID.</p>
          </div>
        </div>
      )}
      <p className="mt-6 text-xs text-ink-400">City Government of Lucena · Local Youth Development Office</p>
    </div>
  )
}
