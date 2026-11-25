import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { json } from '#/server/json'

export const Route = createFileRoute('/api/boards/$boardId/refs/$refId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const ref = getBoard(params.boardId).refs.get(params.refId)
        return ref ? json(ref) : json({ error: 'not found' }, 404)
      },
    },
  },
})
