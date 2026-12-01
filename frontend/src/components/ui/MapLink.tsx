import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { MapPin } from 'lucide-react'
import { cn } from '@/utils'

/** Every place the system shows (an event venue, a barangay, a school, a job site) opens on the map when pressed. One component, so it works the same everywhere. */

const NOT_A_PLACE = /^(online|virtual|zoom|google meet|meet|webinar|facebook live|live stream|tba|tbd|to be announced|to be determined|none|n\/a|-+)\b/i

/** The Google Maps search for a place; the area is added so a short name ("Cotta") finds the right one in Lucena City. */
export function mapsUrl(place: string, area?: string): string {
  const clean = place.replace(/\s*\(Poblacion\)/i, '').trim()
  const where = area === undefined ? 'Lucena City, Quezon, Philippines' : area      // '' means: search the place as it is
  const query = !where || /lucena|quezon/i.test(clean) ? clean : `${clean}, ${where}`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

export const isMappable = (place?: string | null): place is string => !!place && place.trim().length > 1 && !NOT_A_PLACE.test(place.trim())

interface Props {
  place?: string | null
  /** what to show (default: the place itself) */
  children?: ReactNode
  /** extra words to find it (for example the barangay of an event venue) */
  area?: string
  className?: string
  /** show the small pin in front */
  pin?: boolean
  pinSize?: number
}

export default function MapLink({ place, children, area, className, pin, pinSize = 12 }: Props) {
  const text = children ?? place
  if (!isMappable(place)) return <span className={className}>{pin && <MapPin size={pinSize} className="mr-1 inline flex-shrink-0" />}{text}</span>
  const url = mapsUrl(place, area)
  // no underline until it is pointed at (it must never fade or change colour, so it reads on dark and light backgrounds alike)
  const cls = cn('cursor-pointer underline-offset-2 transition-[text-decoration-color] hover:underline hover:decoration-1', className)
  const content = <>{pin && <MapPin size={pinSize} className="mr-1 inline flex-shrink-0" />}{text}</>
  const open = (e: MouseEvent | KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); window.open(url, '_blank', 'noopener,noreferrer') }
  // a span that acts as a link, so it is safe inside a card that is itself a link or a button
  return (
    <span role="link" tabIndex={0} title="Open on the map" aria-label={`Open ${place} on the map`} className={cls} onClick={open}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') open(e) }}>{content}</span>
  )
}
