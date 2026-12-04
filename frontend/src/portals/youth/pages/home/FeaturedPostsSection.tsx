import { Link } from 'react-router-dom'
import { HighlightCard, type Highlight } from '@/components/ui/FeaturedHighlights'
import { PageSpinner } from '@/components/ui/Spinner'

export function FeaturedPostsSection({ posts, isLoading }: { posts: Highlight[]; isLoading: boolean }) {
  // ── Featured Posts ────────────────────────────────────────────
  return (
    <section className="bg-paper-50 border-y border-ink-100 py-20 sm:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-[76rem] mx-auto">

        {/* Header */}
        <header className="mb-10">
          <p className="eyebrow mb-3">Latest from LYDO</p>
          <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-ink-900 tracking-tighter2 max-w-2xl">
            Stay informed with the latest happenings.
          </h2>
        </header>

        {isLoading ? (
          <PageSpinner />
        ) : posts.length === 0 ? (
          <EmptyBlock>No posts yet &mdash; fresh updates coming soon.</EmptyBlock>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {posts.map(post => <HighlightCard key={post.key} item={post} />)}
            </div>

            {/* Browse all button */}
            <div className="flex justify-center mt-10">
              <Link
                to="/news"
                className="inline-flex items-center gap-2 px-10 py-3 rounded-full border-2 border-primary-600 text-primary-600 font-bold text-[11px] tracking-[0.25em] uppercase hover:bg-primary-600 hover:text-white transition-all duration-200"
              >
                Browse All News
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function EmptyBlock({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-3xl border border-ink-100 px-6 py-14 text-center">
      <p className="text-ink-500">{children}</p>
    </div>
  )
}
