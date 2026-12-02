import { useEffect, useRef } from 'react'

/**
 * A pop-up menu is placed on the screen next to the button that opened it. When the page (or the list it is in) scrolls, or the window
 * changes size, the button moves but the menu would stay where it was, floating over something else. So the menu closes instead.
 */
export function useCloseOnScroll(open: boolean, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    const onMove = () => latest.current()
    // capture: lists that scroll inside the page (a comment list, a notification panel) count too
    window.addEventListener('scroll', onMove, { capture: true, passive: true })
    window.addEventListener('resize', onMove)
    return () => {
      window.removeEventListener('scroll', onMove, { capture: true })
      window.removeEventListener('resize', onMove)
    }
  }, [open])
}
