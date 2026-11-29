import { useQuery } from '@tanstack/react-query'
import { MessageCircle, LifeBuoy, Ticket } from 'lucide-react'
import apiClient from '@/api/client'
import { toArray } from '@/utils'
import HubShell, { type HubItem } from './_HubShell'
import NeedHelpExtras from './NeedHelpExtras'

interface TicketRow { id: number; status: string; admin_response: string }

/** Three ways to get help. The third one shows where the person's own tickets stand, so it is never a repeat of the Contact card below. */
export default function NeedHelpHubPage() {
  const tickets = useQuery({
    queryKey: ['my-tickets'],
    queryFn: () => apiClient.get('/support/tickets/').then(r => toArray<TicketRow>(r.data)),
    staleTime: 0,
  })
  const rows = tickets.data ?? []
  const open = rows.filter(t => t.status === 'open' || t.status === 'in_progress').length
  const replied = rows.filter(t => (t.admin_response ?? '').trim() !== '').length

  const ticketText = tickets.isLoading
    ? 'See your support tickets and the replies of LYDO.'
    : rows.length === 0
      ? 'You have no tickets yet. When you open one, you can follow its progress and read the reply of LYDO here.'
      : `${open} open and ${replied} with a reply from LYDO, out of ${rows.length} ticket${rows.length === 1 ? '' : 's'}.`

  const items: HubItem[] = [
    {
      title: 'AI Assistant',
      description: 'Ask anything — youth rights, programs, scholarships, FAQs, local services. Answers powered by AI.',
      icon: MessageCircle,
      to: '/chatbot',
      accent: 'primary',
      tone: 'violet',
    },
    {
      title: 'Help Center and Support',
      description: 'Read the frequently asked questions, or open a support ticket and a LYDO staffer will get back to you.',
      icon: LifeBuoy,
      to: '/help-center',
      accent: 'neutral',
      tone: 'teal',
    },
    {
      title: 'My support tickets',
      description: ticketText,
      icon: Ticket,
      to: '/help-center#my-concerns',
      accent: 'neutral',
      tone: 'amber',
      badge: open > 0 ? `${open} open` : undefined,
    },
  ]

  return (
    <HubShell
      eyebrow="Need help?"
      title="We've got you covered."
      description="Whatever the question — from how to register to what's a YORP — there's a way to get an answer here."
      items={items}
      footer={<NeedHelpExtras />}
    />
  )
}
