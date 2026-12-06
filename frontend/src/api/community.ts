import apiClient from './client'

/** A video that stays on YouTube or Facebook, as the server read the link. */
export interface VideoEmbed { provider: 'youtube' | 'facebook'; id: string; url: string; vertical: boolean; embeddable: boolean }

export interface CommunityPostImage {
  id: number
  url: string
  order: number
}

export interface CommunityComment {
  id: number
  content: string
  /** a sticker of the LYDO pack, instead of text */
  sticker?: string
  sticker_label?: string
  /** a photo or video attached to the comment */
  image_url?: string | null
  video_url?: string | null
  author_id?: number
  author_name: string
  author_avatar: string | null
  is_own: boolean
  created_at: string
  author_account_type?: string
  parent_id?: number | null
  is_hidden?: boolean
  is_deleted?: boolean
  can_delete?: boolean
  can_hide?: boolean
  can_block?: boolean
  hidden_label?: string
}

export interface BlockedPerson {
  id: number
  name: string
  avatar: string | null
  account_type: string
  blocked_at: string
}

export type PostVisibility = 'public' | 'sk' | 'org_leaders'

/** The original post inside a share. `available: false` when it was deleted or this reader may not see it any more. */
export type SharedPost =
  | { available: false }
  | { available: true; id: number; content: string; images: CommunityPostImage[]; video_url: string | null; video_embed: VideoEmbed | null; created_at: string; author_id?: number; author_name: string; author_youth_type: string; author_barangay: string; author_avatar: string | null }

export interface CommunityPost {
  id: number
  content: string
  visibility: PostVisibility
  visibility_label: string
  is_share: boolean
  shared: SharedPost | null
  share_count: number
  is_saved: boolean
  profile_pinned: boolean
  can_share: boolean
  images: CommunityPostImage[]
  video_url: string | null
  video_link: string
  video_embed: VideoEmbed | null
  is_pinned: boolean
  is_featured: boolean
  created_at: string
  tagged?: { id: number; name: string }[]
  author_id?: number
  author_account_type?: string
  author_name: string
  author_role: string
  author_youth_type: string
  author_barangay: string
  author_avatar: string | null
  like_count: number
  is_liked: boolean
  my_reaction?: string | null
  reaction_summary?: { type: string; count: number }[]
  comment_count: number
  is_own: boolean
}

export interface TaggablePerson {
  id: number
  name: string
  avatar: string | null
  account_type: string
}

export interface CommunityReactor {
  id: number
  name: string
  avatar: string | null
  account_type: string
  reaction: string
  reacted_at: string
}

export interface CommunityPostPage {
  results: CommunityPost[]
  next: string | null
}

type UploadWatcher = (e: { loaded: number; total?: number }) => void

export const communityApi = {
  /** scope: 'mine' = my My Space (what I wrote and shared), 'saved' = the posts I saved; none = the whole feed */
  list: (page = 1, barangay?: string, scope?: 'mine' | 'saved', author?: number): Promise<CommunityPostPage> =>
    apiClient
      .get('/community/posts/', { params: { page, ...(barangay ? { barangay } : {}), ...(scope ? { scope } : {}), ...(author ? { author } : {}) } })
      .then(r => {
        const d = r.data as any
        return {
          results: (Array.isArray(d) ? d : (d.results ?? [])) as CommunityPost[],
          next: d.next ?? null,
        }
      }),

  create: (data: FormData | { content: string; visibility?: PostVisibility }, onUploadProgress?: UploadWatcher) =>
    apiClient
      .post<CommunityPost>('/community/posts/', data,
        data instanceof FormData ? { headers: { 'Content-Type': undefined }, onUploadProgress } : undefined,
      )
      .then(r => r.data),

  /** videoLink: only when it was changed ('' takes the link off) */
  update: (id: number, content: string, videoLink?: string) =>
    apiClient.patch<CommunityPost>(`/community/posts/${id}/`, { content, ...(videoLink !== undefined ? { video_link: videoLink } : {}) }).then(r => r.data),

  /** Edit the text and the photos together: `form` holds content, order (JSON) and the new images. */
  updateWithPhotos: (id: number, form: FormData, onUploadProgress?: UploadWatcher) =>
    apiClient.patch<CommunityPost>(`/community/posts/${id}/`, form, { headers: { 'Content-Type': undefined }, onUploadProgress }).then(r => r.data),

  delete: (id: number) => apiClient.delete<void>(`/community/posts/${id}/`),

  react: (id: number, reaction: string) =>
    apiClient
      .post<{ liked: boolean; reaction: string | null; count: number; summary: { type: string; count: number }[] }>(`/community/posts/${id}/react/`, { reaction })
      .then(r => r.data),

  reactors: (id: number) =>
    apiClient.get<{ count: number; results: CommunityReactor[] }>(`/community/posts/${id}/reactors/`).then(r => r.data),

  get: (id: number) =>
    apiClient.get<CommunityPost>(`/community/posts/${id}/`).then(r => r.data),

  share: (id: number, caption: string, visibility: PostVisibility, tagged: number[] = []) =>
    apiClient.post<CommunityPost>(`/community/posts/${id}/share/`, { content: caption, visibility, tagged }).then(r => r.data),

  /** Verified members that can be tagged, found by name. */
  taggable: (q: string) =>
    apiClient.get<TaggablePerson[]>('/community/posts/taggable/', { params: { q } }).then(r => r.data),

  toggleSave: (id: number) =>
    apiClient.post<{ is_saved: boolean }>(`/community/posts/${id}/save/`).then(r => r.data),

  pinToMySpace: (id: number) =>
    apiClient.post<{ profile_pinned: boolean }>(`/community/posts/${id}/pin-profile/`).then(r => r.data),

  setPrivacy: (id: number, visibility: PostVisibility) =>
    apiClient.post<CommunityPost>(`/community/posts/${id}/privacy/`, { visibility }).then(r => r.data),

  feature: (id: number) =>
    apiClient.post<{ is_featured: boolean }>(`/community/posts/${id}/feature/`).then(r => r.data),

  pin: (id: number) =>
    apiClient.post<{ is_pinned: boolean }>(`/community/posts/${id}/pin/`).then(r => r.data),

  listComments: (postId: number) =>
    apiClient.get<CommunityComment[]>(`/community/posts/${postId}/comments/`).then(r => r.data),

  createComment: (postId: number, content: string, parent?: number | null, sticker?: string, file?: File | null) => {
    let body: FormData | Record<string, unknown> = { content, ...(sticker ? { sticker } : {}), ...(parent ? { parent } : {}) }
    if (file) {
      body = new FormData()
      body.append('content', content)
      if (parent) body.append('parent', String(parent))
      body.append(file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name) ? 'video' : 'image', file)
    }
    return apiClient.post<CommunityComment>(`/community/posts/${postId}/comments/`, body,
      file ? { headers: { 'Content-Type': undefined } } : undefined).then(r => r.data)
  },

  hideComment: (postId: number, commentId: number) =>
    apiClient.post<CommunityComment>(`/community/posts/${postId}/comments/${commentId}/hide/`).then(r => r.data),

  restoreComment: (postId: number, commentId: number) =>
    apiClient.post<CommunityComment>(`/community/posts/${postId}/comments/${commentId}/restore/`).then(r => r.data),

  /** Block the writer of a comment: the two no longer see each other in the Community Feed. */
  blockCommenter: (postId: number, commentId: number) =>
    apiClient.post<{ blocked: string }>(`/community/posts/${postId}/comments/${commentId}/block/`).then(r => r.data),

  listBlocked: () => apiClient.get<BlockedPerson[]>('/community/blocks/').then(r => r.data),

  unblock: (id: number) => apiClient.delete<void>(`/community/blocks/${id}/`),

  deleteComment: (postId: number, commentId: number) =>
    apiClient.delete<void>(`/community/posts/${postId}/comments/${commentId}/`),
}
