import { useEffect, useRef, useState } from 'react'
import { cn } from '@/utils'

// One wave: 4 crests in 1200 units, so moving it by half its width (600) repeats it without a seam
const CREST = 'M0 30 Q75 0 150 30 T300 30 T450 30 T600 30 T750 30 T900 30 T1050 30 T1200 30'
const WAVE = `${CREST} V80 H0Z`

// the bubbles: where (% from the left), how big (px), how long a rise takes (s) and when it starts (s)
const BUBBLES: [number, number, number, number][] = [[14, 5, 4.2, 0], [34, 3, 3.4, 1.1], [52, 6, 5, 2.2], [70, 4, 3.8, 0.6], [86, 3, 4.6, 1.8], [24, 4, 4.9, 3]]
// the sparkles of a full glass: x%, y%, size, delay
const SPARKS: [number, number, number, number][] = [[18, 26, 6, 0], [78, 20, 5, 0.7], [62, 62, 4, 1.4], [30, 70, 5, 2.1], [90, 55, 4, 0.35]]

function useCountUp(target: number, ms = 1800) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / ms)
      setV(Math.round(target * (1 - Math.pow(1 - t, 3))))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

/**
 * The Profile number of the dashboard as a glass of water. The water rises to the percent of the profile and keeps rolling
 * in waves, with a line of foam, bubbles and the shine of the glass. It follows the mouse (the surface tilts and sloshes),
 * and a click makes a ripple. At 100% the glass is full, green, glowing and sparkling. Honors "reduce motion" (still water).
 */
export default function WaveTile({ value, label, className }: { value: number; label: string; className?: string }) {
  const [level, setLevel] = useState(0)
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([])
  const box = useRef<HTMLDivElement>(null)
  const shown = useCountUp(value)
  const full = value >= 100

  useEffect(() => {
    // two frames after the first paint, so the water is seen rising from empty
    let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setLevel(value)) })
    return () => cancelAnimationFrame(a)
  }, [value])

  // 0% shows no water; 100% lifts the crests above the top edge so the glass is full
  const top = full ? -26 : 100 - level * 0.9
  const water = full ? ['rgba(52,211,153,0.58)', 'rgba(16,185,129,0.62)'] : ['rgba(56,189,248,0.4)', 'rgba(14,165,233,0.48)']

  // the surface leans toward the pointer, like water in a glass that is moved
  const lean = (e: React.PointerEvent) => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    el.style.setProperty('--tilt', `${(-x * 14).toFixed(1)}deg`)
    el.style.setProperty('--speed', '0.55')
  }
  const settle = () => {
    box.current?.style.setProperty('--tilt', '0deg')
    box.current?.style.setProperty('--speed', '1')
  }
  const splash = (e: React.PointerEvent) => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const id = Date.now() + Math.random()
    setRipples(list => [...list.slice(-3), { id, x: e.clientX - r.left, y: e.clientY - r.top }])
    setTimeout(() => setRipples(list => list.filter(p => p.id !== id)), 900)
  }

  return (
    <div
      ref={box}
      onPointerMove={lean}
      onPointerLeave={settle}
      onPointerDown={splash}
      className={cn('wt-tile relative cursor-pointer select-none overflow-hidden rounded-2xl border bg-white/10 backdrop-blur-sm', full ? 'wt-full border-emerald-300/50' : 'border-white/15', className)}
      style={{ ['--tilt' as string]: '0deg', ['--speed' as string]: '1' }}
      role="img"
      aria-label={`${label} ${value}%`}
    >
      <style>{`
        @keyframes wt-roll-a { from { transform: translateX(0) } to { transform: translateX(-50%) } }
        @keyframes wt-roll-b { from { transform: translateX(-50%) } to { transform: translateX(0) } }
        @keyframes wt-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(3px) } }
        @keyframes wt-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(52,211,153,0) } 50% { box-shadow: 0 0 24px 3px rgba(52,211,153,.55) } }
        @keyframes wt-shine { 0% { transform: translateX(-140%) skewX(-20deg) } 60%,100% { transform: translateX(340%) skewX(-20deg) } }
        @keyframes wt-rise { 0% { transform: translateY(0) scale(.6); opacity: 0 } 15% { opacity: .9 } 100% { transform: translateY(-62px) scale(1.1); opacity: 0 } }
        @keyframes wt-twinkle { 0%,100% { transform: scale(0) rotate(0); opacity: 0 } 50% { transform: scale(1) rotate(45deg); opacity: 1 } }
        @keyframes wt-ripple { from { transform: translate(-50%,-50%) scale(0); opacity: .9 } to { transform: translate(-50%,-50%) scale(1); opacity: 0 } }
        .wt-full { animation: wt-glow 2.6s ease-in-out 1.8s infinite }
        .wt-roll-a { animation: wt-roll-a calc(3.6s * var(--speed)) linear infinite }
        .wt-roll-b { animation: wt-roll-b calc(5.5s * var(--speed)) linear infinite }
        .wt-lean { transform: rotate(var(--tilt)); transform-origin: 50% 0; transition: transform .6s cubic-bezier(.3,1.6,.5,1) }
        @media (prefers-reduced-motion: reduce) { .wt-tile, .wt-tile * { animation: none !important; transition: none !important } }
      `}</style>

      {/* the water: it rises, leans with the pointer, and two layers of waves roll in opposite directions */}
      <div aria-hidden className="absolute inset-0 transition-transform duration-[1800ms] ease-out" style={{ transform: `translateY(${top}%)` }}>
        <div className="wt-lean absolute inset-x-[-20%] top-0" style={{ animation: 'wt-bob 3.4s ease-in-out infinite' }}>
          <svg viewBox="0 0 1200 80" preserveAspectRatio="none" className="wt-roll-b absolute left-0 top-[-12px] h-[34px] w-[200%]" style={{ fill: water[0] }}>
            <path d={WAVE} />
          </svg>
          <svg viewBox="0 0 1200 80" preserveAspectRatio="none" className="wt-roll-a absolute left-0 top-[-8px] h-[34px] w-[200%]" style={{ fill: water[1] }}>
            <path d={WAVE} />
            {/* the line of foam along the crests */}
            <path d={CREST} fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="absolute inset-x-0 top-[18px] h-[400px]" style={{ background: water[1] }} />
        </div>
      </div>

      {/* bubbles that rise through the water (only when there is water to rise in) */}
      {level > 8 && !full && BUBBLES.map(([x, size, dur, delay], i) => (
        <span key={i} aria-hidden className="pointer-events-none absolute bottom-1 rounded-full border border-white/70 bg-white/25"
          style={{ left: `${x}%`, width: size, height: size, animation: `wt-rise ${dur}s ease-in ${delay}s infinite` }} />
      ))}

      {full && (
        <>
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
            style={{ animation: 'wt-shine 3.8s ease-in-out 1.8s infinite' }} />
          {SPARKS.map(([x, y, s, d], i) => (
            <span key={i} aria-hidden className="pointer-events-none absolute bg-white"
              style={{ left: `${x}%`, top: `${y}%`, width: s, height: s, clipPath: 'polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%)', animation: `wt-twinkle 2.4s ease-in-out ${1.8 + d}s infinite` }} />
          ))}
        </>
      )}

      {/* the shine of the glass: a soft light at the top and a thin glint on the left edge */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 rounded-t-2xl bg-gradient-to-b from-white/20 to-transparent" />
      <span aria-hidden className="pointer-events-none absolute bottom-3 left-1.5 top-3 w-[3px] rounded-full bg-gradient-to-b from-white/60 via-white/10 to-transparent" />

      {ripples.map(r => (
        <span key={r.id} aria-hidden className="pointer-events-none absolute h-24 w-24 rounded-full border-2 border-white/70"
          style={{ left: r.x, top: r.y, animation: 'wt-ripple .85s ease-out forwards' }} />
      ))}

      <div className="relative px-3 py-3 sm:px-4">
        <p className="font-display text-2xl font-extrabold leading-none tabular-nums drop-shadow-[0_1px_2px_rgba(0,17,64,0.55)]">{shown}%</p>
        <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/90 drop-shadow-[0_1px_2px_rgba(0,17,64,0.55)]">{label}</p>
      </div>
    </div>
  )
}
