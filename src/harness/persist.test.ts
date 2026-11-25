import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { fixtureSource } from './data/sources'
import { Orchestrator } from './orchestrator'
import { listBoards, loadBoard, saveNow } from './persist'
import { runTool } from './tools'

process.env.RUMINO_DATA_DIR = mkdtempSync(join(tmpdir(), 'rumino-'))

const brain = { kind: 'replay' as const, label: 'Demo', ready: true, detail: '' }

async function boardWithChart(id: string) {
  const board = new Board(id, 'replay')
  const orch = new Orchestrator(board, { sectors: fixtureSource(), brain })
  const agent = orch.addAgent({ code: 'HR', name: 'Harga', task: 't' })
  const ctx = orch.ctx(agent)
  const { ref } = (await runTool(ctx, 'sectors_call', { tool: 'fetch-daily-transaction', args: { symbol: 'KRYA' } })) as { ref: string }
  const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Harga' })) as { frameId: string }
  await runTool(ctx, 'place', { frameId, blocks: [{ type: 'candlestick', ref }] })
  return { board, orch, agent, frameId, ref }
}

describe('persistence', () => {
  it('a board survives a restart; work that was in flight is marked stopped', async () => {
    const { board, agent, frameId, ref } = await boardWithChart('persist-1')
    board.patchAgent(agent, { status: 'running' })
    saveNow(board)
    const back = loadBoard('persist-1')!
    expect(back.frames.get(frameId)?.blocks[0]).toMatchObject({ type: 'candlestick', ref })
    expect(back.refs.get(ref)?.rows).toHaveLength(26)
    expect(back.agents.get(agent)?.status).toBe('stopped')
    expect(back.history.length).toBeGreaterThan(3)
    expect(listBoards().some((b) => b.id === 'persist-1')).toBe(true)
  })

  it('refuses board ids that are not safe file names', () => {
    expect(loadBoard('../etc/passwd')).toBeUndefined()
  })
})

describe('runs, fork and arrows', () => {
  it('a second question starts its own region below the first', () => {
    const board = new Board('runs', 'replay')
    const orch = new Orchestrator(board, { sectors: fixtureSource(), brain })
    orch.ask('pertanyaan pertama tanpa skenario')
    const firstBottom = Math.max(...[...board.frames.values()].map((f) => f.y + f.h))
    orch.ask('pertanyaan kedua tanpa skenario')
    const cards = [...board.frames.values()].filter((f) => f.kind === 'prompt')
    expect(cards).toHaveLength(2)
    expect(cards[0].runId).not.toBe(cards[1].runId)
    expect(cards[1].y).toBeGreaterThan(firstBottom)
  })

  it('fork copies a frame beside the original and links it', async () => {
    const { board, frameId } = await boardWithChart('fork')
    const copy = board.fork(frameId)!
    expect(copy.blocks).toEqual(board.frames.get(frameId)?.blocks)
    expect(copy.forkOf).toBe(frameId)
    expect([...board.arrows.values()].some((a) => a.from === frameId && a.to === copy.id && a.label === 'cabang')).toBe(true)
  })

  it('removing a frame removes its arrows; self and duplicate arrows are refused', async () => {
    const { board, frameId } = await boardWithChart('arrows')
    const copy = board.fork(frameId)!
    board.connect(frameId, copy.id)
    board.connect(frameId, frameId)
    expect([...board.arrows.values()]).toHaveLength(1)
    board.removeFrame(copy.id)
    expect([...board.arrows.values()]).toHaveLength(0)
  })
})

describe('selection context, resize and tidy', () => {
  it('selected frames become context with their text, numbers and data refs', async () => {
    const { board, orch, agent, ref } = await boardWithChart('ctx')
    const ctx = orch.ctx(agent)
    const { frameId } = (await runTool(ctx, 'create_frame', { title: 'Temuan' })) as { frameId: string }
    await runTool(ctx, 'place', { frameId, blocks: [{ type: 'findings', items: [`Tutup {${ref}.close@last|price}`] }] })
    const text = board.describeFrames([frameId]).join('\n')
    expect(text).toContain('Temuan')
    expect(text).toContain('Tutup 1.935')
    const chart = [...board.frames.values()].find((f) => f.title === 'Harga')!
    expect(board.describeFrames([chart.id]).join()).toContain(`${ref} (fetch-daily-transaction)`)
  })

  it('a frame the user resized keeps its size when an agent places blocks', async () => {
    const { board, orch, agent, frameId, ref } = await boardWithChart('resize')
    board.updateFrame(frameId, { w: 800, h: 500, userSized: true })
    await runTool(orch.ctx(agent), 'place', { frameId, blocks: [{ type: 'candlestick', ref }] })
    expect(board.frames.get(frameId)).toMatchObject({ w: 800, h: 500 })
  })

  it('tidy re-packs every frame without overlaps', async () => {
    const { board, frameId } = await boardWithChart('tidy')
    board.fork(frameId)
    board.updateFrame(frameId, { x: 900, y: 900, pinned: true })
    board.tidy()
    const fs = [...board.frames.values()]
    for (const a of fs)
      for (const b of fs) if (a.id !== b.id) expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false)
    expect(fs.every((f) => !f.pinned)).toBe(true)
  })
})
