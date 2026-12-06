import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { HighlightCard, type Highlight } from '@/components/ui/FeaturedHighlights'
import { PageSpinner } from '@/components/ui/Spinner'

/** What LYDO posted lately: the events it just created and the posts it published, newest first. */
export function FeaturedPostsSection({ posts, isLoading }: { posts: Highlight[]; isLoading: boolean }) {
  return (
    <section className="bg-paper-50 border-y border-ink-100 py-20 sm:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-[76rem] mx-auto">

        {/* Header */}
        <header className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow mb-3">Latest from LYDO</p>
            <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-ink-900 tracking-tighter2 max-w-2xl">
              Stay informed with the latest happenings.
            </h2>
            <p className="mt-3 max-w-2xl text-ink-600">The newest events and posts of the Local Youth Development Office.</p>
          </div>
          <Link to="/news" className="btn-secondary self-start whitespace-nowrap sm:self-end">
            See all news &amp; updates <ArrowRight size={16} />
          </Link>
        </header>

        {isLoading ? (
          <PageSpinner />
        ) : posts.length === 0 ? (
          <div className="bg-white rounded-3xl border border-ink-100 px-6 py-14 text-center">
            <p className="text-ink-500">Nothing new yet &mdash; fresh updates coming soon.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {posts.map(post => <HighlightCard key={post.key} item={post} />)}
          </div>
        )}
      </div>
    </section>
  )
}
