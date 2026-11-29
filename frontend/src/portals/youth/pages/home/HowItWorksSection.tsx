import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, Sparkles, UserPlus } from 'lucide-react'

const STEPS = [
  { icon: UserPlus, title: 'Create your account', text: 'Sign up with your email. It takes about a minute.' },
  { icon: BadgeCheck, title: 'Verify your ID', text: 'Upload a valid ID so LYDO can confirm you are a Lucena youth.' },
  { icon: Sparkles, title: 'Join and apply', text: 'Register for events, apply to opportunities, learn and take part.' },
]

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <header className="mb-10">
        <p className="eyebrow mb-3">How it works</p>
        <h2 className="max-w-2xl font-display text-3xl font-extrabold tracking-tighter2 text-ink-900 sm:text-4xl">
          Three steps to get started.
        </h2>
      </header>
      <ol className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative rounded-2xl border border-ink-100 bg-white p-6 shadow-sm">
            <span className="absolute right-5 top-4 font-display text-5xl font-extrabold text-primary-100">{i + 1}</span>
            <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-700 ring-1 ring-primary-100">
              <s.icon size={22} />
            </span>
            <h3 className="font-display text-lg font-bold text-ink-900">{s.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{s.text}</p>
          </li>
        ))}
      </ol>
      <div className="mt-8">
        <Link to="/register" className="btn-primary inline-flex items-center gap-2">
          Create your account <ArrowRight size={16} />
        </Link>
      </div>
    </section>
  )
}
