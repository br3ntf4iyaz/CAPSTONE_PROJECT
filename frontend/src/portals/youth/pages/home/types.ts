// Shared types and fallback data for the public home page.

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PublicEvent {
  id: number
  title: string
  description: string
  location: string
  start_datetime: string
  end_datetime: string
  is_featured: boolean
  registration_count: number
  event_type?: string
  capacity?: number | null
  requires_approval?: boolean
}

export interface PublicSurvey {
  id: number
  title: string
  description: string
  is_active: boolean
  response_count: number
  questions: { id: number; question: string; question_type: string; order: number }[]
  created_at: string
}

export interface FeaturedPost {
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

// ─── Slide types ─────────────────────────────────────────────

/** Shape from the API (/programs/slides/) */
export interface ApiSlide {
  id: number
  title: string
  description: string
  body?: string
  organizer: string
  tag_label: string
  tag_color: string
  image_url?: string
  video_url?: string | null
  is_active: boolean
  order: number
}

/** Internal shape used by ProgramSlider */
export interface Slide {
  id: number
  image: string
  video?: string | null
  tag: string
  tagColor: string
  title: string
  description: string
  organizer: string
}

export function apiSlidesToSlides(apiSlides: ApiSlide[]): Slide[] {
  return apiSlides.map(s => ({
    id: s.id,
    image: s.image_url ?? '',
    video: s.video_url ?? null,
    tag: s.tag_label,
    tagColor: s.tag_color,
    title: s.title,
    description: s.description,
    organizer: s.organizer,
  }))
}

export interface PublicStats {
  registered_youth: number
  barangay_sk_councils: number
  youth_organizations: number
  active_jobs: number
}
