import { useQuery } from '@tanstack/react-query'
import type { DataRef } from '#/harness/data/refs'

/** One data ref of a board. Refs never change once created, so each is fetched once. */
export function useDataRef(boardId: string, refId: string | undefined) {
  return useQuery({
    queryKey: ['ref', boardId, refId],
    enabled: Boolean(refId),
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const r = await fetch(`/api/boards/${encodeURIComponent(boardId)}/refs/${refId}`)
      if (!r.ok) throw new Error('Data ref tidak ditemukan')
      return (await r.json()) as DataRef
    },
  })
}
