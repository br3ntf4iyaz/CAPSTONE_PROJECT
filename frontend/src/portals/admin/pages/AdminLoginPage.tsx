import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Mail, KeyRound, ShieldCheck, ClipboardCheck, Users, CalendarDays, AlertTriangle } from 'lucide-react'
import toast from 'react-hot-toast'
import { authApi } from '@/api/auth'
import { authStore } from '@/store/authStore'
import { loginErrorMessage } from '@/hooks/useAuth'
import { cn } from '@/utils'
import { Spinner } from '@/components/ui/Spinner'
import { LydoLogo } from '@/components/ui/LydoLogo'

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email or username'),
  password: z.string().min(1, 'Password is required'),
})
type FormData = z.infer<typeof schema>

const ADMIN_ROLES = ['lgu_admin', 'super_admin']

export default function AdminLoginPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [showPw, setShowPw] = useState(false)
  const [capsOn, setCapsOn] = useState(false)
  const [searchParams] = useSearchParams()
  const rawNext = searchParams.get('next')
  // Only allow safe relative paths — reject external URLs and protocol-relative URLs
  const redirectTo = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : null

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  const login = useMutation({
    mutationFn: async ({ email, password }: FormData) => {
      const tokenRes = await authApi.login(email, password)
      const { access, refresh } = tokenRes.data as any
      authStore.storeTokens(access, refresh)
      const meRes = await authApi.me()
      return { user: meRes.data, access, refresh }
    },
    onSuccess: ({ user, access, refresh }) => {
      if (!ADMIN_ROLES.includes(user.role)) {
        authStore.logout()
        toast.error('Access denied. This portal is for LGU admin personnel only.')
        return
      }
      authStore.setAuth(user, access, refresh)
      qc.setQueryData(['me'], user)
      toast.success(`Welcome, ${user.first_name}!`)
      navigate(redirectTo ?? '/admin')
    },
    onError: (err: any) => {
      authStore.logout()
      toast.error(loginErrorMessage(err))
    },
  })

  const inputBase = 'w-full rounded-xl border bg-white py-3 pl-11 pr-3 text-sm text-ink-900 placeholder-ink-400 transition-colors focus:border-primary-500 focus:outline-none focus:ring-4 focus:ring-primary-500/15'

  return (
    <div className="grid min-h-screen bg-paper-50 lg:grid-cols-[1.05fr_1fr]">
      {/* Left: the brand panel (wide screens only) */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-primary-700 via-primary-800 to-primary-900 text-white lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 -right-20 h-96 w-96 rounded-full bg-accent-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -top-24 -left-16 h-72 w-72 rounded-full bg-sky-400/15 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <LydoLogo size={48} className="rounded-xl shadow-lg" />
          <div className="leading-tight">
            <p className="font-display text-lg font-extrabold">LYDO</p>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary-100">Local Youth Development Office</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <p className="eyebrow-on-dark mb-4">LGU Admin Portal</p>
          <h1 className="font-display text-5xl font-extrabold leading-[1.05] tracking-tighter2 xl:text-6xl">
            Run youth services for <span className="text-accent-300">all of Lucena</span>, in one place.
          </h1>
          <ul className="mt-10 space-y-4">
            {[
              { icon: ClipboardCheck, text: 'Review IDs, applications and submissions' },
              { icon: CalendarDays, text: 'Manage events, programs and opportunities' },
              { icon: Users, text: 'Work with SK councils and youth organizations' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-primary-50">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-accent-300 ring-1 ring-white/20"><Icon size={18} /></span>
                <span className="text-base">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-primary-200">Local Youth Development Office Platform &mdash; Admin System</p>
      </aside>

      {/* Right: the sign-in form */}
      <main className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center lg:text-left">
            <div className="mb-5 flex justify-center lg:hidden">
              <LydoLogo size={72} className="rounded-2xl shadow-lg ring-1 ring-ink-100" />
            </div>
            <p className="eyebrow mb-2">Authorized personnel only</p>
            <h2 className="font-display text-3xl font-extrabold tracking-tighter2 text-ink-900 sm:text-4xl">LGU Admin Portal</h2>
            <p className="mt-2 text-sm text-ink-600">Sign in with your LGU account to continue.</p>
          </div>

          <div className="overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-xl shadow-primary-900/10">
            <div className="h-1.5 bg-gradient-to-r from-primary-700 via-primary-500 to-accent-400" />
            <form onSubmit={handleSubmit(data => login.mutate(data))} className="space-y-5 p-7 sm:p-8">
              <div>
                <label htmlFor="admin-email" className="mb-1.5 block text-sm font-semibold text-ink-800">Email or username</label>
                <div className="relative">
                  <Mail size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input
                    id="admin-email"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    {...register('email')}
                    className={cn(inputBase, errors.email ? 'border-red-400' : 'border-ink-200')}
                    placeholder="Email or username"
                  />
                </div>
                {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
              </div>

              <div>
                <label htmlFor="admin-password" className="mb-1.5 block text-sm font-semibold text-ink-800">Password</label>
                <div className="relative">
                  <KeyRound size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input
                    id="admin-password"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    {...register('password')}
                    onKeyUp={e => setCapsOn(e.getModifierState('CapsLock'))}
                    onBlur={() => setCapsOn(false)}
                    className={cn(inputBase, 'pr-11', errors.password ? 'border-red-400' : 'border-ink-200')}
                    placeholder="Your password"
                  />
                  <button
                    type="button"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-400 hover:text-ink-700"
                  >
                    {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {capsOn && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-700"><AlertTriangle size={13} /> Caps Lock is on</p>
                )}
                {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
              </div>

              <button
                type="submit"
                disabled={login.isPending}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-400 px-4 py-3 text-base font-extrabold text-primary-900 shadow-lg shadow-accent-400/30 transition-all hover:bg-accent-300 hover:shadow-accent-400/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {login.isPending ? (
                  <>
                    <Spinner className="h-4 w-4 border-primary-900 border-t-transparent" />
                    Signing in…
                  </>
                ) : (
                  'Sign In'
                )}
              </button>
            </form>

            <div className="flex items-center gap-2.5 border-t border-ink-100 bg-paper-50 px-7 py-3.5 text-xs text-ink-600 sm:px-8">
              <ShieldCheck size={16} className="shrink-0 text-emerald-600" />
              <span>Secure sign-in. All access is logged.</span>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-ink-500 lg:hidden">Local Youth Development Office Platform &mdash; Admin System</p>
        </div>
      </main>
    </div>
  )
}
