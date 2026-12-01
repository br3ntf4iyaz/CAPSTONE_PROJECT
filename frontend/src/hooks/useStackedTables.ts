import { useEffect } from 'react'

/**
 * On a phone a table with many columns cannot be read by scrolling sideways, so each row becomes a small card
 * (the style is in index.css, under "tables on a phone"). This only gives every cell the name of its column
 * (data-label), and marks the table (data-stack). A table that must stay a grid can opt out with class "no-stack".
 * Desktop and tablet keep the normal table.
 */
export function useStackedTables() {
  useEffect(() => {
    let raf = 0
    const run = () => {
      raf = 0
      document.querySelectorAll<HTMLTableElement>('main table, .admin-main table').forEach(tbl => {
        if (tbl.classList.contains('no-stack')) return
        const heads: string[] = []
        tbl.querySelectorAll('thead tr:last-child th').forEach(th => {
          const span = (th as HTMLTableCellElement).colSpan || 1
          const text = (th.textContent || '').replace(/\s+/g, ' ').trim()
          for (let i = 0; i < span; i++) heads.push(text)
        })
        if (heads.length === 0) return
        tbl.querySelectorAll('tbody tr').forEach(tr => {
          let col = 0
          Array.from(tr.children).forEach(cell => {
            const c = cell as HTMLTableCellElement
            if (c.tagName === 'TD') {
              const label = heads[col] ?? ''
              if (label && c.getAttribute('data-label') !== label) c.setAttribute('data-label', label)
            }
            col += c.colSpan || 1
          })
        })
        if (!tbl.hasAttribute('data-stack')) tbl.setAttribute('data-stack', '')
      })
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(run) }
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true })
    schedule()
    return () => { observer.disconnect(); if (raf) cancelAnimationFrame(raf) }
  }, [])
}
