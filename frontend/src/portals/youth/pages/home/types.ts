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
  id: string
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
    id: `slide-${s.id}`,
    image: s.image_url ?? '',
    video: s.video_url ?? null,
    tag: s.tag_label,
    tagColor: s.tag_color,
    title: s.title,
    description: s.description,
    organizer: s.organizer,
  }))
}

/** A Featured program or event of the admin, as the home slider needs it. */
export interface FeaturedProgramApi {
  id: number
  title: string
  description?: string
  status: string
  start_date?: string | null
  thumbnail_url?: string | null
  created_at: string
}
export interface FeaturedEventApi {
  id: number
  title: string
  description?: string
  location?: string
  start_datetime: string
  thumbnail?: string | null
}

const PROGRAM_STATUS: Record<string, string> = { ongoing: 'Ongoing', completed: 'Completed', upcoming: 'Upcoming' }
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** The Featured programs and events (finished ones too), newest first, as slides. Those without a photo are left out: a slide needs its picture. */
export function featuredToSlides(programs: FeaturedProgramApi[], events: FeaturedEventApi[]): Slide[] {
  const items = [
    ...programs.filter(p => p.thumbnail_url && p.status !== 'cancelled').map(p => ({
      when: new Date(p.start_date ?? p.created_at).getTime(),
      slide: {
        id: `program-${p.id}`, image: p.thumbnail_url as string, tag: 'Program', tagColor: 'bg-primary-600 text-white', title: p.title,
        description: p.description ?? '', organizer: [PROGRAM_STATUS[p.status] ?? p.status, p.start_date ? shortDate(p.start_date) : ''].filter(Boolean).join(' · '),
      } as Slide,
    })),
    ...events.filter(e => e.thumbnail).map(e => ({
      when: new Date(e.start_datetime).getTime(),
      slide: {
        id: `event-${e.id}`, image: e.thumbnail as string, tag: 'Event', tagColor: 'bg-alert-500 text-white', title: e.title,
        description: e.description ?? '', organizer: [shortDate(e.start_datetime), e.location ?? ''].filter(Boolean).join(' · '),
      } as Slide,
    })),
  ]
  return items.sort((a, b) => b.when - a.when).map(i => i.slide)
}

export interface PublicStats {
  registered_youth: number
  barangay_sk_councils: number
  youth_organizations: number
  active_jobs: number
}
