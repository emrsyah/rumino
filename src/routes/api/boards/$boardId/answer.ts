import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { getBoard } from '#/harness/board'
import { body, json } from '#/server/json'

export const Route = createFileRoute('/api/boards/$boardId/answer')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { questionId, answer } = await body<{ questionId?: string; answer?: string }>(request)
        if (!questionId || !answer) return json({ ok: false }, 400)
        return json({ ok: getBoard(params.boardId).answer(questionId, answer.slice(0, 80)) })
      },
    },
  },
})
