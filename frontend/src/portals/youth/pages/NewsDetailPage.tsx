import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, MapPin } from 'lucide-react'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import NewsArticle, { useNewsHome } from '../components/NewsArticle'
import { toArray } from '@/utils'
import { useActivitySlides } from './activitySlides'

// ─── Types ───────────────────────────────────────────────────────────────────

interface FeaturedPost {
  id: number
  title: string
  content: string
  post_type: string
  thumbnail?: string
  source?: string
  date_of_event?: string
  is_published: boolean
  order: number
  created_at: string
}

const POST_TYPE_LABELS: Record<string, string> = {
  news:            'News',
  update:          'Update',
  youth_info:      'Youth Info',
  local_event:     'Local Event',
  national_event:  'National Event',
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function NewsDetailPage() {
  const { id } = useParams<{ id: string }>()
  const back = useNewsHome()
  const slides = useActivitySlides().data ?? []

  const { data: post, isLoading, isError } = useQuery<FeaturedPost>({
    queryKey: ['featured-post', id],
    queryFn: () =>
      apiClient.get(`/events/featured-posts/${id}/`).then(r => r.data),
    enabled: !!id,
  })
  // the other published stories, shown beside this one
  const { data: others = [] } = useQuery({
    queryKey: ['news-featured-posts'],
    queryFn: () => apiClient.get('/events/featured-posts/').then(r => toArray<FeaturedPost>(r.data)).catch(() => []),
  })

  if (isLoading) return <PageSpinner />

  if (isError || !post) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4">
        <p className="text-lg text-ink-500">Post not found.</p>
        <Link to={back} className="btn-secondary">
          <ArrowLeft size={16} /> Back to News
        </Link>
      </div>
    )
  }

  const formattedDate = post.date_of_event
    ? new Date(post.date_of_event).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : null

  return (
    <NewsArticle
      title={post.title}
      label={POST_TYPE_LABELS[post.post_type] ?? post.post_type}
      image={post.thumbnail}
      type={post.post_type}
      meta={[
        ...(formattedDate ? [{ icon: CalendarDays, text: formattedDate }] : []),
        ...(post.source ? [{ icon: MapPin, text: post.source }] : []),
      ]}
      paragraphs={post.content.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)}
      // the same mix as the News page: the other posts first, then the featured programs
      related={[
        ...others.filter(o => o.id !== post.id).map(o => ({
          key: `post-${o.id}`, to: `/news/${o.id}`, title: o.title, label: POST_TYPE_LABELS[o.post_type] ?? o.post_type, image: o.thumbnail, type: o.post_type,
        })),
        ...slides.map(s => ({ key: `program-${s.id}`, to: `/news-feed/${s.id}`, title: s.title, label: s.tag_label, image: s.image_url, type: 'program' })),
      ].slice(0, 4)}
    />
  )
}
