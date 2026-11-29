import { MessageCircle, LifeBuoy, Mail } from 'lucide-react'
import HubShell, { type HubItem } from './_HubShell'
import NeedHelpExtras from './NeedHelpExtras'

const ITEMS: HubItem[] = [
  {
    title: 'AI Assistant',
    description: 'Ask anything \u2014 youth rights, programs, scholarships, FAQs, local services. Answers powered by AI.',
    icon: MessageCircle,
    to: '/chatbot',
    accent: 'primary',
    tone: 'violet',
  },
  {
    title: 'Help Center and Support',
    description: 'Stuck on something? Open a support ticket and a LYDO staffer will get back to you.',
    icon: LifeBuoy,
    to: '/help-center',
    accent: 'neutral',
    tone: 'teal',
  },
  {
    title: 'Email LYDO directly',
    description: 'For sensitive concerns or partnerships, reach the office at lydo@lucenacity.gov.ph.',
    icon: Mail,
    to: 'mailto:lydo@lucenacity.gov.ph',
    external: true,
    accent: 'neutral',
    tone: 'rose',
  },
]

export default function NeedHelpHubPage() {
  return (
    <HubShell
      eyebrow="Need help?"
      title="We've got you covered."
      description="Whatever the question — from how to register to what's a YORP — there's a way to get an answer here."
      items={ITEMS}
      footer={<NeedHelpExtras />}
    />
  )
}
