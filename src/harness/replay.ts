// "Demo (tanpa AI)": a scripted brain that drives the same tools a real agent
// uses, so the harness, validation and UI can be developed and shown without
// any AI login. It only knows the fictional $KRYA scenario.

import type { Orchestrator } from './orchestrator'
import { type ToolName, runTool } from './tools'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Ok<T> = T & { ok?: boolean; errors?: string[] }

export async function runReplay(orch: Orchestrator, plannerId: string, question: string) {
  const call = async <T = Record<string, unknown>>(agentId: string, name: ToolName, input: unknown): Promise<Ok<T>> => {
    const res = (await runTool(orch.ctx(agentId), name, input)) as Ok<T>
    if (res && res.ok === false) throw new Error(`${name}: ${res.errors?.join('; ')}`)
    return res
  }
  const board = orch.board
  board.patchAgent(plannerId, { status: 'running', step: 'Menyusun rencana' })
  await wait(500)

  if (!/krya|arb/i.test(question)) {
    await call(plannerId, 'set_step', { text: 'Mode demo hanya punya skenario $KRYA' })
    await call(plannerId, 'finish', { takeaway: 'Mode demo: coba "$KRYA ARB 4 hari, ada apa?" atau sambungkan Claude Code.' })
    return
  }

  const hr = orch.spawn({ code: 'HR', name: 'Harga', task: 'Harga harian $KRYA 26 hari, tandai ARA/ARB dan suspensi', parentId: plannerId })
  const br = orch.spawn({ code: 'BR', name: 'Berita', task: 'Berita & keterbukaan $KRYA', parentId: plannerId })
  const kp = orch.spawn({ code: 'KP', name: 'Kepemilikan', task: 'Komposisi pemegang saham $KRYA', parentId: plannerId })
  const bk = orch.spawn({ code: 'BK', name: 'Broker', task: 'Arus broker saat ARB', parentId: plannerId })
  board.log(plannerId, 'Rencana dibuat: 4 agen paralel')
  await call(plannerId, 'set_step', { text: 'Menunggu agen' })

  const frames: Record<string, string> = {}

  const harga = (async () => {
    board.patchAgent(hr, { status: 'running' })
    await wait(300)
    const daily = await call<{ ref: string }>(hr, 'sectors_call', { tool: 'fetch-daily-transaction', args: { symbol: 'KRYA' } })
    await call(hr, 'set_step', { text: 'Menandai ARA/ARB' })
    await call(hr, 'derive', { op: 'daily_change', ref: daily.ref, args: { field: 'close' } })
    await wait(500)
    const { frameId } = await call<{ frameId: string }>(hr, 'create_frame', { title: 'Harga harian', subtitle: '$KRYA' })
    frames.hr = frameId
    await call(hr, 'place', {
      frameId,
      blocks: [
        {
          type: 'candlestick',
          ref: daily.ref,
          markers: [
            { date: '2026-11-05', kind: 'ara' },
            { date: '2026-11-12', kind: 'ara' },
            { date: '2026-11-19', kind: 'arb' },
            { date: '2026-11-20', kind: 'arb' },
            { date: '2026-11-23', kind: 'arb' },
            { date: '2026-11-24', kind: 'arb' },
          ],
          events: [
            { date: '2026-11-17', n: 1 },
            { date: '2026-11-19', n: 2 },
            { date: '2026-11-25', n: 3 },
          ],
          suspended: ['2026-11-25'],
          range: { start: '2026-11-19', end: '2026-11-24', label: 'arb' },
        },
      ],
    })
    await call(hr, 'finish', { takeaway: `Penutupan terakhir {${daily.ref}.close@last|price}, puncak {${daily.ref}.high@max|price}` })
  })()

  const berita = (async () => {
    board.patchAgent(br, { status: 'running' })
    await wait(900)
    const news = await call<{ ref: string }>(br, 'sectors_call', { tool: 'fetch-news', args: { symbol: 'KRYA' } })
    const { frameId } = await call<{ frameId: string }>(br, 'create_frame', { title: 'Berita & keterbukaan' })
    frames.br = frameId
    await call(br, 'place', { frameId, blocks: [{ type: 'news-list', ref: news.ref }] })
    await call(br, 'finish', { takeaway: 'UMA, pelepasan saham pengendali, lalu suspensi' })
  })()

  const pemilik = (async () => {
    board.patchAgent(kp, { status: 'running' })
    await wait(1300)
    const sh = await call<{ ref: string }>(kp, 'sectors_call', { tool: 'fetch-shareholders-composition', args: { symbol: 'KRYA' } })
    const { frameId } = await call<{ frameId: string }>(kp, 'create_frame', { title: 'Kepemilikan' })
    frames.kp = frameId
    await call(kp, 'place', { frameId, blocks: [{ type: 'ownership', ref: sh.ref, symbol: 'KRYA' }] })
    await call(kp, 'finish', { takeaway: `Free float {${sh.ref}.share@last|share}` })
  })()

  const broker = (async () => {
    board.patchAgent(bk, { status: 'running' })
    await wait(1700)
    const { frameId } = await call<{ frameId: string }>(bk, 'create_frame', { title: 'Arus broker' })
    frames.bk = frameId
    const { answer } = await call<{ answer: string }>(bk, 'ask_user', {
      frameId,
      question: 'Periode broker: sejak UMA (5 hari) atau 1 bulan penuh?',
      options: ['Sejak UMA', '1 bulan'],
      default: 'Sejak UMA',
    })
    await call(bk, 'set_step', { text: `Menarik ringkasan broker (${answer})` })
    const bs = await call<{ ref: string }>(bk, 'sectors_call', {
      tool: 'fetch-broker-summary',
      args: { symbol: 'KRYA', date: '2026-11-19' },
    })
    await call(bk, 'place', {
      frameId,
      blocks: [
        {
          type: 'bar-list',
          ref: bs.ref,
          label: 'broker',
          value: 'share',
          filter: { field: 'side', equals: 'jual' },
          title: 'Penjual teratas',
          note: 'Ini bukan sinyal',
        },
        {
          type: 'bar-list',
          ref: bs.ref,
          label: 'broker',
          value: 'share',
          filter: { field: 'side', equals: 'beli' },
          title: 'Pembeli teratas',
        },
      ],
    })
    await call(bk, 'finish', { takeaway: 'Penjual teratas didominasi satu broker asing' })
  })()

  await Promise.all([harga, berita, pemilik])
  if (frames.br && frames.hr) await call(plannerId, 'connect', { from: frames.br, to: frames.hr, label: 'pin 1–3' })
  if (frames.kp && frames.hr) await call(plannerId, 'connect', { from: frames.kp, to: frames.hr, label: 'pin 2' })

  await call(plannerId, 'set_step', { text: 'Menulis temuan' })
  const daily = [...board.refs.values()].find((r) => r.tool === 'fetch-daily-transaction')
  const sh = [...board.refs.values()].find((r) => r.tool === 'fetch-shareholders-composition')
  if (!daily || !sh) return
  const move = await call<{ ref: string }>(plannerId, 'derive', {
    op: 'period_change',
    ref: daily.id,
    args: { field: 'close', start: '2026-11-18', end: '2026-11-24' },
  })
  const rally = await call<{ ref: string }>(plannerId, 'derive', {
    op: 'period_change',
    ref: daily.id,
    args: { field: 'close', start: '2026-10-20', end: '2026-11-18' },
  })
  const { frameId } = await call<{ frameId: string }>(plannerId, 'create_frame', { title: 'Temuan', near: frames.br })
  await call(plannerId, 'place', {
    frameId,
    blocks: [
      {
        type: 'findings',
        items: [
          `Naik {${rally.ref}.change_pct@last|pct} sampai UMA (pin 1).`,
          `Turun {${move.ref}.change_pct@last|pct} sejak pengendali melepas saham (pin 2).`,
          `Free float hanya {${sh.id}.share@last|share}: likuiditas tipis.`,
        ],
      },
    ],
  })
  if (frames.hr) await call(plannerId, 'connect', { from: frameId, to: frames.hr, kind: 'evidence' })
  await call(plannerId, 'suggest_next', { near: frameId, prompts: ['Saham satu grup ikut turun?', 'Riwayat notasi khusus & suspensi'] })
  await broker
  await call(plannerId, 'finish', {
    takeaway: `ARB beruntun {${move.ref}.change_pct@last|pct} setelah pengendali melepas saham; free float tipis.`,
  })
}
