import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import toast from 'react-hot-toast'
import { Copy, Download, Maximize2, QrCode, RefreshCw, X } from 'lucide-react'
import apiClient from '@/api/client'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface CheckLink { token: string; check_count: number; last_checked_at: string | null }

/** The page LYDO staff open when they scan the code. */
export const checkUrl = (token: string) => `${window.location.origin}/verified/${token}`

/** The person's QR code: staff scan it and see "Valid". It carries only a private link, never the ID or any personal detail. */
export default function VerificationQr() {
  const qc = useQueryClient()
  const [image, setImage] = useState<string | null>(null)
  const [big, setBig] = useState(false)

  const q = useQuery<CheckLink>({
    queryKey: ['verification-qr'],
    queryFn: () => apiClient.get('/verification/mine/check-link/').then(r => r.data),
    staleTime: 0,
  })
  const token = q.data?.token

  useEffect(() => {
    if (!token) { setImage(null); return }
    let alive = true
    QRCode.toDataURL(checkUrl(token), { width: 720, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#001140', light: '#ffffff' } })
      .then(url => { if (alive) setImage(url) })
      .catch(() => { if (alive) setImage(null) })
    return () => { alive = false }
  }, [token])

  const renew = useMutation({
    mutationFn: () => apiClient.post('/verification/mine/check-link/').then(r => r.data as CheckLink),
    onSuccess: data => {
      qc.setQueryData(['verification-qr'], data)
      toast.success('Your new QR is ready. The old one no longer works.')
    },
    onError: () => toast.error('Could not make a new QR right now. Please try again.'),
  })

  const askRenew = async () => {
    const ok = await confirmDialog({
      title: 'Make a new QR?',
      description: 'The QR you have now will stop working right away. Do this if you think someone else has a copy of it.',
      confirmLabel: 'Yes, make a new one',
      cancelLabel: 'Keep this one',
      tone: 'danger',
    })
    if (ok) renew.mutate()
  }

  const copy = async () => {
    if (!token) return
    try {
      await navigator.clipboard.writeText(checkUrl(token))
      toast.success('Link copied.')
    } catch {
      toast.error('Could not copy the link.')
    }
  }

  const download = () => {
    if (!image) return
    const a = document.createElement('a')
    a.href = image
    a.download = 'my-lydop-verification-qr.png'
    a.click()
  }

  const last = q.data?.last_checked_at
    ? new Date(q.data.last_checked_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null

  return (
    <section className="mt-10 rounded-3xl border border-ink-100 bg-white p-5 text-left shadow-sm sm:p-7">
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
        <div className="shrink-0 text-center">
          <button
            type="button"
            onClick={() => image && setBig(true)}
            disabled={!image}
            aria-label="Show my QR full screen"
            className="group relative block rounded-2xl border-2 border-primary-100 bg-white p-2 shadow-md transition-transform hover:scale-[1.02] disabled:opacity-60"
          >
            {image ? <img src={image} alt="My verification QR code" className="h-44 w-44 sm:h-48 sm:w-48" draggable={false} /> : <div className="flex h-44 w-44 items-center justify-center text-sm text-ink-400 sm:h-48 sm:w-48">{q.isError ? 'QR unavailable' : 'Making your QR…'}</div>}
            <span className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary-700 text-white opacity-0 transition-opacity group-hover:opacity-100"><Maximize2 size={13} /></span>
          </button>
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
            <QrCode size={12} /> Valid when scanned
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-extrabold text-ink-900">Your verification QR</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-600">
            Show this to LYDO staff, for example at an event. They scan it and see that you are <strong>verified</strong>, with only your name and the kind of account you have.
            Your ID and your photos are never shown.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => image && setBig(true)} disabled={!image} className="btn-primary btn-sm inline-flex items-center gap-1.5 disabled:opacity-60"><Maximize2 size={14} /> Show full screen</button>
            <button type="button" onClick={download} disabled={!image} className="btn-secondary btn-sm inline-flex items-center gap-1.5 disabled:opacity-60"><Download size={14} /> Save QR</button>
            <button type="button" onClick={copy} disabled={!token} className="btn-secondary btn-sm inline-flex items-center gap-1.5 disabled:opacity-60"><Copy size={14} /> Copy link</button>
            <button type="button" onClick={askRenew} disabled={renew.isPending} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60"><RefreshCw size={13} /> New QR</button>
          </div>
          <p className="mt-3 text-xs text-ink-500">
            {q.data ? (q.data.check_count > 0 ? `Scanned ${q.data.check_count} time${q.data.check_count === 1 ? '' : 's'}${last ? `, last on ${last}` : ''}.` : 'Not scanned yet.') : ' '}
            {' '}If you lose control of it, make a new QR and the old one stops working.
          </p>
        </div>
      </div>

      {big && image && (
        <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-4 bg-white p-6" role="dialog" aria-modal="true" aria-label="My verification QR">
          <button type="button" onClick={() => setBig(false)} aria-label="Close" className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-ink-100 text-ink-700 hover:bg-ink-200"><X size={20} /></button>
          <img src={image} alt="My verification QR code" className="w-[min(80vw,70vh)] max-w-md" draggable={false} />
          <p className="text-center font-display text-lg font-extrabold text-ink-900">Scan to check that I am verified</p>
          <p className="text-xs text-ink-500">LYDOP · City Government of Lucena</p>
        </div>
      )}
    </section>
  )
}
