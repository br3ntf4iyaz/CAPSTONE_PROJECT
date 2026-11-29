import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/utils'

/** Counts from the last shown number up to `target` (no motion at all if the person asked for less motion). */
function useCountUp(target: number, ms = 1500) {
  const [value, setValue] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setValue(target); from.current = target; return }
    const start = performance.now()
    const begin = from.current
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      const v = Math.round(begin + (target - begin) * eased)
      setValue(v)
      from.current = v
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return value
}

// Sparks that fly out of the end of the bar when it is complete: [dx, dy] in px.
const SPARKS: [number, number][] = [[-14, -22], [4, -28], [18, -20], [26, -6], [-24, -8], [12, -34]]

/**
 * The profile completeness bar of My Space: it fills up from zero with a gradient and a light that runs through it,
 * the number counts up with it, and at 100% it glows, throws sparks and shows a Complete badge.
 */
export default function CompletenessMeter({ pct }: { pct: number }) {
  const [width, setWidth] = useState(0)
  const shown = useCountUp(pct)
  const done = pct >= 100

  useEffect(() => {
    // two frames later, so the browser has drawn the empty bar first and the fill is seen travelling
    let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setWidth(pct)) })
    return () => cancelAnimationFrame(a)
  }, [pct])

  return (
    <div className="mt-7">
      <style>{`
        @keyframes cm-sheen { 0% { transform: translateX(-120%) } 60%,100% { transform: translateX(320%) } }
        @keyframes cm-glow  { 0%,100% { box-shadow: 0 0 0 0 rgba(52,211,153,0) } 50% { box-shadow: 0 0 22px 2px rgba(52,211,153,.55) } }
        @keyframes cm-pop   { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.18) } 100% { transform: scale(1); opacity: 1 } }
        @keyframes cm-spark { 0% { transform: translate(0,0) scale(1); opacity: 0 } 15% { opacity: 1 } 100% { transform: translate(var(--dx), var(--dy)) scale(.2); opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .cm-anim { animation: none !important; transition: none !important } }
      `}</style>

      <div className="mb-2 flex items-center justify-between text-xs font-semibold text-primary-100">
        <span>Profile completeness</span>
        <span className="flex items-center gap-2">
          {done && (
            <span className="cm-anim inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-300/40"
              style={{ animation: 'cm-pop .5s cubic-bezier(.2,1.4,.4,1) 1.4s both' }}>
              <Check size={11} strokeWidth={3} /> Complete
            </span>
          )}
          <span className={cn('tabular-nums text-sm font-extrabold', done ? 'text-emerald-300' : 'text-accent-300')}>{shown}%</span>
        </span>
      </div>

      <div className="relative">
        <div
          className="cm-anim relative h-3 overflow-hidden rounded-full bg-white/15 ring-1 ring-white/10"
          style={done ? { animation: 'cm-glow 2.4s ease-in-out 1.5s infinite' } : undefined}
          role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Profile completeness"
        >
          <div
            className="relative h-full overflow-hidden rounded-full transition-[width] duration-[1500ms] ease-out"
            style={{
              width: `${width}%`,
              background: done
                ? 'linear-gradient(90deg,#fbbf24 0%,#a3e635 45%,#34d399 100%)'
                : 'linear-gradient(90deg,#f59e0b 0%,#fbbf24 100%)',
            }}
          >
            {/* a light that keeps running through the fill */}
            <span className="cm-anim absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent"
              style={{ animation: 'cm-sheen 2.6s ease-in-out 1.2s infinite' }} />
          </div>
        </div>

        {/* sparks from the end of the bar, once it is complete */}
        {done && (
          <span aria-hidden className="pointer-events-none absolute right-1 top-1/2">
            {SPARKS.map(([dx, dy], i) => (
              <span key={i} className="cm-anim absolute h-1.5 w-1.5 rounded-full bg-accent-300 shadow-[0_0_6px_2px_rgba(250,204,21,.7)]"
                style={{ ['--dx' as string]: `${dx}px`, ['--dy' as string]: `${dy}px`, animation: `cm-spark .9s ease-out ${1.45 + i * 0.05}s both` }} />
            ))}
          </span>
        )}
      </div>
    </div>
  )
}
