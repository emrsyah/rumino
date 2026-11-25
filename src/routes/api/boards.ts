import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { listBoards } from '#/harness/persist'
import { json } from '#/server/json'

export const Route = createFileRoute('/api/boards')({
  server: { handlers: { GET: async () => json(listBoards()) } },
})
