import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { fixtureSource } from './data/sources'
import { Orchestrator } from './orchestrator'
import { parallelFromQuestion, resolveParallel } from './parallel'

describe('parallel agents from the question', () => {
  it('reads explicit counts in Bahasa and English', () => {
    expect(parallelFromQuestion('Bandingkan 4 bank, pakai 6 agen')).toBe(6)
    expect(parallelFromQuestion('gunakan enam sub-agent')).toBe(6)
    expect(parallelFromQuestion('run 3 agents in parallel')).toBe(3)
    expect(parallelFromQuestion('pakai 20 agen')).toBe(8) // capped
  })
  it('treats "sub agen" or "paralel" without a number as a request for more agents', () => {
    expect(parallelFromQuestion('kerjakan secara paralel ya')).toBe(6)
    expect(parallelFromQuestion('pakai sub agen untuk tiap bank')).toBe(6)
  })
  it('does not trigger on ordinary questions', () => {
    expect(parallelFromQuestion('$KRYA ARB 4 hari berturut-turut, ada apa?')).toBeUndefined()
    expect(parallelFromQuestion('Bandingkan 4 bank besar')).toBeUndefined()
  })
  it('the question wins over the selector, the selector over the default', () => {
    expect(resolveParallel('pakai 2 agen', 6)).toEqual({ n: 2, source: 'question' })
    expect(resolveParallel('ada apa?', 1)).toEqual({ n: 1, source: 'setting' })
    expect(resolveParallel('ada apa?', 'auto')).toEqual({ n: 4, source: 'default' })
  })
})

describe('concurrency limit', () => {
  it('never runs more workers at once than allowed', async () => {
    const board = new Board('par', 'replay')
    const orch = new Orchestrator(board, { sectors: fixtureSource(), brain: { kind: 'replay', label: 'Demo', ready: true, detail: '' } })
    let peak = 0
    board.events.on('event', (e) => {
      if (e.type === 'agent') {
        const running = [...board.agents.values()].filter(
          (a) => a.code !== 'PR' && (a.status === 'running' || a.status === 'waiting'),
        ).length
        peak = Math.max(peak, running)
      }
      if (e.type === 'frame' && e.frame.question && !e.frame.question.answer) board.answer(e.frame.question.id, 'Sejak UMA')
    })
    orch.ask('$KRYA ARB 4 hari, ada apa? pakai 2 agen')
    expect(board.parallel).toBe(2)
    await new Promise<void>((resolve) => {
      const check = () => {
        const pr = [...board.agents.values()].find((a) => a.code === 'PR')
        if (pr?.status === 'done' || pr?.status === 'failed') resolve()
        else setTimeout(check, 50)
      }
      check()
    })
    expect(peak).toBe(2)
    expect([...board.agents.values()].every((a) => a.status === 'done')).toBe(true)
  }, 30_000)
})
