import { useQuery } from '@tanstack/react-query'
import apiClient from '@/api/client'
import { toArray } from '@/utils'
import type { ApiSlide } from './home/types'

/** The Activity Slides of the admin (Featured Posts > Activity Slides): the home slider and News & Updates both read them from here. */
export function useActivitySlides() {
  return useQuery({
    queryKey: ['public-featured-slides'],
    queryFn: () => apiClient.get('/programs/slides/').then(r => toArray<ApiSlide>(r.data)).catch(() => [] as ApiSlide[]),
  })
}
