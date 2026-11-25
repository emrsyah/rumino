import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { orchestratorFor } from '#/harness/orchestrator'
import { body, json } from '#/server/json'

export const Route = createFileRoute('/api/boards/$boardId/stop')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { agentId } = await body<{ agentId?: string }>(request)
        orchestratorFor(getBoard(params.boardId)).stop(agentId)
        return json({ ok: true })
      },
    },
  },
})
