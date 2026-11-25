import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { buildMcpServer } from './mcp'

process.env.RUMINO_BRAIN = 'replay'
delete process.env.SECTORS_API_KEY

async function connect() {
  const server = buildMcpServer('http://localhost:3000')
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean }
    return { data: JSON.parse(r.content[0].text), isError: Boolean(r.isError) }
  }
  return { client, call }
}

describe('Rumino over MCP', () => {
  it('exposes board tools and every harness tool', async () => {
    const { client } = await connect()
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining([
        'rumino_open_board',
        'rumino_join',
        'rumino_read_board',
        'rumino_ask',
        'rumino_sectors_call',
        'rumino_place',
        'rumino_finish',
      ]),
    )
  })

  it('lets an external agent work on a board through the same validation', async () => {
    const { call } = await connect()
    const { data: board } = await call('rumino_open_board', { boardId: 'mcp-test' })
    expect(board.url).toBe('http://localhost:3000/papan/mcp-test')
    const { data: joined } = await call('rumino_join', { boardId: 'mcp-test', name: 'Claude Code', code: 'CC' })
    const ids = { boardId: 'mcp-test', agentId: joined.agentId as string }

    const { data: daily } = await call('rumino_sectors_call', { ...ids, tool: 'fetch-daily-transaction', args: { symbol: 'KRYA' } })
    const { data: frame } = await call('rumino_create_frame', { ...ids, title: 'Ringkasan' })

    const bad = await call('rumino_place', { ...ids, frameId: frame.frameId, blocks: [{ type: 'text', text: 'Harga 1.935, layak beli' }] })
    expect(bad.isError).toBe(true)
    expect(bad.data.errors.join()).toMatch(/manual/)

    const good = await call('rumino_place', {
      ...ids,
      frameId: frame.frameId,
      blocks: [{ type: 'text', text: `Tutup {${daily.ref}.close@last|price}` }],
    })
    expect(good.isError).toBe(false)

    const { data: state } = await call('rumino_read_board', { boardId: 'mcp-test' })
    const placed = state.frames.find((f: { id: string }) => f.id === frame.frameId)
    expect(placed.blocks[0].text).toEqual(['Tutup 1.935'])
    expect(state.agents.find((a: { id: string }) => a.id === ids.agentId).via).toBe('mcp')
  })

  it('rejects writes from an agent that never joined', async () => {
    const { call } = await connect()
    const res = await call('rumino_create_frame', { boardId: 'mcp-test-2', agentId: 'ag_nope', title: 'x' })
    expect(res.isError).toBe(true)
  })
})
