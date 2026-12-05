/** An event is upcoming until it has ended. An event with no end time counts until its start. Past events are never "upcoming". */
export function isUpcomingEvent(e: { start_datetime: string; end_datetime?: string | null }): boolean {
  const end = e.end_datetime ? new Date(e.end_datetime) : new Date(e.start_datetime)
  return end.getTime() >= Date.now()
}

/** The colour of each kind of event, the same wherever events are listed. */
export const EVENT_TYPE_COLORS: Record<string, string> = {
  webinar:      'badge-blue',
  town_hall:    'badge-purple',
  workshop:     'badge-green',
  consultation: 'badge-yellow',
  training:     'badge-blue',
  other:        'badge-gray',
}
