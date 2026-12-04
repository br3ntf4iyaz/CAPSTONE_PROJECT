import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import apiClient from '@/api/client'
import TopicCover from '@/components/ui/TopicCover'
import { formatDate } from '@/utils'

export interface Highlight {
  key: string; kind: 'lydo' | 'community'; title: string; excerpt: string; image: string | null; video: string | null
  author: string; published: string; event_date: string | null; category: string; link: string
}

export const highlightsQuery = {
  queryKey: ['homepage-highlights'],
  queryFn: () => apiClient.get<Highlight[]>('/events/featured-posts/home/').then(r => r.data),
}

export function HighlightCard({ item }: { item: Highlight }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-sm transition-all hover:-translate-y-1 hover:shadow-xl">
      <div className="relative w-full overflow-hidden bg-primary-800" style={{ aspectRatio: '16/9' }}>
        {item.video
          ? <video src={item.video} controls preload="metadata" playsInline className="absolute inset-0 h-full w-full bg-black object-contain" />
          : <Link to={item.link} tabIndex={-1} aria-hidden className="absolute inset-0"><TopicCover image={item.image ?? undefined} title={item.title} category={item.category} alt={item.title} labelClass="right-2 top-2" /></Link>}
      </div>
      <Link to={item.link} className="flex flex-1 flex-col p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
        <h3 className="line-clamp-2 break-words font-display text-base font-bold leading-snug text-ink-900 group-hover:text-primary-700">{item.title}</h3>
        <p className="mt-1.5 line-clamp-3 flex-1 break-words text-[13px] leading-relaxed text-ink-600">{item.excerpt}</p>
        <p className="mt-3 truncate border-t border-ink-100 pt-2 text-[11px] font-semibold text-ink-500">{item.author} · {formatDate(item.event_date ?? item.published)}</p>
      </Link>
    </article>
  )
}

/** Featured posts on the signed-in home page. Shows nothing at all while there is none. */
export default function FeaturedHighlights() {
  const { data = [] } = useQuery(highlightsQuery)
  if (data.length === 0) return null
  return (
    <section aria-label="Featured posts">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="section-title !mb-0 flex items-center gap-2"><Star size={18} className="fill-amber-400 text-amber-400" /> Featured posts</h2>
        <Link to="/news-feed" className="text-sm font-semibold text-primary-700 hover:text-primary-800">All news →</Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.slice(0, 4).map(item => <HighlightCard key={item.key} item={item} />)}
      </div>
    </section>
  )
}
