import { sectorsKey } from '../settings'
import { KRYA_DAILY } from './krya-daily'

export type Row = Record<string, string | number | boolean | null>

export interface ToolInfo {
  name: string
  description: string
  /** Argument signature, e.g. "symbols*:string, limit:number" (* = required). Live tools only. */
  args?: string
  /** Every argument name the tool accepts; used to reject misspelled ones. */
  argNames?: string[]
}

type JsonSchema = { properties?: Record<string, { type?: string; enum?: unknown[] }>; required?: string[] }

/** "symbol*:string, cohort:all|retail, n_brokers:number" from a tool's input schema. */
export function signature(input: unknown): { args: string; argNames: string[] } {
  const schema = input as JsonSchema | undefined
  const props = schema?.properties ?? {}
  const req = new Set(schema?.required ?? [])
  const args = Object.entries(props)
    .map(([k, v]) => `${k}${req.has(k) ? '*' : ''}:${v.enum ? v.enum.slice(0, 6).join('|') : (v.type ?? 'any')}`)
    .join(', ')
  return { args, argNames: Object.keys(props) }
}

/** Where market data comes from. The brain never talks to Sectors directly. */
export interface SectorsSource {
  readonly kind: 'fixture' | 'mcp'
  listTools(): Promise<ToolInfo[]>
  call(tool: string, args: Record<string, unknown>): Promise<Row[]>
}

// ---------------------------------------------------------------------------
// Fixture: fictional companies, deterministic, no network, no credits.
// ---------------------------------------------------------------------------

const FIXTURE_TOOLS: ToolInfo[] = [
  { name: 'fetch-daily-transaction', description: 'Daily OHLCV for a ticker. Args: symbol, start?, end? (YYYY-MM-DD).' },
  { name: 'fetch-news', description: 'News and exchange announcements. Args: symbol.' },
  { name: 'fetch-shareholders-composition', description: 'Latest shareholder composition. Args: symbol.' },
  { name: 'fetch-broker-summary', description: 'Top selling/buying brokers for a day. Args: symbol, date.' },
  { name: 'fetch-company-report', description: 'Company overview. Args: symbol.' },
  { name: 'fetch-suspensions', description: 'Trading suspensions. Args: symbol.' },
]

const sym = (a: Record<string, unknown>) =>
  String(a.symbol ?? '')
    .replace(/^\$/, '')
    .replace(/\.JK$/i, '')
    .toUpperCase()

function fixtureCall(tool: string, args: Record<string, unknown>): Row[] {
  const s = sym(args)
  if (s && s !== 'KRYA') throw new Error(`Data fiktif hanya tersedia untuk $KRYA, bukan $${s}.`)
  switch (tool) {
    case 'fetch-daily-transaction': {
      const start = typeof args.start === 'string' ? args.start : '0000'
      const end = typeof args.end === 'string' ? args.end : '9999'
      return KRYA_DAILY.filter((r) => r.date >= start && r.date <= end).map((r) => ({ symbol: 'KRYA', ...r }))
    }
    case 'fetch-news':
      return [
        { date: '2026-11-17', title: 'BEI umumkan UMA atas $KRYA', source: 'Pengumuman bursa', kind: 'uma' },
        { date: '2026-11-19', title: 'Pengendali melepas 4,2% saham', source: 'Keterbukaan informasi', kind: 'filing' },
        { date: '2026-11-25', title: 'Suspensi perdagangan sementara', source: 'Pengumuman bursa', kind: 'suspension' },
      ]
    case 'fetch-suspensions':
      return [{ symbol: 'KRYA', start: '2026-11-25', end: null, reason: 'Penurunan harga signifikan' }]
    case 'fetch-shareholders-composition':
      return [
        { holder: 'PT Grup Contoh Investama', role: 'pengendali', share: 0.579, change_pp: -4.2 },
        { holder: 'Investor strategis', role: 'strategis', share: 0.323, change_pp: 0 },
        { holder: 'Publik (free float)', role: 'publik', share: 0.098, change_pp: 4.2 },
      ]
    case 'fetch-broker-summary':
      return [
        { side: 'jual', broker: 'Broker A', type: 'asing', share: 0.31 },
        { side: 'jual', broker: 'Broker B', type: 'lokal', share: 0.18 },
        { side: 'jual', broker: 'Broker C', type: 'lokal', share: 0.09 },
        { side: 'beli', broker: 'Broker D', type: 'lokal', share: 0.22 },
        { side: 'beli', broker: 'Broker E', type: 'lokal', share: 0.14 },
      ]
    case 'fetch-company-report':
      return [
        { symbol: 'KRYA', name: 'PT Karya Contoh Tbk', sector: 'Barang Konsumen Primer', board: 'Pengembangan', group: 'Grup Contoh' },
      ]
    default:
      throw new Error(`Tool ${tool} tidak ada di data fiktif.`)
  }
}

export function fixtureSource(): SectorsSource {
  return {
    kind: 'fixture',
    listTools: async () => FIXTURE_TOOLS,
    call: async (tool, args) => fixtureCall(tool, args),
  }
}

// ---------------------------------------------------------------------------
// Live: the hosted Sectors MCP server. Needs an Insider-plan key.
// ---------------------------------------------------------------------------

export const SECTORS_MCP_URL = 'https://sectors-mcp.supertype.ai/mcp'

/**
 * Pull rows out of whatever JSON shape a tool returns. An envelope with exactly one list
 * (`{symbol, data: [...]}`, `{results: [...], pagination}`) is unwrapped to that list. Anything
 * richer (`{top_buyers, top_sellers}`, a company report) stays one object; the harness flattens it
 * and lifts each nested list into its own ref (see flattenRows in tools.ts).
 */
export function toRows(value: unknown): Row[] {
  if (Array.isArray(value)) return value.map((v) => (v && typeof v === 'object' ? (v as Row) : { value: v as never }))
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
    const lists = entries.filter(([, v]) => Array.isArray(v))
    // an envelope: one list, and everything else is a plain value or the pagination block
    const envelope = entries.every(([k, v]) => Array.isArray(v) || v === null || typeof v !== 'object' || k === 'pagination')
    if (lists.length === 1 && envelope) return toRows(lists[0][1])
    return [value as Row]
  }
  return [{ value: value as never }]
}

export function mcpSource(apiKey: string, url = SECTORS_MCP_URL): SectorsSource {
  let client: Promise<import('@modelcontextprotocol/sdk/client/index.js').Client> | undefined
  const connect = () => {
    client ??= (async () => {
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
      const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
      const c = new Client({ name: 'rumino', version: '0.1.0' })
      await c.connect(
        new StreamableHTTPClientTransport(new URL(url), {
          requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
        }),
      )
      return c
    })()
    return client
  }
  // the tool list is free and stable: fetch once per key
  let tools: Promise<ToolInfo[]> | undefined
  return {
    kind: 'mcp',
    listTools() {
      tools ??= (async () => {
        const c = await connect()
        const res = await c.listTools()
        return res.tools.map((t) => ({
          name: t.name,
          // first sentence only: the full descriptions are pages of docs
          description: (t.description ?? '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .split(/(?<=\.)\s/)[0]
            .slice(0, 160),
          ...signature(t.inputSchema as JsonSchema),
        }))
      })()
      tools.catch(() => {
        tools = undefined
      })
      return tools
    },
    async call(tool, args) {
      const c = await connect()
      const res = await c.callTool({ name: tool, arguments: args })
      const parts = (res.content ?? []) as Array<{ type: string; text?: string }>
      const text = parts
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('')
      if (res.isError) throw new Error(text || `Sectors ${tool} gagal`)
      try {
        return toRows(JSON.parse(text))
      } catch {
        return [{ text }]
      }
    },
  }
}

export function sectorsFromEnv(env = process.env): SectorsSource {
  return env.SECTORS_API_KEY ? mcpSource(env.SECTORS_API_KEY) : fixtureSource()
}

// One live source per key, so the MCP connection is reused until the key changes.
const live = new Map<string, SectorsSource>()
const fixture = fixtureSource()

/** The source for the key in effect now (web setting, else SECTORS_API_KEY, else fixture). */
export function currentSectors(): SectorsSource {
  const { key } = sectorsKey()
  if (!key) return fixture
  let s = live.get(key)
  if (!s) {
    live.clear()
    s = mcpSource(key)
    live.set(key, s)
  }
  return s
}

/**
 * Throws if Sectors rejects the key. Listing tools works with any token, so this makes one small
 * reference call (sector list, no arguments). Fresh connection, so a bad key is never cached.
 */
export async function checkSectorsKey(key: string): Promise<void> {
  await mcpSource(key).call('fetch-subsectors', {})
}
