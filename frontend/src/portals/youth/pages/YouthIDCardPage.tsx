import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Printer, RotateCw, Shield } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMe } from '@/hooks/useAuth'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { QueryError } from '@/components/ui/QueryError'
import DigitalIdCard, { idBackDetails, locationLabel, mapUrlFor, type IdCardData } from '../components/DigitalIdCard'
import { QrControls, QrFullScreen, useVerificationQr } from '../components/VerificationQr'
import IdDownloadButtons from '../components/IdDownloadButtons'

const YOUTH_TYPE_LABEL: Record<string, string> = {
  sk: 'SK Official',
  youth_org_leader: 'Youth Organization Leader',
  general_youth: 'General Youth',
}

interface VerificationInfo {
  is_verified: boolean
  id_type_display?: string
  id_number_masked?: string | null
  reference_number?: string
  verified_at?: string | null
}

/** My Digital ID: the very same ID card as on the Verify ID page, with the person, the place and the QR on the back. */
export default function YouthIDCardPage() {
  const { data: user, isLoading, isError, refetch } = useMe()
  const [flipped, setFlipped] = useState(false)
  const [bigQr, setBigQr] = useState(false)

  const { data: verification } = useQuery<VerificationInfo>({
    queryKey: ['verification-status'],
    queryFn: () => apiClient.get('/verification/').then(r => r.data).catch(() => ({ is_verified: false })),
  })

  const isVerified = verification?.is_verified ?? false
  const qr = useVerificationQr(isVerified)

  if (isLoading) return <PageSpinner />
  if (isError || !user) return <QueryError onRetry={() => refetch()} />

  const account = user as any
  const profile = account.profile as { barangay?: string; municipality?: string; province?: string; gender?: string; birthdate?: string | null; blood_type?: string; civil_status?: string; place_of_birth?: string } | null | undefined

  // the card on the screen and the downloaded file are made from this same data
  const cardData: IdCardData = {
    name: user.full_name,
    accountType: YOUTH_TYPE_LABEL[account.youth_type] ?? 'Youth Member',
    avatarUrl: account.avatar_url ?? null,
    location: locationLabel(profile),
    mapUrl: mapUrlFor(profile),
    back: idBackDetails(profile),
    idTypeLabel: verification?.id_type_display,
    idNumberMasked: verification?.id_number_masked,
    referenceNumber: verification?.reference_number,
    verifiedAt: verification?.verified_at,
  }

  return (
    <div className="keep-caps mx-auto max-w-lg space-y-6 pb-12">
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Link to="/profile" className="btn-secondary btn-sm flex items-center gap-1"><ArrowLeft size={14} /> Back</Link>
          <h1 className="page-title">My Digital ID</h1>
        </div>
        <button onClick={() => window.print()} className="btn-secondary btn-sm flex items-center gap-1.5"><Printer size={14} /> Print</button>
      </div>

      <DigitalIdCard
        data={cardData}
        verified={isVerified}
        qr={isVerified ? qr : null}
        flipped={flipped}
        onFlip={() => setFlipped(f => !f)}
      />

      <div className="space-y-4 print:hidden">
        <div className="flex justify-center">
          <button type="button" onClick={() => setFlipped(f => !f)} className="inline-flex items-center gap-2 rounded-full border border-primary-200 bg-white px-4 py-2 text-sm font-bold text-primary-700 shadow-sm transition-colors hover:bg-primary-50">
            <RotateCw size={15} /> {flipped ? 'Show the front' : 'Flip to see the QR'}
          </button>
        </div>
        {isVerified && <QrControls qr={qr} onFull={() => qr.image && setBigQr(true)} />}
        {isVerified && <IdDownloadButtons data={cardData} qrImage={qr.image} />}
      </div>
      {bigQr && qr.image && <QrFullScreen image={qr.image} onClose={() => setBigQr(false)} />}

      <div className="card space-y-3 p-5 print:hidden">
        <p className="text-sm font-semibold text-ink-800">About your Digital ID</p>
        <p className="text-sm leading-relaxed text-ink-500">
          This is the same ID you see on the Verify ID page. Show the QR on the back to LYDO staff so they can see that you are
          verified. It is not a government ID.
        </p>
        {!isVerified && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            <Shield size={15} className="mt-0.5 flex-shrink-0 text-amber-600" />
            <p className="text-amber-700">
              <Link to="/verify-identity" className="font-semibold underline underline-offset-2">Verify your identity</Link>{' '}
              to get your Verified badge and the QR on the back of your ID.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
