import { describe, expect, it } from 'vitest'
import { blockSchema, checkDataSlots } from './blocks'
import { Board } from './board'
import { inferFields } from './data/refs'
import { fixtureSource } from './data/sources'
import { Orchestrator } from './orchestrator'
import { runTool } from './tools'
import { derive, findLiteralNumbers, resolveTemplate } from './values'

function setup() {
  const board = new Board('test', 'replay')
  const orch = new Orchestrator(board, { sectors: fixtureSource(), brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
  const agentId = orch.addAgent({ code: 'HR', name: 'Harga', task: 't' })
  return { board, orch, ctx: orch.ctx(agentId) }
}

async function daily(ctx: ReturnType<typeof setup>['ctx']) {
  const res = (await runTool(ctx, 'sectors_call', { tool: 'fetch-daily-transaction', args: { symbol: 'KRYA' } })) as { ref: string }
  return res.ref
}

describe('numbers come only from data', () => {
  it('flags hand-typed quantities but allows dates, tickers and small ordinals', () => {
    expect(findLiteralNumbers('Turun 47,7% dalam 4 hari')).toEqual(['47,7%'])
    expect(findLiteralNumbers('Harga 1.935 setelah UMA')).toEqual(['1.935'])
    expect(findLiteralNumbers('Naik 3x sampai 18 Nov')).toEqual(['3x'])
    expect(findLiteralNumbers('Rp 1,2 T masuk')).toEqual(['Rp 1,2 T'])
    expect(findLiteralNumbers('$KRYA disuspensi 25 Nov 2026 (pin 3)')).toEqual([])
    expect(findLiteralNumbers('Turun {dr_1.change_pct@last|pct} sejak 2026-11-19')).toEqual([])
  })

  it('resolves templates against refs and reports bad ones', async () => {
    const { board, ctx } = setup()
    const ref = await daily(ctx)
    expect(resolveTemplate(`Tutup {${ref}.close@last|price}, puncak {${ref}.high@max|price}`, board.refs).text).toBe(
      'Tutup 1.935, puncak 3.730',
    )
    expect(resolveTemplate(`{${ref}.close@2026-11-12|price}`, board.refs).text).toBe('2.900')
    expect(resolveTemplate(`{${ref}.nope@last}`, board.refs).errors).toHaveLength(1)
    expect(resolveTemplate('{dr_99.close@last}', board.refs).errors).toHaveLength(1)
  })
})

describe('derive', () => {
  it('computes the ARB run move from the close before the range', async () => {
    const { board, ctx } = setup()
    const ref = board.refs.get(await daily(ctx))!
    const [row] = derive('period_change', ref, { field: 'close', start: '2026-11-18', end: '2026-11-24' })
    expect(row.from).toBe(3700)
    expect(row.to).toBe(1935)
    expect(Number(row.change_pct)).toBeCloseTo(-0.477, 3)
  })
  it('finds the four limit-down days', async () => {
    const { board, ctx } = setup()
    const ref = board.refs.get(await daily(ctx))!
    const changes = { ...ref, rows: derive('daily_change', ref, { field: 'close' }) }
    changes.fields = inferFields(changes.rows)
    const arb = derive('where', changes, { field: 'change_pct', op: 'lt', value: -0.14 })
    expect(arb.map((r) => r.date)).toEqual(['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24'])
  })
})

describe('blocks and place()', () => {
  it('rejects unknown block types and bad props', () => {
    expect(blockSchema.safeParse({ type: 'pie' }).success).toBe(false)
    expect(blockSchema.safeParse({ type: 'candlestick', ref: 'oops' }).success).toBe(false)
    expect(blockSchema.safeParse({ type: 'candlestick', ref: 'dr_1' }).success).toBe(true)
  })

  it('checks that a block’s data ref has the fields it needs', async () => {
    const { board, ctx } = setup()
    const news = (await runTool(ctx, 'sectors_call', { tool: 'fetch-news', args: { symbol: 'KRYA' } })) as { ref: string }
    const block = blockSchema.parse({ type: 'candlestick', ref: news.ref })
    expect(
      checkDataSlots([block], board.refs)
        .map((i) => i.message)
        .join(),
    ).toMatch(/open/)
  })

  it('refuses hand-typed numbers and advice, accepts templates', async () => {
    const { board, ctx } = setup()
    const ref = await daily(ctx)
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Temuan' })) as { frameId: string }
    const bad = (await runTool(ctx, 'place', { frameId, blocks: [{ type: 'findings', items: ['Turun 47,7%, layak beli'] }] })) as {
      ok: boolean
      errors: string[]
    }
    expect(bad.ok).toBe(false)
    expect(bad.errors.join()).toMatch(/manual/)
    expect(bad.errors.join()).toMatch(/rekomendasi/)
    const good = (await runTool(ctx, 'place', {
      frameId,
      blocks: [{ type: 'findings', items: [`Tutup terakhir {${ref}.close@last|price}`] }],
    })) as { ok: boolean }
    expect(good.ok).toBe(true)
    expect(board.frames.get(frameId)?.resolved?.[0]).toEqual(['Tutup terakhir 1.935'])
  })

  it('lets an agent write only in its own frames', async () => {
    const { orch, ctx } = setup()
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Milik HR' })) as { frameId: string }
    const other = orch.ctx(orch.addAgent({ code: 'BR', name: 'Berita', task: 't' }))
    const res = (await runTool(other, 'place', { frameId, blocks: [{ type: 'text', text: 'halo' }] })) as { ok: boolean; errors: string[] }
    expect(res.ok).toBe(false)
    expect(res.errors.join()).toMatch(/agen lain/)
  })
})

describe('layout', () => {
  it('never places a new frame over an existing one', () => {
    const board = new Board('layout', 'replay')
    const a = board.createFrame('x', 'A', { w: 560, h: 380 })
    const b = board.createFrame('x', 'B', { w: 272, h: 200 })
    const overlap = !(b.x >= a.x + a.w || b.x + b.w <= a.x || b.y >= a.y + a.h || b.y + b.h <= a.y)
    expect(overlap).toBe(false)
  })
})

describe('demo brain end to end', () => {
  it('runs the ARB investigation through the harness', async () => {
    const { board, orch } = setup()
    orch.ask('$KRYA ARB 4 hari berturut-turut, ada apa?')
    // answer the broker question as soon as it appears
    const answered = new Promise<void>((resolve) => {
      board.events.on('event', (e) => {
        if (e.type === 'frame' && e.frame.question && !e.frame.question.answer) {
          board.answer(e.frame.question.id, 'Sejak UMA')
          resolve()
        }
      })
    })
    await answered
    await new Promise<void>((resolve) => {
      const check = () => {
        const planner = [...board.agents.values()].find((a) => a.code === 'PR')
        if (planner?.status === 'done' || planner?.status === 'failed') resolve()
        else setTimeout(check, 50)
      }
      check()
    })
    const planner = [...board.agents.values()].find((a) => a.code === 'PR')!
    expect(planner.status).toBe('done')
    expect(planner.step).toMatch(/−47,7%/)
    const titles = [...board.frames.values()].map((f) => f.title)
    expect(titles).toEqual(expect.arrayContaining(['Harga harian', 'Berita & keterbukaan', 'Kepemilikan', 'Arus broker', 'Temuan']))
    expect(board.memory.join()).toMatch(/Sejak UMA/)

    // the question card links to every frame its agents produced (workers included)
    const card = [...board.frames.values()].find((f) => f.kind === 'prompt')!
    expect(card.askedBy).toBe(planner.id)
    const produced = [...board.frames.values()].filter((f) => !f.kind && !f.ghost)
    const asks = board.arrows.size && [...board.arrows.values()].filter((a) => a.kind === 'ask' && a.from === card.id).map((a) => a.to)
    for (const f of produced) expect(asks).toContain(f.id)

    // a follow-up asked on a frame: that frame links into the new card, and the planner sees its question
    const temuan = produced.find((f) => f.title === 'Temuan')!
    const next = orch.ask('Jelaskan temuan ini lebih sederhana', [], temuan.id)
    orch.stop(next)
    const follow = [...board.frames.values()].find((f) => f.kind === 'prompt' && f.askedBy === next)!
    expect(follow.askedFrom).toEqual([{ id: temuan.id, title: 'Temuan' }])
    expect([...board.arrows.values()].some((a) => a.kind === 'context' && a.from === temuan.id && a.to === follow.id)).toBe(true)
    expect(board.agents.get(next)?.task).toContain(`dibuat untuk pertanyaan: "${card.title}"`)
  }, 20_000)
})

describe('evidence lineage', () => {
  it('traces a derived number back to the data it came from', async () => {
    const { board, ctx } = setup()
    const ref = await daily(ctx)
    const move = (await runTool(ctx, 'derive', {
      op: 'period_change',
      ref,
      args: { field: 'close', start: '2026-11-18', end: '2026-11-24' },
    })) as {
      ref: string
    }
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Temuan' })) as { frameId: string }
    await runTool(ctx, 'place', { frameId, blocks: [{ type: 'findings', items: [`Turun {${move.ref}.change_pct@last|pct}`] }] })
    expect(board.frames.get(frameId)?.evidence?.[0][0]).toEqual([move.ref, ref])
  })
})
