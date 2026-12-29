import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { cn } from '@/utils'

// ── Types ──────────────────────────────────────────────────────────────────────

type MEStatus = 'yes' | 'partial' | 'no'

interface MERecord {
  id: number; barangay: string; barangay_display: string; year: number
  me1_ppa: MEStatus; me1_gap: MEStatus; me2_policies: MEStatus; updated_at: string
}

// ── Status cycle helpers ────────────────────────────────────────────────────────

const ME_CYCLE: MEStatus[] = ['no', 'partial', 'yes']

function nextME(s: MEStatus): MEStatus { return ME_CYCLE[(ME_CYCLE.indexOf(s) + 1) % ME_CYCLE.length] }

type MEField = 'me1_ppa' | 'me1_gap' | 'me2_policies'

const ME_COLUMNS: Record<MEField, string> = { me1_ppa: 'ME 1 – PPAs', me1_gap: 'ME 1 – GAP', me2_policies: 'ME 2 Policies' }

// ── Cell renderers ──────────────────────────────────────────────────────────────

function MECell({ status, onClick, loading }: { status: MEStatus; onClick: () => void; loading?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className={cn(
        'w-12 h-8 mx-auto rounded flex items-center justify-center text-lg font-bold transition-all',
        status === 'yes' && 'bg-green-500 hover:bg-green-600',
        status === 'partial' && 'bg-yellow-400 hover:bg-yellow-500',
        status === 'no' && 'bg-red-500 hover:bg-red-600',
        loading && 'opacity-50 cursor-not-allowed',
      )}
      title={`Click to change (current: ${status})`}
    >
      {status === 'yes' && <span className="text-white text-sm">✓</span>}
      {status === 'partial' && <span className="text-white text-xs font-bold">½</span>}
      {status === 'no' && <span className="text-white text-sm">✗</span>}
    </button>
  )
}

// ── Confirmation before changing a status ───────────────────────────────────────

interface StatusOption<T extends string> { value: T; label: string; dot: string }

const ME_OPTIONS: StatusOption<MEStatus>[] = [
  { value: 'yes', label: 'Encoded', dot: 'bg-green-500' },
  { value: 'partial', label: 'Partial', dot: 'bg-yellow-400' },
  { value: 'no', label: 'Not encoded', dot: 'bg-red-500' },
]
/** Asks the admin to pick and confirm the new status, so a stray click never changes a record. */
function StatusChangeDialog<T extends string>({ barangay, column, options, current, suggested, busy, onCancel, onConfirm }: {
  barangay: string; column: string; options: StatusOption<T>[]
  current: T; suggested: T; busy?: boolean
  onCancel: () => void; onConfirm: (to: T) => void
}) {
  const [selected, setSelected] = useState<T>(suggested)
  const label = (v: T) => options.find(o => o.value === v)?.label ?? v

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div
        role="dialog" aria-modal="true" aria-labelledby="status-change-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <h2 id="status-change-title" className="font-display text-lg font-extrabold text-ink-900">Change status?</h2>

        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-ink-50 px-4 py-3 text-sm">
          <dt className="text-ink-500">Barangay</dt><dd className="min-w-0 break-words font-semibold text-ink-900">{barangay}</dd>
          <dt className="text-ink-500">Requirement</dt><dd className="min-w-0 break-words font-semibold text-ink-900">{column}</dd>
          <dt className="text-ink-500">Current status</dt><dd className="min-w-0 font-semibold text-ink-900">{label(current)}</dd>
        </dl>

        <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink-500">Choose the new status</p>
        <div className="mt-2 space-y-2" role="radiogroup" aria-label="New status">
          {options.map(o => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected === o.value}
              onClick={() => setSelected(o.value)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left text-sm transition-colors',
                selected === o.value ? 'border-primary-600 bg-primary-50 font-semibold text-primary-900' : 'border-ink-200 hover:bg-ink-50',
              )}
            >
              <span className={cn('h-3 w-3 shrink-0 rounded-full', o.dot)} />
              <span className="min-w-0 flex-1">{o.label}</span>
              {o.value === current && <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-500">current</span>}
              {selected === o.value && <span aria-hidden className="shrink-0 text-primary-700">&#10003;</span>}
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="btn-secondary">Cancel</button>
          <button
            type="button"
            onClick={() => onConfirm(selected)}
            disabled={busy || selected === current}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Saving…' : `Change to ${label(selected)}`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Tab: ME Portal ─────────────────────────────────────────────────────────────

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: any) => `"${String(v).replace(/"/g, '""')}"`
  const csv = [headers, ...rows].map(r => r.map(escape).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

function MEPortalTab({ year }: { year: number }) {
  const qc = useQueryClient()

  const { data: records = [], isLoading } = useQuery<MERecord[]>({
    queryKey: ['sk-me', year],
    queryFn: () => apiClient.get(`/compliance/sk-me/?year=${year}`).then(r => {
      const d = r.data; return Array.isArray(d) ? d : (d.results ?? [])
    }),
  })

  const [saving, setSaving] = useState<number | null>(null)
  const [pending, setPending] = useState<{ record: MERecord; field: MEField } | null>(null)

  const exportCSV = () => {
    downloadCSV(
      `me-portal-${year}.csv`,
      ['Barangay', 'ME 1 – PPAs', 'ME 1 – GAP', 'ME 2 Policies'],
      records.map(r => [r.barangay_display, r.me1_ppa, r.me1_gap, r.me2_policies]),
    )
  }

  async function updateCell(record: MERecord, field: MEField, newVal: MEStatus) {
    setSaving(record.id)
    try {
      await apiClient.patch(`/compliance/sk-me/${record.id}/`, { [field]: newVal })
      await qc.invalidateQueries({ queryKey: ['sk-me', year] })
      setPending(null)
    } catch { toast.error('Failed to update') }
    finally { setSaving(null) }
  }

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 text-xs">
          <div className="w-4 h-4 rounded bg-green-500" /> <span>Encoded (Yes)</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="w-4 h-4 rounded bg-yellow-400" /> <span>Partial</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="w-4 h-4 rounded bg-red-500" /> <span>Not Encoded (No)</span>
        </div>
        <span className="text-xs text-ink-400 ml-2">Click a cell to change its status (you will be asked to confirm)</span>
        <button onClick={exportCSV} className="ml-auto btn-secondary btn-sm text-xs flex items-center gap-1">
          <Download size={12} /> Export CSV
        </button>
      </div>
      {pending && (
        <StatusChangeDialog
          barangay={pending.record.barangay_display} column={ME_COLUMNS[pending.field]}
          options={ME_OPTIONS} current={pending.record[pending.field]} suggested={nextME(pending.record[pending.field])}
          busy={saving === pending.record.id}
          onCancel={() => setPending(null)} onConfirm={to => updateCell(pending.record, pending.field, to)}
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 px-3 py-2 text-left font-bold w-40">BARANGAY</th>
              <th className="border border-gray-300 px-3 py-2 text-center font-bold">ME 1 – PPAs<br/><span className="font-normal text-xs">(Programs, Projects, Activities)</span></th>
              <th className="border border-gray-300 px-3 py-2 text-center font-bold">ME 1 – GAP<br/><span className="font-normal text-xs">(General Administration Program)</span></th>
              <th className="border border-gray-300 px-3 py-2 text-center font-bold">ME 2<br/><span className="font-normal text-xs">POLICIES</span></th>
            </tr>
          </thead>
          <tbody>
            {records.map(r => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="border border-gray-300 px-3 py-1 font-semibold text-xs">{r.barangay_display}</td>
                <td className="border border-gray-300 px-2 py-1 w-28">
                  <MECell status={r.me1_ppa} onClick={() => setPending({ record: r, field: 'me1_ppa' })} loading={saving === r.id} />
                </td>
                <td className="border border-gray-300 px-2 py-1 w-28">
                  <MECell status={r.me1_gap} onClick={() => setPending({ record: r, field: 'me1_gap' })} loading={saving === r.id} />
                </td>
                <td className="border border-gray-300 px-2 py-1 w-28">
                  <MECell status={r.me2_policies} onClick={() => setPending({ record: r, field: 'me2_policies' })} loading={saving === r.id} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Page root ────────────────────────────────────────────────────────────────

/** LYDO's own encoding of the ME Portal. What the SK submits, and its verification, are in Monitoring: nothing is logged twice here. */
export default function AdminSKTrackerPage({ embedded = false }: { embedded?: boolean }) {
  const [year, setYear] = useState(new Date().getFullYear())
  const Heading = embedded ? 'h2' : 'h1'

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <Heading className={embedded ? 'text-lg font-bold text-gray-900' : 'page-title'}>ME Portal encoding</Heading>
          <p className="text-sm text-gray-500">LYDO marks each barangay by hand. It is not part of the compliance percentage.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setYear(y => y - 1)} aria-label="Previous year" className="btn-secondary btn-sm p-1.5"><ChevronLeft size={14} /></button>
          <span className="text-sm font-semibold w-12 text-center">{year}</span>
          <button onClick={() => setYear(y => y + 1)} aria-label="Next year" className="btn-secondary btn-sm p-1.5"><ChevronRight size={14} /></button>
        </div>
      </div>

      <MEPortalTab year={year} />
    </div>
  )
}
