import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { fixtureSource } from './data/sources'
import { Orchestrator } from './orchestrator'
import { DEFAULT_PERMISSIONS, type Permissions } from './settings'
import { APPROVE_RUN, REJECT, runTool } from './tools'

function setup(p: Partial<Permissions>) {
  const board = new Board('perm', 'replay')
  const orch = new Orchestrator(board, { sectors: fixtureSource(), brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
  const agentId = orch.addAgent({ code: 'HR', name: 'Harga', task: 't' })
  const ctx = { ...orch.ctx(agentId), permissions: { ...DEFAULT_PERMISSIONS, ...p } }
  return { board, ctx }
}

const call = { tool: 'fetch-daily-transaction', args: { symbol: 'KRYA' } }

/** Answer the approval card as soon as it appears. */
function answerNext(board: Board, answer: string) {
  const t = setInterval(() => {
    const q = [...board.frames.values()].find((f) => f.question && !f.question.answer)?.question
    if (q) {
      clearInterval(t)
      board.answer(q.id, answer)
    }
  }, 1)
}

describe('agent permissions', () => {
  it('runs allowed tools as before', async () => {
    const { ctx } = setup({})
    expect(await runTool(ctx, 'sectors_call', call)).toHaveProperty('ref')
  })

  it('refuses a denied capability without asking', async () => {
    const { board, ctx } = setup({ sectors: 'deny' })
    const res = (await runTool(ctx, 'sectors_call', call)) as { ok: boolean; denied: boolean }
    expect(res).toMatchObject({ ok: false, denied: true })
    expect(board.refs.size).toBe(0)
    expect([...board.frames.values()].some((f) => f.question)).toBe(false)
  })

  it('asks first, and a rejection stops the call and leaves no card or memory behind', async () => {
    const { board, ctx } = setup({ sectors: 'ask' })
    answerNext(board, REJECT)
    const res = await runTool(ctx, 'sectors_call', call)
    expect(res).toMatchObject({ ok: false, denied: true })
    expect(board.refs.size).toBe(0)
    expect(board.frames.size).toBe(0)
    expect(board.memory).toEqual([])
  })

  it('"Izinkan semua" approves the rest of the run without asking again', async () => {
    const { board, ctx } = setup({ sectors: 'ask' })
    answerNext(board, APPROVE_RUN)
    expect(await runTool(ctx, 'sectors_call', call)).toHaveProperty('ref')
    // second call: no card appears, so it must go straight through
    expect(await runTool(ctx, 'sectors_call', call)).toHaveProperty('ref')
    expect(board.refs.size).toBe(2)
  })
})
