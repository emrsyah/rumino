import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { json } from '#/server/json'

// The board's timestamped event log, for replay.
export const Route = createFileRoute('/api/boards/$boardId/history')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const b = getBoard(params.boardId)
        return json({ id: b.id, title: b.title, history: b.history })
      },
    },
  },
})
