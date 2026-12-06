import { countOf, plural } from '@/utils/plural'
import { FeedVideo, UploadProgress, VideoPicker, uploadPercent } from '@/components/ui/Video'
import LinkedVideo, { VideoLinkField } from '@/components/ui/LinkedVideo'
import { StickerImage } from '@/components/stickers'
import CommentComposer, { type CommentDraft } from '../../components/feed/CommentComposer'
import CommentMedia from '../../components/feed/CommentMedia'
import { useCloseOnScroll } from '@/hooks/useCloseOnScroll'
import { requireSignIn } from '@/utils/requireSignIn'
import ShareDialog from '../../components/ShareDialog'
import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  Users, Building2, ArrowRight, MapPin, CheckCircle2,
  TrendingUp, Shield, Heart, Pin, ImagePlus, X, MessageSquare,
  ChevronLeft, ChevronRight, Trash2, Trophy, MoreVertical, EyeOff, Eye, CornerDownRight, Flag, Pencil, ShieldAlert,
  Globe, Share2, Bookmark, BookmarkCheck, Lock, Check, MessageCircle, Ban, } from 'lucide-react'
import MapLink from '@/components/ui/MapLink'
import { compliancePercent, complianceTile } from '@/components/ui/ComplianceBadge'
import apiClient from '@/api/client'
import { communityApi } from '@/api/community'
import { LikeButton, ReactionSummary, ACTION_PLAIN, ACTION_PLAIN_ICON, ShareArrow, shortCount, REACTIONS, REACTION_BY_KEY, type ReactionKey } from '../../components/Reactions'
import { useHiddenPosts } from '../../components/feed/hiddenPosts'
import HiddenPostCard from '../../components/feed/HiddenPostCard'
import type { CommunityPost, CommunityPostImage, CommunityPostPage, CommunityComment, CommunityReactor, PostVisibility, SharedPost } from '@/api/community'
import { useAuthStore } from '@/store/authStore'
import ReportDialog from '../../components/ReportDialog'
import PhotoOrganizer, { type PhotoItem } from '../../components/PhotoOrganizer'
import { cn, toArray, timeAgo } from '@/utils'
import { accentOf } from '../../orgAccent'
import FeedStage from '../../components/feed/FeedStage'
import ReactionBurst from '../../components/feed/ReactionBurst'

interface YouthOrg {
  id: number
  name: string
  classification: string
  barangay: string
  is_compliant: boolean
  logo_url: string | null
  accent?: string
}

interface SKBarangay {
  id: number
  barangay_name: string
  submitted_count: number
  pending_count: number
  overdue_count: number
}

const CLASS_COLORS: Record<string, string> = {
  school_based:    'bg-blue-100 text-blue-800',
  community_based: 'bg-green-100 text-green-800',
  faith_based:     'bg-purple-100 text-purple-800',
}
const CLASS_LABELS: Record<string, string> = {
  school_based:    'School-Based',
  community_based: 'Community-Based',
  faith_based:     'Faith-Based',
}

/** Prefer the server's explanation (too long, bad image...) over a generic message. */
function serverMsg(e: any, fallback: string): string {
  const d = e?.response?.data
  if (!d || typeof d === 'string') return fallback
  if (d.detail) return String(d.detail)
  const first = Object.values(d).flat()[0]
  return first ? String(first) : fallback
}

/** Where a person's photo or name leads: their own My Space, or the public My Space of somebody else (each portal has its own pages). */
export function profilePath(userId: number | undefined, isOwn: boolean, admin: boolean) {
  if (isOwn || !userId) return admin ? '/admin/my-space' : '/profile'
  return admin ? `/admin/people/${userId}` : `/people/${userId}`
}

/** An error from the server. Reacting and commenting need a verified account: then the message comes with a way to verify. */
function failToast(e: any, fallback: string) {
  if (e?.response?.data?.code === 'verify_first') {
    toast.error(
      t => (
        <span className="text-sm">
          {String(e.response.data.detail)}{' '}
          <a href="/verify-identity" onClick={() => toast.dismiss(t.id)} className="font-bold underline">Verify my identity</a>
        </span>
      ),
      { duration: 9000 },
    )
    return
  }
  toast.error(serverMsg(e, fallback))
}

// No everyday limit for a person; the server only keeps a safety net of the same size.
const MAX_PHOTOS = 50

/** The words of the post box, for who is writing: an SK Official speaks for the council, a youth organization leader for the organization. */
function composerWords(user: { role?: string; youth_type?: string } | null | undefined) {
  if (user?.role === 'lgu_admin' || user?.role === 'super_admin') return { prompt: 'Share an announcement or update from LYDO...', placeholder: 'What would you like to share with the youth of Lucena?' }
  if (user?.youth_type === 'sk') return { prompt: "Share what your SK council is doing...", placeholder: 'What has your SK accomplished or planned for the youth of your barangay?' }
  if (user?.youth_type === 'youth_org_leader') return { prompt: "Share your organization's accomplishments...", placeholder: 'What has your organization accomplished?' }
  return { prompt: "What's new? Share something with the community...", placeholder: 'What would you like to share with the youth of Lucena?' }
}

/** Sends a report to LYDO. Resolves when it was received (or was already sent before), so the dialog can close. */
async function sendReport(postId: number, commentId: number | null, reason: string, details: string): Promise<boolean> {
  try {
    const url = commentId ? `/community/posts/${postId}/comments/${commentId}/report/` : `/community/posts/${postId}/report/`
    const r = await apiClient.post(url, { reason, details })
    toast.success(r.data?.detail ?? 'Thank you. LYDO will look at your report.')
    return true
  } catch (e: any) {
    toast.error(serverMsg(e, 'Could not send the report. Try again.'))
    return e?.response?.status === 409   // already reported: nothing more to do
  }
}

export type FeedScope = 'all' | 'mine' | 'saved'

/** The Community Feed. scope 'all' is the whole feed; 'mine' is the timeline of My Space (what I wrote and shared); 'saved' is what I saved. */
export function CommunityFeed({ scope = 'all', authorId, title = 'Community Feed', hideTitle = false }: { scope?: FeedScope; authorId?: number; title?: string; hideTitle?: boolean }) {
  const auth = useAuthStore()
  const queryClient = useQueryClient()

  const [postContent, setPostContent] = useState('')
  const [postImages, setPostImages] = useState<File[]>([])
  const [showPostForm, setShowPostForm] = useState(false)
  const [selectedBarangay, setSelectedBarangay] = useState<string | null>(null)
  const [barangayOptions, setBarangayOptions] = useState<string[]>([])
  const [commentsOfId, setCommentsOfId] = useState<number | null>(null)   // the post whose comments are open in the dialog
  const hidden = useHiddenPosts(auth.user?.id)
  const [panels, setPanels] = useState<Record<number, { snoozed: boolean }>>({})   // posts that show "Why aren't you interested?" until the page is left
  const [editingPostId, setEditingPostId] = useState<number | null>(null)
  const [postToDelete, setPostToDelete] = useState<number | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editPhotos, setEditPhotos] = useState<PhotoItem[]>([])
  const [reactorsPostId, setReactorsPostId] = useState<number | null>(null)
  const [reportPostId, setReportPostId] = useState<number | null>(null)
  const composerText = composerWords(auth.user as any)
  const [burst, setBurst] = useState<{ post: number; emoji: string; n: number } | null>(null)
  const endBurst = useCallback(() => setBurst(null), [])
  const [photosOk, setPhotosOk] = useState(false)   // the person confirmed they may share the photos
  const [postVisibility, setPostVisibility] = useState<PostVisibility>('public')   // who may see the new post
  const [shareOf, setShareOf] = useState<CommunityPost | null>(null)
  const [privacyOf, setPrivacyOf] = useState<CommunityPost | null>(null)

  // A notification opens the feed at  /community?post=ID&comment=ID : show and highlight that post
  const [searchParams, setSearchParams] = useSearchParams()
  const linkedPostId = scope === 'all' ? (Number(searchParams.get('post')) || null) : null
  const linkedCommentId = Number(searchParams.get('comment')) || null

  const sentinelRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // One preview URL and one stable key per chosen photo, so a photo keeps its tile when the order changes
  const previews = useRef(new Map<File, { key: string; url: string }>())
  const previewOf = (f: File) => {
    let p = previews.current.get(f)
    if (!p) { p = { key: `c${previews.current.size}-${f.name}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`, url: URL.createObjectURL(f) }; previews.current.set(f, p) }
    return p
  }
  useEffect(() => {
    // previews of photos that were removed are released
    previews.current.forEach((p, f) => { if (!postImages.includes(f)) { URL.revokeObjectURL(p.url); previews.current.delete(f) } })
  }, [postImages])
  useEffect(() => () => { previews.current.forEach(p => URL.revokeObjectURL(p.url)) }, [])

  const {
    data: postsData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<CommunityPostPage>({
    queryKey: ['community-posts', selectedBarangay, scope, authorId ?? null],
    queryFn: ({ pageParam }) =>
      communityApi.list(pageParam as number, selectedBarangay ?? undefined, scope === 'all' ? undefined : scope, authorId),
    getNextPageParam: (last, pages) => last.next ? pages.length + 1 : undefined,
    initialPageParam: 1,
    refetchInterval: 10000, // new reactions and comments show up without a manual refresh
  })

  const loadedPosts = useMemo(() => postsData?.pages.flatMap(p => p.results) ?? [], [postsData])

  const { data: linkedPost, isError: linkedMissing } = useQuery<CommunityPost>({
    queryKey: ['community-post', linkedPostId],
    queryFn: () => communityApi.get(linkedPostId as number),
    enabled: !!linkedPostId && scope === 'all',
    retry: false,
    refetchInterval: 10000,
  })
  // the post a notification points to is always shown, even when it is not in the pages loaded so far
  const allPosts = useMemo(
    () => (linkedPost && !loadedPosts.some(p => p.id === linkedPost.id) ? [linkedPost, ...loadedPosts] : loadedPosts),
    [linkedPost, loadedPosts],
  )
  // posts the person hid (the X) or whose writer is snoozed are left out of the main feed; a post just hidden stays as its "Why aren't you interested?" card until the page is left
  const canTidy = scope === 'all' && !authorId && !!auth.user
  const posts = useMemo(
    () => (canTidy ? allPosts.filter(p => !!panels[p.id] || p.id === linkedPostId || (!hidden.isHidden(p.id) && (p.is_own || !(p.author_id != null && hidden.isSnoozed(p.author_id))))) : allPosts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allPosts, canTidy, panels, linkedPostId, hidden.isHidden, hidden.isSnoozed],
  )
  const commentsPost = commentsOfId !== null ? allPosts.find(p => p.id === commentsOfId) ?? null : null

  useEffect(() => {
    if (linkedPostId && linkedMissing) {
      toast.error('This post is no longer available.')
      setSearchParams({}, { replace: true })
    }
  }, [linkedPostId, linkedMissing, setSearchParams])

  // open the linked post's comments and scroll to the post (or to the comment itself)
  useEffect(() => {
    if (!linkedPost) return
    setCommentsOfId(linkedPost.id)
    const t = window.setTimeout(() => {
      const el = (linkedCommentId && document.getElementById('comment-' + linkedCommentId)) || document.getElementById('post-' + linkedPost.id)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 600)
    return () => window.clearTimeout(t)
  }, [linkedPost?.id, linkedCommentId])

  // Accumulate known barangays for filter chips (never shrink when filter changes)
  useEffect(() => {
    if (posts.length === 0) return
    setBarangayOptions(prev => {
      const next = [...new Set([...prev, ...posts.map(p => p.author_barangay).filter(Boolean)])].sort()
      return next.length === prev.length && next.every((v, i) => v === prev[i]) ? prev : next
    })
  }, [posts])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage() },
      { threshold: 0.1 }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const [postVideo, setPostVideo] = useState<File | null>(null)
  const [postLink, setPostLink] = useState('')
  const [editLink, setEditLink] = useState({ was: '', now: '' })
  const [editVideo, setEditVideo] = useState<{ file: File | null; removed: boolean }>({ file: null, removed: false })
  const [uploading, setUploading] = useState<number | null>(null)

  const createPostMutation = useMutation({
    mutationFn: (data: FormData | { content: string }) => communityApi.create(data, postVideo || postImages.length ? uploadPercent(setUploading) : undefined),
    onSettled: () => setUploading(null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['community-posts'] })
      toast.success('Post shared!')
      setShowPostForm(false)
      setPostContent('')
      setPostImages([])
      setPostVideo(null)
      setPostLink('')
      setPhotosOk(false)
      setPostVisibility('public')
    },
    onError: (e) => toast.error(serverMsg(e, 'Failed to post. Try again.')),
  })

  const deletePostMutation = useMutation({
    mutationFn: (id: number) => communityApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['community-posts'] })
      toast.success('Post deleted.')
    },
    onError: () => toast.error('Could not delete post.'),
    onSettled: () => setPostToDelete(null),
  })

  const likeMutation = useMutation({
    mutationFn: ({ id, reaction }: { id: number; reaction: ReactionKey }) => communityApi.react(id, reaction),
    onSuccess: (data, { id }) => {
      const patch = (p: CommunityPost): CommunityPost =>
        p.id === id ? { ...p, is_liked: data.liked, my_reaction: data.reaction, like_count: data.count, reaction_summary: data.summary } : p
      queryClient.setQueriesData({ queryKey: ['community-posts'] }, (old: any) => {
        if (!old?.pages) return old
        return { ...old, pages: old.pages.map((page: CommunityPostPage) => ({ ...page, results: page.results.map(patch) })) }
      })
      queryClient.setQueryData(['community-post', id], (old: CommunityPost | undefined) => (old ? patch(old) : old))
      queryClient.invalidateQueries({ queryKey: ['post-reactors', id] })
    },
    onError: (e) => failToast(e, 'Could not save your reaction.'),
  })

  const reactTo = (post: CommunityPost, reaction: ReactionKey) => {
    if (!requireSignIn('react to posts', '/community')) return
    if (post.my_reaction !== reaction) setBurst({ post: post.id, emoji: REACTION_BY_KEY[reaction].emoji, n: Date.now() })
    likeMutation.mutate({ id: post.id, reaction })
  }

  /** Throw away the previews of photos that were added while editing. */
  const releaseEditPhotos = (items: PhotoItem[]) => items.forEach(it => { if (it.file) URL.revokeObjectURL(it.url) })
  const closeEdit = () => {
    releaseEditPhotos(editPhotos)
    setEditingPostId(null)
    setEditContent('')
    setEditPhotos([])
    setEditVideo({ file: null, removed: false })
  }

  const editPostMutation = useMutation({
    mutationFn: ({ id, content, photos, original, share }: { id: number; content: string; photos: PhotoItem[]; original: number[]; share?: boolean }) => {
      const samePhotos = share || (photos.length === original.length && photos.every((p, i) => p.id === original[i]))
      const sameVideo = share || (!editVideo.file && !editVideo.removed)
      const link = !share && !editVideo.file && editLink.now.trim() !== editLink.was ? editLink.now.trim() : undefined
      if (samePhotos && sameVideo) return communityApi.update(id, content, link)   // no file changed (the caption of a share has no media)
      const form = new FormData()
      form.append('content', content)
      if (!samePhotos) {
        let n = 0
        form.append('order', JSON.stringify(photos.map(p => (p.id !== undefined ? `e:${p.id}` : `n:${n++}`))))
        photos.forEach(p => { if (p.file) form.append('images', p.file) })
      }
      if (editVideo.file) form.append('video', editVideo.file)
      else if (editVideo.removed) form.append('remove_video', '1')
      if (link !== undefined) form.append('video_link', link)
      return communityApi.updateWithPhotos(id, form, uploadPercent(setUploading))
    },
    onSettled: () => setUploading(null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['community-posts'] })
      queryClient.invalidateQueries({ queryKey: ['community-post'] })
      closeEdit()
      toast.success('Post updated.')
    },
    onError: (e) => toast.error(serverMsg(e, 'Could not save changes.')),
  })

  const pinMutation = useMutation({
    mutationFn: (id: number) => communityApi.pin(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['community-posts'] }),
  })

  const featureMutation = useMutation({
    mutationFn: (id: number) => communityApi.feature(id),
    onSuccess: r => {
      queryClient.invalidateQueries({ queryKey: ['community-posts'] })
      queryClient.invalidateQueries({ queryKey: ['homepage-highlights'] })
      toast.success(r.is_featured ? 'Featured on the homepage.' : 'Removed from the homepage.')
    },
    onError: e => toast.error(serverMsg(e, 'Could not change the featured post.')),
  })

  // save a post to read again (private), pin one of mine to the top of My Space, choose who sees a post, share a post
  const refreshPosts = () => {
    queryClient.invalidateQueries({ queryKey: ['community-posts'] })
    queryClient.invalidateQueries({ queryKey: ['community-post'] })
  }
  const saveMutation = useMutation({
    mutationFn: (id: number) => communityApi.toggleSave(id),
    onSuccess: d => { refreshPosts(); toast.success(d.is_saved ? 'Saved. You can find it in My Space, under Saved.' : 'Removed from your saved posts.') },
    onError: e => toast.error(serverMsg(e, 'Could not save the post.')),
  })
  const pinProfileMutation = useMutation({
    mutationFn: (id: number) => communityApi.pinToMySpace(id),
    onSuccess: d => { refreshPosts(); toast.success(d.profile_pinned ? 'Pinned to the top of your My Space.' : 'Unpinned from your My Space.') },
    onError: e => toast.error(serverMsg(e, 'Could not pin the post.')),
  })
  const privacyMutation = useMutation({
    mutationFn: ({ id, visibility }: { id: number; visibility: PostVisibility }) => communityApi.setPrivacy(id, visibility),
    onSuccess: () => { refreshPosts(); setPrivacyOf(null); toast.success('Privacy updated.') },
    onError: e => toast.error(serverMsg(e, 'Could not change who sees the post.')),
  })
  const shareMutation = useMutation({
    mutationFn: ({ id, caption, visibility, tagged }: { id: number; caption: string; visibility: PostVisibility; tagged: number[] }) => communityApi.share(id, caption, visibility, tagged),
    onSuccess: () => { refreshPosts(); setShareOf(null); toast.success('Shared to your My Space timeline.') },
    onError: e => toast.error(serverMsg(e, 'Could not share the post.')),
  })

  const addImages = (files: File[]) => {
    setPostImages(prev => {
      const all = [...prev, ...files]
      if (all.length > MAX_PHOTOS) toast.error(`A post can have up to ${MAX_PHOTOS} photos. Share the rest in another post.`)
      return all.slice(0, MAX_PHOTOS)
    })
  }

  const handleAddImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    addImages(Array.from(e.target.files ?? []))
    e.target.value = ''
  }

  // a caption is optional when there is a photo or a video
  const hasSomething = !!(postContent.trim() || postImages.length || postVideo || postLink.trim())

  const handleSubmit = () => {
    if (!hasSomething || ((postImages.length > 0 || postVideo) && !photosOk)) return
    const fd = new FormData()
    fd.append('content', postContent)
    fd.append('visibility', postVisibility)
    postImages.forEach(f => fd.append('images', f))
    if (postVideo) fd.append('video', postVideo)
    else if (postLink.trim()) fd.append('video_link', postLink.trim())
    createPostMutation.mutate(fd)
  }

  const handleCancel = () => {
    setShowPostForm(false)
    setPostContent('')
    setPostImages([])
    setPostVideo(null)
    setPostLink('')
    setPhotosOk(false)
  }

  const canPost =
    auth.user?.is_email_verified ||
    auth.user?.role === 'lgu_admin' ||
    auth.user?.role === 'super_admin'

  const isAdmin =
    auth.user?.role === 'lgu_admin' ||
    auth.user?.role === 'super_admin'

  return (
    <>
      {/* ── Community Feed ───────────────────────────────────────────────── */}
      <section className={cn('w-full', scope === 'all' && 'mx-auto max-w-3xl')}>
        {scope === 'all' && !hideTitle && <h2 className="section-title mb-5">{title}</h2>}
        <div className="space-y-4">

          {/* Post creation form */}
          {canPost && scope !== 'saved' && !authorId && (
            <div data-composer className="rounded-2xl border border-ink-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-3 cursor-pointer" onClick={() => setShowPostForm(true)}>
                <Link to={profilePath(undefined, true, isAdmin)} title="My Space" aria-label="Open My Space" onClick={e => e.stopPropagation()}
                  className="w-10 h-10 rounded-full bg-primary-100 overflow-hidden flex-shrink-0 flex items-center justify-center text-primary-600 font-semibold hover:ring-2 hover:ring-primary-300 transition">
                  {auth.user?.avatar_url
                    ? <img src={auth.user.avatar_url} alt="" className="w-full h-full object-cover" />
                    : auth.user?.first_name?.[0] ?? '?'}
                </Link>
                <div className="flex-1 rounded-full bg-ink-100 px-4 py-2.5 text-sm text-ink-400 transition-colors hover:bg-ink-200/70">
                  {composerText.prompt}
                </div>
                {!showPostForm && (
                  <button type="button" aria-label="Add photos to a post" title="Add photos"
                    onClick={e => { e.stopPropagation(); setShowPostForm(true); setTimeout(() => fileInputRef.current?.click(), 60) }}
                    className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-emerald-600 transition-colors hover:bg-emerald-50">
                    <ImagePlus size={20} />
                  </button>
                )}
              </div>
              {showPostForm && (
                <div className="mt-3">
                  <textarea
                    className="w-full rounded-lg border border-ink-300 px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary-400"
                    rows={3}
                    placeholder={composerText.placeholder}
                    value={postContent}
                    onChange={e => setPostContent(e.target.value.slice(0, 2000))}
                    autoFocus
                  />
                  <p className={cn(
                    'text-right text-[11px] mt-0.5',
                    postContent.length > 1800 ? 'text-alert-600 font-semibold' : 'text-ink-400'
                  )}>
                    {postContent.length} / 2000
                  </p>

                  {/* The chosen photos: remove, add, and change the order (drag, or the arrows) */}
                  {postImages.length > 0 && (
                    <PhotoOrganizer
                      items={postImages.map(f => ({ ...previewOf(f), file: f }))}
                      max={MAX_PHOTOS}
                      onChange={next => setPostImages(next.map(it => it.file as File))}
                      onAdd={addImages}
                    />
                  )}

                  {/* one video per post: a file, or a link to YouTube / Facebook */}
                  <div className="mt-3 space-y-3">
                    {!postLink.trim() && <VideoPicker file={postVideo} onFile={setPostVideo} onRemove={() => setPostVideo(null)} />}
                    {!postVideo && <VideoLinkField value={postLink} onChange={setPostLink} />}
                  </div>

                  {(postImages.length > 0 || postVideo) && (
                    <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <input type="checkbox" checked={photosOk} onChange={e => setPhotosOk(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600" />
                      <span>
                        <span className="flex items-center gap-1 font-bold"><ShieldAlert size={13} /> Before you post photos or videos</span>
                        I made these or I have permission to share them, and every person in them agreed to be posted.
                        Do not post photos of children or of other people without their (or their parent's) permission.
                      </span>
                    </label>
                  )}

                  <UploadProgress percent={createPostMutation.isPending ? uploading : null} />

                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={postImages.length >= MAX_PHOTOS}
                      className="flex items-center gap-1.5 text-sm text-ink-500 hover:text-primary-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ImagePlus size={16} />
                      <span>{postImages.length > 0 ? `${postImages.length} photo${postImages.length === 1 ? '' : 's'}` : 'Add photos'}</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <VisibilitySelect value={postVisibility} onChange={setPostVisibility} />
                      <button
                        onClick={handleCancel}
                        className="text-sm text-ink-500 hover:text-ink-700 px-3 py-1"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSubmit}
                        disabled={!hasSomething || createPostMutation.isPending || ((postImages.length > 0 || !!postVideo) && !photosOk)}
                        className="bg-primary-600 text-white text-sm px-4 py-1.5 rounded-lg hover:bg-primary-700 disabled:opacity-50"
                      >
                        Post
                      </button>
                    </div>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleAddImages}
                  />
                </div>
              )}
            </div>
          )}

          {/* Barangay filter chips */}
          {scope === 'all' && !authorId && barangayOptions.length > 0 && (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0">
              <button
                onClick={() => setSelectedBarangay(null)}
                className={cn(
                  'flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors',
                  selectedBarangay === null
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-white text-ink-600 border-ink-300 hover:border-primary-400'
                )}
              >
                All
              </button>
              {barangayOptions.map(b => (
                <button
                  key={b}
                  onClick={() => setSelectedBarangay(b === selectedBarangay ? null : b)}
                  className={cn(
                    'flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors',
                    selectedBarangay === b
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-white text-ink-600 border-ink-300 hover:border-primary-400'
                  )}
                >
                  {b}
                </button>
              ))}
            </div>
          )}

          {/* Posts list */}
          {posts.map(post => panels[post.id] ? (
            <HiddenPostCard
              key={post.id}
              authorName={post.author_name}
              mine={post.is_own}
              snoozed={panels[post.id].snoozed}
              onSnooze={() => { if (post.author_id != null) hidden.snooze(post.author_id); setPanels(p => ({ ...p, [post.id]: { snoozed: true } })) }}
              onReport={() => setReportPostId(post.id)}
              onUnhide={() => {
                hidden.unhide(post.id)
                if (panels[post.id].snoozed && post.author_id != null) hidden.unsnooze(post.author_id)
                setPanels(p => { const n = { ...p }; delete n[post.id]; return n })
              }}
            />
          ) : (
            <div
              key={post.id}
              id={'post-' + post.id}
              data-post
              data-pinned={post.is_pinned || undefined}
              className={cn(
                'bg-white rounded-2xl border p-4 shadow-sm transition-shadow sm:p-5',
                post.is_pinned ? 'border-amber-300 bg-amber-50/30' : 'border-ink-200',
                post.id === linkedPostId && 'ring-2 ring-primary-400 border-primary-300 shadow-md',
              )}
            >
              <div className="flex items-start gap-3">
                {(() => {
                  const face = post.author_avatar
                    ? <img src={post.author_avatar} alt="" className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-primary-600 font-semibold text-sm">{post.author_name[0]}</div>
                  return (
                    <span className="feed-ring relative h-10 w-10 flex-shrink-0" data-role={post.author_account_type}>
                      <Link to={profilePath(post.author_id, post.is_own, isAdmin)} title={post.is_own ? 'My Space' : `Open ${post.author_name}'s My Space`} aria-label={`Open ${post.is_own ? 'your' : post.author_name + "'s"} My Space`}
                        className="relative block w-10 h-10 rounded-full bg-primary-100 overflow-hidden hover:ring-2 hover:ring-primary-300 transition">{face}</Link>
                    </span>
                  )
                })()}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <Link to={profilePath(post.author_id, post.is_own, isAdmin)} className="font-display text-[15px] font-bold text-ink-900 hover:text-primary-700 transition-colors">
                        {post.author_name}
                      </Link>
                      {!!post.tagged?.length && (
                        <span className="text-sm text-ink-500">
                          with {post.tagged.map((t, i) => (
                            <span key={t.id}>{i > 0 && ', '}<Link to={profilePath(t.id, false, isAdmin)} className="font-semibold text-ink-800 hover:text-primary-700">{t.name}</Link></span>
                          ))}
                        </span>
                      )}
                      {post.author_account_type === 'SK Official' && <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-700">SK Official</span>}
                      {post.author_account_type === 'Youth Organization Leader' && <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-800">Organization Leader</span>}
                      {post.author_account_type === 'LYDO Admin' && <span className="rounded-full bg-primary-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-300">LYDO Admin</span>}
                      {isAdmin && post.author_account_type === 'General Youth' && <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-600">General Youth</span>}
                      </div>
                      <p className="flex flex-wrap items-center gap-x-1 text-xs text-ink-500">
                        {post.author_barangay && <span>{post.author_barangay} ·</span>}
                        <span>{timeAgo(post.created_at)}</span>
                        <span aria-hidden>·</span>
                        <VisibilityBadge value={post.visibility} />
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {post.is_pinned && (
                        <span className="flex items-center gap-1 text-[10px] font-bold text-amber-600 bg-amber-100 px-2 py-0.5 rounded-full">
                          <Pin size={9} /> Pinned
                        </span>
                      )}
                      {post.is_featured && (
                        <span className="flex items-center gap-1 rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-bold text-primary-700">★ Featured</span>
                      )}
                      {scope === 'mine' && post.profile_pinned && (
                        <span className="flex items-center gap-1 text-[10px] font-bold text-primary-700 bg-primary-100 px-2 py-0.5 rounded-full">
                          <Pin size={9} /> Pinned to my profile
                        </span>
                      )}
                      {auth.user && editingPostId !== post.id && (
                        <>
                        <PostMenu
                          mine={post.is_own}
                          isAdmin={isAdmin}
                          pinned={post.is_pinned}
                          isShare={post.is_share}
                          saved={post.is_saved}
                          profilePinned={post.profile_pinned}
                          onSave={() => saveMutation.mutate(post.id)}
                          onPinProfile={() => pinProfileMutation.mutate(post.id)}
                          onPrivacy={() => setPrivacyOf(post)}
                          onEdit={() => {
                            releaseEditPhotos(editPhotos)
                            setEditingPostId(post.id)
                            setEditContent(post.content)
                            setEditPhotos(post.images.map(im => ({ key: `e${im.id}`, url: im.url, id: im.id })))
                            setEditVideo({ file: null, removed: false })
                            setEditLink({ was: post.video_link, now: post.video_link })
                          }}
                          onDelete={() => setPostToDelete(post.id)}
                          onPin={() => pinMutation.mutate(post.id)}
                          featured={post.is_featured}
                          onFeature={post.is_featured || (post.visibility === 'public' && !post.is_share) ? () => featureMutation.mutate(post.id) : undefined}
                          onReport={() => setReportPostId(post.id)}
                        />
                        {canTidy && (
                          <button
                            type="button"
                            aria-label="Hide post"
                            title="Hide post"
                            onClick={() => { hidden.hide(post.id); setPanels(p => ({ ...p, [post.id]: { snoozed: false } })) }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-primary-50 hover:text-primary-700"
                          >
                            <X size={19} />
                          </button>
                        )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* the words, photos, videos and comments use the whole width of the card, so they sit in its middle (the avatar only stays beside the name) */}
                  <div className="-ml-[3.25rem]">
                  {editingPostId === post.id ? (
                    <div className="mt-2">
                      <textarea
                        className="w-full rounded-lg border border-ink-300 px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary-400 focus:border-primary-500"
                        rows={3}
                        value={editContent}
                        onChange={e => setEditContent(e.target.value)}
                        autoFocus
                      />
                      <div className={post.is_share ? 'hidden' : undefined}>
                      <PhotoOrganizer
                        items={editPhotos}
                        max={MAX_PHOTOS}
                        onChange={setEditPhotos}
                        onAdd={files => setEditPhotos(prev => {
                          const added = files.map((f, k) => ({ key: `n${Date.now()}-${k}`, url: URL.createObjectURL(f), file: f }))
                          const room = Math.max(0, MAX_PHOTOS - prev.length)
                          if (added.length > room) toast.error(`A post can have up to ${MAX_PHOTOS} photos.`)
                          added.slice(room).forEach(a => URL.revokeObjectURL(a.url))
                          return [...prev, ...added.slice(0, room)]
                        })}
                      />
                      <div className="mt-3 space-y-3">
                        <VideoPicker existing={post.video_url} file={editVideo.file} removed={editVideo.removed}
                          onFile={file => setEditVideo({ file, removed: false })} onRemove={() => setEditVideo({ file: null, removed: true })} />
                        {!editVideo.file && <VideoLinkField value={editLink.now} onChange={now => setEditLink(l => ({ ...l, now }))} />}
                        {!editVideo.file && !editVideo.removed && post.video_url && editLink.now.trim() && <p className="text-xs text-amber-700">Saving with a link removes the uploaded video.</p>}
                      </div>
                      </div>
                      <UploadProgress percent={editPostMutation.isPending ? uploading : null} />
                      <div className="flex gap-2 mt-3">
                        <button
                          onClick={() => editPostMutation.mutate({ id: post.id, content: editContent, photos: editPhotos, original: post.images.map(im => im.id), share: post.is_share })}
                          disabled={(!editContent.trim() && !post.is_share && !(editPhotos.length || editVideo.file || (post.video_url && !editVideo.removed && !editLink.now.trim()) || editLink.now.trim())) || editPostMutation.isPending}
                          className="bg-primary-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-primary-700 disabled:opacity-50 transition-colors"
                        >
                          Save
                        </button>
                        <button
                          onClick={closeEdit}
                          className="text-xs text-ink-500 hover:text-ink-800 px-3 py-1.5 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <PostContent content={post.content} />
                  )}

                  {post.is_share && <SharedCard shared={post.shared} />}

                  <div className="feed-photos"><PhotoGrid images={post.images} /></div>
                  {post.video_url && editingPostId !== post.id && <div className="feed-cinema"><FeedVideo src={post.video_url} className="mt-3 rounded-xl" /></div>}
                  {post.video_embed && editingPostId !== post.id && <div className="feed-cinema"><LinkedVideo embed={post.video_embed} className="mt-3" /></div>}

                  <PostActionBar
                    post={post}
                    signedIn={!!auth.user}
                    burst={burst?.post === post.id ? burst : null}
                    onBurstDone={endBurst}
                    onReact={reaction => reactTo(post, reaction)}
                    onComments={() => setCommentsOfId(post.id)}
                    onShare={() => { if (requireSignIn('share posts', '/community')) setShareOf(post) }}
                    onReactors={() => setReactorsPostId(post.id)}
                  />
                  </div>
                </div>
              </div>
            </div>
          ))}

          {/* Infinite scroll sentinel */}
          <div ref={sentinelRef} />
          {isFetchingNextPage && (
            <div className="flex justify-center py-4">
              <div className="w-5 h-5 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {posts.length === 0 && (
            <p className="text-sm text-ink-400 text-center py-8">
              {scope === 'saved'
                ? 'Nothing saved yet. Open the three dots on a post and choose Save post.'
                : scope === 'mine'
                  ? 'You have not posted or shared anything yet.'
                  : selectedBarangay
                    ? `No posts from ${selectedBarangay} yet.`
                    : authorId ? 'No public posts to show yet.' : 'No posts yet. Be the first to share something with the community.'}
            </p>
          )}

        </div>
      </section>

      {commentsPost && (
        <PostDialog
          post={commentsPost}
          currentUser={auth.user}
          isAdmin={isAdmin}
          highlightCommentId={commentsPost.id === linkedPostId ? linkedCommentId : null}
          burst={burst?.post === commentsPost.id ? burst : null}
          onBurstDone={endBurst}
          onReact={reaction => reactTo(commentsPost, reaction)}
          onShare={() => { if (requireSignIn('share posts', '/community')) setShareOf(commentsPost) }}
          onReactors={() => setReactorsPostId(commentsPost.id)}
          onClose={() => setCommentsOfId(null)}
        />
      )}

      {reactorsPostId !== null && <ReactorsModal postId={reactorsPostId} onClose={() => setReactorsPostId(null)} />}

      {reportPostId !== null && (
        <ReportDialog kind="post" onClose={() => setReportPostId(null)}
          onSend={async (reason, details) => { if (await sendReport(reportPostId, null, reason, details)) setReportPostId(null) }} />
      )}

      {postToDelete !== null && (
        <ConfirmDeleteDialog
          id="delete-post"
          title="Are you sure you want to delete this post?"
          description="This action cannot be undone. Once deleted, this post will be permanently removed."
          confirmLabel="Delete Post"
          pending={deletePostMutation.isPending}
          onCancel={() => setPostToDelete(null)}
          onConfirm={() => deletePostMutation.mutate(postToDelete)}
        />
      )}

      {shareOf && (
        <ShareDialog post={shareOf} pending={shareMutation.isPending} onClose={() => setShareOf(null)}
          onShare={(caption, visibility, tagged) => shareMutation.mutate({ id: shareOf.id, caption, visibility, tagged })} />
      )}

      {privacyOf && (
        <PrivacyDialog current={privacyOf.visibility} pending={privacyMutation.isPending} onClose={() => setPrivacyOf(null)}
          onSave={visibility => privacyMutation.mutate({ id: privacyOf.id, visibility })} />
      )}
    </>
  )
}

export default function CommunityHubPage() {
  const { data: orgs = [] } = useQuery<YouthOrg[]>({
    queryKey: ['community-hub-orgs'],
    queryFn: () => apiClient.get('/youth-orgs/').then(r => toArray<YouthOrg>(r.data)).catch(() => []),
  })

  const { data: barangays = [] } = useQuery<SKBarangay[]>({
    queryKey: ['community-hub-sk'],
    queryFn: () => apiClient.get('/sk-requirements/barangays/').then(r => toArray<SKBarangay>(r.data)).catch(() => []),
  })

  const visibleOrgs = orgs.filter(o => o.classification !== 'sk_council')
  const featuredOrgs = visibleOrgs.filter(o => o.is_compliant).slice(0, 3)
  const previewOrgs = featuredOrgs.length > 0 ? featuredOrgs : visibleOrgs.slice(0, 3)

  const totalSubmitted = barangays.reduce((s, b) => s + b.submitted_count, 0)
  const totalReqs = barangays.reduce((s, b) => s + b.submitted_count + b.pending_count + b.overdue_count, 0)
  const avgCompliance = totalReqs > 0 ? Math.round((totalSubmitted / totalReqs) * 100) : null

  return (
    <div className="space-y-10 pb-12">

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-primary-900 text-white p-8 sm:p-10">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }}
        />
        <div aria-hidden className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-accent-400/20 blur-2xl pointer-events-none" />
        <div className="relative max-w-2xl">
          <p className="eyebrow-on-dark mb-3">Community</p>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tighter2 leading-[1.05] mb-4">
            Find your people in Lucena.
          </h1>
          <p className="text-primary-100 text-lg leading-relaxed mb-6">
            The Sangguniang Kabataan is your barangay's youth voice. Recognized youth organizations run programs across the city. Discover both, join in, and reach out.
          </p>
          {/* Live numbers: the same pills as the other page banners, and each one opens the list it counts */}
          <div className="flex flex-wrap gap-3">
            {visibleOrgs.length > 0 && (
              <Link to="/organizations" className="group inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20">
                <Building2 size={15} className="text-accent-300" />
                <span><span className="font-extrabold">{visibleOrgs.length}</span> {plural(visibleOrgs.length, 'Youth Organization')}</span>
                <ChevronRight size={14} className="-mr-1 text-white/60 transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
              </Link>
            )}
            {barangays.length > 0 && (
              <Link to="/sk-directory" className="group inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20">
                <Users size={15} className="text-accent-300" />
                <span><span className="font-extrabold">{barangays.length}</span> {plural(barangays.length, 'SK Barangay')}</span>
                <ChevronRight size={14} className="-mr-1 text-white/60 transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
              </Link>
            )}
            {avgCompliance !== null && (
              <Link to="/sk-directory" className="group inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/20">
                <Shield size={15} className="text-accent-300" />
                <span><span className="font-extrabold">{avgCompliance}%</span> Average SK Compliance</span>
                <ChevronRight size={14} className="-mr-1 text-white/60 transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* ── Hub cards ────────────────────────────────────────────────────── */}
      <section>
        <h2 className="section-title mb-5">Explore</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <HubCard
            title="SK Directory"
            description="Find your barangay's Sangguniang Kabataan officials and view their programs, projects, and activities."
            icon={Users}
            image="/images/icons/sk-logo.png"
            to="/sk-directory"
            accent="primary"
            badge={barangays.length > 0 ? countOf(barangays.length, 'Barangay') : undefined}
            samples={['SK Chairpersons and contacts', 'Compliance status by barangay', 'Calendar of events and deadlines']}
          />
          <HubCard
            title="Youth Organizations"
            description="Browse recognized youth organizations across Lucena. See what they do, join, or send an inquiry."
            icon={Building2}
            image="/images/icons/youth-orgs.png"
            imageClass="scale-[1.65]"
            to="/organizations"
            accent="accent"
            badge={visibleOrgs.length > 0 ? countOf(visibleOrgs.length, 'Organization') : undefined}
            samples={['School-, community- and faith-based organizations', 'Activities and accomplishments', 'Register your own organization']}
          />
          <HubCard
            title="Feedback Inbox"
            description="Send feedback about SK officials, youth organizations or the youth community, and follow its status."
            icon={MessageSquare}
            image="/images/icons/sk-feedback.png"
            to="/sk-feedback"
            accent="neutral"
            samples={['Concerns, complaints and commendations', 'For verified accounts', 'See LYDO’s response']}
          />
        </div>
      </section>

      {/* ── Featured orgs preview ────────────────────────────────────────── */}
      {previewOrgs.length > 0 && (
        <section className="lg:hidden">{/* on a wide screen these two sit beside the feed */}
          <div className="flex items-baseline justify-between mb-5">
            <div>
              <h2 className="section-title !mb-0 flex items-center gap-2">
                <TrendingUp size={16} className="text-primary-700" /> Active Organizations
              </h2>
              <p className="text-xs text-ink-500 mt-1">Tap any card to see details and contact info</p>
            </div>
            <Link to="/organizations" className="text-xs font-semibold text-primary-700 hover:text-primary-800 flex items-center gap-1 flex-shrink-0">
              All Organizations <ArrowRight size={12} />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {previewOrgs.map(org => <OrgPreviewCard key={org.id} org={org} />)}
          </div>
        </section>
      )}

      {/* ── Top compliant barangays ──────────────────────────────────────── */}
      {barangays.length > 0 && (
        <section className="lg:hidden">
          <div className="bg-white rounded-2xl border border-l-4 border-primary-100 border-l-primary-500 shadow-sm p-5">
            <p className="text-xs font-extrabold text-primary-800 uppercase tracking-wide mb-4 flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-accent-400 text-primary-900"><Trophy size={13} /></span>
              Top Compliant Barangays
            </p>
            <div className="space-y-3">
              {[...barangays]
                .map(b => {
                  const total = b.submitted_count + b.pending_count + b.overdue_count
                  return { ...b, pct: compliancePercent(b.submitted_count, total) }
                })
                .sort((a, b) => b.pct - a.pct)
                .slice(0, 5)
                .map((b, index) => {
                  const tile = complianceTile(b.pct)
                  return (
                    <div key={b.id} className="flex items-center gap-3">
                      <span className={cn('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold', index === 0 ? 'bg-accent-400 text-primary-900' : 'bg-primary-50 text-primary-700 border border-primary-200')}>{index + 1}</span>
                      <span className="text-sm text-primary-900 w-36 truncate font-bold">{b.barangay_name}</span>
                      <div className="flex-1 h-2.5 bg-primary-50 border border-primary-100 rounded-full overflow-hidden">
                        <div className={cn('h-full rounded-full transition-all duration-700', tile.bar)} style={{ width: `${b.pct}%` }} />
                      </div>
                      <span className={cn('text-sm font-extrabold w-11 text-right tabular-nums', tile.text)}>{b.pct}%</span>
                    </div>
                  )
                })}
            </div>
          </div>
        </section>
      )}

      <FeedStage orgs={visibleOrgs} barangays={barangays}>
        <CommunityFeed scope="all" hideTitle />
      </FeedStage>

    </div>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

/** Who can see a post: the choices, with what each one means. */
const VISIBILITY_OPTIONS: { value: PostVisibility; label: string; short: string; hint: string; icon: React.ElementType }[] = [
  { value: 'public', label: 'Everyone', short: 'Everyone', hint: 'Everyone on the platform, including general youth.', icon: Globe },
  { value: 'sk', label: 'SK officials only', short: 'SK only', hint: 'Only SK officials (and you) can see it.', icon: Shield },
  { value: 'org_leaders', label: 'Youth organization leaders only', short: 'Organization Leaders Only', hint: 'Only youth organization leaders (and you) can see it.', icon: Building2 },
]
const VISIBILITY_META = Object.fromEntries(VISIBILITY_OPTIONS.map(o => [o.value, o])) as Record<string, (typeof VISIBILITY_OPTIONS)[number]>

/** The small sign next to the time of a post: a globe for everyone, or who it is limited to. */
function VisibilityBadge({ value }: { value: PostVisibility }) {
  const m = VISIBILITY_META[value] ?? VISIBILITY_META.public
  const Icon = m.icon
  return (
    <span className="inline-flex items-center gap-1" title={`Who can see this: ${m.label}`}>
      <Icon size={12} aria-hidden />
      {value !== 'public' ? <span className="font-semibold text-primary-700">{m.short}</span> : <span className="sr-only">{m.label}</span>}
    </span>
  )
}

/** A compact choice of who may see a new post. */
function VisibilitySelect({ value, onChange }: { value: PostVisibility; onChange: (v: PostVisibility) => void }) {
  return (
    <label className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs font-semibold text-ink-600" title="Who can see this post">
      {(() => { const Icon = (VISIBILITY_META[value] ?? VISIBILITY_META.public).icon; return <Icon size={13} aria-hidden /> })()}
      <span className="sr-only">Who can see this post</span>
      <select value={value} onChange={e => onChange(e.target.value as PostVisibility)} className="min-w-0 max-w-full flex-1 truncate bg-transparent pr-1 text-xs font-semibold focus:outline-none">
        {VISIBILITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** The options of a post in one menu: for everybody Save; for the writer Pin to my profile, Edit, Privacy and Delete; for everybody else Report; for LYDO Pin to the top of the feed and Delete. */
function PostMenu({ mine, isAdmin, pinned, isShare, saved, profilePinned, featured, onFeature, onEdit, onDelete, onPin, onReport, onSave, onPinProfile, onPrivacy }: {
  mine: boolean; isAdmin: boolean; pinned: boolean; isShare: boolean; saved: boolean; profilePinned: boolean; featured: boolean; onFeature?: () => void
  onEdit: () => void; onDelete: () => void; onPin: () => void; onReport: () => void; onSave: () => void; onPinProfile: () => void; onPrivacy: () => void
}) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  useCloseOnScroll(!!at, () => setAt(null))
  const item = 'w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-primary-50'
  const done = (fn: () => void) => () => { setAt(null); fn() }
  return (
    <>
      <button
        type="button"
        aria-label="Post options"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={e => {
          if (at) { setAt(null); return }
          const r = e.currentTarget.getBoundingClientRect()
          setAt({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) })
        }}
        className={cn('inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-primary-50 hover:text-primary-700', at && 'bg-primary-50 text-primary-700')}
      >
        <MoreVertical size={17} />
      </button>
      {at && createPortal(
        <div>
          <div className="fixed inset-0 z-[60]" onMouseDown={() => setAt(null)} />
          <div role="menu" className="fixed z-[61] min-w-[13.5rem] rounded-xl border border-ink-100 bg-white py-1 shadow-xl" style={{ top: at.top, right: at.right }}>
            {isAdmin && (
              <button role="menuitem" onClick={done(onPin)} className={cn(item, 'text-amber-700')}><Pin size={14} /> {pinned ? 'Unpin from the top of the feed' : 'Pin to the top of the feed'}</button>
            )}
            {isAdmin && onFeature && (
              <button role="menuitem" onClick={done(onFeature)} className={cn(item, 'text-primary-700')}><span aria-hidden className="w-3.5 text-center">★</span> {featured ? 'Remove from the homepage' : 'Feature on the homepage'}</button>
            )}
            {mine && (
              <button role="menuitem" onClick={done(onPinProfile)} className={cn(item, 'text-ink-700')}><Pin size={14} /> {profilePinned ? 'Unpin from my profile' : 'Pin to my profile'}</button>
            )}
            <button role="menuitem" onClick={done(onSave)} className={cn(item, 'text-ink-700')}>
              {saved ? <><BookmarkCheck size={14} className="text-primary-600" /> Remove from saved</> : <><Bookmark size={14} /> Save post</>}
            </button>
            {mine && <button role="menuitem" onClick={done(onEdit)} className={cn(item, 'text-ink-700')}><Pencil size={14} /> {isShare ? 'Edit caption' : 'Edit post'}</button>}
            {mine && <button role="menuitem" onClick={done(onPrivacy)} className={cn(item, 'text-ink-700')}><Lock size={14} /> Privacy</button>}
            {!mine && <button role="menuitem" onClick={done(onReport)} className={cn(item, 'text-ink-700')}><Flag size={14} /> Report post</button>}
            {(mine || isAdmin) && <button role="menuitem" onClick={done(onDelete)} className={cn(item, 'text-red-600 hover:bg-red-50')}><Trash2 size={14} /> Delete post</button>}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

/** The original post inside a share: its writer, its words and photos. When it is gone, a short note instead. */
function SharedCard({ shared }: { shared: SharedPost | null }) {
  if (!shared || !shared.available) {
    return (
      <div className="mt-3 rounded-2xl border border-dashed border-ink-200 bg-ink-50 px-4 py-6 text-center text-sm text-ink-500">
        <Lock size={18} className="mx-auto mb-1.5 text-ink-300" aria-hidden />
        <p className="font-semibold text-ink-700">This post is not available anymore.</p>
        <p className="text-xs">It may have been deleted, or the person changed who can see it.</p>
      </div>
    )
  }
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-ink-200 bg-white">
      <div className="flex items-center gap-2.5 px-4 pt-3">
        <span className="h-9 w-9 flex-shrink-0 overflow-hidden rounded-full bg-primary-100">
          {shared.author_avatar
            ? <img src={shared.author_avatar} alt="" className="h-full w-full object-cover" />
            : <span className="flex h-full w-full items-center justify-center text-sm font-semibold text-primary-600">{shared.author_name[0]}</span>}
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 font-display text-sm font-bold text-ink-900">
            {shared.author_name}
            {shared.author_youth_type === 'sk' && <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-700">SK Official</span>}
            {shared.author_youth_type === 'youth_org_leader' && <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-800">Organization Leader</span>}
          </p>
          <p className="text-xs text-ink-500">{shared.author_barangay && `${shared.author_barangay} · `}{timeAgo(shared.created_at)}</p>
        </div>
      </div>
      <div className="px-4 pb-1"><PostContent content={shared.content} /></div>
      {shared.images.length > 0 && <div className="px-3 pb-3"><PhotoGrid images={shared.images} /></div>}
      {shared.video_url && <div className="px-3 pb-3"><FeedVideo src={shared.video_url} className="rounded-xl" /></div>}
      {shared.video_embed && <div className="px-3 pb-3"><LinkedVideo embed={shared.video_embed} /></div>}
      {shared.images.length === 0 && !shared.video_url && !shared.video_embed && <div className="pb-3" />}
    </div>
  )
}

/** Choose who may see one of your posts. */
function PrivacyDialog({ current, pending, onClose, onSave }: {
  current: PostVisibility; pending: boolean; onClose: () => void; onSave: (v: PostVisibility) => void
}) {
  const [value, setValue] = useState<PostVisibility>(current)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pending) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" onClick={() => { if (!pending) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Who can see this post" className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="font-display text-lg font-bold text-ink-900">Who can see this post?</h2>
        <p className="mt-0.5 text-xs text-ink-500">You and LYDO can always see it.</p>
        <div role="radiogroup" className="mt-3 space-y-2">
          {VISIBILITY_OPTIONS.map(o => {
            const Icon = o.icon
            const on = value === o.value
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setValue(o.value)}
                className={cn('flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors', on ? 'border-primary-500 bg-primary-50' : 'border-ink-200 hover:bg-ink-50')}
              >
                <span className={cn('mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full', on ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-500')}><Icon size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink-900">{o.label}</span>
                  <span className="block text-xs text-ink-500">{o.hint}</span>
                </span>
                {on && <Check size={16} className="mt-1 flex-shrink-0 text-primary-600" />}
              </button>
            )
          })}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className="btn-secondary">Cancel</button>
          <button type="button" onClick={() => onSave(value)} disabled={pending || value === current} className="btn-primary">{pending ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  )
}

/** Centered confirmation for destructive actions. Cancel (also Esc or a click outside) changes nothing. */
function ConfirmDeleteDialog({
  id, title, description, confirmLabel, pendingLabel = 'Deleting...', icon: Icon = Trash2, pending, onCancel, onConfirm,
}: {
  id: string
  title: string
  description: string
  confirmLabel: string
  pendingLabel?: string
  icon?: React.ElementType
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pending) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      onClick={() => { if (!pending) onCancel() }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600">
          <Icon size={22} />
        </div>
        <h2 id={`${id}-title`} className="text-center text-base font-bold text-ink-900">{title}</h2>
        <p id={`${id}-desc`} className="mt-2 text-center text-sm text-ink-500">{description}</p>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
          <button type="button" autoFocus onClick={onCancel} disabled={pending} className="btn-secondary sm:min-w-[110px]">
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:opacity-60 sm:min-w-[110px]"
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function PostContent({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false)
  if (!content.trim()) return null   // a share without a caption of its own
  const LIMIT = 280
  const isLong = content.length > LIMIT || content.split('\n').length > 4
  const shown = expanded || !isLong ? content : content.slice(0, LIMIT)
  return (
    <div className="mt-2">
      <p className="text-[15px] leading-relaxed text-ink-800 whitespace-pre-wrap">
        {shown}{!expanded && isLong && '…'}
      </p>
      {isLong && (
        <button
          onClick={() => setExpanded(v => !v)}
          className="mt-1 text-xs font-semibold text-primary-600 hover:text-primary-800 transition-colors"
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  )
}

function PhotoGrid({ images }: { images: CommunityPostImage[] }) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)
  const [portrait, setPortrait] = useState(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  // Keyboard for the open photo: Right and Left arrows move between the photos, Esc closes it
  const total = images.length
  const open = lightboxIdx !== null
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setLightboxIdx(null) }
      else if (e.key === 'ArrowRight' && total > 1) { e.preventDefault(); setLightboxIdx(i => (i === null ? null : (i + 1) % total)) }
      else if (e.key === 'ArrowLeft' && total > 1) { e.preventDefault(); setLightboxIdx(i => (i === null ? null : (i - 1 + total) % total)) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, total])

  if (!images.length) return null

  const count = images.length
  const extra = count > 4 ? count - 4 : 0

  const tile = (img: CommunityPostImage, i: number, cls?: string) => (
    <div
      key={img.id}
      className={cn('relative overflow-hidden bg-ink-100 cursor-pointer group', cls)}
      onClick={() => setLightboxIdx(i)}
    >
      <img
        src={img.url}
        alt=""
        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
      />
      {i === 3 && extra > 0 && (
        <div className="absolute inset-0 bg-black/55 flex items-center justify-center pointer-events-none">
          <span className="text-white text-2xl font-bold">+{extra}</span>
        </div>
      )}
    </div>
  )

  return (
    <>
      <div className="mt-3 rounded-xl overflow-hidden">
        {count === 1 && (
          <div
            className="relative cursor-pointer overflow-hidden bg-ink-100 group"
            onClick={() => setLightboxIdx(0)} title="Open the photo"
          >
            {/* the photo fills the whole width of the box at its own shape; only a very tall photo is capped in height and centred on a plain light background (no second copy of the photo behind it) */}
            <img
              src={images[0].url}
              alt="Photo in the post. Click to open it larger."
              onLoad={e => setPortrait(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 1.25)}
              className={cn('relative mx-auto block transition-transform duration-200 group-hover:scale-[1.02]', portrait ? 'max-h-[620px] w-auto max-w-full object-contain' : 'h-auto w-full max-h-[620px] object-cover')}
            />
          </div>
        )}
        {count === 2 && (
          <div className="grid grid-cols-2 gap-0.5">
            {images.map((img, i) => tile(img, i, 'aspect-square'))}
          </div>
        )}
        {count === 3 && (
          <div className="grid grid-cols-2 gap-0.5" style={{ gridTemplateRows: '180px 180px' }}>
            {tile(images[0], 0, 'row-span-2')}
            {tile(images[1], 1)}
            {tile(images[2], 2)}
          </div>
        )}
        {count >= 4 && (
          <div className="grid grid-cols-2 gap-0.5">
            {images.slice(0, 4).map((img, i) => tile(img, i, 'aspect-square'))}
          </div>
        )}
      </div>

      {lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
          role="dialog" aria-modal="true" aria-label="Photo viewer. Use the left and right arrow keys to change photo, Escape to close."
          onClick={() => setLightboxIdx(null)}
          onTouchStart={e => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
          onTouchEnd={e => {
            const s0 = swipe.current
            swipe.current = null
            if (!s0 || count < 2) return
            const dx = e.changedTouches[0].clientX - s0.x
            const dy = e.changedTouches[0].clientY - s0.y
            // a clear sideways swipe: left shows the next photo, right shows the previous one
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setLightboxIdx(i => (i === null ? null : dx < 0 ? (i + 1) % count : (i - 1 + count) % count))
          }}
        >
          {count > 1 && <button
            onClick={e => { e.stopPropagation(); setLightboxIdx(i => i !== null ? (i - 1 + count) % count : null) }}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-white transition-colors"
            aria-label="Previous"
          >
            <ChevronLeft size={22} />
          </button>}
          <img
            src={images[lightboxIdx].url}
            alt=""
            className="max-h-[90vh] max-w-[90vw] object-contain rounded-lg shadow-2xl"
            onClick={e => e.stopPropagation()}
          />
          {count > 1 && <button
            onClick={e => { e.stopPropagation(); setLightboxIdx(i => i !== null ? (i + 1) % count : null) }}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-white transition-colors"
            aria-label="Next"
          >
            <ChevronRight size={22} />
          </button>}
          <button
            onClick={() => setLightboxIdx(null)}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-white transition-colors"
            aria-label="Close"
          >
            <X size={16} />
          </button>
          {count > 1 && (
            <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/60 text-sm">
              {lightboxIdx + 1} / {count}
            </p>
          )}
        </div>
      )}
    </>
  )
}

function HubCard({
  title, description, icon: Icon, image, imageClass, to, accent = 'primary', badge, samples,
}: {
  title: string
  description: string
  icon: React.ElementType
  image?: string  // a picture used in place of the line icon
  imageClass?: string  // to enlarge a picture that has a lot of empty margin
  to: string
  accent?: 'primary' | 'accent' | 'neutral'
  badge?: string
  samples?: string[]
}) {
  const iconCls = {
    primary: 'bg-white text-primary-700 group-hover:bg-primary-50',
    accent:  'bg-accent-400 text-primary-900 group-hover:bg-accent-300',
    neutral: 'bg-white/15 text-white border border-white/30 group-hover:bg-white/25',
  }[accent]

  return (
    <Link
      to={to}
      className="group relative overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 text-white rounded-3xl shadow-lg shadow-primary-900/20 hover:shadow-xl hover:shadow-primary-900/30 hover:-translate-y-0.5 p-6 flex flex-col transition-all"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle, white 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-12 h-44 w-44 rounded-full bg-accent-400/20 blur-2xl" />
      <div className="relative flex items-start justify-between mb-5">
        {image ? (
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white shadow-md p-1.5 overflow-hidden">
            <img src={image} alt="" className={cn('w-full h-full object-contain', imageClass)} />
          </span>
        ) : (
          <span className={cn('inline-flex items-center justify-center w-14 h-14 rounded-2xl shadow-md transition-colors', iconCls)}>
            <Icon size={26} strokeWidth={2.2} />
          </span>
        )}
        {badge && (
          <span className="chip bg-white/15 text-white text-[10px] font-bold uppercase tracking-wide border border-white/30">
            {badge}
          </span>
        )}
      </div>
      <h3 className="relative font-display font-bold text-xl text-white leading-tight mb-2">{title}</h3>
      <p className="relative text-sm text-primary-100 leading-relaxed">{description}</p>
      {samples && (
        <ul className="relative mt-3 space-y-1.5">
          {samples.map(s => (
            <li key={s} className="flex items-start gap-2 text-xs text-primary-100">
              <span className="mt-1 w-1.5 h-1.5 rounded-full bg-accent-400 flex-shrink-0" />
              {s}
            </li>
          ))}
        </ul>
      )}
      <div className="relative mt-5 inline-flex items-center gap-1 text-sm font-bold text-accent-300 group-hover:text-accent-200 group-hover:gap-2 transition-all">
        Open <ArrowRight size={14} />
      </div>
    </Link>
  )
}

/** The one row under a post: Like (left, hover or long-press for all reactions), comments and shares with how many, and on the right the emojis of the most used reactions, which open the list of people. */
function PostActionBar({ post, signedIn, burst, onBurstDone, onReact, onComments, onShare, onReactors }: {
  post: CommunityPost
  signedIn: boolean
  burst: { emoji: string; n: number } | null
  onBurstDone: () => void
  onReact: (r: ReactionKey) => void
  onComments: () => void
  onShare: () => void
  onReactors: () => void
}) {
  const canShare = signedIn ? post.can_share : post.visibility === 'public'
  return (
    <div className="relative mt-3 border-t border-ink-200">
      {burst && <ReactionBurst key={burst.n} emoji={burst.emoji} onDone={onBurstDone} />}
      <div className="flex min-h-[48px] items-center justify-between gap-2 pt-1">
        <div className="flex min-w-0 items-center gap-0.5 text-[#1c1e21]">
          <LikeButton plain value={post.my_reaction} count={post.like_count} onPick={onReact} />
          <button type="button" onClick={onComments} aria-label={`Comments, ${post.comment_count}`} title="Comments" className={ACTION_PLAIN}>
            <MessageCircle {...ACTION_PLAIN_ICON} className="shrink-0 -scale-x-100" />{post.comment_count > 0 && <span>{shortCount(post.comment_count)}</span>}
          </button>
          {canShare && (
            <button type="button" onClick={onShare} aria-label={`Share, shared ${post.share_count} time${post.share_count === 1 ? '' : 's'}`} title="Share" className={ACTION_PLAIN}>
              <ShareArrow {...ACTION_PLAIN_ICON} />{post.share_count > 0 && <span>{shortCount(post.share_count)}</span>}
            </button>
          )}
        </div>
        <ReactionSummary bare summary={post.reaction_summary ?? []} total={post.like_count} onOpen={onReactors} />
      </div>
    </div>
  )
}

/** One post with all its comments, opened by the comment icon: the post and the thread scroll together, the box to write stays at the bottom. */
function PostDialog({ post, currentUser, isAdmin, highlightCommentId, burst, onBurstDone, onReact, onShare, onReactors, onClose }: {
  post: CommunityPost
  currentUser: any
  isAdmin: boolean
  highlightCommentId: number | null
  burst: { emoji: string; n: number } | null
  onBurstDone: () => void
  onReact: (r: ReactionKey) => void
  onShare: () => void
  onReactors: () => void
  onClose: () => void
}) {
  useEffect(() => {
    // Esc closes the dialog, but not while a smaller dialog (sticker box, confirmation) is open above it
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length <= 1) onClose()
    }
    document.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before }
  }, [onClose])

  // a link from a notification scrolls to the comment inside the dialog
  useEffect(() => {
    if (!highlightCommentId) return
    const t = window.setTimeout(() => document.getElementById('comment-' + highlightCommentId)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 700)
    return () => window.clearTimeout(t)
  }, [highlightCommentId])

  const face = post.author_avatar
    ? <img src={post.author_avatar} alt="" className="h-full w-full object-cover" />
    : <span className="flex h-full w-full items-center justify-center text-sm font-semibold text-primary-600">{post.author_name[0]}</span>

  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={`${post.author_name}'s post`}
        onMouseDown={e => e.stopPropagation()}
        className="flex h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:h-[min(92vh,56rem)] sm:max-w-[40rem] sm:rounded-2xl"
      >
        <div className="relative flex shrink-0 items-center justify-center border-b border-ink-100 px-12 py-3.5">
          <h2 className="truncate font-display text-[17px] font-bold text-ink-900">{post.author_name}'s Post</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-ink-100 text-ink-700 transition-colors hover:bg-ink-200">
            <X size={18} />
          </button>
        </div>

        <CommentsSection postId={post.id} currentUser={currentUser} showList dialog highlightCommentId={highlightCommentId} dialogTop={<>
          <div className="flex items-center gap-3">
            <Link to={profilePath(post.author_id, post.is_own, isAdmin)} onClick={onClose} className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-primary-100">{face}</Link>
            <div className="min-w-0">
              <Link to={profilePath(post.author_id, post.is_own, isAdmin)} onClick={onClose} className="block truncate font-display text-[15px] font-bold text-ink-900 hover:text-primary-700">{post.author_name}</Link>
              <p className="flex flex-wrap items-center gap-x-1 text-xs text-ink-500">
                {post.author_barangay && <span>{post.author_barangay} ·</span>}
                <span>{timeAgo(post.created_at)}</span>
                <span aria-hidden>·</span>
                <VisibilityBadge value={post.visibility} />
              </p>
            </div>
          </div>

          <PostContent content={post.content} />
          {post.is_share && <SharedCard shared={post.shared} />}
          <div className="feed-photos"><PhotoGrid images={post.images} /></div>
          {post.video_url && <FeedVideo src={post.video_url} className="mt-3 rounded-xl" />}
          {post.video_embed && <LinkedVideo embed={post.video_embed} className="mt-3" />}

          <PostActionBar
            post={post}
            signedIn={!!currentUser}
            burst={burst}
            onBurstDone={onBurstDone}
            onReact={onReact}
            onComments={() => document.querySelector<HTMLElement>('[role="dialog"] textarea')?.focus()}
            onShare={onShare}
            onReactors={onReactors}
          />

        </>} />
      </div>
    </div>,
    document.body,
  )
}

/** Everyone who reacted to one post: photo, name, account type and reaction, with a filter per reaction. */
function ReactorsModal({ postId, onClose }: { postId: number; onClose: () => void }) {
  const [filter, setFilter] = useState<'all' | ReactionKey>('all')
  const { data, isLoading, isError } = useQuery<{ count: number; results: CommunityReactor[] }>({
    queryKey: ['post-reactors', postId],
    queryFn: () => communityApi.reactors(postId),
    refetchInterval: 10000,
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const all = data?.results ?? []
  const counts: Record<string, number> = {}
  all.forEach(r => { counts[r.reaction] = (counts[r.reaction] ?? 0) + 1 })
  const shown = filter === 'all' ? all : all.filter(r => r.reaction === filter)
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-primary-950/60 backdrop-blur-sm p-0 sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label="People who reacted"
        onMouseDown={e => e.stopPropagation()}
        className="w-full sm:max-w-sm max-h-[80vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-ink-100">
          <div>
            <h3 className="font-display font-bold text-ink-900">People who reacted</h3>
            <p className="text-xs text-ink-500 mt-0.5">{data?.count ?? 0} {(data?.count ?? 0) === 1 ? 'reaction' : 'reactions'}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full text-ink-500 hover:bg-ink-100"><X size={16} className="mx-auto" /></button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto px-4 py-2.5 border-b border-ink-100 no-scrollbar">
          {([{ key: 'all', emoji: '', label: 'All' }, ...REACTIONS] as { key: 'all' | ReactionKey; emoji: string; label: string }[]).map(t => {
            const n = t.key === 'all' ? all.length : counts[t.key] ?? 0
            if (t.key !== 'all' && n === 0 && filter !== t.key) return null
            return (
              <button
                key={t.key}
                onClick={() => setFilter(t.key)}
                className={cn(
                  'shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  filter === t.key ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-primary-700 border-primary-200 hover:bg-primary-50',
                )}
              >
                {t.emoji && <span className="text-sm leading-none">{t.emoji}</span>}{t.label} <span className="opacity-80">{n}</span>
              </button>
            )
          })}
        </div>
        <div className="overflow-y-auto divide-y divide-ink-50">
          {isLoading ? (
            <div className="p-6 text-center text-sm text-ink-500">Loading…</div>
          ) : isError ? (
            <div className="p-6 text-center text-sm text-red-600">Could not load the list. Please try again.</div>
          ) : shown.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-500">No reactions here yet.</div>
          ) : (
            shown.map(p => (
              <div key={p.id} className="flex items-center gap-3 px-5 py-3">
                <span className="relative w-10 h-10 flex-shrink-0">
                  <span className="w-10 h-10 rounded-full bg-primary-100 overflow-hidden inline-flex items-center justify-center font-semibold text-primary-700">
                    {p.avatar ? <img src={p.avatar} alt="" className="w-full h-full object-cover" /> : p.name[0]}
                  </span>
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white ring-2 ring-white flex items-center justify-center text-[12px] leading-none">{REACTION_BY_KEY[p.reaction]?.emoji}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-900 truncate">{p.name}</p>
                  <p className="text-xs text-ink-500">{p.account_type}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function CommentsSection({ postId, currentUser, showList, highlightCommentId = null, dialog = false, dialogTop = null }: { postId: number; currentUser: any; showList: boolean; highlightCommentId?: number | null; dialog?: boolean; dialogTop?: React.ReactNode }) {
  const queryClient = useQueryClient()
  const viewerIsAdmin = currentUser?.role === 'lgu_admin' || currentUser?.role === 'super_admin'
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(null)
  const [commentToDelete, setCommentToDelete] = useState<number | null>(null)
  const [commentToHide, setCommentToHide] = useState<number | null>(null)
  const [reportComment, setReportComment] = useState<number | null>(null)
  const [commentToBlock, setCommentToBlock] = useState<{ id: number; name: string } | null>(null)
  const [menu, setMenu] = useState<{ id: number; top?: number; bottom?: number; right: number } | null>(null)
  useCloseOnScroll(!!menu, () => setMenu(null))

  const { data: comments = [], isLoading } = useQuery<CommunityComment[]>({
    queryKey: ['comments', postId],
    queryFn: () => communityApi.listComments(postId),
    enabled: showList,
    refetchInterval: showList ? 10000 : false,
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['comments', postId] })
    queryClient.invalidateQueries({ queryKey: ['community-posts'] })
    queryClient.invalidateQueries({ queryKey: ['community-post', postId] })
  }

  const addComment = useMutation({
    // a sticker or GIF is its own comment (it has no words), so words typed beside it follow as a second one
    mutationFn: async ({ draft: { content, sticker, file }, parent, stickerSent }: { draft: CommentDraft; parent: number | null; stickerSent: () => void }) => {
      if (sticker) { await communityApi.createComment(postId, '', parent, sticker); stickerSent() }
      if (file || content) await communityApi.createComment(postId, content, parent, undefined, file)
    },
    onSuccess: () => { refresh(); setReplyTo(null) },
    onError: (e: any) => {
      refresh()
      const problem = [e?.response?.data?.video ?? e?.response?.data?.images].flat()[0]
      if (problem) toast.error(String(problem))
      else failToast(e, 'Could not post comment.')
    },
  })

  const deleteComment = useMutation({
    mutationFn: (commentId: number) => communityApi.deleteComment(postId, commentId),
    onSuccess: () => { refresh(); toast.success('Comment deleted successfully.') },
    onError: (e) => toast.error(serverMsg(e, 'Could not delete the comment.')),
    onSettled: () => setCommentToDelete(null),
  })

  const hideComment = useMutation({
    mutationFn: (commentId: number) => communityApi.hideComment(postId, commentId),
    onSuccess: () => { refresh(); toast.success('Comment hidden successfully.') },
    onError: (e) => toast.error(serverMsg(e, 'Could not hide the comment.')),
    onSettled: () => setCommentToHide(null),
  })

  const restoreComment = useMutation({
    mutationFn: (commentId: number) => communityApi.restoreComment(postId, commentId),
    onSuccess: () => { refresh(); toast.success('Comment restored.') },
    onError: (e) => toast.error(serverMsg(e, 'Could not restore the comment.')),
  })

  const blockCommenter = useMutation({
    mutationFn: (commentId: number) => communityApi.blockCommenter(postId, commentId),
    onSuccess: ({ blocked }) => {
      for (const key of ['blocks', 'comments', 'community-posts', 'community-post']) queryClient.invalidateQueries({ queryKey: [key] })
      setReplyTo(null)
      toast.success(`${blocked} is blocked.`)
    },
    onError: (e) => toast.error(serverMsg(e, 'Could not block this person.')),
    onSettled: () => setCommentToBlock(null),
  })

  // top-level comments, each followed by every reply under it (oldest first)
  const byId = new Map(comments.map(c => [c.id, c]))
  const rootOf = (c: CommunityComment): CommunityComment | null => {
    let cur: CommunityComment | undefined = c
    for (let i = 0; i < 50 && cur; i++) {
      if (!cur.parent_id) return cur
      cur = byId.get(cur.parent_id)
    }
    return null // its parent is not visible to this person, so neither is the reply
  }
  const roots = comments.filter(c => !c.parent_id)
  const repliesOf = (root: CommunityComment) => comments.filter(c => c.parent_id && rootOf(c)?.id === root.id)

  if (!currentUser && !showList) return null

  const row = (c: CommunityComment, isReply: boolean) => (
    <div key={c.id} id={'comment-' + c.id} className={cn('group flex gap-2 rounded-xl', isReply && 'ml-9', c.id === highlightCommentId && 'bg-primary-50 ring-1 ring-primary-200 p-1 -m-1')}>
      {(() => {
        const face = c.author_avatar
          ? <img src={c.author_avatar} alt="" className="w-full h-full object-cover" />
          : <div className="w-full h-full flex items-center justify-center text-primary-600 font-semibold text-[10px]">{c.author_name[0]}</div>
        return <Link to={profilePath(c.author_id, c.is_own, viewerIsAdmin)} title={c.is_own ? 'My Space' : `Open ${c.author_name}'s My Space`} aria-label={`Open ${c.is_own ? 'your' : c.author_name + "'s"} My Space`} className="w-7 h-7 rounded-full bg-primary-100 overflow-hidden flex-shrink-0 hover:ring-2 hover:ring-primary-300 transition">{face}</Link>
      })()}
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-1">
          <div className={cn('rounded-2xl px-3 py-2 min-w-0', c.is_hidden ? 'bg-amber-50 border border-dashed border-amber-300' : c.sticker && !c.is_deleted ? 'bg-transparent pl-0' : 'bg-ink-50')}>
            <p className="text-xs font-semibold text-ink-800 flex flex-wrap items-center gap-1.5">
              <Link to={profilePath(c.author_id, c.is_own, viewerIsAdmin)} className="hover:text-primary-700">{c.author_name}</Link>
              {c.author_account_type && c.author_account_type !== 'General Youth' && (
                <span className="rounded-full bg-primary-100 text-primary-700 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide">{c.author_account_type}</span>
              )}
            </p>
            {c.is_deleted
              ? <p className="text-xs italic text-ink-400 mt-0.5">This comment was deleted.</p>
              : c.sticker
                ? <StickerImage stickerKey={c.sticker} label={c.sticker_label} avatar={c.author_avatar} name={c.author_name} className="mt-1" />
                : c.content && <p className="text-xs text-ink-700 mt-0.5 whitespace-pre-wrap break-words">{c.content}</p>}
            {c.is_hidden && (
              <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700"><EyeOff size={10} /> {c.hidden_label || 'Hidden by post owner'}</p>
            )}
          </div>
          {currentUser && !c.is_deleted && (c.can_delete || c.can_hide || c.can_block || !c.is_own) && (
            <button
              type="button"
              aria-label="Comment options"
              aria-haspopup="menu"
              onClick={e => {
                if (menu?.id === c.id) { setMenu(null); return }
                const r = e.currentTarget.getBoundingClientRect()
                // the menu opens upward when there is no room under the button
                const place = r.bottom + 230 > window.innerHeight ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }
                // the menu is 16rem wide (the size of a rem differs between screens): it must not leave a narrow phone
                const width = 16 * parseFloat(getComputedStyle(document.documentElement).fontSize)
                const screen = document.documentElement.clientWidth
                setMenu({ id: c.id, ...place, right: Math.max(8, Math.min(screen - r.right, screen - width - 8)) })
              }}
              className={cn(
                'mt-1 w-7 h-7 shrink-0 inline-flex items-center justify-center rounded-full text-ink-500 hover:bg-primary-100 hover:text-primary-700 transition-all',
                'sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
                menu?.id === c.id && 'sm:opacity-100 bg-primary-100 text-primary-700',
              )}
            >
              <MoreVertical size={15} />
            </button>
          )}
        </div>
        {!c.is_deleted && <CommentMedia image={c.image_url} video={c.video_url} author={c.author_name} />}
        <div className="flex items-center gap-3 mt-0.5 px-1">
          <span className="text-[10px] text-ink-400">{timeAgo(c.created_at)}</span>
          {currentUser && !c.is_deleted && !c.is_hidden && (
            <button onClick={() => setReplyTo({ id: c.id, name: c.author_name })} className="text-[10px] font-semibold text-ink-500 hover:text-primary-700">Reply</button>
          )}
          {c.is_hidden && c.can_hide && (
            <button onClick={() => restoreComment.mutate(c.id)} disabled={restoreComment.isPending} className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary-600 hover:text-primary-800 disabled:opacity-50">
              <Eye size={10} /> Restore
            </button>
          )}
        </div>
      </div>
    </div>
  )

  const menuComment = menu ? byId.get(menu.id) : undefined

  return (
    <div className={dialog ? 'flex min-h-0 flex-1 flex-col' : 'mt-3 border-t border-ink-100 pt-3 space-y-2'}>
      {/* Thread — only loaded and shown when showList is true. In the dialog the post above it scrolls with it, and the box to write stays below. */}
      <div className={cn(dialog && 'min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-3 pt-3')}>
      {dialogTop}
      {showList && (
        isLoading ? (
          <div className="flex justify-center py-2">
            <div className="w-4 h-4 border-2 border-primary-400 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-2">
            {roots.length === 0 && (
              <p className="text-xs text-ink-400 text-center py-1">No comments yet. Be the first!</p>
            )}
            {roots.map(root => (
              <div key={root.id} className="space-y-2">
                {row(root, false)}
                {repliesOf(root).map(r => row(r, true))}
              </div>
            ))}
          </div>
        )
      )}
      </div>

      {/* Options of one comment (rendered on the page body so nothing clips it) */}
      {menu && menuComment && createPortal(
        <div>
          <div className="fixed inset-0 z-[60]" onMouseDown={() => setMenu(null)} />
          <div role="menu" className="fixed z-[61] w-64 max-w-[calc(100vw-1rem)] rounded-xl bg-white border border-ink-100 shadow-xl py-1" style={{ top: menu.top, bottom: menu.bottom, right: menu.right }}>
            {menuComment.can_delete && (
              <button role="menuitem" onClick={() => { setCommentToDelete(menuComment.id); setMenu(null) }} className="w-full flex !justify-start items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50">
                <Trash2 size={14} className="shrink-0" /> Delete comment
              </button>
            )}
            {menuComment.can_hide && !menuComment.is_hidden && (
              <button role="menuitem" onClick={() => { setCommentToHide(menuComment.id); setMenu(null) }} className="w-full flex !justify-start items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-ink-700 hover:bg-primary-50">
                <EyeOff size={14} className="shrink-0" /> Hide comment
              </button>
            )}
            {menuComment.can_hide && menuComment.is_hidden && (
              <button role="menuitem" onClick={() => { restoreComment.mutate(menuComment.id); setMenu(null) }} className="w-full flex !justify-start items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-ink-700 hover:bg-primary-50">
                <Eye size={14} className="shrink-0" /> Restore comment
              </button>
            )}
            {menuComment.can_block && (
              <button role="menuitem" onClick={() => { setCommentToBlock({ id: menuComment.id, name: menuComment.author_name }); setMenu(null) }} className="w-full flex !justify-start items-start gap-2.5 px-3 py-2 text-left text-xs font-semibold text-ink-700 hover:bg-primary-50">
                <Ban size={14} className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block break-words">Block {menuComment.author_name}</span>
                  <span className="block text-[11px] font-normal text-ink-500">You won't be able to see each other's posts and comments.</span>
                </span>
              </button>
            )}
            {!menuComment.is_own && (
              <button role="menuitem" onClick={() => { setReportComment(menuComment.id); setMenu(null) }} className="w-full flex !justify-start items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-ink-700 hover:bg-primary-50">
                <Flag size={14} className="shrink-0" /> Report comment
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}

      {commentToDelete !== null && (
        <ConfirmDeleteDialog
          id={'delete-comment-' + postId}
          title="Delete comment?"
          description="Are you sure you want to delete this comment? This action cannot be undone."
          confirmLabel="Delete Comment"
          pending={deleteComment.isPending}
          onCancel={() => setCommentToDelete(null)}
          onConfirm={() => deleteComment.mutate(commentToDelete)}
        />
      )}

      {reportComment !== null && (
        <ReportDialog kind="comment" onClose={() => setReportComment(null)}
          onSend={async (reason, details) => { if (await sendReport(postId, reportComment, reason, details)) setReportComment(null) }} />
      )}

      {commentToHide !== null && (
        <ConfirmDeleteDialog
          id={'hide-comment-' + postId}
          title="Hide this comment?"
          description="This comment will no longer be visible in the public discussion. Authorized moderators and the post owner may still review it."
          confirmLabel="Hide Comment"
          pendingLabel="Hiding..."
          icon={EyeOff}
          pending={hideComment.isPending}
          onCancel={() => setCommentToHide(null)}
          onConfirm={() => hideComment.mutate(commentToHide)}
        />
      )}

      {commentToBlock !== null && (
        <ConfirmDeleteDialog
          id={'block-comment-' + postId}
          title={`Block ${commentToBlock.name}?`}
          description="You will no longer see each other's posts and comments in the Community Feed, and neither of you can comment or react on the other's posts. You can unblock them later from Blocked accounts, above the feed."
          confirmLabel="Block"
          pendingLabel="Blocking..."
          icon={Ban}
          pending={blockCommenter.isPending}
          onCancel={() => setCommentToBlock(null)}
          onConfirm={() => blockCommenter.mutate(commentToBlock.id)}
        />
      )}

      {/* a visitor can read the comments; writing one needs an account */}
      {!currentUser && showList && (
        <div className={cn(dialog && 'shrink-0 border-t border-ink-100 bg-white px-4 pb-3 pt-2.5')}>
        <button type="button" onClick={() => requireSignIn('comment on posts', '/community')}
          className="w-full rounded-full border border-ink-200 bg-ink-50 px-4 py-2 text-left text-xs font-semibold text-ink-500 transition-colors hover:border-primary-300 hover:text-primary-700">
          Sign in to write a comment…
        </button>
        </div>
      )}

      {/* Input — always visible for logged-in users */}
      {currentUser && (
        <div className={cn(dialog && 'shrink-0 border-t border-ink-100 bg-white px-4 pb-3 pt-2.5')}>
          {replyTo && (
            <p className="mb-1 ml-9 flex items-center gap-1 text-[11px] text-ink-500">
              <CornerDownRight size={11} /> Replying to <span className="font-semibold text-ink-700">{replyTo.name}</span>
              <button onClick={() => setReplyTo(null)} className="ml-1 text-ink-400 hover:text-red-500" aria-label="Cancel reply"><X size={11} /></button>
            </p>
          )}
          <CommentComposer
            me={currentUser}
            placeholder={replyTo ? 'Write a reply…' : 'Write a comment…'}
            focusKey={replyTo?.id ?? null}
            pending={addComment.isPending}
            onSend={(draft, stickerSent) => addComment.mutateAsync({ draft, parent: replyTo?.id ?? null, stickerSent })}
          />
        </div>
      )}
    </div>
  )
}

function OrgPreviewCard({ org }: { org: YouthOrg }) {
  // the same colour as the card of this organization in the directory
  const look = accentOf(org)
  return (
    <Link
      to="/organizations"
      className={cn('group rounded-2xl border border-l-4 shadow-sm hover:shadow-lg hover:-translate-y-0.5 p-4 flex flex-col gap-3 transition-all', look.card)}
    >
      <div className="flex items-start gap-3">
        {org.logo_url ? (
          <img
            src={org.logo_url}
            alt={org.name}
            className="w-11 h-11 rounded-xl object-cover flex-shrink-0 border-2 border-primary-100 bg-white shadow-sm"
          />
        ) : (
          <div className={cn('w-11 h-11 rounded-xl bg-gradient-to-br shadow-md flex items-center justify-center flex-shrink-0', look.tile)}>
            <Building2 size={20} className="text-white" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className={cn('font-bold text-sm leading-snug line-clamp-2 transition-colors', look.name)}>
            {org.name}
          </p>
          {org.is_compliant && (
            <span className="mt-1 inline-flex w-fit items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700">
              <CheckCircle2 size={9} /> Compliant
            </span>
          )}
        </div>
      </div>
      <div className="space-y-1">
        {org.barangay && (
          <p className="text-xs font-medium text-primary-800 flex items-center gap-1">
            <MapPin size={10} className="flex-shrink-0 text-primary-500" /> <MapLink place={org.barangay} />
          </p>
        )}
      </div>
      <div className="mt-auto pt-2 border-t border-primary-100">
        <span className={cn('text-[10px] font-semibold px-2 py-0.5 rounded-full', CLASS_COLORS[org.classification] ?? 'bg-ink-100 text-ink-700')}>
          {CLASS_LABELS[org.classification] ?? org.classification}
        </span>
      </div>
    </Link>
  )
}
