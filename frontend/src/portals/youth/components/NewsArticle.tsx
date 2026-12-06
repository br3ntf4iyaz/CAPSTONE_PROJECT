import { useEffect } from 'react'
import type { ElementType, ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import NewsCover from './NewsCover'

export interface RelatedItem { key: string; to: string; title: string; label: string; image?: string; type?: string }

interface Props {
  title: string
  label: string
  image?: string
  /** which drawing to use when there is no photo */
  type?: string
  meta: { icon: ElementType; text: string }[]
  /** a short opening line, set apart from the body */
  lead?: string
  paragraphs: string[]
  related: RelatedItem[]
  /** a button under the story */
  action?: ReactNode
  /** where Back goes and what it is called; News by default */
  back?: { to: string; label: string }
  /** the title of the list of other stories, and its "see all" button */
  more?: { title: string; seeAll: string }
}

/** Signed-in people have their own News page; visitors the public one. */
export function useNewsHome() {
  return useAuthStore().isAuthenticated ? '/news-feed' : '/news'
}

/**
 * One news story: a card of comfortable reading width with the picture on top, and other stories beside it on a wide screen.
 * A photo is always shown whole (posters have words near their edges), over a soft blur of itself.
 */
export default function NewsArticle({ title, label, image, type, meta, lead, paragraphs, related, action, back: backTarget, more }: Props) {
  const newsHome = useNewsHome()
  const back = backTarget?.to ?? newsHome
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }) }, [pathname])

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <Link to={back} className="group mb-5 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-ink-200 bg-white px-4 text-sm font-bold text-primary-700 shadow-sm transition-colors hover:border-primary-300 hover:bg-primary-50">
        <ArrowLeft size={16} aria-hidden className="transition-transform group-hover:-translate-x-0.5" /> {backTarget?.label ?? 'Back to News'}
      </Link>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <article className="overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-sm">
          <div className="relative aspect-[16/9] max-h-[21rem] w-full overflow-hidden bg-primary-900">
            {image ? (
              <>
                <img src={image} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-2xl" />
                <img src={image} alt={title} className="relative h-full w-full object-contain" />
              </>
            ) : (
              <NewsCover type={type} />
            )}
          </div>

          <div className="px-5 py-6 sm:px-9 sm:py-8">
            <span className="inline-block rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-primary-700">{label}</span>
            <h1 className="mt-4 font-display text-2xl font-extrabold leading-tight tracking-tight text-ink-900 sm:text-[2.1rem]">{title}</h1>
            {meta.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {meta.map(({ icon: Icon, text }) => (
                  <li key={text} className="inline-flex items-center gap-1.5 rounded-full bg-paper-100 px-3 py-1.5 text-[13px] font-medium text-ink-600">
                    <Icon size={14} aria-hidden className="shrink-0 text-primary-600" /> {text}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 max-w-[68ch] border-t border-ink-100 pt-6">
              {lead && <p className="mb-6 border-l-4 border-accent-400 pl-4 text-lg font-medium leading-relaxed text-ink-800">{lead}</p>}
              {paragraphs.map((text, i) => (
                <p key={i} className="mb-5 whitespace-pre-line text-base leading-[1.8] text-ink-700 [overflow-wrap:anywhere] last:mb-0">{text}</p>
              ))}
            </div>
            {action && <div className="mt-8 border-t border-ink-100 pt-6">{action}</div>}
          </div>
        </article>

        {related.length > 0 && (
          <aside aria-label={more?.title ?? 'More news'} className="rounded-3xl border border-ink-100 bg-white p-5 shadow-sm lg:sticky lg:top-24">
            <h2 className="font-display text-lg font-extrabold text-ink-900">{more?.title ?? 'More news'}</h2>
            <ul className="mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
              {related.map(item => (
                <li key={item.key}>
                  <Link to={item.to} className="group flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-primary-50">
                    <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-primary-900">
                      {item.image ? <img src={item.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : <NewsCover type={item.type} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary-600">{item.label}</span>
                      <span className="line-clamp-2 text-sm font-bold leading-snug text-ink-900 group-hover:text-primary-700">{item.title}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link to={back} className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 text-sm font-bold text-primary-700 hover:text-primary-900">
              {more?.seeAll ?? 'See all news'} <ArrowRight size={15} aria-hidden />
            </Link>
          </aside>
        )}
      </div>
    </div>
  )
}
