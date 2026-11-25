#!/usr/bin/env node
// stdio ⇄ HTTP bridge for MCP clients that only launch stdio servers.
// Usage: node bin/rumino-mcp.mjs   (env RUMINO_URL, default http://localhost:3000/mcp; RUMINO_MCP_TOKEN optional)
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const url = new URL(process.env.RUMINO_URL ?? 'http://localhost:3000/mcp')
const headers = process.env.RUMINO_MCP_TOKEN ? { Authorization: `Bearer ${process.env.RUMINO_MCP_TOKEN}` } : {}

const upstream = new Client({ name: 'rumino-stdio-bridge', version: '0.1.0' })
await upstream.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }))

const server = new Server(
  { name: 'rumino', version: '0.1.0' },
  { capabilities: { tools: {} }, instructions: upstream.getInstructions() },
)
server.setRequestHandler(ListToolsRequestSchema, (req) => upstream.listTools(req.params))
// ask_user can wait for a person, so allow long calls
server.setRequestHandler(CallToolRequestSchema, (req) => upstream.callTool(req.params, undefined, { timeout: 10 * 60_000 }))
await server.connect(new StdioServerTransport())
