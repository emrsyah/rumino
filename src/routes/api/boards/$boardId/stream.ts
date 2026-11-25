import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { type BoardEvent, getBoard } from '#/harness/board'
import { orchestratorFor } from '#/harness/orchestrator'

// Server-sent events: a snapshot first, then every board change as it happens.
export const Route = createFileRoute('/api/boards/$boardId/stream')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const board = getBoard(params.boardId)
        orchestratorFor(board) // sets the brain label on first visit
        const enc = new TextEncoder()
        let cleanup = () => {}
        const stream = new ReadableStream({
          start(controller) {
            const send = (e: BoardEvent) => controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`))
            send({ type: 'snapshot', board: board.snapshot() })
            board.events.on('event', send)
            const ping = setInterval(() => controller.enqueue(enc.encode(': ping\n\n')), 15000)
            cleanup = () => {
              clearInterval(ping)
              board.events.off('event', send)
            }
            request.signal.addEventListener('abort', () => {
              cleanup()
              try {
                controller.close()
              } catch {}
            })
          },
          cancel() {
            cleanup()
          },
        })
        return new Response(stream, {
          headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive' },
        })
      },
    },
  },
})
