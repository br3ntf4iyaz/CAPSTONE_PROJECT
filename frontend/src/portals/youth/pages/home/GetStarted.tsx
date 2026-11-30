import { Link } from 'react-router-dom'
import { ArrowRight, Check, ShieldCheck, UserRound, BookOpen, CalendarCheck, Building2, MapPin } from 'lucide-react'
import { cn } from '@/utils'

export interface GetStartedInput {
  verificationKnown: boolean
  isVerified: boolean
  completeness: number | null
  missingFields: string[]
  hasCourse: boolean
  hasEvent: boolean
  youthType?: string
  org?: { name: string; status: string } | null   // youth organization leaders: the registration of their organization
}

interface Step { key: string; icon: React.ElementType; title: string; text: string; cta: string; to: string; done: boolean; doing?: boolean }

/** The few things a new member does first, in one card (instead of three banners). It goes away when all of them are done. */
function stepsFor(i: GetStartedInput): Step[] {
  const profileDone = (i.completeness ?? 0) >= 100
  const missing = i.missingFields.slice(0, 3).join(', ')
  const steps: Step[] = [
    {
      key: 'verify', icon: ShieldCheck, title: 'Verify your ID', done: i.isVerified,
      text: 'Needed to apply for jobs and scholarships and to register for events.', cta: 'Verify now', to: '/verify-identity',
    },
    {
      key: 'profile', icon: UserRound, title: 'Complete your profile', done: profileDone,
      text: i.completeness === null ? 'Tell LYDO about you.' : `${i.completeness}% done${missing ? `. Missing: ${missing}${i.missingFields.length > 3 ? '…' : ''}` : ''}`,
      cta: 'Update profile', to: '/profile',
    },
  ]

  if (i.youthType === 'sk') {
    const noBarangay = i.missingFields.some(m => /barangay/i.test(m))
    steps.push({
      key: 'barangay', icon: MapPin, title: 'Add your barangay', done: !noBarangay,
      text: 'Your barangay connects you to your SK council and its compliance.', cta: 'Add barangay', to: '/profile',
    })
  } else if (i.youthType === 'youth_org_leader') {
    const status = i.org?.status
    steps.push({
      key: 'org', icon: Building2, title: 'Register your organization', done: status === 'approved',
      doing: status === 'pending',
      text: !status ? 'Get recognized by LYDO to join the directory and apply for grants.'
        : status === 'pending' ? `${i.org?.name ?? 'Your organization'} is under review. We will tell you when it is approved.`
          : `${i.org?.name ?? 'Your organization'} is recognized.`,
      cta: status ? 'View' : 'Register', to: '/yorp-registration',
    })
  } else {
    steps.push({
      key: 'event', icon: CalendarCheck, title: 'Join your first event', done: i.hasEvent,
      text: 'See what is coming up in Lucena and register.', cta: 'See events', to: '/calendar',
    })
  }

  steps.push({
    key: 'course', icon: BookOpen, title: 'Start a course', done: i.hasCourse,
    text: 'Learn at your own pace and earn badges and certificates.', cta: 'Browse courses', to: '/lms',
  })
  return steps
}

export default function GetStarted(input: GetStartedInput) {
  // Nothing to show until we know about the ID (so the card does not flash and change)
  if (!input.verificationKnown) return null
  const steps = stepsFor(input)
  const doneCount = steps.filter(s => s.done).length
  if (doneCount === steps.length) return null
  const nextKey = steps.find(s => !s.done)?.key

  return (
    <section aria-labelledby="get-started-title" className="rounded-3xl border border-primary-100 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Your first steps</p>
          <h2 id="get-started-title" className="font-display text-xl font-extrabold tracking-tight text-ink-900">Get started</h2>
        </div>
        <div className="flex items-center gap-3" aria-label={`${doneCount} of ${steps.length} steps done`}>
          <div className="flex gap-1.5">
            {steps.map(s => (
              <span key={s.key} className={cn('h-2 w-8 rounded-full transition-colors sm:w-10', s.done ? 'bg-emerald-500' : s.doing ? 'bg-accent-400' : 'bg-primary-100')} />
            ))}
          </div>
          <span className="text-sm font-bold text-ink-700">{doneCount} of {steps.length}</span>
        </div>
      </div>

      <ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, idx) => {
          const next = s.key === nextKey
          return (
            <li key={s.key} className={cn(
              'relative flex flex-col rounded-2xl border p-4 transition-all',
              s.done ? 'border-emerald-100 bg-emerald-50/50' : next ? 'border-primary-300 bg-primary-50/60 shadow-sm ring-1 ring-primary-200' : 'border-ink-100 bg-paper-50',
            )}>
              <div className="flex items-center gap-3">
                <span className={cn(
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                  s.done ? 'bg-emerald-500 text-white' : next ? 'bg-primary-600 text-white' : 'bg-white text-primary-600 ring-1 ring-ink-200',
                )}>
                  {s.done ? <Check size={18} strokeWidth={3} /> : <s.icon size={18} />}
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Step {idx + 1}{next ? ' · next' : ''}</p>
                  <h3 className={cn('font-display text-base font-bold leading-tight', s.done ? 'text-emerald-800' : 'text-ink-900')}>{s.title}</h3>
                </div>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-ink-600">{s.done ? 'Done.' : s.text}</p>
              {!s.done && (
                <Link to={s.to} className={cn(
                  'group mt-auto inline-flex items-center gap-1 pt-3 text-sm font-bold',
                  next ? 'text-primary-700 hover:text-primary-800' : 'text-ink-500 hover:text-primary-700',
                )}>
                  {s.cta} <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
