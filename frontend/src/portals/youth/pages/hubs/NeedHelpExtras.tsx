import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, Award, Briefcase, CalendarCheck, ChevronDown, Clock, Facebook, Mail, MapPin, Phone, QrCode, Search, ShieldCheck, Users,
} from 'lucide-react'
import apiClient from '@/api/client'
import { cn, toArray } from '@/utils'
import { OFFICE } from './officeInfo'

// ── How do I…? ─────────────────────────────────────────────────────────────────
interface Guide { title: string; icon: React.ElementType; tone: string; steps: string[]; to: string; cta: string }

const GUIDES: Guide[] = [
  {
    title: 'Verify my ID', icon: ShieldCheck, tone: 'bg-emerald-100 text-emerald-700', to: '/verify-identity', cta: 'Open Verify ID',
    steps: ['Choose the kind of ID you have.', 'Scan the front and the back with your camera.', 'Take a quick live selfie. You are told the result, and you can retake the selfie if needed.'],
  },
  {
    title: 'Register for an event', icon: CalendarCheck, tone: 'bg-sky-100 text-sky-700', to: '/calendar', cta: 'Open Events',
    steps: ['Open an event and press Register (your ID must be verified).', 'Some events need LYDO to approve you first. You are told when it is approved.', 'On the day, enter the check-in code to earn your credits.'],
  },
  {
    title: 'Apply for a scholarship or job', icon: Briefcase, tone: 'bg-amber-100 text-amber-700', to: '/opportunities', cta: 'Open Opportunities',
    steps: ['Pick a scholarship or job and read what it needs.', 'Press Apply and send your details.', 'Follow your application under My applications.'],
  },
  {
    title: 'Join or register an organization', icon: Users, tone: 'bg-violet-100 text-violet-700', to: '/organizations', cta: 'Open Organizations',
    steps: ['Find an organization and press Apply to join.', 'Or register your own and wait for LYDO to approve it.', 'You are told when a decision is made.'],
  },
  {
    title: 'Earn badges and certificates', icon: Award, tone: 'bg-rose-100 text-rose-700', to: '/badges', cta: 'See my badges',
    steps: ['Finish courses in Learn to get certificates and badges.', 'Check in to events and take part in surveys, polls and the community.', 'Each badge tells you how to earn it.'],
  },
  {
    title: 'Show that I am verified', icon: QrCode, tone: 'bg-teal-100 text-teal-700', to: '/verify-identity', cta: 'Open my card',
    steps: ['Open Verify ID and tap your card to flip it.', 'Show the QR to LYDO staff.', 'They scan it and see you are verified, with only your name and account type.'],
  },
]

function Guides() {
  return (
    <section>
      <h2 className="font-display text-2xl font-extrabold tracking-tighter2 text-ink-900">How do I…?</h2>
      <p className="mt-1 text-sm text-ink-600">Short steps for the things people ask about most.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {GUIDES.map(g => (
          <article key={g.title} className="flex flex-col rounded-2xl border border-ink-100 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg">
            <div className="flex items-center gap-3">
              <span className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', g.tone)}><g.icon size={20} /></span>
              <h3 className="font-display text-lg font-bold leading-tight text-ink-900">{g.title}</h3>
            </div>
            <ol className="mt-4 space-y-2 text-sm text-ink-700">
              {g.steps.map((s, i) => (
                <li key={s} className="flex gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-50 text-[11px] font-bold text-primary-700">{i + 1}</span>
                  <span className="leading-snug">{s}</span>
                </li>
              ))}
            </ol>
            <Link to={g.to} className="group mt-auto inline-flex items-center gap-1 pt-4 text-sm font-bold text-primary-700 hover:text-primary-800">
              {g.cta} <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
            </Link>
          </article>
        ))}
      </div>
    </section>
  )
}

// ── Frequently asked questions, with a search ──────────────────────────────────
interface Faq { id: number; question: string; answer: string; category: string }

function Faqs() {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const q = useQuery({ queryKey: ['faqs'], queryFn: () => apiClient.get('/support/faqs/').then(r => toArray<Faq>(r.data)) })

  const shown = useMemo(() => {
    const all = q.data ?? []
    const term = query.trim().toLowerCase()
    if (!term) return all.slice(0, 6)
    return all.filter(f => `${f.question} ${f.answer}`.toLowerCase().includes(term)).slice(0, 10)
  }, [q.data, query])

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-tighter2 text-ink-900">Quick answers</h2>
          <p className="mt-1 text-sm text-ink-600">Search the questions young people ask the most.</p>
        </div>
        <Link to="/help-center" className="group inline-flex items-center gap-1 text-sm font-bold text-primary-700 hover:text-primary-800">See all questions <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /></Link>
      </div>

      <div className="relative mt-4">
        <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          type="search"
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(null) }}
          placeholder="Search, for example: scholarship, ID, event"
          aria-label="Search the frequently asked questions"
          className="w-full rounded-2xl border border-ink-200 bg-white py-3 pl-11 pr-4 text-sm text-ink-900 placeholder-ink-400 shadow-sm transition-colors focus:border-primary-500 focus:outline-none focus:ring-4 focus:ring-primary-500/15"
        />
      </div>

      <div className="mt-4 space-y-2">
        {q.isLoading && <p className="text-sm text-ink-500">Loading…</p>}
        {!q.isLoading && shown.length === 0 && (
          <p className="rounded-xl border border-ink-100 bg-white p-4 text-sm text-ink-600">
            {query ? 'No question matches that. Try other words, or ask the AI Assistant or open a support ticket above.' : 'No questions have been added yet.'}
          </p>
        )}
        {shown.map(f => (
          <div key={f.id} className="rounded-xl border border-ink-100 bg-white shadow-sm">
            <button type="button" onClick={() => setOpen(open === f.id ? null : f.id)} aria-expanded={open === f.id} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
              <span className="break-words text-sm font-semibold text-ink-800">{f.question}</span>
              <ChevronDown size={16} className={cn('shrink-0 text-ink-400 transition-transform', open === f.id && 'rotate-180')} />
            </button>
            {open === f.id && <div className="break-words px-4 pb-4 text-sm leading-relaxed text-ink-600" dangerouslySetInnerHTML={{ __html: f.answer }} />}
          </div>
        ))}
      </div>
    </section>
  )
}

// ── Contact LYDO ───────────────────────────────────────────────────────────────
function Contact() {
  const rows: { icon: React.ElementType; label: string; value: string; href?: string }[] = [
    { icon: Mail, label: 'Email', value: OFFICE.email, href: `mailto:${OFFICE.email}` },
    ...(OFFICE.phone ? [{ icon: Phone, label: 'Telephone', value: OFFICE.phone, href: `tel:${OFFICE.phone.replace(/[^\d+]/g, '')}` }] : []),
    ...(OFFICE.address ? [{ icon: MapPin, label: 'Office', value: OFFICE.address, href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${OFFICE.address}, Lucena City`)}` }] : []),
    ...(OFFICE.hours ? [{ icon: Clock, label: 'Office hours', value: OFFICE.hours }] : []),
    ...(OFFICE.facebookUrl ? [{ icon: Facebook, label: 'Facebook', value: 'LYDO on Facebook', href: OFFICE.facebookUrl }] : []),
  ]
  return (
    <section className="overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-sm">
      <div className="grid md:grid-cols-[1fr_1.4fr]">
        <div className="relative overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 p-7 text-white">
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
          <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-accent-400/25 blur-2xl" />
          <p className="eyebrow-on-dark relative mb-3">Contact LYDO</p>
          <h2 className="relative font-display text-2xl font-extrabold leading-tight tracking-tighter2">Prefer to talk to a person?</h2>
          <p className="relative mt-2 text-sm leading-relaxed text-primary-100">{OFFICE.name}, {OFFICE.organization}. For sensitive concerns, partnerships and anything the Help Center cannot answer.</p>
        </div>
        <ul className="divide-y divide-ink-100 p-2">
          {rows.map(r => {
            const body = (
              <>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700"><r.icon size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-400">{r.label}</span>
                  <span className="block break-words text-sm font-semibold text-ink-900">{r.value}</span>
                </span>
              </>
            )
            return (
              <li key={r.label}>
                {r.href
                  ? <a href={r.href} target={r.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl px-4 py-3 transition-colors hover:bg-paper-50">{body}</a>
                  : <div className="flex items-center gap-3 px-4 py-3">{body}</div>}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

/** Below the three cards of Need Help: the guides, the quick answers and how to reach the office. */
export default function NeedHelpExtras() {
  return (
    <div className="space-y-12 pb-4">
      <Guides />
      <Faqs />
      <Contact />
    </div>
  )
}
