import { describe, expect, it } from 'vitest'
import { Board, type Frame, packSpot } from './board'

const overlaps = (a: Frame, b: Frame) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

function run(board: Board, runId: string, sizes: Array<[number, number]>) {
  board.upsertAgent({ id: runId, code: 'PR', name: 'Perencana', task: 'q', status: 'running', step: '', color: 0, runId, startedAt: 0 })
  board.startRun(runId)
  const card = board.createFrame('user', 'q', { w: 360, h: 64 }, undefined, runId)
  board.updateFrame(card.id, { kind: 'prompt', askedAt: 1 })
  board.layoutRun(runId)
  return sizes.map(([w, h], i) => board.createFrame(runId, `f${i}`, { w, h }, undefined, runId))
}

describe('layout', () => {
  it('packs into the highest free spot, filling holes beside tall frames', () => {
    const placed = [{ x: 24, y: 96, w: 560, h: 400 }]
    // fits to the right of the tall chart, not below it
    expect(packSpot(300, 150, placed, 96)).toEqual({ x: 24 + 560 + 24, y: 96 })
  })

  it('keeps a run compact and overlap-free as frames grow when their blocks land', () => {
    const board = new Board('lay', 'replay')
    const frames = run(board, 'r1', [
      [300, 120],
      [560, 344],
      [300, 120],
      [400, 200],
      [300, 120],
    ])
    // blocks land: frames change size, the run re-packs
    board.updateFrame(frames[0].id, { h: 260 })
    board.layoutRun('r1')
    board.updateFrame(frames[1].id, { h: 488 })
    board.layoutRun('r1')
    const all = [...board.frames.values()]
    for (const a of all) for (const b of all) if (a !== b) expect(overlaps(a, b)).toBe(false)
    const right = Math.max(...all.map((f) => f.x + f.w))
    const bottom = Math.max(...all.map((f) => f.y + f.h))
    expect(right).toBeLessThanOrEqual(24 + 1240)
    // five frames and a card fit in two rows' worth of height, not a long column
    expect(bottom - 96).toBeLessThan(900)
  })

  it('puts the question first, then the planner summary, suggestions last', () => {
    const board = new Board('lay2', 'replay')
    const [worker] = run(board, 'r1', [[400, 200]])
    board.updateFrame(worker.id, { agentId: 'w1' })
    const summary = board.createFrame('r1', 'Temuan', { w: 300, h: 160 }, undefined, 'r1')
    board.addFrame({ ...summary, id: 'g1', title: 'ghost', ghost: { prompt: 'next' }, w: 272, h: 40 })
    board.layoutRun('r1')
    const byTitle = (t: string) => [...board.frames.values()].find((f) => f.title === t) as Frame
    const pos = (f: Frame) => f.y * 10_000 + f.x
    expect(pos(byTitle('q'))).toBeLessThan(pos(byTitle('Temuan')))
    expect(pos(byTitle('Temuan'))).toBeLessThan(pos(byTitle('f0')))
    expect(pos(byTitle('f0'))).toBeLessThan(pos(byTitle('ghost')))
  })

  it('leaves frames the user dragged where they are', () => {
    const board = new Board('lay3', 'replay')
    const [a] = run(board, 'r1', [
      [300, 120],
      [300, 120],
    ])
    board.updateFrame(a.id, { x: 900, y: 700, pinned: true })
    board.layoutRun('r1')
    expect(board.frames.get(a.id)).toMatchObject({ x: 900, y: 700 })
  })

  it('pushes later runs down when an earlier run grows', () => {
    const board = new Board('lay4', 'replay')
    const [first] = run(board, 'r1', [[300, 120]])
    run(board, 'r2', [[300, 120]])
    board.updateFrame(first.id, { h: 900 })
    board.layoutRun('r1')
    const all = [...board.frames.values()]
    for (const a of all) for (const b of all) if (a !== b) expect(overlaps(a, b)).toBe(false)
  })

  it('opens a follow-up region right below its parent, pushing the next question down', () => {
    const board = new Board('lay5', 'replay')
    const [parent] = run(board, 'r1', [[560, 300]])
    const [second] = run(board, 'r2', [[300, 120]])
    const secondTop = board.frames.get(second.id)!.y
    // a follow-up asked on r1's frame
    board.upsertAgent({
      id: 'r3',
      code: 'PR',
      name: 'Perencana',
      task: 'q',
      status: 'running',
      step: '',
      color: 0,
      runId: 'r3',
      startedAt: 0,
    })
    board.startRun('r3', 'r1')
    const card = board.createFrame('user', 'lanjut', { w: 360, h: 90 }, undefined, 'r3')
    board.updateFrame(card.id, { kind: 'prompt', askedAt: 2 })
    const answer = board.createFrame('r3', 'jawaban', { w: 300, h: 200 }, undefined, 'r3')
    const p = board.frames.get(parent.id)!
    const c = board.frames.get(card.id)!
    // directly under the parent region, and its answer beside it, not far away
    expect(c.y).toBeLessThan(secondTop + 1)
    expect(c.y).toBeGreaterThan(p.y + p.h)
    expect(Math.abs(board.frames.get(answer.id)!.y - c.y)).toBeLessThan(250)
    // the other question moved below the follow-up
    expect(board.frames.get(second.id)!.y).toBeGreaterThan(c.y + c.h)
    const all = [...board.frames.values()]
    for (const a of all) for (const b of all) if (a !== b) expect(overlaps(a, b)).toBe(false)
  })
})
