import { Megaphone } from 'lucide-react'
import AdminHero from '@/components/ui/AdminHero'
import SKFeedbackList from '../components/SKFeedbackList'

/** Feedback that youth sent to their barangay SK. Separate from Community Reports and from the Support Inbox. */
export default function AdminSKFeedbackPage() {
  return (
    <div className="space-y-5">
      <AdminHero eyebrow="To review" title="SK Feedback" description="Concerns, suggestions and praise that youth sent to their Sangguniang Kabataan." icon={Megaphone} />
      <SKFeedbackList />
    </div>
  )
}
