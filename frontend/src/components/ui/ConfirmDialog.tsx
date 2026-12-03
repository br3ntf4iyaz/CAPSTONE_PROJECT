import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Send, Trash2 } from 'lucide-react'
import { cn } from '@/utils'

/**
 * One confirmation dialog for the whole admin portal.
 *
 *   if (await confirmDeletion({ what: 'event', name: e.title })) deleteEvent.mutate(e.id)
 *
 * <ConfirmDialogHost /> is mounted once (in the admin layout) and shows the dialog.
 * With `onConfirm`, the dialog runs the action itself: the buttons wait (so it cannot be sent twice), it closes when the
 * action worked, and it stays open with the reason when it did not.
 * If the host is not mounted, the browser's own confirm box is used, so a delete is never silent.
 */

export interface ConfirmOptions {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  icon?: 'trash' | 'warning' | 'send'
  onConfirm?: () => Promise<unknown>
  busyLabel?: string
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void }

let show: ((p: Pending) => void) | null = null

const CLOSE_MS = 150   // matches the closing animation in index.css

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm([opts.title, opts.description].filter(Boolean).join('\n\n')))
  return new Promise(resolve => show!({ ...opts, resolve }))
}

/** "Are you sure you want to delete this event?" with the standard permanent-removal warning. */
export function confirmDeletion(o: { what: string; name?: string; note?: string; verb?: string; confirmLabel?: string }): Promise<boolean> {
  const verb = o.verb ?? 'delete'
  const label = o.confirmLabel ?? `${verb.charAt(0).toUpperCase()}${verb.slice(1)} ${o.what.charAt(0).toUpperCase()}${o.what.slice(1)}`
  const target = o.name ? `"${o.name}"` : `This ${o.what}`
  return confirmDialog({
    title: `Are you sure you want to ${verb} this ${o.what}?`,
    description: `${target} will be permanently removed. This action cannot be undone.${o.note ? ` ${o.note}` : ''}`,
    confirmLabel: label,
    tone: 'danger',
    icon: 'trash',
  })
}

export function ConfirmDialogHost() {
  const [current, setCurrent] = useState<Pending | null>(null)
  const [closing, setClosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const timer = useRef<number>()

  useEffect(() => {
    show = (p: Pending) => {
      window.clearTimeout(timer.current)
      setClosing(false); setBusy(false); setError('')
      setCurrent(prev => { prev?.resolve(false); return p })
    }
    return () => { show = null; window.clearTimeout(timer.current) }
  }, [])

  // The answer is given at once; the box stays a moment longer so it can fade out.
  const close = (ok: boolean) => {
    if (!current || closing || busy) return
    current.resolve(ok)
    setClosing(true)
    timer.current = window.setTimeout(() => { setCurrent(null); setClosing(false) }, CLOSE_MS)
  }

  const confirm = async () => {
    if (!current?.onConfirm) return close(true)
    if (busy || closing) return
    setBusy(true); setError('')
    try {
      await current.onConfirm()
    } catch (e: any) {
      const detail = e?.response?.data?.detail
      setError(typeof detail === 'string' ? detail : 'That did not work. Check your connection and try again.')
      setBusy(false)
      return
    }
    current.resolve(true)
    setBusy(false); setClosing(true)
    timer.current = window.setTimeout(() => { setCurrent(null); setClosing(false) }, CLOSE_MS)
  }

  useEffect(() => {
    if (!current) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!current) return null
  const danger = (current.tone ?? 'danger') === 'danger'

  return (
    <div data-confirm className={cn('confirm-overlay fixed inset-0 z-[70] flex items-center justify-center bg-black/50 px-4', closing && 'is-closing')} onClick={() => close(false)}>
      <div
        key={current.title}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-desc"
        className="confirm-panel max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className={cn('mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full', danger ? 'bg-red-100 text-red-600' : 'bg-primary-100 text-primary-700')}>
          {current.icon === 'trash' ? <Trash2 size={22} /> : current.icon === 'send' ? <Send size={22} /> : <AlertTriangle size={22} />}
        </div>
        <h2 id="confirm-title" className="text-center text-base font-bold text-gray-900">{current.title}</h2>
        {current.description && <p id="confirm-desc" className="mt-2 break-words text-center text-sm text-gray-500">{current.description}</p>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-center text-sm font-medium text-red-700">{error}</p>}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
          <button type="button" autoFocus onClick={() => close(false)} disabled={busy} className="btn-secondary disabled:opacity-60 sm:min-w-[110px]">
            {current.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            className={cn(
              'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60 sm:min-w-[110px]',
              danger ? 'bg-red-600 hover:bg-red-700 focus-visible:ring-red-500' : 'bg-primary-600 hover:bg-primary-700 focus-visible:ring-primary-500',
            )}
          >
            {busy ? current.busyLabel ?? 'Deleting…' : current.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}
