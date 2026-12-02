import { useEffect, useRef, useState } from 'react'

interface Box { x: number; y: number; w: number; h: number }

// a tab marked data-quiet (Home on the landing page) shows where you are with an underline instead of the gold pill
const ACTIVE = '.lyd-tab[aria-current="page"]:not([data-quiet]), .lyd-tab.is-active:not([data-quiet])'

/**
 * The two pills that move behind the tabs of the header: a gold one that rests on the page you are on and glides to the next one you
 * open, and a soft one that follows the pointer. Put it as the first child of a positioned container that holds `.lyd-tab` elements.
 * It only measures and draws; the tabs stay ordinary links.
 */
export default function NavGlider() {
  const self = useRef<HTMLSpanElement>(null)
  const [active, setActive] = useState<Box | null>(null)
  // the pointer's pill remembers where it last was: `on` shows it, `glide` lets it slide there (only when it is already showing)
  const [hover, setHover] = useState<{ box: Box | null; on: boolean; glide: boolean }>({ box: null, on: false, glide: false })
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
      // off every tab (the space between two): it fades out where it is and never travels anywhere
      if (!tab || !box.contains(tab)) { out(); return }
      const next = measure(tab)
      if (next) setHover(was => (was.on && same(was.box, next) ? was : { box: next, on: true, glide: was.on }))
    }
    // leaving the bar only fades it out, in place
    const out = () => setHover(was => (was.on ? { ...was, on: false, glide: false } : was))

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
      <span className={hover.glide ? 'lyd-pill lyd-pill-hover is-gliding' : 'lyd-pill lyd-pill-hover'} style={hover.box ? { ...style(hover.box), opacity: hover.on ? 1 : 0 } : { opacity: 0 }} />
      {active && <span className="lyd-pill lyd-pill-active" style={style(active)} />}
    </span>
  )
}
