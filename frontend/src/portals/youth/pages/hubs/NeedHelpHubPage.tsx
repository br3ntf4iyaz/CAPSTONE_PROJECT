import { useQuery } from '@tanstack/react-query'
import { MessageCircle, LifeBuoy } from 'lucide-react'
import apiClient from '@/api/client'
import HubShell, { type HubItem } from './_HubShell'
import NeedHelpExtras from './NeedHelpExtras'

interface TicketSummary { total: number; open: number; replied: number }

/** Two ways to get help: the AI assistant (the one at the bottom right) and the Help Center, which also holds the person's tickets. */
export default function NeedHelpHubPage() {
  const tickets = useQuery({
    queryKey: ['my-tickets', 'summary'],
    queryFn: () => apiClient.get<TicketSummary>('/support/tickets/my-summary/').then(r => r.data),
    staleTime: 0,
  })
  const { total = 0, open = 0, replied = 0 } = tickets.data ?? {}

  const ticketText = tickets.isLoading
    ? 'See your support tickets and the replies of LYDO.'
    : total === 0
      ? 'You have no tickets yet. When you open one, you can follow its progress and read the reply of LYDO here.'
      : `${open} open and ${replied} with a reply from LYDO, out of ${total} ticket${total === 1 ? '' : 's'}.`

  const items: HubItem[] = [
    {
      title: 'AI Assistant',
      description: 'Ask anything — youth rights, programs, scholarships, FAQs, local services. It opens the assistant at the bottom right.',
      icon: MessageCircle,
      onClick: () => window.dispatchEvent(new Event('lydop:open-chatbot')),   // the one assistant at the bottom right
      accent: 'primary',
      tone: 'violet',
    },
    {
      title: 'Help Center and tickets',
      description: `Read the frequently asked questions, open a support ticket and follow the reply of LYDO.${total > 0 ? ` ${ticketText}` : ''}`,
      icon: LifeBuoy,
      to: '/help-center',
      accent: 'neutral',
      tone: 'teal',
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
