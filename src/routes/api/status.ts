import { createFileRoute } from '@tanstack/react-router'
import { brainStatus } from '#/harness/orchestrator'
import { json } from '#/server/json'

export const Route = createFileRoute('/api/status')({
  server: {
    handlers: {
      GET: async () => json({ brain: brainStatus(), sectors: process.env.SECTORS_API_KEY ? 'mcp' : 'fixture' }),
    },
  },
})
