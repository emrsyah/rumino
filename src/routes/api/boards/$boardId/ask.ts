import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { orchestratorFor } from '#/harness/orchestrator'
import { body, json } from '#/server/json'

export const Route = createFileRoute('/api/boards/$boardId/ask')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { question, context, near, parallel, frames } = await body<{
          question?: string
          context?: string[]
          near?: string
          parallel?: unknown
          /** ids of frames the user selected: expanded server-side into their text, numbers and data refs */
          frames?: unknown
        }>(request)
        if (!question?.trim()) return json({ ok: false, error: 'Pertanyaan kosong' }, 400)
        const orch = orchestratorFor(getBoard(params.boardId))
        const agentId = orch.ask(
          question.trim().slice(0, 500),
          (context ?? []).filter((c) => typeof c === 'string').slice(0, 10),
          typeof near === 'string' ? near : undefined,
          typeof parallel === 'number' ? parallel : 'auto',
          Array.isArray(frames) ? frames.filter((f): f is string => typeof f === 'string').slice(0, 8) : [],
        )
        return json({ ok: true, agentId })
      },
    },
  },
})
