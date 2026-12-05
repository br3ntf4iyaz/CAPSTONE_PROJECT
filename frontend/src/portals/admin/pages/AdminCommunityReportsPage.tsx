import { useState } from 'react'
import { VideoPlayer } from '@/components/ui/Video'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Flag, CheckCircle2, EyeOff, Trash2, MessageSquare, FileImage, UserRound } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { cn, toArray, timeAgo } from '@/utils'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import { confirmDialog } from '@/components/ui/ConfirmDialog'

interface Report {
  id: number
  kind: 'post' | 'comment'
  reason: string
  reason_label: string
  details: string
  status: 'open' | 'dismissed' | 'actioned'
  created_at: string
  reporter_name: string
  target_author: string
  target_excerpt: string
  post_id: number | null
  comment_id: number | null
  content: string
  images: string[]
  video_url?: string | null
  video_link?: string
  content_gone: boolean
  same_target_open: number
  resolved_at: string | null
  resolved_by_name: string
  resolution_note: string
}

const REASON_TONE: Record<string, string> = {
  privacy_minor: 'bg-red-100 text-red-700',
  harassment: 'bg-orange-100 text-orange-700',
  inappropriate: 'bg-amber-100 text-amber-800',
  spam: 'bg-sky-100 text-sky-700',
  other: 'bg-ink-100 text-ink-700',
}

function apiError(e: any, fallback: string) {
  const d = e?.response?.data
  return d && typeof d !== 'string' && d.detail ? String(d.detail) : fallback
}

/** The queue of posts and comments that members reported. LYDO removes the content or dismisses the report. */
export default function AdminCommunityReportsPage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'open' | 'settled'>('open')

  const open = useQuery<Report[]>({ queryKey: ['community-reports', 'open'], queryFn: () => apiClient.get('/community/reports/', { params: { status: 'open' } }).then(r => toArray<Report>(r.data)), refetchInterval: 30_000 })
  const dismissed = useQuery<Report[]>({ queryKey: ['community-reports', 'dismissed'], queryFn: () => apiClient.get('/community/reports/', { params: { status: 'dismissed' } }).then(r => toArray<Report>(r.data)), enabled: tab === 'settled' })
  const actioned = useQuery<Report[]>({ queryKey: ['community-reports', 'actioned'], queryFn: () => apiClient.get('/community/reports/', { params: { status: 'actioned' } }).then(r => toArray<Report>(r.data)), enabled: tab === 'settled' })

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'dismiss' | 'remove' }) => apiClient.post(`/community/reports/${id}/resolve/`, { action }),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['community-reports'] })
      qc.invalidateQueries({ queryKey: ['community-posts'] })
      qc.invalidateQueries({ queryKey: ['admin-todo'] })
      qc.invalidateQueries({ queryKey: ['admin-nav-counts'] })
      toast.success(v.action === 'remove' ? 'Removed. The writer was told.' : 'Report dismissed.')
    },
    onError: (e) => toast.error(apiError(e, 'Could not settle the report.')),
  })

  const settled = [...(dismissed.data ?? []), ...(actioned.data ?? [])].sort((a, b) => (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''))
  const rows = tab === 'open' ? open.data ?? [] : settled
  const loading = tab === 'open' ? open.isLoading : dismissed.isLoading || actioned.isLoading

  const decide = async (r: Report, action: 'dismiss' | 'remove') => {
    const isPost = r.kind === 'post'
    const ok = action === 'dismiss'
      ? await confirmDialog({ title: 'Dismiss this report?', description: 'The post stays as it is. Use this when you looked and found no problem.', confirmLabel: 'Dismiss', tone: 'primary' })
      : await confirmDialog({
        title: isPost ? 'Delete this post for good?' : 'Hide this comment?',
        description: isPost
          ? `The post by ${r.target_author} and its photos are deleted permanently. The writer is told it was removed, never who reported it.`
          : `The comment by ${r.target_author} is hidden from everybody. It stays in the database. The writer is told, never who reported it.`,
        confirmLabel: isPost ? 'Delete post' : 'Hide comment',
        tone: 'danger',
      })
    if (ok) resolve.mutate({ id: r.id, action })
  }

  return (
    <div className="space-y-5">
      <PageHero compact eyebrow="To review" title="Community Reports" description="Posts and comments that members reported. Look at each one, then remove it or dismiss the report." icon={Flag}>
        <HeroPill><Flag size={15} className="text-accent-300" /> {(open.data ?? []).length} open</HeroPill>
      </PageHero>

      <div className="flex gap-2">
        {(['open', 'settled'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={cn('rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors', tab === t ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-primary-300')}>
            {t === 'open' ? `Open (${(open.data ?? []).length})` : 'Settled'}
          </button>
        ))}
      </div>

      {loading ? <PageSpinner /> : rows.length === 0 ? (
        <EmptyState icon={CheckCircle2} title={tab === 'open' ? 'Nothing to review' : 'Nothing settled yet'}
          description={tab === 'open' ? 'When a member reports a post or a comment, it shows up here.' : 'Reports you settle are kept here as a record.'} className="py-12" />
      ) : (
        <div className="space-y-4">
          {rows.map(r => (
            <article key={r.id} className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', REASON_TONE[r.reason] ?? REASON_TONE.other)}>{r.reason_label}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                  {r.kind === 'post' ? <FileImage size={12} /> : <MessageSquare size={12} />} {r.kind === 'post' ? 'Post' : 'Comment'}
                </span>
                {r.status === 'open' && r.same_target_open > 1 && (
                  <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white">{r.same_target_open} members reported this</span>
                )}
                <span className="ml-auto text-xs text-ink-400">{timeAgo(r.created_at)}</span>
              </div>

              <div className="mt-3 rounded-xl border border-ink-100 bg-paper-50 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-500"><UserRound size={12} /> Written by {r.target_author || 'a deleted account'}</p>
                {r.content_gone ? (
                  <p className="mt-1.5 text-sm italic text-ink-500">{r.target_excerpt ? `“${r.target_excerpt}” ` : ''}(this content no longer exists)</p>
                ) : (
                  <>
                    {r.content && <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-800">{r.content}</p>}
                    {r.video_url && <VideoPlayer src={r.video_url} className="mt-3 max-h-64 max-w-md rounded-lg" />}
                    {r.video_link && <a href={r.video_link} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all text-xs font-semibold text-primary-700 underline">Linked video: {r.video_link}</a>}
                    {r.images.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {r.images.map(u => <a key={u} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt="Photo in the reported post" className="h-24 w-24 rounded-lg object-cover ring-1 ring-ink-200" /></a>)}
                      </div>
                    )}
                  </>
                )}
              </div>

              <p className="mt-3 text-xs text-ink-500">
                Reported by <span className="font-semibold text-ink-700">{r.reporter_name}</span>
                {r.details && <> · “{r.details}”</>}
              </p>

              {r.status === 'open' ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {!r.content_gone && (
                    <button onClick={() => decide(r, 'remove')} disabled={resolve.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
                      {r.kind === 'post' ? <><Trash2 size={14} /> Delete post</> : <><EyeOff size={14} /> Hide comment</>}
                    </button>
                  )}
                  <button onClick={() => decide(r, 'dismiss')} disabled={resolve.isPending} className="btn-secondary btn-sm">Dismiss report</button>
                </div>
              ) : (
                <p className={cn('mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold', r.status === 'actioned' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700')}>
                  <CheckCircle2 size={13} /> {r.status === 'actioned' ? (r.kind === 'post' ? 'Post deleted' : 'Comment hidden') : 'Dismissed, no problem found'}
                  {r.resolved_by_name && <> by {r.resolved_by_name}</>}{r.resolved_at && <> · {timeAgo(r.resolved_at)}</>}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
