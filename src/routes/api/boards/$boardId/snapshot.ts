import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { json } from '#/server/json'

// Current board state plus every data ref (used by the printable report).
export const Route = createFileRoute('/api/boards/$boardId/snapshot')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const b = getBoard(params.boardId)
        return json({ board: b.snapshot(), refs: [...b.refs.values()] })
      },
    },
  },
})
