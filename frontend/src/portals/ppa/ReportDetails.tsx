import { FileText } from 'lucide-react'
import type { Submission } from '@/api/submissions'
import { formatDate } from '@/utils'
import { ActivityDone, Facts, Files } from './shared'

export const isPolicy = (s: Submission) => s.submission_type === 'policy'

export const REPORT_STATUS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700', pending: 'bg-amber-100 text-amber-800', revision_requested: 'bg-orange-100 text-orange-800',
  approved: 'bg-emerald-100 text-emerald-800', in_progress: 'bg-blue-100 text-blue-800', completion_submitted: 'bg-purple-100 text-purple-800',
  completed: 'bg-emerald-600 text-white', rejected: 'bg-red-100 text-red-700',
}

export function ReportBadge({ sub }: { sub: Submission }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ${REPORT_STATUS[sub.status] ?? 'bg-gray-100 text-gray-700'}`}>{sub.status_display}</span>
}

/** Everything a policy report, or a report of an activity without a proposal, says, with all its files. The same for the
 *  person who sent it and for LYDO. */
export default function ReportDetails({ sub }: { sub: Submission }) {
  const main = (sub as Submission & { file_url?: string | null }).file_url
  const documents = (sub.attachments ?? []).filter(a => ['main_proposal', 'supporting'].includes(a.kind))
  const completion = (sub as Submission & { completion_report_url?: string | null }).completion_report_url
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 hover:underline"><FileText size={15} /> {label}</a>
  )
  return (
    <div className="space-y-4">
      {isPolicy(sub) ? (
        <div className="card space-y-4 p-5">
          <h3 className="text-sm font-semibold text-ink-700">The policy</h3>
          <Facts items={[
            ['Type of policy', sub.policy_type || '—'], ['Date passed', sub.policy_date_passed ? formatDate(sub.policy_date_passed) : '—'],
            ['Passed by', sub.organization_name || (sub.barangay ? `SK ${sub.barangay}` : sub.submitter_type === 'sk' ? 'SK' : 'Youth Organization')],
            ['Brief description', sub.description],
          ]} />
        </div>
      ) : sub.actual_activities ? (
        <>
          <div className="card space-y-4 p-5">
            <h3 className="text-sm font-semibold text-ink-700">The activity</h3>
            <Facts items={[['Center of Participation', sub.category_display], ['ABYIP reference', sub.abyip_reference_code], ['Objectives', sub.objectives]]} />
          </div>
          <ActivityDone sub={sub} />
        </>
      ) : (
        // a report written before the activity form asked these questions
        <div className="card space-y-4 p-5">
          <h3 className="text-sm font-semibold text-ink-700">Report</h3>
          <Facts items={[
            ['Center of Participation', sub.category_display], ['Description', sub.description], ['Objectives', sub.objectives], ['Beneficiaries', sub.target_beneficiaries],
            ['Expected result', sub.expected_result], ['Venue', sub.location], ['Actual participants', sub.actual_participants], ['Outcomes', sub.outcomes_narrative], ['Note to LYDO', sub.submitter_note],
          ]} />
        </div>
      )}
      {(main || completion || documents.length > 0) && (
        <div className="card space-y-3 p-5">
          <h3 className="text-sm font-semibold text-ink-700">Documents</h3>
          <div className="flex flex-wrap gap-4">
            {main && link(main, isPolicy(sub) ? 'Policy document' : 'Monitoring report')}
            {completion && link(completion, 'Completion report')}
          </div>
          {documents.length > 0 && <Files sub={sub} kinds={['main_proposal', 'supporting']} onChange={() => {}} />}
        </div>
      )}
    </div>
  )
}
