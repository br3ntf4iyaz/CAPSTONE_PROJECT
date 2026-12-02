import { Link } from 'react-router-dom'
import { ArrowRight, MapPin } from 'lucide-react'
import { LydoLogo } from '@/components/ui/LydoLogo'
import { mapsUrl } from '@/components/ui/MapLink'
import { COPYRIGHT_YEAR, OFFICE } from '../pages/hubs/officeInfo'
import PolicyLinks from '@/components/PolicyLinks'

interface FooterLink { label: string; to: string }

const OFFICE_MAP = mapsUrl(OFFICE.address)
// the small map in the footer: Google's plain embed of the same address (no key needed)
const OFFICE_EMBED = `https://maps.google.com/maps?q=${encodeURIComponent(OFFICE.address)}&z=17&output=embed`

const heading = 'font-display text-xs font-extrabold uppercase tracking-[0.18em] text-accent-300'

/** The footer of the public pages: who we are, where to go, and the office. */
export default function PublicFooter({ links }: { links: FooterLink[] }) {
  return (
    <footer className="lyd-footer relative bg-primary-900 text-white">
      {/* room at the bottom of a phone and a laptop so the chat button never covers a link */}
      <div className="mx-auto max-w-7xl px-4 pb-32 pt-12 sm:px-6 md:pb-12 lg:px-8 lg:pt-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1.2fr)] lg:gap-12">
          {/* brand */}
          <section aria-label="About LYDO" className="flex flex-col items-center text-center md:col-span-2 lg:col-span-1 lg:items-start lg:text-left">
            <Link to="/" aria-label="LYDO home" className="group inline-flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300">
              {/* the same size as the logo in the header */}
              <LydoLogo size={44} className="rounded-full bg-white ring-2 ring-white/90 transition-shadow group-hover:ring-accent-400" />
              <span className="flex flex-col items-start leading-none">
                <span className="font-display text-xl font-extrabold tracking-tightish">LYDO</span>
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-accent-300">Local Youth</span>
              </span>
            </Link>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-primary-100">
              The Local Youth Development Office portal of Lucena City.
            </p>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-primary-100/75">
              Programs, events, and opportunities for every young person in the city.
            </p>
          </section>

          {/* explore: two short columns that read downwards, instead of one long thin list */}
          <nav aria-label="Explore" className="text-center md:text-left">
            <h2 className={heading}>Explore</h2>
            <ul className="mx-auto mt-4 grid max-w-xs grid-flow-col grid-cols-2 grid-rows-5 gap-x-8 text-left md:mx-0">
              {links.map(l => (
                <li key={l.to}>
                  <Link to={l.to} className="lyd-foot-link">{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* office */}
          <section aria-label="LYDO Office" className="flex flex-col items-center text-center md:items-start md:text-left lg:border-l lg:border-white/10 lg:pl-10">
            <h2 className={heading}>LYDO Office</h2>
            <a
              href={OFFICE_MAP}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-4 flex max-w-sm items-start gap-3 rounded-lg text-sm leading-relaxed text-primary-100 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
            >
              <span aria-hidden className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-accent-300 md:inline-flex">
                <MapPin size={17} />
              </span>
              <span>
                Local Youth Development Office (LYDO) of Lucena City is located at the{' '}
                <span className="font-semibold text-white underline decoration-white/30 underline-offset-4 transition-colors group-hover:text-accent-300 group-hover:decoration-accent-300">{OFFICE.address}</span>.
              </span>
            </a>
            <div className="relative mt-4 h-44 w-full max-w-sm overflow-hidden rounded-2xl bg-primary-800 ring-1 ring-white/15">
              <iframe title="Map showing the LYDO office" src={OFFICE_EMBED} loading="lazy" referrerPolicy="no-referrer-when-downgrade" tabIndex={-1} className="h-full w-full border-0" />
              {/* the whole small map is one link: pressing it opens the place in Google Maps */}
              <a href={OFFICE_MAP} target="_blank" rel="noopener noreferrer" aria-label="Open the LYDO office in Google Maps"
                className="group absolute inset-0 flex items-end justify-end rounded-2xl p-2.5 ring-inset transition-colors hover:bg-primary-900/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-400 px-3 py-1.5 text-xs font-extrabold text-primary-900 shadow-lg transition-transform group-hover:-translate-y-0.5">
                  <MapPin size={13} aria-hidden /> Open in Google Maps
                </span>
              </a>
            </div>
            <Link
              to="/login"
              className="group mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/20 px-5 text-sm font-bold text-white transition-colors hover:border-accent-300 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
            >
              Youth Portal sign in
              <ArrowRight size={15} aria-hidden className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </section>
        </div>

        {/* bottom line; on a laptop it stops short of the chat button */}
        <div className="mt-10 flex flex-col items-center gap-4 border-t border-white/10 pt-6 text-center text-xs text-primary-100/70 lg:flex-row lg:justify-between lg:pr-20 lg:text-left min-[1560px]:pr-0">
          <div className="flex flex-col items-center gap-2 lg:items-start">
            <p>&copy; {COPYRIGHT_YEAR} City Government of Lucena · Youth Development Office</p>
            <PolicyLinks disclosure className="justify-center gap-x-5 text-primary-100/85 lg:justify-start" linkClassName="py-1 transition-colors hover:text-accent-300" />
          </div>
          <div aria-hidden className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-primary-500" />
            <span className="h-3 w-3 rounded-full bg-alert-500" />
            <span className="h-3 w-3 rounded-full bg-accent-400" />
          </div>
        </div>
      </div>
    </footer>
  )
}
