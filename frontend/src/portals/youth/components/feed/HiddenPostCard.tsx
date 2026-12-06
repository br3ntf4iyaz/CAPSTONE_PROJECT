import { useState } from 'react'
import { Clock, Flag, Undo2 } from 'lucide-react'
import { cn } from '@/utils'
import { SNOOZE_DAYS } from './hiddenPosts'

const REASONS = ["Doesn't match my interests", 'Scam', 'Sexual', 'Disturbing', "I don't like the creator", 'Other']

/** What a post turns into after its X is pressed: why not interested, snooze the writer, report, or unhide. */
export default function HiddenPostCard({ authorName, mine, snoozed, onSnooze, onReport, onUnhide }: {
  authorName: string
  mine: boolean
  snoozed: boolean
  onSnooze: () => void
  onReport: () => void
  onUnhide: () => void
}) {
  const [reason, setReason] = useState<string | null>(null)
  const step = 'flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-[15px] font-medium text-ink-900 transition-colors hover:bg-ink-50'

  if (snoozed) {
    return (
      <div className="rounded-2xl border border-ink-200 bg-white p-4 shadow-sm sm:p-5">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-ink-900"><Clock size={18} className="shrink-0" /> {authorName} is snoozed for {SNOOZE_DAYS} days</p>
        <p className="mt-1 text-sm text-ink-500">You will not see their posts in your feed for now.</p>
        <button type="button" onClick={onUnhide} className={cn(step, 'mt-2 !px-0')}><Undo2 size={18} className="shrink-0" /> Undo</button>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-[15px] font-bold text-ink-900">Why aren't you interested?</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {REASONS.map(r => (
          <button
            key={r}
            type="button"
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
            className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors', reason === r ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-800 hover:bg-ink-200')}
          >
            {r}
          </button>
        ))}
      </div>
      {reason && <p className="mt-2 text-sm text-ink-500">Thanks for telling us. This post is hidden from your feed.</p>}

      <p className="mt-5 text-[15px] font-bold text-ink-900">Other steps you can take</p>
      <div className="mt-1">
        {!mine && <button type="button" onClick={onSnooze} className={step}><Clock size={18} className="shrink-0" /> Snooze {authorName} for {SNOOZE_DAYS} days</button>}
        {!mine && <button type="button" onClick={onReport} className={step}><Flag size={18} className="shrink-0" /> Report post</button>}
        <button type="button" onClick={onUnhide} className={step}><Undo2 size={18} className="shrink-0" /> Unhide post</button>
      </div>
    </div>
  )
}
