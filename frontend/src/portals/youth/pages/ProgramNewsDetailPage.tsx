import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import NewsArticle, { useNewsHome } from '../components/NewsArticle'
import { useActivitySlides } from './activitySlides'
import type { ApiSlide } from './home/types'

/** One Activity Slide as a story: its full text if LYDO wrote one, else its short description. */
export default function ProgramNewsDetailPage() {
  const { id } = useParams<{ id: string }>()
  const back = useNewsHome()
  const slideQ = useQuery<ApiSlide | null>({
    queryKey: ['activity-slide', id],
    queryFn: () => apiClient.get(`/programs/slides/${id}/`).then(r => r.data).catch(() => null),
    enabled: !!id,
  })
  const others = useActivitySlides().data ?? []
  const slide = slideQ.data

  if (slideQ.isLoading) return <PageSpinner />
  if (!slide) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <p className="text-ink-500 mb-4">Program not found.</p>
        <Link to={back} className="btn-primary">Back to News</Link>
      </div>
    )
  }

  const story = (slide.body ?? '').trim()
  return (
    <NewsArticle
      title={slide.title}
      label={slide.tag_label}
      image={slide.image_url}
      type="program"
      meta={[{ icon: Users, text: slide.organizer }]}
      lead={story ? slide.description : undefined}
      paragraphs={(story || slide.description).split(/\n{2,}/).map(p => p.trim()).filter(Boolean)}
      related={others.filter(s => s.id !== slide.id).slice(0, 4).map(s => ({
        key: String(s.id), to: `/news-feed/${s.id}`, title: s.title, label: s.tag_label, image: s.image_url,
      }))}
      back={{ to: '/programs', label: 'Back to Programs' }}
      more={{ title: 'More activities & highlights', seeAll: 'See all programs' }}
      action={<Link to="/programs" className="btn-primary">View All Programs</Link>}
    />
  )
}
