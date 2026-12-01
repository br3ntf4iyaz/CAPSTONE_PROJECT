import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A grid whose tiles swap places every few seconds, like a deck being shuffled: every tile slides smoothly to its new spot.
 * It stands still while the pointer is over it, while a tile has the keyboard focus, for a few seconds after a tap (a touch screen has
 * no hover), while the page is not visible, and for people who asked for reduced motion.
 */
export function ShuffleGrid({
  items, className, intervalMs = 3400, slideMs = 900,
}: {
  items: { key: string; node: ReactNode }[]
  className?: string
  intervalMs?: number
  slideMs?: number
}) {
  const [order, setOrder] = useState(() => items.map(i => i.key))
  const boxRef = useRef<HTMLDivElement>(null)
  const tiles = useRef(new Map<string, HTMLDivElement>())
  const before = useRef(new Map<string, DOMRect>())
  const hovering = useRef(false)
  const focused = useRef(false)
  const pausedUntil = useRef(0)
  const inView = useRef(true)

  // only shuffle while the grid is on screen
  useEffect(() => {
    const el = boxRef.current
    if (!el || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => { inView.current = e.isIntersecting }, { threshold: 0.2 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const tick = () => {
      if (hovering.current || focused.current || Date.now() < pausedUntil.current || document.hidden || !inView.current) return
      before.current = new Map([...tiles.current].map(([k, el]) => [k, el.getBoundingClientRect()]))
      setOrder(cur => {
        const next = [...cur]
        for (let tries = 0; tries < 5; tries++) {
          for (let i = next.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [next[i], next[j]] = [next[j], next[i]]
          }
          if (next.some((k, i) => k !== cur[i])) break
        }
        return next
      })
    }
    const id = window.setInterval(tick, intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])

  // after the new order is drawn, slide every tile from where it was to where it is now
  useLayoutEffect(() => {
    if (before.current.size === 0) return
    tiles.current.forEach((el, key) => {
      const old = before.current.get(key)
      if (!old) return
      const now = el.getBoundingClientRect()
      const dx = old.left - now.left
      const dy = old.top - now.top
      if (!dx && !dy) return
      el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: slideMs, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)' },
      )
    })
    before.current = new Map()
  }, [order, slideMs])

  const byKey = new Map(items.map(i => [i.key, i.node]))
  return (
    <div
      ref={boxRef}
      className={className}
      onPointerEnter={e => { if (e.pointerType === 'mouse') hovering.current = true }}
      onPointerLeave={() => { hovering.current = false }}
      onPointerDown={() => { pausedUntil.current = Date.now() + 8000 }}
      onFocusCapture={() => { focused.current = true }}
      onBlurCapture={() => { focused.current = false }}
    >
      {order.map(key => (
        <div key={key} ref={el => { if (el) tiles.current.set(key, el); else tiles.current.delete(key) }} className="will-change-transform">
          {byKey.get(key)}
        </div>
      ))}
    </div>
  )
}
