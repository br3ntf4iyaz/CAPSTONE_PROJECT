import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/utils'
import { TAB_TONES, HOME_CATEGORIES, CATEGORY_EMOJI } from '../libraryCategories'

export function ResourcesSection() {
  // ── Resources ───────────────────────────────────────────────────
  return (
    <section id="resources" className="mx-2 rounded-[2rem] bg-accent-50/60 py-20 sm:mx-4 sm:rounded-[3rem] sm:py-24 px-2 sm:px-2 lg:px-4">
      <div className="max-w-[76rem] mx-auto">
        <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-10">
          <div>
            <p className="eyebrow mb-3">Resource Library</p>
            <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-ink-900 tracking-tighter2">
              Everything a young Lucenahin should have.
            </h2>
            <p className="text-ink-600 mt-2 max-w-lg">
              Laws, governance guides, templates, and health resources — free to browse.
            </p>
          </div>
          <Link to="/resources" className="btn-secondary self-start sm:self-end whitespace-nowrap">
            Browse library <ArrowRight size={16} />
          </Link>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {HOME_CATEGORIES.map(({ key, label }) => (
            <Link
              key={key}
              to="/resources"
              className={cn(
                'flex flex-col items-center gap-3 p-5 rounded-2xl border text-center font-semibold text-sm shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all',
                TAB_TONES[key],
              )}
            >
              <span className="text-3xl" aria-hidden>{CATEGORY_EMOJI[key]}</span>
              {label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
