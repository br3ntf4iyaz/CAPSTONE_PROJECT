/** An event is upcoming until it has ended. An event with no end time counts until its start. Past events are never "upcoming". */
export function isUpcomingEvent(e: { start_datetime: string; end_datetime?: string | null }): boolean {
  const end = e.end_datetime ? new Date(e.end_datetime) : new Date(e.start_datetime)
  return end.getTime() >= Date.now()
}
