import { createFileRoute } from '@tanstack/react-router'
import { brainStatus } from '#/harness/orchestrator'
import { maskKey, sectorsKey } from '#/harness/settings'
import { json } from '#/server/json'

export const Route = createFileRoute('/api/status')({
  server: {
    handlers: {
      GET: async () => {
        const { key, origin } = sectorsKey()
        return json({
          brain: brainStatus(),
          sectors: key ? 'mcp' : 'fixture',
          sectorsKey: { origin, masked: key ? maskKey(key) : null },
        })
      },
    },
  },
})
