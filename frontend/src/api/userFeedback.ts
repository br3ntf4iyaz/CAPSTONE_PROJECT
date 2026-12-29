import apiClient from './client'

export type Recipient = 'sk' | 'org_leader' | 'general_youth'
export type FeedbackStatus = 'received' | 'acknowledged' | 'resolved'
export type ReportStatus = 'pending' | 'investigating' | 'action_taken' | 'dismissed'

export const RECIPIENTS: { key: Recipient; label: string; text: string }[] = [
  { key: 'sk', label: 'SK Officials', text: 'Their responsibilities, projects and programs.' },
  { key: 'org_leader', label: 'Youth Organization Leaders', text: 'Youth organizations and how they are managed.' },
  { key: 'general_youth', label: 'General Youth', text: 'Participation, community involvement and the youth experience.' },
]
export const CATEGORIES = [['concern', 'Concern'], ['complaint', 'Complaint'], ['suggestion', 'Suggestion'], ['praise', 'Commendation'], ['other', 'Other']] as const
export const STATUSES: [FeedbackStatus, string][] = [['received', 'Received'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved']]
export const SENDER_TYPES = [['sk', 'SK Official'], ['youth_org_leader', 'Youth Organization Leader'], ['general_youth', 'General Youth']] as const
export const REPORT_STATUSES: [ReportStatus, string][] = [['pending', 'Pending Review'], ['investigating', 'Under Investigation'], ['action_taken', 'Action Taken'], ['dismissed', 'Dismissed']]
export const REPORT_REASONS = [
  ['abusive', 'Offensive or abusive language'], ['harassment', 'Harassment or bullying'], ['threat', 'Threats or intimidation'],
  ['discrimination', 'Discriminatory statements'], ['personal_attack', 'Personal attack'], ['false_accusation', 'False or malicious accusation'],
  ['spam', 'Spam'], ['repeated', 'Repeated inappropriate submissions'], ['other', 'Other violation of LYDOP community guidelines'],
] as const

export const RECIPIENT_COLORS: Record<Recipient, string> = { sk: 'bg-primary-100 text-primary-800', org_leader: 'bg-violet-100 text-violet-800', general_youth: 'bg-teal-100 text-teal-800' }
export const CATEGORY_COLORS: Record<string, string> = { concern: 'bg-amber-100 text-amber-800', complaint: 'bg-red-100 text-red-700', suggestion: 'bg-sky-100 text-sky-800', praise: 'bg-emerald-100 text-emerald-800', other: 'bg-ink-100 text-ink-700' }
export const STATUS_COLORS: Record<FeedbackStatus, string> = { received: 'bg-ink-100 text-ink-700', acknowledged: 'bg-blue-100 text-blue-800', resolved: 'bg-emerald-100 text-emerald-800' }
export const REPORT_COLORS: Record<ReportStatus, string> = { pending: 'bg-red-100 text-red-700', investigating: 'bg-amber-100 text-amber-800', action_taken: 'bg-violet-100 text-violet-800', dismissed: 'bg-ink-100 text-ink-600' }

export interface Feedback {
  id: number
  recipient: Recipient
  recipient_display: string
  category: string
  category_display: string
  subject: string
  message: string
  rating: number | null
  image_url: string | null
  status: FeedbackStatus
  status_display: string
  barangay_name: string
  target_official: string
  target_official_position: string
  organization_name: string
  is_anonymous: boolean
  response: string
  responder?: 'LYDO' | 'SK' | ''
  responded_at: string | null
  created_at: string
}

/** What somebody a feedback is addressed to reads. */
export interface ReceivedFeedback extends Feedback {
  submitter_name: string
  sender_type_display: string
  sender_position: string
  sender_barangay: string
  sender_organization: string
  reported_by_me: boolean
  is_own: boolean
}

export interface Report {
  id: number
  feedback: number
  feedback_subject: string
  reported_user_name: string
  reported_user_ref: number | null
  reported_user_email: string
  reporter_name: string
  reporter_email: string
  reporter_ref: number | null
  reason_label: string
  description: string
  status: ReportStatus
  status_label: string
  admin_note: string
  handled_by_name: string
  handled_at: string | null
  created_at: string
}

export interface Sanction {
  id: number
  action: 'restrict' | 'suspend' | 'restore'
  action_label: string
  features: string[]
  reason: string
  created_at: string
  ends_at: string | null
  until: string
  review_requested_at: string | null
  review_message: string
  review_answer: string
}

export interface SanctionRecord extends Sanction {
  duration_days: number | null
  by: string
  previous_status: string
  new_status: string
  lifted_at: string | null
  lifted_by: string
  feedback_ref: number | null
  in_force: boolean
}

export interface AccountCard {
  id: number
  name: string
  email: string
  username: string
  role: string
  account_type: string
  barangay: string
  organization: string
  position: string
  status: string
}

/** LYDO's view: the verified sender, always. */
export interface AdminFeedback extends Feedback {
  submitter_name: string
  sender_type: string
  sender_type_display: string
  sender_ref: number | null
  sender_name: string
  sender_email: string
  sender_username: string
  sender_barangay: string
  sender_position: string
  sender_position_source: string
  sender_organization: string
  sender_details: { copied_later?: boolean; registration_number?: string; organization_barangay?: string }
  deleted_by_sender_at: string | null
  report_count: number
  report_state: ReportStatus | ''
}

export interface AdminFeedbackDetail extends AdminFeedback {
  reports: Report[]
  sender_account: (AccountCard & { identity_verification: string; sanctions_in_force: SanctionRecord[] }) | null
  sender_history: { feedback_sent: number; reports_total: number; reports: Report[]; moderation: SanctionRecord[] } | null
}

export interface SenderInfo {
  can_send: boolean
  problem: string
  code: string
  name: string
  email: string
  account_type: string
  barangay: string
  position: string
  organization: string
  reads_inbox: boolean
  inbox_names: string[]
}

export interface Targets {
  barangays: { id: number; name: string; officials: { key: string; name: string; position: string }[] }[]
  organizations: { id: number; name: string; barangay: string }[]
}

const BASE = '/sk-requirements/feedback/'

export const feedbackApi = {
  me: () => apiClient.get<SenderInfo>(`${BASE}me/`).then(r => r.data),
  targets: () => apiClient.get<Targets>(`${BASE}targets/`).then(r => r.data),
  send: (form: FormData) => apiClient.post<Feedback>(BASE, form, { headers: { 'Content-Type': undefined } }).then(r => r.data),
  one: <T,>(id: number) => apiClient.get<T>(`${BASE}${id}/`).then(r => r.data),
  update: (id: number, data: { status?: FeedbackStatus; response?: string }) => apiClient.patch(`${BASE}${id}/`, data).then(r => r.data),
  remove: (id: number) => apiClient.delete(`${BASE}${id}/`),
  purge: (id: number) => apiClient.delete(`${BASE}${id}/purge/`),
  report: (id: number, data: { reason: string; description: string }) => apiClient.post<{ detail: string }>(`${BASE}${id}/report/`, data).then(r => r.data),
  updateReport: (id: number, data: { status: ReportStatus; admin_note: string }) => apiClient.patch<Report>(`/sk-requirements/feedback-reports/${id}/`, data).then(r => r.data),
}

/** The server's own words when it refuses something. */
export function refusal(error: any, fallback: string): string {
  const data = error?.response?.data
  if (!data || typeof data !== 'object') return fallback
  if (data.detail) return String(data.detail)
  return Object.values(data).flat().filter(v => typeof v === 'string').join(' ') || fallback
}
