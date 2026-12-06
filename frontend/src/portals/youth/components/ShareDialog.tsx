import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Building2, ChevronDown, Globe, Search, Shield, Tag, User, X } from 'lucide-react'
import { communityApi, type CommunityPost, type PostVisibility, type TaggablePerson } from '@/api/community'
import { useAuthStore } from '@/store/authStore'
import { cn } from '@/utils'

const AUDIENCE: { value: PostVisibility; label: string; icon: React.ElementType }[] = [
  { value: 'public', label: 'Public', icon: Globe },
  { value: 'sk', label: 'SK officials only', icon: Shield },
  { value: 'org_leaders', label: 'Youth organization leaders only', icon: Building2 },
]

/**
 * Share a post to my own timeline: my name and who may see it on top, a few words, the people I tag, and Share now.
 * Only verified members can be tagged (never LYDO admins); the server checks it again.
 */
export default function ShareDialog({ post, pending, onClose, onShare }: {
  post: CommunityPost; pending: boolean; onClose: () => void; onShare: (caption: string, visibility: PostVisibility, tagged: number[]) => void
}) {
  const user = useAuthStore().user
  const [caption, setCaption] = useState('')
  const [visibility, setVisibility] = useState<PostVisibility>('public')
  const [tagging, setTagging] = useState(false)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState<TaggablePerson[]>([])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pending) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, onClose])
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 300)
    return () => window.clearTimeout(t)
  }, [search])

  const found = useQuery({
    queryKey: ['taggable', query],
    enabled: tagging && query.length >= 2,
    retry: false,
    queryFn: () => communityApi.taggable(query),
  })
  const results = (found.data ?? []).filter(p => !people.some(x => x.id === p.id))
  const available = !post.is_share || !!post.shared?.available
  const audience = AUDIENCE.find(a => a.value === visibility) ?? AUDIENCE[0]
  const AudienceIcon = audience.icon
  const initials = `${user?.first_name?.[0] ?? ''}${user?.last_name?.[0] ?? ''}`.toUpperCase() || '?'
  const avatar = (user as any)?.avatar_url as string | null | undefined
  const verifyNeeded = (found.error as any)?.response?.status === 403

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/50 sm:items-center sm:px-4" onClick={() => { if (!pending) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Share this post" onClick={e => e.stopPropagation()}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl">
        {/* me, and who may see it */}
        <div className="flex items-start gap-3">
          <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-lg font-bold text-primary-700">
            {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg font-extrabold leading-tight text-ink-900">{user?.first_name} {user?.last_name}</p>
            <label className="relative mt-1 inline-flex max-w-full items-center gap-1.5 rounded-lg bg-ink-100 py-1.5 pl-2.5 pr-2 text-sm font-bold text-ink-900 focus-within:ring-2 focus-within:ring-primary-400 hover:bg-ink-200">
              <AudienceIcon size={15} aria-hidden /> <span className="truncate">{audience.label}</span> <ChevronDown size={15} aria-hidden />
              <select aria-label="Who can see this" value={visibility} onChange={e => setVisibility(e.target.value as PostVisibility)}
                className="absolute inset-0 cursor-pointer opacity-0">
                {AUDIENCE.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </label>
          </div>
          <button type="button" onClick={onClose} disabled={pending} aria-label="Close" className="rounded-full p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><X size={20} /></button>
        </div>

        <textarea value={caption} onChange={e => setCaption(e.target.value.slice(0, 2000))} rows={3} autoFocus
          placeholder="Say something about this…"
          className="mt-4 w-full resize-none border-0 bg-transparent px-1 text-lg text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-0" />

        {people.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-ink-500">with</span>
            {people.map(p => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-primary-50 py-1 pl-3 pr-1.5 text-xs font-bold text-primary-700">
                {p.name}
                <button type="button" onClick={() => setPeople(list => list.filter(x => x.id !== p.id))} aria-label={`Remove ${p.name}`} className="rounded-full p-0.5 hover:bg-primary-100"><X size={12} /></button>
              </span>
            ))}
          </div>
        )}

        {tagging && (
          <div className="mb-3 rounded-2xl border border-ink-200 p-2">
            <label className="relative block">
              <span className="sr-only">Search a verified member to tag</span>
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} autoFocus placeholder="Tag a verified member: type a name"
                className="w-full rounded-xl border-0 bg-ink-100 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </label>
            <div className="mt-1 max-h-44 overflow-y-auto">
              {verifyNeeded ? <p className="px-2 py-2 text-xs text-amber-700">Verify your identity first to tag people.</p>
                : query.length < 2 ? <p className="px-2 py-2 text-xs text-ink-500">Type at least two letters.</p>
                  : found.isLoading ? <p className="px-2 py-2 text-xs text-ink-500">Searching…</p>
                    : results.length === 0 ? <p className="px-2 py-2 text-xs text-ink-500">No verified member by that name.</p>
                      : results.map(p => (
                        <button key={p.id} type="button" onClick={() => { setPeople(list => (list.length < 20 ? [...list, p] : list)); setSearch('') }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-primary-50">
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-xs font-bold text-primary-700">
                            {p.avatar ? <img src={p.avatar} alt="" className="h-full w-full object-cover" /> : p.name[0]}
                          </span>
                          <span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink-900">{p.name}</span><span className="block text-[11px] text-ink-500">{p.account_type}</span></span>
                        </button>
                      ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button type="button" onClick={() => setTagging(t => !t)} aria-label="Tag people" aria-pressed={tagging} title="Tag people"
            className={cn('relative inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-600 hover:bg-ink-100', tagging && 'bg-primary-50 text-primary-700')}>
            <User size={24} aria-hidden />
            <Tag size={13} aria-hidden className="absolute bottom-2 right-1.5 fill-current" />
          </button>
          <button type="button" onClick={() => onShare(caption.trim(), visibility, people.map(p => p.id))} disabled={pending || !available}
            className="rounded-xl bg-[#0866ff] px-8 py-3 text-base font-bold text-white transition hover:bg-[#0757d9] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866ff] focus-visible:ring-offset-2">
            {pending ? 'Sharing…' : 'Share now'}
          </button>
        </div>
      </div>
    </div>
  )
}
