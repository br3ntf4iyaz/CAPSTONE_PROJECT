import apiClient from '@/api/client'

/** What the server keeps of a job's pictures. */
export interface SavedPhoto { id: number; url: string; is_cover: boolean; order: number }

/**
 * One picture in the form. `id` is set when the server already has it. `blob` is set when this picture is new or was replaced
 * (it is sent when the listing is saved); `source` is the file the person chose, kept so it can be cropped again.
 */
export interface DraftPhoto { key: string; id?: number; url: string; blob?: Blob; name?: string; source?: File }

export interface PhotoDraft { cover: DraftPhoto | null; extra: DraftPhoto[] }

export const MAX_ADDITIONAL = 12
export const emptyDraft = (): PhotoDraft => ({ cover: null, extra: [] })

export function draftFromJob(job: { cover?: SavedPhoto | null; photos?: SavedPhoto[] }): PhotoDraft {
  const own = (p: SavedPhoto): DraftPhoto => ({ key: `s${p.id}`, id: p.id, url: p.url })
  return { cover: job.cover ? own(job.cover) : null, extra: (job.photos ?? []).map(own) }
}

/** Plain words for a failed upload. */
export function photoProblem(e: any, fallback = 'The picture could not be saved. Please try again.'): string {
  const data = e?.response?.data
  const pick = (v: unknown): string | null => (Array.isArray(v) ? pick(v[0]) : typeof v === 'string' ? v : null)
  return pick(data?.image) ?? pick(data?.detail) ?? pick(data?.order) ?? pick(data?.is_cover) ?? (e?.response?.status === 413 ? 'The picture is too large.' : fallback)
}

// the client sends JSON by default; for a file the browser must write the multipart header itself
const FILE = { headers: { 'Content-Type': undefined } } as const

const send = (blob: Blob, name: string, extra: Record<string, string> = {}) => {
  const form = new FormData()
  form.append('image', blob, name)
  for (const [k, v] of Object.entries(extra)) form.append(k, v)
  return form
}

/** Does saving need to touch the pictures at all? */
export function photosChanged(original: PhotoDraft, draft: PhotoDraft): boolean {
  const ids = (d: PhotoDraft) => [d.cover ? String(d.cover.id ?? 'new') : 'none', ...d.extra.map(p => p.id ?? 'new')].join(',')
  const fresh = (d: PhotoDraft) => [d.cover, ...d.extra].some(p => p?.blob)
  return ids(original) !== ids(draft) || fresh(draft)
}

/**
 * Brings the server's pictures to what the form shows, step by step: remove, replace, add, choose the cover, order.
 * Only the pictures the administrator changed are touched; the others are never sent again.
 * `onStep(done, total)` tells how far it is. It stops at the first picture the server refuses, and says why.
 */
export async function syncPhotos(jobId: number, original: PhotoDraft, draft: PhotoDraft, onStep?: (done: number, total: number) => void): Promise<void> {
  const base = `/jobs/${jobId}/photos/`
  const all = (d: PhotoDraft) => [d.cover, ...d.extra].filter(Boolean) as DraftPhoto[]
  const keep = new Set(all(draft).map(p => p.id).filter(Boolean) as number[])
  const removed = all(original).filter(p => p.id && !keep.has(p.id))
  const replaced = all(draft).filter(p => p.id && p.blob)
  const added = all(draft).filter(p => !p.id && p.blob)
  const total = removed.length + replaced.length + added.length + 2
  let done = 0
  const step = () => onStep?.(++done, total)

  for (const p of removed) { await apiClient.delete(`${base}${p.id}/`); step() }
  for (const p of replaced) { await apiClient.patch(`${base}${p.id}/`, send(p.blob!, p.name ?? 'photo.jpg'), FILE); step() }
  for (const p of added) {
    // a new picture first joins the additional photos; it becomes the cover only below, by choice
    const res = await apiClient.post(base, send(p.blob!, p.name ?? 'photo.jpg', { kind: 'additional' }), FILE)
    p.id = res.data.id
    step()
  }
  if (draft.cover?.id && draft.cover.id !== original.cover?.id) {
    await apiClient.patch(`${base}${draft.cover.id}/`, { is_cover: true })
  }
  step()
  const order = draft.extra.map(p => p.id!).filter(Boolean)
  if (order.length > 1 || added.length > 0) await apiClient.post(`${base}reorder/`, { order })
  step()
}


// ── Programs ────────────────────────────────────────────────────────────────
// The Primary Cover Photo of a program is the program's own picture (it has the id 0 here); the Additional Photos are gallery rows.

export const PROGRAM_COVER_ID = 0

export function draftFromProgram(p: { thumbnail_url?: string | null; photos?: { id: number; url: string }[] }): PhotoDraft {
  return {
    cover: p.thumbnail_url ? { key: 'cover', id: PROGRAM_COVER_ID, url: p.thumbnail_url } : null,
    extra: (p.photos ?? []).map(x => ({ key: `s${x.id}`, id: x.id, url: x.url })),
  }
}

/**
 * Brings the photos of a program on the server to what the form shows: remove, replace, promote a photo to cover on purpose,
 * add, set a new cover, order. Only what the administrator changed is sent. The words of the program are not part of this.
 */
export function syncProgramPhotos(programId: number, original: PhotoDraft, draft: PhotoDraft, onStep?: (done: number, total: number) => void): Promise<void> {
  return syncGalleryPhotos(`/programs/${programId}/`, original, draft, onStep)
}

/** The same for an event. Each module keeps its own photos: only the address differs. */
export function syncEventPhotos(eventId: number, original: PhotoDraft, draft: PhotoDraft, onStep?: (done: number, total: number) => void): Promise<void> {
  return syncGalleryPhotos(`/events/${eventId}/`, original, draft, onStep)
}

export function draftFromEvent(e: { thumbnail?: string | null; photos?: { id: number; url: string }[] }): PhotoDraft {
  return draftFromProgram({ thumbnail_url: e.thumbnail, photos: e.photos })
}

async function syncGalleryPhotos(base: string, original: PhotoDraft, draft: PhotoDraft, onStep?: (done: number, total: number) => void): Promise<void> {
  const real = (p: DraftPhoto | null | undefined) => !!p && p.id !== undefined && p.id > 0
  const keep = new Set([draft.cover, ...draft.extra].filter(real).map(p => p!.id!))
  const removed = original.extra.filter(p => !keep.has(p.id!))
  const replaced = [draft.cover, ...draft.extra].filter(p => real(p) && p!.blob) as DraftPhoto[]
  const promoted = real(draft.cover) ? draft.cover! : null
  // a cover that is new, or the program's own cover that was replaced, is sent as a cover
  const newCover = draft.cover && !real(draft.cover) && draft.cover.blob ? draft.cover : null
  const added = draft.extra.filter(p => p.id === undefined && p.blob)
  const total = removed.length + replaced.length + added.length + (promoted ? 1 : 0) + (newCover ? 1 : 0) + (original.cover && !draft.cover ? 1 : 0) + 1
  let done = 0
  const step = () => onStep?.(++done, total)

  for (const p of removed) { await apiClient.delete(`${base}photos/${p.id}/`); step() }
  if (original.cover && !draft.cover) { await apiClient.delete(`${base}cover/`); step() }
  for (const p of replaced) { await apiClient.patch(`${base}photos/${p.id}/`, send(p.blob!, p.name ?? 'photo.jpg'), FILE); step() }
  if (promoted) {
    // chosen as the cover on purpose: the former cover takes its place in the gallery (the server tells which row it became)
    const res = await apiClient.patch(`${base}photos/${promoted.id}/`, { is_cover: true })
    const demoted = res.data?.demoted as { id: number } | null
    const old = draft.extra.find(p => p.id === PROGRAM_COVER_ID)
    if (old && demoted) {
      old.id = demoted.id
      if (old.blob) await apiClient.patch(`${base}photos/${demoted.id}/`, send(old.blob, old.name ?? 'photo.jpg'), FILE)
    }
    promoted.id = PROGRAM_COVER_ID
    step()
  }
  for (const p of added) {
    const res = await apiClient.post(`${base}photos/`, send(p.blob!, p.name ?? 'photo.jpg'), FILE)
    p.id = res.data.id
    step()
  }
  if (newCover) { await apiClient.post(`${base}cover/`, send(newCover.blob!, newCover.name ?? 'cover.jpg'), FILE); step() }
  const order = draft.extra.map(p => p.id!).filter(id => id > 0)
  if (order.length > 1 || added.length > 0) await apiClient.post(`${base}photos/reorder/`, { order })
  step()
}
