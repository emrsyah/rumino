import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

// Rename the board: the title in the top bar, the board list and exports.
export const Route = createFileRoute('/api/boards/$boardId/rename')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const input = await body<{ title?: unknown }>(request)
        const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
        if (!title) return json({ error: 'Judul tidak boleh kosong' }, 400)
        const board = getBoard(params.boardId)
        board.setMeta(title, board.prompt)
        return json({ ok: true, title })
      },
    },
  },
})
