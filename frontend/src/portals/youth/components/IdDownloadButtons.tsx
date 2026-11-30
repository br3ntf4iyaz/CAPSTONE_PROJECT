import { useState } from 'react'
import { Download, FileImage, FileText } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { downloadPdf, downloadPng, renderIdSheet } from '@/utils/idCardFile'
import type { IdCardData } from './DigitalIdCard'
import { idBackDetails } from './DigitalIdCard'

/** Save the Digital ID as a print-ready PDF or image, to print anywhere. Only for a verified account (it has the QR). */
export default function IdDownloadButtons({ data, qrImage }: { data: IdCardData; qrImage: string | null }) {
  const [busy, setBusy] = useState<'pdf' | 'png' | null>(null)

  const make = async (kind: 'pdf' | 'png') => {
    if (!qrImage || busy) return
    setBusy(kind)
    try {
      // the profile photo comes through the API, so the browser may draw it into the file
      let avatar: Blob | null = null
      if (data.avatarUrl) avatar = await apiClient.get('/verification/mine/avatar/', { responseType: 'blob' }).then(r => r.data as Blob).catch(() => null)
      const sheet = await renderIdSheet({
        name: data.name,
        accountType: data.accountType,
        location: data.location,
        referenceNumber: data.referenceNumber,
        verifiedAt: data.verifiedAt,
        back: data.back ?? idBackDetails(null),
        qrImage,
        avatar,
      })
      const base = `LYDOP-Digital-ID-${data.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Youth'}`
      if (kind === 'pdf') await downloadPdf(sheet, `${base}.pdf`)
      else await downloadPng(sheet, `${base}.png`)
      toast.success(kind === 'pdf' ? 'Your ID is saved as a PDF. Print it at 100% on A4.' : 'Your ID is saved as an image.')
    } catch {
      toast.error('Could not make the file. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const cls = 'inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50'
  return (
    <div className="space-y-2 print:hidden">
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => make('pdf')} disabled={!qrImage || busy !== null}
          className={`${cls} border-primary-700 bg-primary-700 text-white hover:bg-primary-800`}>
          <FileText size={15} /> {busy === 'pdf' ? 'Making the PDF…' : 'Download PDF to print'}
        </button>
        <button type="button" onClick={() => make('png')} disabled={!qrImage || busy !== null}
          className={`${cls} border-primary-200 bg-white text-primary-700 hover:bg-primary-50`}>
          <FileImage size={15} /> {busy === 'png' ? 'Making the image…' : 'Download image'}
        </button>
      </div>
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-ink-500">
        <Download size={12} /> Front and back at the real size of an ID card. The file has your QR: keep it to yourself.
      </p>
    </div>
  )
}
