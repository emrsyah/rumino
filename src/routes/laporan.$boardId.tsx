import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { BlockView } from '#/client/blocks'
import { AgentTag } from '#/client/ui'
import type { BoardSnapshot, Frame } from '#/harness/board'
import type { DataRef } from '#/harness/data/refs'

// Printable report: every question with its frames in reading order, each frame citing the
// data refs behind it, and an appendix listing every source. "Cetak" saves it as PDF.

export const Route = createFileRoute('/laporan/$boardId')({
  ssr: false,
  head: () => ({ meta: [{ title: 'Laporan · Rumino' }] }),
  component: Report,
})

const fmtTime = (t: number) => new Date(t).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })

function Report() {
  const { boardId } = Route.useParams()
  const q = useQuery({
    queryKey: ['snapshot', boardId],
    queryFn: async () =>
      (await (await fetch(`/api/boards/${encodeURIComponent(boardId)}/snapshot`)).json()) as { board: BoardSnapshot; refs: DataRef[] },
  })
  if (q.isPending) return <p style={{ padding: 32 }}>Menyiapkan laporan…</p>
  if (!q.data) return <p style={{ padding: 32 }}>Papan tidak ditemukan.</p>
  const { board, refs } = q.data
  const frames = board.frames.filter((f) => !f.ghost)
  const prompts = frames.filter((f) => f.kind === 'prompt').toSorted((a, b) => (a.askedAt ?? 0) - (b.askedAt ?? 0))
  const runs = prompts.map((p) => ({
    prompt: p,
    frames: frames
      .filter((f) => f.runId === p.runId && !f.kind && f.blocks.length > 0)
      .toSorted((a, b) => (Math.abs(a.y - b.y) < 40 ? a.x - b.x : a.y - b.y)),
  }))
  // citation numbers in order of first use
  const cite = new Map<string, number>()
  const refsOf = (f: Frame) => [...new Set(f.blocks.flatMap((b) => ('ref' in b ? [b.ref] : [])).concat(f.evidence?.flat(2) ?? []))]
  for (const r of runs) for (const f of r.frames) for (const id of refsOf(f)) if (!cite.has(id)) cite.set(id, cite.size + 1)
  const refById = new Map(refs.map((r) => [r.id, r]))
  const download = () => {
    const blob = new Blob([JSON.stringify({ board, refs }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `rumino-${boardId}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <main className="report">
      <div className="report-actions no-print">
        <a className="ghost" href={`/papan/${boardId}`}>
          ← Kembali ke papan
        </a>
        <span style={{ marginLeft: 'auto' }} />
        <button type="button" className="btn" onClick={download}>
          Unduh data (JSON)
        </button>
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          Cetak / simpan PDF
        </button>
      </div>

      <header style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 28 }}>
        <span className="muted" style={{ fontSize: 12 }}>
          Rumino · laporan papan
        </span>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', textWrap: 'balance' }}>{board.title}</h1>
        <span className="muted num" style={{ fontSize: 12.5 }}>
          Dibuat {fmtTime(q.dataUpdatedAt)} WIB · {frames.filter((f) => !f.kind).length} frame · {cite.size} sumber data · Bukan rekomendasi
          investasi
        </span>
      </header>

      {runs.map((r, ri) => (
        <section key={r.prompt.id} style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: '0 0 4px', textWrap: 'balance' }}>
            {ri + 1}. {r.prompt.title}
          </h2>
          <p className="muted num" style={{ margin: '0 0 14px', fontSize: 12 }}>
            Ditanyakan {r.prompt.askedAt ? fmtTime(r.prompt.askedAt) : ''} WIB
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {r.frames.map((f, fi) => {
              const agent = board.agents.find((a) => a.id === f.agentId)
              return (
                <article key={f.id} className="report-frame">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span className="num muted" style={{ fontSize: 12 }}>
                      {ri + 1}.{fi + 1}
                    </span>
                    {agent && <AgentTag agent={agent} />}
                    <span style={{ fontWeight: 500 }}>{f.title}</span>
                    {f.subtitle && <span className="muted">{f.subtitle}</span>}
                    <span className="num muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
                      {refsOf(f)
                        .map((id) => `[${cite.get(id)}]`)
                        .join(' ')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {f.blocks.map((b, i) => (
                      <BlockView
                        key={`${f.id}-${i}`}
                        motionKey={`report-${f.id}-${i}`}
                        boardId={boardId}
                        block={b}
                        resolved={f.resolved?.[i] ?? []}
                      />
                    ))}
                  </div>
                  {f.question?.answer && (
                    <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
                      Jawaban pengguna: {f.question.text} → {f.question.answer}
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        </section>
      ))}

      <section className="report-sources">
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: '0 0 10px' }}>Sumber data</h2>
        <ol style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
          {[...cite].map(([id, num]) => {
            const r = refById.get(id)
            return (
              <li key={id} style={{ display: 'grid', gridTemplateColumns: '32px 1fr', gap: 8 }}>
                <span className="num muted">[{num}]</span>
                <span>
                  <span className="mono">{r?.tool ?? id}</span> <span className="mono muted">{r ? JSON.stringify(r.params) : ''}</span>
                  <br />
                  <span className="muted num">
                    {r?.source === 'fixture'
                      ? 'Data fiktif (demo)'
                      : r?.source === 'mcp'
                        ? 'Sectors MCP'
                        : `Turunan dari ${r?.lineage?.from.join(', ')} (${r?.lineage?.op})`}
                    {r ? ` · diambil ${fmtTime(Date.parse(r.fetchedAt))} WIB · ${r.rows.length} baris` : ''}
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      </section>

      <p className="muted" style={{ fontSize: 11.5, marginTop: 28 }}>
        Laporan ini dibuat oleh agen AI dari data yang dikutip di atas. Interpretasi agen bukan rekomendasi investasi.
      </p>
    </main>
  )
}
