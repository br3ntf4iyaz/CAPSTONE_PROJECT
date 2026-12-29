import apiClient from '@/api/client'

export interface MyParticipation {
  count: number
  results: { id: number; record_type_display: string; value: number; description: string; recorded_at: string; recorded_by: number | null }[]
  year: number
  years: number[]
  total_credits: number
  lifetime_credits: number
  certificate_at: number
  certificate_ready: boolean
  by_type: { record_type: string; label: string; credits: number; count: number }[]
  automatic_credits: { event_attendance: number; course_completion: number; poll_vote: number; survey_response: number }
}

/** The signed-in person's own records and credit totals. */
export const fetchMyParticipation = (page = 1, year?: number) =>
  apiClient.get<MyParticipation>('/compliance/records/mine/', { params: { page, year } }).then(r => r.data)
