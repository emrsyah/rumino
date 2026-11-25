import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createFileRoute } from '@tanstack/react-router'
import '#/server/boot'
import { buildMcpServer } from '#/server/mcp'

// Streamable HTTP MCP endpoint, stateless: each request gets a fresh server bound to the
// shared in-memory boards. Set RUMINO_MCP_TOKEN to require `Authorization: Bearer <token>`
// (do this whenever Rumino is reachable beyond localhost).
async function handle(request: Request): Promise<Response> {
  const token = process.env.RUMINO_MCP_TOKEN
  if (token && request.headers.get('authorization') !== `Bearer ${token}`) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } })
  }
  const url = new URL(request.url)
  const server = buildMcpServer(process.env.RUMINO_PUBLIC_URL ?? url.origin)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  const res = await transport.handleRequest(request)
  // the response body is fully built (JSON mode), so the per-request server can go
  void server.close()
  return res
}

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: { POST: ({ request }) => handle(request), GET: ({ request }) => handle(request), DELETE: ({ request }) => handle(request) },
  },
})
