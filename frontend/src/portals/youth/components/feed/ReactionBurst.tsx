import { useEffect } from 'react'

/** The chosen emoji flies up from the buttons for a moment after somebody reacts. */
export default function ReactionBurst({ emoji, onDone }: { emoji: string; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 1600)
    return () => window.clearTimeout(t)
  }, [onDone])
  return (
    <span aria-hidden className="fs-burst">
      {Array.from({ length: 14 }, (_, i) => (
        <span key={i} style={{ left: `${4 + ((i * 23) % 30)}%`, fontSize: `${16 + ((i * 7) % 18)}px`, animationDelay: `${(i % 7) * 55}ms`, ['--drift' as string]: `${((i * 53) % 90) - 45}px`, ['--rise' as string]: `${90 + ((i * 31) % 110)}px` }}>{emoji}</span>
      ))}
    </span>
  )
}
