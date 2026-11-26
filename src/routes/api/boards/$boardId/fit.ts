import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

// A frame rendered taller than its estimated size: the client reports the height its content needs.
export const Route = createFileRoute('/api/boards/$boardId/fit')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { id, h } = await body<{ id?: string; h?: number }>(request)
        if (!id || typeof h !== 'number' || !Number.isFinite(h)) return json({ ok: false }, 400)
        return json({ ok: getBoard(params.boardId).fitFrame(id, h) })
      },
    },
  },
})
