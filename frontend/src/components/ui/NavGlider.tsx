import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'

interface Box { x: number; y: number; w: number; h: number }

const ACTIVE = '.lyd-tab[aria-current="page"], .lyd-tab.is-active'

/**
 * The two pills that move behind the tabs of the header: a gold one that rests on the page you are on and glides to the next one you
 * open, and a soft one that follows the pointer. Put it as the first child of a positioned container that holds `.lyd-tab` elements.
 * It only measures and draws; the tabs stay ordinary links.
 */
export default function NavGlider() {
  const self = useRef<HTMLSpanElement>(null)
  const [active, setActive] = useState<Box | null>(null)
  const [hover, setHover] = useState<Box | null>(null)
  const [ready, setReady] = useState(false)   // no sliding in from the corner on the first paint

  useEffect(() => {
    const box = self.current?.parentElement
    if (!box) return
    let raf = 0
    const measure = (el: Element | null | undefined): Box | null => {
      if (!el) return null
      const r = el.getBoundingClientRect(), c = box.getBoundingClientRect()
      let left = r.left, right = r.right
      // a bar that scrolls sideways (narrow window): the pill is cut where the tab is cut, never drawn outside the bar
      const bar = el.closest('nav')
      if (bar && bar.scrollWidth > bar.clientWidth + 1) {
        const b = bar.getBoundingClientRect()
        left = Math.max(left, b.left); right = Math.min(right, b.right)
      }
      return r.width && right > left ? { x: left - c.left, y: r.top - c.top, w: right - left, h: r.height } : null
    }
    const same = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.h - b.h) < 0.5)
    const update = () => {
      raf = 0
      const found = Array.from(box.querySelectorAll(ACTIVE)).find(el => el.getBoundingClientRect().width > 0)
      const next = measure(found)
      setActive(prev => (same(prev, next) ? prev : next))
    }
    const later = () => { if (!raf) raf = requestAnimationFrame(update) }
    const over = (e: Event) => {
      const tab = (e.target as HTMLElement).closest?.('.lyd-tab')
      setHover(tab && box.contains(tab) ? measure(tab) : null)
    }
    const out = () => setHover(null)

    update()
    const settle = window.setTimeout(() => { update(); setReady(true) }, 120)
    document.fonts?.ready.then(later)
    const sizes = new ResizeObserver(later)
    sizes.observe(box)
    const changes = new MutationObserver(later)
    changes.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-current'] })
    box.addEventListener('mouseover', over)
    box.addEventListener('mouseleave', out)
    box.addEventListener('scroll', later, true)
    window.addEventListener('resize', later)
    return () => {
      window.clearTimeout(settle); cancelAnimationFrame(raf); sizes.disconnect(); changes.disconnect()
      box.removeEventListener('mouseover', over); box.removeEventListener('mouseleave', out); box.removeEventListener('scroll', later, true)
      window.removeEventListener('resize', later)
    }
  }, [])

  const style = (b: Box) => ({ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h })
  return (
    <span ref={self} aria-hidden className={ready ? 'lyd-glider is-ready' : 'lyd-glider'}>
      <span className="lyd-pill lyd-pill-hover" style={hover ? { ...style(hover), opacity: 1 } : { opacity: 0, ...(active ? style(active) : {}) }} />
      {active && <span className="lyd-pill lyd-pill-active" style={style(active)} />}
    </span>
  )
}

/** A soft light under the pointer: put on the header bar as onMouseMove (the CSS reads --mx and --my). */
export function spotlight(e: ReactMouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}

/** True once the page has been scrolled a little: the header then pulls itself in. */
export function useScrolled(after = 12) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    // two different thresholds, so the shrinking of the header can never make it flicker back and forth
    const check = () => setScrolled(was => (was ? window.scrollY > 2 : window.scrollY > after))
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [after])
  return scrolled
}

