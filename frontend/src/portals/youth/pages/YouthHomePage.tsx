import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import apiClient from '@/api/client'
import { toArray } from '@/utils'
import { useAuthStore } from '@/store/authStore'
import { HeroSection } from './home/HeroSection'
import { Reveal } from '@/components/ui/Reveal'
import { ActivitiesSection } from './home/ActivitiesSection'
import { EventsHighlightsSection, pickHomeEvents, type HomeEvent } from './home/EventsHighlightsSection'
import { FeaturedPostsSection } from './home/FeaturedPostsSection'
import { highlightsQuery, type Highlight } from '@/components/ui/FeaturedHighlights'
import { HowItWorksSection } from './home/HowItWorksSection'
import { OpportunitiesSection } from './home/OpportunitiesSection'
import { ResourcesSection } from './home/ResourcesSection'
import { SurveysSection } from './home/SurveysSection'
import { ChatbotPromoSection } from './home/ChatbotPromoSection'
import { CtaSection } from './home/CtaSection'
import {
  apiSlidesToSlides, featuredToSlides,
  type ApiSlide, type FeaturedEventApi, type FeaturedProgramApi, type PublicStats, type PublicSurvey, type Slide,
} from './home/types'

/**
 * Public landing page. This file only loads the data and lays out the sections;
 * each section lives in ./home. Every query falls back to an empty value so the
 * page still renders when the API is unreachable.
 */
export default function YouthHomePage() {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuthStore()

  // Gate: if not logged in, redirect to login with intended destination
  const gated = (dest: string) => () => {
    if (isAuthenticated) navigate(dest)
    else navigate(`/login?next=${dest}`)
  }

  const featuredPostsQ = useQuery(highlightsQuery)

  // every published event, finished ones too: four of them are shown (the ones still to come first), and the newest created ones are the latest happenings
  const allEventsQ = useQuery({
    queryKey: ['public-events-home'],
    queryFn: () => apiClient.get('/events/', { params: { ordering: '-created_at', page_size: 200 } }).then(r => toArray<HomeEvent & { created_at: string }>(r.data)).catch(() => [] as (HomeEvent & { created_at: string })[]),
  })
  const homeEvents = pickHomeEvents(allEventsQ.data ?? [])
  const latest: Highlight[] = [
    ...(allEventsQ.data ?? []).slice(0, 4).map((e): Highlight => ({
      key: `event-${e.id}`, kind: 'lydo', title: e.title, excerpt: e.description, image: e.thumbnail ?? null, video: null,
      author: 'New event', published: e.created_at ?? e.start_datetime, event_date: e.start_datetime, category: 'event', link: `/events?event=${e.id}`,
    })),
    ...(featuredPostsQ.data ?? []),
  ].sort((a, b) => (b.published ?? '').localeCompare(a.published ?? '')).slice(0, 4)

  const publicSurveysQ = useQuery({
    queryKey: ['public-surveys-home'],
    queryFn: () =>
      apiClient.get('/events/surveys/')
        .then(r => toArray<PublicSurvey>(r.data).filter(s => s.is_active).slice(0, 3))
        .catch(() => []),
  })

  const featuredSlidesQ = useQuery({
    queryKey: ['public-featured-slides'],
    queryFn: () =>
      apiClient.get('/programs/slides/')
        .then(r => toArray<ApiSlide>(r.data))
        .catch(() => []),
  })

  // the programs and events LYDO marked Featured in the admin (finished ones too): they open the slider, before the activity slides
  const featuredProgramsQ = useQuery({
    queryKey: ['public-featured-programs'],
    queryFn: () => apiClient.get('/programs/', { params: { is_featured: true, page_size: 20 } }).then(r => toArray<FeaturedProgramApi>(r.data)).catch(() => []),
  })
  const featuredEventsQ = useQuery({
    queryKey: ['public-featured-events'],
    queryFn: () => apiClient.get('/events/', { params: { is_featured: true, page_size: 20 } }).then(r => toArray<FeaturedEventApi>(r.data)).catch(() => []),
  })

  const statsQ = useQuery<PublicStats | null>({
    queryKey: ['public-stats'],
    queryFn: () => apiClient.get('/auth/stats/').then(r => r.data).catch(() => null),
    staleTime: 1000 * 60 * 10,
  })

  // the slides LYDO keeps in the admin (Featured Posts > Activity Slides); with none, the section is left out rather than showing something made up
  const slides: Slide[] = [...featuredToSlides(featuredProgramsQ.data ?? [], featuredEventsQ.data ?? []), ...apiSlidesToSlides(featuredSlidesQ.data ?? [])]

  return (
    <div className="bg-paper-50">
      <HeroSection isAuthenticated={isAuthenticated} stats={statsQ.data} />
      {slides.length > 0 && <Reveal><ActivitiesSection slides={slides} /></Reveal>}
      <Reveal><EventsHighlightsSection events={homeEvents} isLoading={allEventsQ.isLoading} /></Reveal>
      <Reveal><FeaturedPostsSection posts={latest} isLoading={allEventsQ.isLoading || featuredPostsQ.isLoading} /></Reveal>
      <Reveal><HowItWorksSection /></Reveal>
      <Reveal><OpportunitiesSection /></Reveal>
      <Reveal><ResourcesSection /></Reveal>
      <Reveal><SurveysSection surveys={publicSurveysQ.data} isLoading={publicSurveysQ.isLoading} gated={gated} /></Reveal>
      <Reveal><ChatbotPromoSection gated={gated} /></Reveal>
      <Reveal><CtaSection /></Reveal>
    </div>
  )
}
