import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

// Fork a frame: a copy with the same blocks and data refs, beside the original, linked by "cabang".
export const Route = createFileRoute('/api/boards/$boardId/fork')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { id } = await body<{ id?: string }>(request)
        if (!id) return json({ ok: false }, 400)
        const copy = getBoard(params.boardId).fork(id)
        return copy ? json({ ok: true, id: copy.id }) : json({ ok: false, error: 'Frame ini tidak bisa dicabangkan' }, 400)
      },
    },
  },
})
