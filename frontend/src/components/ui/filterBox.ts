import { cn } from '@/utils'

/** Filter choices drawn as separate coloured boxes, so it is plain they can be pressed: [resting and hover, chosen]. */
const TONES = {
  blue: ['border-primary-200 bg-primary-50 text-primary-800 hover:border-primary-600 hover:bg-primary-100', 'border-primary-700 bg-primary-700 text-white ring-2 ring-primary-200'],
  sky: ['border-sky-200 bg-sky-50 text-sky-800 hover:border-sky-600 hover:bg-sky-100', 'border-sky-700 bg-sky-700 text-white ring-2 ring-sky-200'],
  amber: ['border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-500 hover:bg-amber-100', 'border-amber-700 bg-amber-700 text-white ring-2 ring-amber-200'],
  orange: ['border-orange-200 bg-orange-50 text-orange-900 hover:border-orange-500 hover:bg-orange-100', 'border-orange-700 bg-orange-700 text-white ring-2 ring-orange-200'],
  green: ['border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-600 hover:bg-emerald-100', 'border-emerald-700 bg-emerald-700 text-white ring-2 ring-emerald-200'],
  violet: ['border-violet-200 bg-violet-50 text-violet-800 hover:border-violet-600 hover:bg-violet-100', 'border-violet-700 bg-violet-700 text-white ring-2 ring-violet-200'],
  red: ['border-red-200 bg-red-50 text-red-700 hover:border-red-600 hover:bg-red-100', 'border-red-700 bg-red-700 text-white ring-2 ring-red-200'],
  slate: ['border-slate-300 bg-slate-100 text-slate-800 hover:border-slate-600 hover:bg-slate-200', 'border-slate-700 bg-slate-700 text-white ring-2 ring-slate-300'],
} as const

export type FilterTone = keyof typeof TONES

export const filterBox = (tone: FilterTone, chosen: boolean) => cn(
  'inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600',
  TONES[tone][chosen ? 1 : 0],
)
