import { Link } from 'react-router-dom'
import { Flag, MessagesSquare } from 'lucide-react'
import AdminHero from '@/components/ui/AdminHero'
import { CommunityFeed } from '@/portals/youth/pages/hubs/CommunityHubPage'

/**
 * The Community Feed inside the Admin Portal: the same feed every verified member uses (same posts, reactions and comments), so LYDO can follow
 * what is happening in every group. Each author shows their account type. New posts appear by themselves; they never create a notification here.
 * Reports and removals go through Community Reports (every removal is written to the Audit Log).
 */
export default function AdminCommunityPage() {
  return (
    <div className="space-y-6">
      <AdminHero eyebrow="Youth and community" title="Community Feed" icon={MessagesSquare}
        description="Everything members share, from General Youth, SK Officials and Youth Organization Leaders. Open a name or photo to see their public My Space. The feed refreshes by itself."
        actions={<Link to="/admin/community-reports" className="btn-on-dark btn-sm"><Flag size={14} /> Community Reports</Link>} />
      <CommunityFeed scope="all" hideTitle />
    </div>
  )
}
