import { useEffect, useId, useState } from 'react'
import { cn } from '@/utils'

const R = 38                       // radius of the ring (in a 100 x 100 drawing)
const C = 2 * Math.PI * R
const TICKS = 48

function useCountUp(target: number, ms: number, restart: number) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
    setV(0)
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / ms)
      setV(Math.round(target * (1 - Math.pow(1 - t, 3))))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, restart])
  return v
}

/**
 * The completion of the SK council as a gauge: a glowing ring that sweeps up to the percent (yellow to green), a scale of ticks that light up
 * one by one, a counting number, and a spark that keeps orbiting. At 0% the ring breathes ("start here"); at 100% it turns green and bursts
 * with a shine. Pressing it plays the sweep again. Honors "reduce motion".
 */
export default function ComplianceDial({ percent, size = 112, className }: { percent: number; size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  const pct = Math.max(0, Math.min(100, Math.round(percent)))
  const [replay, setReplay] = useState(0)
  const [drawn, setDrawn] = useState(0)
  const number = useCountUp(pct, 1900, replay)
  const full = pct >= 100
  const empty = pct === 0
  const lit = Math.round((pct / 100) * TICKS)

  useEffect(() => {
    // draw from empty on the first paint (and again when pressed), so the sweep is seen
    setDrawn(0)
    let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setDrawn(pct)) })
    return () => cancelAnimationFrame(a)
  }, [pct, replay])

  return (
    <button
      type="button"
      onClick={() => setReplay(n => n + 1)}
      title="Press to play again"
      aria-label={`${pct}% of the requirements are complete. Press to play the animation again.`}
      className={cn('cd-dial group relative shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent-300', className)}
      style={{ width: size, height: size }}
    >
      <style>{`
        @keyframes cd-orbit { to { transform: rotate(360deg) } }
        @keyframes cd-spin-slow { to { transform: rotate(-360deg) } }
        @keyframes cd-breathe { 0%,100% { opacity: .35; transform: scale(.96) } 50% { opacity: 1; transform: scale(1.04) } }
        @keyframes cd-burst { 0% { transform: scale(.8); opacity: .8 } 100% { transform: scale(1.45); opacity: 0 } }
        @keyframes cd-glint { 0%,100% { opacity: 0 } 50% { opacity: 1 } }
        .cd-orbit { transform-origin: 50px 50px; animation: cd-orbit 6s linear infinite }
        .cd-slow { transform-origin: 50px 50px; animation: cd-spin-slow 40s linear infinite }
        .cd-breathe { transform-origin: 50px 50px; animation: cd-breathe 2.6s ease-in-out infinite }
        .cd-burst { transform-origin: 50px 50px; animation: cd-burst 2.4s ease-out 1.9s infinite }
        .cd-dial:hover .cd-orbit { animation-duration: 2.2s }
        .cd-dial:active { transform: scale(.97) }
        @media (prefers-reduced-motion: reduce) { .cd-dial *, .cd-dial { animation: none !important; transition: none !important } }
      `}</style>

      <svg viewBox="0 0 100 100" width={size} height={size} className="overflow-visible">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fcd116" />
            <stop offset="0.55" stopColor={full ? '#a3e635' : '#ffd840'} />
            <stop offset="1" stopColor="#34d399" />
          </linearGradient>
          <radialGradient id={`h${id}`}>
            <stop offset="0" stopColor={full ? 'rgba(52,211,153,0.45)' : 'rgba(252,209,22,0.28)'} />
            <stop offset="1" stopColor="rgba(252,209,22,0)" />
          </radialGradient>
        </defs>

        {/* a soft light behind the gauge; it breathes while the council has not started */}
        <circle cx="50" cy="50" r="48" fill={`url(#h${id})`} className={empty ? 'cd-breathe' : undefined} opacity={empty ? undefined : 0.9} />

        {/* the scale of ticks: they light up one by one up to the percent */}
        <g className="cd-slow" opacity="0.95">
          {Array.from({ length: TICKS }, (_, i) => {
            const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2
            const on = i < lit
            return (
              <line key={i} x1={50 + Math.cos(a) * 44.5} y1={50 + Math.sin(a) * 44.5} x2={50 + Math.cos(a) * 48} y2={50 + Math.sin(a) * 48}
                stroke={on ? (full ? '#6ee7b7' : '#fcd116') : 'rgba(255,255,255,0.22)'} strokeWidth={on ? 1.6 : 1} strokeLinecap="round"
                style={{ transition: `stroke .4s ease ${on ? 0.9 + i * 0.03 : 0}s` }} />
            )
          })}
        </g>

        {/* the track, and the glowing arc that sweeps up to the percent */}
        <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" />
        <circle cx="50" cy="50" r={R} fill="none" stroke={`url(#g${id})`} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C - (C * drawn) / 100} transform="rotate(-90 50 50)"
          style={{ transition: 'stroke-dashoffset 1.9s cubic-bezier(.22,.8,.2,1)', filter: 'drop-shadow(0 0 4px rgba(252,209,22,0.75))' }} />

        {/* a spark that never stops orbiting the ring */}
        <g className="cd-orbit">
          <circle cx="50" cy={50 - R} r="2.4" fill="#fff" style={{ filter: 'drop-shadow(0 0 3px #fff) drop-shadow(0 0 6px #fcd116)' }} />
        </g>

        {/* at 100% a ring of light bursts out from the gauge */}
        {full && <circle cx="50" cy="50" r={R} fill="none" stroke="#6ee7b7" strokeWidth="1.5" className="cd-burst" />}
      </svg>

      <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-white">
        <span className="font-display font-extrabold leading-none tabular-nums drop-shadow-[0_1px_3px_rgba(0,17,64,0.6)]" style={{ fontSize: size * (pct >= 100 ? 0.215 : 0.27) }}   /* three digits are a little smaller so they stay inside the ring */>{number}%</span>
        <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-primary-100">{full ? 'complete' : empty ? 'start here' : 'complete'}</span>
      </span>
    </button>
  )
}
