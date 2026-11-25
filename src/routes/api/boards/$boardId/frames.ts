import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

// The user moved or removed a frame. Moved frames are pinned: auto-layout never touches them again.
export const Route = createFileRoute('/api/boards/$boardId/frames')({
  server: {
    handlers: {
      PATCH: async ({ params, request }) => {
        const { id, x, y, w, h } = await body<{ id?: string; x?: number; y?: number; w?: number; h?: number }>(request)
        if (!id || typeof x !== 'number' || typeof y !== 'number') return json({ ok: false }, 400)
        // a resize also arrives here: the frame keeps the user's size from now on
        const size =
          typeof w === 'number' && typeof h === 'number'
            ? { w: Math.round(Math.min(1600, Math.max(200, w))), h: Math.round(Math.min(1400, Math.max(64, h))), userSized: true }
            : {}
        const f = getBoard(params.boardId).updateFrame(id, { x: Math.round(x), y: Math.round(y), pinned: true, ...size })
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
