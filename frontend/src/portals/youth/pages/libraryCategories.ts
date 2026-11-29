/** The look of the categories of the Resource Library: ONE source, used by the tiles of the Home page, the filter tabs of the library and the pill of every card, so they never differ. */

/** The emoji of each category (the same on the Home page and in the library). */
export const CATEGORY_EMOJI: Record<string, string> = {
  all: '📚',
  legal: '⚖️',
  governance: '🏛️',
  education: '🎓',
  health: '❤️',
  financial: '💡',
  leadership: '🌟',
  other: '📄',
}

/** The color of a tab or tile: the same tint on the Home page and in the library. */
export const TAB_TONES: Record<string, string> = {
  legal:      'bg-blue-100 text-blue-800 border-blue-300 hover:bg-blue-200 hover:border-blue-500 ring-blue-400',
  governance: 'bg-violet-100 text-violet-800 border-violet-300 hover:bg-violet-200 hover:border-violet-500 ring-violet-400',
  education:  'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200 hover:border-emerald-500 ring-emerald-400',
  health:     'bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-200 hover:border-rose-500 ring-rose-400',
  financial:  'bg-teal-100 text-teal-800 border-teal-300 hover:bg-teal-200 hover:border-teal-500 ring-teal-400',
  leadership: 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200 hover:border-amber-500 ring-amber-400',
  other:      'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200 hover:border-gray-400 ring-gray-300',
}

/** The pill of a category on a card: the same hue as its tab. */
export const PILL_TONES: Record<string, { color: string; bg: string }> = {
  legal:      { color: 'text-blue-800',    bg: 'bg-blue-100' },
  governance: { color: 'text-violet-800',  bg: 'bg-violet-100' },
  education:  { color: 'text-emerald-800', bg: 'bg-emerald-100' },
  health:     { color: 'text-rose-800',    bg: 'bg-rose-100' },
  financial:  { color: 'text-teal-800',    bg: 'bg-teal-100' },
  leadership: { color: 'text-amber-800',   bg: 'bg-amber-100' },
  other:      { color: 'text-gray-700',    bg: 'bg-gray-100' },
}

/** The categories shown on the Home page, in this order. */
export const HOME_CATEGORIES = [
  { key: 'legal',      label: 'Laws & Acts' },
  { key: 'governance', label: 'Governance' },
  { key: 'education',  label: 'Education' },
  { key: 'health',     label: 'Health' },
  { key: 'leadership', label: 'Leadership' },
  { key: 'financial',  label: 'Financial' },
] as const
