import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

// The user moved or removed a frame. Moved frames are pinned: auto-layout never touches them again.
export const Route = createFileRoute('/api/boards/$boardId/frames')({
  server: {
    handlers: {
      PATCH: async ({ params, request }) => {
        const { id, x, y } = await body<{ id?: string; x?: number; y?: number }>(request)
        if (!id || typeof x !== 'number' || typeof y !== 'number') return json({ ok: false }, 400)
        const f = getBoard(params.boardId).updateFrame(id, { x: Math.round(x), y: Math.round(y), pinned: true })
        return json({ ok: Boolean(f) })
      },
      DELETE: async ({ params, request }) => {
        const { id } = await body<{ id?: string }>(request)
        if (!id) return json({ ok: false }, 400)
        getBoard(params.boardId).removeFrame(id)
        return json({ ok: true })
      },
    },
  },
})
