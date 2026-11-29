import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { QrControls, QrFullScreen, useVerificationQr } from './VerificationQr'
import {
  ArrowRight, BadgeCheck, Briefcase, CalendarDays, CheckCircle2, ClipboardCheck, Eye, EyeOff, GraduationCap, Landmark, Lock, RotateCw, ShieldCheck, Users,
} from 'lucide-react'
import apiClient from '@/api/client'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { cn } from '@/utils'

export interface VerifiedCardData {
  name: string
  accountType: string
  avatarUrl: string | null
  idTypeLabel?: string
  idNumberMasked?: string | null
  referenceNumber?: string
  verifiedAt?: string | null
  youthType?: string
  history?: { id: number; action: string; note: string; created_at: string }[]
  submittedAt?: string
  autoApproved?: boolean
  faceMatch?: boolean | null
  nameMatch?: boolean | null
  flags?: string[]
}

// ── What you can do now ────────────────────────────────────────────────────────
interface Unlocked { to: string; title: string; text: string; icon: React.ElementType; tone: string }
const UNLOCKED: Unlocked[] = [
  { to: '/calendar', title: 'Join events', text: 'Register for events and check in to earn credits.', icon: CalendarDays, tone: 'bg-sky-100 text-sky-700' },
  { to: '/opportunities', title: 'Apply for jobs and scholarships', text: 'Send your application straight from the platform.', icon: Briefcase, tone: 'bg-amber-100 text-amber-700' },
  { to: '/organizations', title: 'Join a youth organization', text: 'Apply to a club, or register your own.', icon: Users, tone: 'bg-violet-100 text-violet-700' },
  { to: '/learn', title: 'Learn and earn badges', text: 'Finish courses and get your certificates.', icon: GraduationCap, tone: 'bg-teal-100 text-teal-700' },
]
const SK_TILE: Unlocked = { to: '/sk-compliance', title: 'Submit SK compliance', text: 'Send your barangay documents to LYDO.', icon: Landmark, tone: 'bg-rose-100 text-rose-700' }

// ── The steps of this verification ─────────────────────────────────────────────
const STEP_LABEL: Record<string, string> = {
  submitted: 'You submitted your ID', resubmitted: 'You sent a correction', approved: 'Your identity was verified',
  rejected: 'LYDO could not verify it', revision: 'LYDO asked for a correction', suspended: 'Verification paused', restored: 'Verification restored',
  revoked: 'Verification taken back',
}
const STEP_GOOD = new Set(['approved', 'restored'])
const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

/** What the system really found, in plain words. Only what was measured is claimed: nothing is shown for a check that was not done. */
function whatWeChecked(d: VerifiedCardData): string[] {
  const out: string[] = []
  out.push(d.autoApproved ? 'Checked automatically by LYDOP' : 'Reviewed by LYDO staff')
  if (d.idTypeLabel) out.push(`${d.idTypeLabel} is an accepted ID`)
  if (d.nameMatch === true) out.push('The name on your ID matches your account')
  else if ((d.flags ?? []).includes('name_unclear')) out.push('The name on your ID closely matches your account')
  if (d.faceMatch === true) out.push('Your selfie matches the photo on your ID')
  if (d.idNumberMasked && !(d.flags ?? []).includes('duplicate_id')) out.push('Your ID is used by this account only')
  return out
}

const CONFETTI_COLORS = ['#fcd34d', '#fbbf24', '#ffffff', '#93c5fd', '#34d399', '#2563eb']
const CELEBRATED_KEY = 'lydop-verified-celebrated'

/** A short burst of confetti, once: the first time this browser opens the page of a verified account. */
function Confetti() {
  const [show, setShow] = useState(() => {
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
      return !localStorage.getItem(CELEBRATED_KEY)
    } catch { return false }
  })
  const pieces = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 0.9,
    duration: 2.6 + Math.random() * 1.8,
    size: 6 + Math.random() * 7,
    drift: (Math.random() - 0.5) * 220,
    spin: 360 + Math.random() * 540,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    round: i % 3 === 0,
  })), [])
  useEffect(() => {
    if (!show) return
    try { localStorage.setItem(CELEBRATED_KEY, '1') } catch { /* the burst may repeat next time: harmless */ }
    const t = window.setTimeout(() => setShow(false), 5200)
    return () => window.clearTimeout(t)
  }, [show])
  if (!show) return null
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {pieces.map(p => (
        <span
          key={p.id}
          className="vc-confetti absolute top-0 block"
          style={{
            left: `${p.left}%`, width: p.size, height: p.round ? p.size : p.size * 0.5, background: p.color,
            borderRadius: p.round ? '9999px' : '2px', animationDelay: `${p.delay}s`, animationDuration: `${p.duration}s`,
            ['--drift' as any]: `${p.drift}px`, ['--spin' as any]: `${p.spin}deg`,
          }}
        />
      ))}
    </div>
  )
}

const SLIDE_MS = 3500
const AUTO_HIDE_MS = 25_000

/** The photo slideshow stays blurred until the person asks for it, hides again by itself, and is never kept in the browser. */
function IdPhotoSlideshow({ watermark }: { watermark: string }) {
  const [urls, setUrls] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [idx, setIdx] = useState(0)
  const urlsRef = useRef<string[]>([])

  const hide = useCallback(() => {
    urlsRef.current.forEach(u => URL.revokeObjectURL(u))
    urlsRef.current = []
    setUrls([])
    setOpen(false)
    setIdx(0)
  }, [])

  const reveal = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const got = await Promise.allSettled(
        ['id_image', 'selfie_image'].map(which =>
          apiClient.get(`/verification/mine/file/${which}/`, { responseType: 'blob' }).then(r => URL.createObjectURL(r.data as Blob)),
        ),
      )
      const ok = got.filter((g): g is PromiseFulfilledResult<string> => g.status === 'fulfilled').map(g => g.value)
      if (ok.length === 0) { setFailed(true); return }
      urlsRef.current = ok
      setUrls(ok)
      setOpen(true)
    } finally {
      setBusy(false)
    }
  }

  // moves to the next photo, and hides everything by itself after a while, when the tab is left or the window loses focus
  useEffect(() => {
    if (!open) return
    const slide = urls.length > 1 ? window.setInterval(() => setIdx(i => (i + 1) % urls.length), SLIDE_MS) : undefined
    const timer = window.setTimeout(hide, AUTO_HIDE_MS)
    const away = () => { if (document.hidden) hide() }
    document.addEventListener('visibilitychange', away)
    window.addEventListener('blur', hide)
    return () => {
      if (slide) window.clearInterval(slide)
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('blur', hide)
    }
  }, [open, urls.length, hide])

  useEffect(() => () => { urlsRef.current.forEach(u => URL.revokeObjectURL(u)) }, [])

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="relative aspect-[1.586/1] overflow-hidden rounded-2xl border border-ink-200 bg-ink-900 shadow-lg">
        {open ? (
          <>
            {urls.map((u, i) => (
              <img
                key={u}
                src={u}
                alt={i === 0 ? 'The front of the ID you verified with' : 'Your verification selfie'}
                draggable={false}
                onContextMenu={e => e.preventDefault()}
                className={cn('absolute inset-0 h-full w-full select-none object-cover transition-opacity duration-700', i === idx ? 'opacity-100' : 'opacity-0')}
              />
            ))}
            {/* a diagonal watermark with the person's own name, so a shared screenshot says whose it is */}
            <div aria-hidden className="pointer-events-none absolute inset-0 flex -rotate-12 flex-col justify-around overflow-hidden text-[11px] font-bold uppercase tracking-[0.3em] text-white/35">
              {[0, 1, 2, 3].map(r => <p key={r} className="whitespace-nowrap">{Array(5).fill(watermark).join('   ·   ')}</p>)}
            </div>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-4 pb-3 pt-8">
              <span className="text-xs font-semibold text-white">{idx === 0 ? 'Front of your ID' : 'Your selfie'}</span>
              <span className="flex gap-1.5" aria-hidden>
                {urls.map((_, i) => <span key={i} className={cn('h-1.5 rounded-full bg-white transition-all', i === idx ? 'w-5' : 'w-1.5 opacity-50')} />)}
              </span>
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-primary-800 to-primary-900 text-center text-white">
            <div aria-hidden className="absolute inset-0 opacity-30 blur-md" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,.35) 0 14px, transparent 14px 28px)' }} />
            <Lock size={26} className="relative text-accent-300" />
            <p className="relative px-6 text-sm font-semibold">Your ID photos are hidden to keep them private</p>
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-col items-center gap-2">
        {open ? (
          <button type="button" onClick={hide} className="btn-secondary btn-sm inline-flex items-center gap-1.5"><EyeOff size={14} /> Hide my ID photos</button>
        ) : (
          <button type="button" onClick={reveal} disabled={busy} className="btn-primary btn-sm inline-flex items-center gap-1.5 disabled:opacity-60">
            <Eye size={14} /> {busy ? 'Opening…' : 'View my ID photos'}
          </button>
        )}
        {failed && <p className="text-xs text-alert-600">The photos could not be opened right now. Please try again.</p>}
        <p className="max-w-sm text-center text-xs text-ink-500">
          Only you can see these. They hide again by themselves after a few seconds or when you leave this page, and they are never saved on this device.
        </p>
      </div>
    </div>
  )
}

/** The page of a verified account: a moving "verified member" card, and the private slideshow of the ID photos used. */
export default function VerifiedCard({ data }: { data: VerifiedCardData }) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [flipped, setFlipped] = useState(false)
  const [bigQr, setBigQr] = useState(false)
  const qr = useVerificationQr(true)
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || !cardRef.current) return
    const r = cardRef.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    cardRef.current.style.transform = `perspective(900px) rotateY(${x * 14}deg) rotateX(${-y * 14}deg) scale(1.02)`
    cardRef.current.style.setProperty('--sheen-x', `${(x + 0.5) * 100}%`)
  }
  const onLeave = () => {
    if (cardRef.current) cardRef.current.style.transform = 'perspective(900px) rotateY(0deg) rotateX(0deg) scale(1)'
  }

  const steps = (data.history ?? []).map(e => ({ key: `h${e.id}`, label: STEP_LABEL[e.action] ?? e.action, date: fmtDate(e.created_at), note: e.note, good: STEP_GOOD.has(e.action) }))
  // an account verified before the steps were recorded still gets its story: submitted, then verified
  const timeline = steps.length > 0 ? steps : [
    ...(data.submittedAt ? [{ key: 's', label: STEP_LABEL.submitted, date: fmtDate(data.submittedAt), note: '', good: false }] : []),
    { key: 'v', label: STEP_LABEL.approved, date: fmtDate(data.verifiedAt), note: '', good: true },
  ]
  const checks = whatWeChecked(data)

  const initials = data.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'Y'
  const when = data.verifiedAt ? new Date(data.verifiedAt).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : null

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <Confetti />
      {/* The navy banner: boxed and rounded like the banners of the other pages, with a dotted grid, two soft colored lights and a yellow glow right behind the card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 px-4 py-10 text-center shadow-xl shadow-primary-900/20 sm:py-12">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 opacity-[0.09]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
          <div className="vc-drift absolute -left-24 top-0 h-80 w-80 rounded-full bg-sky-500/25 blur-3xl" />
          <div className="vc-drift absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-accent-400/25 blur-3xl" style={{ animationDelay: '-7s' }} />
          <div className="absolute left-1/2 top-[56%] h-72 w-[34rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-400/40 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-2xl">
      <style>{`
        @keyframes vc-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @keyframes vc-shine { 0% { transform: translateX(-130%) skewX(-18deg) } 55%,100% { transform: translateX(330%) skewX(-18deg) } }
        .vc-float { animation: vc-float 5s ease-in-out infinite }
        .vc-shine::after { content:''; position:absolute; top:0; bottom:0; width:32%; background:linear-gradient(90deg,transparent,rgba(255,255,255,.28),transparent); animation: vc-shine 4.6s ease-in-out infinite }
        @keyframes vc-fall { 0% { transform: translate3d(0,-20px,0) rotate(0); opacity: 1 } 85% { opacity: 1 } 100% { transform: translate3d(var(--drift),105vh,0) rotate(var(--spin)); opacity: 0 } }
        .vc-confetti { animation-name: vc-fall; animation-timing-function: cubic-bezier(.25,.6,.4,1); animation-fill-mode: both }
        @keyframes vc-drift { 0%,100% { transform: translate(0,0) } 50% { transform: translate(24px,-18px) } }
        .vc-drift { animation: vc-drift 14s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) { .vc-float, .vc-shine::after, .vc-drift, .vc-confetti { animation: none !important } }
      `}</style>

      <p className="eyebrow-on-dark mb-2">Verify ID</p>
      <h1 className="font-display text-3xl font-extrabold tracking-tighter2 text-white sm:text-4xl">Identity Verified</h1>
      <p className="mx-auto mt-2 max-w-md text-primary-100">LYDO confirmed who you are. You can now join events, apply for jobs and scholarships, and take part in everything that needs a verified account.</p>

      <div className="vc-float mt-8">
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
            aria-label={flipped ? 'Flip the card to show the front' : 'Flip the card to show my QR'}
            onClick={() => setFlipped(f => !f)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFlipped(f => !f) } }}
            className="relative h-full w-full cursor-pointer text-left text-white transition-transform duration-700 ease-in-out [transform-style:preserve-3d]"
            style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
          >
            {/* Front */}
            <div className="vc-shine absolute inset-0 overflow-hidden rounded-3xl border border-white/20 bg-gradient-to-br from-primary-500 via-primary-700 to-primary-900 p-5 shadow-2xl shadow-black/40 ring-1 ring-accent-300/40 [backface-visibility:hidden] sm:p-6" aria-hidden={flipped}>
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.09]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
    <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent-400/30 blur-3xl" />

    <div className="relative flex h-full flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <LydoLogo size={34} className="rounded-lg ring-1 ring-white/30" />
          <div className="leading-tight">
            <p className="font-display text-sm font-extrabold">LYDOP</p>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-300">Verified member</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-100">
          <BadgeCheck size={13} /> Verified
        </span>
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
          {data.idTypeLabel && (
            <p className="mt-1.5 text-xs text-primary-100">
              {data.idTypeLabel}{data.idNumberMasked ? <span className="ml-1 font-mono tracking-wider">{data.idNumberMasked}</span> : null}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-end justify-between gap-3 text-[11px] text-primary-100">
        <div>
          {when && <p>Verified on <span className="font-semibold text-white">{when}</span></p>}
          {data.referenceNumber && <p className="font-mono tracking-wide">{data.referenceNumber}</p>}
        </div>
        <div className="flex items-start gap-1.5 text-right">
                <ShieldCheck size={14} className="mt-px shrink-0 text-accent-300" />
                <p className="leading-snug"><span className="block font-semibold text-white">Verified by LYDO</span><span className="block">City Government of Lucena</span></p>
              </div>
      </div>
    </div>
            </div>

            {/* Back: the QR that LYDO staff scan */}
            <div className="absolute inset-0 flex items-center gap-4 overflow-hidden rounded-3xl border border-white/20 bg-gradient-to-br from-primary-500 via-primary-700 to-primary-900 p-5 shadow-2xl shadow-black/40 ring-1 ring-accent-300/40 [backface-visibility:hidden] [transform:rotateY(180deg)] sm:gap-5 sm:p-6" aria-hidden={!flipped}>
              <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.09]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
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
            </div>
          </div>
        </div>
      </div>
      <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-accent-300 ring-1 ring-white/15"><RotateCw size={12} /> {flipped ? 'Tap the card to flip it back' : 'Tap the card to flip it and show your QR'}</p>
      <p className="mt-2 text-xs text-primary-200">This card shows that your account is verified on LYDOP. It is not a government ID.</p>
        </div>
      </div>

      {/* The QR is on the back of the card above: these are its buttons */}
      <div className="mx-auto mt-6 max-w-2xl">
        <QrControls qr={qr} onFull={() => qr.image && setBigQr(true)} />
      </div>
      {bigQr && qr.image && <QrFullScreen image={qr.image} onClose={() => setBigQr(false)} />}

      {/* What a verified account can do: each tile goes straight there */}
      <section className="mt-10">
        <h2 className="font-display text-xl font-extrabold text-ink-900">What you can do now</h2>
        <p className="mt-1 text-sm text-ink-600">These are open to you because your account is verified.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[...UNLOCKED, ...(data.youthType === 'sk' ? [SK_TILE] : [])].map(t => (
            <Link key={t.to} to={t.to} className="group flex items-start gap-3 rounded-2xl border border-ink-100 bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-lg">
              <span className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', t.tone)}><t.icon size={20} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-display text-base font-bold text-ink-900">{t.title} <ArrowRight size={14} className="text-ink-300 transition-all group-hover:translate-x-1 group-hover:text-primary-600" /></span>
                <span className="mt-0.5 block text-sm text-ink-600">{t.text}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* How you were verified, and what was checked */}
      <section className="mt-10 grid gap-5 text-left md:grid-cols-2">
        <div className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900"><ClipboardCheck size={18} className="text-primary-600" /> How you were verified</h2>
          {data.referenceNumber && <p className="mt-1 text-xs text-ink-500">Reference <span className="font-mono font-semibold text-ink-700">{data.referenceNumber}</span></p>}
          <ol className="mt-4">
            {(timeline.length ? timeline : []).map((step, i) => (
              <li key={step.key} className="relative flex gap-3 pb-5 last:pb-0">
                {i < timeline.length - 1 && <span aria-hidden className="absolute left-[11px] top-6 h-[calc(100%-1rem)] w-0.5 bg-ink-100" />}
                <span className={cn('relative z-10 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full', step.good ? 'bg-emerald-500 text-white' : 'bg-primary-100 text-primary-700')}>
                  {step.good ? <CheckCircle2 size={14} /> : <span className="h-2 w-2 rounded-full bg-primary-600" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-900">{step.label}</span>
                  <span className="block text-xs text-ink-500">{step.date}</span>
                  {step.note && <span className="mt-0.5 block text-xs text-ink-600">{step.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900"><ShieldCheck size={18} className="text-emerald-600" /> What we checked</h2>
          <ul className="mt-4 space-y-3">
            {checks.map(c => (
              <li key={c} className="flex items-start gap-2.5 text-sm text-ink-700">
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-500" /> {c}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-ink-500">Only what was really checked is listed here.</p>
        </div>
      </section>

      <section className="mx-auto mt-10 max-w-2xl text-center">
        <h2 className="font-display text-xl font-extrabold text-ink-900">The ID you verified with</h2>
        <p className="mx-auto mb-5 mt-1 max-w-md text-sm text-ink-600">Your photos stay private. Show them only when you want to look at them.</p>
        <IdPhotoSlideshow watermark={`${data.name} · LYDOP`} />
      </section>
    </div>
  )
}
