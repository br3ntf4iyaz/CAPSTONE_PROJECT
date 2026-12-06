/** The date tile used everywhere in the youth portal: a white card with a red band on top showing the short month and the day in big dark letters (same look as "Happening Soon" in the Community feed). It scales with sizeClass. */
export default function CalendarIcon({ date, className = 'hidden sm:flex', sizeClass = 'w-14 h-14 rounded-2xl' }: { date: Date; className?: string; sizeClass?: string }) {
  const month = date.toLocaleString('en-US', { month: 'short' }).toUpperCase()
  const day = date.getDate()
  return (
    <span className={`${className} shrink-0 items-center justify-center overflow-hidden bg-white shadow ring-1 ring-ink-100 ${sizeClass}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full" role="img" aria-label={`${month} ${day}`} xmlns="http://www.w3.org/2000/svg">
        <rect width="100" height="100" fill="#ffffff" />
        {/* red header with the month */}
        <rect width="100" height="34" fill="#ef4444" />
        <text x="50" y="25" textAnchor="middle" fontSize="21" fontWeight="800" fill="#ffffff" fontFamily="inherit" letterSpacing="1">{month}</text>
        {/* the day */}
        <text x="50" y="82" textAnchor="middle" fontSize="44" fontWeight="800" fill="#0f172a" fontFamily="inherit">{day}</text>
      </svg>
    </span>
  )
}
