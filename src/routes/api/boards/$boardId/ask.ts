import { createFileRoute } from '@tanstack/react-router'
import { getBoard } from '#/harness/board'
import { orchestratorFor } from '#/harness/orchestrator'
import { body, json } from '#/server/json'

export const Route = createFileRoute('/api/boards/$boardId/ask')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { question, context, near } = await body<{ question?: string; context?: string[]; near?: string }>(request)
        if (!question?.trim()) return json({ ok: false, error: 'Pertanyaan kosong' }, 400)
        const orch = orchestratorFor(getBoard(params.boardId))
        const agentId = orch.ask(question.trim().slice(0, 500), (context ?? []).slice(0, 10), typeof near === 'string' ? near : undefined)
        return json({ ok: true, agentId })
      },
    },
  },
})
