import { Link } from 'react-router-dom'
import { ArrowRight, Award, Briefcase, School } from 'lucide-react'
import { cn } from '@/utils'
import { countOf } from '@/utils/plural'

export const ROLLING_DEADLINES = new Set(['Rolling', 'Per semester', 'Per batch', 'Rolling — anytime'])

export function isDeadlinePassed(deadline: string): boolean {
  if (!deadline || ROLLING_DEADLINES.has(deadline)) return false
  return new Date(deadline).getTime() < Date.now()
}

/** The Jobs, Scholarships and School Finder cards: the same on the Opportunities page and on the home page. */
export default function OpportunityCards({ jobs, scholarships, schools }: { jobs: number; scholarships: number; schools: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
      <HubCard
        title="Jobs"
        description="Local listings from LYDO partners — government, private sector, and NGOs open to Lucena youth."
        icon={Briefcase}
        image="/images/icons/jobs.png"
        to="/jobs"
        accent="primary"
        badge={jobs > 0 ? `${jobs} open` : undefined}
        samples={['Full-time & part-time roles', 'Internships & OJT', 'Government & private sector']}
      />
      <HubCard
        title="Scholarships"
        description="City, provincial, and national grants — CHED, DOST, TESDA, Lucena City, and private providers."
        icon={Award}
        to="/scholarships"
        accent="accent"
        badge={scholarships > 0 ? `${scholarships} available` : undefined}
        samples={['CHED UniFAST · DOST-SEI', 'Lucena City scholarships', 'Private & NGO grants']}
      />
      <HubCard
        title="School Finder"
        description="Compare schools, programs, and admission paths in Lucena City and nearby areas."
        icon={School}
        image="/images/icons/school-finder.png"
        to="/schools"
        accent="neutral"
        badge={schools > 0 ? countOf(schools, 'school') : undefined}
        samples={['College & university programs', 'TESDA tech-voc courses', 'Admission requirements']}
      />
    </div>
  )
}

function HubCard({
  title, description, icon: Icon, image, to, accent = 'primary', badge, samples,
}: {
  title: string
  description: string
  icon: React.ElementType
  image?: string  // a picture used in place of the line icon
  to: string
  accent?: 'primary' | 'accent' | 'neutral'
  badge?: string
  samples?: string[]
}) {
  const iconCls = {
    primary: 'bg-white text-primary-700 group-hover:bg-primary-50',
    accent:  'bg-accent-400 text-primary-900 group-hover:bg-accent-300',
    neutral: 'bg-white/15 text-white border border-white/30 group-hover:bg-white/25',
  }[accent]

  return (
    <Link
      to={to}
      className="group relative overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 text-white rounded-3xl shadow-lg shadow-primary-900/20 hover:shadow-xl hover:shadow-primary-900/30 hover:-translate-y-0.5 p-6 flex flex-col transition-all cursor-pointer"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-44 w-44 rounded-full bg-accent-400/20 blur-2xl" />
      <div className="relative flex items-start justify-between mb-5">
        {image ? (
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white shadow-md p-1.5">
            <img src={image} alt="" className="w-full h-full object-contain" />
          </span>
        ) : (
          <span className={cn('inline-flex items-center justify-center w-14 h-14 rounded-2xl shadow-md transition-colors', iconCls)}>
            <Icon size={26} strokeWidth={2.2} />
          </span>
        )}
        {badge && (
          <span className="chip bg-white/15 text-white text-[10px] font-bold uppercase tracking-wide border border-white/30">
            {badge}
          </span>
        )}
      </div>
      <h3 className="relative font-display font-bold text-xl text-white leading-tight mb-2">{title}</h3>
      <p className="relative text-sm text-primary-100 leading-relaxed">{description}</p>
      {samples && (
        <ul className="relative mt-3 space-y-1.5">
          {samples.map(s => (
            <li key={s} className="flex items-start gap-2 text-xs text-primary-100">
              <span className="mt-1 w-1.5 h-1.5 rounded-full bg-accent-400 flex-shrink-0" />
              {s}
            </li>
          ))}
        </ul>
      )}
      <div className="relative mt-5 inline-flex items-center gap-1 text-sm font-bold text-accent-300 group-hover:text-accent-200 group-hover:gap-2 transition-all">
        Open <ArrowRight size={14} />
      </div>
    </Link>
  )
}
