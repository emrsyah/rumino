import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { json } from '#/server/json'

// Re-pack the board: each question's frames into a tidy grid, questions top to bottom.
export const Route = createFileRoute('/api/boards/$boardId/tidy')({
  server: {
    handlers: {
      POST: async ({ params }) => {
        getBoard(params.boardId).tidy()
        return json({ ok: true })
      },
    },
  },
})
