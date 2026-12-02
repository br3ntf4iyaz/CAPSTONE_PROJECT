import { authStore } from '@/store/authStore'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

/**
 * Looking around LYDOP is free; doing something (react, comment, share, join, register, apply, answer) needs an account.
 * Returns true when the person is signed in. Otherwise it asks them to sign in, and brings them back to the same page afterwards.
 *
 *   if (!requireSignIn('comment on posts')) return
 */
export function requireSignIn(what: string, next = window.location.pathname + window.location.search): boolean {
  if (authStore.isAuthenticated) return true
  void confirmDialog({
    title: 'Sign in to continue',
    description: `You need an account to ${what}. After signing in you come back to this page.`,
    confirmLabel: 'Sign in',
    cancelLabel: 'Not now',
    tone: 'primary',
    icon: 'warning',
  }).then(ok => { if (ok) window.location.assign(`/login?next=${encodeURIComponent(next)}`) })
  return false
}
