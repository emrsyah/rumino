import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { tickers } from '#/harness/tickers'
import { json } from '#/server/json'

// Every IDX ticker with its name, for the "$" search in the prompt (cached on the server for a week).
export const Route = createFileRoute('/api/tickers')({
  server: {
    handlers: {
      GET: async () => json(await tickers()),
    },
  },
})
