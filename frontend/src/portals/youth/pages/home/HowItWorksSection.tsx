import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, CalendarDays, ClipboardCheck, FileText, GraduationCap, HelpCircle, Landmark, Briefcase, UserPlus, Users, Building2 } from 'lucide-react'

/** The guide a visitor scrolls down to from the top of Home: how to start, then what each kind of account can do and where. */
const START = [
  { icon: UserPlus, title: 'Create your account', text: 'Sign up with your email', to: '/register' },
  { icon: BadgeCheck, title: 'Verify your ID', text: 'Upload a valid ID so LYDO can confirm you are a Lucena youth', to: '/verify-identity' },
  { icon: CalendarDays, title: 'Join and explore', text: 'Register for events and see openings', to: '/events' },
]

const ROLES = [
  { title: 'Every young person', items: [
    { icon: CalendarDays, title: 'Events', text: 'Open Events, pick one and press Register', to: '/events' },
    { icon: Briefcase, title: 'Jobs and scholarships', text: 'See the openings, then apply directly with the employer or provider', to: '/opportunities' },
    { icon: GraduationCap, title: 'Courses', text: 'Finish a course to get a certificate', to: '/learn' },
    { icon: Users, title: 'Youth organizations', text: 'Find one and see how to join', to: '/organizations' },
    { icon: HelpCircle, title: 'Questions', text: 'Read the common questions or message LYDO', to: '/help-center' },
  ] },
  { title: 'SK officials', items: [
    { icon: Landmark, title: 'SK requirements', text: 'Open SK Compliance and upload each item on the checklist', to: '/sk-compliance' },
    { icon: FileText, title: 'PPA proposal', text: 'Attach your proposal document and wait for LYDO to approve it', to: '/submissions' },
    { icon: ClipboardCheck, title: 'PPA report', text: 'After the activity, attach your accomplishment report', to: '/submissions' },
  ] },
  { title: 'Youth organizations', items: [
    { icon: Building2, title: 'Register your organization', text: 'Download the templates, fill them in and upload them as PDF', to: '/yorp-registration' },
    { icon: Users, title: 'Members', text: 'Approve applications in My Organizations', to: '/my-organizations' },
    { icon: FileText, title: 'Activities', text: 'Send your proposals and reports in PPAs and Reports', to: '/submissions' },
  ] },
]

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <h2 className="font-display text-3xl font-extrabold text-ink-900 sm:text-4xl">How to use LYDOP</h2>

      <ol className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
        {START.map(s => (
          <li key={s.title}>
            <Link to={s.to} className="flex h-full items-start gap-3 rounded-xl border border-ink-100 bg-white p-5 transition-colors hover:border-primary-300">
              <s.icon size={22} className="mt-0.5 shrink-0 text-primary-700" />
              <span>
                <span className="block font-display text-base font-bold text-ink-900">{s.title}</span>
                <span className="mt-1 block text-sm text-ink-600">{s.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <div className="mt-12 grid gap-8 lg:grid-cols-3">
        {ROLES.map(r => (
          <div key={r.title}>
            <h3 className="border-b border-ink-200 pb-2 font-display text-lg font-bold text-ink-900">{r.title}</h3>
            <ul className="mt-2">
              {r.items.map(i => (
                <li key={i.title}>
                  <Link to={i.to} className="group flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-primary-50">
                    <i.icon size={18} className="mt-0.5 shrink-0 text-primary-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink-900">{i.title}</span>
                      <span className="block text-sm text-ink-600">{i.text}</span>
                    </span>
                    <ArrowRight size={14} className="mt-1 shrink-0 text-ink-400 group-hover:text-primary-700" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
