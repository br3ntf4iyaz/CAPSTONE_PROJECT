import apiClient from '@/api/client'

export interface AdminOverview {
  users: { total: number; by_role: Record<string, number> }
  programs: { total: number; active: number; by_status: Record<string, number>; rows: { category: string; second_category: string; start_date: string | null }[] }
  upcoming_events: number
  submissions: {
    needs_review: number
    /** what is waiting, by the part of Project Monitoring where LYDO reviews it */
    by_kind: { proposal: number; accomplishment: number; activity: number; policy: number }
    recent: { id: number; title: string; kind: string; kind_label: string; section: string; submitter: string; submitter_type: string; submitted_at: string; status: string }[]
  }
  applications: { jobs_waiting: number; scholarships_waiting: number }
}

/** Totals counted by the server from the whole database, not from one page of a list. */
export const adminOverviewQuery = {
  queryKey: ['admin-overview'],
  queryFn: () => apiClient.get<AdminOverview>('/auth/admin/overview/').then(r => r.data),
}
