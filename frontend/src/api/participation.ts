import apiClient from '@/api/client'

export interface MyParticipation {
  count: number
  results: { id: number; record_type_display: string; value: number; description: string; recorded_at: string; recorded_by: number | null }[]
  total_credits: number
  by_type: { record_type: string; label: string; credits: number; count: number }[]
  automatic_credits: { event_attendance: number; course_completion: number }
}

/** The signed-in person's own records and credit totals. */
export const fetchMyParticipation = (page = 1) =>
  apiClient.get<MyParticipation>('/compliance/records/mine/', { params: { page } }).then(r => r.data)
