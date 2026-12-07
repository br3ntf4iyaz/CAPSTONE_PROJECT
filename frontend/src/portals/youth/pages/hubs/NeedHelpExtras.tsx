import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight, Award, Briefcase, CalendarCheck, Clock, Facebook, HeartPulse, Mail, MapPin, Phone, Search, Siren, Users,
} from 'lucide-react'
import { cn } from '@/utils'
import { OFFICE } from './officeInfo'
import { mapsUrl } from '@/components/ui/MapLink'

/*
 * Each thing is said in ONE place on the Need Help page:
 *  - how to verify the ID and how to show the QR are explained on the Verify ID page itself, so they are not repeated here;
 *  - the questions and answers live in the Help Center, so this page only has a search that opens them there;
 *  - the email of the office is in the Contact card only.
 */

// ── How do I…? ─────────────────────────────────────────────────────────────────
interface Guide { title: string; icon: React.ElementType; tone: string; steps: string[]; to: string; cta: string }

const GUIDES: Guide[] = [
  {
    title: 'Register for an event', icon: CalendarCheck, tone: 'bg-sky-100 text-sky-700', to: '/calendar', cta: 'Open Events',
    steps: ['Open an event and press Register (your ID must be verified).', 'Some events need LYDO to approve you first. You are told when it is approved.', 'On the day, enter the check-in code to earn your credits. See them in Activity Credits, in your account menu.'],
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
]

function Guides() {
  return (
    <section>
      <h2 className="font-display text-2xl font-extrabold tracking-tighter2 text-ink-900">How do I…?</h2>
      <p className="mt-1 text-sm text-ink-600">Short steps for the things people ask about most. To verify your ID, open <Link to="/verify-identity" className="font-semibold text-primary-700 underline underline-offset-2">Verify ID</Link>: it guides you step by step.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

// ── Search: the answers themselves are in the Help Center ──────────────────────
function QuestionSearch() {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    const term = query.trim()
    navigate(term ? `/help-center?q=${encodeURIComponent(term)}` : '/help-center')
  }
  return (
    <section>
      <h2 className="font-display text-2xl font-extrabold tracking-tighter2 text-ink-900">Looking for an answer?</h2>
      <p className="mt-1 text-sm text-ink-600">Search the questions young people ask the most. The answers open in the Help Center.</p>
      <form onSubmit={go} className="mt-4 flex gap-2" role="search">
        <div className="relative flex-1">
          <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="For example: scholarship, ID, event"
            aria-label="Search the frequently asked questions"
            className="w-full rounded-2xl border border-ink-200 bg-white py-3 pl-11 pr-4 text-sm text-ink-900 placeholder-ink-400 shadow-sm transition-colors focus:border-primary-500 focus:outline-none focus:ring-4 focus:ring-primary-500/15"
          />
        </div>
        <button type="submit" className="btn-primary inline-flex items-center gap-1.5 rounded-2xl px-5">Search <ArrowRight size={15} /></button>
      </form>
    </section>
  )
}

// ── If it is urgent ────────────────────────────────────────────────────────────
// Numbers of the Philippines as a whole: 911 is the one national emergency number (DILG); the NCMH Crisis Hotline is 1553.
// Local numbers of Lucena can be added here once the office confirms them.
const URGENT = [
  { icon: Siren, tone: 'bg-red-100 text-red-700', number: '911', tel: '911', title: 'Emergency: police, fire or ambulance', text: 'The one national emergency number. The call is free.' },
  { icon: HeartPulse, tone: 'bg-pink-100 text-pink-700', number: '1553', tel: '1553', title: 'Need someone to talk to?', text: 'NCMH Crisis Hotline for mental health crises, open 24 hours.' },
]

function Urgent() {
  return (
    <section className="rounded-3xl border border-red-200 bg-red-50/60 p-5 sm:p-7">
      <h2 className="font-display text-2xl font-extrabold tracking-tighter2 text-ink-900">If it is urgent</h2>
      <p className="mt-1 text-sm text-ink-700">If you or someone near you is in danger or in crisis, do not wait for a reply here. Call right away.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {URGENT.map(u => (
          <a key={u.number} href={`tel:${u.tel}`} className="group flex items-center gap-4 rounded-2xl border border-red-100 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg">
            <span className={cn('inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', u.tone)}><u.icon size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-3xl font-extrabold leading-none text-ink-900">{u.number}</span>
              <span className="mt-1 block text-sm font-bold text-ink-800">{u.title}</span>
              <span className="block text-xs text-ink-600">{u.text}</span>
            </span>
            <Phone size={18} className="shrink-0 text-ink-300 transition-colors group-hover:text-red-600" />
          </a>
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
    ...(OFFICE.address ? [{ icon: MapPin, label: 'Office', value: OFFICE.address, href: mapsUrl(OFFICE.address) }] : []),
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

/** Below the cards of Need Help: the guides, the search, the urgent numbers and how to reach the office. */
export default function NeedHelpExtras() {
  return (
    <div className="space-y-12 pb-4">
      <Guides />
      <QuestionSearch />
      <Urgent />
      <Contact />
    </div>
  )
}
