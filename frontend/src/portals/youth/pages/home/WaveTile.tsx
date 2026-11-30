import { useEffect, useState } from 'react'
import { cn } from '@/utils'

// One wave: 4 crests in 1200 units, so moving it by half its width (600) repeats it without a seam
const WAVE = 'M0 30 Q75 0 150 30 T300 30 T450 30 T600 30 T750 30 T900 30 T1050 30 T1200 30 V80 H0Z'

/**
 * The Profile number of the dashboard as a glass of water: the water rises to the percent of the profile and keeps rolling
 * in waves. At 100% the glass is full, turns green and shines. Honors "reduce motion" (still water).
 */
export default function WaveTile({ value, label, className }: { value: number; label: string; className?: string }) {
  const [level, setLevel] = useState(0)
  const full = value >= 100

  useEffect(() => {
    // two frames after the first paint, so the water is seen rising from empty
    let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setLevel(value)) })
    return () => cancelAnimationFrame(a)
  }, [value])

  // 0% shows no water; 100% lifts the crests above the top edge so the tile is full
  const top = full ? -26 : 100 - level * 0.9
  const water = full ? ['rgba(52,211,153,0.55)', 'rgba(16,185,129,0.6)'] : ['rgba(56,189,248,0.38)', 'rgba(14,165,233,0.45)']

  return (
    <div
      className={cn('wt-tile relative overflow-hidden rounded-2xl border bg-white/10 backdrop-blur-sm', full ? 'wt-full border-emerald-300/50' : 'border-white/15', className)}
      role="img"
      aria-label={`${label} ${value}%`}
    >
      <style>{`
        @keyframes wt-roll-a { from { transform: translateX(0) } to { transform: translateX(-50%) } }
        @keyframes wt-roll-b { from { transform: translateX(-50%) } to { transform: translateX(0) } }
        @keyframes wt-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(3px) } }
        @keyframes wt-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(52,211,153,0) } 50% { box-shadow: 0 0 22px 2px rgba(52,211,153,.5) } }
        @keyframes wt-shine { 0% { transform: translateX(-140%) skewX(-20deg) } 60%,100% { transform: translateX(340%) skewX(-20deg) } }
        .wt-full { animation: wt-glow 2.6s ease-in-out 1.6s infinite }
        @media (prefers-reduced-motion: reduce) { .wt-tile, .wt-tile * { animation: none !important; transition: none !important } }
      `}</style>

      {/* the water: it rises, and two layers of waves roll in opposite directions */}
      <div aria-hidden className="absolute inset-0 transition-transform duration-[1800ms] ease-out" style={{ transform: `translateY(${top}%)` }}>
        <div className="absolute inset-x-0 top-0" style={{ animation: 'wt-bob 3.4s ease-in-out infinite' }}>
          <svg viewBox="0 0 1200 80" preserveAspectRatio="none" className="absolute left-0 top-[-12px] h-[34px] w-[200%]" style={{ animation: 'wt-roll-b 5.5s linear infinite', fill: water[0] }}>
            <path d={WAVE} />
          </svg>
          <svg viewBox="0 0 1200 80" preserveAspectRatio="none" className="absolute left-0 top-[-8px] h-[34px] w-[200%]" style={{ animation: 'wt-roll-a 3.6s linear infinite', fill: water[1] }}>
            <path d={WAVE} />
          </svg>
          <div className="absolute inset-x-0 top-[18px] h-[400px]" style={{ background: water[1] }} />
        </div>
      </div>

      {full && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
          style={{ animation: 'wt-shine 3.8s ease-in-out 1.8s infinite' }} />
      )}

      <div className="relative px-3 py-3 sm:px-4">
        <p className="font-display text-2xl font-extrabold leading-none drop-shadow-[0_1px_2px_rgba(0,17,64,0.5)]">{value}%</p>
        <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/90 drop-shadow-[0_1px_2px_rgba(0,17,64,0.5)]">{label}</p>
      </div>
    </div>
  )
}
