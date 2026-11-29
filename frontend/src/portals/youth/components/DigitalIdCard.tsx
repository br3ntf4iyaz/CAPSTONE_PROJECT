import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Lock, MapPin, RotateCw, Shield, ShieldCheck } from 'lucide-react'
import { LydoLogo } from '@/components/ui/LydoLogo'
import type { VerificationQrState } from './VerificationQr'

export interface IdCardData {
  name: string
  accountType: string
  avatarUrl: string | null
  /** The barangay, written for people: "Brgy. Ilayang Talim, Lucena City". Opens on a map when pressed. */
  location?: string
  mapUrl?: string
  idTypeLabel?: string
  idNumberMasked?: string | null
  referenceNumber?: string
  verifiedAt?: string | null
}

/** Where a barangay is on the map (Google Maps search, in a new tab). */
export function mapUrlFor(p: { barangay?: string; municipality?: string; province?: string } | null | undefined): string | undefined {
  if (!p?.barangay) return undefined
  const parts = [p.barangay, p.municipality || 'Lucena City', p.province || 'Quezon']
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`
}

export function locationLabel(p: { barangay?: string; municipality?: string } | null | undefined): string | undefined {
  return p?.barangay ? `Brgy. ${p.barangay}, ${p.municipality || 'Lucena City'}` : undefined
}

const FACE = 'absolute inset-0 overflow-hidden rounded-3xl border border-white/20 bg-gradient-to-br from-primary-500 via-primary-700 to-primary-900 p-5 shadow-2xl shadow-black/40 ring-1 ring-accent-300/40 [backface-visibility:hidden] sm:p-6'

/**
 * The LYDOP ID: the one card of the platform. It floats, tilts toward the pointer and flips.
 * The front has the person and the place; the back has the QR that LYDO staff scan (or, for an account that is
 * not verified yet, what to do to get it). My Digital ID and the Verify ID page both show this same card.
 */
export default function DigitalIdCard({
  data, verified, qr, flipped, onFlip,
}: {
  data: IdCardData
  verified: boolean
  qr: VerificationQrState | null
  flipped: boolean
  onFlip: () => void
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || !cardRef.current) return
    const r = cardRef.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    cardRef.current.style.transform = `perspective(900px) rotateY(${x * 14}deg) rotateX(${-y * 14}deg) scale(1.02)`
  }
  const onLeave = () => {
    if (cardRef.current) cardRef.current.style.transform = 'perspective(900px) rotateY(0deg) rotateX(0deg) scale(1)'
  }

  const initials = data.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'Y'
  const when = data.verifiedAt ? new Date(data.verifiedAt).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : null

  return (
    <div className="vc-float">
      <style>{`
        @keyframes vc-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @keyframes vc-shine { 0% { transform: translateX(-130%) skewX(-18deg) } 55%,100% { transform: translateX(330%) skewX(-18deg) } }
        .vc-float { animation: vc-float 5s ease-in-out infinite }
        .vc-shine::after { content:''; position:absolute; top:0; bottom:0; width:32%; background:linear-gradient(90deg,transparent,rgba(255,255,255,.28),transparent); animation: vc-shine 4.6s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) { .vc-float, .vc-shine::after { animation: none !important } }
      `}</style>
      <div
        ref={cardRef}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        className="mx-auto aspect-[1.586/1] w-full max-w-md transition-transform duration-150 ease-out"
        style={{ transformStyle: 'preserve-3d' }}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={flipped ? 'Flip the card to show the front' : 'Flip the card to show the back'}
          onClick={onFlip}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFlip() } }}
          className="relative h-full w-full cursor-pointer text-left text-white transition-transform duration-700 ease-in-out [transform-style:preserve-3d]"
          style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
        >
          {/* ── Front ── */}
          <div className={`vc-shine ${FACE}`} aria-hidden={flipped}>
            <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.09]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
            <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent-400/30 blur-3xl" />

            <div className="relative flex h-full flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <LydoLogo size={34} className="rounded-lg ring-1 ring-white/30" />
                  <div className="leading-tight">
                    <p className="font-display text-sm font-extrabold">LYDOP</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-300">{verified ? 'Verified member' : 'Member'}</p>
                  </div>
                </div>
                {verified ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-100"><BadgeCheck size={13} /> Verified</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-100"><Shield size={12} /> Not verified</span>
                )}
              </div>

              <div className="flex items-center gap-4">
                {data.avatarUrl ? (
                  <img src={data.avatarUrl} alt="" className="h-20 w-20 shrink-0 rounded-2xl border-2 border-white/60 object-cover shadow-lg sm:h-24 sm:w-24" />
                ) : (
                  <span className="inline-flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-white/40 bg-white/10 font-display text-3xl font-extrabold sm:h-24 sm:w-24">{initials}</span>
                )}
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-extrabold leading-tight sm:text-2xl">{data.name}</p>
                  <p className="mt-0.5 text-sm font-semibold text-accent-300">{data.accountType}</p>
                  {data.location && (
                    data.mapUrl ? (
                      <a
                        href={data.mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        title="Open on the map"
                        className="mt-1 inline-flex max-w-full items-center gap-1 text-xs font-semibold text-primary-50 hover:text-white hover:underline"
                      >
                        <MapPin size={12} className="shrink-0 text-accent-300" /> <span className="truncate">{data.location}</span>
                      </a>
                    ) : (
                      <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-primary-50"><MapPin size={12} className="shrink-0 text-accent-300" /> <span className="truncate">{data.location}</span></p>
                    )
                  )}
                  {verified && data.idTypeLabel && (
                    <p className="mt-1 text-xs text-primary-100">
                      {data.idTypeLabel}{data.idNumberMasked ? <span className="ml-1 font-mono tracking-wider">{data.idNumberMasked}</span> : null}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-end justify-between gap-3 text-[11px] text-primary-100">
                <div>
                  {verified ? (
                    <>
                      {when && <p>Verified on <span className="font-semibold text-white">{when}</span></p>}
                      {data.referenceNumber && <p className="font-mono tracking-wide">{data.referenceNumber}</p>}
                    </>
                  ) : (
                    <p className="font-semibold text-amber-200">Verify your ID to complete it</p>
                  )}
                </div>
                <div className="text-right leading-snug">
                  <p className="flex items-center justify-end gap-1 font-semibold text-white"><ShieldCheck size={14} className="shrink-0 text-accent-300" /> {verified ? 'Verified by LYDO' : 'LYDO'}</p>
                  <p>City Government of Lucena</p>
                </div>
              </div>
            </div>
          </div>

          {/* ── Back ── */}
          <div className={`flex items-center gap-4 [transform:rotateY(180deg)] sm:gap-5 ${FACE}`} aria-hidden={!flipped}>
            <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.09]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
            {verified && qr ? (
              <>
                <div className="relative shrink-0 rounded-2xl bg-white p-2 shadow-xl">
                  {qr.image
                    ? <img src={qr.image} alt="My verification QR code" className="h-32 w-32 sm:h-40 sm:w-40" draggable={false} />
                    : <div className="flex h-32 w-32 items-center justify-center text-xs text-ink-400 sm:h-40 sm:w-40">{qr.q.isError ? 'QR unavailable' : 'Making your QR…'}</div>}
                </div>
                <div className="relative min-w-0">
                  <p className="font-display text-base font-extrabold leading-tight sm:text-lg">Scan to check that I am verified</p>
                  <p className="mt-1.5 text-[11px] leading-snug text-primary-100 sm:text-xs">LYDO staff see only my name and that my account is verified. My ID and photos are never shown.</p>
                  <p className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-accent-300"><RotateCw size={12} /> Tap to flip back</p>
                </div>
              </>
            ) : (
              <div className="relative flex w-full flex-col items-center text-center">
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20"><Lock size={24} className="text-accent-300" /></span>
                <p className="mt-3 font-display text-lg font-extrabold">Your QR is not ready yet</p>
                <p className="mt-1 max-w-xs text-xs text-primary-100">It appears here once LYDO has verified your identity.</p>
                <Link to="/verify-identity" onClick={e => e.stopPropagation()} className="mt-3 text-sm font-bold text-accent-300 underline underline-offset-2">Verify my identity</Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
