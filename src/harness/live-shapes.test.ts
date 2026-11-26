import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { type SectorsSource, signature, toRows } from './data/sources'
import { Orchestrator } from './orchestrator'
import { flattenRows, runTool } from './tools'
import { resolveTemplate } from './values'

// Trimmed copies of real Sectors MCP responses (Nov 2026), one per shape the harness has to handle.

const BROKERS = {
  symbol: 'BBCA.JK',
  start: '2026-11-13',
  top_buyers: [{ rank: 1, broker_code: 'BK', net_idr: 876945845000 }],
  top_sellers: [{ rank: 1, broker_code: 'ZP', net_idr: -514920910000 }],
}

const REPORT = {
  symbol: 'BBCA.JK',
  overview: {
    sector: 'Financials',
    market_cap: 710896394587500,
    all_time_price: { '52_w_high': { '2025-11-27': 8450 } },
    tags: ['LQ45', 'dividend'],
  },
  future: { analyst_rating_breakdown: { buy: 93, hold: 5, sell: 0 } },
  financials: { historical_eps: { '2021': { eps: 257.4 }, '2020': { eps: 222.3 } } },
  ownership: { major_shareholders: [{ name: 'PT Dwimuria Investama Andalan', share_percentage: '0.54942' }] },
  peers: [{ peers_data: { companies: [{ symbol: 'BBCA.JK', group: ['self'], pe_ttm: 11.9 }] } }],
}

/** A live source with the real signatures of a few tools; `call` is the fake answer. */
function liveSource(call: () => ReturnType<typeof toRows>): SectorsSource {
  const tools = [
    {
      name: 'fetch-company-report',
      schema: { properties: { symbol: { type: 'string' }, sections: { type: 'array' } }, required: ['symbol'] },
    },
    { name: 'fetch-news', schema: { properties: { symbols: { type: 'string' }, limit: { type: 'number' } } } },
    {
      name: 'fetch-daily-price',
      schema: { properties: { symbol: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' } } },
    },
  ].map((t) => ({ name: t.name, description: '', ...signature(t.schema) }))
  return { kind: 'mcp', listTools: async () => tools, call: async () => call() }
}

describe('live Sectors shapes', () => {
  it('unwraps a one-list envelope but keeps a report with one list whole', () => {
    expect(toRows({ symbol: 'BBCA.JK', data: [{ date: '2026-10-30', total_l: 1 }] })).toEqual([{ date: '2026-10-30', total_l: 1 }])
    expect(toRows({ results: [{ title: 'a' }], pagination: { total_count: 1 } })).toEqual([{ title: 'a' }])
    // the report's only top-level list is `peers`: it must not replace the whole report
    expect(toRows(REPORT)).toHaveLength(1)
    expect(toRows(REPORT)[0]).toHaveProperty('overview')
  })

  it('keeps both sides of a buyers/sellers answer', () => {
    const { nested } = flattenRows(toRows(BROKERS))
    expect(nested.map((n) => n.path)).toEqual(['top_buyers', 'top_sellers'])
    expect(nested[1].rows[0]).toMatchObject({ broker_code: 'ZP', net_idr: -514920910000 })
  })

  it('flattens a report: dotted fields, dated values, year-keyed histories as rows, numeric text as numbers', () => {
    const { rows, nested } = flattenRows(toRows(REPORT))
    expect(rows[0]).toMatchObject({
      'overview.sector': 'Financials',
      'overview.all_time_price.52_w_high': 8450,
      'overview.all_time_price.52_w_high_date': '2025-11-27',
      'overview.tags': 'LQ45, dividend',
      'future.analyst_rating_breakdown.buy': 93,
    })
    const byPath = Object.fromEntries(nested.map((n) => [n.path, n.rows]))
    expect(byPath['financials.historical_eps']).toEqual([
      { year: 2020, eps: 222.3 },
      { year: 2021, eps: 257.4 },
    ])
    expect(byPath['ownership.major_shareholders'][0].share_percentage).toBe(0.54942)
    expect(byPath['peers.peers_data.companies'][0]).toMatchObject({ symbol: 'BBCA.JK', group: 'self' })
  })

  it('rejects an unknown tool or a misspelled argument before spending a credit', async () => {
    let calls = 0
    const live = liveSource(() => {
      calls++
      return toRows(REPORT)
    })
    const board = new Board('live0', 'replay')
    const orch = new Orchestrator(board, { sectors: live, brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
    const ctx = orch.ctx(orch.addAgent({ code: 'BR', name: 'Berita', task: 't' }))
    const wrongArg = (await runTool(ctx, 'sectors_call', { tool: 'fetch-news', args: { symbol: 'BBCA' } })) as {
      ok: boolean
      errors: string[]
    }
    expect(wrongArg.ok).toBe(false)
    expect(wrongArg.errors[0]).toContain('symbols')
    const wrongTool = (await runTool(ctx, 'sectors_call', { tool: 'fetch-daily-transaction', args: {} })) as {
      ok: boolean
      errors: string[]
    }
    expect(wrongTool.errors[0]).toContain('fetch-daily-price')
    expect(calls).toBe(0)
  })

  it('sectors_call turns nested lists into their own refs, and dotted templates resolve', async () => {
    const live = liveSource(() => toRows(REPORT))
    const board = new Board('live', 'replay')
    const orch = new Orchestrator(board, { sectors: live, brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
    const ctx = orch.ctx(orch.addAgent({ code: 'FD', name: 'Fundamental', task: 't' }))
    const res = (await runTool(ctx, 'sectors_call', { tool: 'fetch-company-report', args: { symbol: 'BBCA' } })) as {
      ref: string
      nestedRefs: Record<string, { ref: string; rows: number; fields: string[] }>
    }
    expect(res.nestedRefs['peers.peers_data.companies']).toMatchObject({ rows: 1, fields: expect.arrayContaining(['symbol', 'pe_ttm']) })
    expect(resolveTemplate(`{${res.ref}.overview.market_cap@first|rupiah}`, board.refs)).toEqual({ text: 'Rp 710,9 T', errors: [] })
    // only the real call costs a credit
    expect([...board.refs.values()].reduce((a, r) => a + r.credits, 0)).toBe(1)
  })

  it('places an overlay that joins price and news, and cites both sources', async () => {
    const answers = [
      toRows({
        data: [
          { date: '2026-11-02', open: 8000, high: 8100, low: 7950, close: 8050, volume: 1 },
          { date: '2026-11-03', open: 8050, high: 8300, low: 8040, close: 8275, volume: 2 },
        ],
      }),
      toRows({ results: [{ title: 'Laba naik', timestamp: '2026-11-03T08:00:00' }], pagination: {} }),
      toRows({ results: [{ title: 'Tanpa tanggal' }], pagination: {} }),
    ]
    const live = liveSource(() => answers.shift() ?? [])
    const board = new Board('live3', 'replay')
    const orch = new Orchestrator(board, { sectors: live, brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
    const ctx = orch.ctx(orch.addAgent({ code: 'BR', name: 'Berita', task: 't' }))
    const price = (await runTool(ctx, 'sectors_call', { tool: 'fetch-daily-price', args: { symbol: 'BBCA' } })) as { ref: string }
    const news = (await runTool(ctx, 'sectors_call', { tool: 'fetch-news', args: { symbols: 'BBCA' } })) as { ref: string }
    const undated = (await runTool(ctx, 'sectors_call', { tool: 'fetch-news', args: { symbols: 'BBCA' } })) as { ref: string }
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Berita vs harga' })) as { frameId: string }
    const bad = (await runTool(ctx, 'place', {
      frameId,
      blocks: [{ type: 'overlay', price: { ref: price.ref }, events: { ref: undated.ref } }],
    })) as { ok: boolean; errors: string[] }
    expect(bad.ok).toBe(false)
    expect(bad.errors.join(' ')).toContain('date atau timestamp')
    const good = (await runTool(ctx, 'place', {
      frameId,
      blocks: [{ type: 'overlay', price: { ref: price.ref }, events: { ref: news.ref } }],
    })) as { ok: boolean }
    expect(good.ok).toBe(true)
    const frame = board.frames.get(frameId)
    expect(frame?.sources).toEqual(expect.arrayContaining(['fetch-daily-price', 'fetch-news']))
    // a chart, a pin row and the list: tall enough not to clip
    expect(frame?.h ?? 0).toBeGreaterThan(300)
  })

  it('rejects a template that would show up raw on the board', async () => {
    const live = liveSource(() => toRows(REPORT))
    const board = new Board('live2', 'replay')
    const orch = new Orchestrator(board, { sectors: live, brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
    const ctx = orch.ctx(orch.addAgent({ code: 'FD', name: 'Fundamental', task: 't' }))
    const { ref } = (await runTool(ctx, 'sectors_call', { tool: 'fetch-company-report', args: {} })) as { ref: string }
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Skala' })) as { frameId: string }
    const res = (await runTool(ctx, 'place', {
      frameId,
      blocks: [{ type: 'text', text: `Kapitalisasi {${ref}.peers_data.companies.0.market_cap@first|rupiah}` }],
    })) as { ok: boolean }
    expect(res.ok).toBe(false)
  })
})
