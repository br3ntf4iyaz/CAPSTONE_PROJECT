import { ChevronLeft, ChevronRight } from 'lucide-react'
import apiClient from '@/api/client'

export const PAGE_SIZE = 20   // the same as PAGE_SIZE of the server (config/settings.py)

export interface Page<T> { results: T[]; count: number; gone?: boolean }

/** One page of a list. `gone` means the page no longer exists (its last rows were just removed). */
export async function fetchPage<T>(url: string, page: number, params: Record<string, string> = {}): Promise<Page<T>> {
  try {
    const { data } = await apiClient.get(url, { params: { ...params, page } })
    return Array.isArray(data) ? { results: data, count: data.length } : { results: data.results ?? [], count: data.count ?? 0 }
  } catch (e: any) {
    if (page > 1 && e.response?.status === 404) return { results: [], count: 0, gone: true }
    throw e
  }
}

/** Previous / Next under a list. Shows nothing while everything fits on one page. */
export default function Pager({ page, count, onChange, disabled }: { page: number; count: number; onChange: (page: number) => void; disabled?: boolean }) {
  const pages = Math.ceil(count / PAGE_SIZE)
  if (pages <= 1) return null
  const button = 'inline-flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-semibold text-primary-700 transition-colors hover:bg-paper-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-2 pt-1">
      <p className="text-sm text-ink-500">Page {page} of {pages} ({count.toLocaleString()} total)</p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onChange(page - 1)} disabled={disabled || page <= 1} className={button}>
          <ChevronLeft size={14} /> Previous
        </button>
        <button type="button" onClick={() => onChange(page + 1)} disabled={disabled || page >= pages} className={button}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </nav>
  )
}
