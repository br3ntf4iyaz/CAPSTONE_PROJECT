import { useCallback, useEffect, useState } from 'react'

/**
 * Posts a person hid with the X on a post, and writers they snoozed for 30 days.
 * It is kept on this device (per account), so it is a private way to tidy one's own feed and never changes what other people see.
 */
const DAY = 86_400_000
export const SNOOZE_DAYS = 30

interface Store { posts: number[]; authors: Record<string, number> }

const keyOf = (userId: number | string | null | undefined) => `lydop.feed-hidden.${userId ?? 'guest'}`

function read(userId: number | string | null | undefined): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(userId)) || '{}')
    const now = Date.now()
    const authors: Record<string, number> = {}
    for (const [id, until] of Object.entries(raw.authors ?? {})) if (typeof until === 'number' && until > now) authors[id] = until
    return { posts: Array.isArray(raw.posts) ? raw.posts.filter((n: unknown) => typeof n === 'number') : [], authors }
  } catch {
    return { posts: [], authors: {} }
  }
}

export function useHiddenPosts(userId: number | string | null | undefined) {
  const [store, setStore] = useState<Store>(() => read(userId))
  useEffect(() => { setStore(read(userId)) }, [userId])

  const change = useCallback((fn: (s: Store) => Store) => {
    setStore(prev => {
      const next = fn(prev)
      try { localStorage.setItem(keyOf(userId), JSON.stringify(next)) } catch { /* private mode: it lasts until the page is closed */ }
      return next
    })
  }, [userId])

  return {
    isHidden: (postId: number) => store.posts.includes(postId),
    isSnoozed: (authorId: number) => (store.authors[String(authorId)] ?? 0) > Date.now(),
    hide: (postId: number) => change(s => (s.posts.includes(postId) ? s : { ...s, posts: [...s.posts, postId].slice(-500) })),
    unhide: (postId: number) => change(s => ({ ...s, posts: s.posts.filter(id => id !== postId) })),
    snooze: (authorId: number) => change(s => ({ ...s, authors: { ...s.authors, [String(authorId)]: Date.now() + SNOOZE_DAYS * DAY } })),
    unsnooze: (authorId: number) => change(s => { const authors = { ...s.authors }; delete authors[String(authorId)]; return { ...s, authors } }),
  }
}
