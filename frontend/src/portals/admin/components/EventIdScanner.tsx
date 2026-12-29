import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Camera, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react'
import apiClient from '@/api/client'
import { cn } from '@/utils'

type Result = { result: 'checked_in' | 'already' | 'not_registered' | 'invalid'; name?: string; detail: string }

const TONE: Record<Result['result'], { box: string; Icon: typeof CheckCircle2 }> = {
  checked_in: { box: 'border-emerald-200 bg-emerald-50 text-emerald-900', Icon: CheckCircle2 },
  already: { box: 'border-amber-200 bg-amber-50 text-amber-900', Icon: AlertTriangle },
  not_registered: { box: 'border-amber-200 bg-amber-50 text-amber-900', Icon: AlertTriangle },
  invalid: { box: 'border-red-200 bg-red-50 text-red-900', Icon: XCircle },
}

/** Staff scan a young person's digital ID (the QR on their phone) to mark them as attended. A typed code or pasted link works too. */
export default function EventIdScanner({ eventId, onCheckedIn }: { eventId: number; onCheckedIn: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const last = useRef({ code: '', at: 0 })
  const sending = useRef(false)
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting')
  const [result, setResult] = useState<Result | null>(null)
  const [typed, setTyped] = useState('')

  const send = async (token: string) => {
    if (sending.current) return
    sending.current = true
    try {
      const r = await apiClient.post(`/events/${eventId}/scan/`, { token })
      setResult(r.data)
      if (r.data.result === 'checked_in') onCheckedIn()
    } catch (e: any) {
      setResult({ result: 'invalid', detail: e?.response?.data?.detail ?? 'Could not check this ID. Please try again.' })
    } finally { sending.current = false }
  }

  useEffect(() => {
    let stream: MediaStream | null = null
    let frame = 0
    let stopped = false
    const canvas = document.createElement('canvas')
    const look = () => {
      const v = video.current
      if (stopped || !v) return
      if (v.readyState >= 2 && v.videoWidth) {
        canvas.width = v.videoWidth
        canvas.height = v.videoHeight
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(v, 0, 0)
        const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
        // the same card held in front of the camera is read once, not on every frame
        if (found?.data && (found.data !== last.current.code || Date.now() - last.current.at > 5000)) {
          last.current = { code: found.data, at: Date.now() }
          void send(found.data)
        }
      }
      frame = window.setTimeout(look, 250)
    }
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }).then(s => {
      if (stopped) return s.getTracks().forEach(t => t.stop())
      stream = s
      if (video.current) { video.current.srcObject = s; void video.current.play() }
      setCamera('on')
      look()
    }).catch(() => setCamera('off'))
    return () => { stopped = true; window.clearTimeout(frame); stream?.getTracks().forEach(t => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId])

  const tone = result ? TONE[result.result] : null
  return (
    <div className="space-y-3">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-ink-900">
        <video ref={video} muted playsInline className={cn('h-full w-full object-cover', camera !== 'on' && 'hidden')} />
        {camera !== 'on' && (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-ink-300">
            <Camera size={22} />
            {camera === 'starting' ? 'Starting the camera…' : 'The camera is not available. Allow camera access, or type the code below.'}
          </div>
        )}
      </div>
      {result && tone && (
        <div role="status" className={cn('flex items-start gap-2 rounded-xl border p-3 text-sm font-semibold', tone.box)}>
          <tone.Icon size={18} className="mt-0.5 flex-shrink-0" />
          <span>{result.detail}</span>
        </div>
      )}
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (typed.trim()) { void send(typed.trim()); setTyped('') } }}>
        <input className="input flex-1 text-sm" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Or paste the ID code or link" aria-label="ID code or link" />
        <button type="submit" className="btn-secondary btn-sm">Check</button>
      </form>
    </div>
  )
}
